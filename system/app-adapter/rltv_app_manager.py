#!/usr/bin/env python3
"""
RL TV OS — Universal Application Adapter & Unified System Backend (rltv_app_manager.py)
Provides real live system telemetry, PipeWire/ALSA 0-100% audio volume & output sink switching,
system-wide Volume HUD WebSocket broadcasting, dark/light theme persistence, real NetworkManager
Wi-Fi scanning/connecting, real power control, and TV app lifecycle orchestration.
"""

import asyncio
from urllib.parse import quote
import json
import logging
import os
import re
import shutil
import signal
import socket
import subprocess
import sys
import time
from pathlib import Path
from typing import Dict, List, Optional, Tuple, Set

from aiohttp import web

try:
    import psutil
    HAS_PSUTIL = True
except ImportError:
    HAS_PSUTIL = False

ROOT_DIR = Path(__file__).resolve().parent.parent.parent
DISPLAY_RUN = Path("/run/rltv")
sys.path.insert(0, str(ROOT_DIR / "system" / "input-manager"))
sys.path.insert(0, str(ROOT_DIR / "system" / "keyboard-service"))

from rltv_input_daemon import RemoteControlManager
from rltv_keyboard_daemon import KodiRemote, SystemOnScreenKeyboardService
from rltv_auth_diagnostics import AuthDiagnosticsManager, atomic_write_json
import rltv_audio_profiles as audio_profiles
from rltv_remote_access import RemoteAccessManager
from rltv_hardware_control import TVHardwareController, evaluate_night_schedule
from rltv_v11_routes import register_v11_subsystems
import aiohttp

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [RLTV-BACKEND] %(levelname)s: %(message)s"
)
logger = logging.getLogger("rltv-backend")

SEARCH_TARGETS = {
    "spotify": "https://open.spotify.com/search/",
    "youtube": "https://www.youtube.com/tv#/search?q=",
    "primevideo": "https://www.primevideo.com/search?phrase=",
    "netflix": "https://www.netflix.com/search?q=",
    "browser": "https://www.google.com/search?q=",
}


def provider_search_url(app_id: str, search: str) -> str:
    prefix = SEARCH_TARGETS.get(app_id)
    return prefix + quote(search.strip()[:512], safe="") if prefix and search.strip() else ""


VALID_LIGHT_WALLPAPERS = (
    "light-silk",
    "light-latte",
    "light-nord",
    "light-everforest",
    "light-tokyo",
    "light-rosepine",
)
VALID_DARK_WALLPAPERS = (
    "dark-silk",
    "dark-tokyo",
    "dark-catppuccin",
    "dark-nord",
    "dark-everforest",
    "dark-rosepine",
)
VALID_SCREENSAVER_TIMEOUTS = (0, 60, 120, 300, 600, 900, 1800)

APP_REGISTRY: Dict[str, Dict[str, str]] = {
    "jiohotstar": {
        "name": "JioHotstar",
        "mode": "MODE_2_TV_WEB",
        "url": "https://www.hotstar.com/in"
    },
    "sonyliv": {
        "name": "SonyLIV",
        "mode": "MODE_3_COMPATIBILITY",
        "url": "https://www.sonyliv.com/"
    },
    "youtube": {
        "name": "YouTube",
        "mode": "MODE_2_TV_WEB",
        "url": "https://www.youtube.com/tv"
    },
    "netflix": {
        "name": "Netflix",
        "mode": "MODE_3_COMPATIBILITY",
        "url": "https://www.netflix.com/browse"
    },
    "primevideo": {
        "name": "Prime Video",
        "mode": "MODE_3_COMPATIBILITY",
        "url": "https://www.primevideo.com"
    },
    "spotify": {
        "name": "Spotify",
        "mode": "MODE_3_COMPATIBILITY",
        "url": "https://open.spotify.com"
    },
    "kodi": {
        "name": "Kodi",
        "mode": "MODE_1_NATIVE",
        "url": "native://kodi"
    },
    "plex": {
        "name": "Plex",
        "mode": "MODE_2_TV_WEB",
        "url": "https://app.plex.tv/desktop"
    },
    "mirror": {
        "name": "Screen Mirroring",
        "mode": "MODE_1_NATIVE",
        "url": "native://mirror"
    },
    "jellyfin": {
        "name": "Jellyfin",
        "mode": "MODE_1_NATIVE",
        "url": "native://jellyfin"
    },
    "browser": {
        "name": "Browser",
        "mode": "MODE_3_COMPATIBILITY",
        "url": "https://www.google.com/"
    }
}


def _audio_env() -> Dict[str, str]:
    env = dict(os.environ)
    candidates = [
        "/run/user/1001",
        "/tmp/rltv-runtime-1001",
        env.get("XDG_RUNTIME_DIR", ""),
        "/tmp/rltv-runtime-0",
        "/run/user/0",
        "/run/user/1000",
    ]
    for cand in candidates:
        if not cand:
            continue
        p = Path(cand)
        if not os.access(p, os.X_OK):
            continue
        if (p / "pipewire-0").exists() or (p / "pulse" / "native").exists():
            env["XDG_RUNTIME_DIR"] = cand
            if (p / "pulse" / "native").exists():
                env["PULSE_SERVER"] = f"unix:{cand}/pulse/native"
            return env
    env.setdefault("XDG_RUNTIME_DIR", "/run/user/1001")
    return env


def _audio_cmd(cmd: List[str], env: Dict[str, str]) -> List[str]:
    xdg = env.get("XDG_RUNTIME_DIR", "")
    if os.geteuid() == 0 and ("1001" in xdg) and shutil.which("runuser"):
        return ["runuser", "-u", "rltv", "--", "env", f"XDG_RUNTIME_DIR={xdg}", f"PULSE_SERVER=unix:{xdg}/pulse/native", *cmd]
    return cmd


def _run_cmd(cmd: List[str], timeout: float = 2.0, env: Optional[Dict[str, str]] = None) -> str:
    try:
        actual_cmd = _audio_cmd(cmd, env) if (env is not None and cmd and cmd[0] in ("pactl", "wpctl")) else cmd
        res = subprocess.run(actual_cmd, capture_output=True, text=True, timeout=timeout, check=False, env=env)
        if res.returncode == 0:
            return res.stdout.strip()
    except Exception:
        pass
    return ""


def _classify_sink_type(name: str, desc: str) -> str:
    combined = f"{name} {desc}".lower()
    if "hdmi" in combined or "displayport" in combined or "dp-" in combined:
        return "hdmi"
    if "bluez" in combined or "bluetooth" in combined:
        return "bluetooth"
    if "usb" in combined:
        return "usb"
    if "spdif" in combined or "iec958" in combined or "digital" in combined or "optical" in combined:
        return "digital"
    if "analog" in combined or "speaker" in combined or "headphone" in combined or "line" in combined:
        return "analog"
    return "other"


