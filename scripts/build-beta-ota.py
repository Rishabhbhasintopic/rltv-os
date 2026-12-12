#!/usr/bin/env python3
"""Build an unsigned stable or beta payload from a freshly built launcher and TV runtime."""
import gzip
import hashlib
import json
from pathlib import Path
import re
import tarfile

ROOT = Path(__file__).resolve().parent.parent
SCRIPTS = {
    "rltv-app-supervisor": "bin",
    "rltv-launch-app": "bin",
    "rltv-graceful-browser-stop": "sbin",
    "rltv-ota-apply": "sbin",
    "rltv-watchdog.sh": None,
}


def payload():
    """Only ship compiled UI, runtime code and the remote power key policy."""
    ui = ROOT / "launcher/dist"
    if not (ui / "index.html").is_file() or not list(ui.glob("assets/*.js")):
        raise SystemExit("Run ./scripts/build-launcher.sh first")
    for pattern in ("index.html", "*.svg", "assets/*.css", "assets/*.js",
                    "fonts/*.woff2", "fonts/*-OFL.txt", "wallpapers/*.jpg", "scenes/*.webp"):
        for path in ui.glob(pattern):
            yield path, f"opt/rltv/{path.relative_to(ROOT)}", 0o644
    for pattern in ("app-adapter/rltv_*.py", "app-adapter/companion.html",
                    "input-manager/*.py", "keyboard-service/*.py", "ota/*.py",
                    "app-adapter/chromium-tv-extension/*.js", "app-adapter/chromium-tv-extension/*.css",
                    "app-adapter/chromium-tv-extension/*.json"):
        for path in (ROOT / "system").glob(pattern):
            yield path, f"opt/rltv/{path.relative_to(ROOT)}", 0o755 if path.suffix == ".py" else 0o644
    for name, location in SCRIPTS.items():
        src = ROOT / "system/scripts" / name
        yield src, f"opt/rltv/system/scripts/{name}", 0o755
        if location:
            yield src, f"usr/local/{location}/{name}", 0o755
    power = ROOT / "system/configuration/90-rltv-power-key.conf"
    yield power, f"etc/systemd/logind.conf.d/{power.name}", 0o644
    yield ROOT / "system/wayland/rltv-session.sh", "opt/rltv/system/wayland/rltv-session.sh", 0o755
    migration = ROOT / "scripts/ota-migrations"
    yield migration / "retire_legacy.py", "opt/rltv/system/ota/retire_legacy.py", 0o644
    yield (migration / "retire-legacy.conf",
           "etc/systemd/system/rltv-backend.service.d/15-retire-legacy.conf", 0o644)


def main():
    version = (ROOT / "system/configuration/version").read_text().strip()
    if not re.fullmatch(r"\d+\.\d+\.\d+(?:-beta\.\d+)?", version):
        raise SystemExit("Expected X.Y.Z or X.Y.Z-beta.N")
    if version != json.loads((ROOT / "launcher/package.json").read_text())["version"]:
        raise SystemExit("Launcher and OS versions differ")
    out = ROOT / "dist" / version
    out.mkdir(exist_ok=True, parents=True)
    archive = out / f"rltv-os-{version}-amd64.tar.gz"
    with archive.open("wb") as raw, gzip.GzipFile(filename="", fileobj=raw, mode="wb", mtime=0) as gz:
        with tarfile.open(fileobj=gz, mode="w", format=tarfile.USTAR_FORMAT) as tar:
            for src, dest, mode in sorted(payload(), key=lambda item: item[1]):
                if any(tag in dest.lower() for tag in ("waydroid", "android", ".apk")):
                    raise ValueError(f"Obsolete runtime file in build: {dest}")
                if src.is_symlink() or not src.is_file() or not src.resolve().is_relative_to(ROOT):
                    raise ValueError(f"Invalid source {src}")
                entry = tarfile.TarInfo(dest)
                entry.size, entry.mode = src.stat().st_size, mode
                with src.open("rb") as f:
                    tar.addfile(entry, f)
            # Empty unit files mask legacy services before the first boot.
            # The old OTA applier snapshots the prior unit or records the new
            # mask as an addition, so rollback can undo either case.
            for unit in ("rltv-waydroid.service", "waydroid-container.service"):
                tar.addfile(tarfile.TarInfo("etc/systemd/system/" + unit))
    digest = hashlib.sha256(archive.read_bytes()).hexdigest()
    checksum = f"{digest}  {archive.name}\n"
    archive.with_name(archive.name + ".sha256").write_text(checksum)
    print(checksum, end="")


if __name__ == "__main__":
    main()
