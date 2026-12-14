import json
from collections import Counter
from datetime import datetime
from typing import Any

from app.db.database import get_db
from app.engines.reason_analyzer import build_daily_reason_summary, build_stock_reason_analysis


def save_leaderboard_snapshot(
    items: list[dict[str, Any]],
    market_temp: float,
    temp_label: str = "",
    snapshot_label: str = "每日快照",
    trade_date: str | None = None,
) -> dict[str, Any]:
    """Save or update a daily/named snapshot of the Short-Term Buy Leaderboard."""
    if not items:
        return {"saved": False, "reason": "当前排行榜为空"}
    t_date = trade_date or datetime.now().strftime("%Y-%m-%d")
    saved_at = datetime.now().isoformat(timespec="seconds")
    label = (snapshot_label or "每日快照").strip()[:24]

    # Store clean compact copy of Top 50 items
    compact = []
    for it in items[:50]:
        compact.append(
            {
                "rank": it.get("rank"),
                "code": it.get("code"),
                "name": it.get("name"),
                "board": it.get("board"),
                "sector": it.get("sector"),
                "price": it.get("price"),
                "change_pct": it.get("change_pct"),
                "buy_score": it.get("buy_score"),
                "buy_rating": it.get("buy_rating"),
                "matched_strategies": it.get("matched_strategies", []),
                "main_net_wan": it.get("main_net_wan", 0.0),
                "main_net_pct": it.get("main_net_pct", 0.0),
                "turnover": it.get("turnover", 0.0),
                "entry_zone": it.get("entry_zone", ""),
                "target_price": it.get("target_price", 0.0),
                "stop_loss": it.get("stop_loss", 0.0),
                "expected_rr": it.get("expected_rr", 0.0),
                "reasons": it.get("reasons", []),
                "breakdown": it.get("breakdown", {}),
                "vol_ratio": it.get("vol_ratio", 0.0),
                "speed_5m": it.get("speed_5m", 0.0),
                "small_net_wan": it.get("small_net_wan", 0.0),
                "est_profit_pct": it.get("est_profit_pct", 70.0),
                "raw_news_score": it.get("raw_news_score", 0.0),
                "mine_status": it.get("mine_status", "pass"),
                "mine_note": it.get("mine_note", ""),
                "analysis": it.get("analysis")
                or build_stock_reason_analysis(it, market_temp=market_temp, temp_label=temp_label),
            }
        )

    with get_db() as conn:
        conn.execute(
            """
            INSERT INTO leaderboard_snapshots
            (trade_date, snapshot_label, saved_at, market_temp, temp_label, total_stocks, items_json)
            VALUES (?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(trade_date, snapshot_label) DO UPDATE SET
                saved_at=excluded.saved_at,
                market_temp=excluded.market_temp,
                temp_label=excluded.temp_label,
                total_stocks=excluded.total_stocks,
                items_json=excluded.items_json
            """,
            (
                t_date,
                label,
                saved_at,
                round(float(market_temp), 1),
                temp_label,
                len(compact),
                json.dumps(compact, ensure_ascii=False),
            ),
        )
        row = conn.execute(
            "SELECT id FROM leaderboard_snapshots WHERE trade_date=? AND snapshot_label=?",
            (t_date, label),
        ).fetchone()
    return {
        "saved": True,
        "id": row["id"],
        "trade_date": t_date,
        "snapshot_label": label,
        "saved_at": saved_at,
        "count": len(compact),
    }


def _enrich_with_live_prices(
    items: list[dict[str, Any]], stock_map: dict[str, dict[str, Any]]
) -> tuple[list[dict[str, Any]], dict[str, Any]]:
    enriched = []
    returns: list[float] = []
    best_stock: dict[str, Any] | None = None

    for it in items:
        code = it["code"]
        snap_price = float(it.get("price") or 0.0)
        live = stock_map.get(code)
        cur_price = float(live["price"]) if live else None
        since_pct = (
            round(((cur_price - snap_price) / snap_price) * 100.0, 2)
            if (cur_price is not None and snap_price > 0)
            else None
        )
        if since_pct is not None:
            returns.append(since_pct)
            if best_stock is None or since_pct > best_stock["since_pct"]:
                best_stock = {"code": code, "name": it["name"], "since_pct": since_pct}

        enriched.append(
            {
                **it,
                "current_price": cur_price,
                "current_change_pct": float(live["change_pct"]) if live else None,
                "since_pct": since_pct,
            }
        )

    wins = sum(1 for r in returns if r > 0)
    perf = {
        "evaluated": len(returns),
        "win_count": wins,
        "win_rate": round((wins / len(returns)) * 100.0, 1) if returns else 0.0,
        "avg_since_pct": round(sum(returns) / len(returns), 2) if returns else 0.0,
        "best_stock": best_stock,
    }
    return enriched, perf


def list_leaderboard_snapshots(stock_map: dict[str, dict[str, Any]]) -> list[dict[str, Any]]:
    with get_db() as conn:
        rows = conn.execute(
            "SELECT * FROM leaderboard_snapshots ORDER BY trade_date DESC, saved_at DESC LIMIT 90"
        ).fetchall()

    out = []
    for r in rows:
        items = json.loads(r["items_json"] or "[]")
        _, perf = _enrich_with_live_prices(items, stock_map)
        out.append(
            {
                "id": r["id"],
                "trade_date": r["trade_date"],
                "snapshot_label": r["snapshot_label"],
                "saved_at": r["saved_at"],
                "market_temp": r["market_temp"],
                "temp_label": r["temp_label"],
                "total_stocks": r["total_stocks"],
                "top3": [{"code": x["code"], "name": x["name"], "buy_score": x["buy_score"]} for x in items[:3]],
                "performance": perf,
            }
        )
    return out


