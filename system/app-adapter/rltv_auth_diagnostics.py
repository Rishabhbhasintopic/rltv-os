#!/usr/bin/env python3
"""
RL TV OS — Streaming Authentication & Profile Persistence Diagnostics
Inspects per-service Chromium profile integrity, ownership, SQLite Cookie DB
header accessibility (WITHOUT reading any cookie values or secrets), IndexedDB
accessibility, lock status, NTP clock sync, and sanitized troubleshooting logs.
Never provides a Clear Authentication Data operation.
"""

import grp
import json
import os
import pwd
import shutil
import stat
import subprocess
import time
from pathlib import Path
from typing import Dict, List, Optional, Tuple

SUPPORTED_AUTH_APPS: List[Dict[str, str]] = [
    {"appId": "youtube", "slug": "youtube", "name": "YouTube"},
    {"appId": "netflix", "slug": "netflix", "name": "Netflix"},
    {"appId": "primevideo", "slug": "prime-video", "name": "Prime Video"},
    {"appId": "jiohotstar", "slug": "jiohotstar", "name": "JioHotstar"},
    {"appId": "sonyliv", "slug": "sonyliv", "name": "SonyLIV"},
    {"appId": "spotify", "slug": "spotify", "name": "Spotify"},
    {"appId": "plex", "slug": "plex", "name": "Plex"},
    {"appId": "jellyfin", "slug": "jellyfin", "name": "Jellyfin"},
    {"appId": "browser", "slug": "browser", "name": "Browser"},
]

SQLITE_MAGIC = b"SQLite format 3\x00"


def atomic_write_json(path: Path, payload: Dict[str, object]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(path.suffix + ".tmp")
    tmp.write_text(json.dumps(payload, indent=2), encoding="utf-8")
    os.replace(tmp, path)


def _format_ts(epoch: Optional[float]) -> Optional[str]:
    if epoch is None or epoch <= 0:
        return None
    return time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime(epoch))


def _resolve_owner(st: os.stat_result) -> Tuple[str, str, bool]:
    try:
        user_name = pwd.getpwuid(st.st_uid).pw_name
    except KeyError:
        user_name = str(st.st_uid)
    try:
        group_name = grp.getgrgid(st.st_gid).gr_name
    except KeyError:
        group_name = str(st.st_gid)
    mode_str = oct(stat.S_IMODE(st.st_mode))[2:]
    return f"{user_name}:{group_name} ({mode_str})", user_name, (user_name == "rltv")


def _check_sqlite_header_only(db_path: Path) -> Tuple[bool, bool, str]:
    """
    Checks whether the SQLite Cookie database exists and starts with the valid
    16-byte SQLite3 magic header. NEVER queries rows or exposes any cookie data.
    """
    if not db_path.exists():
        return False, False, "Not yet created (sign in once to initialize)"
    try:
        with db_path.open("rb") as fh:
            header = fh.read(16)
        if header == SQLITE_MAGIC:
            return True, True, "Accessible (valid SQLite header)"
        if len(header) == 0:
            return True, False, "Empty file (0 bytes)"
        return True, False, "Unreadable or corrupt SQLite header"
    except PermissionError:
        return True, False, "Permission denied"
    except OSError as exc:
        return True, False, f"I/O error: {exc.strerror or exc}"


def _find_profile_pids(profile_dir: Path) -> List[int]:
    try:
        res = subprocess.run(
            ["pgrep", "-f", f"user-data-dir={profile_dir}"],
            capture_output=True,
            text=True,
            timeout=1.5,
            check=False,
        )
        if res.returncode == 0:
            return [int(x) for x in res.stdout.split() if x.strip().isdigit()]
    except Exception:
        pass
    return []


def _check_clock_sync() -> Dict[str, object]:
    utc_now = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())
    ntp_synced: Optional[bool] = None
    if shutil.which("timedatectl"):
        try:
            res = subprocess.run(
                ["timedatectl", "show", "-p", "NTPSynchronized", "--value"],
                capture_output=True,
                text=True,
                timeout=1.5,
                check=False,
            )
            if res.returncode == 0:
                val = res.stdout.strip().lower()
                if val in ("yes", "true"):
                    ntp_synced = True
                elif val in ("no", "false"):
                    ntp_synced = False
        except Exception:
            pass
    return {"utcTime": utc_now, "ntpSynchronized": ntp_synced}


