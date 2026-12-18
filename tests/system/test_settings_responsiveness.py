"""Slow device probes must not stall HTTP, duplicate work or trigger a reboot loop."""
import asyncio
from pathlib import Path
import subprocess
import sys
import threading
from unittest.mock import MagicMock, patch

from aiohttp.test_utils import TestClient, TestServer

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "system/app-adapter"))
import rltv_app_manager as backend


def test_slow_display_and_telemetry_leave_health_responsive():
    async def scenario():
        release = threading.Event()
        display_started, telemetry_started = threading.Event(), threading.Event()

        def slow(started):
            started.set()
            assert release.wait(3), "event loop was blocked"
            return {}

        manager = MagicMock()
        manager.apply_auto_night_schedule.return_value = False, {}
        manager.theme_mode = "manual"
        manager.hw.get_tv_power_status.return_value = {}
        manager.hw.get_cec_status.return_value = {}
        manager.hw.get_brightness_status.side_effect = lambda *_: slow(display_started)
        manager.get_telemetry.side_effect = lambda: slow(telemetry_started)
        with patch.object(backend, "UniversalAppAdapterManager", return_value=manager), \
                patch.object(backend, "evaluate_night_schedule", return_value={}), \
                patch.object(backend, "register_v11_subsystems"):
            async with TestClient(TestServer(backend.create_app())) as client:
                paths = ["/api/hardware/status", "/api/telemetry"] * 6
                requests = asyncio.gather(*(client.get(p) for p in paths))
                try:
                    for started in [display_started, telemetry_started]:
                        assert await asyncio.to_thread(started.wait, 1)
                    health = await asyncio.wait_for(client.get("/api/health"), 1)
                    assert await health.json() == {"ok": True}
                    assert not requests.done()
                finally:
                    release.set()
                assert all(r.status == 200 for r in await requests)
                manager.hw.get_brightness_status.assert_called_once()
                manager.get_telemetry.assert_called_once()

    asyncio.run(scenario())


def test_watchdog_restarts_only_after_consecutive_misses():
    watchdog = (ROOT / "system/scripts/rltv-watchdog.sh").read_text()
    checks = watchdog.split('if [ "${1:-}" = "--once" ]')[0]
    # Shell functions keep this test isolated from network and host services.
    subprocess.run(["bash", "-c", checks + """
        [[ "$BACKEND_URL" = "http://127.0.0.1:8765/api/health" ]]
        restarts=0
        curl() { return "$result"; }
        systemctl() { [[ "$*" = "restart rltv-backend.service" ]] && restarts=$((restarts+1)); }
        for result in 1 1 0 1 1; do check_backend; done
        [[ "$restarts" = 0 ]]
        check_backend
        check_backend
        [[ "$restarts" = 1 ]]
    """], check=True)



def test_home_app_order_survives_restart_and_can_be_reset(tmp_path, monkeypatch):
    import rltv_v11_routes as routes
    from rltv_database import RLTVDatabase

    monkeypatch.setattr(routes, "RLTVDatabase", lambda: RLTVDatabase(db_path=tmp_path / "tv.db"))
    monkeypatch.setattr(backend.UniversalAppAdapterManager, "_resolve_state_path", lambda _: tmp_path / "state.json")

    async def scenario():
        path = "/api/home/config"
        order = ["jellyfin", "spotify", "youtube", "netflix"]
        async with TestClient(TestServer(backend.create_app())) as client:
            assert (await (await client.get(path)).json())["config"]["appOrder"] == []
            result = await client.post(path, json={"appOrder": order, "hiddenSections": ["hero"]})
            assert (await result.json())["config"]["appOrder"] == order
            for bad in ("spotify", ["kodi", "kodi"], [None], [{}], ["../"], list(map(str, range(129)))):
                result = await client.post(path, json={"appOrder": bad, "hiddenSections": []})
                assert result.status == 400
            await client.post(path, json={"screensaverMode": "calendar"})
        async with TestClient(TestServer(backend.create_app())) as client:
            config = (await (await client.get(path)).json())["config"]
            assert config["appOrder"] == order and config["hiddenSections"] == ["hero"]
            assert config["screensaverMode"] == "calendar"
            result = await client.post(path, json={"appOrder": []})
            assert (await result.json())["ok"]
        async with TestClient(TestServer(backend.create_app())) as client:
            config = (await (await client.get(path)).json())["config"]
            assert config["appOrder"] == [] and config["hiddenSections"] == ["hero"]

    asyncio.run(scenario())


def test_ambient_preferences_survive_backend_restart(tmp_path, monkeypatch):
    import rltv_v11_routes as routes
    from rltv_database import RLTVDatabase

    monkeypatch.setattr(routes, "RLTVDatabase", lambda: RLTVDatabase(db_path=tmp_path / "tv.db"))
    monkeypatch.setattr(backend.UniversalAppAdapterManager, "_resolve_state_path", lambda _: tmp_path / "state.json")

    async def scenario():
        prefs = {"scene": "dunes", "motion": "still", "format": "military"}
        async with TestClient(TestServer(backend.create_app())) as client:
            saved = await client.post("/api/home/config", json={"ambient": prefs, "screensaverMode": "calendar"})
            assert (await saved.json())["ok"]
            result = await client.post("/api/settings", json={"screensaverTimeoutSeconds": 120})
            assert (await result.json())["ok"]
        async with TestClient(TestServer(backend.create_app())) as client:
            config = (await (await client.get("/api/home/config")).json())["config"]
            assert config["ambient"] == prefs
            assert config["screensaverMode"] == "calendar"
            assert (await (await client.get("/api/settings")).json())["screensaverTimeoutSeconds"] == 120

    asyncio.run(scenario())
