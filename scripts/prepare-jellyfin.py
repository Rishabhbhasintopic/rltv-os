#!/usr/bin/env python3
"""Assemble the amd64 TV client from pinned upstream packages without installing into /usr."""

import argparse
import hashlib
import os
from pathlib import Path
import re
import shutil
import subprocess
from tempfile import TemporaryDirectory
from urllib.request import urlopen

ROOT = Path(__file__).resolve().parents[1]
LOCK = ROOT / "scripts/jellyfin-player.lock"
LIB = Path("lib/x86_64-linux-gnu")
TARGET = ROOT / "dist/jellyfin-player"


def extract(cache, output):
    cache.mkdir(exist_ok=True, parents=True)
    for line in LOCK.read_text().splitlines():
        digest, url = line.split()
        if not re.fullmatch("[a-f0-9]{64}", digest) or not url.startswith("https://"):
            raise ValueError("Invalid player package lock")
        archive = cache / digest
        if not archive.exists():
            partial = archive.with_suffix(".part")
            with urlopen(url, timeout=120) as src, partial.open("wb") as dst:
                shutil.copyfileobj(src, dst)
            partial.replace(archive)
        with archive.open("rb") as src:
            if hashlib.file_digest(src, "sha256").hexdigest() != digest:
                raise ValueError(f"Bad checksum for {url}")
        subprocess.run(["dpkg-deb", "-x", archive, output], check=True)


def copy(src, dest):
    dest.parent.mkdir(parents=True, exist_ok=True)
    shutil.copyfile(src, dest)
    dest.chmod(0o755 if src.stat().st_mode & 0o111 else 0o644)


def assemble(src, dest):
    # The OTA format contains regular files only. Preserve each library once
    # under the name used by the dynamic loader instead of following aliases.
    for binary in (src / LIB).glob("*.so.*"):
        if binary.is_symlink():
            continue
        dynamic = subprocess.check_output(
            ["readelf", "-d", binary], text=True, env=dict(os.environ, LC_ALL="C")
        )
        name = re.search(r"\(SONAME\).*\[([^/]+?)\]", dynamic)
        if not name:
            raise ValueError(f"No soname for {binary}")
        copy(binary, dest / LIB / name[1])
    # Some 1.5 installer images ship Mesa but no Intel VA-API drivers.
    for name in ("iHD_drv_video.so", "i965_drv_video.so"):
        copy(src / LIB / "dri" / name, dest / LIB / "dri" / name)
    for folder in (LIB / "qt5", Path("share/qt5"), Path("share/openal")):
        for f in (src / folder).rglob("*"):
            if f.is_file() and not f.is_symlink() and f.suffix != ".qmltypes":
                copy(f, dest / f.relative_to(src))
    for notice in (src / "share/doc").glob("*/copyright"):
        copy(notice, dest / notice.relative_to(src))
    copy(LOCK, dest / "packages.sha256")
    copy(src / "bin/jellyfinmediaplayer", dest / "bin/jellyfinmediaplayer")
    # JMP also supports a portable web-client next to the executable.
    extension = dest / "bin/web-client/extension"
    shutil.copytree(src / "share/jellyfinmediaplayer/web-client/extension", extension)
    ui = (ROOT / "system/jellyfin/keyboard.js").read_bytes()
    with (extension / "nativeshell.js").open("ab") as script:
        script.write(b"\n;\n" + ui)
    for folder, prefix in (("bin", ".."), ("lib/x86_64-linux-gnu/qt5/libexec", "../../../..")):
        (dest / folder / "qt.conf").write_text(
            f"[Paths]\nPrefix={prefix}\nData=share/qt5\nTranslations=share/qt5/translations\n"
            f"LibraryExecutables={LIB}/qt5/libexec\nPlugins={LIB}/qt5/plugins\n"
        )


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--cache", type=Path, default=ROOT / "dist/jellyfin-packages")
    args = parser.parse_args()
    TARGET.parent.mkdir(exist_ok=True)
    with TemporaryDirectory(dir=TARGET.parent) as temp:
        temp = Path(temp)
        extract(args.cache, temp / "raw")
        assemble(temp / "raw/usr", temp / "player")
        if TARGET.exists():
            shutil.rmtree(TARGET)
        (temp / "player").replace(TARGET)
    print(f"Prepared {TARGET}")


if __name__ == "__main__":
    main()
