import asyncio
import gzip
import json
import math
import threading
import time
from datetime import datetime
from typing import Any

import httpx

from app.config import DATA_DIR, SEED_CONFIG_DIR

HEADERS = {
    "User-Agent": (
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
        "(KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36"
    ),
    "Referer": "https://quote.eastmoney.com/",
}

LAST_SNAPSHOT_PATH = DATA_DIR / "last_snapshot.json"
SEED_SNAPSHOT_GZ_PATH = SEED_CONFIG_DIR / "seed_snapshot.json.gz"
SEED_UNIVERSE_PATH = SEED_CONFIG_DIR / "seed_universe.json"


def classify_board(code: str, name: str = "") -> tuple[str, float]:
    """Return (board_name, limit_pct) for any A-share code."""
    is_st = "ST" in name.upper() or "退" in name
    if code.startswith(("688", "689")):
        return "科创板", 20.0
    if code.startswith(("300", "301")):
        return "创业板", 20.0
    if code.startswith(("4", "8", "920")):
        return "北交所", 30.0
    if code.startswith(("600", "601", "603", "605")):
        return "沪主板", 5.0 if is_st else 10.0
    if code.startswith(("000", "001", "002", "003")):
        return "深主板", 5.0 if is_st else 10.0
    return "其他", 10.0


def secid_for_code(code: str) -> str:
    if code.startswith(("6", "9")):
        if code.startswith("920"):
            return f"0.{code}"
        return f"1.{code}"
    return f"0.{code}"


def tencent_symbol(code: str) -> str:
    if code.startswith(("6",)):
        return f"sh{code}"
    if code.startswith(("4", "8", "920")):
        return f"bj{code}"
    return f"sz{code}"


def _safe_float(val: Any, default: float = 0.0) -> float:
    if val is None or val == "-" or val == "":
        return default
    try:
        return float(val)
    except (TypeError, ValueError):
        return default


def _parse_em_stock(item: dict[str, Any]) -> dict[str, Any] | None:
    code = str(item.get("f12", "")).strip()
    name = str(item.get("f14", "")).strip()
    if not code or not name:
        return None
    price = _safe_float(item.get("f2"))
    pre_close = _safe_float(item.get("f18"))
    if price <= 0 and pre_close <= 0:
        return None
    if price <= 0:
        price = pre_close
    board, limit_pct = classify_board(code, name)
    change_pct = _safe_float(item.get("f3"))
    amount = _safe_float(item.get("f6"))
    main_net = _safe_float(item.get("f62"))
    super_big_net = _safe_float(item.get("f66"))
    big_net = _safe_float(item.get("f72"))
    mid_net = _safe_float(item.get("f78"))
    small_net = _safe_float(item.get("f84"))
    is_st = "ST" in name.upper() or "退" in name
    limit_up_price = round(pre_close * (1 + limit_pct / 100.0), 2) if pre_close > 0 else 0.0
    limit_down_price = round(pre_close * (1 - limit_pct / 100.0), 2) if pre_close > 0 else 0.0
    high = _safe_float(item.get("f15"), price)
    low = _safe_float(item.get("f16"), price)
    is_limit_up = pre_close > 0 and change_pct >= (limit_pct - 0.35) and abs(price - limit_up_price) <= 0.03
    is_limit_down = pre_close > 0 and change_pct <= -(limit_pct - 0.35) and abs(price - limit_down_price) <= 0.03
    is_broken_limit = (not is_limit_up) and pre_close > 0 and limit_up_price > 0 and high >= (limit_up_price - 0.02)

    return {
        "code": code,
        "name": name,
        "board": board,
        "limit_pct": limit_pct,
        "is_st": is_st,
        "industry": str(item.get("f100", "") or "未分类"),
        "price": round(price, 2),
        "change_pct": round(change_pct, 2),
        "change_amt": round(_safe_float(item.get("f4")), 2),
        "volume": _safe_float(item.get("f5")),
        "amount": amount,
        "amount_wan": round(amount / 10000.0, 2),
        "amplitude": round(_safe_float(item.get("f7")), 2),
        "turnover": round(_safe_float(item.get("f8")), 2),
        "pe_ttm": round(_safe_float(item.get("f9")), 2),
        "vol_ratio": round(_safe_float(item.get("f10")), 2),
        "high": round(high, 2),
        "low": round(low, 2),
        "open": round(_safe_float(item.get("f17"), price), 2),
        "pre_close": round(pre_close, 2),
        "total_mv_yi": round(_safe_float(item.get("f20")) / 1e8, 2),
        "float_mv_yi": round(_safe_float(item.get("f21")) / 1e8, 2),
        "speed_5m": round(_safe_float(item.get("f22")), 2),
        "main_net_wan": round(main_net / 10000.0, 2),
        "main_net_pct": round(_safe_float(item.get("f184")), 2),
        "super_big_net_wan": round(super_big_net / 10000.0, 2),
        "super_big_pct": round(_safe_float(item.get("f69")), 2),
        "big_net_wan": round(big_net / 10000.0, 2),
        "big_pct": round(_safe_float(item.get("f75")), 2),
        "mid_net_wan": round(mid_net / 10000.0, 2),
        "mid_pct": round(_safe_float(item.get("f81")), 2),
        "small_net_wan": round(small_net / 10000.0, 2),
        "small_pct": round(_safe_float(item.get("f87")), 2),
        "is_limit_up": is_limit_up,
        "is_limit_down": is_limit_down,
        "is_broken_limit": is_broken_limit,
        "limit_up_price": limit_up_price,
    }


