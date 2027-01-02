"""Phone pairing, credential lifetime and remote delivery on a disposable TV."""
import asyncio
from pathlib import Path
import sys
from urllib.parse import urlsplit

from aiohttp.test_utils import TestClient, TestServer

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "system/app-adapter"))
import rltv_app_manager
import rltv_v11_routes
from rltv_database import RLTVDatabase
from rltv_phone import PhonePairing


def test_single_use_and_saved_phones(tmp_path):
    db = RLTVDatabase(db_path=tmp_path / "test.db")
    pairing = PhonePairing(db)
    old, ttl = pairing.invite()
    assert 0 < ttl <= 120 and pairing.invite()[0] == old
    pairing.expires = 0
    assert pairing.redeem(old) is None
    ticket, _ = pairing.invite()
    assert old != ticket
    device = pairing.redeem(ticket)
    assert device and pairing.redeem(ticket) is None
    assert device not in db.get_kv("connectivity", "phone_devices")
    restored = PhonePairing(db)
    assert restored.known(device)
    assert not restored.known(old)
    for _ in range(16):
        restored.redeem(restored.invite()[0])
    assert not restored.known(device)
    assert len(restored.devices) == 16
    pending, _ = restored.invite()
    restored.revoke()
    assert not restored.devices and restored.redeem(pending) is None


def test_phone_controls_launcher_and_revocation(monkeypatch, tmp_path):
    monkeypatch.setattr(rltv_v11_routes, "RLTVDatabase", lambda: RLTVDatabase(db_path=tmp_path / "test.db"))
    monkeypatch.setenv("RLTV_STATE_DIR", str(tmp_path))

    async def check():
        app = rltv_app_manager.create_app()
        manager = app["manager"]
        monkeypatch.setattr(manager, "get_active_supervised_app", lambda: "launcher")
        monkeypatch.setattr(manager, "get_telemetry", lambda: {"ipAddress": "192.0.2.4"})
        async with TestClient(TestServer(app)) as client:
            local = "/api/connectivity/phone"
            action = "/api/companion/action"
            assert (await client.get(local, headers={"Sec-Fetch-Site": "cross-site"})).status == 403
            invite = await (await client.get(local)).json()
            link = urlsplit(invite["url"])
            assert link.hostname == "192.0.2.4" and link.path == "/companion"
            assert not link.query and link.fragment
            kind = {"kind": "pair", "ticket": link.fragment}
            result = await (await client.post(action, json=kind)).json()
            assert result["ok"]
            assert (await client.post(action, json=kind)).status == 403
            auth = {"X-RLTV-Device": result["device"]}
            assert (await client.post(action, headers=auth, json={"kind":"status"})).status == 200
            events = []
            async def record(msg):
                events.append(msg)
            monkeypatch.setattr(manager, "broadcast", record)
            for key in ("RIGHT", "OK", "BACK", "MENU"):
                payload = {"kind": "remote", "action": key}
                assert (await client.post(action, headers=auth, json=payload)).status == 200
                assert events[-1]["action"] == key
            assert (await client.post(action, headers=auth, json={"kind":"remote","action":"UNKNOWN"})).status == 400
            await client.post("/api/connectivity/config", json={"rotatePin": True})
            assert (await client.post(action, headers=auth, json=payload)).status == 403
            monkeypatch.setattr(manager, "get_telemetry", lambda: {"ipAddress": "127.0.0.1"})
            assert not (await (await client.get(local)).json())["ok"]

    asyncio.run(check())


