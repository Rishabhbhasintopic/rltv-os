#!/usr/bin/env python3
"""
RL TV OS — System-Wide Remote Control Manager (rltv_input_daemon.py)
Detects USB HID remotes via Linux evdev, normalizes disparate keycodes,
detects long-press OK (>=600ms -> LONG_PRESS_OK / Context Menu),
executes system-level volume/home/back hooks, and broadcasts telemetry
to the RL TV OS Backend & Launcher over HTTP/WebSocket.
"""

import argparse
import asyncio
import json
import logging
import os
import subprocess
import time
import urllib.request
from pathlib import Path
from typing import Dict, Optional, List

try:
    import evdev
    from evdev import ecodes
    HAS_EVDEV = True
except ImportError:
    HAS_EVDEV = False

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [RLTV-INPUT] %(levelname)s: %(message)s"
)
logger = logging.getLogger("rltv-input")

DEFAULT_KEYMAP_PATH = Path("/etc/rltv/keymap.json")
FALLBACK_KEYMAP_PATH = Path(__file__).resolve().parent.parent / "configuration" / "keymap.json"

# Only these keys belong to the input service. Resolve names to kernel codes
# once. The reverse lookup for 113 can be ('KEY_MIN_INTERESTING', 'KEY_MUTE').
SYSTEM_KEYS = (
    "KEY_VOLUMEUP", "KEY_VOLUMEDOWN", "KEY_MUTE",
    "KEY_HOMEPAGE", "KEY_HOME", "KEY_F1",
    "KEY_POWER", "KEY_POWER2", "KEY_SLEEP",
    "KEY_SUSPEND", "KEY_WAKEUP", "KEY_TV",
)


def system_keycodes(codes) -> Dict[int, str]:
    return {getattr(codes, name): name for name in SYSTEM_KEYS if hasattr(codes, name)}


DEFAULT_MAPPINGS: Dict[str, str] = {
    "KEY_UP": "UP",
    "KEY_DOWN": "DOWN",
    "KEY_LEFT": "LEFT",
    "KEY_RIGHT": "RIGHT",
    "KEY_OK": "OK",
    "KEY_ENTER": "OK",
    "KEY_KPENTER": "OK",
    "KEY_SELECT": "OK",
    "KEY_BACK": "BACK",
    "KEY_ESC": "BACK",
    "KEY_BACKSPACE": "BACK",
    "KEY_EXIT": "BACK",
    "KEY_HOME": "HOME",
    "KEY_HOMEPAGE": "HOME",
    "KEY_F1": "HOME",
    "KEY_MENU": "MENU",
    "KEY_CONTEXT_MENU": "MENU",
    "KEY_INFO": "MENU",
    "KEY_F2": "MENU",
    "KEY_PLAYPAUSE": "PLAY_PAUSE",
    "KEY_PLAY": "PLAY_PAUSE",
    "KEY_PAUSE": "PLAY_PAUSE",
    "KEY_REWIND": "REWIND",
    "KEY_FASTFORWARD": "FAST_FORWARD",
    "KEY_NEXTSONG": "NEXT_TRACK",
    "KEY_PREVIOUSSONG": "PREV_TRACK",
    "KEY_STOP": "STOP",
    "KEY_SUBTITLE": "SUBTITLE",
    "KEY_AUDIO": "AUDIO",
    "KEY_VOLUMEUP": "VOL_UP",
    "KEY_VOLUMEDOWN": "VOL_DOWN",
    "KEY_MUTE": "MUTE",
    "KEY_SEARCH": "VOICE_MIC",
    "KEY_ASSISTANT": "VOICE_MIC",
    "KEY_VOICECOMMAND": "VOICE_MIC",
    "KEY_F4": "VOICE_MIC",
    "KEY_MICMUTE": "VOICE_MUTE",
    "KEY_POWER": "POWER",
    "KEY_POWER2": "POWER",
    "KEY_SLEEP": "POWER",
    "KEY_SUSPEND": "POWER",
    "KEY_WAKEUP": "TV_POWER_ON",
    "KEY_TV": "TV_POWER_TOGGLE",
}


