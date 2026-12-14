import asyncio
import json
import os
from contextlib import asynccontextmanager
from datetime import datetime
from typing import Any

from fastapi import Depends, FastAPI, HTTPException, Query, Request, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel

from app.collectors.global_news_collector import query_global_news
from app.config import FRONTEND_DIST_DIR
from app.db.database import (
    get_app_settings,
    get_db,
    get_strategy_configs,
    init_db,
    save_app_settings,
    update_strategy_config,
)
from app.engines.cyq_engine import compute_cyq_and_technicals
from app.engines.indicators_engine import (
    build_t_trading_and_risk_plan,
    compute_technical_indicators,
    run_custom_condition_validator,
)
from app.engines.keyword_engine import score_text_with_rules
from app.engines.leaderboard_history import (
    compare_leaderboard_snapshots,
    delete_leaderboard_snapshot,
    get_leaderboard_snapshot_detail,
    list_leaderboard_snapshots,
    save_leaderboard_snapshot,
)
from app.engines.paper_account import (
    configure_paper_account,
    execute_paper_buy,
    execute_paper_sell,
    get_paper_portfolio,
)
from app.engines.tracking_engine import get_tracking_summary, record_daily_signals, run_kline_backtest
from app.schedulers.runtime import runtime


@asynccontextmanager
async def lifespan(_app: FastAPI):
    init_db()
    await runtime.start()
    yield
    await runtime.stop()


app = FastAPI(title="A股全景监测与短线量化辅助系统", version="1.0.0", lifespan=lifespan)

SHARE_MODE = os.environ.get("SHARE_MODE", "0").strip() in ("1", "true", "True", "yes")
ADMIN_PIN = os.environ.get("ADMIN_PIN", "xzf1888").strip() or "xzf1888"


def _is_admin(request: Request) -> bool:
    if not SHARE_MODE:
        return True
    pin = (request.headers.get("X-Admin-Pin") or "").strip()
    return pin == ADMIN_PIN


def require_admin(request: Request) -> None:
    if not _is_admin(request):
        raise HTTPException(
            403,
            "当前为公开分享访客只读模式：可自由浏览全部行情、排行榜与指标，修改设置或下单请在右上角点「访客只读」输入管理员口令解锁。",
        )


class PinVerifyReq(BaseModel):
    pin: str


@app.get("/api/health")
async def api_health():
    stocks_count = len((runtime.engine.latest_snapshot or {}).get("stocks") or [])
    return {
        "status": "ok",
        "share_mode": SHARE_MODE,
        "stocks_count": stocks_count,
        "time": datetime.now().isoformat(timespec="seconds"),
    }


@app.get("/api/auth/status")
async def api_auth_status(request: Request):
    return {"share_mode": SHARE_MODE, "is_admin": _is_admin(request)}


@app.post("/api/auth/verify")
async def api_auth_verify(payload: PinVerifyReq):
    if not SHARE_MODE:
        return {"ok": True, "is_admin": True}
    ok = payload.pin.strip() == ADMIN_PIN
    return {"ok": ok, "is_admin": ok}

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


# ===================== Pydantic Models =====================
class KeywordCreate(BaseModel):
    keyword: str
    category: str = "利好"
    weight: int = 15


class RuleTestReq(BaseModel):
    text: str


class StrategyConfigPatch(BaseModel):
    weights: dict[str, float] | None = None
    filters: dict[str, Any] | None = None


class WatchlistAdd(BaseModel):
    code: str
    name: str = ""
    note: str = ""
    alert_high_price: float | None = None
    alert_low_price: float | None = None
    alert_change_pct: float | None = None
    alert_enabled: bool = True


class WatchlistAlertPatch(BaseModel):
    note: str | None = None
    alert_high_price: float | None = None
    alert_low_price: float | None = None
    alert_change_pct: float | None = None
    alert_enabled: bool | None = None


class ConditionValidateReq(BaseModel):
    conditions: dict[str, Any]
    hold_days: int = 3
    stop_loss_pct: float = -5.0
    take_profit_pct: float = 10.0
    sample_size: int = 12


