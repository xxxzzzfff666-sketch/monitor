from datetime import datetime
from typing import Any

import numpy as np

from app.db.database import get_db


def _ema(arr: np.ndarray, span: int) -> np.ndarray:
    out = np.zeros_like(arr, dtype=float)
    alpha = 2.0 / (span + 1.0)
    out[0] = arr[0]
    for i in range(1, len(arr)):
        out[i] = alpha * arr[i] + (1.0 - alpha) * out[i - 1]
    return out


def _sma_list(arr: np.ndarray, window: int) -> list[float | None]:
    out: list[float | None] = []
    for i in range(len(arr)):
        if i + 1 < window:
            out.append(None)
        else:
            out.append(round(float(np.mean(arr[i + 1 - window : i + 1])), 2))
    return out


def _rsi(closes: np.ndarray, period: int) -> list[float | None]:
    n = len(closes)
    out: list[float | None] = [None] * n
    if n <= period:
        return out
    deltas = np.diff(closes)
    gains = np.where(deltas > 0, deltas, 0.0)
    losses = np.where(deltas < 0, -deltas, 0.0)
    avg_g = float(np.mean(gains[:period]))
    avg_l = float(np.mean(losses[:period]))
    out[period] = round(100.0 if avg_l == 0 else 100.0 - 100.0 / (1.0 + avg_g / avg_l), 2)
    for i in range(period + 1, n):
        avg_g = (avg_g * (period - 1) + gains[i - 1]) / period
        avg_l = (avg_l * (period - 1) + losses[i - 1]) / period
        out[i] = round(100.0 if avg_l == 0 else 100.0 - 100.0 / (1.0 + avg_g / avg_l), 2)
    return out