def test_phone_edit_is_bound_to_current_tv_and_never_broadcast_as_text(monkeypatch, tmp_path):
    import json
    from rltv_phone_input import TVInput
    monkeypatch.setattr(rltv_v11_routes, "RLTVDatabase", lambda: RLTVDatabase(db_path=tmp_path / "test.db"))
    monkeypatch.setenv("RLTV_STATE_DIR", str(tmp_path))
    moves = []
    monkeypatch.setattr(TVInput, "_mouse_event", lambda self, *args: moves.append(args))

    async def run():
        app = rltv_app_manager.create_app()
        manager = app["manager"]
        monkeypatch.setattr(manager, "get_active_supervised_app", lambda: "launcher")
        monkeypatch.setattr(manager, "get_telemetry", lambda: {"ipAddress": "192.0.2.8"})
        monkeypatch.setattr(manager, "is_supervisor_active", lambda: 1)
        async with TestClient(TestServer(app)) as client:
            path = "/api/companion/action"
            link = await (await client.get("/api/connectivity/phone")).json()
            result = await (await client.post(path, json={"kind":"pair","ticket":urlsplit(link["url"]).fragment})).json()
            headers = {"X-RLTV-Device": result["device"]}
            text = {"kind":"keyboard", "op":"insert", "text":"Test नमस्ते 🚀"}
            mouse = {"kind":"pointer", "op":"move", "dx":27, "dy":-20}
            for request in (mouse, text):
                assert (await client.post(path, json=request)).status == 403
            for request in (dict(mouse, dx=1.5), dict(mouse, dy=9999), dict(mouse, op="key"),
                            dict(text, text="a"*513), dict(text, text="a\nb"), dict(text, op="ctrl")):
                assert (await client.post(path, headers=headers, json=request)).status == 400
            assert not moves
            assert (await client.post(path, headers=headers, json=mouse)).status == 200
            assert moves == [("move",27,-20)]
            async with client.ws_connect("/ws") as ws:
                sender = asyncio.ensure_future(client.post(path, headers=headers, json=text))
                notification = await ws.receive_json(timeout=2)
                assert notification["type"] == "PHONE_EDIT" and "text" not in json.dumps(notification)
                target = "/api/connectivity/edit/" + notification["ticket"]
                assert (await client.post(target)).status == 403
                origin = {"Origin":str(client.make_url("/")).rstrip("/"), "Sec-Fetch-Site":"same-origin"}
                response = await client.post(target, headers=origin)
                claim = await response.json()
                assert claim["text"] == text["text"]
                assert not sender.done()
                assert (await client.post(target, headers=origin)).status == 410
                ack = {"receipt":claim["receipt"], "applied":True}
                assert (await client.post(target+"/result", json=ack)).status == 403
                assert (await client.post(target+"/result", headers=origin, json=dict(ack, receipt="wrong"))).status == 403
                assert not sender.done()
                assert (await client.post(target+"/result", headers=origin, json=ack)).status == 200
                assert (await sender).status == 200
                assert (await client.post(target, headers=origin)).status == 404
                assert (await client.post(target+"/result", headers=origin, json=ack)).status == 404
                # Receiving the text does not mean the field retained focus.
                sender = asyncio.ensure_future(client.post(path, headers=headers, json=text))
                target = "/api/connectivity/edit/" + (await ws.receive_json(timeout=2))["ticket"]
                claim = await (await client.post(target, headers=origin)).json()
                lost = {"receipt":claim["receipt"], "applied":False}
                assert (await client.post(target+"/result", headers=origin, json=lost)).status == 200
                assert (await sender).status == 409
                # An unclaimed edit is safe to retry. After a claim the TV may
                # have received the text even if its acknowledgement was lost.
                for claimed in (False, True):
                    sender = asyncio.ensure_future(client.post(path, headers=headers, json=text))
                    target = "/api/connectivity/edit/" + (await ws.receive_json(timeout=2))["ticket"]
                    if claimed:
                        assert (await client.post(target, headers=origin)).status == 200
                    response = await sender
                    assert response.status == 409
                    message = (await response.json())["message"]
                    assert ("No confirmation" if claimed else "Highlight Search") in message
                    assert (await client.post(target, headers=origin)).status == 404
            monkeypatch.setattr(manager, "is_supervisor_active", lambda: None)
            assert (await client.post(path, headers=headers, json=mouse)).status == 503

    asyncio.run(run())


def test_native_phone_input_restricts_keys():
    from rltv_phone_input import TVInput
    assert TVInput.native_keys("insert","A@z ") == [
        ("A", True), ("2", True), ("Z", False), ("SPACE", False)]
    assert TVInput.native_keys("backspace","") == [("BACKSPACE", False)]
    assert TVInput.native_keys("enter","") == [("ENTER", False)]