class DailyReviewReq(BaseModel):
    trade_date: str
    market_summary: str = ""
    market_temp: float = 50.0
    mood_tag: str = "平稳"
    lessons_tags: list[str] = []
    content: str = ""
    tomorrow_plan: str = ""
    focus_codes: list[str] = []


class WeComTestReq(BaseModel):
    webhook_url: str | None = None


class BacktestReq(BaseModel):
    strategy: str = "B"
    hold_days: int = 3
    stop_loss_pct: float = -5.0
    take_profit_pct: float = 10.0
    sample_size: int = 12


class LeaderboardSnapshotReq(BaseModel):
    snapshot_label: str = "每日快照"
    trade_date: str | None = None


class PaperAccountConfigReq(BaseModel):
    initial_cash: float | None = None
    reset_account: bool = False
    t_plus_1_enabled: bool | None = None


class PaperBuyReq(BaseModel):
    code: str
    amount: float | None = None
    shares: int | None = None
    stop_loss_price: float | None = None
    take_profit_price: float | None = None
    note: str = ""


class PaperSellReq(BaseModel):
    code: str
    shares: int | None = None
    ratio: float | None = None
    note: str = ""


# ===================== Market & Leaderboard =====================
@app.get("/api/market/overview")
async def api_market_overview():
    if not runtime.engine.overview:
        await runtime.refresh_market_once()
    return runtime.engine.overview


@app.post("/api/market/refresh")
async def api_market_refresh():
    overview = await runtime.refresh_market_once()
    return {"ok": True, "overview": overview}


@app.get("/api/market/search")
async def api_market_search(q: str = Query("", min_length=1)):
    q_low = q.strip().lower()
    results = []
    for s in runtime.engine.stock_map.values():
        if q_low in s["code"].lower() or q_low in s["name"].lower() or q_low in s["industry"].lower():
            results.append(
                {
                    "code": s["code"],
                    "name": s["name"],
                    "board": s["board"],
                    "sector": s["industry"],
                    "price": s["price"],
                    "change_pct": s["change_pct"],
                }
            )
            if len(results) >= 15:
                break
    return {"items": results}


@app.get("/api/leaderboard")
async def api_buy_leaderboard(
    board: str = Query("全部"),
    rating: str = Query("全部"),
    strategy: str = Query("全部"),
    min_score: float = Query(70.0),
):
    if not runtime.engine.overview:
        await runtime.refresh_market_once()
    items = runtime.engine.buy_leaderboard
    out = []
    for it in items:
        if it["buy_score"] < min_score:
            continue
        if board != "全部" and it["board"] != board:
            continue
        if rating != "全部" and it["buy_rating"] != rating:
            continue
        if strategy != "全部" and strategy not in it.get("matched_strategies", []):
            continue
        out.append(it)
    return {
        "updated_at": runtime.engine.overview.get("timestamp"),
        "market_temp": runtime.engine.overview.get("temperature", 50),
        "temp_label": runtime.engine.overview.get("temp_label", ""),
        "position_advice": runtime.engine.overview.get("position_advice", ""),
        "daily_reason_summary": runtime.engine.daily_reason_summary,
        "total": len(out),
        "items": out,
    }


@app.get("/api/leaderboard/history")
async def api_leaderboard_history():
    items = list_leaderboard_snapshots(runtime.engine.stock_map)
    return {"items": items}


@app.post("/api/leaderboard/snapshot")
async def api_leaderboard_save_snapshot(payload: LeaderboardSnapshotReq):
    if not runtime.engine.buy_leaderboard:
        await runtime.refresh_market_once()
    return save_leaderboard_snapshot(
        items=runtime.engine.buy_leaderboard,
        market_temp=float(runtime.engine.overview.get("temperature", 50.0)),
        temp_label=str(runtime.engine.overview.get("temp_label", "")),
        snapshot_label=payload.snapshot_label,
        trade_date=payload.trade_date,
    )


@app.get("/api/leaderboard/history/{snapshot_id}")
async def api_leaderboard_snapshot_detail(snapshot_id: int):
    detail = get_leaderboard_snapshot_detail(snapshot_id, runtime.engine.stock_map)
    if not detail:
        raise HTTPException(404, "未找到该历史榜单快照")
    return detail


