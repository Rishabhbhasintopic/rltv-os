import asyncio
import math
import stat
import struct
import sys
import wave
from pathlib import Path

from aiohttp.test_utils import TestClient, TestServer

REPO_ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(REPO_ROOT / "system" / "app-adapter"))
sys.path.insert(0, str(REPO_ROOT / "system" / "input-manager"))

import rltv_app_manager as app_mgr_mod
from rltv_app_store import RLTVAppStore
from rltv_database import RLTVDatabase
from rltv_home_assistant import HomeAssistantClient
from rltv_input_daemon import RemoteControlManager
from rltv_performance_network import PerformanceAndNetworkService
from rltv_search_watchlist import WatchlistAndSearchService
from rltv_streaming_engine import StreamingEngine
from rltv_voice_engine import VoiceAssistantEngine, VoiceCommandRegistry, wav_has_speech
from rltv_website_manager import WebsiteManager, validate_web_url


def test_sqlite_migrations_kv_and_backup_restore(tmp_path: Path):
    db_file = tmp_path / "rltv.db"
    db = RLTVDatabase(db_path=db_file)
    assert db.get_schema_version() >= 1
    db.set_kv("home", "greeting", {"name": "Rishabh"})
    assert db.get_kv("home", "greeting") == {"name": "Rishabh"}

    backup = db.backup_database("pre_test")
    assert backup is not None and backup.exists()

    # Overwrite kv and confirm restore brings back backup state
    db.set_kv("home", "greeting", {"name": "Changed"})
    assert db.get_kv("home", "greeting") == {"name": "Changed"}
    assert db.restore_latest_backup() is True
    assert db.get_kv("home", "greeting") == {"name": "Rishabh"}


def test_website_manager_crud_url_validation_and_cookie_preserving_cache_clear(tmp_path: Path):
    db = RLTVDatabase(db_path=tmp_path / "rltv.db")
    profiles = tmp_path / "profiles"
    wm = WebsiteManager(db, profiles_root=profiles)

    # Reject dangerous schemes while allowing bare hostnames and LAN host:port
    ok_js, _ = validate_web_url("javascript:alert(1)")
    assert ok_js is False
    ok_file, _ = validate_web_url("file:///etc/passwd")
    assert ok_file is False
    ok_data, _ = validate_web_url("data:text/html,<h1>x</h1>")
    assert ok_data is False
    ok_https, norm = validate_web_url("github.com")
    assert ok_https is True and norm == "https://github.com"
    ok_lan, norm_lan = validate_web_url("http://192.168.1.50:8096")
    assert ok_lan is True and norm_lan == "http://192.168.1.50:8096"

    # Create website with isolated persistent web-<id> profile
    res = wm.add_website({
        "name": "Plex Web",
        "url": "https://app.plex.tv/desktop",
        "zoomLevel": 115,
        "userAgentMode": "desktop_linux",
        "pinned": True,
    })
    assert res["ok"] is True
    site = res["website"]
    assert site["profileSlug"].startswith("web-")
    pdir = Path(site["profileDir"])
    assert pdir.exists()

    # Seed Cookies + Cache and confirm clear_temporary_cache preserves Cookies 100%
    default_dir = pdir / "Default"
    cache_dir = default_dir / "Cache"
    cache_dir.mkdir(parents=True, exist_ok=True)
    cookies_file = default_dir / "Cookies"
    cookies_file.write_bytes(b"AUTHENTICATED_SESSION_TOKEN")
    (cache_dir / "temp.bin").write_bytes(b"X" * 4096)

    clear_res = wm.clear_temporary_cache(site["id"])
    assert clear_res["ok"] is True
    assert cookies_file.exists() and cookies_file.read_bytes() == b"AUTHENTICATED_SESSION_TOKEN"
    assert not cache_dir.exists()

    # Export & import
    exported = wm.export_config()
    assert len(exported["websites"]) == 1
    assert exported["websites"][0]["name"] == "Plex Web"
    assert wm.delete_website(site["id"])["ok"] is True
    assert len(wm.list_websites()) == 0
    imp_res = wm.import_config(exported)
    assert imp_res["ok"] is True and imp_res["added"] == 1
    assert len(wm.list_websites()) == 1


