import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "system" / "input-manager"))

from rltv_input_daemon import RemoteControlManager

def test_directional_and_media_key_normalization():
    mgr = RemoteControlManager()
    assert mgr.normalize_keycode("KEY_UP") == "UP"
    assert mgr.normalize_keycode("KEY_DOWN") == "DOWN"
    assert mgr.normalize_keycode("KEY_LEFT") == "LEFT"
    assert mgr.normalize_keycode("KEY_RIGHT") == "RIGHT"
    assert mgr.normalize_keycode("KEY_OK") == "OK"
    assert mgr.normalize_keycode("KEY_ENTER") == "OK"
    assert mgr.normalize_keycode("KEY_BACK") == "BACK"
    assert mgr.normalize_keycode("KEY_HOMEPAGE") == "HOME"
    assert mgr.normalize_keycode("KEY_MENU") == "MENU"
    assert mgr.normalize_keycode("KEY_PLAYPAUSE") == "PLAY_PAUSE"
    assert mgr.normalize_keycode("KEY_VOLUMEUP") == "VOL_UP"
    assert mgr.normalize_keycode("KEY_VOLUMEDOWN") == "VOL_DOWN"
    assert mgr.normalize_keycode("KEY_MUTE") == "MUTE"

def test_short_press_vs_long_press_ok_detection():
    mgr = RemoteControlManager()
    # Short press OK (100ms < 600ms threshold) -> OK
    assert mgr.process_key_event("KEY_OK", 1, now_ms=1000.0) is None
    evt_short = mgr.process_key_event("KEY_OK", 0, now_ms=1100.0)
    assert evt_short is not None
    assert evt_short["action"] == "OK"

    # Long press OK (650ms >= 600ms threshold) -> LONG_PRESS_OK (Context Menu)
    assert mgr.process_key_event("KEY_OK", 1, now_ms=2000.0) is None
    evt_long = mgr.process_key_event("KEY_OK", 2, now_ms=2650.0)
    assert evt_long is not None
    assert evt_long["action"] == "LONG_PRESS_OK"

def test_key_repeat_debouncing():
    mgr = RemoteControlManager()
    evt1 = mgr.process_key_event("KEY_DOWN", 1, now_ms=5000.0)
    assert evt1 is not None and evt1["action"] == "DOWN"
    # Immediate repeat after 40ms should be debounced
    evt2 = mgr.process_key_event("KEY_DOWN", 2, now_ms=5040.0)
    assert evt2 is None
    # Repeat after 200ms (>= repeatDelayMs) should emit
    evt3 = mgr.process_key_event("KEY_DOWN", 2, now_ms=5220.0)
    assert evt3 is not None and evt3["action"] == "DOWN"