class RemoteControlManager:
    def __init__(self, keymap_path: Optional[Path] = None, backend_url: str = "http://127.0.0.1:8765"):
        self.backend_url = backend_url
        self.keymap_path = keymap_path or (
            DEFAULT_KEYMAP_PATH if DEFAULT_KEYMAP_PATH.exists() else FALLBACK_KEYMAP_PATH
        )
        self.long_press_threshold_ms = 600
        self.repeat_delay_ms = 160
        self.mappings: Dict[str, str] = dict(DEFAULT_MAPPINGS)
        self.key_down_timestamps: Dict[str, float] = {}
        self.last_emit_timestamps: Dict[str, float] = {}
        self.load_keymap()

    def load_keymap(self) -> None:
        if self.keymap_path and self.keymap_path.exists():
            try:
                data = json.loads(self.keymap_path.read_text(encoding="utf-8"))
                self.long_press_threshold_ms = int(data.get("longPressThresholdMs", 600))
                self.repeat_delay_ms = int(data.get("repeatDelayMs", 160))
                self.mappings.update(data.get("mappings", {}))
                logger.info("Loaded remote keymap from %s (%d entries)", self.keymap_path, len(self.mappings))
            except Exception as exc:
                logger.warning("Failed to parse keymap %s: %s", self.keymap_path, exc)

    def normalize_keycode(self, raw_key: str) -> str:
        return self.mappings.get(raw_key, "UNMAPPED")

    def process_key_event(
        self,
        raw_key: str,
        value: int,
        device_name: str = "USB HID Remote",
        numeric_code: int = 0,
        now_ms: Optional[float] = None
    ) -> Optional[Dict[str, object]]:
        """
        Process an evdev key event:
          value == 1: key down
          value == 2: key hold / repeat
          value == 0: key up
        Returns an emitted event payload dict if an action is triggered, else None.
        """
        now = now_ms if now_ms is not None else (time.monotonic() * 1000.0)
        normalized = self.normalize_keycode(raw_key)
        if normalized == "UNMAPPED":
            return None

        # Handle OK key with Long-Press detection
        if normalized == "OK":
            if value == 1:
                self.key_down_timestamps["OK"] = now
                return None
            elif value == 2:
                down_ts = self.key_down_timestamps.get("OK")
                if down_ts is not None and (now - down_ts) >= self.long_press_threshold_ms:
                    del self.key_down_timestamps["OK"]
                    return self._build_event("LONG_PRESS_OK", raw_key, numeric_code, device_name)
                return None
            elif value == 0:
                down_ts = self.key_down_timestamps.pop("OK", None)
                if down_ts is not None:
                    if (now - down_ts) >= self.long_press_threshold_ms:
                        return self._build_event("LONG_PRESS_OK", raw_key, numeric_code, device_name)
                    return self._build_event("OK", raw_key, numeric_code, device_name)
                return None

        # Remote 2.0: Long-Press BACK (>=700ms) returns cleanly to HOME without duplicate events
        if normalized == "BACK":
            if value == 1:
                self.key_down_timestamps["BACK"] = now
                return None
            elif value == 2:
                down_ts = self.key_down_timestamps.get("BACK")
                if down_ts is not None and (now - down_ts) >= max(700, self.long_press_threshold_ms):
                    del self.key_down_timestamps["BACK"]
                    return self._build_event("HOME", raw_key, numeric_code, device_name)
                return None
            elif value == 0:
                down_ts = self.key_down_timestamps.pop("BACK", None)
                if down_ts is not None:
                    if (now - down_ts) >= max(700, self.long_press_threshold_ms):
                        return self._build_event("HOME", raw_key, numeric_code, device_name)
                    return self._build_event("BACK", raw_key, numeric_code, device_name)
                return None

        # USB Remote Power Button: short-press (<2s) toggles TV On/Off; long-press (>=2s) powers off PC
        if normalized == "POWER":
            power_hold_ms = 2000
            if value == 1:
                self.key_down_timestamps["POWER"] = now
                return None
            elif value == 2:
                down_ts = self.key_down_timestamps.get("POWER")
                if down_ts is not None and (now - down_ts) >= power_hold_ms:
                    del self.key_down_timestamps["POWER"]
                    return self._build_event("SYSTEM_POWER_HOLD", raw_key, numeric_code, device_name)
                return None
            elif value == 0:
                down_ts = self.key_down_timestamps.pop("POWER", None)
                if down_ts is not None:
                    if (now - down_ts) >= power_hold_ms:
                        return self._build_event("SYSTEM_POWER_HOLD", raw_key, numeric_code, device_name)
                    return self._build_event("TV_POWER_TOGGLE", raw_key, numeric_code, device_name)
                return None

        # For directional & system keys: trigger on key_down (1) or debounced key_hold (2)
        if value == 1:
            self.last_emit_timestamps[normalized] = now
            return self._build_event(normalized, raw_key, numeric_code, device_name)
        elif value == 2 and normalized in ("UP", "DOWN", "LEFT", "RIGHT", "VOL_UP", "VOL_DOWN"):
            last_ts = self.last_emit_timestamps.get(normalized, 0.0)
            if (now - last_ts) >= self.repeat_delay_ms:
                self.last_emit_timestamps[normalized] = now
                return self._build_event(normalized, raw_key, numeric_code, device_name)

        return None

    def _build_event(self, action: str, raw_key: str, key_code: int, device_name: str) -> Dict[str, object]:
        payload = {
            "type": "REMOTE_KEY",
            "timestamp": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
            "deviceName": device_name,
            "rawCode": raw_key,
            "keyCode": key_code,
            "action": action,
            "normalizedAction": action
        }
        self._execute_system_side_effect(action)
        return payload

    def _execute_system_side_effect(self, action: str) -> None:
        # Volume actions are executed authoritatively by rltv-backend on /api/remote/event
        # so PipeWire/ALSA state, 0-100% persistence, and system-wide VOLUME_OSD stay in sync.
        return

    def forward_to_backend(self, payload: Dict[str, object]) -> bool:
        try:
            req = urllib.request.Request(
                f"{self.backend_url}/api/remote/event",
                data=json.dumps(payload).encode("utf-8"),
                headers={"Content-Type": "application/json"},
                method="POST"
            )
            with urllib.request.urlopen(req, timeout=1.0) as resp:
                return resp.status == 200
        except Exception:
            return False

    def discover_remote_devices(self) -> List[str]:
        if not HAS_EVDEV:
            return []
        devices = []
        for path in evdev.list_devices():
            try:
                dev = evdev.InputDevice(path)
                caps = dev.capabilities()
                if ecodes.EV_KEY in caps:
                    devices.append(f"{dev.name} ({dev.path})")
            except Exception:
                continue
        return devices