@app.delete("/api/leaderboard/history/{snapshot_id}", dependencies=[Depends(require_admin)])
async def api_leaderboard_snapshot_delete(snapshot_id: int):
    ok = delete_leaderboard_snapshot(snapshot_id)
    return {"ok": ok}


@app.get("/api/leaderboard/compare")
async def api_leaderboard_compare(id_a: int = Query(...), id_b: int = Query(...)):
    res = compare_leaderboard_snapshots(id_a, id_b, runtime.engine.stock_map)
    if not res:
        raise HTTPException(404, "无法对比：所选历史快照不存在")
    return res


# ===================== Radar & Strategies =====================
@app.get("/api/radar/anomalies")
async def api_radar_anomalies(
    anomaly_type: str = Query("全部"),
    mainline_only: bool = Query(False),
    exclude_mine: bool = Query(True),
    board: str = Query("全部"),
):
    mem_items = list(runtime.engine.recent_anomalies)
    if not mem_items:
        with get_db() as conn:
            rows = conn.execute("SELECT * FROM alert_logs ORDER BY id DESC LIMIT 120").fetchall()
            mem_items = [
                {
                    "time": r["created_at"][11:19],
                    "created_at": r["created_at"],
                    "code": r["code"],
                    "name": r["name"],
                    "board": r["board"],
                    "sector": r["sector"],
                    "anomaly_type": r["anomaly_type"],
                    "detail": r["detail"],
                    "price": r["price"],
                    "change_pct": r["change_pct"],
                    "score": r["score"],
                    "is_mainline": bool(r["is_mainline"]),
                    "mine_pass": bool(r["mine_pass"]),
                }
                for r in rows
            ]

    filtered = []
    for a in mem_items:
        if anomaly_type != "全部" and a["anomaly_type"] != anomaly_type:
            continue
        if mainline_only and not a["is_mainline"]:
            continue
        if exclude_mine and not a["mine_pass"]:
            continue
        if board != "全部" and a.get("board") != board:
            continue
        filtered.append(a)
    return {"items": filtered[:100]}


@app.get("/api/strategies")
async def api_strategy_configs():
    return get_strategy_configs()


@app.get("/api/strategies/{stype}/picks")
async def api_strategy_picks(
    stype: str,
    min_score: float = Query(70.0),
    board: str = Query("全部"),
):
    st = stype.upper()
    if st not in ("A", "B", "C"):
        raise HTTPException(400, "策略类型必须为 A / B / C")
    if not runtime.engine.overview:
        await runtime.refresh_market_once()
    picks = runtime.engine.strategy_picks.get(st, [])
    filtered = [
        p for p in picks if p["score"] >= min_score and (board == "全部" or p["board"] == board)
    ]
    return {"strategy": st, "total": len(filtered), "items": filtered}


@app.put("/api/strategies/{stype}/config", dependencies=[Depends(require_admin)])
async def api_update_strategy_config(stype: str, payload: StrategyConfigPatch):
    st = stype.upper()
    if st not in ("A", "B", "C"):
        raise HTTPException(400, "策略类型必须为 A / B / C")
    updated = update_strategy_config(st, payload.weights, payload.filters)
    if runtime.engine.latest_snapshot:
        runtime.engine._compute_strategies_and_leaderboard(runtime.engine.latest_snapshot.get("stocks") or [])
    return updated


# ===================== Stock Penetration Drawer =====================
@app.get("/api/stocks/{code}/detail")
async def api_stock_detail(code: str):
    base = runtime.engine.get_stock_enriched_base(code)
    if not base:
        raise HTTPException(404, f"未在当前全市场快照中找到股票 {code}")

    async def _safe(coro, timeout_s: float, default):
        try:
            return await asyncio.wait_for(coro, timeout=timeout_s)
        except Exception:
            return default

    klines, trends, holder_chg = await asyncio.gather(
        _safe(runtime.market_collector.fetch_stock_kline(code, limit=120, period="day"), 6.5, []),
        _safe(runtime.market_collector.fetch_stock_trends(code), 6.5, []),
        _safe(runtime.market_collector.fetch_holder_change_pct(code), 2.5, None),
    )
    cyq = compute_cyq_and_technicals(klines, base["price"])
    indicators = compute_technical_indicators(klines[-90:])
    m_temp = float(runtime.engine.overview.get("temperature", 50.0))
    risk_plan = build_t_trading_and_risk_plan(base, cyq, indicators, trends, market_temp=m_temp)
    return {
        **base,
        "holder_change_pct": holder_chg,
        "cyq": cyq,
        "klines": klines[-90:],
        "indicators": indicators,
        "risk_plan": risk_plan,
        "trends": trends,
    }


