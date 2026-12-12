#!/usr/bin/env python3
"""
RLTV OS 1.1 — Voice Assistant Hardware Daemon (`rltv-voice.service`)
Monitors USB HID remotes for dedicated Microphone/Voice/Assistant buttons
and drives Push-to-Talk start/stop IPC against http://127.0.0.1:8765/api/voice/*.
Idles gracefully with zero CPU load when no voice HID remote is attached.
"""

import json
import logging
import os
import select
import time
import urllib.request
from typing import Dict

logging.basicConfig(level=logging.INFO, format="%(asctime)s [RLTV-VOICE-DAEMON] %(levelname)s: %(message)s")
logger = logging.getLogger("rltv-voice-daemon")

BACKEND_URL = os.environ.get("RLTV_BACKEND_URL", "http://127.0.0.1:8765")
VOICE_PTT_KEYS = {"KEY_SEARCH", "KEY_ASSISTANT", "KEY_VOICECOMMAND", "KEY_F4"}
VOICE_MUTE_KEYS = {"KEY_MICMUTE"}


def post_backend(path: str, body: Dict) -> None:
    try:
        req = urllib.request.Request(
            f"{BACKEND_URL}{path}",
            data=json.dumps(body).encode("utf-8"),
            headers={"Content-Type": "application/json"},
            method="POST",
        )
        with urllib.request.urlopen(req, timeout=3.0):
            pass
    except Exception as exc:
        logger.debug("Voice daemon POST %s failed: %s", path, exc)


def main() -> int:
    try:
        import evdev
        from evdev import ecodes
    except ImportError:
        logger.info("python3-evdev unavailable; rltv-voice daemon idling.")
        while True:
            time.sleep(60)

    while True:
        devices = []
        for path in evdev.list_devices():
            try:
                dev = evdev.InputDevice(path)
                caps = dev.capabilities().get(ecodes.EV_KEY, [])
                names = set()
                for c in caps:
                    k = ecodes.KEY.get(c)
                    if isinstance(k, list):
                        names.update(k)
                    elif isinstance(k, str):
                        names.add(k)
                if names & (VOICE_PTT_KEYS | VOICE_MUTE_KEYS):
                    devices.append(dev)
            except Exception:
                continue

        if not devices:
            time.sleep(10)
            continue

        logger.info("Monitoring %d HID voice remote device(s)...", len(devices))
        fd_map = {d.fd: d for d in devices}
        try:
            while True:
                r, _, _ = select.select(list(fd_map.keys()), [], [], 5.0)
                for fd in r:
                    dev = fd_map[fd]
                    for ev in dev.read():
                        if ev.type != ecodes.EV_KEY:
                            continue
                        raw = ecodes.KEY.get(ev.code, "")
                        key_name = raw[0] if isinstance(raw, list) else str(raw)
                        if key_name in VOICE_PTT_KEYS:
                            if ev.value == 1:
                                logger.info("Mic PTT down (%s on %s)", key_name, dev.name)
                                post_backend("/api/voice/ptt", {"state": "down", "key": key_name, "device": dev.name})
                            elif ev.value == 0:
                                logger.info("Mic PTT up (%s on %s)", key_name, dev.name)
                                post_backend("/api/voice/ptt", {"state": "up", "key": key_name, "device": dev.name})
                        elif key_name in VOICE_MUTE_KEYS and ev.value == 1:
                            post_backend("/api/voice/privacy-toggle", {"key": key_name})
        except OSError:
            logger.info("Voice HID device disconnected; rescanning...")
            time.sleep(2)
        finally:
            for d in devices:
                try:
                    d.close()
                except Exception:
                    pass


if __name__ == "__main__":
    raise SystemExit(main())
