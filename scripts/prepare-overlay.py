#!/usr/bin/env python3
"""Build the private TV compositor against Debian 13's installed wlroots ABI."""
import hashlib
from pathlib import Path
import shutil
import subprocess
import tarfile
from tempfile import TemporaryDirectory
from urllib.request import urlopen
from cursor_art import write_header

ROOT = Path(__file__).resolve().parents[1]
DIST = ROOT / "dist"
URL = "https://deb.debian.org/debian/pool/main/c/cage/cage_0.2.0.orig.tar.gz"
SHA = "9d3f659e0f19636a958f9e1bf4d22268d7e2705d7e2989888401ec443c1cb6c3"


def replace(path, old, new):
    text = path.read_text()
    if text.count(old) != 1:
        raise RuntimeError(f"Unexpected Cage source in {path}")
    path.write_text(text.replace(old, new))


def main():
    DIST.mkdir(exist_ok=True)
    archive = DIST / "cage_0.2.0.orig.tar.gz"
    if not archive.exists():
        with urlopen(URL, timeout=60) as response:
            archive.write_bytes(response.read())
    if hashlib.sha256(archive.read_bytes()).hexdigest() != SHA:
        raise ValueError("Bad Cage source checksum")
    with TemporaryDirectory() as tmp:
        with tarfile.open(archive) as source:
            source.extractall(tmp, filter="data")
        root, = Path(tmp).glob("*/cage.c")
        root = root.parent
        shutil.copyfile(ROOT / "system/wayland/overlay.c", root / "overlay.c")
        shutil.copyfile(ROOT / "system/wayland/pointer.inc", root / "pointer.inc")
        write_header(root / "cursor_art.h")
        replace(root / "meson.build", "  'cage.c',", "  'cage.c', 'overlay.c',")
        replace(root / "server.h", "void server_terminate", """struct wlr_keyboard;
void tv_start(struct cg_server *);
void tv_stop(void);
void tv_position(void);
bool tv_key(struct cg_seat *, struct wlr_keyboard *, void *);
bool tv_pointer_enabled(void);
void tv_pointer_motion(struct cg_seat *);
void tv_pointer_button(struct cg_seat *, bool);
void tv_pointer_reset(void);
void server_terminate""")
        replace(root / "cage.c", "wl_display_run(server.wl_display);",
                "tv_start(&server);\n\twl_display_run(server.wl_display);\n\ttv_stop();")
        replace(root / "seat.c", "/* Translate from libinput keycode to an xkbcommon keycode. */",
                "if (tv_key(seat, keyboard, data)) {\n"
                "\t\twlr_idle_notifier_v1_notify_activity(seat->server->idle, seat->seat);\n\t\treturn;\n\t}")
        seat = root / "seat.c"
        for setter in ("set_xcursor(seat->cursor, seat->xcursor_manager, DEFAULT_XCURSOR)",
                       "set_surface(seat->cursor, event->surface, event->hotspot_x, event->hotspot_y)"):
            replace(seat, "wlr_cursor_" + setter, "if (!tv_pointer_enabled()) wlr_cursor_" + setter)
        replace(seat, "wlr_cursor_unset_image(seat->cursor);",
                "tv_pointer_reset();\n\t\twlr_cursor_unset_image(seat->cursor);")
        for line, event in [
            ("wlr_cursor_warp_absolute(seat->cursor, &event->pointer->base, event->x, event->y);",
             "if (dx || dy) tv_pointer_motion(seat);"),
            ("wlr_cursor_move(seat->cursor, &event->pointer->base, event->delta_x, event->delta_y);",
             "if (event->delta_x || event->delta_y) tv_pointer_motion(seat);"),
            ("struct wlr_pointer_axis_event *event = data;", "tv_pointer_motion(seat);"),
            ("struct wlr_pointer_button_event *event = data;",
             "tv_pointer_button(seat, event->state == WL_POINTER_BUTTON_STATE_PRESSED);"),
        ]:
            replace(seat, line, line + "\n\t" + event)
        replace(root / "output.c", "wlr_scene_output_commit(output->scene_output, NULL);",
                "tv_position();\n\twlr_scene_output_commit(output->scene_output, NULL);")
        subprocess.run(["meson", "setup", "build", "--wrap-mode=nodownload", "--buildtype=release",
                        "-Dman-pages=disabled"], cwd=root, check=True)
        subprocess.run(["meson", "compile", "-C", "build"], cwd=root, check=True)
        shutil.copy2(root / "LICENSE", DIST / "cage-LICENSE")
        shutil.copy2(root / "build/cage", DIST / "rltv-cage")


if __name__ == "__main__":
    main()
