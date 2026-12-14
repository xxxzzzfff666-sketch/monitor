import json
from datetime import datetime
from typing import Any

from app.db.database import get_db


def record_daily_signals(engine: Any) -> int:
    """Persist today's Top signals for strategies A/B/C and Buy Leaderboard into SQLite."""
    today = datetime.now().strftime("%Y-%m-%d")
    now_str = datetime.now().strftime("%H:%M:%S")
    market_temp = float(engine.overview.get("temperature", 50.0))
    inserted = 0

    with get_db() as conn:
        for stype in ("A", "B", "C"):
            picks = engine.strategy_picks.get(stype, [])[:5]
            for p in picks:
                if p["score"] < 75:
                    continue
                cur = conn.execute(
                    """
                    INSERT OR IGNORE INTO signal_records
                    (trade_date, strategy_type, code, name, board, sector, trigger_time, trigger_price, total_score, market_temp, reasons_json, status)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'tracking')
                    """,
                    (
                        today,
                        stype,
                        p["code"],
                        p["name"],
                        p["board"],
                        p["sector"],
                        now_str,
                        p["price"],
                        p["score"],
                        market_temp,
                        json.dumps(p["reasons"], ensure_ascii=False),
                    ),
                )
                if cur.rowcount > 0:
                    inserted += 1
    return inserted


def update_tracking_returns(stock_map: dict[str, dict[str, Any]]) -> int:
    """Update open signal_records' T+1/T+3/T+5 returns based on elapsed trading days."""
    today = datetime.now().date()
    updated = 0
    with get_db() as conn:
        rows = conn.execute("SELECT * FROM signal_records WHERE status='tracking'").fetchall()
        for r in rows:
            stock = stock_map.get(r["code"])
            if not stock or r["trigger_price"] <= 0:
                continue
            try:
                trig_date = datetime.strptime(r["trade_date"], "%Y-%m-%d").date()
            except ValueError:
                continue
            days_elapsed = (today - trig_date).days
            if days_elapsed <= 0:
                continue
            close_pct = round(((stock["price"] - r["trigger_price"]) / r["trigger_price"]) * 100.0, 2)
            high_pct = round(((stock["high"] - r["trigger_price"]) / r["trigger_price"]) * 100.0, 2)

            t1_h = r["t1_high_pct"]
            t1_c = r["t1_close_pct"]
            t3_c = r["t3_close_pct"]
            t5_c = r["t5_close_pct"]
            status = r["status"]

            if days_elapsed >= 1 and t1_c is None:
                t1_h = high_pct
                t1_c = close_pct
            if days_elapsed >= 3 and t3_c is None:
                t3_c = close_pct
            if days_elapsed >= 5:
                t5_c = close_pct
                status = "closed"

            conn.execute(
                """
                UPDATE signal_records
                SET t1_high_pct=?, t1_close_pct=?, t3_close_pct=?, t5_close_pct=?, status=?
                WHERE id=?
                """,
                (t1_h, t1_c, t3_c, t5_c, status, r["id"]),
            )
            updated += 1
    return updated


def get_tracking_summary() -> dict[str, Any]:
    with get_db() as conn:
        rows = [dict(r) for r in conn.execute("SELECT * FROM signal_records ORDER BY trade_date DESC, id DESC LIMIT 120").fetchall()]

    for r in rows:
        r["reasons"] = json.loads(r.get("reasons_json") or "[]")

    by_strategy: dict[str, dict[str, Any]] = {}
    for stype in ("A", "B", "C"):
        sub = [r for r in rows if r["strategy_type"] == stype]
        eval_col = "t5_close_pct" if stype == "C" else "t1_close_pct"
        eval_vals = [r[eval_col] for r in sub if r.get(eval_col) is not None]
        wins = [v for v in eval_vals if v > 0]
        losses = [abs(v) for v in eval_vals if v < 0]
        win_rate = round((len(wins) / len(eval_vals)) * 100.0, 1) if eval_vals else 0.0
        avg_win = (sum(wins) / len(wins)) if wins else 0.0
        avg_loss = (sum(losses) / len(losses)) if losses else 1.0
        rr = round(avg_win / avg_loss, 2) if losses else round(avg_win, 2)
        cum_ret = round(sum(eval_vals), 2)
        by_strategy[stype] = {
            "count": len(sub),
            "evaluated": len(eval_vals),
            "win_rate": win_rate,
            "profit_loss_ratio": rr,
            "cum_return_pct": cum_ret,
            "eval_horizon": "T+5" if stype == "C" else "T+1",
        }

    # Build cumulative equity curve from evaluated signals
    chron = [r for r in reversed(rows) if r.get("t1_close_pct") is not None]
    equity = 0.0
    curve = []
    for r in chron:
        equity = round(equity + float(r["t1_close_pct"]) * 0.2, 2)  # assume 20% position per signal
        curve.append({"date": r["trade_date"], "equity_pct": equity, "code": r["code"], "name": r["name"]})

    return {"strategies": by_strategy, "curve": curve, "records": rows}


