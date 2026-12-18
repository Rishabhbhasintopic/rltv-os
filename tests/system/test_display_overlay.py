"""App overlays must never navigate away or deliver the same key twice."""
import asyncio
import json
import os
from pathlib import Path
import select
import socket
import sys
from types import SimpleNamespace
from unittest.mock import AsyncMock, Mock

from aiohttp.test_utils import TestClient, TestServer

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "system/wayland"))
sys.path.insert(0, str(ROOT / "system/app-adapter"))
sys.path.insert(0, str(ROOT / "system/input-manager"))
import overlay
import rltv_app_manager as backend
import rltv_v11_routes as routes
from rltv_database import RLTVDatabase
from rltv_input_daemon import RemoteControlManager, system_keycodes


def listener(path):
    sock = socket.socket(socket.AF_UNIX, socket.SOCK_DGRAM)
    sock.bind(str(path))
    sock.settimeout(.25)
    return sock


def test_usb_mute_toggles_the_sink_once_without_dismissing_controls(tmp_path, monkeypatch):
    monkeypatch.setattr(backend, "DISPLAY_RUN", tmp_path)
    monkeypatch.setattr(routes, "RLTVDatabase", lambda: RLTVDatabase(db_path=tmp_path / "tv.db"))
    monkeypatch.setattr(backend.UniversalAppAdapterManager, "_resolve_state_path", lambda _: tmp_path / "state.json")

    async def run():
        app = backend.create_app()
        manager = app["manager"]
        manager.cec_enabled = False
        changes = []
        sink = {"volume": 45, "muted": False}

        def apply(volume, muted):
            changes.append((volume, muted))
            sink.update(volume=volume, muted=muted)

        monkeypatch.setattr(manager, "_read_live_system_volume", lambda: sink.copy())
        monkeypatch.setattr(manager, "_apply_volume_to_system", apply)
        monkeypatch.setattr(manager, "get_active_sink_description", lambda: "HDMI")
        monkeypatch.setattr(manager, "get_active_supervised_app", lambda: active)
        remote = RemoteControlManager()
        key = system_keycodes(SimpleNamespace(KEY_MUTE=113))[113]
        async with TestClient(TestServer(app)) as client:
            with listener(tmp_path / "display-events.sock") as events:
                async def press(expected):
                    for value in (1, 2, 2, 0):
                        event = remote.process_key_event(key, value, numeric_code=113)
                        if event:
                            result = await client.post("/api/remote/event", json=event)
                            assert result.status == 200
                    hud = json.loads(events.recv(1024))
                    assert hud["type"] == "VOLUME_OSD" and hud["muted"] is expected
                    assert hud["volumePercent"] == 45

                for active in ("youtube", "jellyfin", "kodi"):
                    await press(True)
                    await press(False)
                with listener(tmp_path / "control-keys.sock") as panel:
                    await press(True)
                    await press(False)
                    assert not select.select([panel, events], [], [], 0)[0]
        assert changes == [(45, True), (45, False)] * 4

    asyncio.run(run())


def test_overlay_events_are_exclusive_and_reversible(tmp_path, monkeypatch):
    monkeypatch.setattr(backend, "DISPLAY_RUN", tmp_path)
    monkeypatch.setattr(routes, "RLTVDatabase", lambda: RLTVDatabase(db_path=tmp_path / "tv.db"))
    monkeypatch.setattr(backend.UniversalAppAdapterManager, "_resolve_state_path", lambda _: tmp_path / "state.json")

    async def run():
        app = backend.create_app()
        manager = app["manager"]
        active = "jellyfin"
        monkeypatch.setattr(manager, "get_active_supervised_app", lambda: active)
        monkeypatch.setattr(manager, "request_supervisor_switch", Mock(return_value=True))
        monkeypatch.setattr(manager.kodi_remote, "send", Mock(return_value=True))
        monkeypatch.setattr(manager, "set_audio_volume", lambda **kw: dict(
            volumePercent=75, muted=False, activeAudioSink="TV speakers", theme="dark"))
        monkeypatch.setattr(manager.v11["streaming"], "get_companion_pin", lambda: "0000")
        async with TestClient(TestServer(app)) as client:
            with listener(tmp_path / "display-events.sock") as events:
                for active in ("jellyfin", "kodi", "netflix", "youtube", "native:player"):
                    assert await manager.route_native_remote("MENU")
                    assert json.loads(events.recv(100)) == {"action": "MENU"}
                result = await client.post("/api/apps/launch", json={
                    "appId": "launcher", "spawnRealProcess": True, "query": "/?controls=1"})
                assert (await result.json())["overlay"]
                assert json.loads(events.recv(100)) == {"action": "MENU"}
                result = await client.post("/api/audio/volume", json={"delta": 5})
                assert (await result.json())["composited"]
                data = json.loads(events.recv(1024))
                assert data["type"] == "VOLUME_OSD" and data["volumePercent"] == 75
                active = "jellyfin"
                with listener(tmp_path / "control-keys.sock") as inputs:
                    await client.post("/api/remote/event", json={"deviceName": "HDMI-CEC", "action": "RIGHT"})
                    assert json.loads(inputs.recv(100)) == {"action": "RIGHT"}
                    result = await client.post("/api/companion/action", json={"kind":"remote", "action":"BACK"},
                                               headers={"X-RLTV-Companion-Pin": "0000"})
                    assert result.status == 200
                    assert json.loads(inputs.recv(100)) == {"action": "BACK"}
                    manager.kodi_remote.send.assert_not_called()
                # Simulate both normal closure and a stale socket after an unexpected exit.
                assert await manager.route_native_remote("LEFT")
                manager.kodi_remote.send.assert_called_once()
                manager.request_supervisor_switch.assert_not_called()
                active = "launcher"
                assert not await manager.broadcast(data)
                assert await manager.route_native_remote("MENU") is None
            active = "kodi"
            assert await manager.route_native_remote("MENU")
            manager.request_supervisor_switch.assert_called_once()

    asyncio.run(run())


