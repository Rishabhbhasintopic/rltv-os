"""Exercise the session's real compositor selection against a fake DRM tree."""

from pathlib import Path
import subprocess

import pytest

SESSION = Path(__file__).resolve().parents[2] / "system/wayland/rltv-session.sh"


@pytest.mark.parametrize("virtual,driver,connected,access,failure,expected", [
    (True, "i915", True, True, False, ["auto"]),
    (True, "xe", True, True, True, ["auto", "software"]),
    (True, "amdgpu", True, True, False, ["auto"]),
    (True, "virtio_gpu", True, True, False, ["software"]),
    (True, "i915", False, True, False, ["software"]),
    (True, "i915", True, False, False, ["software"]),
    (False, "virtio_gpu", False, False, False, ["auto"]),
])
def test_display_session(tmp_path, virtual, driver, connected, access, failure, expected):
    card = tmp_path / "drm/card0/device"
    (card / "drm/renderD128").mkdir(parents=True)
    (card / "driver").symlink_to(Path("/drivers") / driver)
    if access:
        (tmp_path / "renderD128").touch()
    connector = tmp_path / "drm/card0-HDMI-A-3"
    connector.mkdir()
    (connector / "status").write_text("connected" if connected else "disconnected")
    # A different device driving an output is insufficient.
    other = tmp_path / "drm/card1-DP-1"
    other.mkdir()
    (other / "status").write_text("connected")
    for name, body in {
        "systemd-detect-virt": f"exit {int(not virtual)}",
        "dbus-run-session": """
if [ "$LIBGL_ALWAYS_SOFTWARE" = 1 ] && [ "$WLR_RENDERER" = pixman ]; then
    echo software
    exit 0
fi
echo auto
exit "$FAIL_GPU"
""",
    }.items():
        exe = tmp_path / name
        exe.write_text("#!/bin/sh\n" + body)
        exe.chmod(0o755)
    script = SESSION.read_text()
    script = script[script.index("has_display_gpu()"):]
    script = script.replace("/sys/class/drm /dev/dri", "drm .")
    result = subprocess.run(["bash", "-euc", script], cwd=tmp_path, check=True,
                            env={"PATH": f"{tmp_path}:/usr/bin:/bin", "FAIL_GPU": str(int(failure))},
                            capture_output=True, text=True)
    assert [line for line in result.stdout.splitlines() if not line.startswith("[RLTV-SESSION]")] == expected
