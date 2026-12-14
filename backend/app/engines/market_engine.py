import json
import time
from collections import deque
from datetime import datetime, timedelta
from typing import Any

from app.db.database import get_app_settings, get_db, get_strategy_configs
from app.engines.cyq_engine import estimate_quick_chip_metrics
from app.engines.reason_analyzer import build_daily_reason_summary, build_stock_reason_analysis


def _clamp(v: float, lo: float = 0.0, hi: float = 100.0) -> float:
    return max(lo, min(hi, v))


def current_market_phase() -> dict[str, str]:
    now = datetime.now()
    wd = now.weekday()
    hhmm = now.hour * 100 + now.minute
    if wd >= 5:
        return {"phase": "closed", "label": "周末休市·复盘模式"}
    if 850 <= hhmm < 915:
        return {"phase": "pre_market", "label": "盘前准备"}
    if 915 <= hhmm <= 926:
        return {"phase": "auction", "label": "早盘集合竞价"}
    if (930 <= hhmm <= 1130) or (1300 <= hhmm < 1425):
        return {"phase": "intraday", "label": "盘中主交易"}
    if 1425 <= hhmm <= 1500:
        return {"phase": "tail_session", "label": "尾盘潜伏窗口"}
    if 1500 < hhmm <= 1730:
        return {"phase": "post_market", "label": "盘后归档复盘"}
    return {"phase": "closed", "label": "休市·离线复盘"}


