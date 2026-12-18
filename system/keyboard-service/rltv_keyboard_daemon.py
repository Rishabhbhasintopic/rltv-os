#!/usr/bin/env python3
"""
RL TV OS — System-Wide On-Screen Keyboard Service (rltv_keyboard_daemon.py)
Provides OS-level text and keystroke injection for Wayland (labwc / cage),
Chromium web applications, Kodi media center, and native dialogs.

Backends supported:
1. Wayland virtual-keyboard protocol via `wtype` (supports full UTF-8 / Indian English ₹).
2. Linux kernel `/dev/uinput` virtual keyboard via `python3-evdev` UInput.
3. Chromium Companion WebSocket DOM commit bridge via `rltv_app_manager`.
"""

import argparse
import json
import logging
import shutil
import subprocess
import threading
import time
from typing import Dict, List, Optional

try:
    from evdev import UInput, ecodes
    HAS_UINPUT = True
except ImportError:
    HAS_UINPUT = False

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [RLTV-OSK] %(levelname)s: %(message)s"
)
logger = logging.getLogger("rltv-osk")

CHAR_TO_KEYCODE: Dict[str, int] = {}
if HAS_UINPUT:
    CHAR_TO_KEYCODE = {
        "a": ecodes.KEY_A, "b": ecodes.KEY_B, "c": ecodes.KEY_C, "d": ecodes.KEY_D,
        "e": ecodes.KEY_E, "f": ecodes.KEY_F, "g": ecodes.KEY_G, "h": ecodes.KEY_H,
        "i": ecodes.KEY_I, "j": ecodes.KEY_J, "k": ecodes.KEY_K, "l": ecodes.KEY_L,
        "m": ecodes.KEY_M, "n": ecodes.KEY_N, "o": ecodes.KEY_O, "p": ecodes.KEY_P,
        "q": ecodes.KEY_Q, "r": ecodes.KEY_R, "s": ecodes.KEY_S, "t": ecodes.KEY_T,
        "u": ecodes.KEY_U, "v": ecodes.KEY_V, "w": ecodes.KEY_W, "x": ecodes.KEY_X,
        "y": ecodes.KEY_Y, "z": ecodes.KEY_Z,
        "1": ecodes.KEY_1, "2": ecodes.KEY_2, "3": ecodes.KEY_3, "4": ecodes.KEY_4,
        "5": ecodes.KEY_5, "6": ecodes.KEY_6, "7": ecodes.KEY_7, "8": ecodes.KEY_8,
        "9": ecodes.KEY_9, "0": ecodes.KEY_0,
        " ": ecodes.KEY_SPACE, "-": ecodes.KEY_MINUS, ".": ecodes.KEY_DOT,
        "/": ecodes.KEY_SLASH, ",": ecodes.KEY_COMMA,
    }


class KodiRemote:
    """Deliver only TV navigation keys to a foreground Kodi session."""
    KEYS = {
        "UP": "KEY_UP", "DOWN": "KEY_DOWN", "LEFT": "KEY_LEFT", "RIGHT": "KEY_RIGHT",
        "OK": "KEY_ENTER", "BACK": "KEY_BACKSPACE", "PLAY_PAUSE": "KEY_SPACE",
        "REWIND": "KEY_R", "FAST_FORWARD": "KEY_F",
        "PREV_TRACK": "KEY_PREVIOUSSONG", "NEXT_TRACK": "KEY_NEXTSONG",
    }

    def __init__(self):
        self.device = None
        self.lock = threading.Lock()

    def close(self):
        with self.lock:
            if self.device is not None:
                self.device.close()
                self.device = None

    def send(self, action, is_foreground):
        if not HAS_UINPUT or action not in self.KEYS:
            return False
        with self.lock:
            try:
                if self.device is None:
                    capabilities = {ecodes.EV_KEY: [getattr(ecodes, key) for key in self.KEYS.values()]}
                    self.device = UInput(capabilities, name="RL TV Kodi Remote")
                    time.sleep(0.25)  # allow libinput to discover the new device
                if not is_foreground():
                    return False
                for value in (1, 0):
                    self.device.write(ecodes.EV_KEY, getattr(ecodes, self.KEYS[action]), value)
                    self.device.syn()
                return True
            except OSError as exc:
                logger.warning("Kodi remote unavailable: %s", exc)
                return False