def compute_technical_indicators(klines: list[dict[str, Any]]) -> dict[str, Any]:
    """Compute MA5/10/20, BOLL(20,2), MACD(12,26,9), KDJ(9,3,3), RSI(6,12,24) + latest signals."""
    n = len(klines)
    if n == 0:
        return {
            "dates": [],
            "ma5": [],
            "ma10": [],
            "ma20": [],
            "boll": {"upper": [], "mid": [], "lower": []},
            "macd": {"dif": [], "dea": [], "hist": []},
            "kdj": {"k": [], "d": [], "j": []},
            "rsi": {"rsi6": [], "rsi12": [], "rsi24": []},
            "signals": [],
            "latest": {},
        }

    dates = [k["date"] for k in klines]
    closes = np.array([float(k["close"]) for k in klines], dtype=float)
    highs = np.array([float(k["high"]) for k in klines], dtype=float)
    lows = np.array([float(k["low"]) for k in klines], dtype=float)

    ma5 = _sma_list(closes, 5)
    ma10 = _sma_list(closes, 10)
    ma20 = _sma_list(closes, 20)

    # BOLL(20, 2)
    boll_up: list[float | None] = []
    boll_mid: list[float | None] = []
    boll_low: list[float | None] = []
    for i in range(n):
        if i + 1 < 20:
            boll_up.append(None)
            boll_mid.append(None)
            boll_low.append(None)
        else:
            win = closes[i - 19 : i + 1]
            m = float(np.mean(win))
            sd = float(np.std(win))
            boll_mid.append(round(m, 2))
            boll_up.append(round(m + 2.0 * sd, 2))
            boll_low.append(round(max(0.01, m - 2.0 * sd), 2))

    # MACD(12, 26, 9)
    ema12 = _ema(closes, 12)
    ema26 = _ema(closes, 26)
    dif = ema12 - ema26
    dea = _ema(dif, 9)
    hist = (dif - dea) * 2.0
    dif_list = [round(float(x), 3) for x in dif]
    dea_list = [round(float(x), 3) for x in dea]
    hist_list = [round(float(x), 3) for x in hist]

    # KDJ(9, 3, 3)
    k_vals = np.zeros(n, dtype=float)
    d_vals = np.zeros(n, dtype=float)
    j_vals = np.zeros(n, dtype=float)
    k_prev, d_prev = 50.0, 50.0
    for i in range(n):
        lo9 = float(np.min(lows[max(0, i - 8) : i + 1]))
        hi9 = float(np.max(highs[max(0, i - 8) : i + 1]))
        rsv = 50.0 if hi9 <= lo9 else ((closes[i] - lo9) / (hi9 - lo9)) * 100.0
        k_cur = (2.0 / 3.0) * k_prev + (1.0 / 3.0) * rsv
        d_cur = (2.0 / 3.0) * d_prev + (1.0 / 3.0) * k_cur
        j_cur = 3.0 * k_cur - 2.0 * d_cur
        k_vals[i], d_vals[i], j_vals[i] = k_cur, d_cur, j_cur
        k_prev, d_prev = k_cur, d_cur
    k_list = [round(float(x), 2) for x in k_vals]
    d_list = [round(float(x), 2) for x in d_vals]
    j_list = [round(float(x), 2) for x in j_vals]

    # RSI(6, 12, 24)
    rsi6 = _rsi(closes, 6)
    rsi12 = _rsi(closes, 12)
    rsi24 = _rsi(closes, 24)

    # Human-readable latest technical signals
    signals: list[dict[str, str]] = []
    if n >= 2:
        if dif[-1] > dea[-1] and dif[-2] <= dea[-2]:
            signals.append({"name": "MACD", "status": "bull", "text": "水上金叉" if dif[-1] > 0 else "低位金叉"})
        elif dif[-1] < dea[-1] and dif[-2] >= dea[-2]:
            signals.append({"name": "MACD", "status": "bear", "text": "死叉转弱"})
        elif hist[-1] > 0 and hist[-1] > hist[-2]:
            signals.append({"name": "MACD", "status": "bull", "text": "红柱放大多头"})
        elif hist[-1] < 0 and hist[-1] > hist[-2]:
            signals.append({"name": "MACD", "status": "neutral", "text": "绿柱缩短企稳"})
        else:
            signals.append({"name": "MACD", "status": "bear" if hist[-1] < 0 else "bull", "text": "多头延续" if hist[-1] >= 0 else "空头偏弱"})

        if k_vals[-1] > d_vals[-1] and k_vals[-2] <= d_vals[-2]:
            signals.append({"name": "KDJ", "status": "bull", "text": "低位金叉" if k_vals[-1] < 50 else "高位金叉"})
        elif k_vals[-1] < d_vals[-1] and k_vals[-2] >= d_vals[-2]:
            signals.append({"name": "KDJ", "status": "bear", "text": "KDJ死叉"})
        elif j_vals[-1] >= 85:
            signals.append({"name": "KDJ", "status": "warn", "text": f"超买预警(J={j_list[-1]})"})
        elif j_vals[-1] <= 18:
            signals.append({"name": "KDJ", "status": "bull", "text": f"超卖反抽区(J={j_list[-1]})"})
        else:
            signals.append({"name": "KDJ", "status": "neutral", "text": f"中性区(K={k_list[-1]})"})

    last_rsi6 = rsi6[-1]
    if last_rsi6 is not None:
        if last_rsi6 >= 78:
            signals.append({"name": "RSI", "status": "warn", "text": f"短线超买({last_rsi6})"})
        elif last_rsi6 <= 25:
            signals.append({"name": "RSI", "status": "bull", "text": f"短线超卖({last_rsi6})"})
        elif last_rsi6 >= 52:
            signals.append({"name": "RSI", "status": "bull", "text": f"多头强势({last_rsi6})"})
        else:
            signals.append({"name": "RSI", "status": "neutral", "text": f"偏弱整理({last_rsi6})"})

    last_mid = boll_mid[-1]
    last_up = boll_up[-1]
    last_low = boll_low[-1]
    last_c = float(closes[-1])
    if last_mid is not None and last_up is not None and last_low is not None:
        if last_c >= last_up * 0.992:
            signals.append({"name": "BOLL", "status": "warn", "text": "触及布林上轨"})
        elif last_c >= last_mid:
            signals.append({"name": "BOLL", "status": "bull", "text": "运行于中轨上方"})
        elif last_c <= last_low * 1.01:
            signals.append({"name": "BOLL", "status": "bull", "text": "触及下轨支撑"})
        else:
            signals.append({"name": "BOLL", "status": "bear", "text": "承压于中轨下方"})

    return {
        "dates": dates,
        "ma5": ma5,
        "ma10": ma10,
        "ma20": ma20,
        "boll": {"upper": boll_up, "mid": boll_mid, "lower": boll_low},
        "macd": {"dif": dif_list, "dea": dea_list, "hist": hist_list},
        "kdj": {"k": k_list, "d": d_list, "j": j_list},
        "rsi": {"rsi6": rsi6, "rsi12": rsi12, "rsi24": rsi24},
        "signals": signals,
        "latest": {
            "ma5": ma5[-1],
            "ma10": ma10[-1],
            "ma20": ma20[-1],
            "boll_upper": last_up,
            "boll_mid": last_mid,
            "boll_lower": last_low,
            "dif": dif_list[-1],
            "dea": dea_list[-1],
            "hist": hist_list[-1],
            "k": k_list[-1],
            "d": d_list[-1],
            "j": j_list[-1],
            "rsi6": last_rsi6,
            "rsi12": rsi12[-1],
        },
    }