class MarketEngine:
    """In-memory real-time analytics engine for 5300+ A-share stocks."""

    def __init__(self) -> None:
        self.latest_snapshot: dict[str, Any] = {}
        self.stock_map: dict[str, dict[str, Any]] = {}
        self.prev_stock_map: dict[str, dict[str, Any]] = {}
        self.ring_buffer: deque[tuple[float, dict[str, tuple[float, float]]]] = deque(maxlen=120)
        self.anomaly_cooldown: dict[tuple[str, str], float] = {}
        self.recent_anomalies: deque[dict[str, Any]] = deque(maxlen=200)
        self.overview: dict[str, Any] = {}
        self.hot_industries: dict[str, float] = {}
        self.strategy_picks: dict[str, list[dict[str, Any]]] = {"A": [], "B": [], "C": []}
        self.buy_leaderboard: list[dict[str, Any]] = []
        self.daily_reason_summary: dict[str, Any] = {}
        self.news_score_map: dict[str, dict[str, Any]] = {}

    def refresh_news_scores(self) -> None:
        """Aggregate last 10 days local announcement scores per stock."""
        cutoff = (datetime.now() - timedelta(days=10)).strftime("%Y-%m-%d")
        agg: dict[str, dict[str, Any]] = {}
        with get_db() as conn:
            rows = conn.execute(
                """
                SELECT code, title, score, is_mine_alert, sentiment, published_at, matched_keywords_json
                FROM announcements
                WHERE code != 'MARKET' AND published_at >= ?
                ORDER BY published_at DESC
                """,
                (cutoff,),
            ).fetchall()
        now = datetime.now()
        for r in rows:
            code = r["code"]
            if code not in agg:
                agg[code] = {"score": 0.0, "is_mine": False, "items": []}
            try:
                dt = datetime.fromisoformat(r["published_at"][:19])
                days_ago = max(0, (now - dt).days)
            except Exception:
                days_ago = 0
            decay = 1.0 if days_ago == 0 else (0.75 if days_ago == 1 else (0.5 if days_ago <= 3 else 0.3))
            agg[code]["score"] += float(r["score"]) * decay
            if r["is_mine_alert"]:
                agg[code]["is_mine"] = True
            if len(agg[code]["items"]) < 4:
                agg[code]["items"].append(
                    {
                        "title": r["title"],
                        "score": r["score"],
                        "sentiment": r["sentiment"],
                        "published_at": r["published_at"],
                        "hits": json.loads(r["matched_keywords_json"] or "[]"),
                    }
                )
        self.news_score_map = agg

    def process_snapshot(self, snapshot: dict[str, Any]) -> list[dict[str, Any]]:
        """Process a full all-A snapshot, returning newly triggered anomalies."""
        self.prev_stock_map = self.stock_map
        self.latest_snapshot = snapshot
        stocks = snapshot.get("stocks") or []
        self.stock_map = {s["code"]: s for s in stocks}

        # Record lightweight ring-buffer entry (code -> (price, amount_wan))
        now_ts = time.time()
        compact = {s["code"]: (s["price"], s["amount_wan"]) for s in stocks}
        self.ring_buffer.append((now_ts, compact))

        self.refresh_news_scores()
        self._compute_overview_and_sectors(snapshot)
        new_anomalies = self._scan_anomalies(stocks, now_ts)
        self._compute_strategies_and_leaderboard(stocks)
        return new_anomalies

    def _compute_overview_and_sectors(self, snapshot: dict[str, Any]) -> None:
        stocks = snapshot.get("stocks") or []
        total = len(stocks)
        up_cnt = sum(1 for s in stocks if s["change_pct"] > 0)
        down_cnt = sum(1 for s in stocks if s["change_pct"] < 0)
        flat_cnt = total - up_cnt - down_cnt
        limit_up = [s for s in stocks if s["is_limit_up"]]
        limit_down = [s for s in stocks if s["is_limit_down"]]
        broken_limit = [s for s in stocks if s["is_broken_limit"]]

        lu_cnt = len(limit_up)
        ld_cnt = len(limit_down)
        br_cnt = len(broken_limit)
        broken_rate = round((br_cnt / (lu_cnt + br_cnt)) * 100.0, 1) if (lu_cnt + br_cnt) > 0 else 0.0
        total_amount_yi = round(sum(s["amount"] for s in stocks) / 1e8, 1)
        total_main_yi = round(sum(s["main_net_wan"] for s in stocks) / 10000.0, 1)

        # Board breakdown (all 5 boards!)
        boards_order = ["沪主板", "深主板", "创业板", "科创板", "北交所"]
        board_stats = []
        for b in boards_order:
            bs = [s for s in stocks if s["board"] == b]
            if not bs:
                board_stats.append({"board": b, "count": 0, "up": 0, "limit_up": 0, "avg_pct": 0.0})
                continue
            board_stats.append(
                {
                    "board": b,
                    "count": len(bs),
                    "up": sum(1 for s in bs if s["change_pct"] > 0),
                    "limit_up": sum(1 for s in bs if s["is_limit_up"]),
                    "avg_pct": round(sum(s["change_pct"] for s in bs) / len(bs), 2),
                }
            )

        # Market sentiment temperature (0 ~ 100)
        up_ratio = (up_cnt / total) if total > 0 else 0.5
        breadth_score = _clamp(up_ratio * 100.0)
        limit_balance = _clamp(50.0 + (lu_cnt - ld_cnt) * 0.9 - max(0.0, broken_rate - 28.0) * 0.6)
        avg_chg = (sum(s["change_pct"] for s in stocks) / total) if total > 0 else 0.0
        momentum_score = _clamp(50.0 + avg_chg * 14.0)
        temperature = round(_clamp(breadth_score * 0.45 + limit_balance * 0.35 + momentum_score * 0.20), 1)

        if temperature >= 80:
            temp_label, advice = "主升过热", "积极参与主线前排，警惕高位分歧"
        elif temperature >= 60:
            temp_label, advice = "偏暖活跃", "标准仓位 60%~75%，重点执行 A/B/C 策略"
        elif temperature >= 40:
            temp_label, advice = "震荡轮动", "控制仓位 30%~50%，优选尾盘潜伏与主线低吸"
        else:
            temp_label, advice = "冰点退潮", "强防守轻仓 <20%，谨防炸板核按钮"

        # Industry hotness map for stock resonance scoring
        sectors = snapshot.get("sectors") or {}
        industries = sectors.get("industries") or []
        concepts = sectors.get("concepts") or []
        hot_map: dict[str, float] = {}
        for idx, sec in enumerate(industries):
            rank_bonus = max(0.0, 20.0 - idx * 1.2)
            s_score = _clamp(50.0 + sec["change_pct"] * 8.0 + min(25.0, max(-15.0, sec["main_net_yi"] * 1.5)) + rank_bonus)
            hot_map[sec["name"]] = round(s_score, 1)
        self.hot_industries = hot_map

        # Limit-up top highlights grouped by industry
        lu_by_ind: dict[str, list[dict[str, Any]]] = {}
        for s in sorted(limit_up, key=lambda x: x["amount_wan"], reverse=True)[:50]:
            lu_by_ind.setdefault(s["industry"], []).append(
                {
                    "code": s["code"],
                    "name": s["name"],
                    "board": s["board"],
                    "price": s["price"],
                    "change_pct": s["change_pct"],
                    "amount_yi": round(s["amount_wan"] / 10000.0, 2),
                    "main_net_wan": s["main_net_wan"],
                }
            )
        limit_clusters = sorted(
            [{"industry": k, "count": len(v), "stocks": v[:6]} for k, v in lu_by_ind.items()],
            key=lambda x: x["count"],
            reverse=True,
        )[:8]

        self.overview = {
            "timestamp": snapshot.get("timestamp"),
            "source": snapshot.get("source"),
            "is_live": snapshot.get("is_live", False),
            "latency_ms": snapshot.get("latency_ms", 0),
            "phase": current_market_phase(),
            "indices": snapshot.get("indices") or [],
            "total_stocks": total,
            "up_count": up_cnt,
            "down_count": down_cnt,
            "flat_count": flat_cnt,
            "limit_up_count": lu_cnt,
            "limit_down_count": ld_cnt,
            "broken_limit_count": br_cnt,
            "broken_rate": broken_rate,
            "total_amount_yi": total_amount_yi,
            "total_main_yi": total_main_yi,
            "temperature": temperature,
            "temp_label": temp_label,
            "position_advice": advice,
            "board_stats": board_stats,
            "top_industries": industries[:15],
            "top_concepts": concepts[:15],
            "top_regions": (sectors.get("regions") or [])[:15],
            "all_sectors": {
                "industries": industries,
                "concepts": concepts,
                "regions": sectors.get("regions") or [],
            },
            "limit_clusters": limit_clusters,
        }

    def _mine_check(self, stock: dict[str, Any], mine_strict: bool) -> tuple[str, str, float]:
        """Return (status: pass|warn|blocked, note, penalty)."""
        news_info = self.news_score_map.get(stock["code"], {})
        if stock["is_st"]:
            return ("blocked" if mine_strict else "warn", "排雷拦截：ST / 退市风险股", -40.0)
        if news_info.get("is_mine"):
            return ("blocked" if mine_strict else "warn", "排雷红牌：近期触发立案/退市等重大利空公告", -45.0)
        if stock["amount_wan"] < 3000:
            return ("blocked" if mine_strict else "warn", "流动性不足：日成交额低于3000万元", -25.0)
        if news_info.get("score", 0.0) <= -15:
            return ("warn", f"利空警示：近期公告规则评分 {news_info['score']:.0f} 分（减持/预亏等）", -18.0)
        if stock["turnover"] > 28.0 and stock["change_pct"] < 3.0:
            return ("warn", f"高位巨量滞涨警示：换手率高达 {stock['turnover']}%", -12.0)
        return ("pass", "排雷通过：非ST、流动性充足、无重大利空红牌", 0.0)

    def _scan_anomalies(self, stocks: list[dict[str, Any]], now_ts: float) -> list[dict[str, Any]]:
        phase = current_market_phase()["phase"]
        settings = get_app_settings()
        mine_strict = settings.get("mine_strict", True)

        # Look back ~3 minutes in ring buffer if available
        past_map: dict[str, tuple[float, float]] = {}
        for ts, snap_compact in self.ring_buffer:
            if now_ts - ts >= 120:
                past_map = snap_compact
            else:
                break

        hot_set = {k for k, v in self.hot_industries.items() if v >= 72.0}
        newly_triggered: list[dict[str, Any]] = []
        now_str = datetime.now().strftime("%H:%M:%S")
        now_iso = datetime.now().isoformat(timespec="seconds")

        def _emit(s: dict[str, Any], atype: str, detail: str, score_est: float) -> None:
            key = (s["code"], atype)
            last = self.anomaly_cooldown.get(key, 0.0)
            if now_ts - last < 600:
                return
            self.anomaly_cooldown[key] = now_ts
            m_status, _, _ = self._mine_check(s, mine_strict)
            rec = {
                "time": now_str,
                "created_at": now_iso,
                "code": s["code"],
                "name": s["name"],
                "board": s["board"],
                "sector": s["industry"],
                "anomaly_type": atype,
                "detail": detail,
                "price": s["price"],
                "change_pct": s["change_pct"],
                "main_net_wan": s["main_net_wan"],
                "score": round(_clamp(score_est), 1),
                "is_mainline": s["industry"] in hot_set,
                "mine_pass": m_status != "blocked",
            }
            self.recent_anomalies.appendleft(rec)
            newly_triggered.append(rec)

        for s in stocks:
            if s["amount_wan"] < 2000:
                continue
            code = s["code"]
            prev = self.prev_stock_map.get(code)
            speed5 = s["speed_5m"]
            ring_jump = 0.0
            if code in past_map and past_map[code][0] > 0:
                ring_jump = ((s["price"] - past_map[code][0]) / past_map[code][0]) * 100.0

            # 1. 封板 / 炸板
            if prev:
                if s["is_limit_up"] and not prev["is_limit_up"]:
                    _emit(s, "封板/炸板", f"强势封板({s['board']})，主力净流 {s['main_net_wan']:.0f}万", 88 + min(10, s["main_net_pct"]))
                elif s["is_broken_limit"] and prev["is_limit_up"]:
                    _emit(s, "封板/炸板", f"涨停炸板提醒，当前回落至 {s['change_pct']:+.2f}%", 62)

            # 2. 短时脉冲急拉
            pulse = max(speed5, ring_jump)
            threshold = 3.2 if s["limit_pct"] >= 20 else 2.2
            if pulse >= threshold and s["vol_ratio"] >= 1.6 and s["change_pct"] > 0:
                _emit(
                    s,
                    "短时脉冲",
                    f"短时急拉 +{pulse:.2f}%，量比 {s['vol_ratio']}，主力净流 {s['main_net_wan']:+.0f}万",
                    74 + pulse * 3.0 + max(0, s["main_net_pct"]) * 0.7,
                )

            # 3. 大单突袭抢筹
            if s["main_net_wan"] >= 3500 and s["main_net_pct"] >= 10.0 and s["change_pct"] >= 1.5:
                _emit(
                    s,
                    "大单突袭",
                    f"主力大单净流入 +{s['main_net_wan']/10000:.2f}亿（占成交 {s['main_net_pct']:.1f}%）",
                    78 + min(18, s["main_net_pct"] * 0.8),
                )

            # 4. 放量突破
            if (
                s["change_pct"] >= 3.5
                and s["vol_ratio"] >= 2.0
                and 3.0 <= s["turnover"] <= 18.0
                and s["high"] > 0
                and (s["high"] - s["price"]) / s["high"] <= 0.012
                and s["main_net_wan"] > 1000
            ):
                _emit(
                    s,
                    "放量突破",
                    f"放量逼近日高，量比 {s['vol_ratio']}，换手 {s['turnover']}%",
                    76 + min(16, s["vol_ratio"] * 3.5),
                )

            # 5. 早盘竞价异动
            if phase == "auction" and s["change_pct"] >= 2.0 and s["amount_wan"] >= 2000:
                _emit(s, "早盘竞价", f"竞价高开 +{s['change_pct']:.2f}%，竞价额 {s['amount_wan']:.0f}万", 80 + s["change_pct"])

            # 6. 尾盘抢筹
            if (
                phase == "tail_session"
                and 1.5 <= s["change_pct"] <= 6.5
                and s["main_net_wan"] >= 1800
                and s["main_net_pct"] >= 6.0
            ):
                _emit(
                    s,
                    "尾盘抢筹",
                    f"尾盘资金持续净流入 +{s['main_net_wan']:.0f}万，涨幅温和 {s['change_pct']:+.2f}%",
                    80 + min(15, s["main_net_pct"]),
                )

        # Persist top new anomalies (cap batch to 25 per tick to keep SQLite tiny)
        if newly_triggered:
            with get_db() as conn:
                for rec in newly_triggered[:25]:
                    conn.execute(
                        """
                        INSERT INTO alert_logs
                        (code, name, board, sector, anomaly_type, detail, price, change_pct, score, is_mainline, mine_pass, created_at)
                        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                        """,
                        (
                            rec["code"],
                            rec["name"],
                            rec["board"],
                            rec["sector"],
                            rec["anomaly_type"],
                            rec["detail"],
                            rec["price"],
                            rec["change_pct"],
                            rec["score"],
                            1 if rec["is_mainline"] else 0,
                            1 if rec["mine_pass"] else 0,
                            rec["created_at"],
                        ),
                    )
        return newly_triggered

    def _score_stock_dimensions(self, s: dict[str, Any]) -> dict[str, Any]:
        """Compute transparent 5-dimension scores (0~100) for any stock."""
        # 1. Anomaly & momentum score
        speed_part = _clamp(50.0 + s["speed_5m"] * 12.0)
        chg_part = _clamp(48.0 + s["change_pct"] * 4.5)
        vr_part = _clamp(40.0 + min(4.0, s["vol_ratio"]) * 14.0)
        anomaly_score = round(_clamp(speed_part * 0.4 + chg_part * 0.35 + vr_part * 0.25), 1)

        # 2. Main fund vs retail flow score
        net_yi = s["main_net_wan"] / 10000.0
        fund_pct_part = _clamp(52.0 + s["main_net_pct"] * 3.0)
        fund_amt_part = _clamp(50.0 + net_yi * 18.0)
        retail_bonus = 8.0 if (s["main_net_wan"] > 0 and s["small_net_wan"] < 0) else 0.0
        fund_score = round(_clamp(fund_pct_part * 0.55 + fund_amt_part * 0.45 + retail_bonus), 1)

        # 3. Mainline sector resonance score
        sector_score = self.hot_industries.get(s["industry"], 55.0)

        # 4. Chip / intraday structure score
        chip_quick = estimate_quick_chip_metrics(s)
        chip_score = chip_quick["chip_score"]

        # 5. Local announcement keyword catalyst score
        news_info = self.news_score_map.get(s["code"], {})
        raw_news = float(news_info.get("score", 0.0))
        news_score = round(_clamp(55.0 + raw_news * 1.4), 1)

        return {
            "anomaly": anomaly_score,
            "fund": fund_score,
            "sector": round(sector_score, 1),
            "chip": chip_score,
            "news": news_score,
            "raw_news_score": round(raw_news, 1),
            "news_items": news_info.get("items", []),
            "quick_chip": chip_quick,
        }

    def _compute_strategies_and_leaderboard(self, stocks: list[dict[str, Any]]) -> None:
        settings = get_app_settings()
        mine_strict = settings.get("mine_strict", True)
        global_boards = set(settings.get("boards_enabled") or ["沪主板", "深主板", "创业板", "科创板", "北交所"])
        cfgs = get_strategy_configs()

        picks_by_strat: dict[str, list[dict[str, Any]]] = {"A": [], "B": [], "C": []}
        # Track best multi-strategy resonance for the Buy Leaderboard
        lb_candidates: dict[str, dict[str, Any]] = {}

        for s in stocks:
            if s["board"] not in global_boards:
                continue
            if s["amount_wan"] < 3000:
                continue

            mine_status, mine_note, mine_penalty = self._mine_check(s, mine_strict)
            if mine_status == "blocked":
                continue

            dims = self._score_stock_dimensions(s)
            qc = dims["quick_chip"]

            for stype in ("A", "B", "C"):
                cfg = cfgs.get(stype, {})
                flt = cfg.get("filters", {})
                w = cfg.get("weights", {"anomaly": 20, "fund": 20, "sector": 20, "chip": 20, "news": 20})
                boards = set(flt.get("boards") or global_boards)
                if s["board"] not in boards:
                    continue
                if s["amount_wan"] < flt.get("min_amount_wan", 5000):
                    continue
                if not (flt.get("min_change_pct", -10) <= s["change_pct"] <= flt.get("max_change_pct", 30)):
                    continue

                # Strategy-specific structural gating & bonuses
                bonus = 0.0
                reasons: list[str] = []

                if stype == "A":
                    if s["vol_ratio"] < flt.get("min_vol_ratio", 1.3):
                        continue
                    # Avoid dead unbuyable one-word limit-up boards
                    if s["is_limit_up"] and s["open"] == s["high"] == s["low"]:
                        continue
                    if s["speed_5m"] >= 1.5:
                        reasons.append(f"5分涨速+{s['speed_5m']}%")
                        bonus += 4.0
                    if s["is_limit_up"]:
                        reasons.append("强势封板")
                        bonus += 3.0
                    elif qc["pos_ratio"] >= 0.78:
                        reasons.append("逼近日内高点")
                        bonus += 2.5
                elif stype == "B":
                    if not (flt.get("min_turnover", 2.0) <= s["turnover"] <= flt.get("max_turnover", 18.0)):
                        continue
                    if qc["pos_ratio"] < 0.60:
                        continue
                    if s["main_net_wan"] > 0:
                        reasons.append(f"温和上涨+{s['change_pct']}%")
                        bonus += 3.5
                    if qc["pos_ratio"] >= 0.75:
                        reasons.append("全天承接稳健")
                        bonus += 3.0
                elif stype == "C":
                    # Event-driven or sustained trend + fund inflow
                    if dims["raw_news_score"] <= 0 and s["main_net_wan"] < 1500:
                        continue
                    if dims["raw_news_score"] >= 12:
                        reasons.append(f"公告催化+{dims['raw_news_score']:.0f}分")
                        bonus += 6.0
                    if s["main_net_wan"] >= 2000 and s["small_net_wan"] < 0:
                        reasons.append("主力吸筹·散户交筹")
                        bonus += 3.0

                w_sum = sum(w.values()) or 100.0
                base_score = (
                    dims["anomaly"] * w.get("anomaly", 20)
                    + dims["fund"] * w.get("fund", 20)
                    + dims["sector"] * w.get("sector", 20)
                    + dims["chip"] * w.get("chip", 20)
                    + dims["news"] * w.get("news", 20)
                ) / w_sum

                total_score = round(_clamp(base_score + bonus + mine_penalty), 1)
                if total_score < flt.get("min_score", 70):
                    continue

                if s["main_net_wan"] >= 2000:
                    reasons.append(f"主力净入{s['main_net_wan']/10000:.2f}亿({s['main_net_pct']:.1f}%)")
                if dims["sector"] >= 72:
                    reasons.append(f"主线板块[{s['industry']}]共振")
                if s["main_net_wan"] > 0 and s["small_net_wan"] < 0 and "主力吸筹·散户交筹" not in reasons:
                    reasons.append("大户流入/散户流出")
                if dims["raw_news_score"] >= 8 and not any("公告" in r for r in reasons):
                    reasons.append(f"利好公告+{dims['raw_news_score']:.0f}分")
                if not reasons:
                    reasons.append(f"量比{s['vol_ratio']} · 换手{s['turnover']}%")

                item = {
                    "strategy": stype,
                    "code": s["code"],
                    "name": s["name"],
                    "board": s["board"],
                    "sector": s["industry"],
                    "price": s["price"],
                    "change_pct": s["change_pct"],
                    "vol_ratio": s["vol_ratio"],
                    "turnover": s["turnover"],
                    "amount_yi": round(s["amount_wan"] / 10000.0, 2),
                    "main_net_wan": s["main_net_wan"],
                    "main_net_pct": s["main_net_pct"],
                    "small_net_wan": s["small_net_wan"],
                    "speed_5m": s["speed_5m"],
                    "est_profit_pct": qc["est_profit_pct"],
                    "score": total_score,
                    "breakdown": {
                        "anomaly": dims["anomaly"],
                        "fund": dims["fund"],
                        "sector": dims["sector"],
                        "chip": dims["chip"],
                        "news": dims["news"],
                    },
                    "reasons": reasons[:4],
                    "mine_status": mine_status,
                    "mine_note": mine_note,
                    "support": qc["support"],
                    "resistance": qc["resistance"],
                    "stop_loss": qc["stop_loss"],
                    "raw_news_score": dims["raw_news_score"],
                }
                picks_by_strat[stype].append(item)

                # Accumulate into Short-Term Buy Recommendation Leaderboard
                code = s["code"]
                if code not in lb_candidates:
                    lb_candidates[code] = {
                        **item,
                        "matched_strategies": [stype],
                        "best_strategy": stype,
                        "best_score": total_score,
                    }
                else:
                    cur = lb_candidates[code]
                    cur["matched_strategies"].append(stype)
                    if total_score > cur["best_score"]:
                        cur["best_score"] = total_score
                        cur["best_strategy"] = stype
                        cur["reasons"] = list(dict.fromkeys(item["reasons"] + cur["reasons"]))[:4]

        for stype in ("A", "B", "C"):
            picks_by_strat[stype].sort(key=lambda x: (x["score"], x["main_net_wan"]), reverse=True)
            self.strategy_picks[stype] = picks_by_strat[stype][:60]

        # Build unified "股票短线推荐购买排行榜"
        lb_list: list[dict[str, Any]] = []
        for cand in lb_candidates.values():
            # Multi-strategy resonance bonus (+3.5 per additional strategy matched)
            res_bonus = (len(cand["matched_strategies"]) - 1) * 3.5
            buy_score = round(_clamp(cand["best_score"] + res_bonus), 1)
            if buy_score >= 86:
                buy_rating = "强烈关注"
            elif buy_score >= 79:
                buy_rating = "重点跟踪"
            else:
                buy_rating = "逢低观察"

            price = cand["price"]
            entry_low = round(max(cand["support"], price * 0.985), 2)
            entry_high = round(price * 1.01, 2)
            target_price = cand["resistance"]
            stop_loss = cand["stop_loss"]
            risk = max(0.01, price - stop_loss)
            reward = max(0.01, target_price - price)
            expected_rr = round(reward / risk, 2)

            lb_list.append(
                {
                    **cand,
                    "buy_score": buy_score,
                    "buy_rating": buy_rating,
                    "entry_zone": f"{entry_low:.2f} ~ {entry_high:.2f}",
                    "target_price": target_price,
                    "expected_rr": expected_rr,
                }
            )

        lb_list.sort(key=lambda x: (x["buy_score"], len(x["matched_strategies"]), x["main_net_wan"]), reverse=True)
        m_temp = float(self.overview.get("temperature", 50.0))
        t_label = str(self.overview.get("temp_label", ""))
        top50 = lb_list[:50]
        for idx, row in enumerate(top50, start=1):
            row["rank"] = idx
            row["analysis"] = build_stock_reason_analysis(row, market_temp=m_temp, temp_label=t_label)
        self.buy_leaderboard = top50
        self.daily_reason_summary = build_daily_reason_summary(top50, market_temp=m_temp, temp_label=t_label)

    def get_stock_enriched_base(self, code: str) -> dict[str, Any] | None:
        s = self.stock_map.get(code)
        if not s:
            return None
        settings = get_app_settings()
        mine_status, mine_note, _ = self._mine_check(s, settings.get("mine_strict", True))
        dims = self._score_stock_dimensions(s)
        total_score = round(
            _clamp(
                dims["anomaly"] * 0.25
                + dims["fund"] * 0.25
                + dims["sector"] * 0.20
                + dims["chip"] * 0.15
                + dims["news"] * 0.15
            ),
            1,
        )
        # Flow split percentages for visual bar
        abs_total = (
            abs(s["super_big_net_wan"])
            + abs(s["big_net_wan"])
            + abs(s["mid_net_wan"])
            + abs(s["small_net_wan"])
        ) or 1.0
        flow_split = {
            "super_big": round(abs(s["super_big_net_wan"]) / abs_total * 100.0, 1),
            "big": round(abs(s["big_net_wan"]) / abs_total * 100.0, 1),
            "mid": round(abs(s["mid_net_wan"]) / abs_total * 100.0, 1),
            "small": round(abs(s["small_net_wan"]) / abs_total * 100.0, 1),
        }
        base = {
            **s,
            "score": total_score,
            "breakdown": {
                "anomaly": dims["anomaly"],
                "fund": dims["fund"],
                "sector": dims["sector"],
                "chip": dims["chip"],
                "news": dims["news"],
            },
            "mine_status": mine_status,
            "mine_note": mine_note,
            "news_items": dims["news_items"],
            "raw_news_score": dims["raw_news_score"],
            "flow_split": flow_split,
            "est_profit_pct": dims["quick_chip"]["est_profit_pct"],
            "support": dims["quick_chip"]["support"],
            "resistance": dims["quick_chip"]["resistance"],
            "stop_loss": dims["quick_chip"]["stop_loss"],
        }
        m_temp = float(self.overview.get("temperature", 50.0))
        t_label = str(self.overview.get("temp_label", ""))
        base["analysis"] = build_stock_reason_analysis(base, market_temp=m_temp, temp_label=t_label)
        return base