class UniversalAppAdapterManager:
    def __init__(self) -> None:
        self.running_processes: Dict[str, Dict[str, object]] = {}
        self.navigation_history: List[str] = ["rltv-launcher"]
        self.max_background_apps = 3
        self.remote_mgr = RemoteControlManager()
        self.osk_svc = SystemOnScreenKeyboardService()
        self.kodi_remote = KodiRemote()
        self.ws_clients: Set[web.WebSocketResponse] = set()
        self.state_path = self._resolve_state_path()
        self.volume_percent: int = 80
        self.muted: bool = False
        self.theme: str = "light"
        self.wallpaper_light: str = "light-silk"
        self.wallpaper_dark: str = "dark-silk"
        self.navigation_sounds = True
        self.screensaver_enabled: bool = True
        self.screensaver_timeout_seconds: int = 300
        self.theme_mode: str = "manual"
        self.night_schedule_type: str = "custom"
        self.night_start_time: str = "19:00"
        self.night_end_time: str = "07:00"
        self.brightness_percent: int = 100
        self.brightness_mode: str = "auto"
        self.cec_enabled: bool = True
        self.cec_auto_power_on: bool = True
        self.cec_auto_standby: bool = True
        self.cec_volume_control: bool = True
        self.hw = TVHardwareController()
        self._pre_standby_muted: Optional[bool] = None
        self.preferred_sink: str = ""
        self.custom_bindings: Dict[str, Dict[str, str]] = {}
        self.auth_diag = AuthDiagnosticsManager()
        self.remote_access = RemoteAccessManager()
        self.ota_daemon_url = os.environ.get('RLTV_OTA_LOCAL_URL', 'http://127.0.0.1:8766')
        self._last_home_transition_ts: float = 0.0
        self._load_state()

    def _resolve_state_path(self) -> Path:
        preferred = Path("/var/lib/rltv/state.json")
        try:
            preferred.parent.mkdir(parents=True, exist_ok=True)
            if os.access(preferred.parent, os.W_OK):
                return preferred
        except Exception:
            pass
        return Path("/tmp/rltv-state.json")

    def _load_state(self) -> None:
        try:
            if self.state_path.exists():
                data = json.loads(self.state_path.read_text(encoding="utf-8"))
                if isinstance(data.get("volumePercent"), (int, float)):
                    self.volume_percent = max(0, min(100, int(round(data["volumePercent"]))))
                if isinstance(data.get("muted"), bool):
                    self.muted = data["muted"]
                if data.get("theme") in ("light", "dark"):
                    self.theme = data["theme"]
                if data.get("wallpaperLight") in VALID_LIGHT_WALLPAPERS:
                    self.wallpaper_light = data["wallpaperLight"]
                if data.get("wallpaperDark") in VALID_DARK_WALLPAPERS:
                    self.wallpaper_dark = data["wallpaperDark"]
                if isinstance(data.get("navigationSounds"), bool):
                    self.navigation_sounds = data["navigationSounds"]
                if isinstance(data.get("screensaverEnabled"), bool):
                    self.screensaver_enabled = data["screensaverEnabled"]
                if isinstance(data.get("screensaverTimeoutSeconds"), int) and data["screensaverTimeoutSeconds"] in VALID_SCREENSAVER_TIMEOUTS:
                    self.screensaver_timeout_seconds = data["screensaverTimeoutSeconds"]
                if data.get("themeMode") in ("manual", "auto"):
                    self.theme_mode = data["themeMode"]
                if data.get("nightScheduleType") in ("custom", "solar"):
                    self.night_schedule_type = data["nightScheduleType"]
                if isinstance(data.get("nightStartTime"), str) and ":" in data["nightStartTime"]:
                    self.night_start_time = data["nightStartTime"]
                if isinstance(data.get("nightEndTime"), str) and ":" in data["nightEndTime"]:
                    self.night_end_time = data["nightEndTime"]
                if isinstance(data.get("brightnessPercent"), (int, float)):
                    self.brightness_percent = max(20, min(100, int(round(data["brightnessPercent"]))))
                if data.get("brightnessMode") in ("auto", "software"):
                    self.brightness_mode = data["brightnessMode"]
                for attr, key in (
                    ("cec_enabled", "cecEnabled"),
                    ("cec_auto_power_on", "cecAutoPowerOn"),
                    ("cec_auto_standby", "cecAutoStandby"),
                    ("cec_volume_control", "cecVolumeControl"),
                ):
                    if isinstance(data.get(key), bool):
                        setattr(self, attr, data[key])
                if isinstance(data.get("preferredSink"), str):
                    self.preferred_sink = data["preferredSink"]
                if isinstance(data.get("customBindings"), dict):
                    self.custom_bindings = data["customBindings"]
        except Exception:
            pass

    def _save_state(self) -> None:
        try:
            atomic_write_json(
                self.state_path,
                {
                    "volumePercent": self.volume_percent,
                    "muted": self.muted,
                    "theme": self.theme,
                    "wallpaperLight": self.wallpaper_light,
                    "wallpaperDark": self.wallpaper_dark,
                    "navigationSounds": self.navigation_sounds,
                    "screensaverEnabled": self.screensaver_enabled,
                    "screensaverTimeoutSeconds": self.screensaver_timeout_seconds,
                    "themeMode": self.theme_mode,
                    "nightScheduleType": self.night_schedule_type,
                    "nightStartTime": self.night_start_time,
                    "nightEndTime": self.night_end_time,
                    "brightnessPercent": self.brightness_percent,
                    "brightnessMode": self.brightness_mode,
                    "cecEnabled": self.cec_enabled,
                    "cecAutoPowerOn": self.cec_auto_power_on,
                    "cecAutoStandby": self.cec_auto_standby,
                    "cecVolumeControl": self.cec_volume_control,
                    "preferredSink": self.preferred_sink,
                    "customBindings": self.custom_bindings,
                },
            )
        except Exception:
            pass

    def send_display_event(self, event: dict, *, panel_only=False) -> bool:
        """Local, nonblocking delivery. A missing overlay leaves legacy routes usable."""
        if self.get_active_supervised_app() == "launcher":
            return False
        path = DISPLAY_RUN / ("control-keys.sock" if panel_only else "display-events.sock")
        try:
            with socket.socket(socket.AF_UNIX, socket.SOCK_DGRAM) as client:
                client.setblocking(False)
                client.sendto(json.dumps(event).encode(), str(path))
            return True
        except OSError:
            return False

    def display_key(self, action: str) -> bool:
        if action in ("MENU", "LONG_PRESS_OK"):
            return self.send_display_event({"action": "MENU"})
        if action in ("LEFT", "RIGHT", "UP", "DOWN", "BACK", "OK"):
            return self.send_display_event({"action": action}, panel_only=True)
        return False

    async def broadcast(self, message: Dict[str, object]) -> bool:
        composited = message.get("type") == "VOLUME_OSD" and self.send_display_event(message)
        if composited:
            message = {**message, "composited": True}
        if message.get("type") == "TV_POWER_STATE" and message.get("isStandby"):
            self.send_display_event({"action": "CLOSE"})
        dead: List[web.WebSocketResponse] = []
        raw = json.dumps(message)
        for ws in list(self.ws_clients):
            try:
                await ws.send_str(raw)
            except Exception:
                dead.append(ws)
        for ws in dead:
            self.ws_clients.discard(ws)
        return composited

    async def route_native_remote(self, action: str, *, phone_input=None) -> Optional[bool]:
        if self.display_key(action):
            return True
        active = self.get_active_supervised_app()
        if active == "mirror":
            if action == "BACK":
                return self.request_supervisor_switch("launcher", reason="HOME_TRANSITION")
            if action in ("LEFT", "RIGHT", "UP", "DOWN", "OK"):
                try:
                    with socket.socket(socket.AF_UNIX, socket.SOCK_DGRAM) as client:
                        client.setblocking(False)
                        client.sendto(action.encode("ascii"), str(DISPLAY_RUN / "mirror.sock"))
                except OSError:
                    return False
            return True
        if phone_input is not None:
            sent = await phone_input.navigate(active, action)
            if sent is not None:
                return sent
        kodi = ("kodi", "native:kodi", "jellyfin")
        if active not in kodi:
            return None
        if action in ("MENU", "LONG_PRESS_OK"):
            return self.request_supervisor_switch("launcher", query="/?controls=1", reason="REMOTE_MENU")
        return await asyncio.to_thread(
            self.kodi_remote.send, action, lambda: self.get_active_supervised_app() in kodi
        )

    def is_supervisor_active(self) -> Optional[int]:
        pid_file = Path("/run/rltv/supervisor.pid")
        if not pid_file.exists():
            return None
        try:
            pid = int(pid_file.read_text(encoding="utf-8").strip())
            os.kill(pid, 0)
            return pid
        except Exception:
            return None

    def get_active_supervised_app(self) -> str:
        active_file = Path("/run/rltv/active-app")
        if active_file.exists():
            try:
                val = active_file.read_text(encoding="utf-8").strip()
                if val:
                    return val
            except Exception:
                pass
        for app_id, rec in self.running_processes.items():
            if rec.get("state") == "foreground":
                return "prime-video" if app_id == "primevideo" else app_id
        return "launcher"

    def request_supervisor_switch(self, app_id: str, query: str = "", reason: str = "APP_SWITCH") -> bool:
        sup_pid = self.is_supervisor_active()
        if sup_pid is None:
            return False
        try:
            target = Path("/run/rltv/switch-target")
            tmp = target.with_suffix(".tmp")
            payload = f"{app_id}|{query}|{reason}"
            tmp.write_text(payload, encoding="utf-8")
            try:
                os.chmod(tmp, 0o664)
            except Exception:
                pass
            os.replace(tmp, target)
            os.kill(sup_pid, signal.SIGUSR1)
            return True
        except Exception as exc:
            logger.warning("Supervisor switch signal failed for %s (reason=%s): %s", app_id, reason, exc)
            return False

    def handle_home_transition(self, source: str = "remote", raw_key: str = "") -> Dict[str, object]:
        now = time.monotonic()
        active_service = self.get_active_supervised_app()
        profile_dir = str(self.auth_diag.profiles_root / active_service)
        sup_pid = self.is_supervisor_active()

        # Debounce simultaneous evdev + browser-extension + press-and-hold HOME events
        if (now - self._last_home_transition_ts) < 3.0:
            logger.info(
                "HOME_EVENT_DEDUPLICATED source=%s key=%s active_service=%s profile=%s",
                source, raw_key, active_service, profile_dir,
            )
            return {
                "ok": True,
                "appId": "launcher",
                "activeService": active_service,
                "deduplicated": True,
                "supervised": sup_pid is not None,
                "message": "Duplicate HOME event suppressed",
            }
        self._last_home_transition_ts = now

        msg_recv = f"HOME_EVENT_RECEIVED source={source} key={raw_key} active_service={active_service} profile={profile_dir}"
        logger.info("%s", msg_recv)
        self.auth_diag.record_event("HOME", active_service, msg_recv)

        if active_service == "launcher":
            self.navigation_history = ["rltv-launcher"]
            return {
                "ok": True,
                "appId": "launcher",
                "activeService": "launcher",
                "supervised": sup_pid is not None,
                "alreadyOnLauncher": True,
                "navigateUrl": "http://127.0.0.1:8765",
                "message": "Already on RL TV Launcher (preserved without restart)",
            }

        msg_start = f"HOME_TRANSITION_STARTED active_service={active_service} profile={profile_dir} reason=HOME_TRANSITION"
        logger.info("%s", msg_start)
        self.auth_diag.record_event("HOME", active_service, msg_start)

        supervised = self.request_supervisor_switch("launcher", query="", reason="HOME_TRANSITION")
        self.navigation_history = ["rltv-launcher"]
        return {
            "ok": True,
            "appId": "launcher",
            "name": "RL TV Launcher",
            "activeService": active_service,
            "supervised": supervised,
            "navigateUrl": "http://127.0.0.1:8765",
            "navigationStack": list(self.navigation_history),
            "message": f"Controlled HOME transition from {active_service} (profile preserved)",
        }

    def restart_app_gracefully(self, app_id: str) -> Dict[str, object]:
        slug = "prime-video" if app_id == "primevideo" else app_id
        self.auth_diag.record_event("RESTART", slug, f"User requested graceful restart of {app_id} (reason=USER_RESTART)")
        switched = self.request_supervisor_switch(app_id, reason="USER_RESTART")
        if not switched:
            flusher = Path("/usr/local/sbin/rltv-graceful-browser-stop")
            if flusher.exists():
                subprocess.run([str(flusher), slug, "USER_RESTART"], check=False, timeout=15)
        return {
            "ok": True,
            "appId": app_id,
            "supervised": switched,
            "message": f"Gracefully restarted {app_id} (profile preserved)."
        }

    def launch_app(self, app_id: str, spawn_real_process: bool = False, query: str = "") -> Dict[str, object]:
        if app_id == "launcher":
            if spawn_real_process and not query:
                return self.handle_home_transition(source="api_launch", raw_key="launcher")
            supervised = self.request_supervisor_switch("launcher", query=query, reason="HOME_TRANSITION") if spawn_real_process else False
            self.navigation_history = ["rltv-launcher"]
            return {
                "ok": True,
                "appId": "launcher",
                "name": "RL TV Launcher",
                "supervised": supervised,
                "navigateUrl": f"http://127.0.0.1:8765{query}",
                "navigationStack": list(self.navigation_history),
                "message": "Switched to RL TV Launcher",
            }
        meta = APP_REGISTRY.get(app_id)
        if not meta:
            return {"ok": False, "message": f"Unknown application ID: {app_id}"}

        if len(self.running_processes) >= self.max_background_apps and app_id not in self.running_processes:
            oldest_app_id = next(iter(self.running_processes))
            self.close_app(oldest_app_id)

        pid = 0
        proc_obj = None
        if spawn_real_process and not self.is_supervisor_active() and (os.environ.get("WAYLAND_DISPLAY") or os.path.exists("/tmp/rltv-runtime-0/wayland-0")):
            try:
                if app_id == "kodi" and shutil.which("kodi"):
                    env = dict(os.environ, WAYLAND_DISPLAY=os.environ.get("WAYLAND_DISPLAY", "wayland-0"), XDG_RUNTIME_DIR=os.environ.get("XDG_RUNTIME_DIR", "/tmp/rltv-runtime-0"))
                    proc_obj = subprocess.Popen(["/usr/bin/kodi", "--standalone"], env=env)
                    pid = proc_obj.pid
            except Exception as exc:
                logger.warning("Process spawn fallback for %s: %s", app_id, exc)

        if pid == 0:
            pid = os.getpid()

        for entry in self.running_processes.values():
            entry["state"] = "suspended"

        v11 = getattr(self, "v11", None)
        if v11 and app_id != "launcher":
            try:
                v11["streaming"].record_app_launch(app_id)
                v11["search_wl"].record_activity("app", app_id, meta["name"], "App", meta.get("url", ""))
            except Exception:
                pass

        record = {
            "appId": app_id,
            "name": meta["name"],
            "pid": pid,
            "mode": meta["mode"],
            "startedAt": time.strftime("%H:%M:%S"),
            "state": "foreground",
            "_proc": proc_obj
        }
        self.running_processes[app_id] = record
        if not self.navigation_history or self.navigation_history[-1] != app_id:
            self.navigation_history.append(app_id)

        supervised = False
        if spawn_real_process:
            slug = "prime-video" if app_id == "primevideo" else app_id
            token = slug.upper().replace("-", "_")
            pdir = str(self.auth_diag.profiles_root / slug)
            msg_rel = f"{token}_RELAUNCH_REQUESTED service={slug} profile={pdir} reason=APP_LAUNCH"
            logger.info("%s", msg_rel)
            self.auth_diag.record_event("LAUNCH", slug, msg_rel)
            supervised = self.request_supervisor_switch(app_id, query=query, reason="APP_LAUNCH")

        return {
            "ok": True,
            "appId": app_id,
            "name": meta["name"],
            "pid": pid,
            "mode": meta["mode"],
            "supervised": supervised,
            "navigateUrl": meta.get("url", "http://127.0.0.1:8765"),
            "navigationStack": list(self.navigation_history),
            "message": f"Launched {meta.get('name', '')} ({meta.get('mode', '')})"
        }

    def close_app(self, app_id: str) -> Dict[str, object]:
        rec = self.running_processes.pop(app_id, None)
        if rec and rec.get("_proc"):
            proc = rec["_proc"]
            try:
                proc.terminate()
            except Exception:
                pass
        self.navigation_history = [x for x in self.navigation_history if x != app_id]
        if not self.navigation_history:
            self.navigation_history = ["rltv-launcher"]
        return {
            "ok": True,
            "closedAppId": app_id,
            "activeApp": self.navigation_history[-1]
        }

    def list_running_apps(self) -> List[Dict[str, object]]:
        return [{k: v for k, v in rec.items() if not k.startswith("_")} for rec in self.running_processes.values()]

    # ------------------------------------------------------------------
    # Live Audio Volume & Output Sink Management (0-100%, Zero Dummy Data)
    # ------------------------------------------------------------------
    def list_audio_sinks(self) -> List[Dict[str, object]]:
        env = _audio_env()
        sinks: List[Dict[str, object]] = []

        # 1. Preferred: PipeWire-Pulse / PulseAudio JSON sinks via pactl
        if shutil.which("pactl"):
            default_sink = _run_cmd(["pactl", "get-default-sink"], timeout=2.0, env=env)
            raw_json = _run_cmd(["pactl", "-f", "json", "list", "sinks"], timeout=2.5, env=env)
            if raw_json:
                try:
                    parsed = json.loads(raw_json)
                    for item in parsed:
                        name = str(item.get("name") or "")
                        desc = str(item.get("description") or name).strip()
                        if not name:
                            continue
                        # Skip pure dummy auto_null if real hardware sinks exist
                        sinks.append({
                            "id": name,
                            "name": name,
                            "description": desc,
                            "active": (name == default_sink) if default_sink else (len(sinks) == 0),
                            "type": _classify_sink_type(name, desc),
                        })
                except Exception:
                    sinks = []

            # Text fallback for older pactl
            if not sinks:
                short_out = _run_cmd(["pactl", "list", "short", "sinks"], timeout=2.0, env=env)
                for line in short_out.splitlines():
                    parts = line.split("\t")
                    if len(parts) >= 2:
                        name = parts[1].strip()
                        desc = name.replace("alsa_output.", "").replace(".", " ").replace("_", " ").strip()
                        sinks.append({
                            "id": name,
                            "name": name,
                            "description": desc or name,
                            "active": (name == default_sink) if default_sink else (len(sinks) == 0),
                            "type": _classify_sink_type(name, desc),
                        })

            if len(sinks) > 1:
                non_null = [s for s in sinks if "auto_null" not in str(s["name"])]
                if non_null:
                    sinks = non_null
            if sinks:
                return sinks

        # 2. Secondary: WirePlumber wpctl status Audio -> Sinks
        if shutil.which("wpctl"):
            status_out = _run_cmd(["wpctl", "status"], timeout=2.5, env=env)
            in_audio = False
            in_sinks = False
            for line in status_out.splitlines():
                if line.startswith("Audio"):
                    in_audio = True
                    continue
                if in_audio and line and not line[0].isspace() and not line.startswith("├") and not line.startswith("└") and not line.startswith("│"):
                    in_audio = False
                    in_sinks = False
                if in_audio and "Sinks:" in line:
                    in_sinks = True
                    continue
                if in_sinks:
                    if "Sources:" in line or "Filters:" in line or "Streams:" in line or line.strip() == "│":
                        in_sinks = False
                        continue
                    m = re.search(r"(\*)?\s*(\d+)\.\s+(.+?)(?:\s+\[vol:[^\]]+\])?$", line)
                    if m:
                        is_active = bool(m.group(1))
                        sid = m.group(2).strip()
                        desc = m.group(3).strip()
                        sinks.append({
                            "id": f"wp:{sid}",
                            "name": f"wp:{sid}",
                            "description": desc,
                            "active": is_active,
                            "type": _classify_sink_type(sid, desc),
                        })
            if sinks:
                return sinks

        # 3. Tertiary: ALSA playback hardware cards via aplay -l
        if shutil.which("aplay"):
            aplay_out = _run_cmd(["aplay", "-l"], timeout=2.0)
            for line in aplay_out.splitlines():
                m = re.match(r"^card\s+(\d+):\s+([^,]+),\s+device\s+(\d+):\s+(.+)$", line.strip())
                if m:
                    card, card_name, dev, dev_desc = m.groups()
                    sid = f"alsa:hw:{card},{dev}"
                    desc = f"{card_name.strip()} — {dev_desc.strip()}"
                    active = (self.preferred_sink == sid) or (not self.preferred_sink and len(sinks) == 0)
                    sinks.append({
                        "id": sid,
                        "name": sid,
                        "description": desc,
                        "active": active,
                        "type": _classify_sink_type(card_name, dev_desc),
                    })
        return sinks

    def get_active_sink_description(self) -> str:
        sinks = self.list_audio_sinks()
        for s in sinks:
            if s.get("active"):
                return str(s.get("description") or s.get("name") or "")
        return str(sinks[0]["description"]) if sinks else ""

    def audio_profiles(self):
        if not shutil.which("pactl"):
            return []
        env = _audio_env()
        return audio_profiles.read_profiles(lambda args: _run_cmd(args, env=env))

    def list_audio_outputs(self):
        return audio_profiles.choices(self.list_audio_sinks(), self.audio_profiles())

    def set_audio_sink(self, sink_id: str) -> Dict[str, object]:
        live = self.list_audio_sinks()
        if any(s["id"] == sink_id for s in live):
            result = self._select_live_sink(sink_id)
        else:
            env = _audio_env()
            def execute(*args):
                try:
                    return subprocess.run(_audio_cmd(["pactl", *args], env), env=env, capture_output=True,
                                          timeout=2.5, check=False).returncode == 0
                except (OSError, subprocess.TimeoutExpired):
                    return False
            previous = next((s["id"] for s in live if s.get("active")), "")
            result = audio_profiles.switch_profile(sink_id, self.audio_profiles(), previous, execute,
                                                   self.list_audio_sinks, self._select_live_sink)
        result["sinks"] = self.list_audio_outputs()
        return result

    def _select_live_sink(self, sink_id: str) -> Dict[str, object]:
        sink_id = (sink_id or "").strip()
        if not sink_id:
            return {"ok": False, "message": "No audio output specified."}
        env = _audio_env()
        ok = False

        if sink_id.startswith("wp:") and shutil.which("wpctl"):
            res = subprocess.run(_audio_cmd(["wpctl", "set-default", sink_id[3:]], env), capture_output=True, text=True, timeout=2.5, env=env, check=False)
            ok = res.returncode == 0
        elif sink_id.startswith("alsa:"):
            ok = True
        elif shutil.which("pactl"):
            res = subprocess.run(_audio_cmd(["pactl", "set-default-sink", sink_id], env), capture_output=True, text=True, timeout=2.5, env=env, check=False)
            if res.returncode == 0:
                ok = True
                # Move active audio streams immediately to the newly selected output
                inputs_out = _run_cmd(["pactl", "list", "short", "sink-inputs"], timeout=2.0, env=env)
                for line in inputs_out.splitlines():
                    parts = line.split("\t")
                    if parts and parts[0].strip().isdigit():
                        subprocess.run(_audio_cmd(["pactl", "move-sink-input", parts[0].strip(), sink_id], env), capture_output=True, timeout=1.5, env=env, check=False)
            elif shutil.which("wpctl") and sink_id.isdigit():
                res2 = subprocess.run(_audio_cmd(["wpctl", "set-default", sink_id], env), capture_output=True, text=True, timeout=2.5, env=env, check=False)
                ok = res2.returncode == 0

        if ok:
            self.preferred_sink = sink_id
            self._save_state()
            # Re-apply current volume to the newly selected sink so volume stays consistent
            self._apply_volume_to_system(self.volume_percent, self.muted)

        sinks = self.list_audio_sinks()
        active_desc = self.get_active_sink_description() or sink_id
        return {
            "ok": ok,
            "sinkId": sink_id,
            "activeSink": active_desc,
            "sinks": sinks,
            "volumePercent": self.volume_percent,
            "muted": self.muted,
            "message": f"Audio output switched to {active_desc}" if ok else f"Could not switch audio output to {sink_id}",
        }

    def _read_live_system_volume(self) -> Optional[Dict[str, object]]:
        env = _audio_env()

        if shutil.which("pactl"):
            vout = _run_cmd(["pactl", "get-sink-volume", "@DEFAULT_SINK@"], timeout=1.5, env=env)
            mout = _run_cmd(["pactl", "get-sink-mute", "@DEFAULT_SINK@"], timeout=1.5, env=env)
            m = re.search(r"(\d+)%", vout)
            if m:
                vol = max(0, min(100, int(m.group(1))))
                is_muted = "yes" in mout.lower()
                return {"volume": vol, "muted": is_muted}

        if shutil.which("wpctl"):
            vout = _run_cmd(["wpctl", "get-volume", "@DEFAULT_AUDIO_SINK@"], timeout=1.5, env=env)
            if "Volume:" in vout:
                try:
                    vol = max(0, min(100, int(round(float(vout.split()[1]) * 100))))
                    is_muted = "[MUTED]" in vout
                    return {"volume": vol, "muted": is_muted}
                except Exception:
                    pass

        return None

    def _apply_volume_to_system(self, volume: int, muted: bool) -> None:
        env = _audio_env()
        clamped = max(0, min(100, int(volume)))
        applied = False

        if shutil.which("pactl"):
            r1 = subprocess.run(_audio_cmd(["pactl", "set-sink-volume", "@DEFAULT_SINK@", f"{clamped}%"], env), capture_output=True, timeout=1.5, env=env, check=False)
            r2 = subprocess.run(_audio_cmd(["pactl", "set-sink-mute", "@DEFAULT_SINK@", "1" if muted else "0"], env), capture_output=True, timeout=1.5, env=env, check=False)
            if r1.returncode == 0 or r2.returncode == 0:
                applied = True

        if not applied and shutil.which("wpctl"):
            subprocess.run(_audio_cmd(["wpctl", "set-volume", "--limit", "1.0", "@DEFAULT_AUDIO_SINK@", f"{clamped}%"], env), capture_output=True, timeout=1.5, env=env, check=False)
            subprocess.run(_audio_cmd(["wpctl", "set-mute", "@DEFAULT_AUDIO_SINK@", "1" if muted else "0"], env), capture_output=True, timeout=1.5, env=env, check=False)

        if shutil.which("amixer"):
            subprocess.run(["amixer", "-q", "sset", "Master", f"{clamped}%", "mute" if muted else "unmute"], capture_output=True, timeout=1.5, check=False)

    def set_audio_volume(
        self,
        volume: Optional[int] = None,
        muted: Optional[bool] = None,
        delta: Optional[int] = None,
        toggle_mute: bool = False,
    ) -> Dict[str, object]:
        live = self._read_live_system_volume()
        current_vol = int(live["volume"]) if live is not None else self.volume_percent
        current_muted = bool(live["muted"]) if live is not None else self.muted

        new_vol = current_vol
        new_muted = current_muted

        if delta is not None:
            new_vol = max(0, min(100, current_vol + int(delta)))
            if new_vol > 0 and int(delta) > 0:
                new_muted = False
        if volume is not None:
            new_vol = max(0, min(100, int(round(volume))))
            if new_vol > 0 and muted is None:
                new_muted = False
        if toggle_mute:
            new_muted = not current_muted
        elif muted is not None:
            new_muted = bool(muted)

        self.volume_percent = new_vol
        self.muted = new_muted
        self._apply_volume_to_system(new_vol, new_muted)
        if self.cec_enabled and self.cec_volume_control and self.hw.detect_cec_adapters():
            try:
                if toggle_mute:
                    self.hw.cec_tv_volume("mute")
                elif delta is not None and delta > 0:
                    self.hw.cec_tv_volume("up")
                elif delta is not None and delta < 0:
                    self.hw.cec_tv_volume("down")
            except Exception:
                pass
        self._save_state()

        sink_desc = self.get_active_sink_description()
        return {
            "ok": True,
            "volumePercent": self.volume_percent,
            "muted": self.muted,
            "activeAudioSink": sink_desc,
            "theme": self.theme,
        }

    def set_theme(self, theme: str) -> Dict[str, object]:
        if theme in ("light", "dark"):
            self.theme = theme
            self._save_state()
        return {"ok": True, "theme": self.theme}

    def apply_auto_night_schedule(self, now=None) -> Tuple[bool, Dict[str, object]]:
        sched = evaluate_night_schedule(
            schedule_type=self.night_schedule_type,
            start_time=self.night_start_time,
            end_time=self.night_end_time,
            now=now,
        )
        changed = False
        if self.theme_mode == "auto":
            target_theme = str(sched["resolvedTheme"])
            if target_theme != self.theme:
                self.theme = target_theme
                self._save_state()
                changed = True
        return changed, sched

    def set_brightness(
        self,
        percent: Optional[int] = None,
        delta: Optional[int] = None,
        mode: Optional[str] = None,
    ) -> Dict[str, object]:
        if mode in ("auto", "software"):
            self.brightness_mode = mode
        if delta is not None:
            new_val = self.brightness_percent + int(delta)
        elif percent is not None:
            new_val = int(round(percent))
        else:
            new_val = self.brightness_percent
        self.brightness_percent = max(20, min(100, new_val))
        hw_res = self.hw.apply_hardware_brightness(self.brightness_percent, mode=self.brightness_mode)
        self._save_state()
        return {
            "ok": True,
            "brightnessPercent": self.brightness_percent,
            "mode": self.brightness_mode,
            "activeBackend": hw_res["activeBackend"],
            "hardwareApplied": hw_res["hardwareApplied"],
            "theme": self.theme,
        }

    def update_cec_settings(
        self,
        cec_enabled: Optional[bool] = None,
        cec_auto_power_on: Optional[bool] = None,
        cec_auto_standby: Optional[bool] = None,
        cec_volume_control: Optional[bool] = None,
    ) -> Dict[str, object]:
        changed = False
        if isinstance(cec_enabled, bool):
            self.cec_enabled = cec_enabled
            changed = True
        if isinstance(cec_auto_power_on, bool):
            self.cec_auto_power_on = cec_auto_power_on
            changed = True
        if isinstance(cec_auto_standby, bool):
            self.cec_auto_standby = cec_auto_standby
            changed = True
        if isinstance(cec_volume_control, bool):
            self.cec_volume_control = cec_volume_control
            changed = True
        if changed:
            self._save_state()
        return self.hw.get_cec_status(
            enabled=self.cec_enabled,
            auto_power_on=self.cec_auto_power_on,
            auto_standby=self.cec_auto_standby,
            volume_control=self.cec_volume_control,
        )

    def update_display_settings(
        self,
        theme: Optional[str] = None,
        theme_mode: Optional[str] = None,
        night_schedule_type: Optional[str] = None,
        night_start_time: Optional[str] = None,
        night_end_time: Optional[str] = None,
        wallpaper_light: Optional[str] = None,
        wallpaper_dark: Optional[str] = None,
        screensaver_enabled: Optional[bool] = None,
        screensaver_timeout_seconds: Optional[int] = None,
        brightness_percent: Optional[int] = None,
        brightness_mode: Optional[str] = None,
        navigation_sounds: Optional[bool] = None,
    ) -> Dict[str, object]:
        changed = False
        if isinstance(navigation_sounds, bool):
            self.navigation_sounds = navigation_sounds
            changed = True
        if theme_mode in ("manual", "auto"):
            self.theme_mode = theme_mode
            changed = True
        if night_schedule_type in ("custom", "solar"):
            self.night_schedule_type = night_schedule_type
            changed = True
        if isinstance(night_start_time, str) and ":" in night_start_time:
            self.night_start_time = night_start_time.strip()
            changed = True
        if isinstance(night_end_time, str) and ":" in night_end_time:
            self.night_end_time = night_end_time.strip()
            changed = True
        if theme in ("light", "dark") and self.theme_mode == "manual":
            self.theme = theme
            changed = True
        elif self.theme_mode == "auto":
            sched = evaluate_night_schedule(
                schedule_type=self.night_schedule_type,
                start_time=self.night_start_time,
                end_time=self.night_end_time,
            )
            self.theme = str(sched["resolvedTheme"])
            changed = True
        if wallpaper_light in VALID_LIGHT_WALLPAPERS:
            self.wallpaper_light = wallpaper_light
            changed = True
        if wallpaper_dark in VALID_DARK_WALLPAPERS:
            self.wallpaper_dark = wallpaper_dark
            changed = True
        if isinstance(screensaver_enabled, bool):
            self.screensaver_enabled = screensaver_enabled
            changed = True
        if isinstance(screensaver_timeout_seconds, int) and screensaver_timeout_seconds in VALID_SCREENSAVER_TIMEOUTS:
            self.screensaver_timeout_seconds = screensaver_timeout_seconds
            self.screensaver_enabled = screensaver_timeout_seconds > 0
            changed = True
        if brightness_mode in ("auto", "software"):
            self.brightness_mode = brightness_mode
            changed = True
        if isinstance(brightness_percent, (int, float)):
            self.brightness_percent = max(20, min(100, int(round(brightness_percent))))
            self.hw.apply_hardware_brightness(self.brightness_percent, mode=self.brightness_mode)
            changed = True
        if changed:
            self._save_state()
        return self.get_settings_payload()

    def get_settings_payload(self) -> Dict[str, object]:
        sched = evaluate_night_schedule(
            schedule_type=self.night_schedule_type,
            start_time=self.night_start_time,
            end_time=self.night_end_time,
        )
        return {
            "ok": True,
            "theme": self.theme,
            "themeMode": self.theme_mode,
            "nightScheduleType": self.night_schedule_type,
            "nightStartTime": self.night_start_time,
            "nightEndTime": self.night_end_time,
            "nightSchedule": sched,
            "wallpaperLight": self.wallpaper_light,
            "wallpaperDark": self.wallpaper_dark,
            "navigationSounds": self.navigation_sounds,
            "screensaverEnabled": self.screensaver_enabled,
            "screensaverTimeoutSeconds": self.screensaver_timeout_seconds,
            "themeMode": self.theme_mode,
            "nightScheduleType": self.night_schedule_type,
            "nightStartTime": self.night_start_time,
            "nightEndTime": self.night_end_time,
            "brightnessPercent": self.brightness_percent,
            "brightnessMode": self.brightness_mode,
            "cecEnabled": self.cec_enabled,
            "cecAutoPowerOn": self.cec_auto_power_on,
            "cecAutoStandby": self.cec_auto_standby,
            "cecVolumeControl": self.cec_volume_control,
            "brightnessPercent": self.brightness_percent,
            "brightnessMode": self.brightness_mode,
            "cecEnabled": self.cec_enabled,
            "cecAutoPowerOn": self.cec_auto_power_on,
            "cecAutoStandby": self.cec_auto_standby,
            "cecVolumeControl": self.cec_volume_control,
            "volumePercent": self.volume_percent,
            "muted": self.muted,
        }

    def update_custom_binding(
        self,
        key: Optional[str] = None,
        label: Optional[str] = None,
        task: Optional[str] = None,
        task_label: Optional[str] = None,
        delete_key: Optional[str] = None,
        reset: bool = False,
    ) -> Dict[str, object]:
        if reset:
            self.custom_bindings = {}
        elif delete_key:
            self.custom_bindings.pop(delete_key, None)
        elif key and task:
            self.custom_bindings[key] = {
                "key": key,
                "label": label or key,
                "task": task,
                "taskLabel": task_label or task,
            }
        self._save_state()
        return {"ok": True, "bindings": self.custom_bindings}

    def cycle_next_audio_sink(self) -> Dict[str, object]:
        sinks = self.list_audio_outputs()
        if not sinks:
            return {"ok": False, "message": "No audio outputs available"}
        active_idx = 0
        for idx, s in enumerate(sinks):
            if s.get("active"):
                active_idx = idx
                break
        next_sink = sinks[(active_idx + 1) % len(sinks)]
        return self.set_audio_sink(str(next_sink["id"]))

    def graceful_power(self, action: str) -> None:
        # Flush all Chromium per-service profiles cleanly (bounded SIGTERM wait + sync) before reboot/poweroff
        try:
            flusher = Path("/usr/local/sbin/rltv-graceful-browser-stop")
            if flusher.exists():
                subprocess.run([str(flusher), "--all"], check=False, timeout=14)
            else:
                subprocess.run(["pkill", "-TERM", "chromium"], check=False, timeout=2)
                time.sleep(2.0)
                subprocess.run(["sync"], check=False, timeout=3)
        except Exception:
            pass
        if action == "reboot":
            subprocess.Popen(["systemctl", "reboot"])
        elif action == "shutdown":
            if self.cec_enabled and self.cec_auto_standby:
                try:
                    self.hw.standby_tv()
                except Exception:
                    pass
            subprocess.Popen(["systemctl", "poweroff"])

    # ------------------------------------------------------------------
    # Live Wi-Fi & Telemetry
    # ------------------------------------------------------------------
    def scan_wifi(self) -> List[Dict[str, object]]:
        if not shutil.which("nmcli"):
            return []
        _run_cmd(["nmcli", "radio", "wifi", "on"], timeout=2.0)
        out = _run_cmd(["nmcli", "-t", "-f", "SSID,SIGNAL,SECURITY,ACTIVE", "dev", "wifi", "list", "--rescan", "auto"], timeout=8.0)
        seen: Set[str] = set()
        networks: List[Dict[str, object]] = []
        for line in out.splitlines():
            parts = line.split(":")
            if len(parts) < 4:
                continue
            ssid = parts[0].strip()
            if not ssid or ssid in seen:
                continue
            seen.add(ssid)
            try:
                signal = int(parts[1])
            except ValueError:
                signal = 0
            security = parts[2].strip() or "Open"
            connected = parts[3].strip().lower() == "yes"
            networks.append({
                "ssid": ssid,
                "signal": signal,
                "security": security,
                "connected": connected
            })
        networks.sort(key=lambda n: (not n["connected"], -int(n["signal"])))
        return networks

    def connect_wifi(self, ssid: str, password: str = "") -> Dict[str, object]:
        if not shutil.which("nmcli"):
            return {"ok": False, "message": "NetworkManager (nmcli) is not available."}
        cmd = ["nmcli", "dev", "wifi", "connect", ssid]
        if password:
            cmd.extend(["password", password])
        try:
            res = subprocess.run(cmd, capture_output=True, text=True, timeout=15.0, check=False)
            if res.returncode == 0:
                return {"ok": True, "message": f"Connected to {ssid}"}
            return {"ok": False, "message": (res.stderr or res.stdout or "Connection failed").strip()}
        except Exception as exc:
            return {"ok": False, "message": str(exc)}

    def get_telemetry(self) -> Dict[str, object]:
        cpu_pct = 0.0
        ram_used = 0
        ram_total = 0
        disk_used = 0.0
        disk_total = 0.0
        temp_c: Optional[float] = None

        if HAS_PSUTIL:
            try:
                cpu_pct = round(psutil.cpu_percent(interval=None), 1)
                vm = psutil.virtual_memory()
                ram_used = int(vm.used / (1024 * 1024))
                ram_total = int(vm.total / (1024 * 1024))
                du = psutil.disk_usage("/")
                disk_used = round(du.used / (1024 ** 3), 1)
                disk_total = round(du.total / (1024 ** 3), 1)
            except Exception:
                pass

        thermal_path = Path("/sys/class/thermal/thermal_zone0/temp")
        if thermal_path.exists():
            try:
                temp_c = round(int(thermal_path.read_text().strip()) / 1000.0, 1)
            except Exception:
                temp_c = None

        ip_addr = ""
        try:
            s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
            s.connect(("1.1.1.1", 80))
            ip_addr = s.getsockname()[0]
            s.close()
        except Exception:
            ip_addr = ""
        if not ip_addr and shutil.which("ip"):
            ip_out = _run_cmd(["ip", "-4", "-o", "addr", "show", "scope", "global"])
            for line in ip_out.splitlines():
                parts = line.split()
                if len(parts) >= 4 and "/" in parts[3]:
                    ip_addr = parts[3].split("/")[0]
                    break

        dns_list: List[str] = []
        resolv = Path("/etc/resolv.conf")
        if resolv.exists():
            for line in resolv.read_text(errors="ignore").splitlines():
                line = line.strip()
                if line.startswith("nameserver "):
                    dns_list.append(line.split()[1])

        wifi_connected = False
        wifi_ssid = ""
        eth_connected = False
        if shutil.which("nmcli"):
            dev_out = _run_cmd(["nmcli", "-t", "-f", "TYPE,STATE,CONNECTION", "dev"])
            for line in dev_out.splitlines():
                parts = line.split(":")
                if len(parts) >= 3:
                    dtype, state, conn = parts[0], parts[1], parts[2]
                    if dtype == "wifi" and state.startswith("connected"):
                        wifi_connected = True
                        wifi_ssid = conn
                    elif dtype == "ethernet" and state.startswith("connected"):
                        eth_connected = True

        if not eth_connected and ip_addr:
            eth_connected = True

        gpu_model = "Standard Linux DRM/Mesa Display"
        if shutil.which("lspci"):
            lspci_out = _run_cmd(["lspci"])
            for line in lspci_out.splitlines():
                if "VGA compatible controller:" in line or "Display controller:" in line or "3D controller:" in line:
                    gpu_model = line.split(":", 2)[-1].strip()
                    break

        live_vol = self._read_live_system_volume()
        # A probe can finish after a remote volume change. It must never
        # overwrite the state managed by the volume commands.

        sinks = self.list_audio_sinks()
        active_sink = ""
        for s in sinks:
            if s.get("active"):
                active_sink = str(s.get("description") or s.get("name") or "")
                break
        if not active_sink and sinks:
            active_sink = str(sinks[0].get("description") or "")

        remotes = self.remote_mgr.discover_remote_devices()

        return {
            "cpuPercent": cpu_pct,
            "ramUsedMb": ram_used,
            "ramTotalMb": ram_total,
            "diskUsedGb": disk_used,
            "diskTotalGb": disk_total,
            "cpuTempC": temp_c,
            "wifiConnected": wifi_connected,
            "wifiSsid": wifi_ssid,
            "ethernetConnected": eth_connected,
            "ipAddress": ip_addr,
            "dnsServer": ", ".join(dns_list),
            "gpuModel": gpu_model,
            "volumePercent": int(live_vol["volume"]) if live_vol is not None else self.volume_percent,
            "muted": bool(live_vol["muted"]) if live_vol is not None else self.muted,
            "activeAudioSink": active_sink,
            "audioSinks": sinks,
            "theme": self.theme,
            "wallpaperLight": self.wallpaper_light,
            "wallpaperDark": self.wallpaper_dark,
            "navigationSounds": self.navigation_sounds,
            "screensaverEnabled": self.screensaver_enabled,
            "screensaverTimeoutSeconds": self.screensaver_timeout_seconds,
            "uptimeSeconds": int(time.monotonic()),
            "detectedRemotes": remotes
        }