def build_t_trading_and_risk_plan(
    stock: dict[str, Any],
    cyq: dict[str, Any],
    indicators: dict[str, Any],
    trends: list[dict[str, Any]],
    market_temp: float = 50.0,
) -> dict[str, Any]:
    """Generate intraday T-trading zones, position risk limits, and explicit invalidation conditions."""
    price = float(stock.get("price", 0) or 1.0)
    high = float(stock.get("high", price) or price)
    low = float(stock.get("low", price) or price)
    tr = float(stock.get("turnover", 0.0))
    limit_pct = float(stock.get("limit_pct", 10.0))
    atr14 = float(cyq.get("atr14", price * 0.03) or price * 0.03)
    atr_pct = round((atr14 / price) * 100.0, 2)
    support = float(cyq.get("support", round(price * 0.96, 2)))
    resistance = float(cyq.get("resistance", round(price * 1.06, 2)))
    stop_loss = float(cyq.get("stop_loss", round(price * 0.94, 2)))
    ma10 = float(cyq.get("ma10", price))
    ma20 = float(cyq.get("ma20", price))
    latest_ind = indicators.get("latest") or {}
    boll_mid = latest_ind.get("boll_mid")
    boll_up = latest_ind.get("boll_upper")

    vwap = float(trends[-1]["avg_price"]) if trends else round((high + low + 2.0 * price) / 4.0, 2)
    if vwap <= 0:
        vwap = price

    # 1. Intraday T-trading Reference (做T参考)
    half_swing = max(price * 0.012, min(price * 0.045, atr14 * 0.55))
    buy_t_high = round(min(price * 0.992, vwap * 0.992), 2)
    buy_t_low = round(max(stop_loss, min(buy_t_high * 0.985, vwap - half_swing)), 2)
    if buy_t_low > buy_t_high:
        buy_t_low = round(buy_t_high * 0.985, 2)

    sell_t_low = round(max(price * 1.012, vwap * 1.015), 2)
    cap_up = min(resistance, boll_up) if boll_up else resistance
    sell_t_high = round(max(sell_t_low * 1.012, min(cap_up, vwap + half_swing * 1.25)), 2)

    if stock.get("is_limit_up") or stock.get("is_limit_down"):
        t_suit = "涨跌停板 · 不建议强行做T"
        t_note = "当前处于封板状态，日内波动锁死，建议等待次日开盘分歧或换手放量时再做高抛低吸。"
    elif atr_pct >= 3.2 and tr >= 2.5:
        t_suit = "弹性充足 · 适合日内做T"
        t_note = f"近14日平均波幅 {atr_pct}%，换手活跃({tr}%)。有底仓可依托分时均价线(¥{vwap:.2f})：急杀至低吸区接回，脉冲至高抛区卖出。"
    else:
        t_suit = "波动偏窄 · 谨慎轻仓做T"
        t_note = f"近14日均幅仅 {atr_pct}%，扣除双向佣金与万5印花税后做T空间较薄，仅在极端急拉/急跌偏离均价线 >2% 时出手。"

    t_trade = {
        "vwap": round(vwap, 2),
        "atr_pct": atr_pct,
        "suitability": t_suit,
        "buy_zone": f"{buy_t_low:.2f} ~ {buy_t_high:.2f}",
        "sell_zone": f"{sell_t_low:.2f} ~ {sell_t_high:.2f}",
        "est_space_pct": round(((sell_t_low - buy_t_high) / (buy_t_high + 1e-9)) * 100.0, 2),
        "note": t_note,
    }

    # 2. Position Risk Sizing (仓位风险提示)
    base_pos = 25 if market_temp >= 65 else (18 if market_temp >= 45 else 10)
    if limit_pct >= 30:
        base_pos = min(base_pos, 10)
    elif limit_pct >= 20:
        base_pos = min(base_pos, 15)
    if atr_pct >= 6.0:
        base_pos = max(5, base_pos - 5)
    if stock.get("mine_status") != "pass":
        base_pos = min(base_pos, 8)

    stop_risk_pct = round(((stop_loss - price) / price) * 100.0, 2)
    risk_level = "高波动" if (limit_pct >= 20 or atr_pct >= 5.5) else ("中等波动" if atr_pct >= 3.0 else "低波动")

    position_risk = {
        "max_single_pos_pct": base_pos,
        "risk_level": risk_level,
        "stop_loss_risk_pct": stop_risk_pct,
        "board_limit_pct": limit_pct,
        "advice": (
            f"结合当前大盘温度({market_temp:.1f}°)与该股{risk_level}特性（涨跌停±{limit_pct:.0f}%，ATR {atr_pct}%），"
            f"建议单票仓位上限 ≤ {base_pos}%；若按参考止损线 ¥{stop_loss:.2f} 离场，单笔预计最大回撤约 {stop_risk_pct:.2f}%。"
        ),
    }

    # 3. Explicit Invalidation Conditions (风险失效条件)
    invalidations = [
        {
            "type": "价格破位失效",
            "condition": f"盘中或收盘有效跌破防守止损线 ¥{stop_loss:.2f}（或跌破支撑位 ¥{support:.2f} 且 15 分钟无法收回）",
        },
        {
            "type": "均线趋势失效",
            "condition": f"日线收盘跌破 MA10 (¥{ma10:.2f}) / MA20 (¥{ma20:.2f})，多头排列结构被破坏",
        },
        {
            "type": "量价分时失效",
            "condition": f"股价全天受压于分时均价线 (¥{vwap:.2f}) 下方，或高位换手率突破 22% 出现放巨量长上影滞涨",
        },
    ]
    if boll_mid is not None:
        invalidations.append(
            {
                "type": "技术指标失效",
                "condition": f"日线 MACD 高位死叉翻绿，且股价跌破布林带中轨 (¥{boll_mid:.2f})",
            }
        )
    invalidations.append(
        {
            "type": "环境/消息失效",
            "condition": "大盘情绪温度跌破 35° 进入冰点退潮期，或个股突发大股东减持、监管问询/立案等排雷红牌公告",
        }
    )

    return {
        "t_trade": t_trade,
        "position_risk": position_risk,
        "invalidation_conditions": invalidations,
    }


