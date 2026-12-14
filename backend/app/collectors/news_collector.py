import hashlib
import json
from datetime import datetime
from typing import Any

import httpx

from app.db.database import get_db
from app.engines.keyword_engine import score_text_with_rules

HEADERS = {
    "User-Agent": (
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
        "(KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36"
    ),
    "Referer": "https://data.eastmoney.com/",
}


def _uid(source: str, code: str, title: str, pub: str) -> str:
    raw = f"{source}|{code}|{title}|{pub[:10]}"
    return hashlib.md5(raw.encode("utf-8")).hexdigest()


class NewsCollector:
    """Collects official A-share announcements (Eastmoney/Cninfo) & Cailianpress telegraph."""

    EM_ANN_URL = "https://np-anotice-stock.eastmoney.com/api/security/ann"
    CLS_TELEGRAPH_URL = "https://www.cls.cn/nodeapi/updateTelegraphList"

    async def fetch_and_store(self, stock_name_map: dict[str, str] | None = None) -> int:
        stock_name_map = stock_name_map or {}
        items: list[dict[str, Any]] = []

        async with httpx.AsyncClient(headers=HEADERS, timeout=10.0, follow_redirects=True, trust_env=False) as client:
            ann_items = await self._fetch_em_announcements(client)
            cls_items = await self._fetch_cls_telegraph(client, stock_name_map)
            items.extend(ann_items)
            items.extend(cls_items)

        if not items:
            return 0

        inserted = 0
        with get_db() as conn:
            rules = [dict(r) for r in conn.execute("SELECT * FROM keyword_rules WHERE enabled=1").fetchall()]
            for item in items:
                scored = score_text_with_rules(item["title"], rules)
                uid = _uid(item["source"], item["code"], item["title"], item["published_at"])
                cur = conn.execute(
                    """
                    INSERT OR IGNORE INTO announcements
                    (uid, code, name, source, title, url, sentiment, score, is_mine_alert, matched_keywords_json, published_at)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    (
                        uid,
                        item["code"],
                        item["name"],
                        item["source"],
                        item["title"],
                        item.get("url", ""),
                        scored["sentiment"],
                        scored["score"],
                        1 if scored["is_mine_alert"] else 0,
                        json.dumps(scored["matched_keywords"], ensure_ascii=False),
                        item["published_at"],
                    ),
                )
                if cur.rowcount > 0:
                    inserted += 1
        return inserted

    async def _fetch_em_announcements(self, client: httpx.AsyncClient) -> list[dict[str, Any]]:
        out: list[dict[str, Any]] = []
        params = {
            "sr": -1,
            "page_size": 80,
            "page_index": 1,
            "ann_type": "A",
            "client_source": "web",
            "f_node": 0,
            "s_node": 0,
        }
        try:
            resp = await client.get(self.EM_ANN_URL, params=params)
            rows = resp.json().get("data", {}).get("list") or []
            for row in rows:
                codes = row.get("codes") or []
                if not codes:
                    continue
                code = str(codes[0].get("stock_code", "")).strip()
                name = str(codes[0].get("short_name", "")).strip()
                title = str(row.get("title", "")).strip()
                pub = str(row.get("notice_date", "") or datetime.now().strftime("%Y-%m-%d %H:%M:%S"))[:19]
                art_code = row.get("art_code", "")
                url = f"https://data.eastmoney.com/notices/detail/{code}/{art_code}.html" if art_code else ""
                if code and title:
                    out.append(
                        {
                            "code": code,
                            "name": name or code,
                            "source": "巨潮/东财公告",
                            "title": title,
                            "url": url,
                            "published_at": pub,
                        }
                    )
        except Exception:
            pass
        return out

    async def _fetch_cls_telegraph(
        self, client: httpx.AsyncClient, stock_name_map: dict[str, str]
    ) -> list[dict[str, Any]]:
        out: list[dict[str, Any]] = []
        try:
            resp = await client.get(self.CLS_TELEGRAPH_URL, params={"rn": 35, "app": "CailianpressWeb"})
            roll_data = resp.json().get("data", {}).get("roll_data") or []
            for row in roll_data:
                title = str(row.get("title") or row.get("content") or "").strip()
                if not title:
                    continue
                ctime = row.get("ctime")
                pub = (
                    datetime.fromtimestamp(int(ctime)).strftime("%Y-%m-%d %H:%M:%S")
                    if ctime
                    else datetime.now().strftime("%Y-%m-%d %H:%M:%S")
                )
                stocks = row.get("stock_list") or []
                if stocks:
                    for st in stocks[:2]:
                        raw_code = str(st.get("StockID", ""))
                        code = raw_code[-6:] if len(raw_code) >= 6 else raw_code
                        name = str(st.get("name") or stock_name_map.get(code, code))
                        out.append(
                            {
                                "code": code,
                                "name": name,
                                "source": "财联社电报",
                                "title": title[:220],
                                "url": f"https://www.cls.cn/detail/{row.get('id', '')}",
                                "published_at": pub,
                            }
                        )
                else:
                    out.append(
                        {
                            "code": "MARKET",
                            "name": "市场电报",
                            "source": "财联社电报",
                            "title": title[:220],
                            "url": f"https://www.cls.cn/detail/{row.get('id', '')}",
                            "published_at": pub,
                        }
                    )
        except Exception:
            pass
        return out