def run_kline_backtest(
    klines_by_code: dict[str, tuple[str, list[dict[str, Any]]]],
    strategy: str = "B",
    hold_days: int = 3,
    stop_loss_pct: float = -5.0,
    take_profit_pct: float = 10.0,
) -> dict[str, Any]:
    """Run a genuine local historical backtest over fetched daily K-lines."""
    trades: list[dict[str, Any]] = []

    for code, (name, bars) in klines_by_code.items():
        if len(bars) < 25:
            continue
        for i in range(20, len(bars) - hold_days):
            b = bars[i]
            prev = bars[i - 1]
            ma5 = sum(x["close"] for x in bars[i - 4 : i + 1]) / 5.0
            ma20 = sum(x["close"] for x in bars[i - 19 : i + 1]) / 20.0
            avg_vol5 = sum(x["volume"] for x in bars[i - 5 : i]) / 5.0
            vol_ratio = b["volume"] / (avg_vol5 + 1e-9)

            triggered = False
            if strategy == "A":
                # Breakout + volume surge
                high20 = max(x["high"] for x in bars[i - 20 : i])
                triggered = b["close"] > high20 and b["change_pct"] >= 3.0 and vol_ratio >= 1.6
            elif strategy == "B":
                # Moderate climb, steady close above MA5/MA20, healthy turnover
                triggered = (
                    1.5 <= b["change_pct"] <= 6.0
                    and b["close"] > ma5 > ma20
                    and 1.2 <= vol_ratio <= 3.0
                    and (b["high"] - b["close"]) / (b["high"] + 1e-9) <= 0.015
                )
            else:
                # Strategy C: Pullback rebound above MA20 with volume expansion
                triggered = (
                    b["close"] > ma20
                    and prev["close"] <= ma5
                    and b["close"] > ma5
                    and b["change_pct"] >= 2.0
                    and vol_ratio >= 1.4
                )

            if not triggered:
                continue

            entry_price = b["close"]
            exit_price = bars[i + hold_days]["close"]
            exit_date = bars[i + hold_days]["date"]
            exit_reason = f"满{hold_days}日退出"

            for step in range(1, hold_days + 1):
                nb = bars[i + step]
                low_ret = ((nb["low"] - entry_price) / entry_price) * 100.0
                high_ret = ((nb["high"] - entry_price) / entry_price) * 100.0
                if low_ret <= stop_loss_pct:
                    exit_price = round(entry_price * (1 + stop_loss_pct / 100.0), 2)
                    exit_date = nb["date"]
                    exit_reason = "触及止损"
                    break
                if high_ret >= take_profit_pct:
                    exit_price = round(entry_price * (1 + take_profit_pct / 100.0), 2)
                    exit_date = nb["date"]
                    exit_reason = "触及止盈"
                    break

            ret_pct = round(((exit_price - entry_price) / entry_price) * 100.0, 2)
            trades.append(
                {
                    "code": code,
                    "name": name,
                    "entry_date": b["date"],
                    "exit_date": exit_date,
                    "entry_price": entry_price,
                    "exit_price": exit_price,
                    "return_pct": ret_pct,
                    "exit_reason": exit_reason,
                }
            )

    trades.sort(key=lambda x: x["entry_date"])
    wins = [t["return_pct"] for t in trades if t["return_pct"] > 0]
    losses = [abs(t["return_pct"]) for t in trades if t["return_pct"] < 0]
    win_rate = round((len(wins) / len(trades)) * 100.0, 1) if trades else 0.0
    avg_ret = round(sum(t["return_pct"] for t in trades) / len(trades), 2) if trades else 0.0
    rr = round((sum(wins) / len(wins)) / (sum(losses) / len(losses)), 2) if (wins and losses) else 0.0

    # Equity curve (20% per slot compounding approx) & max drawdown
    equity = 100.0
    peak = 100.0
    max_dd = 0.0
    curve = []
    for t in trades:
        equity *= 1.0 + (t["return_pct"] / 100.0) * 0.25
        peak = max(peak, equity)
        dd = ((equity - peak) / peak) * 100.0
        max_dd = min(max_dd, dd)
        curve.append({"date": t["exit_date"], "equity_pct": round(equity - 100.0, 2)})

    return {
        "strategy": strategy,
        "stock_count": len(klines_by_code),
        "trade_count": len(trades),
        "win_rate": win_rate,
        "avg_return_pct": avg_ret,
        "profit_loss_ratio": rr,
        "total_return_pct": round(equity - 100.0, 2),
        "max_drawdown_pct": round(max_dd, 2),
        "curve": curve[-60:],
        "trades": list(reversed(trades))[:40],
    }
