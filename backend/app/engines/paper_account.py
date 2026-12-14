from datetime import datetime
from typing import Any

from app.db.database import get_db


def _ensure_account(conn) -> dict[str, Any]:
    row = conn.execute("SELECT * FROM paper_account WHERE id=1").fetchone()
    if not row:
        now = datetime.now().isoformat(timespec="seconds")
        conn.execute(
            """
            INSERT INTO paper_account (id, initial_cash, cash, commission_rate, stamp_tax_rate, t_plus_1_enabled, updated_at)
            VALUES (1, 100000.0, 100000.0, 0.00025, 0.0005, 1, ?)
            """,
            (now,),
        )
        row = conn.execute("SELECT * FROM paper_account WHERE id=1").fetchone()
    return dict(row)


def _unlock_t1_positions(conn) -> None:
    """Any shares bought on a prior date automatically become sellable under A-share T+1."""
    today = datetime.now().strftime("%Y-%m-%d")
    conn.execute(
        "UPDATE paper_positions SET available_shares = shares WHERE buy_date < ? AND available_shares < shares",
        (today,),
    )


def get_paper_portfolio(stock_map: dict[str, dict[str, Any]]) -> dict[str, Any]:
    with get_db() as conn:
        acct = _ensure_account(conn)
        _unlock_t1_positions(conn)
        pos_rows = [dict(r) for r in conn.execute("SELECT * FROM paper_positions ORDER BY updated_at DESC").fetchall()]
        trade_rows = [dict(r) for r in conn.execute("SELECT * FROM paper_trades ORDER BY id DESC LIMIT 100").fetchall()]

    t1_on = bool(acct["t_plus_1_enabled"])
    positions = []
    total_market_value = 0.0
    total_floating_pnl = 0.0

    for p in pos_rows:
        live = stock_map.get(p["code"])
        cur_price = float(live["price"]) if live else float(p["avg_cost"])
        day_chg = float(live["change_pct"]) if live else 0.0
        shares = int(p["shares"])
        avail = int(p["available_shares"]) if t1_on else shares
        avg_cost = float(p["avg_cost"])
        mv = round(cur_price * shares, 2)
        cost_val = avg_cost * shares
        pnl = round(mv - cost_val, 2)
        pnl_pct = round(((cur_price - avg_cost) / avg_cost) * 100.0, 2) if avg_cost > 0 else 0.0

        sl = p.get("stop_loss_price")
        tp = p.get("take_profit_price")
        alert = ""
        if sl and cur_price <= float(sl):
            alert = "触及止损线"
        elif tp and cur_price >= float(tp):
            alert = "触及止盈线"

        total_market_value += mv
        total_floating_pnl += pnl

        positions.append(
            {
                **p,
                "current_price": cur_price,
                "day_change_pct": day_chg,
                "sellable_shares": avail,
                "market_value": mv,
                "floating_pnl": pnl,
                "floating_pnl_pct": pnl_pct,
                "alert": alert,
            }
        )

    cash = round(float(acct["cash"]), 2)
    initial_cash = round(float(acct["initial_cash"]), 2)
    total_assets = round(cash + total_market_value, 2)
    total_pnl = round(total_assets - initial_cash, 2)
    total_return_pct = round((total_pnl / initial_cash) * 100.0, 2) if initial_cash > 0 else 0.0
    position_ratio_pct = round((total_market_value / total_assets) * 100.0, 1) if total_assets > 0 else 0.0

    sell_trades = [t for t in trade_rows if t["side"] == "SELL" and t["realized_pnl"] is not None]
    realized_pnl = round(sum(float(t["realized_pnl"]) for t in sell_trades), 2)
    win_cnt = sum(1 for t in sell_trades if float(t["realized_pnl"]) > 0)
    win_rate = round((win_cnt / len(sell_trades)) * 100.0, 1) if sell_trades else 0.0

    return {
        "account": {
            "initial_cash": initial_cash,
            "cash": cash,
            "market_value": round(total_market_value, 2),
            "total_assets": total_assets,
            "floating_pnl": round(total_floating_pnl, 2),
            "realized_pnl": realized_pnl,
            "total_pnl": total_pnl,
            "total_return_pct": total_return_pct,
            "position_ratio_pct": position_ratio_pct,
            "commission_rate": acct["commission_rate"],
            "stamp_tax_rate": acct["stamp_tax_rate"],
            "t_plus_1_enabled": t1_on,
            "sell_count": len(sell_trades),
            "win_rate": win_rate,
        },
        "positions": positions,
        "trades": trade_rows,
    }


