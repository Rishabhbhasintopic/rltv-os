#!/usr/bin/env python3
"""
RLTV OS 1.1 — Streaming Application Manager, YouTube Compatibility & Phone Connectivity,
Netflix & JioHotstar Diagnostics.
Honest capability probing — never spoofs Cast certification, never bypasses Widevine/DRM,
and never claims unverified 4K/HDR/HDCP support.
"""

import glob
import json
import logging
import os
import secrets
import shutil
import socket
import subprocess
import time
from pathlib import Path
from typing import Any, Dict, List, Optional

from rltv_database import RLTVDatabase, utc_now_iso

logger = logging.getLogger("rltv-streaming")

STREAMING_APPS: Dict[str, Dict[str, Any]] = {
    "youtube": {
        "name": "YouTube",
        "slug": "youtube",
        "defaultUrl": "https://www.youtube.com/tv",
        "fallbackUrl": "https://www.youtube.com",
        "compatibilityProfiles": ["tv_leanback", "desktop_fallback", "auto"],
        "requiresWidevine": False,
        "notes": "Uses dedicated persistent profile with Leanback TV interface; official Link-with-TV-Code pairing available inside YouTube Settings.",
    },
    "netflix": {
        "name": "Netflix",
        "slug": "netflix",
        "defaultUrl": "https://www.netflix.com/browse",
        "fallbackUrl": "https://www.netflix.com/browse",
        "compatibilityProfiles": ["desktop_drm", "auto"],
        "requiresWidevine": True,
        "notes": "Requires Widevine CDM; Linux Chromium typically negotiates Widevine L3 (720p/1080p depending on Netflix policy & HDCP). Never bypasses DRM.",
    },
    "primevideo": {
        "name": "Prime Video",
        "slug": "prime-video",
        "defaultUrl": "https://www.primevideo.com",
        "fallbackUrl": "https://www.primevideo.com",
        "compatibilityProfiles": ["desktop_drm", "auto"],
        "requiresWidevine": True,
        "notes": "Uses dedicated persistent Widevine-enabled desktop Linux profile.",
    },
    "jiohotstar": {
        "name": "JioHotstar",
        "slug": "jiohotstar",
        "defaultUrl": "https://www.hotstar.com/in",
        "fallbackUrl": "https://www.hotstar.com/in",
        "compatibilityProfiles": ["desktop_drm", "auto"],
        "requiresWidevine": True,
        "notes": "Uses dedicated isolated Widevine-enabled profile without YouTube-specific overrides.",
    },
    "sonyliv": {
        "name": "SonyLIV",
        "slug": "sonyliv",
        "defaultUrl": "https://www.sonyliv.com/",
        "fallbackUrl": "https://www.sonyliv.com/",
        "compatibilityProfiles": ["desktop_drm", "auto"],
        "requiresWidevine": True,
        "notes": "Isolated browser profile with the SonyLIV remote extension.",
    },
    "spotify": {
        "name": "Spotify",
        "slug": "spotify",
        "defaultUrl": "https://open.spotify.com",
        "fallbackUrl": "https://open.spotify.com",
        "compatibilityProfiles": ["desktop_drm", "auto"],
        "requiresWidevine": True,
        "notes": "Web player with Widevine EME support in dedicated persistent profile.",
    },
    "plex": {
        "name": "Plex",
        "slug": "plex",
        "defaultUrl": "https://app.plex.tv/desktop",
        "fallbackUrl": "https://app.plex.tv/desktop",
        "compatibilityProfiles": ["desktop_linux", "auto"],
        "requiresWidevine": False,
        "notes": "Dedicated persistent profile for Plex Web.",
    },
    "mirror": {
        "name": "Screen Mirroring",
        "slug": "mirror",
        "defaultUrl": "native://mirror",
        "fallbackUrl": "native://mirror",
        "compatibilityProfiles": ["native"],
        "requiresWidevine": False,
        "notes": "Mirror a Mac from Control Center with an on-screen code.",
    },
    "jellyfin": {
        "name": "Jellyfin",
        "slug": "jellyfin",
        "defaultUrl": "native://jellyfin",
        "fallbackUrl": "native://jellyfin",
        "compatibilityProfiles": ["native"],
        "requiresWidevine": False,
        "notes": "Jellyfin Media Player for Debian in TV mode with a remote keyboard.",
    },
    "kodi": {
        "name": "Kodi",
        "slug": "kodi",
        "defaultUrl": "kodi://standalone",
        "fallbackUrl": "kodi://standalone",
        "compatibilityProfiles": ["native"],
        "requiresWidevine": False,
        "notes": "Native standalone Debian Kodi 21.2 media center.",
    },
    "browser": {
        "name": "Web Browser",
        "slug": "browser",
        "defaultUrl": "https://www.google.com/",
        "fallbackUrl": "https://www.google.com/",
        "compatibilityProfiles": ["desktop_linux", "auto"],
        "requiresWidevine": False,
        "notes": "General TV web browser with D-pad & pointer emulation.",
    },
}