@web.middleware
async def cors_middleware(request: web.Request, handler):
    # A browser tab on the TV is also loopback. Only the actual launcher
    # origin can read or change SSH settings, even via a cross-site form.
    if request.path.startswith("/api/remote-access/"):
        if request.headers.get("Sec-Fetch-Site") not in (None, "same-origin", "none"):
            raise web.HTTPForbidden()
        if request.method != "GET" and (
                request.method != "POST" or request.content_type != "application/json" or
                request.host != "127.0.0.1:8765" or
                request.headers.get("Origin") != "http://127.0.0.1:8765" or
                request.headers.get("Sec-Fetch-Site") != "same-origin"):
            raise web.HTTPForbidden()
        return await handler(request)
    if request.method == "OPTIONS":
        resp = web.Response(status=204)
    else:
        resp = await handler(request)
    resp.headers["Access-Control-Allow-Origin"] = "*"
    resp.headers["Access-Control-Allow-Methods"] = "GET, POST, OPTIONS"
    resp.headers["Access-Control-Allow-Headers"] = "Content-Type"
    return resp


    def set_tv_power(self, action: str = "toggle") -> Dict[str, object]:
        """Toggle or set TV power (On/Standby) with automatic PipeWire audio mute/restore."""
        act = (action or "toggle").strip().lower()
        target_off = (act in ("off", "standby", "sleep")) or (act == "toggle" and self.hw.tv_power_state == "on")

        if target_off:
            if self.hw.tv_power_state != "standby":
                self._pre_standby_muted = bool(self.muted)
            if not self.muted:
                try:
                    self.set_audio_volume(muted=True)
                except Exception:
                    pass
            res = self.hw.set_tv_power("off")
            res["audioMuted"] = True
            return res

        res = self.hw.set_tv_power("on")
        if self._pre_standby_muted is False and self.muted:
            try:
                self.set_audio_volume(muted=False)
            except Exception:
                pass
        self._pre_standby_muted = None
        res["audioMuted"] = bool(self.muted)
        return res