class SystemOnScreenKeyboardService:
    def __init__(self) -> None:
        self.active = False
        self.current_field_meta: Dict[str, object] = {}
        self.committed_history: List[Dict[str, object]] = []

    def request_keyboard(
        self,
        label: str = "Text Input",
        field_type: str = "text",
        initial_value: str = "",
        target_app: str = "chromium",
        input_rect_y: int = 300
    ) -> Dict[str, object]:
        """
        Activates the system-wide on-screen keyboard and calculates non-obscuring dock position.
        If the focused input field is in the bottom half of the 1080p screen (y > 540),
        docks the OSK at the top; otherwise docks at the bottom.
        """
        self.active = True
        dock = "top" if input_rect_y > 540 else "bottom"
        self.current_field_meta = {
            "type": "OSK_REQUEST",
            "visible": True,
            "label": label,
            "fieldType": field_type,
            "initialValue": initial_value,
            "targetApp": target_app,
            "dockPosition": dock
        }
        logger.info("OSK requested for app=%s field=%s (%s) dock=%s", target_app, label, field_type, dock)
        return self.current_field_meta

    def dismiss_keyboard(self) -> Dict[str, object]:
        self.active = False
        payload = {"type": "OSK_DISMISS", "visible": False}
        logger.info("OSK dismissed")
        return payload

    def inject_text(self, text: str, press_enter: bool = False, dry_run: bool = False) -> Dict[str, object]:
        """
        Injects committed text into the active application using Wayland wtype and/or Linux uinput.
        """
        method_used = "dom-websocket"
        if not dry_run:
            if shutil.which("wtype") and not text.startswith("-"):
                try:
                    cmd = ["wtype", text]
                    if press_enter:
                        cmd.extend(["-k", "Return"])
                    res = subprocess.run(cmd, check=False, timeout=2, capture_output=True)
                    if res.returncode == 0:
                        method_used = "wayland-wtype"
                except Exception as exc:
                    logger.debug("wtype injection fallback: %s", exc)

            if method_used == "dom-websocket" and HAS_UINPUT:
                try:
                    with UInput() as ui:
                        for ch in text:
                            lower = ch.lower()
                            kc = CHAR_TO_KEYCODE.get(lower)
                            if kc:
                                is_upper = ch.isupper()
                                if is_upper:
                                    ui.write(ecodes.EV_KEY, ecodes.KEY_LEFTSHIFT, 1)
                                ui.write(ecodes.EV_KEY, kc, 1)
                                ui.write(ecodes.EV_KEY, kc, 0)
                                if is_upper:
                                    ui.write(ecodes.EV_KEY, ecodes.KEY_LEFTSHIFT, 0)
                                ui.syn()
                        if press_enter:
                            ui.write(ecodes.EV_KEY, ecodes.KEY_ENTER, 1)
                            ui.write(ecodes.EV_KEY, ecodes.KEY_ENTER, 0)
                            ui.syn()
                        method_used = "linux-uinput"
                except Exception as exc:
                    logger.debug("uinput fallback (non-root or container): %s", exc)

        record = {
            "ok": True,
            "text": text,
            "submit": press_enter,
            "method": method_used,
            "length": len(text)
        }
        self.committed_history.append({k: v for k, v in record.items() if k != "text"})
        self.current_field_meta = {}
        self.active = False
        return record


def main() -> None:
    parser = argparse.ArgumentParser(description="RL TV OS System-Wide On-Screen Keyboard Service")
    parser.add_argument("--inject", type=str, help="Inject text string into active window")
    parser.add_argument("--enter", action="store_true", help="Send Enter key after text")
    parser.add_argument("--dry-run", action="store_true", help="Test text injection pipeline without sending keys")
    args = parser.parse_args()

    svc = SystemOnScreenKeyboardService()
    if args.inject is not None:
        result = svc.inject_text(args.inject, press_enter=args.enter, dry_run=args.dry_run)
        print(json.dumps(result))


if __name__ == "__main__":
    main()
