from collections import Counter
from typing import Any


def build_stock_reason_analysis(
    item: dict[str, Any],
    market_temp: float = 50.0,
    temp_label: str = "",
) -> dict[str, Any]:
    """Generate transparent, data-backed short-term buy recommendation reason analysis."""
    bd = item.get("breakdown") or {}
    s_anom = float(bd.get("anomaly", 60))
    s_fund = float(bd.get("fund", 60))
    s_sec = float(bd.get("sector", 60))
    s_chip = float(bd.get("chip", 60))
    s_news = float(bd.get("news", 55))

    price = float(item.get("price", 0))
    chg = float(item.get("change_pct", 0))
    speed5 = float(item.get("speed_5m", 0))
    vr = float(item.get("vol_ratio", 0))
    tr = float(item.get("turnover", 0))
    main_wan = float(item.get("main_net_wan", 0))
    main_pct = float(item.get("main_net_pct", 0))
    small_wan = float(item.get("small_net_wan", 0))
    est_profit = float(item.get("est_profit_pct", 70))
    raw_news = float(item.get("raw_news_score", 0))
    sector = str(item.get("sector") or item.get("industry") or "未分类")
    board = str(item.get("board") or "")
    matched = item.get("matched_strategies") or ([item["strategy"]] if item.get("strategy") else ["A"])
    buy_score = float(item.get("buy_score", item.get("score", 75)))
    buy_rating = str(item.get("buy_rating", "重点跟踪"))
    stop_loss = float(item.get("stop_loss", round(price * 0.95, 2)))
    target = float(item.get("target_price", item.get("resistance", round(price * 1.06, 2))))

    drivers: list[dict[str, Any]] = []

    # 1. 量价异动维度
    if s_anom >= 78:
        anom_level = "strong"
        anom_title = "量价动能强劲，短线资金主动点火"
    elif s_anom >= 65:
        anom_level = "good"
        anom_title = "量价配合温和，呈稳步上行态势"
    else:
        anom_level = "neutral"
        anom_title = "日内脉冲较温和，偏低吸潜伏形态"
    drivers.append(
        {
            "dim": "量价异动",
            "score": round(s_anom, 1),
            "level": anom_level,
            "title": anom_title,
            "detail": f"当前涨跌幅 {chg:+.2f}%，5分钟涨速 {speed5:+.2f}%，量比 {vr:.2f}，换手率 {tr:.2f}%。",
        }
    )

    # 2. 主力资金与散户博弈维度
    net_str = f"{main_wan / 10000:+.2f}亿元" if abs(main_wan) >= 10000 else f"{main_wan:+.0f}万元"
    if main_wan > 0 and small_wan < 0:
        fund_level = "strong"
        fund_title = "主力大单吸筹 + 散户交筹（良性筹码交换）"
        fund_detail = f"主力净流入 {net_str}（占成交 {main_pct:.1f}%），同时小单散户呈净流出，大户承接意愿明确。"
    elif main_wan > 0:
        fund_level = "good"
        fund_title = "主力资金净流入，具备增量买盘支撑"
        fund_detail = f"主力净流入 {net_str}（净占比 {main_pct:.1f}%），场内活跃资金正积极介入。"
    else:
        fund_level = "neutral"
        fund_title = "主力资金小幅分歧，靠结构与板块带动"
        fund_detail = f"主力净流 {net_str}（占比 {main_pct:.1f}%），需重点观察后续大单回流持续性。"
    drivers.append(
        {
            "dim": "资金博弈",
            "score": round(s_fund, 1),
            "level": fund_level,
            "title": fund_title,
            "detail": fund_detail,
        }
    )

    # 3. 板块共振维度
    if s_sec >= 75:
        sec_level = "strong"
        sec_title = f"属于当日强势主线板块「{sector}」"
        sec_detail = f"板块强度评分 {s_sec:.1f}，板块效应显著，个股走强具备群体共振与次日溢价基础。"
    elif s_sec >= 62:
        sec_level = "good"
        sec_title = f"所属「{sector}」板块偏暖配合"
        sec_detail = f"板块强度评分 {s_sec:.1f}，板块整体翻红支撑个股活跃，可关注板块内龙头联动。"
    else:
        sec_level = "neutral"
        sec_title = f"「{sector}」非强主线，属个股独立走强"
        sec_detail = f"板块强度评分 {s_sec:.1f}，个股独立性较强，建议控制仓位谨防孤立冲高回落。"
    drivers.append(
        {
            "dim": "板块共振",
            "score": round(s_sec, 1),
            "level": sec_level,
            "title": sec_title,
            "detail": sec_detail,
        }
    )

    # 4. 筹码与日内承接维度
    if s_chip >= 78:
        chip_level = "strong"
        chip_title = "日内承接稳健，换手处于黄金健康区间"
    elif s_chip >= 64:
        chip_level = "good"
        chip_title = "筹码结构尚可，上方阻力相对可控"
    else:
        chip_level = "neutral"
        chip_title = "换手偏高或偏低，需警惕上方套牢盘抛压"
    drivers.append(
        {
            "dim": "筹码结构",
            "score": round(s_chip, 1),
            "level": chip_level,
            "title": chip_title,
            "detail": f"估算获利盘约 {est_profit:.1f}%，参考支撑位 {float(item.get('support', stop_loss)):.2f}，上方压力位 {target:.2f}。",
        }
    )

    # 5. 公告与事件催化维度
    if raw_news >= 12:
        news_level = "strong"
        news_title = f"近期命中重大利好公告/电报（+{raw_news:.0f}分）"
        news_detail = "纯本地关键词规则识别到业绩预增/重大合同/回购等事件催化，基本面与资金面形成共振。"
    elif raw_news > 0:
        news_level = "good"
        news_title = f"存在正向消息催化（+{raw_news:.0f}分）"
        news_detail = "近期公告或财联社电报偏暖，对短线情绪有一定加分作用。"
    else:
        news_level = "neutral"
        news_title = "纯量价与资金面驱动（无明显公告催化）"
        news_detail = "近10日未命中利好公告词典，也未触发排雷红牌，属于纯短线资金博弈型机会。"
    drivers.append(
        {
            "dim": "公告催化",
            "score": round(s_news, 1),
            "level": news_level,
            "title": news_title,
            "detail": news_detail,
        }
    )

    # Build concise one-sentence headline
    top_dims = sorted(drivers, key=lambda x: x["score"], reverse=True)[:2]
    top_dim_names = " + ".join(d["dim"] for d in top_dims)
    strat_tag = "+".join(matched)
    if len(matched) >= 2:
        headline = (
            f"策略 {strat_tag} 多维共振（{buy_score:.1f}分·{buy_rating}），由「{top_dim_names}」核心驱动，"
            f"{board}[{sector}]主力净流 {net_str}，具备较高短线博弈性价比。"
        )
    else:
        headline = (
            f"命中策略 {strat_tag}（{buy_score:.1f}分·{buy_rating}），核心优势在「{top_dim_names}」，"
            f"所属[{sector}]主力净流 {net_str}，建议结合参考买点分批跟踪。"
        )

    # Strategy fit guidance
    fits = []
    if "A" in matched:
        fits.append("策略A(强势追击)：适合关注分时回踩均价线低吸或放量突破确认，不建议脱离均线过远无脑追高")
    if "B" in matched:
        fits.append("策略B(尾盘潜伏)：涨幅温和且承接良好，适合 14:30~14:55 确认尾盘不跳水后潜伏，博次日早盘溢价")
    if "C" in matched:
        fits.append("策略C(事件/趋势)：资金与趋势支撑较稳，可按 3~10 日波段节奏依托 5/10 日均线持有")
    strategy_fit = "；".join(fits) if fits else "建议结合分时承接与大盘情绪择机低吸。"

    # Transparent risk warnings
    risks: list[str] = []
    if market_temp < 40:
        risks.append(f"大盘情绪警示：当前大盘温度仅 {market_temp:.1f}°（{temp_label or '冰点退潮'}），弱市接力容错率低，务必轻仓快进快出")
    elif market_temp < 55:
        risks.append(f"震荡轮动警示：当前大盘温度 {market_temp:.1f}°，板块轮动较快，切忌盲目追高，优先回踩低吸")
    if chg >= 8.5:
        risks.append(f"短期获利盘风险：当日已大涨 {chg:+.2f}%，若次日高开过多易引发获利回吐，注意分批止盈")
    if tr >= 18.0:
        risks.append(f"高换手分歧风险：换手率达 {tr:.2f}%，多空分歧加大，跌破分时均价线或止损位 {stop_loss:.2f} 需果断风控")
    if item.get("mine_status") == "warn":
        risks.append(str(item.get("mine_note") or "触发排雷黄色提醒，请核查近期公告"))
    if not risks:
        risks.append(f"常规交易风控：严格以 {stop_loss:.2f} 作为参考防守止损线，上方压力位 {target:.2f} 附近注意观察量能是否跟进")

    return {
        "headline": headline,
        "primary_driver": top_dims[0]["dim"],
        "drivers": drivers,
        "strategy_fit": strategy_fit,
        "risk_warnings": risks,
    }


