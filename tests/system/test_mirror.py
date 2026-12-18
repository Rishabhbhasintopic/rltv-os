from pathlib import Path
import socket
import struct
import sys
import threading
from unittest.mock import Mock

import pytest

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "system/mirror"))
sys.path.insert(0, str(ROOT / "system/ota"))
import receiver
from screen import frame
from rltv_ota_engine import compare_versions


@pytest.fixture(autouse=True)
def test_home(tmp_path, monkeypatch):
    monkeypatch.setenv("HOME", str(tmp_path))
    for mode in (True, False):
        receiver.prepare_profile(mode)


def test_beta10_order():
    for num in range(1, 10):
        assert compare_versions("1.5.1-beta10", f"1.5.1-beta.{num}") == 1
    assert compare_versions("1.5.1-beta10", "1.5.1-beta.10") == 0
    assert compare_versions("1.5.1-beta10", "1.5.1-beta.11") == -1
    assert compare_versions("1.5.1-beta10", "1.5.1") == -1
    assert compare_versions("1.5.1-beta10", "1.5.0") == 1


def test_receiver_records_and_cleanup(monkeypatch):
    stop = threading.Event()
    name, mac = receiver.identity()
    assert receiver.identity() == (name, mac)
    args = receiver.command(name, mac)
    assert "-tv-code" in args and "-nohold" not in args and "-mp4" not in args
    display = []
    proc, discovery = Mock(), Mock()
    proc.poll.return_value = None
    addresses = ["192.0.2.1"]
    monkeypatch.setattr(receiver, "lan_addresses", lambda: addresses)
    ads = Mock(return_value=discovery)
    monkeypatch.setattr(receiver, "advertise", ads)

    def start(cmd, env, pass_fds, **kwargs):
        assert str(pass_fds[0]) == env["RLTV_UI_FD"]
        assert cmd == args and kwargs["stdout"] == kwargs["stderr"] == receiver.subprocess.DEVNULL
        with socket.fromfd(pass_fds[0], socket.AF_UNIX, socket.SOCK_SEQPACKET) as server:
            server.send(b"0427")
            for typ, label in (("_raop._tcp", mac.replace(":", "").upper() + "@" + name),
                               ("_airplay._tcp", name)):
                server.send(f"{typ}\0{label}\0".encode() + struct.pack("!H", 7000) + b"\x07pw=true")
            server.send(b"stream")
        return proc

    def paint(status, code):
        display.append((status, code))
        if len(display) == 2:
            stop.set()

    monkeypatch.setattr(receiver.subprocess, "Popen", start)
    receiver.run_receiver(stop, paint)
    assert display == [("code", "0427"), ("connecting", "")]
    records, ips, host = ads.call_args.args
    assert (ips, host) == (addresses, mac)
    assert len(records) == 2 and records["_airplay._tcp.local."][1:] == (name, 7000, b"\x07pw=true")
    proc.terminate.assert_called_once()
    discovery.close.assert_called_once()


def test_invalid_advertisement_and_pairing_screen():
    with pytest.raises(ValueError):
        receiver.service(b"_bad._tcp\0Wrong\0\x01\x02\x03", *receiver.identity())
    ready = frame("RLTV TEST", "ready")
    assert ready.size == (1920, 1080)
    assert frame("RLTV TEST", "code", "0427").tobytes() != ready.tobytes()
    assert ready.tobytes() == frame("RLTV TEST", "ready").tobytes()


@pytest.mark.parametrize("mobile", [False, True])
def test_mirror_output_timing(mobile):
    args = receiver.command(*receiver.identity(mobile), mobile)
    video = args[args.index("-vs")+1].split()
    audio = args[args.index("-as")+1].split()
    assert "processing-deadline=60000000" in video
    assert "buffer-time=80000" in audio and "latency-time=10000" in audio
    assert "slave-method=none" in audio
    assert "processing-deadline=10000000" in audio
    assert "-vsync" in args and args[args.index("-vsync")+1] == "0"


