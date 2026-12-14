import json
import sqlite3
from contextlib import contextmanager
from datetime import datetime
from typing import Any

from app.config import CONFIG_DIR, DB_PATH, DEFAULT_STRATEGY_CONFIGS, SEED_CONFIG_DIR, AppSettings


def _connect() -> sqlite3.Connection:
    conn = sqlite3.connect(str(DB_PATH), check_same_thread=False, timeout=15)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA journal_mode=WAL;")
    conn.execute("PRAGMA synchronous=NORMAL;")
    return conn


@contextmanager
def get_db():
    conn = _connect()
    try:
        yield conn
        conn.commit()
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()


def init_db() -> None:
    with get_db() as conn:
        conn.executescript(
            """
            CREATE TABLE IF NOT EXISTS keyword_rules (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                keyword TEXT NOT NULL UNIQUE,
                category TEXT NOT NULL,
                weight INTEGER NOT NULL DEFAULT 10,
                enabled INTEGER NOT NULL DEFAULT 1,
                created_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS announcements (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                uid TEXT NOT NULL UNIQUE,
                code TEXT NOT NULL,
                name TEXT NOT NULL,
                source TEXT NOT NULL,
                title TEXT NOT NULL,
                url TEXT DEFAULT '',
                sentiment TEXT NOT NULL,
                score INTEGER NOT NULL DEFAULT 0,
                is_mine_alert INTEGER NOT NULL DEFAULT 0,
                matched_keywords_json TEXT NOT NULL DEFAULT '[]',
                published_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS strategy_configs (
                strategy_type TEXT PRIMARY KEY,
                name TEXT NOT NULL,
                weights_json TEXT NOT NULL,
                filters_json TEXT NOT NULL,
                updated_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS app_settings (
                key TEXT PRIMARY KEY,
                value_json TEXT NOT NULL,
                updated_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS watchlist (
                code TEXT PRIMARY KEY,
                name TEXT NOT NULL,
                note TEXT DEFAULT '',
                alert_high_price REAL,
                alert_low_price REAL,
                alert_change_pct REAL,
                alert_enabled INTEGER NOT NULL DEFAULT 1,
                last_triggered_at TEXT DEFAULT '',
                added_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS signal_records (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                trade_date TEXT NOT NULL,
                strategy_type TEXT NOT NULL,
                code TEXT NOT NULL,
                name TEXT NOT NULL,
                board TEXT NOT NULL DEFAULT '',
                sector TEXT NOT NULL DEFAULT '',
                trigger_time TEXT NOT NULL,
                trigger_price REAL NOT NULL,
                total_score REAL NOT NULL,
                market_temp REAL NOT NULL DEFAULT 50,
                reasons_json TEXT NOT NULL DEFAULT '[]',
                t1_high_pct REAL,
                t1_close_pct REAL,
                t3_close_pct REAL,
                t5_close_pct REAL,
                status TEXT NOT NULL DEFAULT 'tracking',
                UNIQUE(trade_date, strategy_type, code)
            );

            CREATE TABLE IF NOT EXISTS alert_logs (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                code TEXT NOT NULL,
                name TEXT NOT NULL,
                board TEXT NOT NULL DEFAULT '',
                sector TEXT NOT NULL DEFAULT '',
                anomaly_type TEXT NOT NULL,
                detail TEXT NOT NULL,
                price REAL NOT NULL,
                change_pct REAL NOT NULL,
                score REAL NOT NULL DEFAULT 0,
                is_mainline INTEGER NOT NULL DEFAULT 0,
                mine_pass INTEGER NOT NULL DEFAULT 1,
                created_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS dragon_tiger (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                trade_date TEXT NOT NULL,
                code TEXT NOT NULL,
                name TEXT NOT NULL,
                change_pct REAL NOT NULL DEFAULT 0,
                reason TEXT NOT NULL DEFAULT '',
                net_buy_wan REAL NOT NULL DEFAULT 0,
                buy_seats_json TEXT NOT NULL DEFAULT '[]',
                sell_seats_json TEXT NOT NULL DEFAULT '[]',
                synergy_tag TEXT NOT NULL DEFAULT '常规博弈',
                synergy_level TEXT NOT NULL DEFAULT 'mid',
                UNIQUE(trade_date, code)
            );

            CREATE TABLE IF NOT EXISTS seat_tags (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                pattern TEXT NOT NULL UNIQUE,
                tag TEXT NOT NULL,
                role TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS leaderboard_snapshots (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                trade_date TEXT NOT NULL,
                snapshot_label TEXT NOT NULL DEFAULT '每日快照',
                saved_at TEXT NOT NULL,
                market_temp REAL NOT NULL DEFAULT 50,
                temp_label TEXT NOT NULL DEFAULT '',
                total_stocks INTEGER NOT NULL DEFAULT 0,
                items_json TEXT NOT NULL,
                UNIQUE(trade_date, snapshot_label)
            );

            CREATE TABLE IF NOT EXISTS paper_account (
                id INTEGER PRIMARY KEY CHECK (id = 1),
                initial_cash REAL NOT NULL DEFAULT 100000.0,
                cash REAL NOT NULL DEFAULT 100000.0,
                commission_rate REAL NOT NULL DEFAULT 0.00025,
                stamp_tax_rate REAL NOT NULL DEFAULT 0.0005,
                t_plus_1_enabled INTEGER NOT NULL DEFAULT 1,
                updated_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS paper_positions (
                code TEXT PRIMARY KEY,
                name TEXT NOT NULL,
                board TEXT NOT NULL DEFAULT '',
                sector TEXT NOT NULL DEFAULT '',
                shares INTEGER NOT NULL,
                available_shares INTEGER NOT NULL,
                avg_cost REAL NOT NULL,
                buy_date TEXT NOT NULL,
                stop_loss_price REAL,
                take_profit_price REAL,
                updated_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS paper_trades (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                trade_time TEXT NOT NULL,
                trade_date TEXT NOT NULL,
                side TEXT NOT NULL,
                code TEXT NOT NULL,
                name TEXT NOT NULL,
                board TEXT NOT NULL DEFAULT '',
                price REAL NOT NULL,
                shares INTEGER NOT NULL,
                amount REAL NOT NULL,
                fee REAL NOT NULL DEFAULT 0.0,
                realized_pnl REAL,
                realized_pnl_pct REAL,
                note TEXT DEFAULT ''
            );

            CREATE TABLE IF NOT EXISTS global_news (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                uid TEXT NOT NULL UNIQUE,
                region TEXT NOT NULL DEFAULT 'domestic',
                category TEXT NOT NULL DEFAULT 'A股要闻',
                importance INTEGER NOT NULL DEFAULT 1,
                impact TEXT NOT NULL DEFAULT 'neutral',
                impact_sectors_json TEXT NOT NULL DEFAULT '[]',
                source TEXT NOT NULL,
                title TEXT NOT NULL,
                content TEXT NOT NULL,
                url TEXT DEFAULT '',
                published_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS daily_reviews (
                trade_date TEXT PRIMARY KEY,
                market_summary TEXT DEFAULT '',
                market_temp REAL NOT NULL DEFAULT 50,
                mood_tag TEXT DEFAULT '平稳',
                lessons_tags_json TEXT NOT NULL DEFAULT '[]',
                content TEXT DEFAULT '',
                tomorrow_plan TEXT DEFAULT '',
                focus_codes_json TEXT NOT NULL DEFAULT '[]',
                updated_at TEXT NOT NULL
            );

            CREATE INDEX IF NOT EXISTS idx_ann_code ON announcements(code);
            CREATE INDEX IF NOT EXISTS idx_ann_pub ON announcements(published_at DESC);
            CREATE INDEX IF NOT EXISTS idx_sig_date ON signal_records(trade_date DESC);
            CREATE INDEX IF NOT EXISTS idx_alert_time ON alert_logs(created_at DESC);
            CREATE INDEX IF NOT EXISTS idx_lhb_date ON dragon_tiger(trade_date DESC);
            CREATE INDEX IF NOT EXISTS idx_lb_snap_date ON leaderboard_snapshots(trade_date DESC);
            CREATE INDEX IF NOT EXISTS idx_paper_trades_id ON paper_trades(id DESC);
            CREATE INDEX IF NOT EXISTS idx_gnews_pub ON global_news(published_at DESC);
            CREATE INDEX IF NOT EXISTS idx_gnews_region ON global_news(region);
            """
        )

        now = datetime.now().isoformat(timespec="seconds")

        # Safe additive migration for existing watchlist table columns
        existing_wl_cols = {r[1] for r in conn.execute("PRAGMA table_info(watchlist)").fetchall()}
        for col_name, col_def in [
            ("alert_high_price", "REAL"),
            ("alert_low_price", "REAL"),
            ("alert_change_pct", "REAL"),
            ("alert_enabled", "INTEGER NOT NULL DEFAULT 1"),
            ("last_triggered_at", "TEXT DEFAULT ''"),
        ]:
            if col_name not in existing_wl_cols:
                conn.execute(f"ALTER TABLE watchlist ADD COLUMN {col_name} {col_def}")

        # Seed default keyword rules if empty
        cnt = conn.execute("SELECT COUNT(*) FROM keyword_rules").fetchone()[0]
        if cnt == 0:
            kw_path = CONFIG_DIR / "default_keywords.json"
            if not kw_path.exists():
                kw_path = SEED_CONFIG_DIR / "default_keywords.json"
            if kw_path.exists():
                rules = json.loads(kw_path.read_text(encoding="utf-8"))
                for r in rules:
                    conn.execute(
                        "INSERT OR IGNORE INTO keyword_rules (keyword, category, weight, enabled, created_at) VALUES (?, ?, ?, ?, ?)",
                        (r["keyword"], r["category"], int(r["weight"]), 1 if r.get("enabled", True) else 0, now),
                    )

        # Seed seat tags if empty
        scnt = conn.execute("SELECT COUNT(*) FROM seat_tags").fetchone()[0]
        if scnt == 0:
            st_path = CONFIG_DIR / "seat_tags.json"
            if not st_path.exists():
                st_path = SEED_CONFIG_DIR / "seat_tags.json"
            if st_path.exists():
                seats = json.loads(st_path.read_text(encoding="utf-8"))
                for s in seats:
                    conn.execute(
                        "INSERT OR IGNORE INTO seat_tags (pattern, tag, role) VALUES (?, ?, ?)",
                        (s["pattern"], s["tag"], s["role"]),
                    )

        # Seed strategy configs
        for stype, cfg in DEFAULT_STRATEGY_CONFIGS.items():
            conn.execute(
                "INSERT OR IGNORE INTO strategy_configs (strategy_type, name, weights_json, filters_json, updated_at) VALUES (?, ?, ?, ?, ?)",
                (
                    stype,
                    cfg["name"],
                    json.dumps(cfg["weights"], ensure_ascii=False),
                    json.dumps(cfg["filters"], ensure_ascii=False),
                    now,
                ),
            )

        # Seed app settings
        default_settings = AppSettings().model_dump()
        conn.execute(
            "INSERT OR IGNORE INTO app_settings (key, value_json, updated_at) VALUES (?, ?, ?)",
            ("global", json.dumps(default_settings, ensure_ascii=False), now),
        )

        # Seed default 100,000 RMB virtual paper-trading account
        conn.execute(
            """
            INSERT OR IGNORE INTO paper_account
            (id, initial_cash, cash, commission_rate, stamp_tax_rate, t_plus_1_enabled, updated_at)
            VALUES (1, 100000.0, 100000.0, 0.00025, 0.0005, 1, ?)
            """,
            (now,),
        )


