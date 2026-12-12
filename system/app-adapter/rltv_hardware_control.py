#!/usr/bin/env python3
"""
RLTV OS Hardware Control & Night Mode Schedule Engine
  - HDMI-CEC control via cec-client / libcec (TV wake, active source, standby, TV volume)
  - TV Brightness control via DDC/CI (ddcutil VCP 0x10) with universal software dimmer fallback
  - Auto/Manual Night Mode scheduler supporting Custom Hours (e.g. 19:00 -> 07:00) and
    astronomical Sunset/Sunrise (NOAA solar elevation calculation, zero external API needed).
"""

import datetime
import glob
import logging
import math
import os
import re
import shutil
import subprocess
import time
import threading
from typing import Dict, List, Optional, Tuple

logger = logging.getLogger("rltv-hardware")


def _parse_hhmm(val: str, default_minutes: int) -> int:
    try:
        parts = val.strip().split(":")
        h = int(parts[0])
        m = int(parts[1]) if len(parts) > 1 else 0
        if 0 <= h <= 23 and 0 <= m <= 59:
            return h * 60 + m
    except Exception:
        pass
    return default_minutes


def _fmt_hhmm(minutes_from_midnight: int) -> str:
    m = minutes_from_midnight % (24 * 60)
    return f"{m // 60:02d}:{m % 60:02d}"


def compute_solar_times(
    dt: Optional[datetime.datetime] = None,
    latitude: Optional[float] = None,
    longitude: Optional[float] = None,
) -> Tuple[int, int]:
    """
    Compute approximate local (sunrise_minutes, sunset_minutes) from midnight using
    the NOAA simplified solar equation (accurate within ~3-5 minutes worldwide).
    Falls back to longitude derived from system UTC offset & mid-latitude (~28.6°N)
    when explicit coordinates are not configured.
    """
    now = dt or datetime.datetime.now().astimezone()
    tz_offset_hours = (now.utcoffset().total_seconds() / 3600.0) if now.utcoffset() else 0.0
    lat = latitude if latitude is not None else 28.6139
    lon = longitude if longitude is not None else (tz_offset_hours * 15.0)

    day_of_year = now.timetuple().tm_yday
    # Fractional year (radians)
    gamma = 2.0 * math.pi / 365.0 * (day_of_year - 1)
    # Equation of time (minutes)
    eqtime = 229.18 * (
        0.000075
        + 0.001868 * math.cos(gamma)
        - 0.032077 * math.sin(gamma)
        - 0.014615 * math.cos(2 * gamma)
        - 0.040849 * math.sin(2 * gamma)
    )
    # Solar declination angle (radians)
    decl = (
        0.006918
        - 0.399912 * math.cos(gamma)
        + 0.070257 * math.sin(gamma)
        - 0.006758 * math.cos(2 * gamma)
        + 0.000907 * math.sin(2 * gamma)
        - 0.002697 * math.cos(3 * gamma)
        + 0.00148 * math.sin(3 * gamma)
    )
    lat_rad = math.radians(lat)
    zenith_rad = math.radians(90.833)
    cos_ha = (math.cos(zenith_rad) / (math.cos(lat_rad) * math.cos(decl))) - (
        math.tan(lat_rad) * math.tan(decl)
    )
    if cos_ha > 1.0:
        # Polar night
        return (360, 1080)
    if cos_ha < -1.0:
        # Midnight sun
        return (360, 1080)

    ha_deg = math.degrees(math.acos(cos_ha))
    sunrise_utc = 720.0 - 4.0 * (lon + ha_deg) - eqtime
    sunset_utc = 720.0 - 4.0 * (lon - ha_deg) - eqtime

    sunrise_local = int(round(sunrise_utc + tz_offset_hours * 60.0)) % 1440
    sunset_local = int(round(sunset_utc + tz_offset_hours * 60.0)) % 1440
    return (sunrise_local, sunset_local)