def run_custom_condition_validator(
    klines_by_code: dict[str, tuple[str, list[dict[str, Any]]]],
    conditions: dict[str, Any],
    hold_days: int = 3,
    stop_loss_pct: float = -5.0,
    take_profit_pct: float = 10.0,
) -> dict[str, Any]:
    """Validate user-selected historical technical conditions over real fetched daily K-lines."""
    use_macd_gc = bool(conditions.get("macd_golden_cross", False))
    use_kdj_low = bool(conditions.get("kdj_low_golden", False))
    use_above_ma20 = bool(conditions.get("above_ma20", True))
    use_above_boll_mid = bool(conditions.get("above_boll_mid", False))
    use_rsi_rebound = bool(conditions.get("rsi_oversold_rebound", False))
    use_vol_surge = bool(conditions.get("vol_surge", True))
    min_chg = float(conditions.get("min_change_pct", 0.0))
    max_chg = float(conditions.get("max_change_pct", 9.8))

    trades: list[dict[str, Any]] = []
    for code, (name, bars) in klines_by_code.items():
        if len(bars) < 35:
            continue
        ind = compute_technical_indicators(bars)
        dif, dea = ind["macd"]["dif"], ind["macd"]["dea"]
        k_arr, d_arr = ind["kdj"]["k"], ind["kdj"]["d"]
        ma20 = ind["ma20"]
        boll_mid = ind["boll"]["mid"]
        rsi6 = ind["rsi"]["rsi6"]

        for i in range(26, len(bars) - hold_days):
            b = bars[i]
            chg = float(b["change_pct"])
            if not (min_chg <= chg <= max_chg):
                continue
            if use_above_ma20 and (ma20[i] is None or b["close"] < ma20[i]):
                continue
            if use_above_boll_mid and (boll_mid[i] is None or b["close"] < boll_mid[i]):
                continue
            if use_macd_gc and not (dif[i] > dea[i] and dif[i - 1] <= dea[i - 1]):
                continue
            if use_kdj_low and not (k_arr[i] > d_arr[i] and k_arr[i - 1] <= d_arr[i - 1] and k_arr[i] <= 55):
                continue
            if use_rsi_rebound and not (rsi6[i] is not None and rsi6[i - 1] is not None and rsi6[i - 1] <= 32 and rsi6[i] > rsi6[i - 1]):
                continue
            if use_vol_surge:
                avg_v5 = sum(x["volume"] for x in bars[i - 5 : i]) / 5.0
                if b["volume"] < avg_v5 * 1.35:
                    continue

            entry = b["close"]
            exit_p = bars[i + hold_days]["close"]
            exit_d = bars[i + hold_days]["date"]
            reason = f"满{hold_days}日退出"
            for step in range(1, hold_days + 1):
                nb = bars[i + step]
                if ((nb["low"] - entry) / entry) * 100.0 <= stop_loss_pct:
                    exit_p = round(entry * (1 + stop_loss_pct / 100.0), 2)
                    exit_d = nb["date"]
                    reason = "触及止损"
                    break
                if ((nb["high"] - entry) / entry) * 100.0 >= take_profit_pct:
                    exit_p = round(entry * (1 + take_profit_pct / 100.0), 2)
                    exit_d = nb["date"]
                    reason = "触及止盈"
                    break
            ret_pct = round(((exit_p - entry) / entry) * 100.0, 2)
            trades.append(
                {
                    "code": code,
                    "name": name,
                    "entry_date": b["date"],
                    "exit_date": exit_d,
                    "entry_price": entry,
                    "exit_price": exit_p,
                    "return_pct": ret_pct,
                    "exit_reason": reason,
                }
            )

    trades.sort(key=lambda x: x["entry_date"])
    wins = [t["return_pct"] for t in trades if t["return_pct"] > 0]
    losses = [abs(t["return_pct"]) for t in trades if t["return_pct"] < 0]
    win_rate = round((len(wins) / len(trades)) * 100.0, 1) if trades else 0.0
    avg_ret = round(sum(t["return_pct"] for t in trades) / len(trades), 2) if trades else 0.0
    rr = round((sum(wins) / len(wins)) / (sum(losses) / len(losses)), 2) if (wins and losses) else 0.0

    equity = 100.0
    peak = 100.0
    max_dd = 0.0
    for t in trades:
        equity *= 1.0 + (t["return_pct"] / 100.0) * 0.25
        peak = max(peak, equity)
        max_dd = min(max_dd, ((equity - peak) / peak) * 100.0)

    return {
        "stock_count": len(klines_by_code),
        "trade_count": len(trades),
        "win_rate": win_rate,
        "avg_return_pct": avg_ret,
        "profit_loss_ratio": rr,
        "total_return_pct": round(equity - 100.0, 2),
        "max_drawdown_pct": round(max_dd, 2),
        "trades": list(reversed(trades))[:30],
    }


