"""SQLite metadata repository for RLTV OS OTA Server."""

import sqlite3
import time
from pathlib import Path
from typing import Any, Dict, List, Optional

VALID_CHANNELS = ("stable", "beta", "development")


class OTADatabase:
    def __init__(self, db_path: Path):
        self.db_path = Path(db_path)
        self.db_path.parent.mkdir(parents=True, exist_ok=True)
        self._init_schema()

    def _connect(self) -> sqlite3.Connection:
        con = sqlite3.connect(str(self.db_path))
        con.row_factory = sqlite3.Row
        return con

    def _init_schema(self) -> None:
        with self._connect() as con:
            con.executescript(
                """
                CREATE TABLE IF NOT EXISTS releases (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    product TEXT NOT NULL,
                    channel TEXT NOT NULL,
                    version TEXT NOT NULL,
                    minimum_supported_version TEXT NOT NULL,
                    architecture TEXT NOT NULL DEFAULT "amd64",
                    release_date TEXT NOT NULL,
                    release_name TEXT NOT NULL,
                    release_notes TEXT NOT NULL,
                    filename TEXT NOT NULL,
                    package_size INTEGER NOT NULL,
                    sha256 TEXT NOT NULL,
                    signature TEXT NOT NULL,
                    mandatory INTEGER NOT NULL DEFAULT 0,
                    reboot_required INTEGER NOT NULL DEFAULT 1,
                    is_active INTEGER NOT NULL DEFAULT 0,
                    created_at TEXT NOT NULL,
                    UNIQUE(channel, version)
                );

                CREATE TABLE IF NOT EXISTS audit_history (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    channel TEXT NOT NULL,
                    action TEXT NOT NULL,
                    from_version TEXT,
                    to_version TEXT NOT NULL,
                    note TEXT,
                    created_at TEXT NOT NULL
                );
                """
            )

    def publish_release(self, rec: Dict[str, Any], set_active: bool = True) -> None:
        channel = rec["channel"]
        if channel not in VALID_CHANNELS:
            raise ValueError(f"Unsupported channel: {channel}")
        ts = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())
        with self._connect() as con:
            prev = con.execute(
                "SELECT version FROM releases WHERE channel=? AND is_active=1 LIMIT 1",
                (channel,),
            ).fetchone()
            prev_ver = prev["version"] if prev else None
            if set_active:
                con.execute("UPDATE releases SET is_active=0 WHERE channel=?", (channel,))
            con.execute(
                """
                INSERT INTO releases (
                    product, channel, version, minimum_supported_version, architecture,
                    release_date, release_name, release_notes, filename, package_size,
                    sha256, signature, mandatory, reboot_required, is_active, created_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(channel, version) DO UPDATE SET
                    product=excluded.product,
                    minimum_supported_version=excluded.minimum_supported_version,
                    architecture=excluded.architecture,
                    release_date=excluded.release_date,
                    release_name=excluded.release_name,
                    release_notes=excluded.release_notes,
                    filename=excluded.filename,
                    package_size=excluded.package_size,
                    sha256=excluded.sha256,
                    signature=excluded.signature,
                    mandatory=excluded.mandatory,
                    reboot_required=excluded.reboot_required,
                    is_active=excluded.is_active
                """,
                (
                    rec["product"],
                    channel,
                    rec["version"],
                    rec["minimum_supported_version"],
                    rec.get("architecture", "amd64"),
                    rec["release_date"],
                    rec["release_name"],
                    rec["release_notes"],
                    rec["filename"],
                    int(rec["package_size"]),
                    rec["sha256"],
                    rec["signature"],
                    1 if rec.get("mandatory") else 0,
                    1 if rec.get("reboot_required", True) else 0,
                    1 if set_active else 0,
                    ts,
                ),
            )
            con.execute(
                "INSERT INTO audit_history (channel, action, from_version, to_version, note, created_at) VALUES (?, ?, ?, ?, ?, ?)",
                (channel, "publish", prev_ver, rec["version"], rec.get("release_name", ""), ts),
            )

    def get_latest(self, channel: str) -> Optional[Dict[str, Any]]:
        with self._connect() as con:
            row = con.execute(
                "SELECT * FROM releases WHERE channel=? AND is_active=1 ORDER BY id DESC LIMIT 1",
                (channel,),
            ).fetchone()
            return dict(row) if row else None

    def get_release(self, channel: str, version: str) -> Optional[Dict[str, Any]]:
        with self._connect() as con:
            row = con.execute(
                "SELECT * FROM releases WHERE channel=? AND version=? LIMIT 1",
                (channel, version),
            ).fetchone()
            return dict(row) if row else None

    def list_releases(self, channel: Optional[str] = None) -> List[Dict[str, Any]]:
        with self._connect() as con:
            if channel:
                rows = con.execute(
                    "SELECT * FROM releases WHERE channel=? ORDER BY id DESC",
                    (channel,),
                ).fetchall()
            else:
                rows = con.execute("SELECT * FROM releases ORDER BY channel, id DESC").fetchall()
            return [dict(r) for r in rows]

    def rollback_to(self, channel: str, version: str) -> Dict[str, Any]:
        ts = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())
        with self._connect() as con:
            target = con.execute(
                "SELECT * FROM releases WHERE channel=? AND version=? LIMIT 1",
                (channel, version),
            ).fetchone()
            if not target:
                raise KeyError(f"Release {version} not found in channel {channel}")
            prev = con.execute(
                "SELECT version FROM releases WHERE channel=? AND is_active=1 LIMIT 1",
                (channel,),
            ).fetchone()
            prev_ver = prev["version"] if prev else None
            con.execute("UPDATE releases SET is_active=0 WHERE channel=?", (channel,))
            con.execute(
                "UPDATE releases SET is_active=1 WHERE channel=? AND version=?",
                (channel, version),
            )
            con.execute(
                "INSERT INTO audit_history (channel, action, from_version, to_version, note, created_at) VALUES (?, ?, ?, ?, ?, ?)",
                (channel, "rollback", prev_ver, version, f"Rolled back {channel} pointer to {version}", ts),
            )
            return dict(target)

    def get_history(self, channel: Optional[str] = None, limit: int = 50) -> List[Dict[str, Any]]:
        with self._connect() as con:
            if channel:
                rows = con.execute(
                    "SELECT * FROM audit_history WHERE channel=? ORDER BY id DESC LIMIT ?",
                    (channel, limit),
                ).fetchall()
            else:
                rows = con.execute(
                    "SELECT * FROM audit_history ORDER BY id DESC LIMIT ?",
                    (limit,),
                ).fetchall()
            return [dict(r) for r in rows]
