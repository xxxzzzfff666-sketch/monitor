from typing import Any

import numpy as np


def compute_cyq_and_technicals(klines: list[dict[str, Any]], current_price: float) -> dict[str, Any]:
    """
    Estimate CYQ chip distribution + MA/ATR/support/resistance/stop-loss
    from up to 120 daily OHLCV bars.
    """
    if not klines or len(klines) < 5:
        support = round(current_price * 0.96, 2)
        resistance = round(current_price * 1.06, 2)
        stop_loss = round(current_price * 0.94, 2)
        return {
            "profit_pct": 72.0,
            "avg_cost": round(current_price * 0.97, 2),
            "conc_90": 12.0,
            "above_pressure_pct": 6.0,
            "ma5": current_price,
            "ma10": current_price,
            "ma20": current_price,
            "atr14": round(current_price * 0.03, 2),
            "support": support,
            "resistance": resistance,
            "stop_loss": stop_loss,
            "bins": [],
        }

    closes = np.array([k["close"] for k in klines], dtype=float)
    highs = np.array([k["high"] for k in klines], dtype=float)
    lows = np.array([k["low"] for k in klines], dtype=float)
    turnovers = np.array([max(0.2, min(100.0, k.get("turnover", 2.0))) / 100.0 for k in klines], dtype=float)

    p_min = float(np.min(lows)) * 0.98
    p_max = float(np.max(highs)) * 1.02
    if p_max <= p_min:
        p_max = p_min * 1.05

    n_bins = 36
    edges = np.linspace(p_min, p_max, n_bins + 1)
    centers = (edges[:-1] + edges[1:]) / 2.0
    chips = np.zeros(n_bins, dtype=float)

    for i in range(len(klines)):
        tr = turnovers[i]
        chips *= (1.0 - tr)
        lo, hi, cl = lows[i], highs[i], closes[i]
        avg_p = (lo + hi + 2.0 * cl) / 4.0
        span = max(hi - lo, (p_max - p_min) / n_bins)
        # Triangular density around day's average price
        dist = np.abs(centers - avg_p)
        weights = np.maximum(0.0, 1.0 - dist / (span * 0.85))
        w_sum = weights.sum()
        if w_sum > 0:
            chips += (weights / w_sum) * tr
        else:
            idx = int(np.argmin(dist))
            chips[idx] += tr

    total_chips = float(chips.sum()) or 1.0
    chips = chips / total_chips

    profit_pct = round(float(chips[centers <= current_price].sum()) * 100.0, 1)
    avg_cost = round(float(np.sum(centers * chips)), 2)

    cdf = np.cumsum(chips)
    p05 = float(centers[min(n_bins - 1, int(np.searchsorted(cdf, 0.05)))])
    p95 = float(centers[min(n_bins - 1, int(np.searchsorted(cdf, 0.95)))])
    conc_90 = round(((p95 - p05) / (p95 + p05 + 1e-9)) * 100.0, 2)

    # Find nearest chip peak above current price
    above_mask = centers > current_price * 1.005
    if np.any(above_mask):
        above_chips = chips[above_mask]
        above_centers = centers[above_mask]
        peak_idx = int(np.argmax(above_chips))
        peak_price = float(above_centers[peak_idx])
        above_pressure_pct = round(((peak_price - current_price) / current_price) * 100.0, 2)
    else:
        peak_price = round(current_price * 1.08, 2)
        above_pressure_pct = 8.0

    # Moving averages & ATR14
    ma5 = round(float(np.mean(closes[-5:])), 2)
    ma10 = round(float(np.mean(closes[-min(10, len(closes)):])), 2)
    ma20 = round(float(np.mean(closes[-min(20, len(closes)):])), 2)

    trs = []
    for i in range(1, len(closes)):
        tr_val = max(
            highs[i] - lows[i],
            abs(highs[i] - closes[i - 1]),
            abs(lows[i] - closes[i - 1]),
        )
        trs.append(tr_val)
    atr14 = round(float(np.mean(trs[-14:])) if trs else current_price * 0.03, 2)

    recent_high20 = float(np.max(highs[-min(20, len(highs)):]))
    support = round(min(current_price * 0.985, max(ma5, ma10, avg_cost * 0.99)), 2)
    if support >= current_price:
        support = round(current_price - 0.8 * atr14, 2)
    resistance = round(max(current_price * 1.03, recent_high20, peak_price), 2)
    stop_loss = round(max(0.01, min(support * 0.98, current_price - 1.5 * atr14)), 2)

    bins_out = [
        {
            "price": round(float(centers[i]), 2),
            "ratio": round(float(chips[i]) * 100.0, 2),
            "is_profit": bool(centers[i] <= current_price),
        }
        for i in range(n_bins)
    ]

    return {
        "profit_pct": profit_pct,
        "avg_cost": avg_cost,
        "conc_90": conc_90,
        "above_pressure_pct": above_pressure_pct,
        "ma5": ma5,
        "ma10": ma10,
        "ma20": ma20,
        "atr14": atr14,
        "support": support,
        "resistance": resistance,
        "stop_loss": stop_loss,
        "bins": bins_out,
    }


def estimate_quick_chip_metrics(stock: dict[str, Any]) -> dict[str, float]:
    """Fast O(1) snapshot proxy for 5300-stock screening without fetching 5300 K-lines."""
    price = stock.get("price", 0) or 1.0
    high = stock.get("high", price) or price
    low = stock.get("low", price) or price
    pre = stock.get("pre_close", price) or price
    turnover = stock.get("turnover", 0.0)
    change_pct = stock.get("change_pct", 0.0)

    # Intraday position (close to day high = strong holding & light selling pressure)
    day_span = max(high - low, 0.01)
    pos_ratio = (price - low) / day_span  # 0..1

    # Healthy turnover curve: peak around 4% ~ 14%
    if 3.0 <= turnover <= 15.0:
        tr_score = 88.0
    elif 1.5 <= turnover < 3.0 or 15.0 < turnover <= 22.0:
        tr_score = 72.0
    elif turnover > 25.0:
        tr_score = 45.0  # overheating / distribution risk
    else:
        tr_score = 52.0

    # Estimated profit ratio proxy
    est_profit = min(98.5, max(20.0, 62.0 + change_pct * 3.1 + pos_ratio * 12.0))
    chip_score = min(98.0, max(20.0, tr_score * 0.55 + pos_ratio * 100.0 * 0.45))

    support = round(max(low, pre * 0.99, price * 0.965), 2)
    if support >= price:
        support = round(price * 0.97, 2)
    resistance = round(max(high * 1.03, price * 1.06), 2)
    stop_loss = round(max(0.01, min(support * 0.98, price * 0.945)), 2)

    return {
        "chip_score": round(chip_score, 1),
        "est_profit_pct": round(est_profit, 1),
        "pos_ratio": round(pos_ratio, 2),
        "support": support,
        "resistance": resistance,
        "stop_loss": stop_loss,
    }