def test_controls_draw_and_release_input_without_touching_apps(tmp_path, monkeypatch):
    monkeypatch.setattr(overlay, "RUN", tmp_path)
    (tmp_path / "active-app").write_text("kodi")

    class Capture:
        def __init__(self):
            self.frames = []

        def sendmsg(self, parts, metadata):
            fd = metadata[0][2][0]
            size = os.fstat(fd).st_size
            assert size == {b"P":632 * 1000, b"V":492 * 114}[parts[0]] * 4
            self.frames.append(parts[0])

        def send(self, op):
            self.frames.append(op)

    async def run():
        channel = Capture()
        panel = overlay.Controls(channel, None)
        panel.fetch = AsyncMock(return_value={"ok": True})
        panel.switch()
        panel.key("MENU")
        assert panel.inputs and channel.frames[-1] == b"P"
        await asyncio.sleep(0)
        for key in ("DOWN", "RIGHT", "OK"):
            panel.key(key)
        await asyncio.sleep(0)
        panel.fetch.assert_called_with("POST", "audio/volume", {"toggleMute": True})
        event = {"type":"VOLUME_OSD", "volumePercent":73, "muted":False, "activeAudioSink":"HDMI"}
        packet = Mock()
        packet.recv.return_value = json.dumps(event).encode()
        panel.read_event(packet)
        assert b"V" in channel.frames and panel.state["volumePercent"] == 73 and panel.inputs
        for _ in range(10):
            panel.key("DOWN")
        panel.key("OK")
        assert panel.confirm and panel.inputs
        panel.key("BACK")
        assert not panel.inputs and not (tmp_path / "control-keys.sock").exists()
        assert channel.frames[-1] == b"p"
        panel.key("LONG_PRESS_OK")
        (tmp_path / "active-app").write_text("launcher")
        panel.switch()
        assert not panel.inputs and channel.frames[-1] == b"L"
        assert not any("power" in call.args for call in panel.fetch.call_args_list)

    asyncio.run(run())


def test_picture_controls_only_for_mobile_mirroring(tmp_path, monkeypatch):
    monkeypatch.setattr(overlay, "RUN", tmp_path)
    (tmp_path / "active-app").write_text("mirror")

    async def run():
        panel = overlay.Controls(Mock(), None)
        panel.fetch = AsyncMock(return_value={"ok": True})
        panel.switch()
        with socket.socket(socket.AF_UNIX, socket.SOCK_DGRAM) as client:
            client.bind(str(tmp_path / "mirror.sock"))
            client.settimeout(.5)
            for mode, arrow, expected in (("fill", "RIGHT", b"FIT"), ("fit", "LEFT", b"FILL")):
                panel.read_event(Mock(recv=Mock(return_value=json.dumps(
                    {"type": "MIRROR_SIZE", "mode": mode}).encode())))
                panel.key("MENU")
                assert panel.row == 2 and panel.col == int(mode == "fit")
                panel.key(arrow)
                panel.key("OK")
                assert client.recv(16) == expected
                assert not panel.inputs
        (tmp_path / "active-app").write_text("jellyfin")
        panel.switch()
        assert overlay.panel_rows(panel.state) == overlay.ROWS
        panel.key("MENU")
        assert (panel.row, panel.col) == (0, 0)
        panel.close()

    asyncio.run(run())


def test_menu_sound_preference_survives_restart_and_mutes_panel(tmp_path, monkeypatch):
    monkeypatch.setattr(backend.UniversalAppAdapterManager, "_resolve_state_path", lambda _: tmp_path / "state.json")
    manager = backend.UniversalAppAdapterManager()
    assert manager.get_settings_payload()["navigationSounds"] is True
    assert manager.update_display_settings(navigation_sounds=False)["navigationSounds"] is False
    restarted = backend.UniversalAppAdapterManager()
    assert restarted.get_settings_payload()["navigationSounds"] is False
    assert restarted.update_display_settings(theme="dark")["navigationSounds"] is False
    assert overlay.menu_tone(True) != overlay.menu_tone(False)
    monkeypatch.setattr(overlay, "RUN", tmp_path)
    played = AsyncMock()
    monkeypatch.setattr(overlay, "play_tone", played)

    async def run():
        panel = overlay.Controls(Mock(), None)
        panel.fetch = AsyncMock(return_value={"navigationSounds": False})
        panel.key("MENU")
        panel.key("RIGHT")
        await asyncio.sleep(0)
        played.assert_not_awaited()
        panel.state["navigationSounds"] = True
        panel.key("LEFT")
        panel.key("OK")
        await asyncio.sleep(0)
        assert [call.args[0] for call in played.await_args_list] == [False, True]
        panel.state["muted"] = True
        panel.cue(True)
        await asyncio.sleep(0)
        assert played.await_count == 2

    asyncio.run(run())
