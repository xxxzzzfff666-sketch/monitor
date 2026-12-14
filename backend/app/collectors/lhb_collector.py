import asyncio
import json
from datetime import datetime, timedelta
from typing import Any

import httpx

from app.db.database import get_db

HEADERS = {
    "User-Agent": (
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
        "(KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36"
    ),
    "Referer": "https://data.eastmoney.com/",
}


def _tag_seat(seat_name: str, tags: list[dict[str, Any]]) -> tuple[str, str]:
    for t in tags:
        if t["pattern"] in seat_name:
            return t["tag"], t["role"]
    return "", "normal"


def _rate_synergy(buy_roles: list[str], net_buy_wan: float) -> tuple[str, str]:
    inst_cnt = buy_roles.count("institution")
    hot_cnt = buy_roles.count("top_hotmoney")
    lasa_cnt = buy_roles.count("retail_warning")
    quant_cnt = buy_roles.count("quant")

    if lasa_cnt >= 2:
        return "拉萨天团接盘警告", "danger"
    if inst_cnt >= 1 and hot_cnt >= 1 and net_buy_wan > 0:
        return "机构+游资合力", "high"
    if inst_cnt >= 2 and net_buy_wan > 0:
        return "多机构联合净买", "high"
    if hot_cnt >= 1 and net_buy_wan > 0:
        return "一线游资接力", "high"
    if quant_cnt >= 2:
        return "量化主导·防次日砸盘", "mid"
    if net_buy_wan < -5000:
        return "主力大幅净流出", "danger"
    return "常规席位博弈", "mid"


class LhbCollector:
    """Collects daily Dragon-Tiger List & top-5 broker seats with seat persona tags."""

    URL = "https://datacenter-web.eastmoney.com/api/data/v1/get"

    async def fetch_and_store(self, trade_date: str | None = None) -> dict[str, Any]:
        target_date = trade_date
        async with httpx.AsyncClient(headers=HEADERS, timeout=10.0, trust_env=False) as client:
            rows = []
            if target_date:
                rows = await self._fetch_list(client, target_date)
            else:
                for delta in range(0, 7):
                    d = (datetime.now() - timedelta(days=delta)).strftime("%Y-%m-%d")
                    rows = await self._fetch_list(client, d)
                    if rows:
                        target_date = d
                        break

            if not rows or not target_date:
                return {"trade_date": target_date or "", "count": 0}

            with get_db() as conn:
                seat_tags = [dict(r) for r in conn.execute("SELECT * FROM seat_tags").fetchall()]

            # Deduplicate by code, keep top 30 by absolute net buy
            by_code: dict[str, dict[str, Any]] = {}
            for r in rows:
                code = str(r.get("SECURITY_CODE", "")).strip()
                if not code:
                    continue
                if code not in by_code:
                    by_code[code] = r

            top_items = sorted(
                by_code.values(),
                key=lambda x: abs(float(x.get("BILLBOARD_NET_AMT") or 0)),
                reverse=True,
            )[:28]

            sem = asyncio.Semaphore(6)

            async def _enrich(item: dict[str, Any]) -> dict[str, Any]:
                code = str(item.get("SECURITY_CODE", ""))
                async with sem:
                    buy_seats, sell_seats = await self._fetch_seats(client, target_date, code)

                buy_fmt = []
                buy_roles = []
                for s in buy_seats[:5]:
                    nm = str(s.get("OPERATEDEPT_NAME", ""))
                    amt = round(float(s.get("BUY") or 0) / 10000.0, 1)
                    tag, role = _tag_seat(nm, seat_tags)
                    buy_roles.append(role)
                    buy_fmt.append({"name": nm, "amt_wan": amt, "tag": tag, "role": role})

                sell_fmt = []
                for s in sell_seats[:5]:
                    nm = str(s.get("OPERATEDEPT_NAME", ""))
                    amt = round(float(s.get("SELL") or 0) / 10000.0, 1)
                    tag, role = _tag_seat(nm, seat_tags)
                    sell_fmt.append({"name": nm, "amt_wan": amt, "tag": tag, "role": role})

                net_buy_wan = round(float(item.get("BILLBOARD_NET_AMT") or 0) / 10000.0, 2)
                synergy_tag, synergy_level = _rate_synergy(buy_roles, net_buy_wan)
                return {
                    "trade_date": target_date,
                    "code": code,
                    "name": str(item.get("SECURITY_NAME_ABBR", code)),
                    "change_pct": round(float(item.get("CHANGE_RATE") or 0), 2),
                    "reason": str(item.get("EXPLANATION", "")),
                    "net_buy_wan": net_buy_wan,
                    "buy_seats": buy_fmt,
                    "sell_seats": sell_fmt,
                    "synergy_tag": synergy_tag,
                    "synergy_level": synergy_level,
                }

            enriched = await asyncio.gather(*[_enrich(it) for it in top_items])

        with get_db() as conn:
            for e in enriched:
                conn.execute(
                    """
                    INSERT OR REPLACE INTO dragon_tiger
                    (trade_date, code, name, change_pct, reason, net_buy_wan, buy_seats_json, sell_seats_json, synergy_tag, synergy_level)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    (
                        e["trade_date"],
                        e["code"],
                        e["name"],
                        e["change_pct"],
                        e["reason"],
                        e["net_buy_wan"],
                        json.dumps(e["buy_seats"], ensure_ascii=False),
                        json.dumps(e["sell_seats"], ensure_ascii=False),
                        e["synergy_tag"],
                        e["synergy_level"],
                    ),
                )
        return {"trade_date": target_date, "count": len(enriched)}

    async def _fetch_list(self, client: httpx.AsyncClient, trade_date: str) -> list[dict[str, Any]]:
        params = {
            "reportName": "RPT_DAILYBILLBOARD_DETAILSNEW",
            "columns": "SECURITY_CODE,SECURITY_NAME_ABBR,TRADE_DATE,CHANGE_RATE,BILLBOARD_NET_AMT,EXPLANATION",
            "filter": f"(TRADE_DATE='{trade_date}')",
            "pageNumber": 1,
            "pageSize": 100,
            "sortTypes": -1,
            "sortColumns": "BILLBOARD_NET_AMT",
        }
        try:
            resp = await client.get(self.URL, params=params)
            return resp.json().get("result", {}).get("data") or []
        except Exception:
            return []

    async def _fetch_seats(
        self, client: httpx.AsyncClient, trade_date: str, code: str
    ) -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
        async def _side(report: str, sort_col: str) -> list[dict[str, Any]]:
            params = {
                "reportName": report,
                "columns": "OPERATEDEPT_NAME,BUY,SELL,NET",
                "filter": f"(TRADE_DATE='{trade_date}')(SECURITY_CODE=\"{code}\")",
                "pageNumber": 1,
                "pageSize": 5,
                "sortTypes": -1,
                "sortColumns": sort_col,
            }
            try:
                resp = await client.get(self.URL, params=params)
                return resp.json().get("result", {}).get("data") or []
            except Exception:
                return []

        return await asyncio.gather(
            _side("RPT_BILLBOARD_DAILYDETAILSBUY", "BUY"),
            _side("RPT_BILLBOARD_DAILYDETAILSSELL", "SELL"),
        )
