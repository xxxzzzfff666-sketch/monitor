import asyncio
import hashlib
import json
import re
from datetime import datetime
from typing import Any

import httpx

from app.db.database import get_db

HEADERS = {
    "User-Agent": (
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
        "(KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36"
    ),
}

HTML_TAG_RE = re.compile(r"<[^>]+>")

INTL_KEYWORDS = (
    "美联储", "鲍威尔", "美股", "纳斯达克", "纳指", "道琼斯", "道指", "标普",
    "美国", "特朗普", "白宫", "华尔街", "欧央行", "欧元区", "欧洲", "英国央行",
    "日本央行", "日元", "日经", "韩国", "中东", "伊朗", "以色列", "俄乌", "俄罗斯",
    "OPEC", "欧佩克", "英伟达", "NVIDIA", "苹果", "微软", "谷歌", "特斯拉", "OpenAI",
    "非农", "美国CPI", "PCE", "美债", "美元指数", "现货黄金", "现货白银", "COMEX",
    "布伦特", "WTI", "国际油价", "关税", "贸易战", "地缘", "美联储降息", "美联储加息",
)

DOMESTIC_KEYWORDS = (
    "央行", "人民银行", "国务院", "发改委", "财政部", "证监会", "金融监管总局",
    "工信部", "商务部", "国家统计局", "政治局", "国常会", "沪深", "A股", "北交所",
    "创业板", "科创板", "上交所", "深交所", "社融", "LPR", "MLF", "逆回购",
    "降准", "中国", "国内", "我国", "港股", "恒生", "香港交易所",
)

MAJOR_KEYWORDS = (
    "降准", "降息", "加息", "美联储", "政治局", "国务院", "国常会", "证监会",
    "重磅", "突发", "关税", "制裁", "停火", "非农", "CPI", "GDP", "PMI",
    "熔断", "暴涨", "暴跌", "历史新高", "重大突破", "万亿", "特别国债",
    "平准基金", "印花税", "全面注册制", "退市", "停牌核查",
)

BULLISH_WORDS = ("利好", "大涨", "涨超", "暴涨", "降准", "降息", "超预期", "刺激", "补贴", "新高", "突破", "回暖", "增长", "增持", "回购", "停火", "缓和")
BEARISH_WORDS = ("利空", "大跌", "跌超", "暴跌", "加息", "关税", "制裁", "立案", "退市", "违约", "风险警示", "衰退", "缩水", "冲突升级", "下调")

SECTOR_MAP = [
    ("贵金属/黄金", ("黄金", "白银", "金价", "COMEX", "贵金属")),
    ("油气/化工", ("原油", "油价", "布伦特", "WTI", "OPEC", "欧佩克", "天然气")),
    ("算力/AI芯片", ("英伟达", "OpenAI", "大模型", "算力", "AI", "人工智能", "光模块", "CPO", "芯片", "半导体")),
    ("人形机器人", ("机器人", "具身智能", "特斯拉Optimus", "宇树")),
    ("新能源/电池", ("锂电", "固态电池", "光伏", "储能", "新能源汽车", "电动车", "特斯拉")),
    ("券商/大金融", ("降准", "降息", "印花税", "证监会", "资本市场", "券商", "银行", "险资", "社融", "LPR")),
    ("房地产/基建", ("房地产", "楼市", "房贷", "城中村", "基建", "特别国债")),
    ("消费/医药", ("消费", "以旧换新", "白酒", "免税", "创新药", "医保", "医药")),
    ("军工/航运", ("军工", "国防", "中东", "红海", "航运", "集运", "冲突")),
]


def _clean_text(s: str) -> str:
    return HTML_TAG_RE.sub("", s or "").replace("\r", " ").replace("\n", " ").strip()


def _dedup_uid(title: str, content: str, pub_date: str) -> str:
    norm = re.sub(r"[\s，。！？：；、“”\"'【】\[\]()（）]", "", (title or content))[:26]
    raw = f"{pub_date[:10]}|{norm}"
    return hashlib.md5(raw.encode("utf-8")).hexdigest()


