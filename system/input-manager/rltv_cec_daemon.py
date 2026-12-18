#!/usr/bin/env python3
"""
RLTV OS HDMI-CEC Remote & Power Daemon (`rltv-cec.service`)
  - Bridges regular TV remote buttons over HDMI-CEC (`cec-client`) into
    RLTV OS `/api/remote/event` (arrows, OK, Back, Home, Play/Pause, Volume, Mute).
  - Auto-wakes TV (`on 0`) and switches HDMI input (`as`) on boot when enabled.
  - Sends TV Standby (`standby 0`) cleanly on shutdown/SIGTERM when enabled.
  - Exits/idles gracefully with zero CPU spin when no HDMI-CEC hardware is present.
"""

import json
import logging
import os
import re
import signal
import subprocess
import sys
import time
import urllib.request
from pathlib import Path
from typing import Dict, Optional

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [RLTV-CEC] %(levelname)s: %(message)s",
)
logger = logging.getLogger("rltv-cec")

BACKEND_URL = os.environ.get("RLTV_BACKEND_URL", "http://127.0.0.1:8765")
STATE_PATH = Path(os.environ.get("RLTV_STATE_PATH", "/var/lib/rltv/state.json"))

# Standard HDMI-CEC User Control key names emitted by libcec / cec-client
CEC_KEY_MAP: Dict[str, str] = {
    "up": "UP",
    "down": "DOWN",
    "left": "LEFT",
    "right": "RIGHT",
    "select": "OK",
    "enter": "OK",
    "exit": "BACK",
    "return": "BACK",
    "back": "BACK",
    "root menu": "HOME",
    "top menu": "HOME",
    "home": "HOME",
    "contents menu": "MENU",
    "setup menu": "MENU",
    "display information": "MENU",
    "play": "PLAY_PAUSE",
    "pause": "PLAY_PAUSE",
    "pause-play function": "PLAY_PAUSE",
    "play function": "PLAY_PAUSE",
    "stop": "BACK",
    "previous": "PREV_TRACK",
    "next": "NEXT_TRACK",
    "rewind": "REWIND",
    "fast forward": "FAST_FORWARD",
    "backward": "REWIND",
    "forward": "FAST_FORWARD",
    "volume up": "VOL_UP",
    "volume down": "VOL_DOWN",
    "mute": "MUTE",
    "mute function": "MUTE",
    "f1 (blue)": "HOME",
    "f2 (red)": "MENU",
    "f3 (green)": "PLAY_PAUSE",
    "f4 (yellow)": "BACK",
}

KEY_PRESS_RE = re.compile(r"key pressed:\s*([a-zA-Z0-9 _()-]+?)(?:\s*\(|$)", re.IGNORECASE)


class CECKeyMapper:
    """Parses cec-client log lines into normalized RLTV remote actions."""

    def __init__(self, debounce_ms: int = 120) -> None:
        self.debounce_ms = debounce_ms
        self._last_key: str = ""
        self._last_ts_ms: float = 0.0

    def parse_line(self, line: str, now_ms: Optional[float] = None) -> Optional[Dict[str, object]]:
        if "key pressed:" not in line.lower():
            return None
        m = KEY_PRESS_RE.search(line)
        if not m:
            return None
        raw_name = m.group(1).strip().lower()
        action = CEC_KEY_MAP.get(raw_name)
        if not action:
            return None

        ts = now_ms if now_ms is not None else (time.monotonic() * 1000.0)
        if action == self._last_key and (ts - self._last_ts_ms) < self.debounce_ms:
            return None
        self._last_key = action
        self._last_ts_ms = ts

        return {
            "type": "REMOTE_KEY",
            "timestamp": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
            "deviceName": "HDMI-CEC TV Remote",
            "rawCode": f"CEC_{raw_name.upper().replace(' ', '_')}",
            "keyCode": 0,
            "action": action,
            "normalizedAction": action,
        }


def load_cec_prefs() -> Dict[str, bool]:
    prefs = {"cecEnabled": True, "cecAutoPowerOn": True, "cecAutoStandby": True}
    try:
        if STATE_PATH.exists():
            data = json.loads(STATE_PATH.read_text(encoding="utf-8"))
            for k in prefs:
                if isinstance(data.get(k), bool):
                    prefs[k] = data[k]
    except Exception:
        pass
    return prefs


def forward_to_backend(payload: Dict[str, object]) -> None:
    try:
        req = urllib.request.Request(
            f"{BACKEND_URL}/api/remote/event",
            data=json.dumps(payload).encode("utf-8"),
            headers={"Content-Type": "application/json"},
            method="POST",
        )
        with urllib.request.urlopen(req, timeout=2.0):
            pass
    except Exception as exc:
        logger.debug("Backend forward failed: %s", exc)


def main() -> int:
    import shutil
    cec_bin = shutil.which("cec-client")
    if not cec_bin:
        logger.info("cec-client not installed; HDMI-CEC daemon idling gracefully.")
        while True:
            time.sleep(60)

    stopping = False
    active_proc: Optional[subprocess.Popen] = None

    def handle_stop(signum, _frame):
        nonlocal stopping, active_proc
        stopping = True
        prefs = load_cec_prefs()
        if active_proc and active_proc.poll() is None:
            try:
                if prefs["cecEnabled"] and prefs["cecAutoStandby"] and active_proc.stdin:
                    logger.info("Sending HDMI-CEC standby 0 on daemon shutdown...")
                    active_proc.stdin.write("standby 0\n")
                    active_proc.stdin.flush()
                    time.sleep(0.6)
                active_proc.terminate()
            except Exception:
                pass
        sys.exit(0)

    signal.signal(signal.SIGTERM, handle_stop)
    signal.signal(signal.SIGINT, handle_stop)

    mapper = CECKeyMapper()
    boot_wake_sent = False

    while not stopping:
        prefs = load_cec_prefs()
        if not prefs["cecEnabled"]:
            time.sleep(5)
            continue

        # Check if any CEC adapter exists before launching persistent cec-client
        try:
            probe = subprocess.run([cec_bin, "-l"], capture_output=True, text=True, timeout=3, check=False)
            has_adapter = ("com port:" in probe.stdout.lower()) or any(Path("/dev").glob("cec*"))
        except Exception:
            has_adapter = False

        if not has_adapter:
            time.sleep(15)
            continue

        logger.info("Starting persistent cec-client listener for TV remote & power control...")
        try:
            active_proc = subprocess.Popen(
                [cec_bin, "-t", "p", "-o", "RLTV OS", "-d", "8"],
                stdin=subprocess.PIPE,
                stdout=subprocess.PIPE,
                stderr=subprocess.STDOUT,
                text=True,
                bufsize=1,
            )
            if not boot_wake_sent and prefs["cecAutoPowerOn"] and active_proc.stdin:
                time.sleep(1.0)
                try:
                    logger.info("Sending boot HDMI-CEC wake (on 0) + Active Source (as)...")
                    active_proc.stdin.write("on 0\nas\n")
                    active_proc.stdin.flush()
                    boot_wake_sent = True
                except Exception:
                    pass

            assert active_proc.stdout is not None
            for line in active_proc.stdout:
                if stopping:
                    break
                payload = mapper.parse_line(line)
                if payload:
                    if load_cec_prefs()["cecEnabled"]:
                        logger.info("HDMI-CEC remote key -> %s (%s)", payload["action"], payload["rawCode"])
                        forward_to_backend(payload)
            active_proc.wait(timeout=3)
        except Exception as exc:
            logger.warning("cec-client loop error: %s", exc)
        finally:
            active_proc = None
        if not stopping:
            time.sleep(5)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