def get_leaderboard_snapshot_detail(snapshot_id: int, stock_map: dict[str, dict[str, Any]]) -> dict[str, Any] | None:
    with get_db() as conn:
        row = conn.execute("SELECT * FROM leaderboard_snapshots WHERE id=?", (snapshot_id,)).fetchone()
    if not row:
        return None
    items = json.loads(row["items_json"] or "[]")
    # Backfill rich reason analysis for older snapshots saved before this upgrade
    m_temp = float(row["market_temp"])
    t_label = str(row["temp_label"] or "")
    for it in items:
        if not it.get("analysis"):
            it["analysis"] = build_stock_reason_analysis(it, market_temp=m_temp, temp_label=t_label)
    enriched, perf = _enrich_with_live_prices(items, stock_map)
    daily_reason_summary = build_daily_reason_summary(items, market_temp=m_temp, temp_label=t_label)
    return {
        "id": row["id"],
        "trade_date": row["trade_date"],
        "snapshot_label": row["snapshot_label"],
        "saved_at": row["saved_at"],
        "market_temp": row["market_temp"],
        "temp_label": row["temp_label"],
        "total_stocks": row["total_stocks"],
        "performance": perf,
        "daily_reason_summary": daily_reason_summary,
        "items": enriched,
    }


def delete_leaderboard_snapshot(snapshot_id: int) -> bool:
    with get_db() as conn:
        cur = conn.execute("DELETE FROM leaderboard_snapshots WHERE id=?", (snapshot_id,))
        return cur.rowcount > 0


def compare_leaderboard_snapshots(
    id_a: int, id_b: int, stock_map: dict[str, dict[str, Any]]
) -> dict[str, Any] | None:
    """Compare Base Snapshot A (older) vs Target Snapshot B (newer)."""
    snap_a = get_leaderboard_snapshot_detail(id_a, stock_map)
    snap_b = get_leaderboard_snapshot_detail(id_b, stock_map)
    if not snap_a or not snap_b:
        return None

    map_a = {it["code"]: it for it in snap_a["items"]}
    map_b = {it["code"]: it for it in snap_b["items"]}

    retained: list[dict[str, Any]] = []
    new_entries: list[dict[str, Any]] = []
    dropped: list[dict[str, Any]] = []

    for code, b in map_b.items():
        if code in map_a:
            a = map_a[code]
            price_a = float(a.get("price") or 0.0)
            price_b = float(b.get("price") or 0.0)
            interval_pct = round(((price_b - price_a) / price_a) * 100.0, 2) if price_a > 0 else 0.0
            retained.append(
                {
                    "code": code,
                    "name": b["name"],
                    "board": b["board"],
                    "sector": b["sector"],
                    "rank_a": a["rank"],
                    "rank_b": b["rank"],
                    "rank_delta": a["rank"] - b["rank"],  # positive = rose in rank
                    "score_a": a["buy_score"],
                    "score_b": b["buy_score"],
                    "score_delta": round(float(b["buy_score"]) - float(a["buy_score"]), 1),
                    "price_a": price_a,
                    "price_b": price_b,
                    "interval_pct": interval_pct,
                    "buy_rating_b": b["buy_rating"],
                    "main_net_wan_b": b.get("main_net_wan", 0.0),
                    "matched_strategies_b": b.get("matched_strategies", []),
                }
            )
        else:
            new_entries.append(b)

    for code, a in map_a.items():
        if code not in map_b:
            dropped.append(a)

    retained.sort(key=lambda x: x["rank_b"])
    new_entries.sort(key=lambda x: x["rank"])
    dropped.sort(key=lambda x: x["rank"])

    # Sector shift analysis
    sec_a = Counter(it.get("sector", "未分类") for it in snap_a["items"])
    sec_b = Counter(it.get("sector", "未分类") for it in snap_b["items"])
    all_secs = set(sec_a.keys()) | set(sec_b.keys())
    sector_shifts = []
    for sec in all_secs:
        ca, cb = sec_a.get(sec, 0), sec_b.get(sec, 0)
        if ca >= 2 or cb >= 2 or abs(cb - ca) >= 2:
            sector_shifts.append({"sector": sec, "count_a": ca, "count_b": cb, "delta": cb - ca})
    sector_shifts.sort(key=lambda x: (x["delta"], x["count_b"]), reverse=True)

    denom = max(1, min(len(map_a), len(map_b)))
    continuity_pct = round((len(retained) / denom) * 100.0, 1)

    return {
        "snapshot_a": {
            "id": snap_a["id"],
            "trade_date": snap_a["trade_date"],
            "snapshot_label": snap_a["snapshot_label"],
            "market_temp": snap_a["market_temp"],
            "temp_label": snap_a["temp_label"],
            "total_stocks": snap_a["total_stocks"],
        },
        "snapshot_b": {
            "id": snap_b["id"],
            "trade_date": snap_b["trade_date"],
            "snapshot_label": snap_b["snapshot_label"],
            "market_temp": snap_b["market_temp"],
            "temp_label": snap_b["temp_label"],
            "total_stocks": snap_b["total_stocks"],
        },
        "summary": {
            "temp_delta": round(float(snap_b["market_temp"]) - float(snap_a["market_temp"]), 1),
            "continuity_pct": continuity_pct,
            "retained_count": len(retained),
            "new_count": len(new_entries),
            "dropped_count": len(dropped),
        },
        "sector_shifts": sector_shifts[:12],
        "retained": retained,
        "new_entries": new_entries,
        "dropped": dropped,
    }