def build_daily_reason_summary(
    items: list[dict[str, Any]],
    market_temp: float = 50.0,
    temp_label: str = "",
) -> dict[str, Any]:
    """Aggregate macro reason attribution across the entire daily Top-50 leaderboard."""
    total = len(items)
    if total == 0:
        return {
            "total": 0,
            "market_temp": market_temp,
            "temp_label": temp_label,
            "multi_strategy_pct": 0.0,
            "driver_stats": [],
            "top_sectors": [],
            "daily_conclusion": "当前榜单暂无入选标的，建议耐心等待市场放量信号。",
        }

    # Ensure breakdown/analysis metrics are counted cleanly
    cnt_fund = 0
    cnt_sector = 0
    cnt_anom = 0
    cnt_chip = 0
    cnt_news = 0
    cnt_multi = 0
    sec_counter: Counter[str] = Counter()
    board_counter: Counter[str] = Counter()

    for it in items:
        bd = it.get("breakdown") or {}
        if float(bd.get("fund", 0)) >= 75 or float(it.get("main_net_wan", 0)) >= 3000:
            cnt_fund += 1
        if float(bd.get("sector", 0)) >= 72:
            cnt_sector += 1
        if float(bd.get("anomaly", 0)) >= 75 or float(it.get("change_pct", 0)) >= 4.0:
            cnt_anom += 1
        if float(bd.get("chip", 0)) >= 75:
            cnt_chip += 1
        if float(it.get("raw_news_score", 0)) > 0 or float(bd.get("news", 55)) >= 65:
            cnt_news += 1
        if len(it.get("matched_strategies") or []) >= 2:
            cnt_multi += 1
        sec_counter[str(it.get("sector") or "未分类")] += 1
        board_counter[str(it.get("board") or "其他")] += 1

    driver_stats = [
        {"name": "主力资金强流入驱动", "count": cnt_fund, "pct": round(cnt_fund / total * 100, 1)},
        {"name": "量价异动突破驱动", "count": cnt_anom, "pct": round(cnt_anom / total * 100, 1)},
        {"name": "主线板块共振驱动", "count": cnt_sector, "pct": round(cnt_sector / total * 100, 1)},
        {"name": "筹码承接健康驱动", "count": cnt_chip, "pct": round(cnt_chip / total * 100, 1)},
        {"name": "公告/快讯事件催化", "count": cnt_news, "pct": round(cnt_news / total * 100, 1)},
    ]
    driver_stats.sort(key=lambda x: x["pct"], reverse=True)

    top_sectors = [
        {"sector": sec, "count": cnt, "pct": round(cnt / total * 100, 1)}
        for sec, cnt in sec_counter.most_common(6)
    ]
    top_boards = [
        {"board": b, "count": cnt}
        for b, cnt in board_counter.most_common(5)
    ]
    multi_pct = round(cnt_multi / total * 100, 1)

    sec_text = "、".join(f"{s['sector']}({s['count']}只)" for s in top_sectors[:3])
    top_drv = driver_stats[0]
    second_drv = driver_stats[1]

    if market_temp >= 65:
        env_advice = "市场情绪偏暖活跃，可重点聚焦前排主线共振与强势突破机会"
    elif market_temp >= 45:
        env_advice = "市场处于震荡轮动格局，建议优先挑选多策略共振标的并逢低承接，避免无脑追高"
    else:
        env_advice = "当前大盘温度偏低处于防守冰点区，榜单以逆势抱团与资金防御标的为主，建议严控总仓位"

    daily_conclusion = (
        f"当日榜单共入选 {total} 只短线标的（多策略共振占比 {multi_pct}%），推荐核心集中于「{sec_text}」方向。"
        f"从归因结构看，最主要推力为「{top_drv['name']}（{top_drv['pct']}%）」与「{second_drv['name']}（{second_drv['pct']}%）」。"
        f"结合当前大盘温度 {market_temp:.1f}°（{temp_label or '中性'}），{env_advice}。"
    )

    return {
        "total": total,
        "market_temp": round(float(market_temp), 1),
        "temp_label": temp_label,
        "multi_strategy_pct": multi_pct,
        "driver_stats": driver_stats,
        "top_sectors": top_sectors,
        "top_boards": top_boards,
        "daily_conclusion": daily_conclusion,
    }
