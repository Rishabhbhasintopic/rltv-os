"""Regression checks for single-card HDMI TVs and first-use SSH."""
import asyncio
import secrets
import sys
from pathlib import Path
from types import SimpleNamespace
from aiohttp.test_utils import TestClient, TestServer

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "system/app-adapter"))
import rltv_audio_profiles as profiles
import rltv_remote_access as remote
import rltv_app_manager as app


def modes():
    mic = "+input:analog-stereo"
    analog, hdmi = "output:analog-stereo" + mic, "output:hdmi-stereo" + mic
    ports = {
        "hdmi-output-0": {"profiles": [hdmi, "output:hdmi-stereo"], "availability": "available",
                          "properties": {"device.product.name": "TV"}},
        "hdmi-output-1": {"profiles": ["output:hdmi-stereo-extra1" + mic], "availability": "not available"},
        "analog-output-speaker": {"profiles": [analog], "availability": "availability unknown"},
    }
    return list(profiles.profiles([{"name": "alsa_card.test", "active_profile": analog, "ports": ports,
                                    "profiles": {hdmi: {"available": True}, analog: {"available": True}}}]))


def test_profiles_preserve_mic_and_only_list_connected_hdmi():
    entries = modes()
    assert len(entries) == 2
    (tv, (_, profile, previous)), (speaker, _) = entries
    assert profile == "output:hdmi-stereo+input:analog-stereo"
    assert previous == "output:analog-stereo+input:analog-stereo"
    assert "TV" in tv["description"]
    live = [dict(speaker, active=True)]
    assert profiles.choices(live, entries) == [tv, live[0]]
    ops = []
    def execute(*args):
        ops.append(args)
        live[:] = [dict(tv, active=True)]
        return True
    assert profiles.switch_profile(tv["id"], entries, speaker["id"], execute, lambda: live, lambda _: {"ok": True})["ok"]
    assert ops == [("set-card-profile", "alsa_card.test", profile)]


def test_profile_reverts_when_new_sink_never_arrives(monkeypatch):
    monkeypatch.setattr(profiles.time, "sleep", lambda t: None)
    entries = modes()
    tv, speaker = (entry[0] for entry in entries)
    ops = []
    for target in ("not-a-real-sink", tv["id"]):
        assert not profiles.switch_profile(target, entries, speaker["id"], lambda *a: ops.append(a) or True,
                                           lambda: [speaker], lambda _: None)["ok"]
    assert len(ops) == 3
    assert ops[1][-1] == entries[0][1][2]
    assert ops[2] == ("set-default-sink", speaker["id"])


def test_ssh_setup_and_change(monkeypatch, tmp_path):
    mgr = remote.RemoteAccessManager()
    mgr.setup_marker = tmp_path / "pending"
    mgr.setup_marker.touch()
    monkeypatch.setattr(remote.shutil, "which", lambda _: "/usr/bin/systemctl")
    assert all(not mgr.control_service(a)["ok"] for a in ("enable","restart"))
    calls = []
    def run(cmd, **kw):
        calls.append(cmd)
        assert secret not in " ".join(cmd)
        return SimpleNamespace(returncode=0)
    monkeypatch.setattr(remote.subprocess, "run", run)
    secret = secrets.token_hex(16)
    for bad in ("", "tiny", 42, secret+"\n", secret+":x"):
        assert not mgr.change_password("", bad, bad)["ok"]
    assert not mgr.change_password("", secret, secret+"x")["ok"]
    assert not calls
    assert mgr.change_password("", secret, secret)["ok"]
    assert not mgr.setup_marker.exists() and calls == [["chpasswd"]]
    monkeypatch.setattr(mgr, "password_mode", lambda: "change")
    assert not mgr.change_password("", secret, secret)["ok"]
    assert mgr.change_password(secrets.token_hex(8), secret, secret)["ok"]
    assert calls[-1] == ["runuser", "-u", "rltv", "--", "passwd"]


def test_only_local_launcher_can_post_ssh_request(monkeypatch, tmp_path):
    async def run():
        monkeypatch.setenv("RLTV_STATE_DIR",str(tmp_path))
        server = app.create_app()
        calls = []
        monkeypatch.setattr(server["manager"].remote_access, "change_password",
                            lambda *args: calls.append(args) or {"ok": True})
        async with TestClient(TestServer(server)) as client:
            url = "/api/remote-access/password"
            headers = {"Host": "127.0.0.1:8765", "Origin": "http://127.0.0.1:8765", "Sec-Fetch-Site": "same-origin"}
            for changes in ({"Origin":"https://example.com"}, {"Host":"example.com"}, {"Sec-Fetch-Site":"cross-site"}):
                assert (await client.post(url, headers=headers | changes, json={})).status == 403
            assert (await client.post(url, headers=headers, data="{}")).status == 403
            assert not calls
            assert (await client.post(url, headers=headers, json={})).status == 200
            assert len(calls) == 1
    asyncio.run(run())