def test_signed_app_store_install_uninstall_and_security_rejection(tmp_path: Path):
    db = RLTVDatabase(db_path=tmp_path / "rltv.db")
    wm = WebsiteManager(db, profiles_root=tmp_path / "profiles")
    store = RLTVAppStore(db, wm)

    catalog = store.list_catalog()
    assert len(catalog) >= 10
    assert all(item["signatureVerified"] is True for item in catalog)
    app_ids = {item["appId"] for item in catalog}
    assert "immich-tv" in app_ids and "nextcloud-tv" in app_ids

    # Install a verified store web app
    target_id = catalog[0]["appId"]
    ins = store.install_app(target_id)
    assert ins["ok"] is True
    assert any(a["appId"] == target_id and a["installed"] for a in store.list_catalog())

    # Reject unknown / untrusted manifest IDs
    bad = store.install_app("untrusted-root-script-app")
    assert bad["ok"] is False

    # Uninstall cleanly
    un = store.uninstall_app(target_id)
    assert un["ok"] is True
    assert any(a["appId"] == target_id and not a["installed"] for a in store.list_catalog())


def test_home_assistant_secure_0600_storage_never_leaks_token(tmp_path: Path):
    secret_path = tmp_path / "secrets" / "home_assistant.json"
    ha = HomeAssistantClient(secret_path=secret_path)
    assert ha.get_public_status()["configured"] is False

    res = ha.configure("http://192.168.1.50:8123", "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.SECRET")
    assert res["ok"] is True
    assert secret_path.exists()
    mode = stat.S_IMODE(secret_path.stat().st_mode)
    assert mode == 0o600

    # Public status MUST NEVER include the bearer token
    pub = ha.get_public_status()
    assert pub["configured"] is True
    assert pub["hasToken"] is True
    assert "SECRET" not in str(pub)
    assert "eyJhbGci" not in str(pub)


def test_streaming_engine_diagnostics_companion_pin_and_cookie_safe_cache_clear(tmp_path: Path):
    db = RLTVDatabase(db_path=tmp_path / "rltv.db")
    profiles = tmp_path / "profiles"
    yt_default = profiles / "youtube" / "Default"
    (yt_default / "Code Cache").mkdir(parents=True, exist_ok=True)
    cookies = yt_default / "Cookies"
    cookies.write_bytes(b"YOUTUBE_GOOGLE_AUTH_COOKIE")
    (yt_default / "Code Cache" / "blob.bin").write_bytes(b"Z" * 2048)

    se = StreamingEngine(db, profiles_root=profiles)
    apps = se.list_managed_apps()
    assert any(a["appId"] == "youtube" and a["cookiesPresent"] is True for a in apps)

    # YouTube diagnostics must be honest about Cast receiver & expose Link-with-TV-Code + Companion PIN
    yt_diag = se.run_service_diagnostics("youtube", lan_ip="192.168.1.20")
    assert yt_diag["service"] == "youtube"
    yt_conn = yt_diag["youtubeConnectivity"]
    assert yt_conn["leanbackPairingSupported"] is True
    assert yt_conn["nativeGoogleCastReceiver"] is False
    assert yt_conn["companionRemoteEnabled"] is True
    pin = se.get_companion_pin()
    assert len(pin) == 4 and pin.isdigit()
    new_pin = se.rotate_companion_pin()
    assert len(new_pin) == 4 and new_pin.isdigit()

    # Netflix & JioHotstar diagnostics run cleanly without faking DRM/4K claims
    nf_diag = se.run_service_diagnostics("netflix")
    assert nf_diag["service"] == "netflix"
    assert "widevine" in nf_diag and "video" in nf_diag
    jh_diag = se.run_service_diagnostics("jiohotstar")
    assert jh_diag["service"] == "jiohotstar"

    # Safe cache clear MUST preserve YouTube Cookies
    clr = se.clear_app_temp_cache("youtube")
    assert clr["ok"] is True
    assert cookies.exists() and cookies.read_bytes() == b"YOUTUBE_GOOGLE_AUTH_COOKIE"
    assert not (yt_default / "Code Cache").exists()