@app.get("/api/stocks/{code}/kline")
async def api_stock_kline_period(code: str, period: str = Query("day")):
    p = period if period in ("day", "week", "month") else "day"
    bars = await runtime.market_collector.fetch_stock_kline(code, limit=120, period=p)
    sliced = bars[-90:]
    indicators = compute_technical_indicators(sliced)
    return {"code": code, "period": p, "klines": sliced, "indicators": indicators}


@app.get("/api/sectors")
async def api_all_sectors():
    if not runtime.engine.overview:
        await runtime.refresh_market_once()
    all_sec = runtime.engine.overview.get("all_sectors") or {}
    return {
        "updated_at": runtime.engine.overview.get("timestamp"),
        "industries": all_sec.get("industries") or runtime.engine.overview.get("top_industries") or [],
        "concepts": all_sec.get("concepts") or runtime.engine.overview.get("top_concepts") or [],
        "regions": all_sec.get("regions") or runtime.engine.overview.get("top_regions") or [],
    }


# ===================== Announcements & Local Keyword Rules =====================
@app.get("/api/announcements")
async def api_announcements(sentiment: str = Query("all"), limit: int = Query(80)):
    with get_db() as conn:
        if sentiment == "positive":
            rows = conn.execute(
                "SELECT * FROM announcements WHERE sentiment='positive' ORDER BY published_at DESC, id DESC LIMIT ?",
                (limit,),
            ).fetchall()
        elif sentiment == "negative":
            rows = conn.execute(
                "SELECT * FROM announcements WHERE sentiment IN ('negative','mine') ORDER BY published_at DESC, id DESC LIMIT ?",
                (limit,),
            ).fetchall()
        elif sentiment == "mine":
            rows = conn.execute(
                "SELECT * FROM announcements WHERE is_mine_alert=1 ORDER BY published_at DESC, id DESC LIMIT ?",
                (limit,),
            ).fetchall()
        else:
            rows = conn.execute(
                "SELECT * FROM announcements ORDER BY published_at DESC, id DESC LIMIT ?",
                (limit,),
            ).fetchall()
    items = []
    for r in rows:
        d = dict(r)
        d["matched_keywords"] = json.loads(d.pop("matched_keywords_json", "[]") or "[]")
        d["is_mine_alert"] = bool(d["is_mine_alert"])
        items.append(d)
    return {"items": items}


@app.post("/api/announcements/refresh")
async def api_announcements_refresh():
    name_map = {k: v["name"] for k, v in runtime.engine.stock_map.items()}
    inserted = await runtime.news_collector.fetch_and_store(name_map)
    runtime.engine.refresh_news_scores()
    if runtime.engine.latest_snapshot:
        runtime.engine._compute_strategies_and_leaderboard(runtime.engine.latest_snapshot.get("stocks") or [])
    return {"ok": True, "inserted": inserted}


# ===================== Global & Domestic Major Financial News (7x24) =====================
@app.get("/api/news/global")
async def api_global_news(
    region: str = Query("all"),
    category: str = Query("全部"),
    importance_min: int = Query(1),
    q: str = Query(""),
    limit: int = Query(80),
):
    return query_global_news(
        region=region,
        category=category,
        importance_min=importance_min,
        q=q,
        limit=limit,
    )


@app.post("/api/news/global/refresh")
async def api_global_news_refresh():
    inserted = await runtime.global_news_collector.fetch_and_store()
    return {"ok": True, "inserted": inserted}