def get_app_settings() -> dict[str, Any]:
    with get_db() as conn:
        row = conn.execute("SELECT value_json FROM app_settings WHERE key='global'").fetchone()
        base = AppSettings().model_dump()
        if row:
            saved = json.loads(row["value_json"])
            base.update(saved)
        return base


def save_app_settings(patch: dict[str, Any]) -> dict[str, Any]:
    current = get_app_settings()
    current.update(patch)
    validated = AppSettings(**current).model_dump()
    now = datetime.now().isoformat(timespec="seconds")
    with get_db() as conn:
        conn.execute(
            "INSERT OR REPLACE INTO app_settings (key, value_json, updated_at) VALUES ('global', ?, ?)",
            (json.dumps(validated, ensure_ascii=False), now),
        )
    return validated


def get_strategy_configs() -> dict[str, Any]:
    with get_db() as conn:
        rows = conn.execute("SELECT * FROM strategy_configs").fetchall()
        out = {}
        for r in rows:
            out[r["strategy_type"]] = {
                "strategy_type": r["strategy_type"],
                "name": r["name"],
                "weights": json.loads(r["weights_json"]),
                "filters": json.loads(r["filters_json"]),
                "updated_at": r["updated_at"],
            }
        return out


def update_strategy_config(strategy_type: str, weights: dict | None = None, filters: dict | None = None) -> dict[str, Any]:
    cfgs = get_strategy_configs()
    if strategy_type not in cfgs:
        raise ValueError(f"Unknown strategy {strategy_type}")
    cur = cfgs[strategy_type]
    if weights is not None:
        cur["weights"].update(weights)
    if filters is not None:
        cur["filters"].update(filters)
    now = datetime.now().isoformat(timespec="seconds")
    with get_db() as conn:
        conn.execute(
            "UPDATE strategy_configs SET weights_json=?, filters_json=?, updated_at=? WHERE strategy_type=?",
            (json.dumps(cur["weights"], ensure_ascii=False), json.dumps(cur["filters"], ensure_ascii=False), now, strategy_type),
        )
    cur["updated_at"] = now
    return cur
