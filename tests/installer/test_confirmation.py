"""Run the real text prompt on a pseudo-terminal. No installer or disk is opened."""
import fcntl
import os
from pathlib import Path
import select
import struct
import subprocess
import sys
import termios
import time

import pytest


PROMPT = Path(__file__).resolve().parents[2] / "system/scripts/rltv-install-confirm.py"
CANCEL = 10
LEFT, RIGHT, UP, DOWN = (b"\x1b[" + k for k in (b"D", b"C", b"A", b"B"))


def run_prompt(*keys):
    master, slave = os.openpty()
    try:
        fcntl.ioctl(slave, termios.TIOCSWINSZ, struct.pack("HHHH", 25, 80, 0, 0))
        with subprocess.Popen(
            [sys.executable, "-I", str(PROMPT), "/dev/mock", "14G Test Disk"],
            stdin=slave, stdout=slave, stderr=slave, env=dict(os.environ, TERM="linux")
        ) as proc:
            try:
                data = b""
                until = time.monotonic() + 4
                while b"Enter / OK to cancel" not in data:
                    assert time.monotonic() < until and proc.poll() is None, data
                    if select.select([master], [], [], 0.1)[0]:
                        data += os.read(master, 8192)
                assert b"/dev/mock" in data and b"14G Test Disk" in data
                assert b">  CANCEL  <" in data
                for key in keys:
                    assert proc.poll() is None, "Navigation must never confirm installation"
                    os.write(master, key)
                return proc.wait(timeout=3)
            finally:
                if proc.poll() is None:
                    proc.kill()
    finally:
        os.close(master)
        os.close(slave)


@pytest.mark.parametrize("key", [RIGHT, DOWN, b"\t"])
def test_can_select_install_and_confirm(key):
    assert run_prompt(key, b"\r") == 0


@pytest.mark.parametrize("keys", [
    (), (RIGHT, LEFT), (DOWN, UP), (b"\t", b"\t"), (b"y",), (b"Y",),
    (RIGHT, b"y"), (DOWN, b" "), (DOWN, b"n"),
])
def test_default_and_hotkeys_cannot_install(keys):
    assert run_prompt(*keys, b"\r") == CANCEL


@pytest.mark.parametrize("key", [b"\x1b", b"\x7f"])
def test_back_cancels_after_selecting_install(key):
    assert run_prompt(RIGHT, key) == CANCEL


def test_noninteractive_launch_fails_closed():
    result = subprocess.run([sys.executable, "-I", str(PROMPT), "/dev/mock", "14G"],
                            input=RIGHT + b"\r", capture_output=True)
    assert result.returncode == 1


def test_live_key_events(monkeypatch):
    """Use the Linux key codes from evdev without opening a real input device."""
    import curses
    import runpy
    from types import SimpleNamespace

    evdev = pytest.importorskip("evdev")
    ec = evdev.ecodes
    prompt = runpy.run_path(str(PROMPT))
    events = [(ec.KEY_RIGHT, 1), (ec.KEY_ENTER, 2), (ec.KEY_ENTER, 0),
              (ec.KEY_LEFT, 1), (ec.KEY_DOWN, 1), (ec.KEY_UP, 1), (ec.KEY_Y, 1),
              (ec.KEY_BACK, 1), (ec.KEY_RIGHT, 1), (ec.KEY_OK, 1)]
    device = SimpleNamespace(
        capabilities=lambda: {ec.EV_KEY: [ec.KEY_DOWN, ec.KEY_OK]},
        read=lambda: iter(SimpleNamespace(type=ec.EV_KEY, code=k, value=v) for k, v in events),
        close=lambda: None,
    )
    monkeypatch.setattr(evdev, "list_devices", lambda: ["/dev/mock"])
    monkeypatch.setattr(evdev, "InputDevice", lambda _: device)
    monkeypatch.setattr(select, "select", lambda *args: ([device], [], []))
    monkeypatch.setattr(Path, "read_text", lambda _: "tty1\n")
    buttons = prompt["console_keys"]()
    assert [next(buttons) for _ in range(8)] == [
        curses.KEY_RIGHT, curses.KEY_LEFT, curses.KEY_DOWN, curses.KEY_UP,
        0, 27, curses.KEY_RIGHT, 10,
    ]
    monkeypatch.setattr(Path, "read_text", lambda _: "tty2\n")
    assert next(buttons) == curses.KEY_HOME
    buttons.close()