def check_watchlist_price_alerts(stock_map: dict[str, dict[str, Any]]) -> list[dict[str, Any]]:
    """Check watchlist stocks against user price/change alerts with 15-min cooldown."""
    triggered: list[dict[str, Any]] = []
    now = datetime.now()
    now_iso = now.isoformat(timespec="seconds")

    with get_db() as conn:
        rows = conn.execute("SELECT * FROM watchlist WHERE alert_enabled=1").fetchall()
        for r in rows:
            code = r["code"]
            s = stock_map.get(code)
            if not s:
                continue
            last_str = r["last_triggered_at"] or ""
            if last_str:
                try:
                    if (now - datetime.fromisoformat(last_str[:19])).total_seconds() < 900:
                        continue
                except Exception:
                    pass

            price = float(s["price"])
            chg = float(s["change_pct"])
            reasons: list[str] = []
            if r["alert_high_price"] is not None and price >= float(r["alert_high_price"]):
                reasons.append(f"突破目标预警价 ¥{float(r['alert_high_price']):.2f}（现价 ¥{price:.2f}）")
            if r["alert_low_price"] is not None and price <= float(r["alert_low_price"]):
                reasons.append(f"跌破止损预警价 ¥{float(r['alert_low_price']):.2f}（现价 ¥{price:.2f}）")
            if r["alert_change_pct"] is not None and abs(chg) >= abs(float(r["alert_change_pct"])):
                reasons.append(f"涨跌幅达到 {chg:+.2f}%（阈值 ±{abs(float(r['alert_change_pct'])):.1f}%）")

            if reasons:
                conn.execute("UPDATE watchlist SET last_triggered_at=? WHERE code=?", (now_iso, code))
                triggered.append(
                    {
                        "code": code,
                        "name": s["name"],
                        "price": price,
                        "change_pct": chg,
                        "reason": "；".join(reasons),
                        "time": now.strftime("%H:%M:%S"),
                    }
                )
    return triggered