def test_phone_in_app_dpad_no_duplicates_and_overlay_priority(tmp_path, monkeypatch):
    from rltv_phone_input import TVInput
    monkeypatch.setattr(rltv_v11_routes, "RLTVDatabase", lambda: RLTVDatabase(db_path=tmp_path / "test.db"))
    monkeypatch.setenv("RLTV_STATE_DIR", str(tmp_path))
    keys, events = [], []
    monkeypatch.setattr(TVInput, "_type", lambda self, seq, app: keys.append((app, seq)))

    async def run():
        server = rltv_app_manager.create_app()
        manager = server["manager"]
        active = "launcher"
        monkeypatch.setattr(manager, "get_active_supervised_app", lambda: active)
        monkeypatch.setattr(manager, "is_supervisor_active", lambda: 1)
        monkeypatch.setattr(manager, "get_telemetry", lambda: {"ipAddress": "192.0.2.8"})
        monkeypatch.setattr(manager, "display_key", lambda action: False)

        async def record(message):
            events.append(message)

        monkeypatch.setattr(manager, "broadcast", record)
        async with TestClient(TestServer(server)) as client:
            path = "/api/companion/action"
            link = await (await client.get("/api/connectivity/phone")).json()
            pair = await client.post(path, json={"kind":"pair", "ticket":urlsplit(link["url"]).fragment})
            headers = {"X-RLTV-Device": (await pair.json())["device"]}
            events.clear()

            async def press(action):
                res = await client.post(path, headers=headers, json={"kind":"remote", "action":action})
                return res.status

            for active in ("youtube", "netflix", "prime-video", "spotify", "sonyliv",
                           "jiohotstar", "plex", "browser", "web:site", "kodi", "jellyfin"):
                for action, key in (("UP", "UP"), ("RIGHT", "RIGHT"), ("DOWN", "DOWN"),
                                    ("LEFT", "LEFT"), ("OK", "ENTER"),
                                    ("BACK", "BACKSPACE" if active == "kodi" else "ESC")):
                    assert await press(action) == 200
                    assert keys == [(active, [(key, False)])]
                    keys.clear()
            assert not events

            active = "netflix"
            monkeypatch.setattr(manager, "display_key", lambda action: True)
            assert await press("LEFT") == 200
            assert not keys and not events
            monkeypatch.setattr(manager, "display_key", lambda action: False)
            active = "launcher"
            assert await press("OK") == 200
            assert not keys and [m["action"] for m in events] == ["OK"]

            # Only a failure before device creation may use the extension route.
            active = "browser"
            def unavailable(*args):
                raise OSError("no device")
            monkeypatch.setattr(TVInput, "_type", unavailable)
            assert await press("RIGHT") == 200
            assert [m["action"] for m in events] == ["OK", "RIGHT"]
            assert await press("POWER") == 400

    asyncio.run(run())


def test_capsule_presence_and_settings(monkeypatch, tmp_path):
    monkeypatch.setattr(rltv_v11_routes, "RLTVDatabase", lambda: RLTVDatabase(db_path=tmp_path / "test.db"))
    monkeypatch.setenv("RLTV_STATE_DIR", str(tmp_path))
    address = {"ipAddress": "192.0.2.4", "internet": False}
    route = "/api/connectivity/phone"
    action = "/api/companion/action"

    async def run():
        app = rltv_app_manager.create_app()
        monkeypatch.setattr(app["manager"], "get_telemetry", lambda: address)
        async with TestClient(TestServer(app)) as c:
            async def snapshot():
                return await (await c.get(route)).json()

            async def pair(invitation):
                data = {"kind": "pair", "ticket": urlsplit(invitation["url"]).fragment}
                return await (await c.post(action, json=data)).json()

            async def connect(key):
                socket = await c.ws_connect(action, origin=str(c.make_url("/")).rstrip("/"))
                await socket.send_str(key)
                assert await socket.receive_str(timeout=1) == "ready"
                return socket

            monkeypatch.setenv("RLTV_BIND_HOST", "127.0.0.1")
            assert await snapshot() == {"ok": False, "reason": "service"}
            monkeypatch.setenv("RLTV_BIND_HOST", "0.0.0.0")
            fresh = await snapshot()
            await c.get("/companion")
            assert not (await snapshot())["presence"]["devices"]
            assert (await c.get(action)).status == 403
            assert (await c.post(route + "/disconnect", json={}, headers={"Origin": "https://example.org"})).status == 403
            address["ipAddress"] = "127.0.0.1"
            assert (await snapshot()) == {"ok": False, "reason": "network"}
            address["ipAddress"] = "192.0.2.8"
            assert not (await pair(fresh))["ok"]
            available = await snapshot()
            assert available["presence"]["failed"] and urlsplit(available["url"]).hostname == address["ipAddress"]
            first = (await pair(available))["device"]
            pending = (await snapshot())["presence"]
            assert pending["pending"] and not pending["devices"]
            one, duplicate = await connect(first), await connect(first)
            ready = await snapshot()
            assert len(ready["presence"]["devices"]) == 1
            assert first not in str(ready)
            row = ready["presence"]["devices"][0]
            await duplicate.close()
            assert (await snapshot())["presence"]["devices"] == [row]
            await one.close()
            assert (await snapshot())["presence"]["lost"]
            restored = await connect(first)
            assert (await snapshot())["presence"]["devices"] == [row]
            second = (await pair(await snapshot()))["device"]
            two = await connect(second)
            assert len((await snapshot())["presence"]["devices"]) == 2
            assert (await c.post(route + "/disconnect", json={"id": row["id"]})).status == 200
            await restored.receive(timeout=1)
            assert len((await snapshot())["presence"]["devices"]) == 1
            assert (await c.post(action, headers={"X-RLTV-Device": first}, json={"kind":"status"})).status == 403
            await c.post(action, headers={"X-RLTV-Device": second}, json={"kind":"forget"})
            await two.receive(timeout=1)
            state = (await snapshot())["presence"]
            assert not state["devices"] and not state["lost"]
            config = "/api/home/config"
            assert (await c.post(config, json={"phoneVisibility":"hidden"})).status == 400
            prefs = {"phoneVisibility":"always", "phoneAppearance":"graphite", "phoneSize":"large",
                     "phoneNotifications":False}
            assert (await c.post(config, json=prefs)).status == 200
            pin = app["manager"].v11["streaming"].get_companion_pin()
            response = await c.post(action, json={"kind":"enroll"}, headers={"X-RLTV-Companion-Pin":pin})
            enrolled = (await response.json())["device"]
            live = await connect(enrolled)
            await live.close()

        restarted = rltv_app_manager.create_app()
        monkeypatch.setattr(restarted["manager"], "get_telemetry", lambda: address)
        async with TestClient(TestServer(restarted)) as c:
            config = (await (await c.get("/api/home/config")).json())["config"]
            assert prefs.items() <= config.items()
            assert not (await snapshot())["presence"]["devices"]
            await (await connect(enrolled)).close()

    asyncio.run(run())


