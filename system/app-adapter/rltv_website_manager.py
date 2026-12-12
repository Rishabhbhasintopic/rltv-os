#!/usr/bin/env python3
"""
RLTV OS 1.1 — Custom Website Manager (Web Apps)
Manages arbitrary TV web applications with isolated persistent Chromium profiles,
strict http(s) URL validation, favicon resolution, pin/reorder, import/export,
and safe cache-only cleanup (never deletes Cookies, LocalStorage, or IndexedDB).
"""

import json
import logging
import os
import re
import shutil
import urllib.parse
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

from rltv_database import RLTVDatabase, utc_now_iso

logger = logging.getLogger("rltv-websites")

VALID_LAUNCH_MODES = ("kiosk_fullscreen", "tv_framed")
VALID_UA_MODES = ("desktop_linux", "tv_leanback", "mobile", "custom")

DEFAULT_WEBSITE_TEMPLATES: List[Dict[str, Any]] = [
    {
        "id": "immich",
        "name": "Immich",
        "url": "http://immich.local:2283",
        "iconUrl": "https://www.google.com/s2/favicons?domain=immich.app&sz=128",
        "userAgentMode": "desktop_linux",
        "zoomLevel": 110,
        "description": "Self-hosted photo & video gallery",
    },
    {
        "id": "nextcloud",
        "name": "Nextcloud",
        "url": "http://nextcloud.local",
        "iconUrl": "https://www.google.com/s2/favicons?domain=nextcloud.com&sz=128",
        "userAgentMode": "desktop_linux",
        "zoomLevel": 110,
        "description": "Self-hosted cloud files & media",
    },
    {
        "id": "home-assistant",
        "name": "Home Assistant",
        "url": "http://homeassistant.local:8123",
        "iconUrl": "https://www.google.com/s2/favicons?domain=home-assistant.io&sz=128",
        "userAgentMode": "desktop_linux",
        "zoomLevel": 110,
        "description": "Smart home dashboard",
    },
    {
        "id": "grafana",
        "name": "Grafana",
        "url": "http://127.0.0.1:3000",
        "iconUrl": "https://www.google.com/s2/favicons?domain=grafana.com&sz=128",
        "userAgentMode": "desktop_linux",
        "zoomLevel": 100,
        "description": "Homelab monitoring dashboards",
    },
    {
        "id": "google-photos",
        "name": "Google Photos",
        "url": "https://photos.google.com",
        "iconUrl": "https://www.google.com/s2/favicons?domain=photos.google.com&sz=128",
        "userAgentMode": "desktop_linux",
        "zoomLevel": 100,
        "description": "Living-room photo albums",
    },
    {
        "id": "local-nas",
        "name": "Local NAS",
        "url": "http://192.168.1.2",
        "iconUrl": "",
        "userAgentMode": "desktop_linux",
        "zoomLevel": 105,
        "description": "Local NAS & file server interface",
    },
]


def _slugify(val: str) -> str:
    s = re.sub(r"[^a-z0-9]+", "-", val.strip().lower()).strip("-")
    return s[:36] or "webapp"


def validate_web_url(raw_url: str) -> Tuple[bool, str]:
    url = (raw_url or "").strip()
    if not url:
        return False, "URL is required"
    if any(c in url for c in ("\n", "\r", "\x00")):
        return False, "Invalid characters in URL"
    # Reject explicit non-http/https schemes (javascript:, file:, data:, vbscript:, ftp:, etc.)
    scheme_match = re.match(r"^([a-zA-Z][a-zA-Z0-9+.-]*):", url)
    if scheme_match and scheme_match.group(1).lower() not in ("http", "https"):
        # Allow bare host:port like 192.168.1.10:8096 or localhost:3000
        if not re.match(r"^[a-zA-Z0-9.-]+:\d+(/|$)", url):
            return False, "Only http:// and https:// URLs are permitted"
    if not re.match(r"^https?://", url, re.IGNORECASE):
        url = "https://" + url
    parsed = urllib.parse.urlparse(url)
    if parsed.scheme not in ("http", "https"):
        return False, "Only http:// and https:// URLs are permitted"
    if not parsed.netloc:
        return False, "Invalid URL hostname"
    return True, url


def resolve_favicon_url(url: str) -> str:
    try:
        parsed = urllib.parse.urlparse(url)
        host = parsed.hostname or ""
        if not host:
            return ""
        # Use direct /favicon.ico for local/LAN hosts, high-res favicon service for public domains
        if host in ("localhost", "127.0.0.1") or host.endswith(".local") or re.match(r"^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)", host):
            return f"{parsed.scheme}://{parsed.netloc}/favicon.ico"
        return f"https://www.google.com/s2/favicons?domain={urllib.parse.quote(host)}&sz=128"
    except Exception:
        return ""