def test_mac_live_desktop_after_clock_jump():
    args = receiver.command(*receiver.identity())
    assert args[args.index("-vsync")+1] == "0"
    assert args[args.index("-fps")+1] == "60"
    assert args[args.index("-vs")+1].startswith("waylandsink ")
    assert args[args.index("-as")+1].startswith("pulsesink ")
    assert "-tv-code" in args and "-pw" not in args
    decoder = args[args.index("-vd")+1].split()
    assert decoder[0] == "avdec_h264" and "thread-type=slice" in decoder
    # UxPlay inserts -vc after decoding. Dropping compressed buffers would
    # corrupt subsequent H.264 pictures until another keyframe arrives.
    queue, convert, caps = args[args.index("-vc")+1].split(" ! ")
    assert queue.startswith("queue ") and "leaky=downstream" in queue
    assert "max-size-buffers=10" in queue
    assert convert.startswith("videoconvert") and caps == "video/x-raw,format=BGRx"
    assert args[args.index("-srgb")+1] == "no"
    assert compare_versions("1.5.1-beta15", "1.5.1-beta14") == 1
    assert compare_versions("1.5.1-beta14", "1.5.1-beta13") == 1


def test_phone_capabilities_and_separate_pairing():
    assert receiver.identity(True) != receiver.identity(False)
    args = receiver.command(*receiver.identity(True), True)
    assert all(flag in args for flag in ("-tv-code", "-vd", "-h265"))
    assert args[args.index("-vsync")+1] == "0"
    assert "videocrop" not in " ".join(args)
    assert not set(args).intersection({"-pw", "-pin", "-nohold"})
    assert args[args.index("-tv-code")+1].startswith("-")
    assert args[args.index("-fps")+1] == "60"
    assert args[args.index("-srgb")+1] == "no"
    assert "-reg" in args and "-key" in args
    assert compare_versions("1.5.1-beta11", "1.5.1-beta10") == 1
    assert compare_versions("1.5.1-beta11", "1.5.1") == -1
    assert compare_versions("1.5.1-beta12", "1.5.1-beta11") == 1


def test_screen_size_mode_and_password_are_independent():
    picture = receiver.Picture()
    picture.output = (3840, 2160)
    assert picture.message() == "size 3840 2160 1"
    assert "identity name=tv_scale" in " ".join(receiver.command(*receiver.identity(True), True))
    assert "videocrop" not in " ".join(receiver.command(*receiver.identity()))
    picture.phone = True
    assert picture.mode == "fit"
    picture.choice = "fill"
    assert picture.mode == "fill"
    picture.choice = "fit"
    picture.phone = False
    assert picture.message() == "size 3840 2160 0"
    a, b = (frame("RLTV DEMO", "code", "0123", True, mode) for mode in ("fit", "fill"))
    assert a.crop((1060,425,1790,680)).tobytes() == b.crop((1060,425,1790,680)).tobytes()
    assert a.tobytes() != b.tobytes()
    assert compare_versions("1.5.1-beta13", "1.5.1-beta12") == 1