class BackendIO:
    """Run slow device calls away from aiohttp. Share concurrent reads, never writes."""

    def __init__(self):
        self._reads = {}
        self._settings_lock = asyncio.Lock()

    async def probe(self, key, fn, *args, **kwargs):
        task = self._reads.get(key)
        if task is None:
            task = asyncio.create_task(asyncio.to_thread(fn, *args, **kwargs))
            self._reads[key] = task

            def done(finished):
                self._reads.pop(key, None)
                if not finished.cancelled():
                    finished.exception()  # The last client may already have disconnected.

            task.add_done_callback(done)
        return await asyncio.shield(task)

    async def change(self, fn, *args, **kwargs):
        # Keep volume deltas and atomic state writes ordered even if the HTTP
        # client times out while the OS command is still running.
        async def run():
            async with self._settings_lock:
                return await asyncio.to_thread(fn, *args, **kwargs)

        return await asyncio.shield(run())


def create_app() -> web.Application:
    manager = UniversalAppAdapterManager()
    manager.io = BackendIO()

    @web.middleware
    async def no_cache_middleware(request: web.Request, handler):
        resp = await handler(request)
        p = request.path
        if p == "/" or p == "/index.html" or p.startswith("/api/"):
            resp.headers["Cache-Control"] = "no-store, no-cache, must-revalidate, max-age=0"
            resp.headers["Pragma"] = "no-cache"
            resp.headers["Expires"] = "0"
        return resp

    @web.middleware
    async def loopback_guard_middleware(request: web.Request, handler):
        # Allow LAN Phone Companion ONLY on /companion and PIN-verified /api/companion/action.
        # All other OS, OTA, SSH, Home Assistant, and Settings APIs are strictly loopback-only.
        remote = (request.remote or "").strip()
        if remote not in ("", "127.0.0.1", "::1", "localhost"):
            if request.path not in ("/companion", "/api/companion/action"):
                return web.json_response({"ok": False, "message": "Forbidden: local TV access only"}, status=403)
        return await handler(request)

    app = web.Application(middlewares=[cors_middleware, loopback_guard_middleware, no_cache_middleware])
    app["manager"] = manager

    async def handle_health(_request: web.Request) -> web.Response:
        # Liveness only. Never touch DDC, CEC, audio, disk or the network here.
        return web.json_response({"ok": True})

    async def handle_telemetry(request: web.Request) -> web.Response:
        return web.json_response(await manager.io.probe("telemetry", manager.get_telemetry))

    async def handle_wifi_scan(request: web.Request) -> web.Response:
        return web.json_response({"networks": await manager.io.probe("wifi", manager.scan_wifi)})

    async def handle_wifi_connect(request: web.Request) -> web.Response:
        body = await request.json()
        return web.json_response(await asyncio.to_thread(manager.connect_wifi, body.get("ssid", ""), body.get("password", "")))

    async def handle_audio_volume(request: web.Request) -> web.Response:
        body = await request.json()
        res = await manager.io.change(manager.set_audio_volume,
            volume=body.get("volume"),
            muted=body.get("muted"),
            delta=body.get("delta"),
            toggle_mute=bool(body.get("toggleMute", False)),
        )
        composited = await manager.broadcast({
            "type": "VOLUME_OSD",
            "volumePercent": res["volumePercent"],
            "muted": res["muted"],
            "activeAudioSink": res["activeAudioSink"],
            "theme": res["theme"],
        })
        return web.json_response({**res, "composited": composited})

    async def handle_audio_sinks(request: web.Request) -> web.Response:
        sinks = await manager.io.probe("outputs", manager.list_audio_outputs)
        active = next((s for s in sinks if s.get("active")), sinks[0] if sinks else {})
        return web.json_response({
            "sinks": sinks,
            "activeAudioSink": active.get("description") or active.get("name") or "",
        })

    async def handle_audio_sink_select(request: web.Request) -> web.Response:
        body = await request.json()
        res = await manager.io.change(manager.set_audio_sink, str(body.get("sinkId", "")))
        if res.get("ok"):
            await manager.broadcast({
                "type": "VOLUME_OSD",
                "volumePercent": res["volumePercent"],
                "muted": res["muted"],
                "activeAudioSink": res["activeSink"],
                "theme": manager.theme,
            })
        return web.json_response(res)

    async def handle_get_settings(request: web.Request) -> web.Response:
        return web.json_response(manager.get_settings_payload())

    async def handle_post_settings(request: web.Request) -> web.Response:
        body = await request.json()
        prev_theme = manager.theme
        prev_brightness = manager.brightness_percent
        res = await manager.io.change(manager.update_display_settings,
            theme=str(body["theme"]) if "theme" in body else None,
            theme_mode=str(body["themeMode"]) if "themeMode" in body else None,
            night_schedule_type=str(body["nightScheduleType"]) if "nightScheduleType" in body else None,
            night_start_time=str(body["nightStartTime"]) if "nightStartTime" in body else None,
            night_end_time=str(body["nightEndTime"]) if "nightEndTime" in body else None,
            wallpaper_light=str(body["wallpaperLight"]) if "wallpaperLight" in body else None,
            wallpaper_dark=str(body["wallpaperDark"]) if "wallpaperDark" in body else None,
            navigation_sounds=body.get("navigationSounds"),
            screensaver_enabled=bool(body["screensaverEnabled"]) if "screensaverEnabled" in body else None,
            screensaver_timeout_seconds=int(body["screensaverTimeoutSeconds"]) if "screensaverTimeoutSeconds" in body else None,
            brightness_percent=int(body["brightnessPercent"]) if "brightnessPercent" in body else None,
            brightness_mode=str(body["brightnessMode"]) if "brightnessMode" in body else None,
        )
        if "theme" in body or "themeMode" in body or manager.theme != prev_theme:
            await manager.broadcast({"type": "THEME_CHANGE", "theme": manager.theme, "themeMode": manager.theme_mode})
        if manager.brightness_percent != prev_brightness or "brightnessPercent" in body or "brightnessMode" in body:
            bstat = await asyncio.to_thread(manager.hw.get_brightness_status, manager.brightness_percent, manager.brightness_mode)
            await manager.broadcast({"type": "BRIGHTNESS_OSD", **bstat, "theme": manager.theme})
        await manager.broadcast({"type": "SETTINGS_CHANGE", **res})
        return web.json_response(res)

    def read_hardware_status():
        return {
            "tvPower": manager.hw.get_tv_power_status(),
            "cec": manager.hw.get_cec_status(
                enabled=manager.cec_enabled,
                auto_power_on=manager.cec_auto_power_on,
                auto_standby=manager.cec_auto_standby,
                volume_control=manager.cec_volume_control,
            ),
            "brightness": manager.hw.get_brightness_status(manager.brightness_percent, manager.brightness_mode),
            "nightSchedule": evaluate_night_schedule(
                schedule_type=manager.night_schedule_type,
                start_time=manager.night_start_time,
                end_time=manager.night_end_time,
            ),
            "themeMode": manager.theme_mode,
        }

    async def handle_hardware_status(request: web.Request) -> web.Response:
        return web.json_response(await manager.io.probe("hardware", read_hardware_status))

    async def handle_hardware_cec(request: web.Request) -> web.Response:
        body = await request.json()
        status = await manager.io.change(manager.update_cec_settings,
            cec_enabled=body["cecEnabled"] if isinstance(body.get("cecEnabled"), bool) else None,
            cec_auto_power_on=body["cecAutoPowerOn"] if isinstance(body.get("cecAutoPowerOn"), bool) else None,
            cec_auto_standby=body["cecAutoStandby"] if isinstance(body.get("cecAutoStandby"), bool) else None,
            cec_volume_control=body["cecVolumeControl"] if isinstance(body.get("cecVolumeControl"), bool) else None,
        )
        action = str(body.get("action", "")).strip()
        cmd_res = None
        if action == "wake":
            cmd_res = await manager.io.change(manager.set_tv_power, "on")
            await manager.broadcast({"type": "TV_POWER_STATE", **cmd_res})
        elif action == "active_source":
            cmd_res = await manager.io.change(manager.hw.switch_active_source)
        elif action == "standby":
            cmd_res = await manager.io.change(manager.set_tv_power, "off")
            await manager.broadcast({"type": "TV_POWER_STATE", **cmd_res})
        elif action in ("vol_up", "vol_down", "mute"):
            cmd_res = await manager.io.change(manager.hw.cec_tv_volume, {"vol_up": "up", "vol_down": "down", "mute": "mute"}[action])
        return web.json_response({"ok": True, "cec": status, "command": cmd_res})

    async def handle_hardware_brightness(request: web.Request) -> web.Response:
        body = await request.json()
        res = await manager.io.change(manager.set_brightness,
            percent=body.get("brightnessPercent"),
            delta=body.get("delta"),
            mode=body.get("mode"),
        )
        await manager.broadcast({"type": "BRIGHTNESS_OSD", **res})
        return web.json_response(res)

    async def handle_power(request: web.Request) -> web.Response:
        body = await request.json()
        action = body.get("action", "")
        if action in ("reboot", "shutdown"):
            asyncio.get_event_loop().run_in_executor(None, manager.graceful_power, action)
            return web.json_response({"ok": True, "message": "Rebooting..." if action == "reboot" else "Shutting down..."})
        return web.json_response({"ok": False, "message": "Unknown power action"}, status=400)

    async def handle_get_bindings(request: web.Request) -> web.Response:
        return web.json_response({"bindings": manager.custom_bindings})

    async def handle_post_bindings(request: web.Request) -> web.Response:
        body = await request.json()
        res = await manager.io.change(manager.update_custom_binding,
            key=body.get("key"),
            label=body.get("label"),
            task=body.get("task"),
            task_label=body.get("taskLabel"),
            delete_key=body.get("deleteKey"),
            reset=bool(body.get("reset", False)),
        )
        await manager.broadcast({"type": "BINDINGS_UPDATED", "bindings": res["bindings"]})
        return web.json_response(res)

    async def handle_exec_task(request: web.Request) -> web.Response:
        body = await request.json()
        task = str(body.get("task", ""))
        if task.startswith("app:"):
            app_id = task[4:]
            res = manager.launch_app(app_id, spawn_real_process=True)
            if not res.get("supervised") and res.get("navigateUrl"):
                await manager.broadcast({"type": "NAVIGATE_URL", "url": res["navigateUrl"]})
            return web.json_response(res)
        if task == "system:home":
            res = manager.handle_home_transition(
                source=str(body.get("source", "remote_execute")),
                raw_key=str(body.get("key", "system:home")),
            )
            if not res.get("supervised") and not res.get("deduplicated"):
                await manager.broadcast({"type": "NAVIGATE_URL", "url": "http://127.0.0.1:8765"})
            elif res.get("alreadyOnLauncher"):
                await manager.broadcast({"type": "REMOTE_KEY", "action": "HOME", "normalizedAction": "HOME"})
            return web.json_response(res)
        if task == "system:settings":
            res = manager.launch_app("launcher", spawn_real_process=True, query="/?tab=settings")
            if not res.get("supervised"):
                await manager.broadcast({"type": "NAVIGATE_URL", "url": "http://127.0.0.1:8765/?tab=settings"})
            return web.json_response(res)
        if task == "system:toggle_theme":
            next_t = "light" if manager.theme == "dark" else "dark"
            await manager.io.change(manager.update_display_settings, theme_mode="manual", theme=next_t)
            await manager.broadcast({"type": "THEME_CHANGE", "theme": next_t, "themeMode": "manual"})
            return web.json_response({"ok": True, "theme": next_t, "themeMode": "manual"})
        if task in ("system:brightness_up", "system:brightness_down"):
            res = await manager.io.change(manager.set_brightness, delta=10 if task == "system:brightness_up" else -10)
            await manager.broadcast({"type": "BRIGHTNESS_OSD", **res})
            return web.json_response(res)
        if task in ("system:tv_power_toggle", "system:tv_power_on", "system:tv_power_off"):
            act = "toggle" if task == "system:tv_power_toggle" else ("on" if task == "system:tv_power_on" else "off")
            res = await manager.io.change(manager.set_tv_power, act)
            await manager.broadcast({"type": "TV_POWER_STATE", **res})
            return web.json_response(res)
        if task == "system:cec_wake":
            res = await manager.io.change(manager.set_tv_power, "on")
            await manager.broadcast({"type": "TV_POWER_STATE", **res})
            return web.json_response(res)
        if task == "system:cec_standby":
            res = await manager.io.change(manager.set_tv_power, "off")
            await manager.broadcast({"type": "TV_POWER_STATE", **res})
            return web.json_response(res)
        if task == "system:voice_toggle":
            await manager.broadcast({"type": "VOICE_PTT", "listening": True, "message": "Voice assistant activated"})
            return web.json_response({"ok": True, "message": "Voice assistant opened"})
        if task in ("system:vol_up", "system:vol_down", "system:mute"):
            res = await manager.io.change(manager.set_audio_volume,
                delta=5 if task == "system:vol_up" else (-5 if task == "system:vol_down" else None),
                toggle_mute=(task == "system:mute"),
            )
            await manager.broadcast({
                "type": "VOLUME_OSD",
                "volumePercent": res["volumePercent"],
                "muted": res["muted"],
                "activeAudioSink": res["activeAudioSink"],
                "theme": res["theme"],
            })
            return web.json_response(res)
        if task == "system:next_audio_sink":
            res = await manager.io.change(manager.cycle_next_audio_sink)
            if res.get("ok"):
                await manager.broadcast({
                    "type": "VOLUME_OSD",
                    "volumePercent": res["volumePercent"],
                    "muted": res["muted"],
                    "activeAudioSink": res["activeSink"],
                    "theme": manager.theme,
                })
            return web.json_response(res)
        if task == "system:reboot":
            asyncio.get_event_loop().run_in_executor(None, manager.graceful_power, "reboot")
            return web.json_response({"ok": True, "message": "Rebooting..."})
        if task == "system:shutdown":
            asyncio.get_event_loop().run_in_executor(None, manager.graceful_power, "shutdown")
            return web.json_response({"ok": True, "message": "Shutting down..."})
        return web.json_response({"ok": False, "message": f"Unknown task: {task}"})

    async def handle_launch(request: web.Request) -> web.Response:
        body = await request.json()
        app_id = str(body.get("appId", "")).strip()
        query = str(body.get("query", ""))
        spawn_real = bool(body.get("spawnRealProcess", False))
        if app_id == "launcher" and spawn_real and query == "/?controls=1" and manager.display_key("MENU"):
            return web.json_response({"ok": True, "supervised": True, "overlay": True})
        if app_id != "launcher" and app_id not in APP_REGISTRY:
            return web.json_response({"ok": False, "message": "Unknown TV app."}, status=404)
        search = str(body.get("search") or "").strip()
        if search:
            query = provider_search_url(app_id, search)
            if not query:
                return web.json_response({"ok": False, "message": "This app has no search provider."}, status=400)
        res = manager.launch_app(app_id, spawn_real_process=spawn_real, query=query)
        if spawn_real and app_id != "launcher" and res.get("ok") and not res.get("supervised"):
            if not (app_id == "kodi" and res.get("pid") != os.getpid()):
                return web.json_response({"ok": False, "message": "The app switcher is offline. Restart the TV session."}, status=503)
        await manager.broadcast({"type": "APP_LAUNCHED", "payload": res})
        return web.json_response(res)

    async def handle_auth_diagnostics(request: web.Request) -> web.Response:
        return web.json_response(await manager.io.probe("auth", manager.auth_diag.run_diagnostics))

    async def handle_auth_repair(request: web.Request) -> web.Response:
        res = await asyncio.to_thread(manager.auth_diag.repair_permissions)
        res["diagnostics"] = await manager.io.probe("auth", manager.auth_diag.run_diagnostics)
        return web.json_response(res)

    async def handle_auth_restart_app(request: web.Request) -> web.Response:
        body = await request.json()
        app_id = str(body.get("appId", "")).strip()
        if not app_id:
            return web.json_response({"ok": False, "message": "Missing appId"}, status=400)
        res = manager.restart_app_gracefully(app_id)
        return web.json_response(res)

    async def handle_auth_logs(request: web.Request) -> web.Response:
        return web.json_response(manager.auth_diag.read_troubleshooting_logs())

    async def handle_close(request: web.Request) -> web.Response:
        body = await request.json()
        app_id = body.get("appId", "")
        res = manager.close_app(app_id)
        await manager.broadcast({"type": "APP_CLOSED", "payload": res})
        return web.json_response(res)

    async def handle_running(request: web.Request) -> web.Response:
        return web.json_response({
            "running": manager.list_running_apps(),
            "navigationStack": manager.navigation_history
        })

    async def handle_remote_event(request: web.Request) -> web.Response:
        payload = await request.json()
        action = payload.get("action") or payload.get("normalizedAction")
        if action in ("TV_POWER_TOGGLE", "TV_POWER_ON", "TV_POWER_OFF"):
            act = "toggle" if action == "TV_POWER_TOGGLE" else ("on" if action == "TV_POWER_ON" else "off")
            res = await manager.io.change(manager.set_tv_power, act)
            await manager.broadcast({"type": "TV_POWER_STATE", **res})
            return web.json_response({"ok": True, "tvPowerResult": res, "broadcasted": len(manager.ws_clients)})
        if action == "SYSTEM_POWER_HOLD":
            asyncio.get_event_loop().run_in_executor(None, manager.graceful_power, "shutdown")
            return web.json_response({"ok": True, "message": "Long-press Power: shutting down TV OS..."})
        if manager.hw.tv_power_state == "standby" and action in ("HOME", "VOL_UP", "VOL_DOWN", "OK"):
            wake_res = await manager.io.change(manager.set_tv_power, "on")
            await manager.broadcast({"type": "TV_POWER_STATE", **wake_res})
        if action in ("VOL_UP", "VOL_DOWN", "MUTE"):
            vol_res = await manager.io.change(manager.set_audio_volume,
                delta=5 if action == "VOL_UP" else (-5 if action == "VOL_DOWN" else None),
                toggle_mute=(action == "MUTE"),
            )
            await manager.broadcast({
                "type": "VOLUME_OSD",
                "volumePercent": vol_res["volumePercent"],
                "muted": vol_res["muted"],
                "activeAudioSink": vol_res["activeAudioSink"],
                "theme": vol_res["theme"],
            })
        if action == "HOME":
            home_res = manager.handle_home_transition(
                source=f"evdev:{payload.get('deviceName', 'usb-remote')}",
                raw_key=str(payload.get("rawCode", "KEY_HOMEPAGE")),
            )
            if home_res.get("alreadyOnLauncher"):
                await manager.broadcast(payload)
            return web.json_response({"ok": True, "homeTransition": home_res, "broadcasted": len(manager.ws_clients)})
        if (action and action not in ("VOL_UP", "VOL_DOWN", "MUTE")
                and request.remote in ("127.0.0.1", "::1")
                and "CEC" in str(payload.get("deviceName", "")).upper()):
            handled = await manager.route_native_remote(action)
            if handled is not None:
                return web.json_response({"ok": handled, "broadcasted": 0})
        elif manager.display_key(action):
            return web.json_response({"ok": True, "broadcasted": 0})
        await manager.broadcast(payload)
        return web.json_response({"ok": True, "broadcasted": len(manager.ws_clients)})

    def local_keyboard_request(request):
        return (request.remote in ("127.0.0.1", "::1") and request.content_type == "application/json"
                and request.headers.get("Origin") in (None, "http://127.0.0.1:8765", "http://localhost:8765"))

    async def handle_osk_request(request: web.Request) -> web.Response:
        if not local_keyboard_request(request):
            raise web.HTTPForbidden()
        body = await request.json()
        try:
            y = int(1080 * float(body.get("inputYRatio", 0.3)))
        except (TypeError, ValueError, OverflowError):
            raise web.HTTPBadRequest(text="Invalid keyboard location")
        field = str(body.get("fieldType", "text"))
        res = manager.osk_svc.request_keyboard(
            label=body.get("label", "Text Input"), field_type=field,
            initial_value="" if "password" in field else body.get("initialValue", ""),
            target_app=body.get("targetApp", "rltv-launcher"), input_rect_y=y
        )
        await manager.broadcast(res)
        return web.json_response({"ok": True, **res})

    async def handle_osk_commit(request: web.Request) -> web.Response:
        if not local_keyboard_request(request):
            raise web.HTTPForbidden()
        body = await request.json()
        inject = bool(body.get("injectUinput", False))
        res = await asyncio.to_thread(
            manager.osk_svc.inject_text, str(body.get("text", "")),
            press_enter=bool(body.get("submit", False)), dry_run=not inject
        )
        # Do not echo the user's typed text to other WebSocket clients.
        report = {key: value for key, value in res.items() if key != "text"}
        if inject and report["method"] == "dom-websocket":
            report["ok"] = False
        await manager.broadcast({"type": "OSK_COMMITTED", **report})
        return web.json_response(report)

    async def handle_ws(request: web.Request) -> web.WebSocketResponse:
        ws = web.WebSocketResponse()
        await ws.prepare(request)
        manager.ws_clients.add(ws)
        try:
            async for msg in ws:
                if msg.type == web.WSMsgType.TEXT:
                    data = json.loads(msg.data)
                    if isinstance(data, dict) and data.get("type") == "LOCAL_KEYBOARD":
                        await manager.v11["presence"].set_local_keyboard(ws, data.get("active") is True)
                    else:
                        await manager.broadcast(data)
        finally:
            manager.ws_clients.discard(ws)
            # aiohttp may cancel a handler while closing the TV socket.
            await asyncio.shield(manager.v11["presence"].set_local_keyboard(ws, False))
        return ws

    app.router.add_get("/api/health", handle_health)
    app.router.add_get("/api/telemetry", handle_telemetry)
    app.router.add_get("/api/wifi/scan", handle_wifi_scan)
    app.router.add_post("/api/wifi/connect", handle_wifi_connect)
    app.router.add_post("/api/audio/volume", handle_audio_volume)
    app.router.add_get("/api/audio/sinks", handle_audio_sinks)
    app.router.add_post("/api/audio/sink", handle_audio_sink_select)
    app.router.add_get("/api/settings", handle_get_settings)
    app.router.add_post("/api/settings", handle_post_settings)
    app.router.add_get("/api/hardware/status", handle_hardware_status)
    async def handle_hardware_tv_power(request: web.Request) -> web.Response:
        body = await request.json()
        action = str(body.get("action", "toggle")).strip().lower()
        res = await manager.io.change(manager.set_tv_power, action)
        await manager.broadcast({"type": "TV_POWER_STATE", **res})
        return web.json_response(res)

    app.router.add_post("/api/hardware/cec", handle_hardware_cec)
    app.router.add_post("/api/hardware/tv-power", handle_hardware_tv_power)
    app.router.add_post("/api/hardware/brightness", handle_hardware_brightness)

    async def night_schedule_bg(app_inst: web.Application) -> None:
        async def _loop():
            while True:
                try:
                    changed, _ = await manager.io.change(manager.apply_auto_night_schedule)
                    if changed:
                        await manager.broadcast({"type": "THEME_CHANGE", "theme": manager.theme, "themeMode": manager.theme_mode})
                except Exception:
                    pass
                await asyncio.sleep(30)
        app_inst["night_schedule_task"] = asyncio.create_task(_loop())

    async def night_schedule_cleanup(app_inst: web.Application) -> None:
        t = app_inst.get("night_schedule_task")
        if t:
            t.cancel()

    app.on_startup.append(night_schedule_bg)
    app.on_cleanup.append(night_schedule_cleanup)

    async def close_remote(_app):
        await asyncio.to_thread(manager.kodi_remote.close)

    app.on_cleanup.append(close_remote)
    app.router.add_post("/api/power", handle_power)
    async def handle_last_launch_error(_request: web.Request) -> web.Response:
        err_file = Path("/run/rltv/last-launch-error.json")
        if err_file.is_file():
            try:
                data = json.loads(err_file.read_text(encoding="utf-8"))
                err_file.unlink(missing_ok=True)
                ts = float(data.get("ts", 0))
                if time.time() - ts <= 45.0 and data.get("message"):
                    return web.json_response({"ok": True, "hasError": True, **data})
            except Exception:
                pass
        return web.json_response({"ok": True, "hasError": False, "message": ""})

    app.router.add_post("/api/apps/launch", handle_launch)
    app.router.add_get("/api/apps/last-launch-error", handle_last_launch_error)
    app.router.add_post("/api/apps/close", handle_close)
    app.router.add_get("/api/apps/running", handle_running)
    app.router.add_post("/api/remote/event", handle_remote_event)
    app.router.add_get("/api/remote/bindings", handle_get_bindings)
    app.router.add_post("/api/remote/bindings", handle_post_bindings)
    app.router.add_post("/api/remote/execute", handle_exec_task)
    app.router.add_get("/api/auth/diagnostics", handle_auth_diagnostics)
    app.router.add_post("/api/auth/repair-permissions", handle_auth_repair)
    app.router.add_post("/api/auth/restart-app", handle_auth_restart_app)
    async def handle_remote_access_status(request: web.Request) -> web.Response:
        return web.json_response(await manager.io.probe("remote-access", manager.remote_access.get_status))

    async def handle_remote_access_control(request: web.Request) -> web.Response:
        body = await request.json()
        action = str(body.get("action", "")).strip().lower()
        res = await manager.io.change(manager.remote_access.control_service, action)
        return web.json_response(res)

    password_lock = asyncio.Lock()

    async def handle_ssh_password(request: web.Request) -> web.Response:
        if password_lock.locked():
            return web.json_response({"ok": False, "message": "A password change is in progress."}, status=409)
        async with password_lock:
            try:
                body = await request.json()
                if not isinstance(body, dict):
                    raise ValueError()
            except (ValueError, UnicodeError):
                return web.json_response({"ok": False, "message": "Invalid request."}, status=400)
            result = await manager.io.change(manager.remote_access.change_password,
                                             body.get("current", ""), body.get("password"), body.get("confirm"))
            return web.json_response(result)

    async def _proxy_ota(method: str, path: str, payload=None, timeout_s: float = 15.0) -> web.Response:
        url = f"{manager.ota_daemon_url}{path}"
        try:
            async with aiohttp.ClientSession(timeout=aiohttp.ClientTimeout(total=timeout_s)) as sess:
                if method == "GET":
                    async with sess.get(url) as resp:
                        data = await resp.json()
                        return web.json_response(data, status=resp.status)
                else:
                    async with sess.post(url, json=payload or {}) as resp:
                        data = await resp.json()
                        return web.json_response(data, status=resp.status)
        except Exception as exc:
            # Fallback read-only status when rltv-ota.service is offline; TV remains fully usable
            if path == "/ota/status":
                cur_ver = "1.0.0"
                vf = Path("/etc/rltv/version")
                if vf.is_file():
                    try:
                        cur_ver = vf.read_text(encoding="utf-8").strip() or "1.0.0"
                    except OSError:
                        pass
                return web.json_response({
                    "status": "failed",
                    "currentVersion": cur_ver,
                    "latestVersion": None,
                    "channel": "stable",
                    "availableChannels": ["stable", "beta", "development"],
                    "autoCheck": True,
                    "serverStatus": "offline",
                    "serverUrl": "https://rltvota.rishabhslab.in",
                    "updateAvailable": False,
                    "downloaded": False,
                    "downloadProgress": 0,
                    "installProgress": 0,
                    "releaseName": "",
                    "releaseDate": "",
                    "releaseNotes": "",
                    "rebootRequired": False,
                    "lastCheckedAt": None,
                    "lastError": f"rltv-ota.service unavailable: {exc}",
                    "history": [],
                })
            return web.json_response({"ok": False, "message": f"OTA service unavailable: {exc}"}, status=503)

    async def handle_ota_status(request: web.Request) -> web.Response:
        return await _proxy_ota("GET", "/ota/status", timeout_s=5.0)

    async def handle_ota_check(request: web.Request) -> web.Response:
        return await _proxy_ota("POST", "/ota/check", timeout_s=20.0)

    async def handle_ota_download(request: web.Request) -> web.Response:
        return await _proxy_ota("POST", "/ota/download", timeout_s=600.0)

    async def handle_ota_install(request: web.Request) -> web.Response:
        return await _proxy_ota("POST", "/ota/install", timeout_s=300.0)

    async def handle_ota_config(request: web.Request) -> web.Response:
        body = await request.json()
        return await _proxy_ota("POST", "/ota/config", payload=body, timeout_s=10.0)

    async def handle_ota_rollback(request: web.Request) -> web.Response:
        body = {}
        try:
            body = await request.json()
        except Exception:
            pass
        return await _proxy_ota("POST", "/ota/rollback", payload=body, timeout_s=180.0)

    app.router.add_get("/api/auth/logs", handle_auth_logs)
    app.router.add_get("/api/remote-access/status", handle_remote_access_status)
    app.router.add_post("/api/remote-access/password", handle_ssh_password)
    app.router.add_post("/api/remote-access/control", handle_remote_access_control)
    app.router.add_get("/api/ota/status", handle_ota_status)
    app.router.add_post("/api/ota/check", handle_ota_check)
    app.router.add_post("/api/ota/download", handle_ota_download)
    app.router.add_post("/api/ota/install", handle_ota_install)
    app.router.add_post("/api/ota/config", handle_ota_config)
    app.router.add_post("/api/ota/rollback", handle_ota_rollback)
    app.router.add_post("/api/osk/request", handle_osk_request)
    app.router.add_post("/api/osk/commit", handle_osk_commit)
    app.router.add_get("/ws", handle_ws)

    register_v11_subsystems(app, manager, APP_REGISTRY)

    dist_dir = ROOT_DIR / "launcher" / "dist"
    if dist_dir.exists():
        async def handle_index(request: web.Request) -> web.Response:
            html = (dist_dir / "index.html").read_text(encoding="utf-8")
            return web.Response(
                text=html,
                content_type="text/html",
                headers={
                    "Cache-Control": "no-store, no-cache, must-revalidate, max-age=0",
                    "Pragma": "no-cache",
                    "Expires": "0",
                },
            )

        app.router.add_get("/", handle_index)
        app.router.add_static("/", dist_dir, show_index=True)

    return app


def main() -> None:
    port = int(os.environ.get("RLTV_PORT", "8765"))
    app = create_app()
    logger.info("Starting RL TV OS Live Backend on http://127.0.0.1:%d", port)
    bind_host = os.environ.get("RLTV_BIND_HOST", "0.0.0.0")
    web.run_app(app, host=bind_host, port=port, print=None)


if __name__ == "__main__":
    main()
