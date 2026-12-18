import json
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[2]
EXT_DIR = REPO_ROOT / "system" / "app-adapter" / "chromium-tv-extension"


def test_netflix_tv_extension_manifest_assets_and_native_watch_player():
    manifest = json.loads((EXT_DIR / "manifest.json").read_text(encoding="utf-8"))
    assert manifest["manifest_version"] == 3
    scripts = manifest["content_scripts"]
    shared = [c for c in scripts if "<all_urls>" in c["matches"]]
    assert len(shared) == 1
    assert shared[0]["js"] == ["navigation.js", "content_script.js"]
    assert shared[0]["css"] == ["navigation.css"]
    assert not any(domain in str(scripts) for domain in ("netflix.com", "sonyliv.com", "spotify.com"))
    for bundle in scripts:
        for asset in bundle.get("css", []) + bundle.get("js", []):
            assert (EXT_DIR / asset).is_file()

    cs_js = (EXT_DIR / "content_script.js").read_text(encoding="utf-8")
    assert cs_js.count('window.addEventListener("keydown"') == 1
    assert "__RLTV_OSK__" in cs_js and "OSK_LAYOUTS" in cs_js

    launch_sh = (REPO_ROOT / "system" / "scripts" / "rltv-launch-app").read_text(encoding="utf-8")
    assert "https://www.netflix.com/browse" in launch_sh
    assert "VaapiIgnoreDriverChecks" not in launch_sh

    input_py = (REPO_ROOT / "system" / "input-manager" / "rltv_input_daemon.py").read_text(encoding="utf-8")
    assert "KEY_SUBTITLE" in input_py and "KEY_AUDIO" in input_py
