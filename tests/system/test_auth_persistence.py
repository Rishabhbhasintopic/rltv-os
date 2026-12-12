import json
import os
import sqlite3
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "system" / "app-adapter"))

from rltv_auth_diagnostics import (
    AuthDiagnosticsManager,
    SUPPORTED_AUTH_APPS,
    atomic_write_json,
)


def _create_fake_cookie_db(db_path: Path, secret_sentinel: str) -> None:
    db_path.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(str(db_path))
    conn.execute("CREATE TABLE cookies (host_key TEXT, name TEXT, value TEXT)")
    conn.execute("INSERT INTO cookies VALUES (?, ?, ?)", (".youtube.com", "SAPISID", secret_sentinel))
    conn.commit()
    conn.close()


def test_independent_per_service_profiles_and_zero_secret_exposure(tmp_path):
    profiles_root = tmp_path / "rltv-profiles"
    meta_path = tmp_path / "auth-meta.json"
    log_path = tmp_path / "auth-diagnostics.log"

    yt_dir = profiles_root / "youtube" / "Default"
    nf_dir = profiles_root / "netflix" / "Default"
    secret_yt = "SECRET_YT_REFRESH_TOKEN_DO_NOT_LEAK"
    secret_nf = "SECRET_NF_SESSION_COOKIE_DO_NOT_LEAK"

    _create_fake_cookie_db(yt_dir / "Cookies", secret_yt)
    _create_fake_cookie_db(nf_dir / "Cookies", secret_nf)
    (yt_dir / "IndexedDB").mkdir(parents=True, exist_ok=True)
    (nf_dir / "IndexedDB").mkdir(parents=True, exist_ok=True)

    mgr = AuthDiagnosticsManager(
        profiles_root=profiles_root,
        meta_path=meta_path,
        log_path=log_path,
        expected_user="rltv",
    )
    report = mgr.run_diagnostics()
    assert report["ok"] is True
    assert len(report["apps"]) == len(SUPPORTED_AUTH_APPS)

    by_slug = {a["slug"]: a for a in report["apps"]}
    assert by_slug["youtube"]["profileDir"] != by_slug["netflix"]["profileDir"]
    assert by_slug["youtube"]["cookieDbExists"] is True
    assert by_slug["youtube"]["cookieDbAccessible"] is True
    assert by_slug["youtube"]["indexedDbAccessible"] is True
    assert by_slug["netflix"]["cookieDbExists"] is True
    assert by_slug["netflix"]["cookieDbAccessible"] is True

    # Ensure diagnostics NEVER expose cookie contents or secrets
    raw_report = json.dumps(report)
    assert secret_yt not in raw_report
    assert secret_nf not in raw_report
    assert "SAPISID" not in raw_report


def test_crash_recovery_removes_only_stale_singleton_lock_and_preserves_cookies(tmp_path):
    profiles_root = tmp_path / "rltv-profiles"
    meta_path = tmp_path / "auth-meta.json"
    log_path = tmp_path / "auth-diagnostics.log"

    yt_profile = profiles_root / "youtube"
    yt_cookies = yt_profile / "Default" / "Cookies"
    _create_fake_cookie_db(yt_cookies, "PERSISTENT_YOUTUBE_SESSION")
    (yt_profile / "Default" / "IndexedDB").mkdir(parents=True, exist_ok=True)
    (yt_profile / "Default" / "IndexedDB" / "yt.leveldb").write_text("idb-state", encoding="utf-8")

    # Simulate unclean Chromium crash leaving a dangling SingletonLock symlink
    lock = yt_profile / "SingletonLock"
    lock.symlink_to("rltv-os-99999")

    mgr = AuthDiagnosticsManager(
        profiles_root=profiles_root,
        meta_path=meta_path,
        log_path=log_path,
        expected_user="rltv",
    )
    before = {a["slug"]: a for a in mgr.run_diagnostics()["apps"]}["youtube"]
    assert before["singletonLockPresent"] is True
    assert "Stale SingletonLock" in before["processLockStatus"]

    repair_res = mgr.repair_permissions()
    assert repair_res["ok"] is True
    assert not lock.exists() and not lock.is_symlink()

    # Cookies and IndexedDB MUST remain 100% intact after crash repair!
    assert yt_cookies.exists()
    conn = sqlite3.connect(str(yt_cookies))
    rows = conn.execute("SELECT value FROM cookies").fetchall()
    conn.close()
    assert rows == [("PERSISTENT_YOUTUBE_SESSION",)]
    assert (yt_profile / "Default" / "IndexedDB" / "yt.leveldb").read_text(encoding="utf-8") == "idb-state"