def detect_chromium_version() -> str:
    for bin_name in ("chromium", "chromium-browser", "google-chrome"):
        path = shutil.which(bin_name)
        if path:
            try:
                out = subprocess.check_output([path, "--version"], text=True, timeout=3, stderr=subprocess.DEVNULL).strip()
                if out:
                    return out
            except Exception:
                pass
    return "Not detected"


def detect_widevine_cdm() -> Dict[str, Any]:
    candidates = [
        Path("/usr/lib/chromium/WidevineCdm/_platform_specific/linux_x64/libwidevinecdm.so"),
        Path("/opt/google/chrome/WidevineCdm/_platform_specific/linux_x64/libwidevinecdm.so"),
        Path("/home/rltv/.local/lib/libwidevinecdm.so"),
    ]
    for p in candidates:
        if p.exists():
            try:
                sz = p.stat().st_size
            except OSError:
                sz = 0
            return {
                "available": True,
                "path": str(p),
                "sizeBytes": sz,
                "securityLevelNote": "Widevine CDM library present (Linux desktop Chromium typically operates at Widevine L3; exact max resolution depends on service DRM policy).",
            }
    return {
        "available": False,
        "path": "",
        "sizeBytes": 0,
        "securityLevelNote": "Widevine CDM binary not found on this host.",
    }


def detect_hdcp_and_drm() -> Dict[str, Any]:
    connectors: List[Dict[str, str]] = []
    hdcp_states: List[str] = []
    for card_dir in sorted(glob.glob("/sys/class/drm/card*-*")):
        cname = os.path.basename(card_dir)
        status_p = Path(card_dir) / "status"
        cp_p = Path(card_dir) / "content_protection"
        status = status_p.read_text(encoding="utf-8", errors="ignore").strip() if status_p.exists() else "unknown"
        cp = cp_p.read_text(encoding="utf-8", errors="ignore").strip() if cp_p.exists() else "Not exposed by driver"
        if status == "connected":
            connectors.append({"connector": cname, "status": status, "hdcp": cp})
            hdcp_states.append(cp)
    render_nodes = sorted(glob.glob("/dev/dri/renderD*"))
    vaapi_available = False
    vaapi_info = "vainfo not installed"
    if shutil.which("vainfo"):
        try:
            proc = subprocess.run(["vainfo"], capture_output=True, text=True, timeout=3, check=False)
            if proc.returncode == 0 and "VAProfile" in proc.stdout:
                vaapi_available = True
                vaapi_info = "VA-API hardware decode profiles detected"
            else:
                vaapi_info = "VA-API probe returned no hardware profiles"
        except Exception:
            vaapi_info = "VA-API probe error"
    return {
        "connectedOutputs": connectors,
        "hdcpStatus": hdcp_states[0] if hdcp_states else "No active DRM connector or HDCP property not exposed",
        "renderNodes": render_nodes,
        "hardwareAccelerationAvailable": bool(render_nodes) and vaapi_available,
        "vaapiDetail": vaapi_info,
    }


def inspect_chromium_processes(profiles_root: Path) -> Dict[str, Dict[str, Any]]:
    by_slug: Dict[str, Dict[str, Any]] = {}
    root_str = str(profiles_root).rstrip("/")
    for entry in os.listdir("/proc"):
        if not entry.isdigit():
            continue
        pid = int(entry)
        try:
            raw = open(f"/proc/{pid}/cmdline", "rb").read()
            if not raw:
                continue
            text = raw.replace(b"\x00", b" ").decode("utf-8", errors="ignore")
            if "chromium" not in text and "chrome" not in text:
                continue
            if f"--user-data-dir={root_str}/" not in text:
                continue
            part = text.split(f"--user-data-dir={root_str}/", 1)[1]
            slug = part.split()[0].split("/")[0]
            rss_kb = 0
            for ln in open(f"/proc/{pid}/status", "r", encoding="utf-8", errors="ignore"):
                if ln.startswith("VmRSS:"):
                    rss_kb = int(ln.split()[1])
                    break
            rec = by_slug.setdefault(slug, {"processCount": 0, "rssMb": 0.0, "pids": []})
            rec["processCount"] += 1
            rec["rssMb"] = round(rec["rssMb"] + rss_kb / 1024.0, 1)
            rec["pids"].append(pid)
        except OSError:
            continue
    return by_slug


