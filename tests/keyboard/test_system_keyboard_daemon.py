import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "system" / "keyboard-service"))

from rltv_keyboard_daemon import SystemOnScreenKeyboardService

def test_osk_auto_positioning_avoids_blocking_input():
    svc = SystemOnScreenKeyboardService()
    # Input in top half of 1080p screen (y=220) -> OSK docks at bottom
    req_top = svc.request_keyboard(label="YouTube Search", field_type="search", input_rect_y=220)
    assert req_top["visible"] is True
    assert req_top["dockPosition"] == "bottom"

    # Input in bottom half of 1080p screen (y=780) -> OSK docks at top so it never blocks input
    req_bot = svc.request_keyboard(label="Wi-Fi Password", field_type="wifi-password", input_rect_y=780)
    assert req_bot["visible"] is True
    assert req_bot["dockPosition"] == "top"

def test_osk_unicode_and_password_injection_pipeline():
    svc = SystemOnScreenKeyboardService()
    res = svc.inject_text("Rishabh₹2026!@#", press_enter=True, dry_run=True)
    assert res["ok"] is True
    assert res["text"] == "Rishabh₹2026!@#"
    assert res["submit"] is True
    assert res["length"] == 15

    dismiss = svc.dismiss_keyboard()
    assert dismiss["visible"] is False