@app.get("/api/rules/keywords")
async def api_list_keywords():
    with get_db() as conn:
        rows = [dict(r) for r in conn.execute("SELECT * FROM keyword_rules ORDER BY id DESC").fetchall()]
    return {"items": rows}


@app.post("/api/rules/keywords", dependencies=[Depends(require_admin)])
async def api_add_keyword(payload: KeywordCreate):
    kw = payload.keyword.strip()
    if not kw:
        raise HTTPException(400, "关键词不能为空")
    w = payload.weight
    if payload.category == "利空" and w > 0:
        w = -w
    if payload.category == "排雷红线" and w > 0:
        w = -abs(w or 50)
    if payload.category == "否定反转":
        w = 0
    now = datetime.now().isoformat(timespec="seconds")
    with get_db() as conn:
        try:
            cur = conn.execute(
                "INSERT INTO keyword_rules (keyword, category, weight, enabled, created_at) VALUES (?, ?, ?, 1, ?)",
                (kw, payload.category, w, now),
            )
            rid = cur.lastrowid
        except Exception:
            raise HTTPException(400, f"关键词 '{kw}' 已存在")
    return {"id": rid, "keyword": kw, "category": payload.category, "weight": w, "enabled": 1}


@app.delete("/api/rules/keywords/{rule_id}", dependencies=[Depends(require_admin)])
async def api_delete_keyword(rule_id: int):
    with get_db() as conn:
        conn.execute("DELETE FROM keyword_rules WHERE id=?", (rule_id,))
    return {"ok": True}


@app.post("/api/rules/test")
async def api_test_rules(payload: RuleTestReq):
    with get_db() as conn:
        rules = [dict(r) for r in conn.execute("SELECT * FROM keyword_rules WHERE enabled=1").fetchall()]
    return score_text_with_rules(payload.text, rules)


# ===================== Dragon-Tiger List (LHB) =====================
@app.get("/api/lhb")
async def api_lhb(level: str = Query("all")):
    with get_db() as conn:
        latest_row = conn.execute("SELECT MAX(trade_date) AS d FROM dragon_tiger").fetchone()
        latest_date = latest_row["d"] if latest_row and latest_row["d"] else ""
        if not latest_date:
            return {"trade_date": "", "items": []}
        if level == "all":
            rows = conn.execute(
                "SELECT * FROM dragon_tiger WHERE trade_date=? ORDER BY net_buy_wan DESC",
                (latest_date,),
            ).fetchall()
        else:
            rows = conn.execute(
                "SELECT * FROM dragon_tiger WHERE trade_date=? AND synergy_level=? ORDER BY net_buy_wan DESC",
                (latest_date, level),
            ).fetchall()
    items = []
    for r in rows:
        d = dict(r)
        d["buy_seats"] = json.loads(d.pop("buy_seats_json", "[]") or "[]")
        d["sell_seats"] = json.loads(d.pop("sell_seats_json", "[]") or "[]")
        items.append(d)
    return {"trade_date": latest_date, "items": items}


@app.post("/api/lhb/refresh")
async def api_lhb_refresh():
    return await runtime.lhb_collector.fetch_and_store()


# ===================== Tracking & Backtest =====================
@app.get("/api/tracking")
async def api_tracking():
    return get_tracking_summary()


@app.post("/api/tracking/record-now")
async def api_tracking_record_now():
    cnt = record_daily_signals(runtime.engine)
    return {"ok": True, "recorded": cnt}


@app.post("/api/backtest/run")
async def api_backtest_run(payload: BacktestReq):
    # Pick top liquid active stocks from current leaderboard / market for real K-line backtest
    candidates = runtime.engine.buy_leaderboard[: payload.sample_size]
    if len(candidates) < 5:
        candidates = sorted(runtime.engine.stock_map.values(), key=lambda x: x["amount_wan"], reverse=True)[: payload.sample_size]

    sem = asyncio.Semaphore(6)
    klines_by_code: dict[str, tuple[str, list[dict[str, Any]]]] = {}

    async def _pull(c: dict[str, Any]) -> None:
        async with sem:
            bars = await runtime.market_collector.fetch_stock_kline(c["code"], limit=120)
            if bars:
                klines_by_code[c["code"]] = (c["name"], bars)

    await asyncio.gather(*[_pull(c) for c in candidates])
    return run_kline_backtest(
        klines_by_code=klines_by_code,
        strategy=payload.strategy.upper(),
        hold_days=payload.hold_days,
        stop_loss_pct=payload.stop_loss_pct,
        take_profit_pct=payload.take_profit_pct,
    )