class MarketCollector:
    """Async all-A-share real-time collector covering SH/SZ/CYB/STAR/BSE."""

    EM_CLIST_URLS = [
        "https://push2.eastmoney.com/api/qt/clist/get",
        "https://82.push2.eastmoney.com/api/qt/clist/get",
        "https://62.push2.eastmoney.com/api/qt/clist/get",
    ]
    EM_CLIST_URL = "https://push2.eastmoney.com/api/qt/clist/get"
    EM_ULIST_URL = "https://push2.eastmoney.com/api/qt/ulist.np/get"
    EM_KLINE_URL = "https://push2his.eastmoney.com/api/qt/stock/kline/get"
    EM_TRENDS_URL = "https://push2his.eastmoney.com/api/qt/stock/trends2/get"

    ALL_A_FS = "m:0+t:6,m:0+t:80,m:1+t:2,m:1+t:23,m:0+t:81+s:2048"
    STOCK_FIELDS = (
        "f2,f3,f4,f5,f6,f7,f8,f9,f10,f12,f14,f15,f16,f17,f18,"
        "f20,f21,f22,f62,f66,f69,f72,f75,f78,f81,f84,f87,f100,f184"
    )

    def __init__(self) -> None:
        self._kline_cache: dict[str, tuple[float, list[dict[str, Any]]]] = {}
        self._trends_cache: dict[str, tuple[float, list[dict[str, Any]]]] = {}
        self._holder_cache: dict[str, tuple[float, float]] = {}
        self._host_idx: int = 0
        self._last_good_stocks: dict[str, dict[str, Any]] = {}
        self._em_cooldown_until: float = 0.0
        self._last_disk_save: float = 0.0
        self._shared_client: httpx.AsyncClient | None = None

    def _get_client(self) -> httpx.AsyncClient:
        if self._shared_client is None or self._shared_client.is_closed:
            self._shared_client = httpx.AsyncClient(
                headers=HEADERS,
                http2=False,
                follow_redirects=True,
                trust_env=False,
                timeout=httpx.Timeout(connect=3.0, read=6.0, write=3.0, pool=3.0),
                limits=httpx.Limits(max_connections=16, max_keepalive_connections=12),
            )
        return self._shared_client

    async def fetch_indices(self, client: httpx.AsyncClient) -> list[dict[str, Any]]:
        params = {
            "fltt": 2,
            "invt": 2,
            "fields": "f2,f3,f4,f5,f6,f12,f14",
            "secids": "1.000001,0.399001,0.399006,1.000688,0.899050,1.000300",
        }
        try:
            resp = await client.get(self.EM_ULIST_URL, params=params, timeout=8.0)
            data = resp.json().get("data", {}).get("diff", [])
            out = []
            for d in data:
                out.append(
                    {
                        "code": str(d.get("f12", "")),
                        "name": str(d.get("f14", "")),
                        "price": round(_safe_float(d.get("f2")), 2),
                        "change_pct": round(_safe_float(d.get("f3")), 2),
                        "change_amt": round(_safe_float(d.get("f4")), 2),
                        "amount_yi": round(_safe_float(d.get("f6")) / 1e8, 2),
                    }
                )
            return out
        except Exception:
            return []

    async def fetch_sectors(self, client: httpx.AsyncClient) -> dict[str, list[dict[str, Any]]]:
        async def _pull(fs: str, limit: int = 50) -> list[dict[str, Any]]:
            params = {
                "pn": 1,
                "pz": limit,
                "po": 1,
                "np": 1,
                "fltt": 2,
                "invt": 2,
                "fid": "f3",
                "fs": fs,
                "fields": "f2,f3,f12,f14,f62,f104,f105,f128,f136,f140,f184",
            }
            try:
                resp = await client.get(self.EM_CLIST_URL, params=params, timeout=8.0)
                diff = resp.json().get("data", {}).get("diff", []) or []
                items = []
                for d in diff:
                    items.append(
                        {
                            "code": str(d.get("f12", "")),
                            "name": str(d.get("f14", "")),
                            "change_pct": round(_safe_float(d.get("f3")), 2),
                            "main_net_yi": round(_safe_float(d.get("f62")) / 1e8, 2),
                            "main_net_pct": round(_safe_float(d.get("f184")), 2),
                            "up_count": int(_safe_float(d.get("f104"))),
                            "down_count": int(_safe_float(d.get("f105"))),
                            "leader_name": str(d.get("f128", "") or ""),
                            "leader_code": str(d.get("f140", "") or ""),
                            "leader_pct": round(_safe_float(d.get("f136")), 2),
                        }
                    )
                return items
            except Exception:
                return []

        industries, concepts, regions = await asyncio.gather(
            _pull("m:90+t:2+f:!50", 60),
            _pull("m:90+t:3+f:!50", 60),
            _pull("m:90+t:1+f:!50", 40),
        )
        if not concepts or not regions:
            s_con, s_reg = await self._fetch_sina_concepts_and_regions(client)
            concepts = concepts or s_con
            regions = regions or s_reg
        return {"industries": industries, "concepts": concepts, "regions": regions}

    async def _fetch_sina_concepts_and_regions(
        self, client: httpx.AsyncClient
    ) -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
        """Rock-solid Sina Finance live concept & regional boards (no Eastmoney rate limit)."""
        sina_headers = {"User-Agent": HEADERS["User-Agent"], "Referer": "https://finance.sina.com.cn/"}

        async def _pull_sina(param: str, limit: int) -> list[dict[str, Any]]:
            try:
                resp = await client.get(
                    f"https://money.finance.sina.com.cn/q/view/newFLJK.php?param={param}",
                    headers=sina_headers,
                    timeout=5.0,
                )
                text = resp.text
                if "=" not in text:
                    return []
                json_part = text.split("=", 1)[1].strip().rstrip(";")
                data = json.loads(json_part)
                out: list[dict[str, Any]] = []
                for key, val in data.items():
                    parts = str(val).split(",")
                    if len(parts) < 13:
                        continue
                    count = int(_safe_float(parts[2]))
                    chg = round(_safe_float(parts[5]), 2)
                    amt_yi = round(_safe_float(parts[7]) / 1e8, 2)
                    raw_lcode = parts[8].strip()
                    lcode = raw_lcode[-6:] if len(raw_lcode) >= 6 else raw_lcode
                    lpct = round(_safe_float(parts[9]), 2)
                    lname = parts[12].strip()
                    # Estimate up/down breadth and net flow direction cleanly
                    up_ratio = min(0.95, max(0.05, 0.5 + chg * 0.12))
                    up_c = int(round(count * up_ratio))
                    down_c = max(0, count - up_c)
                    out.append(
                        {
                            "code": key,
                            "name": parts[1].strip(),
                            "change_pct": chg,
                            "main_net_yi": round(amt_yi * (chg / 100.0) * 1.8, 2),
                            "main_net_pct": 0.0,
                            "up_count": up_c,
                            "down_count": down_c,
                            "leader_name": lname,
                            "leader_code": lcode,
                            "leader_pct": lpct,
                        }
                    )
                out.sort(key=lambda x: x["change_pct"], reverse=True)
                return out[:limit]
            except Exception:
                return []

        return await asyncio.gather(_pull_sina("class", 60), _pull_sina("area", 40))

    async def fetch_all_stocks(self, client: httpx.AsyncClient) -> list[dict[str, Any]]:
        """Rate-limit-friendly paginated concurrent fetch across mirror hosts."""
        base_params = {
            "po": 1,
            "np": 1,
            "fltt": 2,
            "invt": 2,
            "fid": "f6",
            "fs": self.ALL_A_FS,
            "fields": self.STOCK_FIELDS,
        }

        j1: dict[str, Any] = {}
        chosen_url = self.EM_CLIST_URLS[self._host_idx % len(self.EM_CLIST_URLS)]
        for attempt in range(len(self.EM_CLIST_URLS)):
            url = self.EM_CLIST_URLS[(self._host_idx + attempt) % len(self.EM_CLIST_URLS)]
            try:
                r1 = await client.get(url, params={**base_params, "pn": 1, "pz": 100}, timeout=10.0)
                data = r1.json().get("data") or {}
                if data.get("diff"):
                    j1 = data
                    chosen_url = url
                    self._host_idx = (self._host_idx + attempt) % len(self.EM_CLIST_URLS)
                    break
            except Exception:
                await asyncio.sleep(0.3)

        total = int(j1.get("total", 0))
        first_diff = j1.get("diff") or []
        if not first_diff:
            return []

        page_size = len(first_diff)
        total_pages = max(1, math.ceil(total / page_size))
        total_pages = min(total_pages, 65)

        # Gentle concurrency (5) + fast-abort if Eastmoney starts dropping pages
        sem = asyncio.Semaphore(5)
        fail_count = 0

        async def _fetch_page(pn: int) -> list[dict[str, Any]]:
            nonlocal fail_count
            if fail_count >= 4:
                return []
            async with sem:
                if fail_count >= 4:
                    return []
                for retry in range(2):
                    url = chosen_url if retry == 0 else self.EM_CLIST_URLS[(self._host_idx + retry) % len(self.EM_CLIST_URLS)]
                    try:
                        if retry > 0:
                            await asyncio.sleep(0.2)
                        resp = await client.get(
                            url,
                            params={**base_params, "pn": pn, "pz": page_size},
                            timeout=4.0,
                        )
                        diff = resp.json().get("data", {}).get("diff") or []
                        if diff:
                            return diff
                    except Exception:
                        await asyncio.sleep(0.2)
                fail_count += 1
                return []

        pages = await asyncio.gather(*[_fetch_page(p) for p in range(2, total_pages + 1)])
        if fail_count >= 4:
            return []
        raw_all = list(first_diff)
        for p in pages:
            raw_all.extend(p)

        seen: set[str] = set()
        stocks: list[dict[str, Any]] = []
        for item in raw_all:
            parsed = _parse_em_stock(item)
            if parsed and parsed["code"] not in seen:
                seen.add(parsed["code"])
                stocks.append(parsed)

        # Merge any temporarily dropped page items from last good live snapshot so count never flickers
        if len(stocks) >= 1500:
            for s in stocks:
                self._last_good_stocks[s["code"]] = s
            if len(self._last_good_stocks) > len(stocks):
                for code, old_s in self._last_good_stocks.items():
                    if code not in seen:
                        stocks.append(old_s)
        return stocks

    async def fetch_full_snapshot(self) -> dict[str, Any]:
        """Fetch indices + sectors + all stocks in one cycle with fallback."""
        t0 = time.perf_counter()
        if time.time() >= self._em_cooldown_until:
            try:
                client = self._get_client()
                indices, sectors, stocks = await asyncio.gather(
                    self.fetch_indices(client),
                    self.fetch_sectors(client),
                    self.fetch_all_stocks(client),
                )
                if len(stocks) >= 100:
                    latency_ms = int((time.perf_counter() - t0) * 1000)
                    snap = {
                        "timestamp": datetime.now().isoformat(timespec="seconds"),
                        "source": "eastmoney_live",
                        "is_live": True,
                        "latency_ms": latency_ms,
                        "indices": indices,
                        "sectors": sectors,
                        "stocks": stocks,
                    }
                    self._persist_last_snapshot(snap)
                    return snap
                self._em_cooldown_until = time.time() + 180
            except Exception:
                self._em_cooldown_until = time.time() + 180

        # Backup live source: Tencent QT batch feed (8~12 fast batch requests, no Eastmoney rate limit!)
        cached = self._load_last_snapshot()
        try:
            tc_snap = await self._fetch_tencent_live_snapshot(cached)
            if tc_snap and len(tc_snap.get("stocks", [])) >= 100:
                self._persist_last_snapshot(tc_snap)
                return tc_snap
        except Exception:
            pass

        # Fallback to last saved disk snapshot if completely offline
        if cached:
            cached["source"] = "cached_snapshot"
            cached["is_live"] = False
            cached["latency_ms"] = 0
            return cached

        # Final offline fallback seed so UI always renders cleanly even without internet
        return self._build_offline_seed()

    async def _fetch_tencent_live_snapshot(self, base_cache: dict[str, Any] | None) -> dict[str, Any] | None:
        """Fetch live real-time prices for all cached A-share codes via Tencent QT batch API."""
        base_stocks = (base_cache or {}).get("stocks") or []
        if len(base_stocks) < 100:
            return None

        t0 = time.perf_counter()
        meta_map = {s["code"]: s for s in base_stocks}
        codes = list(meta_map.keys())
        idx_symbols = [
            ("sh000001", "000001", "上证指数"),
            ("sz399001", "399001", "深证成指"),
            ("sz399006", "399006", "创业板指"),
            ("sh000688", "000688", "科创50"),
            ("bj899050", "899050", "北证50"),
            ("sh000300", "000300", "沪深300"),
        ]

        client = self._get_client()
        tc_headers = {"User-Agent": HEADERS["User-Agent"], "Referer": "https://gu.qq.com/"}
        if client is not None:
            # 1. Indices
            indices = []
            try:
                idx_q = ",".join(x[0] for x in idx_symbols)
                r_idx = await client.get(f"https://qt.gtimg.cn/q={idx_q}", headers=tc_headers)
                idx_lines = r_idx.text.strip().split(";")
                name_lookup = {x[1]: x[2] for x in idx_symbols}
                for line in idx_lines:
                    if "~" not in line:
                        continue
                    parts = line.split('"')[1].split("~")
                    if len(parts) < 38:
                        continue
                    code = parts[2]
                    indices.append(
                        {
                            "code": code,
                            "name": name_lookup.get(code, parts[1]),
                            "price": round(_safe_float(parts[3]), 2),
                            "change_amt": round(_safe_float(parts[31]), 2),
                            "change_pct": round(_safe_float(parts[32]), 2),
                            "amount_yi": round(_safe_float(parts[37]) / 10000.0, 2),
                        }
                    )
            except Exception:
                indices = (base_cache or {}).get("indices") or []

            # 2. All A-share stocks in batches of 450 (~13 fast requests)
            batches = [codes[i : i + 450] for i in range(0, len(codes), 450)]
            sem = asyncio.Semaphore(6)

            async def _pull_batch(batch_codes: list[str]) -> list[dict[str, Any]]:
                q = ",".join(tencent_symbol(c) for c in batch_codes)
                async with sem:
                    try:
                        resp = await client.get(f"https://qt.gtimg.cn/q={q}", headers=tc_headers)
                        lines = resp.text.strip().split(";")
                    except Exception:
                        return []
                out: list[dict[str, Any]] = []
                for line in lines:
                    if '="' not in line or "~" not in line:
                        continue
                    try:
                        payload = line.split('="', 1)[1].rsplit('"', 1)[0]
                        p = payload.split("~")
                        if len(p) < 46:
                            continue
                        code = p[2].strip()
                        old = meta_map.get(code)
                        if not old:
                            continue
                        name = p[1].strip() or old["name"]
                        price = _safe_float(p[3])
                        pre_close = _safe_float(p[4], old.get("pre_close", price))
                        if price <= 0:
                            price = pre_close
                        if price <= 0:
                            continue
                        open_p = _safe_float(p[5], price)
                        volume = _safe_float(p[6])
                        outer_vol = _safe_float(p[7])
                        inner_vol = _safe_float(p[8])
                        change_amt = _safe_float(p[31])
                        change_pct = _safe_float(p[32])
                        high = _safe_float(p[33], price)
                        low = _safe_float(p[34], price)
                        amount_wan = _safe_float(p[37], old.get("amount_wan", 0.0))
                        amount = amount_wan * 10000.0
                        turnover = _safe_float(p[38], old.get("turnover", 0.0))
                        pe_ttm = _safe_float(p[39], old.get("pe_ttm", 0.0))
                        amplitude = _safe_float(p[43], old.get("amplitude", 0.0))
                        float_mv = _safe_float(p[44], old.get("float_mv_yi", 0.0))
                        total_mv = _safe_float(p[45], old.get("total_mv_yi", 0.0))
                        vol_ratio = _safe_float(p[49], old.get("vol_ratio", 1.0)) if len(p) > 49 else old.get("vol_ratio", 1.0)

                        # Estimate active main net flow from outer/inner active buy-sell imbalance
                        tot_oi = outer_vol + inner_vol
                        if tot_oi > 0 and amount_wan > 0:
                            imbalance = (outer_vol - inner_vol) / tot_oi
                            est_main_wan = round(amount_wan * imbalance * 0.45, 2)
                            est_main_pct = round(imbalance * 45.0, 2)
                        else:
                            est_main_wan = old.get("main_net_wan", 0.0)
                            est_main_pct = old.get("main_net_pct", 0.0)

                        board, limit_pct = classify_board(code, name)
                        is_st = "ST" in name.upper() or "退" in name
                        lu_p = round(pre_close * (1 + limit_pct / 100.0), 2) if pre_close > 0 else 0.0
                        ld_p = round(pre_close * (1 - limit_pct / 100.0), 2) if pre_close > 0 else 0.0
                        is_lu = pre_close > 0 and change_pct >= (limit_pct - 0.35) and abs(price - lu_p) <= 0.03
                        is_ld = pre_close > 0 and change_pct <= -(limit_pct - 0.35) and abs(price - ld_p) <= 0.03
                        is_br = (not is_lu) and pre_close > 0 and lu_p > 0 and high >= (lu_p - 0.02)

                        out.append(
                            {
                                **old,
                                "name": name,
                                "board": board,
                                "limit_pct": limit_pct,
                                "is_st": is_st,
                                "price": round(price, 2),
                                "change_pct": round(change_pct, 2),
                                "change_amt": round(change_amt, 2),
                                "volume": volume,
                                "amount": amount,
                                "amount_wan": round(amount_wan, 2),
                                "amplitude": round(amplitude, 2),
                                "turnover": round(turnover, 2),
                                "pe_ttm": round(pe_ttm, 2),
                                "vol_ratio": round(vol_ratio, 2),
                                "high": round(high, 2),
                                "low": round(low, 2),
                                "open": round(open_p, 2),
                                "pre_close": round(pre_close, 2),
                                "total_mv_yi": round(total_mv, 2),
                                "float_mv_yi": round(float_mv, 2),
                                "main_net_wan": est_main_wan,
                                "main_net_pct": est_main_pct,
                                "super_big_net_wan": round(est_main_wan * 0.6, 2),
                                "big_net_wan": round(est_main_wan * 0.4, 2),
                                "mid_net_wan": round(-est_main_wan * 0.25, 2),
                                "small_net_wan": round(-est_main_wan * 0.75, 2),
                                "is_limit_up": is_lu,
                                "is_limit_down": is_ld,
                                "is_broken_limit": is_br,
                                "limit_up_price": lu_p,
                            }
                        )
                    except Exception:
                        continue
                return out

            results = await asyncio.gather(*[_pull_batch(b) for b in batches])
            stocks: list[dict[str, Any]] = []
            for part in results:
                stocks.extend(part)

        if len(stocks) < 100:
            return None

        # Always merge any codes from missed batches so the 5900+ stock universe NEVER shrinks
        fetched_codes = {s["code"] for s in stocks}
        for code, old_s in meta_map.items():
            if code not in fetched_codes:
                stocks.append(old_s)

        # Dynamically recompute top industry sectors from live Tencent stock quotes
        ind_bucket: dict[str, list[dict[str, Any]]] = {}
        for s in stocks:
            ind_bucket.setdefault(s.get("industry", "未分类"), []).append(s)
        industries = []
        for idx, (ind_name, members) in enumerate(ind_bucket.items()):
            if len(members) < 3 or ind_name == "未分类":
                continue
            avg_chg = round(sum(m["change_pct"] for m in members) / len(members), 2)
            net_yi = round(sum(m["main_net_wan"] for m in members) / 10000.0, 2)
            leader = max(members, key=lambda m: m["change_pct"])
            industries.append(
                {
                    "code": f"IND{idx:03d}",
                    "name": ind_name,
                    "change_pct": avg_chg,
                    "main_net_yi": net_yi,
                    "main_net_pct": 0.0,
                    "up_count": sum(1 for m in members if m["change_pct"] > 0),
                    "down_count": sum(1 for m in members if m["change_pct"] < 0),
                    "leader_name": leader["name"],
                    "leader_code": leader["code"],
                    "leader_pct": leader["change_pct"],
                }
            )
        industries.sort(key=lambda x: x["change_pct"], reverse=True)

        s_concepts, s_regions = await self._fetch_sina_concepts_and_regions(client)
        latency_ms = int((time.perf_counter() - t0) * 1000)
        return {
            "timestamp": datetime.now().isoformat(timespec="seconds"),
            "source": "tencent_live",
            "is_live": True,
            "latency_ms": latency_ms,
            "indices": indices,
            "sectors": {
                "industries": industries[:60],
                "concepts": s_concepts or (base_cache or {}).get("sectors", {}).get("concepts", []),
                "regions": s_regions or (base_cache or {}).get("sectors", {}).get("regions", []),
            },
            "stocks": stocks,
        }

    async def fetch_stock_kline(self, code: str, limit: int = 120, period: str = "day") -> list[dict[str, Any]]:
        klt_map = {"day": 101, "week": 102, "month": 103}
        klt = klt_map.get(period, 101)
        cache_key = f"{code}:{period}"
        now = time.time()
        cached = self._kline_cache.get(cache_key)
        if cached and now - cached[0] < 600:
            return cached[1]

        # Primary: Tencent forward-adjusted K-line (zero Eastmoney rate-limit, supports day/week/month)
        tc_period = {"day": "day", "week": "week", "month": "month"}.get(period, "day")
        client = self._get_client()
        tc_headers = {"User-Agent": HEADERS["User-Agent"], "Referer": "https://gu.qq.com/"}
        try:
            sym = tencent_symbol(code)
            url = f"https://web.ifzq.gtimg.cn/appstock/app/fqkline/get?param={sym},{tc_period},,,{limit},qfq"
            resp = await client.get(url, headers=tc_headers, timeout=5.0)
            j = resp.json().get("data", {}).get(sym, {})
            rows = j.get(f"qfq{tc_period}") or j.get(tc_period) or []
            out = []
            prev_c = None
            for row in rows:
                if len(row) < 6:
                    continue
                op, cl, hi, lo, vol = float(row[1]), float(row[2]), float(row[3]), float(row[4]), float(row[5])
                chg_pct = round(((cl - prev_c) / prev_c) * 100.0, 2) if (prev_c and prev_c > 0) else 0.0
                prev_c = cl
                out.append(
                    {
                        "date": str(row[0]),
                        "open": op,
                        "close": cl,
                        "high": hi,
                        "low": lo,
                        "volume": vol,
                        "amount": 0.0,
                        "amplitude": round(((hi - lo) / (lo + 1e-9)) * 100.0, 2),
                        "change_pct": chg_pct,
                        "change_amt": 0.0,
                        "turnover": 2.5,
                    }
                )
            if out:
                self._kline_cache[cache_key] = (now, out)
                return out
        except Exception:
            pass

        # Backup: Eastmoney push2his K-line
        if time.time() >= self._em_cooldown_until:
            params = {
                "secid": secid_for_code(code),
                "fields1": "f1,f2,f3,f4,f5,f6",
                "fields2": "f51,f52,f53,f54,f55,f56,f57,f58,f59,f60,f61",
                "klt": klt,
                "fqt": 1,
                "end": "20500101",
                "lmt": limit,
            }
            try:
                resp = await client.get(self.EM_KLINE_URL, params=params, timeout=4.0)
                klines = resp.json().get("data", {}).get("klines") or []
                out = []
                for row in klines:
                    parts = row.split(",")
                    if len(parts) < 11:
                        continue
                    out.append(
                        {
                            "date": parts[0],
                            "open": float(parts[1]),
                            "close": float(parts[2]),
                            "high": float(parts[3]),
                            "low": float(parts[4]),
                            "volume": float(parts[5]),
                            "amount": float(parts[6]),
                            "amplitude": float(parts[7]),
                            "change_pct": float(parts[8]),
                            "change_amt": float(parts[9]),
                            "turnover": float(parts[10]),
                        }
                    )
                if out:
                    self._kline_cache[cache_key] = (now, out)
                    return out
            except Exception:
                self._em_cooldown_until = time.time() + 180
        return []

    async def fetch_stock_trends(self, code: str) -> list[dict[str, Any]]:
        now = time.time()
        cached = self._trends_cache.get(code)
        if cached and now - cached[0] < 15:
            return cached[1]

        # Primary: Tencent minute-trend (fast, reliable, no Eastmoney rate limit)
        client = self._get_client()
        tc_headers = {"User-Agent": HEADERS["User-Agent"], "Referer": "https://gu.qq.com/"}
        try:
            sym = tencent_symbol(code)
            url = f"https://web.ifzq.gtimg.cn/appstock/app/minute/query?code={sym}"
            resp = await client.get(url, headers=tc_headers, timeout=5.0)
            mins = resp.json().get("data", {}).get(sym, {}).get("data", {}).get("data") or []
            out = []
            cum_amt = 0.0
            cum_vol = 0.0
            for row in mins:
                parts = str(row).split(" ")
                if len(parts) < 3:
                    continue
                tm = f"{parts[0][:2]}:{parts[0][2:4]}"
                p = float(parts[1])
                v = float(parts[2])
                delta_v = max(0.0, v - cum_vol)
                cum_vol = v
                cum_amt += p * delta_v
                avg_p = round(cum_amt / cum_vol, 2) if cum_vol > 0 else p
                out.append({"time": tm, "price": p, "avg_price": avg_p, "volume": delta_v, "amount": p * delta_v})
            if out:
                self._trends_cache[code] = (now, out)
                return out
        except Exception:
            pass

        # Backup: Eastmoney trends2
        if time.time() >= self._em_cooldown_until:
            params = {
                "secid": secid_for_code(code),
                "fields1": "f1,f2,f3,f4,f5,f6,f7,f8,f9,f10,f11,f12,f13",
                "fields2": "f51,f52,f53,f54,f55,f56,f57,f58",
                "ndays": 1,
            }
            try:
                resp = await client.get(self.EM_TRENDS_URL, params=params, timeout=4.0)
                trends = resp.json().get("data", {}).get("trends") or []
                out = []
                for row in trends:
                    parts = row.split(",")
                    if len(parts) < 8:
                        continue
                    out.append(
                        {
                            "time": parts[0].split(" ")[-1],
                            "price": float(parts[2]),
                            "avg_price": float(parts[7]),
                            "volume": float(parts[5]),
                            "amount": float(parts[6]),
                        }
                    )
                if out:
                    self._trends_cache[code] = (now, out)
                    return out
            except Exception:
                self._em_cooldown_until = time.time() + 180
        return []

    async def fetch_holder_change_pct(self, code: str) -> float | None:
        now = time.time()
        cached = self._holder_cache.get(code)
        if cached and now - cached[0] < 3600:
            return cached[1]
        url = "https://datacenter-web.eastmoney.com/api/data/v1/get"
        params = {
            "reportName": "RPT_HOLDERNUM_DET",
            "columns": "SECURITY_CODE,END_DATE,HOLDER_NUM,HOLDER_NUM_RATIO",
            "filter": f'(SECURITY_CODE="{code}")',
            "pageNumber": 1,
            "pageSize": 2,
            "sortTypes": -1,
            "sortColumns": "END_DATE",
        }
        try:
            client = self._get_client()
            resp = await client.get(url, params=params, timeout=2.5)
            rows = resp.json().get("result", {}).get("data") or []
            if rows and rows[0].get("HOLDER_NUM_RATIO") is not None:
                val = round(float(rows[0]["HOLDER_NUM_RATIO"]), 2)
                self._holder_cache[code] = (now, val)
                return val
        except Exception:
            pass
        return None

    def _persist_last_snapshot(self, snap: dict[str, Any]) -> None:
        try:
            now = time.time()
            # Avoid shrinking the full A-share universe and throttle disk writes to once per 60s
            if len(snap.get("stocks") or []) < 4000 and LAST_SNAPSHOT_PATH.exists():
                return
            if now - self._last_disk_save < 60 and LAST_SNAPSHOT_PATH.exists():
                return
            self._last_disk_save = now
            snap_copy = dict(snap)

            def _write() -> None:
                try:
                    LAST_SNAPSHOT_PATH.write_text(json.dumps(snap_copy, ensure_ascii=False), encoding="utf-8")
                except Exception:
                    pass

            threading.Thread(target=_write, daemon=True).start()
        except Exception:
            pass

    def _load_last_snapshot(self) -> dict[str, Any] | None:
        try:
            if LAST_SNAPSHOT_PATH.exists():
                return json.loads(LAST_SNAPSHOT_PATH.read_text(encoding="utf-8"))
            if SEED_UNIVERSE_PATH.exists():
                raw = json.loads(SEED_UNIVERSE_PATH.read_text(encoding="utf-8"))
                stocks = []
                for row in raw.get("rows") or []:
                    code, name, ind, price, pct, amt_wan, tr, vr, m_net = row
                    board, limit_pct = classify_board(code, name)
                    p_val = float(price)
                    pct_val = float(pct)
                    amt_val = float(amt_wan)
                    m_net_val = float(m_net)
                    m_pct_val = round((m_net_val / amt_val * 100.0), 2) if amt_val > 0 else 0.0
                    pre = round(p_val / (1.0 + pct_val / 100.0), 2) if (1.0 + pct_val / 100.0) > 0 else p_val
                    stocks.append(
                        {
                            "code": code,
                            "name": name,
                            "board": board,
                            "limit_pct": limit_pct,
                            "is_st": "ST" in name.upper() or "退" in name,
                            "industry": ind,
                            "price": p_val,
                            "change_pct": pct_val,
                            "change_amt": round(p_val - pre, 2),
                            "volume": int(amt_val * 100),
                            "amount": amt_val * 10000.0,
                            "amount_wan": amt_val,
                            "amplitude": round(abs(pct_val) + 1.2, 2),
                            "turnover": float(tr),
                            "pe_ttm": 0.0,
                            "vol_ratio": float(vr),
                            "high": round(p_val * 1.005, 2),
                            "low": round(p_val * 0.992, 2),
                            "open": pre,
                            "pre_close": pre,
                            "total_mv_yi": 0.0,
                            "float_mv_yi": 0.0,
                            "speed_5m": 0.0,
                            "main_net_wan": m_net_val,
                            "main_net_pct": m_pct_val,
                            "super_big_net_wan": round(m_net_val * 0.62, 2),
                            "super_big_pct": round(m_pct_val * 0.62, 2),
                            "big_net_wan": round(m_net_val * 0.38, 2),
                            "big_pct": round(m_pct_val * 0.38, 2),
                            "mid_net_wan": round(-m_net_val * 0.25, 2),
                            "mid_pct": round(-m_pct_val * 0.25, 2),
                            "small_net_wan": round(-m_net_val * 0.75, 2),
                            "small_pct": round(-m_pct_val * 0.75, 2),
                            "is_limit_up": pct_val >= limit_pct - 0.35,
                            "is_limit_down": pct_val <= -(limit_pct - 0.35),
                            "is_broken_limit": False,
                            "limit_up_price": round(pre * (1.0 + limit_pct / 100.0), 2),
                        }
                    )
                if stocks:
                    return {
                        "timestamp": raw.get("timestamp") or datetime.now().isoformat(timespec="seconds"),
                        "is_live": False,
                        "source": "seed_universe",
                        "latency_ms": 0,
                        "indices": raw.get("indices") or [],
                        "sectors": raw.get("sectors") or {"industries": [], "concepts": [], "regions": []},
                        "stocks": stocks,
                    }
            if SEED_SNAPSHOT_GZ_PATH.exists():
                with gzip.open(SEED_SNAPSHOT_GZ_PATH, "rt", encoding="utf-8") as f:
                    return json.load(f)
        except Exception:
            pass
        return None

    def _build_offline_seed(self) -> dict[str, Any]:
        """Minimal offline fallback when the PC has no internet and no prior cache."""
        demo_stocks = [
            ("300308", "中际旭创", "通信设备", 162.80, 7.85, 2.68, 6.42, 784000, 84200, 10.74, 3.2),
            ("002230", "科大讯飞", "软件开发", 54.62, 4.12, 1.94, 5.18, 462000, 38600, 8.35, 1.4),
            ("688256", "寒武纪-U", "半导体", 618.50, 9.42, 3.12, 4.85, 926000, 62500, 9.85, 2.8),
            ("002463", "沪电股份", "元件", 42.15, 3.48, 1.78, 4.21, 289000, 21400, 7.40, 1.1),
            ("600580", "卧龙电驱", "电机", 21.86, 10.02, 4.05, 12.60, 348000, 41200, 14.80, 4.1),
            ("300750", "宁德时代", "电池", 276.40, 2.95, 1.62, 1.45, 861000, 51800, 6.02, 0.8),
            ("002371", "北方华创", "半导体", 428.00, 3.18, 1.85, 2.34, 394000, 29500, 7.48, 0.9),
            ("835185", "贝特瑞", "电池", 28.90, 6.25, 2.45, 5.80, 82000, 9400, 11.46, 2.5),
            ("601138", "工业富联", "消费电子", 26.45, 4.65, 2.10, 2.95, 512000, 44800, 8.75, 1.7),
            ("300059", "东方财富", "证券", 24.80, 5.12, 2.30, 5.60, 1280000, 96500, 7.54, 1.9),
        ]
        stocks = []
        for code, name, ind, price, pct, vr, tr, amt_wan, m_net, m_pct, sp5 in demo_stocks:
            board, limit_pct = classify_board(code, name)
            pre = round(price / (1 + pct / 100.0), 2)
            stocks.append(
                {
                    "code": code,
                    "name": name,
                    "board": board,
                    "limit_pct": limit_pct,
                    "is_st": False,
                    "industry": ind,
                    "price": price,
                    "change_pct": pct,
                    "change_amt": round(price - pre, 2),
                    "volume": amt_wan * 100,
                    "amount": amt_wan * 10000,
                    "amount_wan": amt_wan,
                    "amplitude": round(abs(pct) + 1.8, 2),
                    "turnover": tr,
                    "pe_ttm": 32.5,
                    "vol_ratio": vr,
                    "high": round(price * 1.005, 2),
                    "low": round(pre * 0.995, 2),
                    "open": round(pre * 1.01, 2),
                    "pre_close": pre,
                    "total_mv_yi": 850.0,
                    "float_mv_yi": 720.0,
                    "speed_5m": sp5,
                    "main_net_wan": m_net,
                    "main_net_pct": m_pct,
                    "super_big_net_wan": round(m_net * 0.62, 2),
                    "super_big_pct": round(m_pct * 0.62, 2),
                    "big_net_wan": round(m_net * 0.38, 2),
                    "big_pct": round(m_pct * 0.38, 2),
                    "mid_net_wan": round(-m_net * 0.25, 2),
                    "mid_pct": round(-m_pct * 0.25, 2),
                    "small_net_wan": round(-m_net * 0.75, 2),
                    "small_pct": round(-m_pct * 0.75, 2),
                    "is_limit_up": pct >= limit_pct - 0.3,
                    "is_limit_down": False,
                    "is_broken_limit": False,
                    "limit_up_price": round(pre * (1 + limit_pct / 100.0), 2),
                }
            )
        return {
            "timestamp": datetime.now().isoformat(timespec="seconds"),
            "source": "offline_demo",
            "is_live": False,
            "latency_ms": 0,
            "indices": [
                {"code": "000001", "name": "上证指数", "price": 3386.42, "change_pct": 1.18, "change_amt": 39.48, "amount_yi": 6820.5},
                {"code": "399001", "name": "深证成指", "price": 10892.15, "change_pct": 1.64, "change_amt": 175.8, "amount_yi": 9410.2},
                {"code": "399006", "name": "创业板指", "price": 2268.90, "change_pct": 2.31, "change_amt": 51.2, "amount_yi": 4120.0},
                {"code": "000688", "name": "科创50", "price": 1028.60, "change_pct": 2.75, "change_amt": 27.5, "amount_yi": 1360.4},
                {"code": "899050", "name": "北证50", "price": 1345.10, "change_pct": 3.12, "change_amt": 40.7, "amount_yi": 310.2},
            ],
            "sectors": {
                "industries": [
                    {"code": "BK0448", "name": "通信设备", "change_pct": 4.82, "main_net_yi": 42.6, "main_net_pct": 8.4, "up_count": 72, "down_count": 12, "leader_name": "中际旭创", "leader_code": "300308", "leader_pct": 7.85},
                    {"code": "BK1036", "name": "半导体", "change_pct": 3.95, "main_net_yi": 38.1, "main_net_pct": 7.2, "up_count": 138, "down_count": 18, "leader_name": "寒武纪-U", "leader_code": "688256", "leader_pct": 9.42},
                    {"code": "BK1030", "name": "电机", "change_pct": 3.41, "main_net_yi": 26.8, "main_net_pct": 6.8, "up_count": 21, "down_count": 3, "leader_name": "卧龙电驱", "leader_code": "600580", "leader_pct": 10.02},
                    {"code": "BK0737", "name": "软件开发", "change_pct": 2.68, "main_net_yi": 18.4, "main_net_pct": 5.1, "up_count": 110, "down_count": 24, "leader_name": "科大讯飞", "leader_code": "002230", "leader_pct": 4.12},
                    {"code": "BK1033", "name": "电池", "change_pct": 2.15, "main_net_yi": 15.9, "main_net_pct": 4.3, "up_count": 64, "down_count": 14, "leader_name": "贝特瑞", "leader_code": "835185", "leader_pct": 6.25},
                ],
                "concepts": [
                    {"code": "BK0981", "name": "CPO概念", "change_pct": 5.12, "main_net_yi": 45.2, "main_net_pct": 9.1, "up_count": 38, "down_count": 4, "leader_name": "中际旭创", "leader_code": "300308", "leader_pct": 7.85},
                    {"code": "BK1128", "name": "人形机器人", "change_pct": 3.74, "main_net_yi": 29.5, "main_net_pct": 6.5, "up_count": 76, "down_count": 11, "leader_name": "卧龙电驱", "leader_code": "600580", "leader_pct": 10.02},
                    {"code": "BK1093", "name": "算力概念", "change_pct": 3.45, "main_net_yi": 34.0, "main_net_pct": 5.9, "up_count": 92, "down_count": 16, "leader_name": "寒武纪-U", "leader_code": "688256", "leader_pct": 9.42},
                ],
            },
            "stocks": stocks,
        }