def test_profile_survives_app_update_and_atomic_state_write(tmp_path):
    profiles_root = tmp_path / "rltv-profiles"
    yt_cookies = profiles_root / "youtube" / "Default" / "Cookies"
    _create_fake_cookie_db(yt_cookies, "SURVIVES_UPDATE")

    # Re-running repair / initialization (as occurs across OS/app updates) must never overwrite existing Cookies
    mgr = AuthDiagnosticsManager(
        profiles_root=profiles_root,
        meta_path=tmp_path / "auth-meta.json",
        log_path=tmp_path / "auth-diagnostics.log",
        expected_user="rltv",
    )
    mgr.repair_permissions()
    assert yt_cookies.exists()
    conn = sqlite3.connect(str(yt_cookies))
    assert conn.execute("SELECT value FROM cookies").fetchone()[0] == "SURVIVES_UPDATE"
    conn.close()

    # Verify atomic JSON write produces valid JSON without leftover .tmp
    state_file = tmp_path / "state.json"
    atomic_write_json(state_file, {"theme": "dark", "volumePercent": 100})
    assert json.loads(state_file.read_text(encoding="utf-8"))["volumePercent"] == 100
    assert not (tmp_path / "state.json.tmp").exists()


def test_chromium_policies_master_prefs_shutdown_service_and_scripts():
    chroot = ROOT / "dist" / "chroot-rltv"

    # 1. master_preferences must allow sign-in & persistent credentials
    mp = json.loads((chroot / "etc/chromium/master_preferences").read_text(encoding="utf-8"))
    assert mp["signin"]["allowed"] is True
    assert mp["signin"]["allowed_on_next_startup"] is True
    assert mp["credentials_enable_autosignin"] is True

    # 2. Managed policy must forbid ephemeral/guest/incognito profiles and exit data clearing
    pol = json.loads((chroot / "etc/chromium/policies/managed/rltv-drm.json").read_text(encoding="utf-8"))
    assert pol["ForceEphemeralProfiles"] is False
    assert pol["ClearBrowsingDataOnExitList"] == []
    assert pol["DefaultCookiesSetting"] == 1
    assert pol["IncognitoModeAvailability"] == 1
    assert pol["BrowserGuestModeEnabled"] is False
    assert pol["DefaultProtectedMediaIdentifierSetting"] == 1

    # 3. systemd shutdown flush unit must stop BEFORE getty@tty1 and user sessions
    flush_unit = (chroot / "etc/systemd/system/rltv-chromium-flush.service").read_text(encoding="utf-8")
    assert "After=" in flush_unit and "getty@tty1.service" in flush_unit
    assert "/usr/local/sbin/rltv-graceful-browser-stop --all" in flush_unit

    # 4. systemd-timesyncd must be enabled for NTP clock accuracy
    assert (chroot / "etc/systemd/system/sysinit.target.wants/systemd-timesyncd.service").is_symlink()

    # 5. Launch script must use per-service profiles under rltv-profiles, flock, and never fall back to /tmp profiles
    launch_src = (ROOT / "system/scripts/rltv-launch-app").read_text(encoding="utf-8")
    assert ".config/rltv-profiles" in launch_src
    assert "flock" in launch_src
    assert "--incognito" not in launch_src
    assert "--guest" not in launch_src
    assert "/tmp/rltv-profiles" not in launch_src

    # 6. All scripts must pass bash syntax verification
    for script in (
        ROOT / "system/scripts/rltv-launch-app",
        ROOT / "system/scripts/rltv-graceful-browser-stop",
        ROOT / "system/scripts/rltv-app-supervisor",
        ROOT / "system/wayland/rltv-session.sh",
    ):
        res = subprocess.run(["bash", "-n", str(script)], capture_output=True, text=True, check=False)
        assert res.returncode == 0, f"Syntax error in {script}: {res.stderr}"