def classify_global_news(
    title: str,
    content: str,
    channels: list[str] | None = None,
    raw_importance: int = 1,
) -> dict[str, Any]:
    text = f"{title} {content}"
    ch_set = set(channels or [])

    intl_hits = sum(1 for k in INTL_KEYWORDS if k in text)
    dom_hits = sum(1 for k in DOMESTIC_KEYWORDS if k in text)

    if intl_hits > dom_hits or ("us-stock-channel" in ch_set) or ("forex-channel" in ch_set and dom_hits == 0):
        region = "international"
    elif dom_hits > 0 or ("a-stock-channel" in ch_set):
        region = "domestic"
    elif "国际" in ch_set or "global-channel" in ch_set:
        region = "international" if intl_hits >= 1 else "domestic"
    else:
        region = "domestic"

    # Category
    if any(k in text for k in ("美联储", "欧央行", "日本央行", "央行", "降准", "降息", "加息", "LPR", "MLF", "逆回购", "利率")):
        category = "央行利率"
    elif any(k in text for k in ("国务院", "发改委", "财政部", "政治局", "国常会", "统计局", "GDP", "CPI", "PMI", "社融", "财政")):
        category = "宏观政策"
    elif any(k in text for k in ("黄金", "白银", "原油", "布伦特", "WTI", "铜", "大宗", "汇率", "美元", "人民币", "日元", "美债")):
        category = "大宗汇率"
    elif any(k in text for k in ("美股", "纳斯达克", "道指", "标普", "英伟达", "苹果", "微软", "特斯拉", "OpenAI", "华尔街")):
        category = "美股科技"
    elif region == "international" and any(k in text for k in ("特朗普", "白宫", "关税", "制裁", "中东", "俄乌", "欧盟", "贸易")):
        category = "国际政经"
    elif any(k in text for k in ("A股", "沪指", "深成指", "创业板", "证监会", "涨停", "跌停", "公告", "港股", "北交所")):
        category = "A股要闻"
    else:
        category = "行业动态"

    # Importance 1=normal, 2=important, 3=breaking major
    imp = max(1, min(3, int(raw_importance)))
    major_hits = sum(1 for k in MAJOR_KEYWORDS if k in text)
    if major_hits >= 2:
        imp = 3
    elif major_hits == 1 and imp < 2:
        imp = 2

    # Sentiment impact
    b_hits = sum(1 for k in BULLISH_WORDS if k in text)
    s_hits = sum(1 for k in BEARISH_WORDS if k in text)
    if b_hits > s_hits:
        impact = "bullish"
    elif s_hits > b_hits:
        impact = "bearish"
    else:
        impact = "neutral"

    # Impacted A-share sectors
    sectors = [sec for sec, kws in SECTOR_MAP if any(kw in text for kw in kws)][:3]

    return {
        "region": region,
        "category": category,
        "importance": imp,
        "impact": impact,
        "impact_sectors": sectors,
    }