def evaluate_night_schedule(
    schedule_type: str = "custom",
    start_time: str = "19:00",
    end_time: str = "07:00",
    now: Optional[datetime.datetime] = None,
    latitude: Optional[float] = None,
    longitude: Optional[float] = None,
) -> Dict[str, object]:
    """
    Evaluate whether Night Mode (Dark theme) should currently be active.
    Supports:
      - "custom": user-defined start_time (default 19:00) -> end_time (default 07:00)
      - "solar":  local sunset -> local sunrise
    """
    dt = now or datetime.datetime.now().astimezone()
    cur_min = dt.hour * 60 + dt.minute
    sunrise_min, sunset_min = compute_solar_times(dt, latitude=latitude, longitude=longitude)

    if schedule_type == "solar":
        dark_start = sunset_min
        dark_end = sunrise_min
    else:
        dark_start = _parse_hhmm(start_time, 19 * 60)
        dark_end = _parse_hhmm(end_time, 7 * 60)

    if dark_start == dark_end:
        is_night = False
    elif dark_start > dark_end:
        # Overnight window (e.g. 19:00 -> 07:00)
        is_night = (cur_min >= dark_start) or (cur_min < dark_end)
    else:
        # Same-day window (e.g. 01:00 -> 06:00)
        is_night = dark_start <= cur_min < dark_end

    return {
        "isNight": is_night,
        "resolvedTheme": "dark" if is_night else "light",
        "scheduleType": "solar" if schedule_type == "solar" else "custom",
        "activeStart": _fmt_hhmm(dark_start),
        "activeEnd": _fmt_hhmm(dark_end),
        "sunriseTime": _fmt_hhmm(sunrise_min),
        "sunsetTime": _fmt_hhmm(sunset_min),
        "currentTime": _fmt_hhmm(cur_min),
    }


