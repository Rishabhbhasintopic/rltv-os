import json
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[2]
EXT_DIR = REPO_ROOT / "system" / "app-adapter" / "chromium-tv-extension"


def test_netflix_tv_extension_manifest_assets_and_native_watch_player():
    manifest = json.loads((EXT_DIR / "manifest.json").read_text(encoding="utf-8"))
    assert manifest["manifest_version"] == 3
    nf_scripts = [c for c in manifest["content_scripts"] if "*://*.netflix.com/*" in c.get("matches", [])]
    assert len(nf_scripts) == 1
    assert "netflix_tv.css" in nf_scripts[0]["css"]
    assert "netflix_tv.js" in nf_scripts[0]["js"]

    nf_js = (EXT_DIR / "netflix_tv.js").read_text(encoding="utf-8")
    # Browse, Profile Picker, Modal, and Auto-Pagination intact:
    for token in ("handleNext", "previewModal-closebtn", "isWatchMode", "__RLTV_NETFLIX_TV__"):
        assert token in nf_js
    # ZERO playback overlays or <video> tampering (prevents Netflix DRM M7375):
    assert "rltv-nf-player-bar" not in nf_js
    assert "currentTime" not in nf_js

    cs_js = (EXT_DIR / "content_script.js").read_text(encoding="utf-8")
    assert "netflix" in cs_js and "__RLTV_OSK__" in cs_js and "OSK_LAYOUTS" in cs_js

    launch_sh = (REPO_ROOT / "system" / "scripts" / "rltv-launch-app").read_text(encoding="utf-8")
    assert "https://www.netflix.com/browse" in launch_sh
    assert "VaapiIgnoreDriverChecks" not in launch_sh

    input_py = (REPO_ROOT / "system" / "input-manager" / "rltv_input_daemon.py").read_text(encoding="utf-8")
    assert "KEY_SUBTITLE" in input_py and "KEY_AUDIO" in input_py