def test_presence_expiry_without_polling(tmp_path):
    from rltv_phone import PhonePresence

    async def run():
        pairing = PhonePairing(RLTVDatabase(db_path=tmp_path / "test.db"))
        device = pairing.enroll()
        key = pairing._digest(device)
        changes = []

        async def broadcast(message):
            changes.append(message)

        presence = PhonePresence(pairing, broadcast, grace=.01)
        await presence.pairing_started(device)
        presence.pending[key] = 0
        await presence.expire()
        assert presence.snapshot()["failed"] and not presence.snapshot()["pending"]
        await presence.online(key)
        before = len(changes)
        await presence.online(key)
        assert len(changes) == before
        presence.legacy[key] = 0
        await presence.expire()
        assert presence.snapshot()["lost"]
        await asyncio.sleep(.04)
        assert not any(presence.snapshot().values()) and presence.timer is None
        assert device not in str(changes)
        await presence.shutdown(None)

    asyncio.run(run())


def test_ssh_keyboard_blocks_phone_text_and_recovers_on_disconnect(monkeypatch, tmp_path):
    monkeypatch.setattr(rltv_v11_routes, "RLTVDatabase", lambda: RLTVDatabase(db_path=tmp_path / "test.db"))
    monkeypatch.setenv("RLTV_STATE_DIR", str(tmp_path))

    async def scenario():
        app = rltv_app_manager.create_app()
        monkeypatch.setattr(app["manager"], "get_telemetry", lambda: {"ipAddress": "192.0.2.8"})
        async with TestClient(TestServer(app)) as c:
            action = "/api/companion/action"
            link = await (await c.get("/api/connectivity/phone")).json()
            pair = await c.post(action, json={"kind": "pair", "ticket": urlsplit(link["url"]).fragment})
            device = (await pair.json())["device"]
            async with c.ws_connect(action, origin=str(c.make_url("/")).rstrip("/")) as phone:
                await phone.send_str(device)
                assert await phone.receive_str(timeout=2) == "ready"
                async with c.ws_connect("/ws") as tv:
                    for active in (True, False, True):
                        await tv.send_json({"type": "LOCAL_KEYBOARD", "active": active})
                        assert await phone.receive_str(timeout=2) == ("local-keyboard" if active else "ready")
                    blocked = await c.post(action, headers={"X-RLTV-Device": device},
                                           json={"kind": "keyboard", "op": "insert", "text": "test"})
                    assert blocked.status == 409 and "SSH" in (await blocked.json())["message"]
                assert await phone.receive_str(timeout=2) == "ready"

    asyncio.run(scenario())
