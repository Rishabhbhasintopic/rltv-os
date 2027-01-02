#!/usr/bin/env python3
"""
RLTV OS 1.1 — Local SQLite Persistence & Migration Engine
Stores websites, app preferences, watchlist, recent activity, home layout config,
voice preferences, signed store apps, and search history.
NEVER stores browser cookies, Google tokens, or Home Assistant secrets.
"""

import json
import logging
import os
import shutil
import sqlite3
import threading
import time
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

logger = logging.getLogger("rltv-db")

DEFAULT_DB_PATH = Path(os.environ.get("RLTV_DB_PATH", "/var/lib/rltv/rltv.db"))
DEFAULT_BACKUP_DIR = Path(os.environ.get("RLTV_DB_BACKUP_DIR", "/var/lib/rltv/backups"))

MIGRATIONS: List[Tuple[int, str, str]] = [
    (
        1,
        "initial_rltv_1_1_schema",
        """
        CREATE TABLE IF NOT EXISTS websites (
            id TEXT PRIMARY KEY,
            name TEXT NOT NULL,
            url TEXT NOT NULL,
            homepage_url TEXT NOT NULL DEFAULT '',
            icon_url TEXT NOT NULL DEFAULT '',
            background_url TEXT NOT NULL DEFAULT '',
            profile_slug TEXT NOT NULL,
            launch_mode TEXT NOT NULL DEFAULT 'kiosk_fullscreen',
            zoom_level INTEGER NOT NULL DEFAULT 100,
            user_agent_mode TEXT NOT NULL DEFAULT 'desktop_linux',
            custom_user_agent TEXT NOT NULL DEFAULT '',
            enabled INTEGER NOT NULL DEFAULT 1,
            pinned INTEGER NOT NULL DEFAULT 0,
            sort_order INTEGER NOT NULL DEFAULT 100,
            last_opened_at TEXT NOT NULL DEFAULT '',
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS app_preferences (
            app_id TEXT PRIMARY KEY,
            pinned INTEGER NOT NULL DEFAULT 0,
            sort_order INTEGER NOT NULL DEFAULT 100,
            enabled INTEGER NOT NULL DEFAULT 1,
            launch_mode TEXT NOT NULL DEFAULT 'kiosk_fullscreen',
            user_agent_mode TEXT NOT NULL DEFAULT 'default',
            custom_user_agent TEXT NOT NULL DEFAULT '',
            compatibility_profile TEXT NOT NULL DEFAULT 'auto',
            memory_limit_mb INTEGER NOT NULL DEFAULT 1800,
            last_opened_at TEXT NOT NULL DEFAULT '',
            launch_count INTEGER NOT NULL DEFAULT 0,
            updated_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS watchlist (
            id TEXT PRIMARY KEY,
            title TEXT NOT NULL,
            provider TEXT NOT NULL DEFAULT 'custom',
            url TEXT NOT NULL DEFAULT '',
            app_id TEXT NOT NULL DEFAULT '',
            thumbnail_url TEXT NOT NULL DEFAULT '',
            notes TEXT NOT NULL DEFAULT '',
            completed INTEGER NOT NULL DEFAULT 0,
            progress_label TEXT NOT NULL DEFAULT '',
            added_at TEXT NOT NULL,
            last_accessed_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS recent_activity (
            id TEXT PRIMARY KEY,
            kind TEXT NOT NULL,
            item_id TEXT NOT NULL,
            title TEXT NOT NULL,
            provider TEXT NOT NULL DEFAULT '',
            url TEXT NOT NULL DEFAULT '',
            thumbnail_url TEXT NOT NULL DEFAULT '',
            accessed_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS kv_config (
            namespace TEXT NOT NULL,
            key TEXT NOT NULL,
            value_json TEXT NOT NULL,
            updated_at TEXT NOT NULL,
            PRIMARY KEY (namespace, key)
        );

        CREATE TABLE IF NOT EXISTS installed_store_apps (
            app_id TEXT PRIMARY KEY,
            name TEXT NOT NULL,
            version TEXT NOT NULL,
            developer TEXT NOT NULL DEFAULT 'RLTV Labs',
            website_id TEXT NOT NULL DEFAULT '',
            manifest_json TEXT NOT NULL,
            signature_verified INTEGER NOT NULL DEFAULT 1,
            permissions_json TEXT NOT NULL DEFAULT '[]',
            installed_at TEXT NOT NULL,
            updated_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS search_history (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            query TEXT NOT NULL,
            provider TEXT NOT NULL DEFAULT 'all',
            created_at TEXT NOT NULL
        );

        CREATE INDEX IF NOT EXISTS idx_recent_accessed ON recent_activity(accessed_at DESC);
        CREATE INDEX IF NOT EXISTS idx_watchlist_accessed ON watchlist(last_accessed_at DESC);
        CREATE INDEX IF NOT EXISTS idx_websites_order ON websites(sort_order ASC, name ASC);
        """,
    ),
]