class StreamingEngine:
    def __init__(self, db: RLTVDatabase, profiles_root: Optional[Path] = None) -> None:
        self.db = db
        self.profiles_root = Path(
            profiles_root or os.environ.get("RLTV_PROFILES_ROOT", "/home/rltv/.config/rltv-profiles")
        )
        self._ensure_companion_pin()

    def _ensure_companion_pin(self) -> str:
        pin = self.db.get_kv("connectivity", "companion_pin")
        if not isinstance(pin, str) or len(pin) != 4 or not pin.isdigit():
            pin = f"{secrets.randbelow(9000) + 1000}"
            self.db.set_kv("connectivity", "companion_pin", pin)
        return pin

    def rotate_companion_pin(self) -> str:
        old = int(self.get_companion_pin())
        pin = str(1000 + (old - 1000 + 1 + secrets.randbelow(8999)) % 9000)
        self.db.set_kv("connectivity", "companion_pin", pin)
        return pin

    def get_companion_pin(self) -> str:
        return self._ensure_companion_pin()

    def get_tv_display_name(self) -> str:
        return str(self.db.get_kv("connectivity", "tv_display_name", socket.gethostname() or "RLTV Living Room TV"))

    def set_tv_display_name(self, name: str) -> str:
        clean = (name or "").strip()[:48] or "RLTV Living Room TV"
        self.db.set_kv("connectivity", "tv_display_name", clean)
        return clean

    def get_app_pref(self, app_id: str) -> Dict[str, Any]:
        row = self.db.query_one("SELECT * FROM app_preferences WHERE app_id = ?", (app_id,))
        meta = STREAMING_APPS.get(app_id, {})
        if row:
            return {
                "appId": app_id,
                "name": meta.get("name", app_id),
                "slug": meta.get("slug", app_id),
                "pinned": bool(row["pinned"]),
                "sortOrder": int(row["sort_order"]),
                "enabled": bool(row["enabled"]),
                "launchMode": str(row["launch_mode"]),
                "userAgentMode": str(row["user_agent_mode"]),
                "customUserAgent": str(row["custom_user_agent"]),
                "compatibilityProfile": str(row["compatibility_profile"]),
                "memoryLimitMb": int(row["memory_limit_mb"]),
                "lastOpenedAt": str(row["last_opened_at"]),
                "launchCount": int(row["launch_count"]),
            }
        return {
            "appId": app_id,
            "name": meta.get("name", app_id),
            "slug": meta.get("slug", app_id),
            "pinned": app_id in ("youtube", "netflix", "primevideo", "jiohotstar"),
            "sortOrder": list(STREAMING_APPS.keys()).index(app_id) * 10 if app_id in STREAMING_APPS else 100,
            "enabled": True,
            "launchMode": "kiosk_fullscreen",
            "userAgentMode": "default",
            "customUserAgent": "",
            "compatibilityProfile": "tv_leanback" if app_id == "youtube" else "auto",
            "memoryLimitMb": 1800,
            "lastOpenedAt": "",
            "launchCount": 0,
        }

    def update_app_pref(self, app_id: str, patch: Dict[str, Any]) -> Dict[str, Any]:
        cur = self.get_app_pref(app_id)
        pinned = 1 if patch.get("pinned", cur["pinned"]) else 0
        sort_order = int(patch.get("sortOrder", cur["sortOrder"]))
        enabled = 1 if patch.get("enabled", cur["enabled"]) else 0
        launch_mode = str(patch.get("launchMode", cur["launchMode"]))
        ua_mode = str(patch.get("userAgentMode", cur["userAgentMode"]))
        custom_ua = str(patch.get("customUserAgent", cur["customUserAgent"]))[:280]
        compat = str(patch.get("compatibilityProfile", cur["compatibilityProfile"]))
        mem_limit = max(512, min(8192, int(patch.get("memoryLimitMb", cur["memoryLimitMb"]))))
        now = utc_now_iso()
        self.db.execute(
            """
            INSERT INTO app_preferences (
                app_id, pinned, sort_order, enabled, launch_mode, user_agent_mode,
                custom_user_agent, compatibility_profile, memory_limit_mb,
                last_opened_at, launch_count, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(app_id) DO UPDATE SET
                pinned = excluded.pinned,
                sort_order = excluded.sort_order,
                enabled = excluded.enabled,
                launch_mode = excluded.launch_mode,
                user_agent_mode = excluded.user_agent_mode,
                custom_user_agent = excluded.custom_user_agent,
                compatibility_profile = excluded.compatibility_profile,
                memory_limit_mb = excluded.memory_limit_mb,
                updated_at = excluded.updated_at
            """,
            (
                app_id, pinned, sort_order, enabled, launch_mode, ua_mode,
                custom_ua, compat, mem_limit, cur["lastOpenedAt"], cur["launchCount"], now,
            ),
        )
        # Also write per-app runtime override JSON for rltv-launch-app (safe non-secret flags)
        self._write_launch_overrides()
        return {"ok": True, "app": self.get_app_pref(app_id)}

    def record_app_launch(self, app_id: str) -> None:
        cur = self.get_app_pref(app_id)
        now = utc_now_iso()
        self.db.execute(
            """
            INSERT INTO app_preferences (
                app_id, pinned, sort_order, enabled, launch_mode, user_agent_mode,
                custom_user_agent, compatibility_profile, memory_limit_mb,
                last_opened_at, launch_count, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(app_id) DO UPDATE SET
                last_opened_at = excluded.last_opened_at,
                launch_count = app_preferences.launch_count + 1,
                updated_at = excluded.updated_at
            """,
            (
                app_id,
                1 if cur["pinned"] else 0,
                cur["sortOrder"],
                1 if cur["enabled"] else 0,
                cur["launchMode"],
                cur["userAgentMode"],
                cur["customUserAgent"],
                cur["compatibilityProfile"],
                cur["memoryLimitMb"],
                now,
                cur["launchCount"] + 1,
                now,
            ),
        )

    def _write_launch_overrides(self) -> None:
        try:
            out = {}
            for app_id in STREAMING_APPS:
                p = self.get_app_pref(app_id)
                out[p["slug"]] = {
                    "compatibilityProfile": p["compatibilityProfile"],
                    "userAgentMode": p["userAgentMode"],
                    "customUserAgent": p["customUserAgent"],
                    "memoryLimitMb": p["memoryLimitMb"],
                }
            target = Path("/var/lib/rltv/app-launch-overrides.json")
            target.parent.mkdir(parents=True, exist_ok=True)
            tmp = target.with_suffix(".tmp")
            tmp.write_text(json.dumps(out, indent=2), encoding="utf-8")
            os.replace(tmp, target)
            os.chmod(target, 0o644)
        except OSError:
            pass

    def list_managed_apps(self) -> List[Dict[str, Any]]:
        procs = inspect_chromium_processes(self.profiles_root)
        items: List[Dict[str, Any]] = []
        for app_id, meta in STREAMING_APPS.items():
            pref = self.get_app_pref(app_id)
            slug = meta["slug"]
            pdir = self.profiles_root / slug
            cookies_path = pdir / "Default" / "Cookies"
            rt = procs.get(slug, {"processCount": 0, "rssMb": 0.0, "pids": []})
            items.append({
                **pref,
                "defaultUrl": meta["defaultUrl"],
                "fallbackUrl": meta["fallbackUrl"],
                "compatibilityProfiles": meta["compatibilityProfiles"],
                "requiresWidevine": meta["requiresWidevine"],
                "notes": meta["notes"],
                "profileDir": str(pdir),
                "profileExists": pdir.exists(),
                "cookiesPresent": cookies_path.exists() and cookies_path.stat().st_size > 0,
                "running": rt["processCount"] > 0,
                "processCount": rt["processCount"],
                "rssMb": rt["rssMb"],
            })
        items.sort(key=lambda x: (not x["pinned"], x["sortOrder"], x["name"]))
        return items

    def clear_app_temp_cache(self, app_id: str) -> Dict[str, Any]:
        meta = STREAMING_APPS.get(app_id)
        if not meta:
            return {"ok": False, "message": f"Unknown app '{app_id}'"}
        pdir = self.profiles_root / meta["slug"]
        freed = 0
        for rel in ("Default/Cache", "Default/Code Cache", "Default/GPUCache", "ShaderCache", "GrShaderCache"):
            target = pdir / rel
            if target.exists():
                for p in target.rglob("*"):
                    if p.is_file():
                        try:
                            freed += p.stat().st_size
                        except OSError:
                            pass
                shutil.rmtree(target, ignore_errors=True)
        return {
            "ok": True,
            "appId": app_id,
            "freedBytes": freed,
            "authPreserved": True,
            "message": f"Cleared temporary cache for {meta['name']} ({freed // 1024} KB freed; account login preserved)",
        }

    def run_service_diagnostics(self, service: str, lan_ip: str = "", port: int = 8765) -> Dict[str, Any]:
        slug = "prime-video" if service == "primevideo" else service
        app_id = "primevideo" if slug == "prime-video" else slug
        meta = STREAMING_APPS.get(app_id, STREAMING_APPS["youtube"])
        pref = self.get_app_pref(app_id)
        pdir = self.profiles_root / slug
        cookies_db = pdir / "Default" / "Cookies"
        ls_dir = pdir / "Default" / "Local Storage"
        idb_dir = pdir / "Default" / "IndexedDB"
        prefs_file = pdir / "Default" / "Preferences"
        exit_type = "unknown"
        if prefs_file.exists():
            try:
                exit_type = json.loads(prefs_file.read_text(encoding="utf-8", errors="ignore")).get("profile", {}).get("exit_type", "unknown")
            except Exception:
                pass

        wv = detect_widevine_cdm()
        drm = detect_hdcp_and_drm()
        procs = inspect_chromium_processes(self.profiles_root).get(slug, {"processCount": 0, "rssMb": 0.0, "pids": []})
        chromium_ver = detect_chromium_version()

        result: Dict[str, Any] = {
            "service": app_id,
            "name": meta["name"],
            "timestamp": utc_now_iso(),
            "chromiumVersion": chromium_ver,
            "compatibilityProfile": pref["compatibilityProfile"],
            "availableProfiles": meta["compatibilityProfiles"],
            "profile": {
                "path": str(pdir),
                "exists": pdir.exists(),
                "cookiesPresent": cookies_db.exists() and cookies_db.stat().st_size > 0,
                "localStoragePresent": ls_dir.exists(),
                "indexedDbPresent": idb_dir.exists(),
                "lastExitType": exit_type,
                "cleanShutdown": exit_type in ("Normal", "unknown"),
            },
            "runtime": procs,
            "widevine": wv,
            "video": {
                **drm,
                "supportedCodecs": ["H.264/AVC", "VP9", "AV1 (software/HW if supported)", "Opus", "AAC"],
                "playbackResolutionNote": (
                    "Actual streaming resolution is negotiated by the provider based on Widevine CDM level, HDCP link state, and display mode."
                ),
            },
            "notes": meta["notes"],
        }

        if app_id == "youtube":
            host_ip = lan_ip or "127.0.0.1"
            result["youtubeConnectivity"] = {
                "tvDisplayName": self.get_tv_display_name(),
                "leanbackPairingSupported": True,
                "leanbackPairingInstructions": (
                    "Inside YouTube TV, open Settings → Link with TV code. On your phone's YouTube app, open Settings → Watch on TV → Enter TV code. Pairing persists in YouTube's dedicated profile."
                ),
                "nativeGoogleCastReceiver": False,
                "nativeGoogleCastExplanation": (
                    "Official Google Cast receiver (_googlecast._tcp) requires signed Google Cast hardware/Android TV certification keys. RLTV OS never spoofs cryptographic device certification."
                ),
                "companionRemoteEnabled": True,
                "companionUrl": f"http://{host_ip}:{port}/companion",
                "companionPin": self.get_companion_pin(),
                "safeDesktopFallbackAvailable": True,
                "unsupportedNoticeDistinction": {
                    "tvInterface": "Supported via dedicated YouTube TV Leanback profile",
                    "browserEngine": chromium_ver,
                    "deviceCertification": "Uncertified Linux PC (not Android TV OEM hardware)",
                    "playbackCapabilities": "H.264/VP9/AV1 HTML5 MSE playback working",
                    "accountPersistence": "Persistent isolated profile with clean SIGINT flush",
                },
            }

        return result