class TVHardwareController:
    """Controls HDMI-CEC (wake, active source, standby, TV volume) and HDMI DDC/CI brightness."""

    def __init__(self) -> None:
        # Status reads and commands can now run on different workers. Do not
        # expose the previous adapter list while a fresh scan is in flight.
        self._ddc_lock = threading.Lock()
        self._cec_lock = threading.Lock()
        self._ddc_probe_ts: float = 0.0
        self._ddc_supported: bool = False
        self._ddc_displays: List[str] = []
        self._cec_probe_ts: float = 0.0
        self._cec_adapters: List[str] = []
        self.last_cec_action: str = ""
        self.last_cec_timestamp: str = ""
        self.tv_power_state: str = "on"
        self.last_tv_power_methods: List[str] = []
        self.last_tv_power_timestamp: str = ""
        self._cached_wayland_outputs: List[str] = []

    # ------------------------------------------------------------------
    # HDMI-CEC Detection & Commands
    # ------------------------------------------------------------------
    def _cec_client_bin(self) -> Optional[str]:
        return shutil.which("cec-client")

    def _cec_ctl_bin(self) -> Optional[str]:
        return shutil.which("cec-ctl")

    def detect_cec_adapters(self, force: bool = False) -> List[str]:
        with self._cec_lock:
            return self._detect_cec_adapters(force)

    def _detect_cec_adapters(self, force: bool = False) -> List[str]:
        now = time.monotonic()
        if not force and (now - self._cec_probe_ts) < 15.0:
            return list(self._cec_adapters)
        self._cec_probe_ts = now
        adapters: List[str] = []

        # 1. Linux kernel DRM/HDMI CEC nodes (/dev/cec*)
        for dev in sorted(glob.glob("/dev/cec*")):
            adapters.append(dev)

        # 2. libcec / Pulse-Eight USB-CEC adapters via cec-client -l
        cec_bin = self._cec_client_bin()
        if cec_bin:
            try:
                proc = subprocess.run(
                    [cec_bin, "-l"],
                    capture_output=True,
                    text=True,
                    timeout=3,
                    check=False,
                )
                for line in proc.stdout.splitlines():
                    m = re.search(r"com port:\s*(.+)", line, re.IGNORECASE)
                    if m:
                        port = m.group(1).strip()
                        if port and port not in adapters:
                            adapters.append(port)
            except Exception as exc:
                logger.debug("cec-client -l failed: %s", exc)

        self._cec_adapters = adapters
        return list(adapters)

    def get_cec_status(
        self,
        enabled: bool = True,
        auto_power_on: bool = True,
        auto_standby: bool = True,
        volume_control: bool = True,
    ) -> Dict[str, object]:
        cec_bin = self._cec_client_bin()
        adapters = self.detect_cec_adapters()
        daemon_running = False
        try:
            proc = subprocess.run(
                ["systemctl", "is-active", "rltv-cec.service"],
                capture_output=True,
                text=True,
                timeout=2,
                check=False,
            )
            daemon_running = proc.stdout.strip() == "active"
        except Exception:
            pass
        return {
            "cecInstalled": bool(cec_bin),
            "adapterDetected": len(adapters) > 0,
            "adapters": adapters,
            "daemonRunning": daemon_running,
            "enabled": enabled,
            "autoPowerOn": auto_power_on,
            "autoStandby": auto_standby,
            "volumeControl": volume_control,
            "lastAction": self.last_cec_action,
            "lastTimestamp": self.last_cec_timestamp,
        }

    def send_cec_command(self, cec_cmd: str, label: str = "") -> Dict[str, object]:
        """Send one-shot HDMI-CEC command safely via cec-client -s -d 1."""
        cec_bin = self._cec_client_bin()
        adapters = self.detect_cec_adapters()
        ts = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())
        action_name = label or cec_cmd

        if not cec_bin:
            return {
                "ok": False,
                "supported": False,
                "action": action_name,
                "message": "cec-client is not installed yet (install cec-utils).",
            }
        if not adapters:
            return {
                "ok": False,
                "supported": False,
                "action": action_name,
                "message": "No HDMI-CEC adapter detected on this hardware.",
            }

        try:
            proc = subprocess.run(
                [cec_bin, "-s", "-d", "1"],
                input=f"{cec_cmd}\n",
                capture_output=True,
                text=True,
                timeout=5,
                check=False,
            )
            self.last_cec_action = action_name
            self.last_cec_timestamp = ts
            ok = proc.returncode == 0
            return {
                "ok": ok,
                "supported": True,
                "action": action_name,
                "message": f"HDMI-CEC sent: {action_name}" if ok else f"HDMI-CEC command failed (rc={proc.returncode})",
            }
        except Exception as exc:
            logger.warning("CEC command '%s' failed: %s", cec_cmd, exc)
            return {
                "ok": False,
                "supported": True,
                "action": action_name,
                "message": f"HDMI-CEC error: {exc}",
            }

    def wake_tv_and_switch_input(self) -> Dict[str, object]:
        """Turn on TV (logical address 0) and claim Active Source over HDMI-CEC."""
        r1 = self.send_cec_command("on 0", label="Wake TV")
        if not r1.get("supported"):
            return r1
        r2 = self.send_cec_command("as", label="Wake TV & Switch Input")
        return {
            "ok": bool(r1.get("ok") or r2.get("ok")),
            "supported": True,
            "action": "Wake TV & Switch Input",
            "message": "Sent HDMI-CEC Wake TV + Active Source",
        }

    def switch_active_source(self) -> Dict[str, object]:
        return self.send_cec_command("as", label="Switch TV Input to RLTV")

    def standby_tv(self) -> Dict[str, object]:
        """Put connected HDMI TV into standby."""
        return self.send_cec_command("standby 0", label="TV Standby")

    def cec_tv_volume(self, action: str) -> Dict[str, object]:
        """
        Send HDMI-CEC Volume Up / Down / Mute to TV (or AVR).
        action: "up" | "down" | "mute"
        """
        cmd_map = {
            "up": ("volup", "TV Volume Up"),
            "down": ("voldown", "TV Volume Down"),
            "mute": ("mute", "TV Mute Toggle"),
        }
        if action not in cmd_map:
            return {"ok": False, "supported": False, "message": f"Unsupported CEC volume action: {action}"}
        cmd, lbl = cmd_map[action]
        return self.send_cec_command(cmd, label=lbl)

    # ------------------------------------------------------------------
    # TV / Display Brightness Control (DDC/CI Hardware + Software Fallback)
    # ------------------------------------------------------------------
    def _ddcutil_bin(self) -> Optional[str]:
        return shutil.which("ddcutil")

    def detect_ddc_displays(self, force: bool = False) -> Tuple[bool, List[str]]:
        with self._ddc_lock:
            return self._detect_ddc_displays(force)

    def _detect_ddc_displays(self, force: bool = False) -> Tuple[bool, List[str]]:
        now = time.monotonic()
        if not force and (now - self._ddc_probe_ts) < 30.0:
            return (self._ddc_supported, list(self._ddc_displays))
        self._ddc_probe_ts = now
        ddc_bin = self._ddcutil_bin()
        displays: List[str] = []
        if ddc_bin:
            try:
                proc = subprocess.run(
                    [ddc_bin, "detect", "--brief"],
                    capture_output=True,
                    text=True,
                    timeout=4,
                    check=False,
                )
                for line in proc.stdout.splitlines():
                    if line.strip().startswith("Display "):
                        displays.append(line.strip())
            except Exception as exc:
                logger.debug("ddcutil detect failed: %s", exc)
        self._ddc_displays = displays
        self._ddc_supported = len(displays) > 0
        return (self._ddc_supported, list(displays))

    def get_brightness_status(self, brightness_percent: int, mode: str = "auto") -> Dict[str, object]:
        hw_ok, displays = self.detect_ddc_displays()
        active_backend = "ddcutil" if (hw_ok and mode != "software") else "software"
        return {
            "brightnessPercent": max(20, min(100, int(brightness_percent))),
            "mode": mode if mode in ("auto", "software") else "auto",
            "ddcInstalled": bool(self._ddcutil_bin()),
            "hardwareSupported": hw_ok,
            "displays": displays,
            "activeBackend": active_backend,
        }

    def apply_hardware_brightness(self, brightness_percent: int, mode: str = "auto") -> Dict[str, object]:
        """
        Attempt hardware HDMI DDC/CI VCP 0x10 luminance adjustment when available.
        Always returns the effective backend so UI/extension can apply the software dimmer
        seamlessly when the TV does not expose DDC/CI over HDMI.
        """
        clamped = max(20, min(100, int(round(brightness_percent))))
        if mode == "software":
            return {
                "ok": True,
                "brightnessPercent": clamped,
                "activeBackend": "software",
                "hardwareApplied": False,
            }

        hw_ok, _ = self.detect_ddc_displays()
        ddc_bin = self._ddcutil_bin()
        if hw_ok and ddc_bin:
            try:
                proc = subprocess.run(
                    [ddc_bin, "setvcp", "10", str(clamped)],
                    capture_output=True,
                    text=True,
                    timeout=4,
                    check=False,
                )
                if proc.returncode == 0:
                    return {
                        "ok": True,
                        "brightnessPercent": clamped,
                        "activeBackend": "ddcutil",
                        "hardwareApplied": True,
                    }
            except Exception as exc:
                logger.debug("ddcutil setvcp 10 failed: %s", exc)

        return {
            "ok": True,
            "brightnessPercent": clamped,
            "activeBackend": "software",
            "hardwareApplied": False,
        }


    # ------------------------------------------------------------------
    # Universal TV Power On/Off Engine (USB Remote Ready)
    # Combines HDMI-CEC + DDC/CI VCP 0xD6 + Wayland HDMI Signal DPMS
    # ------------------------------------------------------------------
    def _wlr_randr_bin(self) -> Optional[str]:
        return shutil.which("wlr-randr")

    def _discover_wayland_env(self) -> Optional[Tuple[Dict[str, str], Optional[int], Optional[int]]]:
        candidates = sorted(
            glob.glob("/run/user/*/wayland-*") + glob.glob("/tmp/rltv-runtime-*/wayland-*")
        )
        sockets = [c for c in candidates if not c.endswith(".lock") and os.path.exists(c)]
        if not sockets:
            return None
        sock = next((s for s in sockets if os.path.basename(s) == "wayland-0"), sockets[0])
        runtime_dir = os.path.dirname(sock)
        display_name = os.path.basename(sock)
        try:
            st = os.stat(sock)
            uid, gid = st.st_uid, st.st_gid
        except Exception:
            uid, gid = None, None
        env = dict(os.environ)
        env["XDG_RUNTIME_DIR"] = runtime_dir
        env["WAYLAND_DISPLAY"] = display_name
        return (env, uid, gid)

    def _run_wlr_randr(self, args: List[str]) -> Optional[subprocess.CompletedProcess]:
        wlr = self._wlr_randr_bin()
        if not wlr:
            return None
        wl = self._discover_wayland_env()
        if not wl:
            return None
        env, uid, gid = wl
        cmd = [wlr, *args]
        try:
            kwargs = {
                "capture_output": True,
                "text": True,
                "timeout": 4,
                "check": False,
                "env": env,
            }
            if os.geteuid() == 0 and uid is not None and uid != 0:
                kwargs["user"] = uid
                if gid is not None:
                    kwargs["group"] = gid
            return subprocess.run(cmd, **kwargs)
        except Exception as exc:
            logger.debug("wlr-randr %s failed: %s", args, exc)
            return None

    def _list_physical_wayland_outputs(self) -> List[str]:
        proc = self._run_wlr_randr([])
        if not proc or proc.returncode != 0:
            return list(self._cached_wayland_outputs)
        outputs: List[str] = []
        for line in proc.stdout.splitlines():
            if not line or line.startswith(" ") or line.startswith("	"):
                continue
            name = line.split()[0].strip()
            if not name:
                continue
            # Never turn off virtual/headless VM displays (e.g., QEMU VirtIO/noVNC)
            if re.match(r"^(Virtual|HEADLESS|WL-|X11|Unknown)", name, re.IGNORECASE):
                continue
            outputs.append(name)
        if outputs:
            self._cached_wayland_outputs = list(outputs)
        return outputs or list(self._cached_wayland_outputs)

    def set_wayland_hdmi_power(self, turn_on: bool) -> Dict[str, object]:
        outputs = self._list_physical_wayland_outputs()
        if not outputs:
            return {"ok": False, "supported": False, "outputs": []}
        flag = "--on" if turn_on else "--off"
        changed: List[str] = []
        for out in outputs:
            proc = self._run_wlr_randr(["--output", out, flag])
            if proc and proc.returncode == 0:
                changed.append(out)
        return {"ok": len(changed) > 0, "supported": True, "outputs": changed}

    def set_ddc_power(self, turn_on: bool) -> Dict[str, object]:
        ddc_bin = self._ddcutil_bin()
        hw_ok, _ = self.detect_ddc_displays()
        if not ddc_bin or not hw_ok:
            return {"ok": False, "supported": False}
        # VCP 0xD6 Power Mode: 0x01 = DPM On, 0x04 = DPM Off / Standby
        vcp_val = "0x01" if turn_on else "0x04"
        try:
            proc = subprocess.run(
                [ddc_bin, "setvcp", "D6", vcp_val],
                capture_output=True,
                text=True,
                timeout=4,
                check=False,
            )
            return {"ok": proc.returncode == 0, "supported": True}
        except Exception as exc:
            logger.debug("ddcutil power %s failed: %s", vcp_val, exc)
            return {"ok": False, "supported": True}

    def get_tv_power_status(self) -> Dict[str, object]:
        cec_adapters = self.detect_cec_adapters()
        ddc_ok, _ = self.detect_ddc_displays()
        wl_outputs = self._list_physical_wayland_outputs()
        return {
            "tvPower": self.tv_power_state,
            "isStandby": self.tv_power_state == "standby",
            "cecAvailable": bool(self._cec_client_bin() and cec_adapters),
            "ddcAvailable": bool(ddc_ok),
            "hdmiSignalControlAvailable": len(wl_outputs) > 0,
            "hdmiOutputs": wl_outputs,
            "lastMethodsUsed": list(self.last_tv_power_methods),
            "lastTimestamp": self.last_tv_power_timestamp,
        }

    def set_tv_power(self, action: str = "toggle") -> Dict[str, object]:
        """
        Turn the connected TV ON or OFF (Standby) without shutting down the PC.
        Uses every supported hardware path in clean priority order:
          OFF: HDMI-CEC Standby -> DDC/CI VCP 0xD6 Standby -> Wayland HDMI signal off -> Standby overlay
          ON:  Wayland HDMI signal on -> DDC/CI VCP 0xD6 On -> HDMI-CEC Wake + Active Source
        """
        act = (action or "toggle").strip().lower()
        if act == "toggle":
            turn_on = self.tv_power_state != "on"
        elif act in ("on", "wake"):
            turn_on = True
        elif act in ("off", "standby", "sleep"):
            turn_on = False
        else:
            return {"ok": False, "tvPower": self.tv_power_state, "message": f"Unknown TV power action: {action}"}

        methods_used: List[str] = []
        if turn_on:
            wl_res = self.set_wayland_hdmi_power(True)
            if wl_res.get("ok"):
                methods_used.append("hdmi_signal")
            ddc_res = self.set_ddc_power(True)
            if ddc_res.get("ok"):
                methods_used.append("ddc_ci")
            cec_res = self.wake_tv_and_switch_input()
            if cec_res.get("ok"):
                methods_used.append("hdmi_cec")
            self.tv_power_state = "on"
            if not methods_used:
                methods_used.append("standby_overlay")
            msg = f"TV turned ON ({', '.join(methods_used)})"
        else:
            cec_res = self.standby_tv()
            if cec_res.get("ok"):
                methods_used.append("hdmi_cec")
            ddc_res = self.set_ddc_power(False)
            if ddc_res.get("ok"):
                methods_used.append("ddc_ci")
            wl_res = self.set_wayland_hdmi_power(False)
            if wl_res.get("ok"):
                methods_used.append("hdmi_signal")
            self.tv_power_state = "standby"
            methods_used.append("standby_overlay")
            msg = f"TV turned OFF ({', '.join(methods_used)})"

        self.last_tv_power_methods = methods_used
        self.last_tv_power_timestamp = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())
        logger.info("TV_POWER_CHANGED state=%s methods=%s", self.tv_power_state, methods_used)
        return {
            "ok": True,
            "supported": True,
            "tvPower": self.tv_power_state,
            "isStandby": self.tv_power_state == "standby",
            "methodsUsed": methods_used,
            "message": msg,
        }