def utc_now_iso() -> str:
    return time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())


class RLTVDatabase:
    """Thread-safe SQLite database with versioned migrations and automatic backups."""

    def __init__(self, db_path: Optional[Path] = None, backup_dir: Optional[Path] = None) -> None:
        self.db_path = Path(db_path) if db_path else DEFAULT_DB_PATH
        self.backup_dir = Path(backup_dir) if backup_dir else (
            self.db_path.parent / "backups" if db_path else DEFAULT_BACKUP_DIR
        )
        self._lock = threading.RLock()
        self._ensure_parent_dirs()
        self.run_migrations()

    def _ensure_parent_dirs(self) -> None:
        try:
            self.db_path.parent.mkdir(parents=True, exist_ok=True)
            self.backup_dir.mkdir(parents=True, exist_ok=True)
        except OSError:
            # Fallback for non-root test/dev environments
            fallback = Path("/tmp/rltv-db")
            fallback.mkdir(parents=True, exist_ok=True)
            self.db_path = fallback / self.db_path.name
            self.backup_dir = fallback / "backups"
            self.backup_dir.mkdir(parents=True, exist_ok=True)

    def _connect(self) -> sqlite3.Connection:
        conn = sqlite3.connect(str(self.db_path), timeout=10.0, check_same_thread=False)
        conn.row_factory = sqlite3.Row
        conn.execute("PRAGMA journal_mode=WAL;")
        conn.execute("PRAGMA synchronous=NORMAL;")
        conn.execute("PRAGMA foreign_keys=ON;")
        return conn

    def backup_database(self, tag: str = "auto") -> Optional[Path]:
        """Create a consistent SQLite backup snapshot."""
        with self._lock:
            if not self.db_path.exists():
                return None
            ts = time.strftime("%Y%m%d-%H%M%S", time.gmtime())
            dest = self.backup_dir / f"rltv-{tag}-{ts}.db"
            try:
                src = self._connect()
                dst = sqlite3.connect(str(dest))
                with dst:
                    src.backup(dst)
                dst.close()
                src.close()
                # Keep at most 10 recent backups
                snaps = sorted(self.backup_dir.glob("rltv-*.db"), key=lambda p: p.stat().st_mtime, reverse=True)
                for old in snaps[10:]:
                    old.unlink(missing_ok=True)
                return dest
            except Exception as exc:
                logger.warning("SQLite backup failed: %s", exc)
                return None

    def restore_latest_backup(self) -> bool:
        """Restore the most recent SQLite backup snapshot if corruption is detected."""
        with self._lock:
            snaps = sorted(self.backup_dir.glob("rltv-*.db"), key=lambda p: p.stat().st_mtime, reverse=True)
            if not snaps:
                return False
            try:
                shutil.copy2(snaps[0], self.db_path)
                logger.info("Restored SQLite database from backup %s", snaps[0])
                return True
            except Exception as exc:
                logger.error("Failed to restore SQLite backup: %s", exc)
                return False

    def run_migrations(self) -> int:
        with self._lock:
            conn = self._connect()
            try:
                conn.execute(
                    """
                    CREATE TABLE IF NOT EXISTS schema_migrations (
                        version INTEGER PRIMARY KEY,
                        name TEXT NOT NULL,
                        applied_at TEXT NOT NULL
                    )
                    """
                )
                applied = {
                    int(r["version"])
                    for r in conn.execute("SELECT version FROM schema_migrations").fetchall()
                }
                pending = [m for m in MIGRATIONS if m[0] not in applied]
                if pending and applied:
                    conn.close()
                    self.backup_database(tag=f"pre-m{pending[0][0]}")
                    conn = self._connect()
                for ver, name, sql in pending:
                    logger.info("Applying RLTV SQLite migration v%d (%s)...", ver, name)
                    conn.executescript(sql)
                    conn.execute(
                        "INSERT INTO schema_migrations (version, name, applied_at) VALUES (?, ?, ?)",
                        (ver, name, utc_now_iso()),
                    )
                    conn.commit()
                row = conn.execute("SELECT COALESCE(MAX(version), 0) AS v FROM schema_migrations").fetchone()
                return int(row["v"]) if row else 0
            finally:
                conn.close()

    def get_schema_version(self) -> int:
        with self._lock:
            conn = self._connect()
            try:
                row = conn.execute("SELECT COALESCE(MAX(version), 0) AS v FROM schema_migrations").fetchone()
                return int(row["v"]) if row else 0
            finally:
                conn.close()

    def get_kv(self, namespace: str, key: str, default: Any = None) -> Any:
        with self._lock:
            conn = self._connect()
            try:
                row = conn.execute(
                    "SELECT value_json FROM kv_config WHERE namespace = ? AND key = ?",
                    (namespace, key),
                ).fetchone()
                if not row:
                    return default
                return json.loads(row["value_json"])
            except Exception:
                return default
            finally:
                conn.close()

    def set_kv(self, namespace: str, key: str, value: Any) -> None:
        self.set_many(namespace, {key: value})

    def set_many(self, namespace: str, values: Dict[str, Any]) -> None:
        """Commit a settings patch together, including all location fields."""
        if not values:
            return
        with self._lock:
            conn = self._connect()
            try:
                conn.executemany(
                    """
                    INSERT INTO kv_config (namespace, key, value_json, updated_at)
                    VALUES (?, ?, ?, ?)
                    ON CONFLICT(namespace, key) DO UPDATE SET
                        value_json = excluded.value_json,
                        updated_at = excluded.updated_at
                    """,
                    [(namespace, k, json.dumps(v), utc_now_iso()) for k, v in values.items()],
                )
                conn.commit()
            finally:
                conn.close()

    def get_namespace(self, namespace: str) -> Dict[str, Any]:
        with self._lock:
            conn = self._connect()
            try:
                rows = conn.execute(
                    "SELECT key, value_json FROM kv_config WHERE namespace = ?",
                    (namespace,),
                ).fetchall()
                out: Dict[str, Any] = {}
                for r in rows:
                    try:
                        out[str(r["key"])] = json.loads(r["value_json"])
                    except Exception:
                        pass
                return out
            finally:
                conn.close()

    def query_all(self, sql: str, params: Tuple[Any, ...] = ()) -> List[Dict[str, Any]]:
        with self._lock:
            conn = self._connect()
            try:
                rows = conn.execute(sql, params).fetchall()
                return [dict(r) for r in rows]
            finally:
                conn.close()

    def query_one(self, sql: str, params: Tuple[Any, ...] = ()) -> Optional[Dict[str, Any]]:
        with self._lock:
            conn = self._connect()
            try:
                row = conn.execute(sql, params).fetchone()
                return dict(row) if row else None
            finally:
                conn.close()

    def execute(self, sql: str, params: Tuple[Any, ...] = ()) -> int:
        with self._lock:
            conn = self._connect()
            try:
                cur = conn.execute(sql, params)
                conn.commit()
                return cur.rowcount
            finally:
                conn.close()