class WebsiteManager:
    def __init__(self, db: RLTVDatabase, profiles_root: Optional[Path] = None) -> None:
        self.db = db
        self.profiles_root = Path(
            profiles_root or os.environ.get("RLTV_PROFILES_ROOT", "/home/rltv/.config/rltv-profiles")
        )

    def _row_to_dict(self, row: Dict[str, Any]) -> Dict[str, Any]:
        slug = str(row["profile_slug"])
        pdir = self.profiles_root / slug
        return {
            "id": str(row["id"]),
            "name": str(row["name"]),
            "url": str(row["url"]),
            "homepageUrl": str(row["homepage_url"] or row["url"]),
            "iconUrl": str(row["icon_url"] or ""),
            "backgroundUrl": str(row["background_url"] or ""),
            "profileSlug": slug,
            "profileDir": str(pdir),
            "profileExists": pdir.exists(),
            "launchMode": str(row["launch_mode"]),
            "zoomLevel": int(row["zoom_level"]),
            "userAgentMode": str(row["user_agent_mode"]),
            "customUserAgent": str(row["custom_user_agent"] or ""),
            "enabled": bool(row["enabled"]),
            "pinned": bool(row["pinned"]),
            "sortOrder": int(row["sort_order"]),
            "lastOpenedAt": str(row["last_opened_at"] or ""),
            "createdAt": str(row["created_at"]),
            "updatedAt": str(row["updated_at"]),
        }

    def list_websites(self, include_disabled: bool = True) -> List[Dict[str, Any]]:
        sql = "SELECT * FROM websites" + ("" if include_disabled else " WHERE enabled = 1") + " ORDER BY pinned DESC, sort_order ASC, name ASC"
        return [self._row_to_dict(r) for r in self.db.query_all(sql)]

    def get_website(self, site_id: str) -> Optional[Dict[str, Any]]:
        row = self.db.query_one("SELECT * FROM websites WHERE id = ?", (site_id,))
        return self._row_to_dict(row) if row else None

    def find_by_name(self, query: str) -> Optional[Dict[str, Any]]:
        q = query.strip().lower()
        if not q:
            return None
        for site in self.list_websites(include_disabled=False):
            if site["name"].lower() == q or site["id"].lower() == q:
                return site
        for site in self.list_websites(include_disabled=False):
            if q in site["name"].lower():
                return site
        return None

    def add_website(self, payload: Dict[str, Any]) -> Dict[str, Any]:
        name = str(payload.get("name", "")).strip()
        if not name:
            return {"ok": False, "message": "Website name is required"}
        ok, url = validate_web_url(str(payload.get("url", "")))
        if not ok:
            return {"ok": False, "message": url}

        hp_raw = str(payload.get("homepageUrl", "")).strip()
        if hp_raw:
            hp_ok, hp_url = validate_web_url(hp_raw)
            homepage_url = hp_url if hp_ok else url
        else:
            homepage_url = url

        base_id = _slugify(str(payload.get("id") or name))
        site_id = base_id
        idx = 2
        while self.db.query_one("SELECT id FROM websites WHERE id = ?", (site_id,)):
            site_id = f"{base_id}-{idx}"
            idx += 1

        profile_slug = str(payload.get("profileSlug", "")).strip()
        if not profile_slug or not re.match(r"^[a-z0-9][a-z0-9_-]{1,48}$", profile_slug):
            profile_slug = f"web-{site_id}"

        icon_url = str(payload.get("iconUrl", "")).strip() or resolve_favicon_url(url)
        bg_url = str(payload.get("backgroundUrl", "")).strip()
        launch_mode = str(payload.get("launchMode", "kiosk_fullscreen"))
        if launch_mode not in VALID_LAUNCH_MODES:
            launch_mode = "kiosk_fullscreen"
        zoom_level = max(75, min(150, int(payload.get("zoomLevel", 100))))
        ua_mode = str(payload.get("userAgentMode", "desktop_linux"))
        if ua_mode not in VALID_UA_MODES:
            ua_mode = "desktop_linux"
        custom_ua = str(payload.get("customUserAgent", "")).strip()[:280]
        enabled = 1 if payload.get("enabled", True) else 0
        pinned = 1 if payload.get("pinned", True) else 0
        sort_order = int(payload.get("sortOrder", 100))
        now = utc_now_iso()

        self.db.execute(
            """
            INSERT INTO websites (
                id, name, url, homepage_url, icon_url, background_url, profile_slug,
                launch_mode, zoom_level, user_agent_mode, custom_user_agent,
                enabled, pinned, sort_order, last_opened_at, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '', ?, ?)
            """,
            (
                site_id, name, url, homepage_url, icon_url, bg_url, profile_slug,
                launch_mode, zoom_level, ua_mode, custom_ua,
                enabled, pinned, sort_order, now, now,
            ),
        )
        # Ensure persistent profile dir exists (never overwrites existing cookies)
        try:
            pdir = self.profiles_root / profile_slug
            pdir.mkdir(parents=True, exist_ok=True)
            os.chmod(pdir, 0o700)
        except OSError:
            pass

        site = self.get_website(site_id)
        return {"ok": True, "website": site, "message": f"Added {name}"}

    def update_website(self, site_id: str, payload: Dict[str, Any]) -> Dict[str, Any]:
        cur = self.get_website(site_id)
        if not cur:
            return {"ok": False, "message": f"Website '{site_id}' not found"}

        name = str(payload.get("name", cur["name"])).strip() or cur["name"]
        url = cur["url"]
        if "url" in payload:
            ok, validated = validate_web_url(str(payload["url"]))
            if not ok:
                return {"ok": False, "message": validated}
            url = validated

        homepage_url = cur["homepageUrl"]
        if "homepageUrl" in payload and str(payload["homepageUrl"]).strip():
            ok_hp, val_hp = validate_web_url(str(payload["homepageUrl"]))
            if ok_hp:
                homepage_url = val_hp
        elif "url" in payload and cur["homepageUrl"] == cur["url"]:
            homepage_url = url

        icon_url = str(payload.get("iconUrl", cur["iconUrl"])).strip()
        if not icon_url:
            icon_url = resolve_favicon_url(url)
        bg_url = str(payload.get("backgroundUrl", cur["backgroundUrl"])).strip()
        launch_mode = str(payload.get("launchMode", cur["launchMode"]))
        if launch_mode not in VALID_LAUNCH_MODES:
            launch_mode = cur["launchMode"]
        zoom_level = max(75, min(150, int(payload.get("zoomLevel", cur["zoomLevel"]))))
        ua_mode = str(payload.get("userAgentMode", cur["userAgentMode"]))
        if ua_mode not in VALID_UA_MODES:
            ua_mode = cur["userAgentMode"]
        custom_ua = str(payload.get("customUserAgent", cur["customUserAgent"])).strip()[:280]
        enabled = 1 if payload.get("enabled", cur["enabled"]) else 0
        pinned = 1 if payload.get("pinned", cur["pinned"]) else 0
        sort_order = int(payload.get("sortOrder", cur["sortOrder"]))

        self.db.execute(
            """
            UPDATE websites SET
                name = ?, url = ?, homepage_url = ?, icon_url = ?, background_url = ?,
                launch_mode = ?, zoom_level = ?, user_agent_mode = ?, custom_user_agent = ?,
                enabled = ?, pinned = ?, sort_order = ?, updated_at = ?
            WHERE id = ?
            """,
            (
                name, url, homepage_url, icon_url, bg_url,
                launch_mode, zoom_level, ua_mode, custom_ua,
                enabled, pinned, sort_order, utc_now_iso(), site_id,
            ),
        )
        return {"ok": True, "website": self.get_website(site_id), "message": f"Updated {name}"}

    def delete_website(self, site_id: str) -> Dict[str, Any]:
        cur = self.get_website(site_id)
        if not cur:
            return {"ok": False, "message": f"Website '{site_id}' not found"}
        # NOTE: Never delete persistent profile directory automatically so auth data is preserved!
        self.db.execute("DELETE FROM websites WHERE id = ?", (site_id,))
        return {"ok": True, "id": site_id, "message": f"Removed {cur['name']} (browser profile preserved on disk)"}

    def reorder_websites(self, ordered_ids: List[str]) -> Dict[str, Any]:
        for idx, sid in enumerate(ordered_ids):
            self.db.execute(
                "UPDATE websites SET sort_order = ?, updated_at = ? WHERE id = ?",
                (idx * 10, utc_now_iso(), str(sid)),
            )
        return {"ok": True, "websites": self.list_websites()}

    def record_launch(self, site_id: str) -> None:
        self.db.execute(
            "UPDATE websites SET last_opened_at = ?, updated_at = ? WHERE id = ?",
            (utc_now_iso(), utc_now_iso(), site_id),
        )

    def clear_temporary_cache(self, site_id: str) -> Dict[str, Any]:
        """Clear ONLY temporary Chromium HTTP/GPU/Code caches — NEVER touches Cookies/LocalStorage/IndexedDB!"""
        cur = self.get_website(site_id)
        if not cur:
            return {"ok": False, "message": f"Website '{site_id}' not found"}
        pdir = self.profiles_root / cur["profileSlug"]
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
            "id": site_id,
            "freedBytes": freed,
            "authPreserved": True,
            "message": f"Cleared temporary cache for {cur['name']} ({freed // 1024} KB freed; login preserved)",
        }

    def export_config(self) -> Dict[str, Any]:
        return {
            "schemaVersion": 1,
            "exportedAt": utc_now_iso(),
            "websites": self.list_websites(include_disabled=True),
        }

    def import_config(self, data: Dict[str, Any]) -> Dict[str, Any]:
        items = data.get("websites", [])
        if not isinstance(items, list):
            return {"ok": False, "message": "Invalid import format: expected 'websites' list"}
        added = 0
        updated = 0
        for item in items:
            if not isinstance(item, dict):
                continue
            sid = str(item.get("id", "")).strip()
            if sid and self.get_website(sid):
                res = self.update_website(sid, item)
                if res.get("ok"):
                    updated += 1
            else:
                res = self.add_website(item)
                if res.get("ok"):
                    added += 1
        return {
            "ok": True,
            "added": added,
            "updated": updated,
            "websites": self.list_websites(),
            "message": f"Imported {added} new and updated {updated} websites",
        }
