import asyncio
import json
from typing import Any

from fastapi import WebSocket

from app.collectors.global_news_collector import GlobalNewsCollector
from app.collectors.lhb_collector import LhbCollector
from app.collectors.market_collector import MarketCollector
from app.collectors.news_collector import NewsCollector
from app.db.database import get_app_settings
from app.engines.indicators_engine import check_watchlist_price_alerts
from app.engines.leaderboard_history import save_leaderboard_snapshot
from app.engines.market_engine import MarketEngine, current_market_phase
from app.engines.tracking_engine import record_daily_signals, update_tracking_returns
from app.notifiers.wecom import WeComNotifier


class ConnectionManager:
    def __init__(self) -> None:
        self.active: list[WebSocket] = []

    async def connect(self, ws: WebSocket) -> None:
        await ws.accept()
        self.active.append(ws)

    def disconnect(self, ws: WebSocket) -> None:
        if ws in self.active:
            self.active.remove(ws)

    async def broadcast(self, message: dict[str, Any]) -> None:
        if not self.active:
            return
        text = json.dumps(message, ensure_ascii=False)
        dead: list[WebSocket] = []
        for ws in list(self.active):
            try:
                await ws.send_text(text)
            except Exception:
                dead.append(ws)
        for ws in dead:
            self.disconnect(ws)


class RuntimeManager:
    """Coordinates background collection loops, WebSocket broadcasts, and WeCom alerts."""

    def __init__(self) -> None:
        self.market_collector = MarketCollector()
        self.news_collector = NewsCollector()
        self.global_news_collector = GlobalNewsCollector()
        self.lhb_collector = LhbCollector()
        self.engine = MarketEngine()
        self.notifier = WeComNotifier()
        self.ws_manager = ConnectionManager()
        self._tasks: list[asyncio.Task] = []
        self._running = False
        self._refresh_lock = asyncio.Lock()

    async def start(self) -> None:
        if self._running:
            return
        self._running = True
        # Instant cold-start hydration from last disk snapshot so all APIs respond in <50ms immediately
        try:
            cached = self.market_collector._load_last_snapshot()
            if cached and len(cached.get("stocks", [])) >= 100:
                cached["source"] = "warming_up_cache"
                cached["is_live"] = False
                self.engine.process_snapshot(cached)
        except Exception:
            pass
        # Fast initial live refresh in background
        self._tasks.append(asyncio.create_task(self._market_loop()))
        self._tasks.append(asyncio.create_task(self._news_and_lhb_loop()))

    async def stop(self) -> None:
        self._running = False
        for t in self._tasks:
            t.cancel()
        self._tasks.clear()

    async def refresh_market_once(self) -> dict[str, Any]:
        async with self._refresh_lock:
            snap = await self.market_collector.fetch_full_snapshot()
            new_anomalies = await asyncio.to_thread(self.engine.process_snapshot, snap)

            # Auto-record daily signals, leaderboard snapshots & update open paper-tracking returns
            def _post_persist() -> list[dict[str, Any]]:
                try:
                    record_daily_signals(self.engine)
                    update_tracking_returns(self.engine.stock_map)
                    if self.engine.buy_leaderboard:
                        temp = float(self.engine.overview.get("temperature", 50.0))
                        tlabel = str(self.engine.overview.get("temp_label", ""))
                        save_leaderboard_snapshot(self.engine.buy_leaderboard, temp, tlabel, snapshot_label="每日快照")
                        phase = current_market_phase()["phase"]
                        if phase == "tail_session":
                            save_leaderboard_snapshot(self.engine.buy_leaderboard, temp, tlabel, snapshot_label="尾盘快照")
                except Exception:
                    pass
                try:
                    return check_watchlist_price_alerts(self.engine.stock_map)
                except Exception:
                    return []

            price_alerts = await asyncio.to_thread(_post_persist)

            # Broadcast live update to connected browsers
            await self.ws_manager.broadcast(
                {
                    "type": "market_pulse",
                    "overview": self.engine.overview,
                    "leaderboard_top": self.engine.buy_leaderboard[:10],
                    "new_anomalies": new_anomalies[:10],
                    "price_alerts": price_alerts,
                }
            )

            # Optional WeCom push for qualifying Top leaderboard, anomalies & watchlist alerts
            for pa in price_alerts:
                await self.notifier.notify_watchlist_alert(pa)
            if self.engine.buy_leaderboard:
                temp = float(self.engine.overview.get("temperature", 50.0))
                for top_item in self.engine.buy_leaderboard[:3]:
                    await self.notifier.notify_leaderboard_top(top_item, temp)
            for anom in new_anomalies[:3]:
                await self.notifier.notify_anomaly(anom)

            return self.engine.overview

    async def _market_loop(self) -> None:
        first_run = True
        while self._running:
            try:
                await self.refresh_market_once()
            except Exception:
                pass
            settings = get_app_settings()
            phase = current_market_phase()["phase"]
            if first_run:
                first_run = False
            if phase in ("auction", "intraday", "tail_session"):
                interval = max(15, int(settings.get("poll_interval_sec", 15)))
            else:
                # Gently poll every 120s after market close to avoid rate limits
                interval = 120
            await asyncio.sleep(interval)

    async def _news_and_lhb_loop(self) -> None:
        await asyncio.sleep(1.5)
        lhb_synced_today = ""
        while self._running:
            try:
                name_map = {k: v["name"] for k, v in self.engine.stock_map.items()}
                inserted, g_inserted = await asyncio.gather(
                    self.news_collector.fetch_and_store(name_map),
                    self.global_news_collector.fetch_and_store(),
                )
                if inserted > 0 and self.engine.latest_snapshot:
                    self.engine.refresh_news_scores()
                    self.engine._compute_strategies_and_leaderboard(self.engine.latest_snapshot.get("stocks") or [])
                    await self.ws_manager.broadcast({"type": "news_updated", "inserted": inserted})
                if g_inserted > 0:
                    await self.ws_manager.broadcast({"type": "global_news_updated", "inserted": g_inserted})

                # Sync Dragon-Tiger list once per day (or immediately if empty)
                from datetime import datetime
                today = datetime.now().strftime("%Y-%m-%d")
                if lhb_synced_today != today:
                    res = await self.lhb_collector.fetch_and_store()
                    if res.get("count", 0) > 0:
                        lhb_synced_today = today
            except Exception:
                pass
            settings = get_app_settings()
            await asyncio.sleep(max(30, int(settings.get("news_interval_sec", 60))))


runtime = RuntimeManager()
