import os
from pathlib import Path
from pydantic import BaseModel

ROOT_DIR = Path(__file__).resolve().parent.parent.parent
SEED_CONFIG_DIR = ROOT_DIR / "data" / "config"
DATA_DIR = Path(os.environ.get("DATA_DIR", str(ROOT_DIR / "data"))).resolve()
CONFIG_DIR = DATA_DIR / "config"
PARQUET_DIR = DATA_DIR / "parquet"
DB_PATH = DATA_DIR / "monitor.db"
FRONTEND_DIST_DIR = ROOT_DIR / "frontend" / "dist"

DATA_DIR.mkdir(parents=True, exist_ok=True)
CONFIG_DIR.mkdir(parents=True, exist_ok=True)
PARQUET_DIR.mkdir(parents=True, exist_ok=True)


class AppSettings(BaseModel):
    poll_interval_sec: int = 5
    news_interval_sec: int = 60
    mine_strict: bool = True
    alert_min_score: int = 82
    sound_enabled: bool = True
    desktop_notify: bool = True
    wecom_enabled: bool = False
    wecom_webhook: str = ""
    wecom_min_score: int = 85
    wecom_cooldown_min: int = 15
    boards_enabled: list[str] = ["沪主板", "深主板", "创业板", "科创板", "北交所"]


DEFAULT_STRATEGY_CONFIGS = {
    "A": {
        "name": "盘中强势追击 / 竞价异动",
        "weights": {"anomaly": 30, "fund": 25, "sector": 25, "chip": 10, "news": 10},
        "filters": {
            "min_change_pct": 1.5,
            "max_change_pct": 29.8,
            "min_vol_ratio": 1.4,
            "min_amount_wan": 5000,
            "min_score": 72,
            "boards": ["沪主板", "深主板", "创业板", "科创板", "北交所"],
        },
    },
    "B": {
        "name": "尾盘潜伏选股",
        "weights": {"anomaly": 15, "fund": 30, "sector": 15, "chip": 25, "news": 15},
        "filters": {
            "min_change_pct": 1.2,
            "max_change_pct": 6.2,
            "min_turnover": 2.5,
            "max_turnover": 18.0,
            "min_amount_wan": 10000,
            "min_score": 70,
            "boards": ["沪主板", "深主板", "创业板", "科创板", "北交所"],
        },
    },
    "C": {
        "name": "事件驱动 + 波段趋势",
        "weights": {"anomaly": 10, "fund": 25, "sector": 15, "chip": 20, "news": 30},
        "filters": {
            "min_change_pct": -1.5,
            "max_change_pct": 12.0,
            "min_amount_wan": 8000,
            "min_score": 70,
            "boards": ["沪主板", "深主板", "创业板", "科创板", "北交所"],
        },
    },
}
