"""Exercise native startup without installing the player or touching a desktop profile."""

import os
from pathlib import Path
import runpy
import hashlib
from urllib.parse import urlsplit

import pytest

ROOT = Path(__file__).resolve().parents[2]
APP = ROOT / "system/jellyfin"


@pytest.mark.parametrize("forced,device", [(False, True), (False, False), (True, True)])
def test_native_startup(tmp_path, monkeypatch, forced, device):
    software = forced or not device
    monkeypatch.setenv("HOME", str(tmp_path))
    monkeypatch.setenv("WAYLAND_DISPLAY", "wayland-test")
    monkeypatch.setenv("LIBGL_ALWAYS_SOFTWARE", str(int(forced)))
    monkeypatch.delenv("QSG_RENDER_LOOP", raising=False)
    monkeypatch.delenv("LIBVA_DRIVERS_PATH", raising=False)
    device_path = tmp_path / "renderD128"
    device_path.touch()
    glob = Path.glob
    monkeypatch.setattr(Path, "glob", lambda p, pattern: (
        iter([device_path] if device else []) if p == Path("/dev/dri") else glob(p, pattern)))
    monkeypatch.setattr(os, "umask", lambda mask: 0)
    calls = []
    monkeypatch.setattr(os, "execve", lambda binary, args, env: calls.append((binary, args, env)))
    runpy.run_path(str(APP / "boot.py"), run_name="__main__")
    [(binary, args, env)] = calls
    assert binary == APP / "player/bin/jellyfinmediaplayer"
    assert args[:3] == [str(binary), "--fullscreen", "--tv"]
    assert ("--disable-gpu" in args) == software
    assert env["QT_QPA_PLATFORM"] == "wayland"
    assert env["WAYLAND_DISPLAY"] == "wayland-test"
    assert env["QSG_RENDER_LOOP"] == ("basic" if software else "threaded")
    assert env["RLTV_VIDEO_RENDERER"] == ("software" if software else "gpu")
    assert env["LIBVA_DRIVERS_PATH"].split(":") == [
        "/usr/lib/x86_64-linux-gnu/dri", str(APP / "player/lib/x86_64-linux-gnu/dri")]
    assert Path(env["QTWEBENGINEPROCESS_PATH"]).is_relative_to(APP / "player")
    assert Path(env["HOME"]) == tmp_path / ".local/share/rltv/jellyfin-desktop"
    assert Path(env["HOME"]).stat().st_mode & 0o777 == 0o700
    data = Path(env["XDG_DATA_HOME"]) / "jellyfinmediaplayer"
    assert (data / "scripts/rltv-prepare-video.lua").resolve() == APP / "prepare-video.lua"
    settings = data / "jellyfinmediaplayer.conf"
    settings.write_text("local preferences")
    monkeypatch.setenv("LIBVA_DRIVERS_PATH", "/opt/custom")
    monkeypatch.setenv("QSG_RENDER_LOOP", "basic")
    runpy.run_path(str(APP / "boot.py"), run_name="__main__")
    assert calls[-1][2]["LIBVA_DRIVERS_PATH"] == "/opt/custom"
    assert calls[-1][2]["QSG_RENDER_LOOP"] == "basic"
    assert settings.read_text() == "local preferences"
    assert not (tmp_path / ".local/share/rltv/jellyfin").exists()
    assert not (tmp_path / ".kodi").exists()


def test_launcher_uses_native_route():
    launch = (ROOT / "system/scripts/rltv-launch-app").read_text()
    assert 'jellyfin) exec python3 "${RLTV_ROOT}/system/jellyfin/boot.py"' in launch
    assert "127.0.0.1:8096" not in launch


def test_private_player_packages_are_pinned():
    rows = (ROOT / "scripts/jellyfin-player.lock").read_text().splitlines()
    seen = set()
    for row in rows:
        digest, url = row.split()
        assert len(bytes.fromhex(digest)) == 32 and digest not in seen
        seen.add(digest)
        assert urlsplit(url).scheme == "https"
        assert urlsplit(url).hostname in {"deb.debian.org", "security.debian.org", "github.com"}
    assert rows[0].endswith("/v1.12.0/jellyfin-media-player_1.12.0-trixie.deb")


def test_bad_package_is_rejected(tmp_path):
    prep = runpy.run_path(str(ROOT / "scripts/prepare-jellyfin.py"))
    digest = hashlib.sha256(b"original").hexdigest()
    lock = tmp_path / "lock"
    lock.write_text(f"{digest}  https://example.invalid/unused.deb\n")
    (tmp_path / digest).write_bytes(b"corrupt")
    extract = prep["extract"]
    extract.__globals__["LOCK"] = lock
    with pytest.raises(ValueError, match="Bad checksum"):
        extract(tmp_path, tmp_path / "never-extracted")
    assert not (tmp_path / "never-extracted").exists()
