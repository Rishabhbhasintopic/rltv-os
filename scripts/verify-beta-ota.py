#!/usr/bin/env python3
"""Run the previous TV applier and the new rollback helper against a disposable root."""
import argparse
import runpy
from hashlib import sha256
import os
from pathlib import Path
import subprocess
import sys
import tarfile
from tempfile import TemporaryDirectory

ROOT = Path(__file__).resolve().parent.parent


def inventory(root):
    result = {}
    for path in root.rglob("*"):
        if path.is_relative_to(root / "var/lib/rltv/ota"):
            continue
        if path.is_symlink():
            result[path.relative_to(root)] = ("link", os.readlink(path))
        elif path.is_file():
            result[path.relative_to(root)] = (path.stat().st_mode, sha256(path.read_bytes()).hexdigest())
    return result


def run(base: Path, previous: str, tmp: Path):
    version = (ROOT / "system/configuration/version").read_text().strip()
    channel = "beta" if "-beta" in version else "stable"
    package = ROOT / f"dist/{version}/rltv-os-{version}-amd64.tar.gz"
    data, tv = tmp / "server", tmp / "tv"
    state = tv / "var/lib/rltv/ota"
    tv.mkdir()
    # Extract only files. Published bases include absolute systemd links that
    # are unchanged by this payload and must never resolve on the build host.
    with tarfile.open(base) as tar:
        tar.extractall(tv, members=[m for m in tar if m.isfile()], filter="data")
    version_file = tv / "etc/rltv/version"
    version_file.parent.mkdir(exist_ok=True, parents=True)
    version_file.write_text(previous + "\n")
    for rel in ("etc/shadow", "etc/rltv/ssh-setup-required", "home/rltv/.ssh/authorized_keys",
                "home/rltv/.config/profile", "etc/rltv/ota.conf", "var/lib/rltv/preferences",
                "home/rltv/.local/share/rltv/jellyfin/session.json",
                "home/rltv/.local/share/rltv/jellyfin-desktop/.config/preferences"):
        sentinel = tv / rel
        sentinel.parent.mkdir(exist_ok=True, parents=True)
        sentinel.write_text("preserve locally")
    # Include remnants of a developer image as well as the previous OTA.
    for name in ("usr/local/bin/rltv-waydroid-session-keeper", "opt/rltv/system/install_waydroid.sh",
                 "opt/rltv/system/app-adapter/rltv_jellyfin_client.py",
                 "opt/rltv/system/app-adapter/jellyfin_connect.html"):
        legacy = tv / name
        legacy.parent.mkdir(exist_ok=True, parents=True)
        legacy.write_text("# obsolete helper")
        legacy.chmod(0o755)
    before = inventory(tv)
    helper = tv / "usr/local/sbin/rltv-ota-apply"
    public = tmp / "test.pub"
    env = dict(os.environ, RLTV_OTA_DATA_DIR=str(data), PYTHONDONTWRITEBYTECODE="1",
               PYTHONPATH=str(ROOT / "system/ota"))
    cli = [sys.executable, str(ROOT / "ota-server/cli/rltv_ota_cli.py"),
           "--private-key", str(tmp / "test.key"), "--public-key", str(public)]
    subprocess.run(cli + ["keygen"], check=True, env=env, stdout=subprocess.DEVNULL)
    subprocess.run(cli + ["publish", str(package), "--version", version, "--channel", channel,
                          "--min-version", "1.1.2"], check=True, env=env, stdout=subprocess.DEVNULL)
    manifest = data / f"releases/{channel}/{version}/manifest.json"
    common = ["--target-root", str(tv), "--version-file", str(version_file),
              "--rollback-dir", str(state / "rollback")]
    apply = [sys.executable, str(helper), *common, "--manifest", str(manifest), "--pubkey", str(public)]
    bad = tmp / "bad.tar.gz"
    bad.write_bytes(package.read_bytes() + b"corrupt")
    invalid = subprocess.run(apply + ["--package", str(bad)], env=env, capture_output=True)
    assert invalid.returncode == 3 and inventory(tv) == before, invalid.stderr
    subprocess.run(apply + ["--package", str(package)], check=True, env=env)
    assert version_file.read_text().strip() == version
    assert (tv / "opt/rltv/launcher/dist/index.html").read_bytes() == (ROOT / "launcher/dist/index.html").read_bytes()
    assert (tv / "etc/chromium/policies/recommended/rltv-browser.json").read_bytes() == (
        ROOT / "system/configuration/rltv-browser.json").read_bytes()
    player = tv / "opt/rltv/system/jellyfin/player"
    mirror = tv / "opt/rltv/system/mirror"
    assert os.access(mirror / "runtime/uxplay", os.X_OK)
    assert (mirror / "runtime/uxplay").read_bytes() == (ROOT / "dist/mirror-runtime/uxplay").read_bytes()
    assert (mirror / "receiver.py").read_bytes() == (ROOT / "system/mirror/receiver.py").read_bytes()
    assert (mirror / "runtime/source/mirror.lock").read_bytes() == (ROOT / "scripts/mirror.lock").read_bytes()
    assert (tv / "opt/rltv/launcher/dist/icons-mirror.svg").is_file()
    display = tv / "opt/rltv/system/wayland"
    assert os.access(display / "rltv-cage", os.X_OK)
    assert (display / "rltv-cage").read_bytes() == (ROOT / "dist/rltv-cage").read_bytes()
    assert (display / "overlay.py").read_bytes() == (ROOT / "system/wayland/overlay.py").read_bytes()
    assert (display / "cage-LICENSE").is_file()
    assert (tv / "opt/rltv/system/wayland/rltv-session.sh").read_bytes() == (
        ROOT / "system/wayland/rltv-session.sh").read_bytes()
    for lib in ("dri/iHD_drv_video.so", "dri/i965_drv_video.so", "libigdgmm.so.12"):
        assert (player / "lib/x86_64-linux-gnu" / lib).is_file()
    assert (player.parent / "prepare-video.lua").read_bytes() == (ROOT / "system/jellyfin/prepare-video.lua").read_bytes()
    assert os.access(player / "bin/jellyfinmediaplayer", os.X_OK)
    assert os.access(player / "lib/x86_64-linux-gnu/qt5/libexec/QtWebEngineProcess", os.X_OK)
    assert (player / "bin/web-client/extension/nativeshell.js").read_bytes().endswith(
        (ROOT / "system/jellyfin/keyboard.js").read_bytes())
    migration = runpy.run_path(str(tv / "opt/rltv/system/ota/retire_legacy.py"))
    migration["migrate"](tv)
    migration["migrate"](tv)  # repeat boots must be harmless
    assert all(not (tv / rel).exists() for rel in migration["obsolete_files"]())
    for unit in ("rltv-waydroid.service", "waydroid-container.service"):
        assert (tv / "etc/systemd/system" / unit).read_bytes() == b""
    sys.path.insert(0, str(tv / "opt/rltv/system/ota"))
    sys.dont_write_bytecode = True
    from rltv_ota_engine import RLTVOTAEngine
    engine = RLTVOTAEngine(work_dir=state, version_file=version_file, config_path=tmp / "test.conf",
                           public_key_path=public, apply_helper=helper)
    assert engine.get_status()["rollbackVersions"] == [previous]
    assert not engine.rollback_last_update("9.9.9", target_root=tv)["ok"]
    os.environ.update(PYTHONPATH=sys.path[0], PYTHONDONTWRITEBYTECODE="1")
    result = engine.rollback_last_update(previous, target_root=tv)
    assert result["ok"] and result["restoredVersion"] == previous, result
    assert result["ota"]["status"] == "restart_required"
    after = inventory(tv)
    assert before == after, sorted(str(k) for k in before.keys() | after.keys() if before.get(k) != after.get(k))
    print(f"Restored {len(before)} files and modes for {previous}. Corrupt payload and wrong rollback refused.")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("baseline", type=Path, help="Trusted previous OTA tar.gz")
    parser.add_argument("previous", help="Installed version represented by the baseline")
    args = parser.parse_args()
    if os.geteuid() == 0 or not __debug__:
        raise SystemExit("Run as an ordinary user with assertions enabled.")
    with TemporaryDirectory(prefix="rltv-beta-qa-") as folder:
        run(args.baseline, args.previous, Path(folder))
