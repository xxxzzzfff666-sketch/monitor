import time
from datetime import datetime
from typing import Any

import httpx

from app.db.database import get_app_settings


class WeComNotifier:
    """Enterprise WeChat (企业微信) Group Robot Webhook notifier with cooldown."""

    def __init__(self) -> None:
        self._last_sent: dict[str, float] = {}

    async def send_markdown(self, webhook_url: str, markdown_content: str) -> tuple[bool, str]:
        url = (webhook_url or "").strip()
        if not url:
            return False, "未配置企业微信 Webhook 地址"
        payload = {
            "msgtype": "markdown",
            "markdown": {"content": markdown_content},
        }
        try:
            async with httpx.AsyncClient(timeout=8.0, trust_env=False) as client:
                resp = await client.post(url, json=payload)
                data = resp.json()
                if data.get("errcode") == 0:
                    return True, "发送成功"
                return False, f"企业微信返回错误: {data.get('errmsg', resp.text)}"
        except Exception as e:
            return False, f"请求失败: {e}"

    async def send_test(self, webhook_url: str | None = None) -> tuple[bool, str]:
        settings = get_app_settings()
        target = webhook_url if webhook_url is not None else settings.get("wecom_webhook", "")
        now_str = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
        md = (
            f"### ✅ A股全景监测台 · 企业微信提醒测试\n"
            f"> 发送时间：`{now_str}`\n"
            f"> 当前配置：全板块监测（主板/创业板/科创板/北交所）\n"
            f"> 推送门槛：短线推荐评分 >= **{settings.get('wecom_min_score', 85)}分**\n\n"
            f"当短线推荐购买排行榜出现高分标的或盘中触发强异动时，系统将自动推送到此群。"
        )
        return await self.send_markdown(target, md)

    async def notify_leaderboard_top(self, item: dict[str, Any], market_temp: float) -> bool:
        settings = get_app_settings()
        if not settings.get("wecom_enabled") or not settings.get("wecom_webhook"):
            return False
        min_score = float(settings.get("wecom_min_score", 85))
        if float(item.get("buy_score", 0)) < min_score:
            return False

        cooldown = int(settings.get("wecom_cooldown_min", 15)) * 60
        key = f"lb:{item['code']}"
        now = time.time()
        if now - self._last_sent.get(key, 0.0) < cooldown:
            return False
        self._last_sent[key] = now

        reasons = "；".join(item.get("reasons", [])[:3])
        md = (
            f"### 🚀 短线推荐购买榜 Top{item.get('rank', '-')} · {item['name']}({item['code']})\n"
            f"> 板块：`{item['board']}` · `{item['sector']}`\n"
            f"> 现价：**{item['price']}**（<font color=\"warning\">{item['change_pct']:+.2f}%</font>）\n"
            f"> 推荐评分：<font color=\"info\">**{item['buy_score']}分**</font>（{item['buy_rating']} · 策略{'/'.join(item.get('matched_strategies', []))}）\n"
            f"> 主力净流：**{item['main_net_wan']/10000:+.2f}亿**（占比 {item['main_net_pct']:.1f}%）\n"
            f"> 参考买点：`{item.get('entry_zone', '-')}` | 目标位：`{item.get('target_price', '-')}` | 止损：`{item.get('stop_loss', '-')}`\n"
            f"> 大盘温度：`{market_temp}°` | 理由：{reasons}\n"
            f"> <font color=\"comment\">*注：本地量化辅助信号，不构成投资建议*</font>"
        )
        ok, _ = await self.send_markdown(settings["wecom_webhook"], md)
        return ok

    async def notify_anomaly(self, anomaly: dict[str, Any]) -> bool:
        settings = get_app_settings()
        if not settings.get("wecom_enabled") or not settings.get("wecom_webhook"):
            return False
        if not anomaly.get("mine_pass", True):
            return False
        min_score = float(settings.get("wecom_min_score", 85))
        if float(anomaly.get("score", 0)) < min_score:
            return False

        cooldown = int(settings.get("wecom_cooldown_min", 15)) * 60
        key = f"anom:{anomaly['code']}:{anomaly['anomaly_type']}"
        now = time.time()
        if now - self._last_sent.get(key, 0.0) < cooldown:
            return False
        self._last_sent[key] = now

        md = (
            f"### ⚡ 盘中异动预警 · {anomaly['name']}({anomaly['code']})\n"
            f"> 异动类型：**{anomaly['anomaly_type']}**（`{anomaly['board']}` · `{anomaly['sector']}`）\n"
            f"> 现价：**{anomaly['price']}**（{anomaly['change_pct']:+.2f}%） | 评分：**{anomaly['score']}分**\n"
            f"> 详情：{anomaly['detail']}\n"
            f"> 时间：`{anomaly['time']}`"
        )
        ok, _ = await self.send_markdown(settings["wecom_webhook"], md)
        return ok

    async def notify_watchlist_alert(self, alert: dict[str, Any]) -> bool:
        settings = get_app_settings()
        if not settings.get("wecom_enabled") or not settings.get("wecom_webhook"):
            return False
        md = (
            f"### 🔔 自选股价格预警 · {alert['name']}({alert['code']})\n"
            f"> 现价：**¥{alert['price']:.2f}**（{alert['change_pct']:+.2f}%）\n"
            f"> 触发条件：{alert['reason']}\n"
            f"> 时间：`{alert['time']}`"
        )
        ok, _ = await self.send_markdown(settings["wecom_webhook"], md)
        return ok
