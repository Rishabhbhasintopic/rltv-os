"""Start the native Debian client in its own profile, leaving Kodi and Beta 4 data intact."""
import os
from pathlib import Path

PLAYER = Path(__file__).resolve().parent / "player"
LIB = PLAYER / "lib/x86_64-linux-gnu"
BINARY = PLAYER / "bin/jellyfinmediaplayer"


def has_render_device():
    return any(os.access(node, os.R_OK | os.W_OK) for node in Path("/dev/dri").glob("renderD*"))


def environment(home, environ):
    profile = home / ".local/share/rltv/jellyfin-desktop"
    profile.mkdir(mode=0o700, parents=True, exist_ok=True)
    profile.chmod(0o700)
    data = profile / ".local/share/jellyfinmediaplayer"
    scripts = data / "scripts"
    scripts.mkdir(parents=True, exist_ok=True)
    # Let the signed copy in /opt be updated and removed by the OTA helper.
    link = scripts / "rltv-prepare-video.lua"
    if not link.is_symlink() and not link.exists():
        link.symlink_to(PLAYER.parent / "prepare-video.lua")
    settings = data / "jellyfinmediaplayer.conf"
    if not settings.exists() and not settings.is_symlink():
        with settings.open("x") as f:
            f.write('{"version":7,"sections":{"main":{"checkForUpdates":false,"logLevel":"warn"}}}')
    env = dict(environ)
    env.update(
        HOME=str(profile),
        XDG_DATA_HOME=str(profile / ".local/share"),
        XDG_CONFIG_HOME=str(profile / ".config"),
        XDG_CACHE_HOME=str(profile / ".cache"),
        QT_QPA_PLATFORM="wayland",
        QT_PLUGIN_PATH=f"{LIB}/qt5/plugins:/usr/lib/x86_64-linux-gnu/qt5/plugins",
        QML2_IMPORT_PATH=f"{LIB}/qt5/qml:/usr/lib/x86_64-linux-gnu/qt5/qml",
        LD_LIBRARY_PATH=str(LIB),
        QTWEBENGINEPROCESS_PATH=str(LIB / "qt5/libexec/QtWebEngineProcess"),
    )
    # Prefer the TV's installed drivers. R2 installations without Intel
    # drivers can use the copies in the player bundle.
    env.setdefault("LIBVA_DRIVERS_PATH", f"/usr/lib/x86_64-linux-gnu/dri:{LIB}/dri")
    software = env.get("LIBGL_ALWAYS_SOFTWARE") == "1" or not has_render_device()
    env["RLTV_VIDEO_RENDERER"] = "software" if software else "gpu"
    env.setdefault("QSG_RENDER_LOOP", "basic" if software else "threaded")
    return env


if __name__ == "__main__":
    os.umask(0o077)
    env = environment(Path.home(), os.environ)
    args = [str(BINARY), "--fullscreen", "--tv"]
    if env["RLTV_VIDEO_RENDERER"] == "software":
        args.append("--disable-gpu")
    os.execve(BINARY, args, env)