def configure_paper_account(
    initial_cash: float | None = None,
    reset_account: bool = False,
    t_plus_1_enabled: bool | None = None,
) -> dict[str, Any]:
    now = datetime.now().isoformat(timespec="seconds")
    with get_db() as conn:
        acct = _ensure_account(conn)
        new_init = float(initial_cash) if initial_cash is not None else float(acct["initial_cash"])
        if new_init < 1000 or new_init > 100_000_000:
            raise ValueError("初始模拟资金需在 1,000 元 ~ 1 亿元之间")
        new_t1 = (1 if t_plus_1_enabled else 0) if t_plus_1_enabled is not None else int(acct["t_plus_1_enabled"])

        if reset_account:
            conn.execute("DELETE FROM paper_positions")
            conn.execute("DELETE FROM paper_trades")
            conn.execute(
                "UPDATE paper_account SET initial_cash=?, cash=?, t_plus_1_enabled=?, updated_at=? WHERE id=1",
                (new_init, new_init, new_t1, now),
            )
        else:
            # Adjust available cash by the delta of initial_cash if user topped up / changed principal
            delta = new_init - float(acct["initial_cash"])
            new_cash = max(0.0, round(float(acct["cash"]) + delta, 2))
            conn.execute(
                "UPDATE paper_account SET initial_cash=?, cash=?, t_plus_1_enabled=?, updated_at=? WHERE id=1",
                (new_init, new_cash, new_t1, now),
            )
    return {"ok": True, "initial_cash": new_init, "reset": reset_account, "t_plus_1_enabled": bool(new_t1)}