def test_home_transition_preserves_profile_deduplicates_and_logs_lifecycle(tmp_path, monkeypatch):
    """Verify HOME transition controller deduplicates double evdev+extension presses,
    never restarts already-active launcher, preserves YouTube profile, and logs lifecycle events."""
    import sys
    sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "system" / "app-adapter"))
    sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "system" / "input-manager"))
    sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "system" / "keyboard"))
    from rltv_app_manager import UniversalAppAdapterManager
    from rltv_auth_diagnostics import AuthDiagnosticsManager

    profiles_root = tmp_path / "rltv-profiles"
    yt_default = profiles_root / "youtube" / "Default"
    yt_default.mkdir(parents=True, exist_ok=True)
    cookies_file = yt_default / "Cookies"
    cookies_file.write_bytes(b"SQLite format 3\x00" + b"\x00" * 64)
    log_file = tmp_path / "auth-diagnostics.log"
    meta_file = tmp_path / "auth-meta.json"

    mgr = UniversalAppAdapterManager()
    mgr.auth_diag = AuthDiagnosticsManager(
        profiles_root=profiles_root,
        meta_path=meta_file,
        log_path=log_file,
    )

    switches = []
    monkeypatch.setattr(mgr, "is_supervisor_active", lambda: 4242)
    monkeypatch.setattr(mgr, "get_active_supervised_app", lambda: "youtube")
    monkeypatch.setattr(
        mgr,
        "request_supervisor_switch",
        lambda app_id, query="", reason="APP_SWITCH": (switches.append((app_id, query, reason)) or True),
    )

    # 1. USB remote HOME press while YouTube is active
    res1 = mgr.handle_home_transition(source="evdev:USB TV Remote", raw_key="KEY_HOMEPAGE")
    assert res1["ok"] is True
    assert res1["supervised"] is True
    assert res1["activeService"] == "youtube"
    assert switches == [("launcher", "", "HOME_TRANSITION")]

    # 2. Simultaneous duplicate HOME press from extension within 1.5s is deduplicated
    res2 = mgr.handle_home_transition(source="extension_key", raw_key="BrowserHome")
    assert res2["ok"] is True
    assert res2.get("deduplicated") is True
    assert len(switches) == 1  # MUST NOT trigger a second switch or double stop!

    # 3. Pressing HOME when already on launcher MUST NOT kill/relaunch launcher
    mgr._last_home_transition_ts = 0.0
    monkeypatch.setattr(mgr, "get_active_supervised_app", lambda: "launcher")
    res3 = mgr.handle_home_transition(source="evdev:USB TV Remote", raw_key="KEY_HOMEPAGE")
    assert res3.get("alreadyOnLauncher") is True
    assert len(switches) == 1

    # 4. YouTube Cookie DB untouched & required lifecycle events logged
    assert cookies_file.read_bytes().startswith(b"SQLite format 3\x00")
    log_text = log_file.read_text(encoding="utf-8")
    assert "HOME_EVENT_RECEIVED" in log_text
    assert "HOME_TRANSITION_STARTED" in log_text


def test_graceful_stop_root_only_sigterm_and_all_lifecycle_tokens():
    """Verify rltv-graceful-browser-stop only signals root Chromium PIDs (no --type=),
    never kills NetworkService/StorageService directly, and all 10 lifecycle events are wired."""
    stop_src = (Path(__file__).resolve().parents[2] / "system/scripts/rltv-graceful-browser-stop").read_text(encoding="utf-8")
    sup_src = (Path(__file__).resolve().parents[2] / "system/scripts/rltv-app-supervisor").read_text(encoding="utf-8")
    launch_src = (Path(__file__).resolve().parents[2] / "system/scripts/rltv-launch-app").read_text(encoding="utf-8")
    mgr_src = (Path(__file__).resolve().parents[2] / "system/app-adapter/rltv_app_manager.py").read_text(encoding="utf-8")
    input_src = (Path(__file__).resolve().parents[2] / "system/input-manager/rltv_input_daemon.py").read_text(encoding="utf-8")
    ext_src = (Path(__file__).resolve().parents[2] / "system/app-adapter/chromium-tv-extension/content_script.js").read_text(encoding="utf-8")

    # Root-only SIGTERM classifier must exclude --type= child helpers (NetworkService/StorageService)
    assert "tok.startswith(\"--type=\")" in stop_src
    assert "find_profile_pids \"main\"" in stop_src
    assert "find_profile_pids \"all\"" in stop_src

    # Supervisor must have duplicate-stop & intentional-stop guards and no-op guard
    assert "STOPPING_CHILD" in sup_src
    assert "INTENTIONAL_STOP" in sup_src
    assert "No-op switch ignored" in sup_src

    # USB remote HOME support in both evdev daemon and browser extension
    assert "KEY_HOMEPAGE" in input_src
    assert "BrowserHome" in ext_src

    # All 10 required lifecycle diagnostic tokens present across the transition pipeline
    combined = "\n".join([stop_src, sup_src, launch_src, mgr_src, input_src])
    for token in [
        "HOME_EVENT_RECEIVED",
        "HOME_TRANSITION_STARTED",
        "ACTIVE_SERVICE_IDENTIFIED",
        "CHROMIUM_STOP_REQUESTED",
        "CHROMIUM_STOP_COMPLETED",
        "PROFILE_FLUSH_COMPLETED",
        "PROFILE_LOCK_RELEASED",
        "LAUNCHER_RESTORED",
        "_RELAUNCH_REQUESTED",
        "_PROFILE_SELECTED",
    ]:
        assert token in combined, f"Missing lifecycle token: {token}"