@app.post("/api/validator/run")
async def api_condition_validator(payload: ConditionValidateReq):
    candidates = runtime.engine.buy_leaderboard[: payload.sample_size]
    if len(candidates) < 5:
        candidates = sorted(runtime.engine.stock_map.values(), key=lambda x: x["amount_wan"], reverse=True)[
            : payload.sample_size
        ]

    sem = asyncio.Semaphore(6)
    klines_by_code: dict[str, tuple[str, list[dict[str, Any]]]] = {}

    async def _pull(c: dict[str, Any]) -> None:
        async with sem:
            bars = await runtime.market_collector.fetch_stock_kline(c["code"], limit=120, period="day")
            if bars:
                klines_by_code[c["code"]] = (c["name"], bars)

    await asyncio.gather(*[_pull(c) for c in candidates])
    return run_custom_condition_validator(
        klines_by_code=klines_by_code,
        conditions=payload.conditions,
        hold_days=payload.hold_days,
        stop_loss_pct=payload.stop_loss_pct,
        take_profit_pct=payload.take_profit_pct,
    )


# ===================== Daily Review Journal =====================
@app.get("/api/reviews")
async def api_list_reviews():
    with get_db() as conn:
        rows = conn.execute("SELECT * FROM daily_reviews ORDER BY trade_date DESC LIMIT 90").fetchall()
    items = []
    for r in rows:
        d = dict(r)
        d["lessons_tags"] = json.loads(d.pop("lessons_tags_json", "[]") or "[]")
        d["focus_codes"] = json.loads(d.pop("focus_codes_json", "[]") or "[]")
        items.append(d)
    return {"items": items}


@app.get("/api/reviews/auto-summary")
async def api_review_auto_summary():
    ov = runtime.engine.overview or {}
    pf = get_paper_portfolio(runtime.engine.stock_map)
    acct = pf["account"]
    top_inds = "、".join(s["name"] for s in (ov.get("top_industries") or [])[:3]) or "暂无"
    top3_lb = "、".join(f"{x['name']}({x['buy_score']}分)" for x in runtime.engine.buy_leaderboard[:3]) or "暂无"
    summary = (
        f"大盘情绪 {ov.get('temperature', 50)}°（{ov.get('temp_label', '')}），"
        f"全市场上涨 {ov.get('up_count', 0)} 家 / 下跌 {ov.get('down_count', 0)} 家，涨停 {ov.get('limit_up_count', 0)} 家，炸板率 {ov.get('broken_rate', 0)}%。\n"
        f"领涨行业：{top_inds}；今日推荐购买榜前三：{top3_lb}。\n"
        f"模拟盘账户总资产 ¥{acct['total_assets']:,.2f}（累计收益率 {acct['total_return_pct']:+.2f}%，当前仓位 {acct['position_ratio_pct']}%）。"
    )
    return {
        "trade_date": datetime.now().strftime("%Y-%m-%d"),
        "market_temp": ov.get("temperature", 50.0),
        "market_summary": summary,
        "focus_codes": [x["code"] for x in runtime.engine.buy_leaderboard[:3]],
    }


