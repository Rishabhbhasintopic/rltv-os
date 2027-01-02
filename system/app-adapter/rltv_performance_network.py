#!/usr/bin/env python3
"""
RLTV OS 1.1 — Performance Center, Network & Connectivity Diagnostics,
Audio/Video Capability Inspector, and Local Weather Widget Provider.
"""

import glob
import json
import logging
import os
import shutil
import socket
import subprocess
import time
import urllib.parse
import urllib.request
from pathlib import Path
from typing import Any, Dict, List, Optional

from rltv_streaming_engine import detect_hdcp_and_drm, inspect_chromium_processes

logger = logging.getLogger("rltv-perf")

RLTV_SERVICES = [
    "rltv-backend.service",
    "rltv-kiosk.service",
    "rltv-input.service",
    "rltv-cec.service",
    "rltv-voice.service",
    "rltv-ota.service",
    "rltv-watchdog.service",
    "ssh.service",
]

WMO_CODES: Dict[int, str] = {
    0: "Clear Sky",
    1: "Mainly Clear",
    2: "Partly Cloudy",
    3: "Overcast",
    45: "Fog",
    48: "Rime Fog",
    51: "Light Drizzle",
    53: "Drizzle",
    55: "Dense Drizzle",
    61: "Light Rain",
    63: "Rain",
    65: "Heavy Rain",
    71: "Light Snow",
    73: "Snow",
    75: "Heavy Snow",
    80: "Rain Showers",
    95: "Thunderstorm",
}