@pytest.mark.parametrize("end", ["paired", "locked", "timeout", "missing"])
@pytest.mark.parametrize("mobile", [True, False])
def test_pairing_lifecycle(monkeypatch, end, mobile):
    name, mac = receiver.identity(mobile)
    display = []
    stop = threading.Event()
    proc, discovery = Mock(), Mock()
    proc.poll.return_value = None
    ads = Mock(return_value=discovery)
    monkeypatch.setattr(receiver, "lan_addresses", lambda: ["192.0.2.1"])
    monkeypatch.setattr(receiver, "advertise", ads)
    clock = Mock()
    clock.monotonic.return_value = 5
    monkeypatch.setattr(receiver, "time", clock)

    def start(cmd, env, pass_fds, **kwargs):
        assert "-tv-code" in cmd and "0427" not in cmd
        assert "0427" not in env.values()
        assert kwargs["umask"] == 0o077
        assert cmd[cmd.index("-reg") + 1] == str(receiver.profile_dir(mobile) / "devices")
        with socket.fromfd(pass_fds[0], socket.AF_UNIX, socket.SOCK_SEQPACKET) as server:
            if end != "missing":
                server.send(b"0427")
            for typ, label in (("_raop._tcp", mac.replace(":", "").upper() + "@" + name),
                               ("_airplay._tcp", name)):
                server.send(f"{typ}\0{label}\0".encode() + struct.pack("!H", 7000) + b"\x07pw=true")
            server.send(b"idle")  # discovery socket closed before password was entered
            server.send(b"0427")
            server.send(b"idle")
            if end == "paired":
                for packet in (b"accepted", b"idle", b"accepted", b"paired", b"screen", b"frame", b"idle"):
                    server.send(packet)
            if end == "locked":
                server.send(b"locked")
        return proc

    def paint(status, code):
        display.append((status, code))
        if end == "timeout":
            clock.monotonic.return_value = 200

    monkeypatch.setattr(receiver.subprocess, "Popen", start)
    if end == "missing":
        with pytest.raises(RuntimeError, match="code"):
            receiver.run_session(stop, paint, mobile)
        ads.assert_not_called()
        assert not display
    else:
        restart = receiver.run_session(stop, paint, mobile)
        assert restart is (end != "locked")
        expected = [("code", "0427")]
        if end == "paired":
            expected += [("connecting", ""), ("playing", "")]
        elif end == "locked":
            expected += [("locked", "")]
        assert display == expected
        discovery.close.assert_called_once()
    proc.terminate.assert_called_once()


@pytest.mark.parametrize("track,status", [(b"audio","audio"), (b"screen","no_video"),
                                          (b"stream","no_video"), (b"paired","no_video")])
def test_pin_replaced_when_paired_and_late_video_can_recover(track, status):
    states = []
    session = receiver.Connection(lambda state, code: states.append((state,code)))
    session.event(b"0213", 0)
    session.event(track, 1)
    assert states == [("code", "0213"), ("connecting", "")]
    session.tick(11)
    assert states[-1] == (status, "")
    session.event(b"frame", 12)
    session.event(b"audio", 13)
    session.tick(30)
    assert states[-1] == ("playing", "")
    session.event(b"idle", 31)
    assert states[-1] == ("ready", "")
    session.event(b"8679", 32)
    session.tick(153)
    assert states[-1] == ("retry", "")
    name = receiver.identity(True)[0]
    assert frame(name, status, "0213", True).tobytes() == frame(name, status, "", True).tobytes()

def test_profile_reset_is_scoped_and_renames_receiver():
    for mobile in (True, False):
        folder = receiver.profile_dir(mobile)
        assert folder.stat().st_mode & 0o777 == 0o700
        for filename in ("devices", "receiver.pem", "devices.tmp"):
            (folder / filename).write_text("test")
    mac, phone = receiver.identity(), receiver.identity(True)
    receiver.prepare_profile(True)
    assert receiver.identity(True) == phone
    receiver.prepare_profile(True, forget=True)
    assert receiver.identity(True) != phone
    assert receiver.identity() == mac
    assert (receiver.profile_dir(False) / "devices").read_text() == "test"
    assert [f.name for f in receiver.profile_dir(True).iterdir()] == ["address"]


def test_options_start_on_cancel_and_require_explicit_forget():
    menu = receiver.PairingMenu()
    menu.press("OK")
    assert menu.press("OK") == "cancel"
    for key in ("OK", "RIGHT", "RIGHT"):
        assert menu.press(key) is None
    assert menu.selected == "forget"
    assert menu.press("OK") == "forget"
    assert menu.selected is None
    for key in ("OK", "RIGHT"):
        menu.press(key)
    assert menu.press("OK") == "refresh"