@app.post("/api/reviews", dependencies=[Depends(require_admin)])
async def api_save_review(payload: DailyReviewReq):
    now = datetime.now().isoformat(timespec="seconds")
    with get_db() as conn:
        conn.execute(
            """
            INSERT OR REPLACE INTO daily_reviews
            (trade_date, market_summary, market_temp, mood_tag, lessons_tags_json, content, tomorrow_plan, focus_codes_json, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                payload.trade_date,
                payload.market_summary,
                payload.market_temp,
                payload.mood_tag,
                json.dumps(payload.lessons_tags, ensure_ascii=False),
                payload.content,
                payload.tomorrow_plan,
                json.dumps(payload.focus_codes, ensure_ascii=False),
                now,
            ),
        )
    return {"ok": True, "trade_date": payload.trade_date, "updated_at": now}


@app.delete("/api/reviews/{trade_date}", dependencies=[Depends(require_admin)])
async def api_delete_review(trade_date: str):
    with get_db() as conn:
        conn.execute("DELETE FROM daily_reviews WHERE trade_date=?", (trade_date,))
    return {"ok": True}


# ===================== Virtual Cash Paper-Trading Account =====================
@app.get("/api/paper/portfolio")
async def api_paper_portfolio():
    return get_paper_portfolio(runtime.engine.stock_map)


@app.post("/api/paper/account/config", dependencies=[Depends(require_admin)])
async def api_paper_config(payload: PaperAccountConfigReq):
    try:
        return configure_paper_account(
            initial_cash=payload.initial_cash,
            reset_account=payload.reset_account,
            t_plus_1_enabled=payload.t_plus_1_enabled,
        )
    except ValueError as e:
        raise HTTPException(400, str(e))


@app.post("/api/paper/buy", dependencies=[Depends(require_admin)])
async def api_paper_buy(payload: PaperBuyReq):
    try:
        return execute_paper_buy(
            code=payload.code,
            stock_map=runtime.engine.stock_map,
            amount=payload.amount,
            shares=payload.shares,
            stop_loss_price=payload.stop_loss_price,
            take_profit_price=payload.take_profit_price,
            note=payload.note,
        )
    except ValueError as e:
        raise HTTPException(400, str(e))


@app.post("/api/paper/sell", dependencies=[Depends(require_admin)])
async def api_paper_sell(payload: PaperSellReq):
    try:
        return execute_paper_sell(
            code=payload.code,
            stock_map=runtime.engine.stock_map,
            shares=payload.shares,
            ratio=payload.ratio,
            note=payload.note,
        )
    except ValueError as e:
        raise HTTPException(400, str(e))


# ===================== Watchlist & Settings & WeCom =====================
@app.get("/api/watchlist")
async def api_get_watchlist():
    with get_db() as conn:
        rows = [dict(r) for r in conn.execute("SELECT * FROM watchlist ORDER BY added_at DESC").fetchall()]
    enriched = []
    for r in rows:
        snap = runtime.engine.stock_map.get(r["code"])
        price = snap["price"] if snap else 0.0
        chg = snap["change_pct"] if snap else 0.0
        triggered_msgs = []
        if r.get("alert_enabled", 1) and snap:
            if r.get("alert_high_price") is not None and price >= float(r["alert_high_price"]):
                triggered_msgs.append("已达目标价")
            if r.get("alert_low_price") is not None and price <= float(r["alert_low_price"]):
                triggered_msgs.append("已破止损价")
            if r.get("alert_change_pct") is not None and abs(chg) >= abs(float(r["alert_change_pct"])):
                triggered_msgs.append("异动触发")
        enriched.append(
            {
                **r,
                "alert_enabled": bool(r.get("alert_enabled", 1)),
                "name": snap["name"] if snap else r["name"],
                "board": snap["board"] if snap else "",
                "sector": snap["industry"] if snap else "",
                "price": price,
                "change_pct": chg,
                "main_net_wan": snap["main_net_wan"] if snap else 0.0,
                "turnover": snap["turnover"] if snap else 0.0,
                "vol_ratio": snap["vol_ratio"] if snap else 0.0,
                "alert_triggered": " / ".join(triggered_msgs),
            }
        )
    return {"items": enriched}


@app.post("/api/watchlist", dependencies=[Depends(require_admin)])
async def api_add_watchlist(payload: WatchlistAdd):
    snap = runtime.engine.stock_map.get(payload.code)
    name = payload.name or (snap["name"] if snap else payload.code)
    now = datetime.now().isoformat(timespec="seconds")
    with get_db() as conn:
        conn.execute(
            """
            INSERT INTO watchlist
            (code, name, note, alert_high_price, alert_low_price, alert_change_pct, alert_enabled, last_triggered_at, added_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, '', ?)
            ON CONFLICT(code) DO UPDATE SET
                name=excluded.name,
                note=CASE WHEN excluded.note != '' THEN excluded.note ELSE watchlist.note END,
                alert_high_price=COALESCE(excluded.alert_high_price, watchlist.alert_high_price),
                alert_low_price=COALESCE(excluded.alert_low_price, watchlist.alert_low_price),
                alert_change_pct=COALESCE(excluded.alert_change_pct, watchlist.alert_change_pct),
                alert_enabled=excluded.alert_enabled
            """,
            (
                payload.code,
                name,
                payload.note,
                payload.alert_high_price,
                payload.alert_low_price,
                payload.alert_change_pct,
                1 if payload.alert_enabled else 0,
                now,
            ),
        )
    return {"ok": True, "code": payload.code, "name": name}


@app.put("/api/watchlist/{code}/alert", dependencies=[Depends(require_admin)])
async def api_update_watchlist_alert(code: str, payload: WatchlistAlertPatch):
    with get_db() as conn:
        row = conn.execute("SELECT * FROM watchlist WHERE code=?", (code,)).fetchone()
        if not row:
            raise HTTPException(404, "自选股中未找到该代码")
        conn.execute(
            """
            UPDATE watchlist
            SET note=?, alert_high_price=?, alert_low_price=?, alert_change_pct=?, alert_enabled=?, last_triggered_at=''
            WHERE code=?
            """,
            (
                payload.note if payload.note is not None else row["note"],
                payload.alert_high_price,
                payload.alert_low_price,
                payload.alert_change_pct,
                1 if (payload.alert_enabled if payload.alert_enabled is not None else bool(row["alert_enabled"])) else 0,
                code,
            ),
        )
    return {"ok": True}


@app.delete("/api/watchlist/{code}", dependencies=[Depends(require_admin)])
async def api_del_watchlist(code: str):
    with get_db() as conn:
        conn.execute("DELETE FROM watchlist WHERE code=?", (code,))
    return {"ok": True}


@app.get("/api/settings")
async def api_get_settings(request: Request):
    s = get_app_settings()
    if SHARE_MODE and not _is_admin(request):
        s["wecom_webhook"] = ""
    return s


@app.put("/api/settings", dependencies=[Depends(require_admin)])
async def api_update_settings(patch: dict[str, Any]):
    saved = save_app_settings(patch)
    if runtime.engine.latest_snapshot:
        runtime.engine._compute_strategies_and_leaderboard(runtime.engine.latest_snapshot.get("stocks") or [])
    return saved


@app.post("/api/settings/test-wecom", dependencies=[Depends(require_admin)])
async def api_test_wecom(payload: WeComTestReq):
    ok, msg = await runtime.notifier.send_test(payload.webhook_url)
    return {"ok": ok, "message": msg}


# ===================== WebSocket =====================
@app.websocket("/ws/realtime")
async def ws_realtime(websocket: WebSocket):
    await runtime.ws_manager.connect(websocket)
    try:
        # Send immediate initial state on connect
        if runtime.engine.overview:
            await websocket.send_text(
                json.dumps(
                    {
                        "type": "market_pulse",
                        "overview": runtime.engine.overview,
                        "leaderboard_top": runtime.engine.buy_leaderboard[:10],
                        "new_anomalies": list(runtime.engine.recent_anomalies)[:15],
                    },
                    ensure_ascii=False,
                )
            )
        while True:
            await websocket.receive_text()
    except WebSocketDisconnect:
        runtime.ws_manager.disconnect(websocket)
    except Exception:
        runtime.ws_manager.disconnect(websocket)


# ===================== Serve Built React SPA =====================
if FRONTEND_DIST_DIR.exists():
    assets_dir = FRONTEND_DIST_DIR / "assets"
    if assets_dir.exists():
        app.mount("/assets", StaticFiles(directory=str(assets_dir)), name="assets")

    @app.get("/{full_path:path}")
    async def serve_spa(full_path: str):
        if full_path.startswith("api/") or full_path.startswith("ws/"):
            raise HTTPException(404)
        candidate = FRONTEND_DIST_DIR / full_path
        if candidate.is_file():
            return FileResponse(str(candidate))
        return FileResponse(str(FRONTEND_DIST_DIR / "index.html"))
