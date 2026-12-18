#!/usr/bin/env python3
"""Retire only RL TV's old integration files, with the same rollback as the update.

Older appliers handle replacements but have no removal list. Run this migration
before the new backend starts. Do not remove user packages, profiles or images.
"""
import json
import os
from pathlib import Path
import re
import shutil
import tempfile


def obsolete_files():
    # Archive the old Kodi service alongside the Beta 4 rollback, never its user data.
    for name in ("addon.xml", "art/active.png", "art/field.png", "art/focus.png",
                 "art/mark.png", "art/night.png", "client.py", "playback.py", "remote.xml",
                 "resources/skins/Default/720p/Library.xml", "service.py"):
        yield f"opt/rltv/system/jellyfin/{name}"
    # The separate Jellyfin prototype shipped two files absent from the main branch.
    for name in ("jellyfin_connect.html", "rltv_jellyfin_client.py"):
        yield f"opt/rltv/system/app-adapter/{name}"
    for source in ("netflix_tv", "sonyliv_tv"):
        for suffix in ("css", "js"):
            yield f"opt/rltv/system/app-adapter/chromium-tv-extension/{source}.{suffix}"
    for folder in ("", "app-adapter/"):
        for module in ("rltv_waydroid_manager", "rltv_waydroid_service", "rltv_android_app_manager"):
            yield f"opt/rltv/system/{folder}{module}.py"
    yield "opt/rltv/system/app-adapter/rltv_android_routes.py"
    yield "opt/rltv/system/install_waydroid.sh"
    yield "opt/rltv/system/services/rltv-waydroid.service"
    for command in ("rltv-launch-android", "rltv-waydroid-session-keeper", "rltv-waydroid-prepare"):
        yield f"opt/rltv/system/scripts/{command}"
        yield f"usr/local/bin/{command}"


def find_snapshot(root, current):
    rollback = root / "var/lib/rltv/ota/rollback"
    for info in sorted(rollback.glob("*/recovery.json"), key=lambda p: p.lstat().st_mtime_ns, reverse=True):
        if info.resolve() != info or not re.fullmatch(r"v?\d+\.\d+\.\d+(-[\w.-]+)?", info.parent.name):
            continue
        try:
            data = json.loads(info.read_text())
        except (OSError, ValueError):
            continue
        if (isinstance(data, dict) and data.get("status") == "applied"
                and data.get("fromVersion") == info.parent.name and data.get("toVersion") == current
                and isinstance(data.get("backedUpFiles"), list)):
            return info, data
    return None


def migrate(root):
    root = root.resolve()
    files = [root / name for name in obsolete_files()]
    pending = [p for p in files if p.is_file() and p.resolve() == p]
    if not pending:
        return
    current = (root / "etc/rltv/version").read_text().strip()
    snapshot = find_snapshot(root, current)
    if not snapshot:
        print("Recovery snapshot unavailable. Skipping removal of unused files.")
        return
    info, data = snapshot
    backed_up = data["backedUpFiles"]
    for path in pending:
        name = str(path.relative_to(root))
        backup = info.parent / "files" / name
        if backup.resolve() != backup:
            raise RuntimeError("Unexpected symlink in recovery directory")
        if name not in backed_up:
            backup.parent.mkdir(parents=True, exist_ok=True)
            with tempfile.NamedTemporaryFile(dir=backup.parent, delete=False) as tmp:
                with path.open("rb") as src:
                    shutil.copyfileobj(src, tmp)
                os.fchmod(tmp.fileno(), path.stat().st_mode & 0o777)
                tmp.flush()
                os.fsync(tmp.fileno())
            os.replace(tmp.name, backup)
            backed_up.append(name)
        if not backup.is_file() or backup.read_bytes() != path.read_bytes():
            raise RuntimeError(f"Cannot verify recovery copy for {name}")

    # Commit all recovery entries before removing any files, including on retry.
    with tempfile.NamedTemporaryFile(mode="w", dir=info.parent, delete=False) as tmp:
        json.dump(data, tmp, indent=2)
        os.fchmod(tmp.fileno(), info.stat().st_mode & 0o777)
        tmp.flush()
        os.fsync(tmp.fileno())
    os.replace(tmp.name, info)
    os.sync()
    for path in pending:
        path.unlink()


if __name__ == "__main__":
    migrate(Path("/"))