class AuthDiagnosticsManager:
    def __init__(
        self,
        profiles_root: Optional[Path] = None,
        meta_path: Optional[Path] = None,
        log_path: Optional[Path] = None,
        expected_user: str = "rltv",
    ) -> None:
        self.profiles_root = profiles_root or Path(
            os.environ.get("RLTV_PROFILES_ROOT", "/home/rltv/.config/rltv-profiles")
        )
        self.meta_path = meta_path or Path(
            os.environ.get("RLTV_AUTH_META_PATH", "/var/lib/rltv/auth-meta.json")
        )
        self.log_path = log_path or Path(
            os.environ.get("RLTV_AUTH_LOG_PATH", "/var/lib/rltv/auth-diagnostics.log")
        )
        self.expected_user = expected_user

    def _load_meta(self) -> Dict[str, object]:
        if self.meta_path.exists():
            try:
                return json.loads(self.meta_path.read_text(encoding="utf-8"))
            except Exception:
                return {}
        return {}

    def record_event(self, level: str, app_slug: str, message: str) -> None:
        ts = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())
        try:
            self.log_path.parent.mkdir(parents=True, exist_ok=True)
            with self.log_path.open("a", encoding="utf-8") as fh:
                fh.write(f"[{ts}] [{level}:{app_slug}] {message}\n")
        except Exception:
            pass

    def inspect_app(self, app_info: Dict[str, str], meta_apps: Dict[str, object]) -> Dict[str, object]:
        slug = app_info["slug"]
        pdir = self.profiles_root / slug
        default_dir = pdir / "Default"
        exists = pdir.exists() and pdir.is_dir()

        ownership = "Missing"
        ownership_ok = False
        if exists:
            try:
                st = os.stat(pdir)
                ownership, owner_user, _ = _resolve_owner(st)
                ownership_ok = (owner_user == self.expected_user) or (
                    self.expected_user == "rltv" and os.geteuid() != 0 and st.st_uid == os.geteuid()
                )
            except OSError:
                ownership = "Unreadable"

        # Cookie DB existence & accessibility (never reads cookie contents!)
        cookies_path = default_dir / "Cookies"
        cookies_exists, cookies_accessible, cookies_status = _check_sqlite_header_only(cookies_path)

        # Local Storage & IndexedDB & Service Worker accessibility
        idb_dir = default_dir / "IndexedDB"
        idb_exists = idb_dir.exists() and idb_dir.is_dir()
        idb_accessible = idb_exists and os.access(idb_dir, os.R_OK | os.X_OK)

        ls_dir = default_dir / "Local Storage"
        ls_exists = ls_dir.exists() and ls_dir.is_dir()

        sw_dir = default_dir / "Service Worker"
        sw_exists = sw_dir.exists() and sw_dir.is_dir()

        # Last successful profile write across key persistence files (mtime only)
        latest_mtime: Optional[float] = None
        for cand in (
            cookies_path,
            default_dir / "Cookies-journal",
            default_dir / "Preferences",
            ls_dir / "leveldb",
            idb_dir,
            pdir / "Local State",
        ):
            if cand.exists():
                try:
                    m = cand.stat().st_mtime
                    if latest_mtime is None or m > latest_mtime:
                        latest_mtime = m
                except OSError:
                    pass

        # Browser process & SingletonLock status
        pids = _find_profile_pids(pdir)
        singleton_lock = pdir / "SingletonLock"
        lock_exists = singleton_lock.exists() or singleton_lock.is_symlink()
        if pids:
            lock_status = f"Running (PID {pids[0]})"
        elif lock_exists:
            lock_status = "Stale SingletonLock detected (safe to repair)"
        else:
            lock_status = "Idle (unlocked)"

        app_meta = meta_apps.get(slug, {}) if isinstance(meta_apps, dict) else {}
        if not isinstance(app_meta, dict):
            app_meta = {}

        last_error = str(app_meta.get("lastError") or "")
        if exists and not ownership_ok and not last_error:
            last_error = f"Profile owned by {ownership} instead of {self.expected_user}"
        elif cookies_exists and not cookies_accessible and not last_error:
            last_error = f"Cookie DB issue: {cookies_status}"
        elif not pids and lock_exists and not last_error:
            last_error = "Stale SingletonLock left from unclean shutdown"

        return {
            "appId": app_info["appId"],
            "slug": slug,
            "name": app_info["name"],
            "profileDir": str(pdir),
            "profileExists": exists,
            "ownership": ownership,
            "ownershipOk": ownership_ok,
            "lastBrowserShutdown": app_meta.get("lastShutdown"),
            "lastShutdownClean": app_meta.get("lastShutdownClean"),
            "lastProfileWrite": _format_ts(latest_mtime),
            "cookieDbExists": cookies_exists,
            "cookieDbAccessible": cookies_accessible,
            "cookieDbStatus": cookies_status,
            "indexedDbExists": idb_exists,
            "indexedDbAccessible": idb_accessible,
            "localStorageExists": ls_exists,
            "serviceWorkerExists": sw_exists,
            "runningPids": pids,
            "singletonLockPresent": lock_exists,
            "processLockStatus": lock_status,
            "lastAuthError": last_error or None,
        }

    def run_diagnostics(self) -> Dict[str, object]:
        meta = self._load_meta()
        meta_apps = meta.get("apps", {}) if isinstance(meta, dict) else {}
        apps_report = [self.inspect_app(app, meta_apps) for app in SUPPORTED_AUTH_APPS]
        clock = _check_clock_sync()
        return {
            "ok": True,
            "checkedAt": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
            "profilesRoot": str(self.profiles_root),
            "lastGlobalShutdown": meta.get("lastGlobalShutdown") if isinstance(meta, dict) else None,
            "lastGlobalShutdownClean": meta.get("lastGlobalShutdownClean") if isinstance(meta, dict) else None,
            "clock": clock,
            "apps": apps_report,
        }

    def repair_permissions(self) -> Dict[str, object]:
        """
        Safely ensures profile directories exist, repairs ownership to expected_user
        and mode 0700, and removes ONLY stale Singleton* lock files when no Chromium
        process is running for that profile. NEVER deletes Cookies, Local Storage,
        IndexedDB, or any authentication data.
        """
        repaired: List[str] = []
        errors: List[str] = []

        target_uid: Optional[int] = None
        target_gid: Optional[int] = None
        try:
            pw = pwd.getpwnam(self.expected_user)
            target_uid, target_gid = pw.pw_uid, pw.pw_gid
        except KeyError:
            pass

        try:
            self.profiles_root.mkdir(parents=True, exist_ok=True)
            if os.geteuid() == 0 and target_uid is not None and target_gid is not None:
                os.chown(self.profiles_root, target_uid, target_gid)
            os.chmod(self.profiles_root, 0o700)
        except OSError as exc:
            errors.append(f"profiles root: {exc}")

        all_slugs = ["launcher"] + [a["slug"] for a in SUPPORTED_AUTH_APPS]
        for slug in all_slugs:
            pdir = self.profiles_root / slug
            try:
                pdir.mkdir(parents=True, exist_ok=True)
                os.chmod(pdir, 0o700)
                if os.geteuid() == 0 and target_uid is not None and target_gid is not None:
                    for root_path, dirs, files in os.walk(pdir):
                        try:
                            os.chown(root_path, target_uid, target_gid)
                        except OSError:
                            pass
                        for fname in files:
                            fpath = Path(root_path) / fname
                            if not fpath.is_symlink():
                                try:
                                    os.chown(fpath, target_uid, target_gid)
                                except OSError:
                                    pass
                # Clean ONLY stale Singleton locks if no browser process owns this profile
                if not _find_profile_pids(pdir):
                    for lock_name in ("SingletonLock", "SingletonSocket", "SingletonCookie"):
                        lp = pdir / lock_name
                        if lp.exists() or lp.is_symlink():
                            try:
                                lp.unlink()
                            except OSError:
                                pass
                repaired.append(slug)
            except OSError as exc:
                errors.append(f"{slug}: {exc}")

        self.record_event("REPAIR", "all", f"Repaired profile permissions for {len(repaired)} profiles (errors={len(errors)})")
        return {
            "ok": len(errors) == 0,
            "repaired": repaired,
            "errors": errors,
            "message": (
                f"Verified & repaired permissions for {len(repaired)} profiles (no authentication data cleared)."
                if not errors
                else f"Repaired {len(repaired)} profiles with {len(errors)} warnings."
            ),
        }

    def read_troubleshooting_logs(self, max_lines: int = 80) -> Dict[str, object]:
        lines: List[str] = []
        if self.log_path.exists():
            try:
                raw = self.log_path.read_text(encoding="utf-8", errors="replace").splitlines()
                lines.extend(raw[-max_lines:])
            except OSError:
                pass
        if shutil.which("journalctl"):
            try:
                res = subprocess.run(
                    ["journalctl", "-u", "rltv-chromium-flush.service", "--no-pager", "-n", "25"],
                    capture_output=True,
                    text=True,
                    timeout=2.0,
                    check=False,
                )
                if res.returncode == 0 and res.stdout.strip():
                    lines.append("--- systemd rltv-chromium-flush.service ---")
                    lines.extend(res.stdout.strip().splitlines()[-25:])
            except Exception:
                pass
        return {
            "ok": True,
            "logPath": str(self.log_path),
            "lines": lines[-max_lines:] if lines else ["No authentication troubleshooting events recorded yet."],
        }