class GlobalNewsCollector:
    """Real-time 7x24 domestic + international financial news aggregator (WSCN + 10jqka + Sina)."""

    WSCN_URL = "https://api-one-wscn.awtmt.com/apiv1/content/lives"
    THS_URL = "https://news.10jqka.com.cn/tapp/news/push/stock/"
    SINA_URL = "https://zhibo.sina.com.cn/api/zhibo/feed"

    async def fetch_and_store(self) -> int:
        async with httpx.AsyncClient(headers=HEADERS, timeout=8.0, trust_env=False, follow_redirects=True) as client:
            w_global, w_astock, ths, sina = await asyncio.gather(
                self._fetch_wscn(client, "global-channel", 35),
                self._fetch_wscn(client, "a-stock-channel", 25),
                self._fetch_ths(client, 30),
                self._fetch_sina(client, 30),
            )

        all_items = w_global + w_astock + ths + sina
        if not all_items:
            return 0

        inserted = 0
        with get_db() as conn:
            for it in all_items:
                meta = classify_global_news(
                    it["title"],
                    it["content"],
                    it.get("channels"),
                    it.get("raw_importance", 1),
                )
                uid = _dedup_uid(it["title"], it["content"], it["published_at"])
                cur = conn.execute(
                    """
                    INSERT OR IGNORE INTO global_news
                    (uid, region, category, importance, impact, impact_sectors_json, source, title, content, url, published_at)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    (
                        uid,
                        meta["region"],
                        meta["category"],
                        meta["importance"],
                        meta["impact"],
                        json.dumps(meta["impact_sectors"], ensure_ascii=False),
                        it["source"],
                        it["title"][:160],
                        it["content"][:500],
                        it.get("url", ""),
                        it["published_at"],
                    ),
                )
                if cur.rowcount > 0:
                    inserted += 1
        return inserted

    async def _fetch_wscn(self, client: httpx.AsyncClient, channel: str, limit: int) -> list[dict[str, Any]]:
        out: list[dict[str, Any]] = []
        try:
            resp = await client.get(self.WSCN_URL, params={"channel": channel, "client": "pc", "limit": limit})
            items = resp.json().get("data", {}).get("items") or []
            for row in items:
                content = _clean_text(row.get("content_text") or row.get("content") or "")
                title = _clean_text(row.get("title") or "")
                if not content and not title:
                    continue
                if not title:
                    # Extract first sentence/clause as concise headline
                    m = re.match(r"^【([^】]{4,80})】", content)
                    title = m.group(1) if m else content[:60]
                ts = row.get("display_time")
                pub = (
                    datetime.fromtimestamp(int(ts)).strftime("%Y-%m-%d %H:%M:%S")
                    if ts
                    else datetime.now().strftime("%Y-%m-%d %H:%M:%S")
                )
                raw_score = int(row.get("score") or 1)
                imp = 3 if raw_score >= 3 else (2 if raw_score == 2 else 1)
                out.append(
                    {
                        "source": "华尔街见闻",
                        "title": title,
                        "content": content,
                        "url": str(row.get("uri") or ""),
                        "published_at": pub,
                        "channels": list(row.get("channels") or [channel]),
                        "raw_importance": imp,
                    }
                )
        except Exception:
            pass
        return out

    async def _fetch_ths(self, client: httpx.AsyncClient, limit: int) -> list[dict[str, Any]]:
        out: list[dict[str, Any]] = []
        try:
            resp = await client.get(
                self.THS_URL,
                params={"page": 1, "tag": "", "track": "website", "pagesize": limit},
            )
            items = resp.json().get("data", {}).get("list") or []
            for row in items:
                title = _clean_text(row.get("title") or "")
                content = _clean_text(row.get("digest") or title)
                if not title and not content:
                    continue
                ts = row.get("ctime")
                pub = (
                    datetime.fromtimestamp(int(ts)).strftime("%Y-%m-%d %H:%M:%S")
                    if ts
                    else datetime.now().strftime("%Y-%m-%d %H:%M:%S")
                )
                imp = 3 if (str(row.get("color")) == "2" or int(row.get("import") or 0) >= 2) else (
                    2 if int(row.get("import") or 0) >= 1 else 1
                )
                out.append(
                    {
                        "source": "同花顺7×24",
                        "title": title or content[:60],
                        "content": content,
                        "url": str(row.get("url") or ""),
                        "published_at": pub,
                        "channels": ["a-stock-channel"],
                        "raw_importance": imp,
                    }
                )
        except Exception:
            pass
        return out

    async def _fetch_sina(self, client: httpx.AsyncClient, limit: int) -> list[dict[str, Any]]:
        out: list[dict[str, Any]] = []
        try:
            resp = await client.get(
                self.SINA_URL,
                params={"page": 1, "page_size": limit, "zhibo_id": 152, "tag_id": 0, "dire": "f", "dpc": 1},
            )
            items = resp.json().get("result", {}).get("data", {}).get("feed", {}).get("list") or []
            for row in items:
                content = _clean_text(row.get("rich_text") or "")
                if not content:
                    continue
                m = re.match(r"^【([^】]{4,80})】", content)
                title = m.group(1) if m else content[:60]
                pub = str(row.get("create_time") or datetime.now().strftime("%Y-%m-%d %H:%M:%S"))[:19]
                tags = [str(t.get("name", "")) for t in (row.get("tag") or []) if isinstance(t, dict)]
                is_focus = int(row.get("is_focus") or 0) >= 1 or int(row.get("top_value") or 0) >= 1
                out.append(
                    {
                        "source": "新浪财经7×24",
                        "title": title,
                        "content": content,
                        "url": str(row.get("docurl") or ""),
                        "published_at": pub,
                        "channels": tags,
                        "raw_importance": 2 if is_focus else 1,
                    }
                )
        except Exception:
            pass
        return out


def query_global_news(
    region: str = "all",
    category: str = "全部",
    importance_min: int = 1,
    q: str = "",
    limit: int = 80,
) -> dict[str, Any]:
    with get_db() as conn:
        conds = ["importance >= ?"]
        params: list[Any] = [importance_min]
        if region in ("domestic", "international"):
            conds.append("region = ?")
            params.append(region)
        if category and category != "全部":
            conds.append("category = ?")
            params.append(category)
        if q.strip():
            conds.append("(title LIKE ? OR content LIKE ?)")
            like = f"%{q.strip()}%"
            params.extend([like, like])

        where = " AND ".join(conds)
        rows = conn.execute(
            f"SELECT * FROM global_news WHERE {where} ORDER BY published_at DESC, id DESC LIMIT ?",
            (*params, limit),
        ).fetchall()

        today_prefix = datetime.now().strftime("%Y-%m-%d")
        stats_row = conn.execute(
            """
            SELECT
                COUNT(*) AS total,
                SUM(CASE WHEN region='domestic' THEN 1 ELSE 0 END) AS domestic_cnt,
                SUM(CASE WHEN region='international' THEN 1 ELSE 0 END) AS intl_cnt,
                SUM(CASE WHEN importance>=2 THEN 1 ELSE 0 END) AS major_cnt
            FROM global_news
            WHERE published_at >= ?
            """,
            (today_prefix,),
        ).fetchone()

    items = []
    for r in rows:
        d = dict(r)
        d["impact_sectors"] = json.loads(d.pop("impact_sectors_json", "[]") or "[]")
        items.append(d)

    return {
        "stats": {
            "total": int(stats_row["total"] or 0),
            "domestic": int(stats_row["domestic_cnt"] or 0),
            "international": int(stats_row["intl_cnt"] or 0),
            "major": int(stats_row["major_cnt"] or 0),
        },
        "items": items,
    }