def main() -> None:
    parser = argparse.ArgumentParser(description="RL TV OS System-Wide Remote Control Manager")
    parser.add_argument("--simulate", type=str, help="Simulate a raw Linux keycode (e.g. KEY_UP, KEY_OK)")
    parser.add_argument("--hold-ms", type=int, default=50, help="Simulated key hold duration in ms")
    parser.add_argument("--list-devices", action="store_true", help="List detected evdev input devices")
    args = parser.parse_args()

    mgr = RemoteControlManager()

    if args.list_devices:
        devs = mgr.discover_remote_devices()
        print(json.dumps({"devices": devs}, indent=2))
        return

    if args.simulate:
        mgr.process_key_event(args.simulate, 1, "RLTV Virtual Remote Simulator", 28, now_ms=1000.0)
        evt = mgr.process_key_event(
            args.simulate,
            0 if args.simulate in ("KEY_OK", "KEY_ENTER") else 1,
            "RLTV Virtual Remote Simulator",
            28,
            now_ms=1000.0 + args.hold_ms
        )
        if evt is None:
            evt = mgr.process_key_event(args.simulate, 1, "RLTV Virtual Remote Simulator", 28, now_ms=1000.0)
        if evt:
            mgr.forward_to_backend(evt)
            print(json.dumps(evt))
        return

    logger.info("RL TV OS Remote Control Manager active. Monitoring evdev devices...")
    if HAS_EVDEV:
        import select
        keys = system_keycodes(ecodes)
        monitored: Dict[str, object] = {}
        last_scan = 0.0
        while True:
            now_s = time.monotonic()
            if now_s - last_scan >= 5.0:
                last_scan = now_s
                for path in list(monitored.keys()):
                    if not os.path.exists(path):
                        try:
                            monitored[path].close()
                        except Exception:
                            pass
                        monitored.pop(path, None)
                for path in evdev.list_devices():
                    if path in monitored:
                        continue
                    try:
                        dev = evdev.InputDevice(path)
                        if ecodes.EV_KEY in dev.capabilities():
                            monitored[path] = dev
                    except Exception:
                        continue
            if not monitored:
                time.sleep(2.0)
                continue
            try:
                rlist, _, _ = select.select(list(monitored.values()), [], [], 1.0)
            except Exception:
                time.sleep(1.0)
                continue
            for dev in rlist:
                try:
                    for ev in dev.read():
                        if ev.type != ecodes.EV_KEY:
                            continue
                        key_name = keys.get(ev.code)
                        if key_name is None:
                            continue
                        payload = mgr.process_key_event(key_name, ev.value, dev.name, ev.code)
                        if payload:
                            if payload.get("action") == "HOME":
                                logger.info(
                                    "HOME_EVENT_RECEIVED source=evdev key=%s code=%s device=%s",
                                    key_name, ev.code, dev.name,
                                )
                            mgr.forward_to_backend(payload)
                except OSError:
                    monitored.pop(getattr(dev, "path", ""), None)
                except Exception:
                    continue
    else:
        while True:
            time.sleep(5)


if __name__ == "__main__":
    main()