def test_voice_command_registry_confirmation_and_vad(tmp_path: Path):
    reg = VoiceCommandRegistry()
    assert reg.resolve("Open YouTube").intent == "launch_app"
    assert reg.resolve("Open YouTube").params["appId"] == "youtube"
    assert reg.resolve("Open Netflix").params["appId"] == "netflix"
    assert reg.resolve("Set volume to 45%").intent == "set_volume"
    assert reg.resolve("Set volume to 45%").params["percent"] == 45
    assert reg.resolve("Set brightness to 60%").params["percent"] == 60
    assert reg.resolve("Switch to dark mode").params["theme"] == "dark"
    assert reg.resolve("Start screensaver").intent == "start_screensaver"
    assert reg.resolve("Turn on living room light").intent == "smart_home_control"
    assert reg.resolve("Search YouTube for ambient music").intent == "search_youtube"

    # Destructive commands require explicit confirmation
    power = reg.resolve("Turn off television")
    assert power is not None and power.requires_confirmation is True

    # Test VoiceAssistantEngine confirmation token lifecycle
    db = RLTVDatabase(db_path=tmp_path / "rltv.db")
    ve = VoiceAssistantEngine(db)
    token = ve.create_confirmation(power)
    assert token
    consumed = ve.consume_confirmation(token)
    assert consumed is not None and consumed.intent == power.intent
    # One-time token cannot be replayed
    assert ve.consume_confirmation(token) is None

    # Test audio energy VAD (silence vs loud sine wave)
    silent_wav = tmp_path / "silence.wav"
    with wave.open(str(silent_wav), "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(16000)
        wf.writeframes(b"\x00\x00" * 1600)
    assert wav_has_speech(silent_wav) is False

    speech_wav = tmp_path / "speech.wav"
    samples = [int(12000 * math.sin(2 * math.pi * 440 * i / 16000)) for i in range(1600)]
    with wave.open(str(speech_wav), "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(16000)
        wf.writeframes(struct.pack("<" + "h" * len(samples), *samples))
    assert wav_has_speech(speech_wav) is True


def test_remote_2_0_voice_keys_and_long_press_back_to_home():
    mgr = RemoteControlManager()

    # Voice mic key maps cleanly to VOICE_MIC
    ev_voice = mgr.process_key_event("KEY_SEARCH", 1, numeric_code=217, now_ms=1000.0)
    assert ev_voice is not None and ev_voice["action"] == "VOICE_MIC"

    # Short press BACK (<700ms) -> BACK
    assert mgr.process_key_event("KEY_BACK", 1, numeric_code=158, now_ms=2000.0) is None
    ev_short = mgr.process_key_event("KEY_BACK", 0, numeric_code=158, now_ms=2200.0)
    assert ev_short is not None and ev_short["action"] == "BACK"

    # Long press BACK (>=700ms) -> HOME
    assert mgr.process_key_event("KEY_BACK", 1, numeric_code=158, now_ms=5000.0) is None
    ev_long = mgr.process_key_event("KEY_BACK", 0, numeric_code=158, now_ms=5850.0)
    assert ev_long is not None and ev_long["action"] == "HOME"


def test_universal_search_watchlist_and_performance_service(tmp_path: Path):
    db = RLTVDatabase(db_path=tmp_path / "rltv.db")
    wm = WebsiteManager(db, profiles_root=tmp_path / "profiles")
    wm.add_website({"name": "Jellyfin Living Room", "url": "https://demo.jellyfin.org"})
    media_dir = tmp_path / "Videos"
    media_dir.mkdir()
    (media_dir / "Interstellar_4K.mkv").write_bytes(b"fake-video")

    ws = WatchlistAndSearchService(db, wm, app_mgr_mod.APP_REGISTRY)
    ws.local_media_dirs = [media_dir]
    ws.add_watchlist_item({"title": "Dune Part Two", "provider": "Netflix", "appId": "netflix"})
    ws.record_activity("app", "youtube", "YouTube TV", "youtube")

    res_dune = ws.universal_search("Dune")
    assert len(res_dune["providers"]["watchlist"]) == 1
    assert len(res_dune["providers"]["externalShortcuts"]) >= 3
    services = ws.universal_search("A & B/#")["providers"]["externalShortcuts"]
    assert next(s["url"] for s in services if s["appId"] == "spotify") == (
        "https://open.spotify.com/search/A%20%26%20B%2F%23"
    )

    res_jelly = ws.universal_search("Jellyfin")
    assert len(res_jelly["providers"]["websites"]) == 1

    res_media = ws.universal_search("Interstellar")
    assert len(res_media["providers"]["localMedia"]) == 1

    perf = PerformanceAndNetworkService(profiles_root=tmp_path / "profiles")
    snap = perf.get_performance_snapshot()
    assert "cpuPercent" in snap and "ramTotalMb" in snap and "services" in snap
    net = perf.get_network_diagnostics({"ipAddress": "127.0.0.1", "wifiConnected": False, "ethernetConnected": True})
    assert "ipAddress" in net and "dnsServers" in net
    av = perf.get_av_diagnostics([])
    assert "audio" in av and "video" in av and "backend" in av["audio"]


def test_loopback_guard_and_companion_pin_api(tmp_path: Path, monkeypatch):
    monkeypatch.setenv("RLTV_STATE_DIR", str(tmp_path / "state"))
    monkeypatch.setenv("RLTV_PROFILES_ROOT", str(tmp_path / "profiles"))
    monkeypatch.setenv("RLTV_DB_PATH", str(tmp_path / "rltv.db"))

    import rltv_v11_routes as routes_mod
    monkeypatch.setattr(routes_mod, "RLTVDatabase", lambda: RLTVDatabase(db_path=tmp_path / "rltv.db"))
    monkeypatch.setattr(routes_mod, "HomeAssistantClient", lambda: HomeAssistantClient(secret_path=tmp_path / "ha.json"))

    async def _run():
        app = app_mgr_mod.create_app()
        async with TestClient(TestServer(app)) as client:
            # Loopback can access v1.1 APIs
            r_home = await client.get("/api/home/config")
            assert r_home.status == 200
            d_home = await r_home.json()
            assert d_home["ok"] is True

            # Companion page serves HTML
            r_comp = await client.get("/companion")
            assert r_comp.status == 200
            text = await r_comp.text()
            assert "RLTV Phone Companion" in text

            # Companion action rejects wrong PIN
            r_bad = await client.post("/api/companion/action", json={"pin": "000000", "action": "home"})
            assert r_bad.status == 403

            # Companion action succeeds with real PIN from streaming diagnostics
            r_yt = await client.get("/api/streaming/diagnostics/youtube")
            assert r_yt.status == 200
            yt_data = await r_yt.json()
            real_pin = yt_data["youtubeConnectivity"]["companionPin"]
            r_ok = await client.post(
                "/api/companion/action",
                headers={"X-RLTV-Companion-Pin": real_pin},
                json={"kind": "voice_command", "text": "Switch to dark mode"},
            )
            assert r_ok.status == 200
            body = await r_ok.json()
            assert body["ok"] is True

    asyncio.run(_run())