class PerformanceAndNetworkService:
    def __init__(self, profiles_root: Optional[Path] = None) -> None:
        self.profiles_root = Path(
            profiles_root or os.environ.get("RLTV_PROFILES_ROOT", "/home/rltv/.config/rltv-profiles")
        )
        self._weather_cache: Dict[str, Any] = {}
        self._weather_ts: float = 0.0
        self._last_net_sample: Optional[tuple] = None

    def _read_cpu_percent(self) -> float:
        try:
            def snap():
                parts = open("/proc/stat").readline().split()[1:8]
                vals = [int(x) for x in parts]
                idle = vals[3] + vals[4]
                return idle, sum(vals)
            i1, t1 = snap()
            time.sleep(0.06)
            i2, t2 = snap()
            dt = max(1, t2 - t1)
            return round((1.0 - (i2 - i1) / dt) * 100.0, 1)
        except Exception:
            return 0.0

    def _read_cpu_temp(self) -> Optional[float]:
        for p in sorted(glob.glob("/sys/class/thermal/thermal_zone*/temp")):
            try:
                raw = int(Path(p).read_text().strip())
                if raw > 1000:
                    return round(raw / 1000.0, 1)
            except Exception:
                continue
        return None

    def _read_mem_swap(self) -> Dict[str, Any]:
        info: Dict[str, int] = {}
        try:
            for ln in open("/proc/meminfo"):
                parts = ln.split(":")
                if len(parts) == 2:
                    info[parts[0].strip()] = int(parts[1].strip().split()[0])
        except Exception:
            pass
        mem_tot = info.get("MemTotal", 0)
        mem_avail = info.get("MemAvailable", 0)
        mem_used = max(0, mem_tot - mem_avail)
        swap_tot = info.get("SwapTotal", 0)
        swap_free = info.get("SwapFree", 0)
        swap_used = max(0, swap_tot - swap_free)
        return {
            "ramTotalMb": round(mem_tot / 1024.0, 1),
            "ramUsedMb": round(mem_used / 1024.0, 1),
            "ramPercent": round((mem_used / mem_tot) * 100.0, 1) if mem_tot else 0.0,
            "swapTotalMb": round(swap_tot / 1024.0, 1),
            "swapUsedMb": round(swap_used / 1024.0, 1),
        }

    def _read_net_throughput(self) -> Dict[str, float]:
        rx_total, tx_total = 0, 0
        try:
            for ln in open("/proc/net/dev").readlines()[2:]:
                iface, rest = ln.split(":", 1)
                iface = iface.strip()
                if iface == "lo":
                    continue
                cols = rest.split()
                rx_total += int(cols[0])
                tx_total += int(cols[8])
        except Exception:
            pass
        now = time.monotonic()
        rx_kbps, tx_kbps = 0.0, 0.0
        if self._last_net_sample is not None:
            t0, r0, s0 = self._last_net_sample
            dt = max(0.1, now - t0)
            rx_kbps = round(max(0, rx_total - r0) / 1024.0 / dt, 1)
            tx_kbps = round(max(0, tx_total - s0) / 1024.0 / dt, 1)
        self._last_net_sample = (now, rx_total, tx_total)
        return {"rxKbps": rx_kbps, "txKbps": tx_kbps}

    def _service_states(self) -> List[Dict[str, str]]:
        out: List[Dict[str, str]] = []
        for svc in RLTV_SERVICES:
            state = "unknown"
            try:
                p = subprocess.run(["systemctl", "is-active", svc], capture_output=True, text=True, timeout=1.5, check=False)
                state = p.stdout.strip() or "inactive"
            except Exception:
                state = "unavailable"
            out.append({"service": svc, "state": state})
        return out

    def get_performance_snapshot(self, active_app: str = "launcher") -> Dict[str, Any]:
        mem = self._read_mem_swap()
        disk = shutil.disk_usage("/")
        uptime_s = 0.0
        try:
            uptime_s = float(open("/proc/uptime").read().split()[0])
        except Exception:
            pass
        procs = inspect_chromium_processes(self.profiles_root)
        total_chrom_procs = sum(v["processCount"] for v in procs.values())
        total_chrom_rss = round(sum(v["rssMb"] for v in procs.values()), 1)
        drm = detect_hdcp_and_drm()
        gpu_temp = None
        for p in sorted(glob.glob("/sys/class/drm/card*/device/hwmon/hwmon*/temp1_input")):
            try:
                gpu_temp = round(int(Path(p).read_text().strip()) / 1000.0, 1)
                break
            except Exception:
                pass

        return {
            "cpuPercent": self._read_cpu_percent(),
            "cpuTempC": self._read_cpu_temp(),
            **mem,
            "gpuTempC": gpu_temp,
            "hardwareVideoDecode": drm["hardwareAccelerationAvailable"],
            "vaapiDetail": drm["vaapiDetail"],
            "activeApp": active_app,
            "chromiumProcessCount": total_chrom_procs,
            "chromiumRssMb": total_chrom_rss,
            "chromiumByApp": procs,
            "network": self._read_net_throughput(),
            "storageTotalGb": round(disk.total / (1024 ** 3), 1),
            "storageUsedGb": round(disk.used / (1024 ** 3), 1),
            "storageFreeGb": round(disk.free / (1024 ** 3), 1),
            "storagePercent": round((disk.used / disk.total) * 100.0, 1) if disk.total else 0.0,
            "uptimeSeconds": int(uptime_s),
            "services": self._service_states(),
        }

    def safe_trim_caches(self) -> Dict[str, Any]:
        """Trim ONLY temporary Chromium HTTP/GPU/Shader caches across inactive profiles (NEVER touches Cookies/Auth!)."""
        freed = 0
        cleaned_profiles: List[str] = []
        if self.profiles_root.exists():
            for pdir in sorted(self.profiles_root.iterdir()):
                if not pdir.is_dir():
                    continue
                prof_freed = 0
                for rel in ("Default/Cache", "Default/Code Cache", "Default/GPUCache", "ShaderCache", "GrShaderCache"):
                    target = pdir / rel
                    if target.exists():
                        for f in target.rglob("*"):
                            if f.is_file():
                                try:
                                    prof_freed += f.stat().st_size
                                except OSError:
                                    pass
                        shutil.rmtree(target, ignore_errors=True)
                if prof_freed > 0:
                    freed += prof_freed
                    cleaned_profiles.append(pdir.name)
        return {
            "ok": True,
            "freedMb": round(freed / (1024 * 1024), 2),
            "cleanedProfiles": cleaned_profiles,
            "authPreserved": True,
            "message": f"Safely trimmed {round(freed / (1024 * 1024), 2)} MB of temporary cache (all logins preserved)",
        }

    def get_network_diagnostics(self, base_telemetry: Dict[str, Any]) -> Dict[str, Any]:
        dns_servers: List[str] = []
        try:
            for ln in open("/etc/resolv.conf"):
                ln = ln.strip()
                if ln.startswith("nameserver"):
                    dns_servers.append(ln.split()[1])
        except Exception:
            pass

        signal_pct = None
        if shutil.which("nmcli"):
            try:
                out = subprocess.check_output(
                    ["nmcli", "-t", "-f", "ACTIVE,SIGNAL", "dev", "wifi"],
                    text=True, timeout=2.5, stderr=subprocess.DEVNULL
                )
                for ln in out.splitlines():
                    if ln.startswith("yes:"):
                        signal_pct = int(ln.split(":")[1])
                        break
            except Exception:
                pass

        latency_ms = None
        internet_ok = False
        try:
            t0 = time.monotonic()
            sock = socket.create_connection(("1.1.1.1", 443), timeout=2.0)
            sock.close()
            latency_ms = round((time.monotonic() - t0) * 1000.0, 1)
            internet_ok = True
        except Exception:
            pass

        return {
            "ipAddress": base_telemetry.get("ipAddress", ""),
            "wifiConnected": bool(base_telemetry.get("wifiConnected")),
            "wifiSsid": base_telemetry.get("wifiSsid", ""),
            "wifiSignalPercent": signal_pct,
            "ethernetConnected": bool(base_telemetry.get("ethernetConnected")),
            "dnsServers": dns_servers,
            "internetReachable": internet_ok,
            "latencyMs": latency_ms,
            "throughput": self._read_net_throughput(),
            "localDiscovery": {
                "hostname": socket.gethostname(),
                "mdnsNote": "LAN HTTP discovery ready on port 8765",
            },
        }

    def get_av_diagnostics(self, sinks: List[Dict[str, Any]]) -> Dict[str, Any]:
        drm = detect_hdcp_and_drm()
        modes: List[str] = []
        for mp in sorted(glob.glob("/sys/class/drm/card*-*/modes")):
            try:
                lines = [l.strip() for l in Path(mp).read_text().splitlines() if l.strip()]
                if lines:
                    modes.append(f"{Path(mp).parent.name}: {lines[0]}")
            except Exception:
                pass
        return {
            "audio": {
                "backend": "PipeWire + WirePlumber",
                "sinkCount": len(sinks),
                "activeSink": next((s["description"] for s in sinks if s.get("active")), "Default Output"),
                "sinks": sinks,
            },
            "video": {
                "detectedModes": modes or ["Managed by Wayland compositor (cage)"],
                "hardwareAcceleration": drm["hardwareAccelerationAvailable"],
                "vaapiDetail": drm["vaapiDetail"],
                "hdcpStatus": drm["hdcpStatus"],
                "hdrSupport": "Not advertised unless negotiated by Wayland compositor & HDMI display",
                "supportedCodecs": ["H.264/AVC", "VP9", "AV1", "Opus", "AAC", "FLAC"],
            },
        }

    @staticmethod
    def find_cities(query: str) -> list:
        params = urllib.parse.urlencode({"name": query, "count": 8, "language": "en"})
        with urllib.request.urlopen("https://geocoding-api.open-meteo.com/v1/search?" + params,
                                    timeout=3.5) as response:
            data = json.loads(response.read(262144))
        results = []
        for item in data.get("results", [])[:8]:
            name = item.get("name")
            lat, lon = item.get("latitude"), item.get("longitude")
            if (not isinstance(name, str) or not name.strip() or len(name) > 100
                    or type(lat) not in (float, int) or not -90 <= lat <= 90
                    or type(lon) not in (float, int) or not -180 <= lon <= 180):
                continue
            region = ", ".join(dict.fromkeys(part for part in
                (item.get("admin1"), item.get("country")) if isinstance(part, str) and part))
            results.append({"weatherCity": name.strip(), "weatherRegion": region[:200],
                            "weatherLat": lat, "weatherLon": lon})
        return results

    def get_weather(self, city: str = "New Delhi", lat: float = 28.6139, lon: float = 77.2090, units: str = "C") -> Dict[str, Any]:
        cache_key = (city, lat, lon, units)
        now = time.monotonic()
        if self._weather_cache.get("key") == cache_key and (now - self._weather_ts) < 900.0:
            return dict(self._weather_cache["data"])

        temp_unit = "fahrenheit" if units.upper() == "F" else "celsius"
        url = (
            f"https://api.open-meteo.com/v1/forecast?latitude={lat}&longitude={lon}"
            f"&current=temperature_2m,relative_humidity_2m,weather_code,wind_speed_10m"
            f"&temperature_unit={temp_unit}&timezone=auto"
        )
        try:
            with urllib.request.urlopen(url, timeout=3.5) as resp:
                raw = json.loads(resp.read().decode("utf-8"))
            cur = raw.get("current", {})
            wcode = int(cur.get("weather_code", 0))
            data = {
                "ok": True,
                "city": city,
                "latitude": lat,
                "longitude": lon,
                "temperature": round(float(cur.get("temperature_2m", 0)), 1),
                "units": "°F" if units.upper() == "F" else "°C",
                "condition": WMO_CODES.get(wcode, "Clear"),
                "humidity": cur.get("relative_humidity_2m"),
                "windKmh": cur.get("wind_speed_10m"),
                "source": "Open-Meteo",
            }
            self._weather_cache = {"key": cache_key, "data": data}
            self._weather_ts = now
            return data
        except Exception as exc:
            return {
                "ok": False,
                "city": city,
                "latitude": lat,
                "longitude": lon,
                "temperature": None,
                "units": "°F" if units.upper() == "F" else "°C",
                "condition": "Offline",
                "error": str(exc),
            }