def execute_paper_buy(
    code: str,
    stock_map: dict[str, dict[str, Any]],
    amount: float | None = None,
    shares: int | None = None,
    stop_loss_price: float | None = None,
    take_profit_price: float | None = None,
    note: str = "",
) -> dict[str, Any]:
    stock = stock_map.get(code)
    if not stock:
        raise ValueError(f"未在当前全市场行情中找到股票 {code}")
    price = float(stock["price"])
    if price <= 0:
        raise ValueError("该股票当前价格异常，无法下单")

    now = datetime.now().isoformat(timespec="seconds")
    today = datetime.now().strftime("%Y-%m-%d")

    with get_db() as conn:
        acct = _ensure_account(conn)
        _unlock_t1_positions(conn)
        cash = float(acct["cash"])
        comm_rate = float(acct["commission_rate"])

        if shares is not None and shares > 0:
            buy_shares = (int(shares) // 100) * 100
        elif amount is not None and amount > 0:
            usable = min(float(amount), cash)
            # Reserve commission when computing max 100-share lots
            est_shares = int((usable / (1.0 + comm_rate)) // (price * 100)) * 100
            if est_shares > 0:
                while est_shares > 0:
                    g = round(est_shares * price, 2)
                    f = max(5.0, round(g * comm_rate, 2))
                    if g + f <= usable + 1e-6:
                        break
                    est_shares -= 100
            buy_shares = est_shares
        else:
            raise ValueError("请输入买入金额或买入股数")

        if buy_shares < 100:
            min_need = round(price * 100 + max(5.0, price * 100 * comm_rate), 2)
            raise ValueError(f"A股买入最少 1 手（100股），当前至少需要 {min_need:.2f} 元（可用现金 {cash:.2f} 元）")

        gross = round(buy_shares * price, 2)
        fee = max(5.0, round(gross * comm_rate, 2))
        total_cost = round(gross + fee, 2)
        if total_cost > cash + 1e-6:
            raise ValueError(f"可用现金不足：需 {total_cost:.2f} 元（含手续费 {fee:.2f}），当前可用 {cash:.2f} 元")

        new_cash = round(cash - total_cost, 2)
        conn.execute("UPDATE paper_account SET cash=?, updated_at=? WHERE id=1", (new_cash, now))

        existing = conn.execute("SELECT * FROM paper_positions WHERE code=?", (code,)).fetchone()
        if existing:
            old_shares = int(existing["shares"])
            old_avail = int(existing["available_shares"])
            old_cost = float(existing["avg_cost"])
            new_shares = old_shares + buy_shares
            new_avg_cost = round((old_shares * old_cost + total_cost) / new_shares, 4)
            new_sl = stop_loss_price if stop_loss_price is not None else existing["stop_loss_price"]
            new_tp = take_profit_price if take_profit_price is not None else existing["take_profit_price"]
            conn.execute(
                """
                UPDATE paper_positions
                SET shares=?, available_shares=?, avg_cost=?, buy_date=?, stop_loss_price=?, take_profit_price=?, updated_at=?
                WHERE code=?
                """,
                (new_shares, old_avail, new_avg_cost, today, new_sl, new_tp, now, code),
            )
        else:
            unit_cost = round(total_cost / buy_shares, 4)
            conn.execute(
                """
                INSERT INTO paper_positions
                (code, name, board, sector, shares, available_shares, avg_cost, buy_date, stop_loss_price, take_profit_price, updated_at)
                VALUES (?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?)
                """,
                (
                    code,
                    stock["name"],
                    stock["board"],
                    stock.get("industry", ""),
                    buy_shares,
                    unit_cost,
                    today,
                    stop_loss_price,
                    take_profit_price,
                    now,
                ),
            )

        conn.execute(
            """
            INSERT INTO paper_trades
            (trade_time, trade_date, side, code, name, board, price, shares, amount, fee, realized_pnl, realized_pnl_pct, note)
            VALUES (?, ?, 'BUY', ?, ?, ?, ?, ?, ?, ?, NULL, NULL, ?)
            """,
            (now, today, code, stock["name"], stock["board"], price, buy_shares, gross, fee, note or "模拟买入"),
        )

    return {
        "ok": True,
        "code": code,
        "name": stock["name"],
        "price": price,
        "shares": buy_shares,
        "amount": gross,
        "fee": fee,
        "total_cost": total_cost,
        "cash_left": new_cash,
    }


def execute_paper_sell(
    code: str,
    stock_map: dict[str, dict[str, Any]],
    shares: int | None = None,
    ratio: float | None = None,
    note: str = "",
) -> dict[str, Any]:
    now = datetime.now().isoformat(timespec="seconds")
    today = datetime.now().strftime("%Y-%m-%d")

    with get_db() as conn:
        acct = _ensure_account(conn)
        _unlock_t1_positions(conn)
        pos = conn.execute("SELECT * FROM paper_positions WHERE code=?", (code,)).fetchone()
        if not pos:
            raise ValueError(f"当前没有 {code} 的持仓")

        total_shares = int(pos["shares"])
        t1_on = bool(acct["t_plus_1_enabled"])
        avail_shares = int(pos["available_shares"]) if t1_on else total_shares

        if avail_shares <= 0:
            raise ValueError("该股票为今日新买入，按 A 股 T+1 规则需明日方可卖出（如需当日练手可在上方关闭 T+1 限制）")

        if ratio is not None and ratio > 0:
            if ratio >= 0.99:
                sell_shares = avail_shares
            else:
                sell_shares = max(100, (int(avail_shares * ratio) // 100) * 100)
                sell_shares = min(sell_shares, avail_shares)
        elif shares is not None and shares > 0:
            sell_shares = int(shares)
            if sell_shares < avail_shares:
                sell_shares = (sell_shares // 100) * 100
        else:
            sell_shares = avail_shares

        if sell_shares <= 0 or sell_shares > avail_shares:
            raise ValueError(f"卖出股数无效（当前可卖 {avail_shares} 股）")

        live = stock_map.get(code)
        price = float(live["price"]) if live else float(pos["avg_cost"])
        gross = round(sell_shares * price, 2)
        comm = max(5.0, round(gross * float(acct["commission_rate"]), 2))
        stamp = round(gross * float(acct["stamp_tax_rate"]), 2)
        fee = round(comm + stamp, 2)
        net_proceeds = round(gross - fee, 2)

        avg_cost = float(pos["avg_cost"])
        cost_basis = avg_cost * sell_shares
        realized_pnl = round(net_proceeds - cost_basis, 2)
        realized_pnl_pct = round((realized_pnl / cost_basis) * 100.0, 2) if cost_basis > 0 else 0.0

        new_cash = round(float(acct["cash"]) + net_proceeds, 2)
        conn.execute("UPDATE paper_account SET cash=?, updated_at=? WHERE id=1", (new_cash, now))

        rem_shares = total_shares - sell_shares
        rem_avail = max(0, int(pos["available_shares"]) - sell_shares)
        if rem_shares <= 0:
            conn.execute("DELETE FROM paper_positions WHERE code=?", (code,))
        else:
            conn.execute(
                "UPDATE paper_positions SET shares=?, available_shares=?, updated_at=? WHERE code=?",
                (rem_shares, rem_avail, now, code),
            )

        conn.execute(
            """
            INSERT INTO paper_trades
            (trade_time, trade_date, side, code, name, board, price, shares, amount, fee, realized_pnl, realized_pnl_pct, note)
            VALUES (?, ?, 'SELL', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                now,
                today,
                code,
                pos["name"],
                pos["board"],
                price,
                sell_shares,
                gross,
                fee,
                realized_pnl,
                realized_pnl_pct,
                note or "模拟卖出",
            ),
        )

    return {
        "ok": True,
        "code": code,
        "name": pos["name"],
        "price": price,
        "shares": sell_shares,
        "amount": gross,
        "fee": fee,
        "realized_pnl": realized_pnl,
        "realized_pnl_pct": realized_pnl_pct,
        "cash_left": new_cash,
    }
