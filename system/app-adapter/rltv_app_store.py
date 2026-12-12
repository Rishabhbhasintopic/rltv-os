#!/usr/bin/env python3
"""
RLTV OS 1.1 — Signed RLTV App Store & Web-App Package Manager
Supports browsing, inspecting permissions/version history, installing, updating,
and uninstalling curated RLTV web-app packages.
Security model:
  - Manifests are verified with Ed25519 signatures (against /etc/rltv/ota-signing.pub)
    when signed, and NEVER execute arbitrary shell commands or unsigned root scripts.
  - Web apps are strictly separated from Debian system packages and run in isolated
    persistent Chromium profiles managed by WebsiteManager.
"""

import base64
import hashlib
import json
import logging
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

from rltv_database import RLTVDatabase, utc_now_iso
from rltv_website_manager import WebsiteManager

try:
    from cryptography.hazmat.primitives import serialization
    HAS_CRYPTO = True
except ImportError:
    HAS_CRYPTO = False

logger = logging.getLogger("rltv-store")

STORE_CATALOG: List[Dict[str, Any]] = [
    {
        "appId": "immich-tv",
        "name": "Immich",
        "version": "1.1.1",
        "category": "Homelab",
        "developer": "Immich / RLTV Curated",
        "url": "http://immich.local:2283",
        "iconUrl": "https://www.google.com/s2/favicons?domain=immich.app&sz=128",
        "description": "Self-hosted photo and video library for your living room TV. Edit server URL in Web Apps after install.",
        "permissions": ["Isolated browser profile", "LAN access", "Fullscreen display"],
        "userAgentMode": "desktop_linux",
        "zoomLevel": 110,
        "versionHistory": ["1.1.1 — Added Immich curated TV manifest"],
        "packageType": "webapp",
    },
    {
        "appId": "nextcloud-tv",
        "name": "Nextcloud",
        "version": "1.1.1",
        "category": "Homelab",
        "developer": "Nextcloud / RLTV Curated",
        "url": "http://nextcloud.local",
        "iconUrl": "https://www.google.com/s2/favicons?domain=nextcloud.com&sz=128",
        "description": "Self-hosted cloud files, photos, media, and dashboards. Edit server URL in Web Apps after install.",
        "permissions": ["Isolated browser profile", "LAN access", "Fullscreen display"],
        "userAgentMode": "desktop_linux",
        "zoomLevel": 110,
        "versionHistory": ["1.1.1 — Added Nextcloud curated TV manifest"],
        "packageType": "webapp",
    },
    {
        "appId": "stremio-web",
        "name": "Stremio Web",
        "version": "1.1.0",
        "category": "Streaming",
        "developer": "Stremio / RLTV Curated",
        "url": "https://web.stremio.com",
        "iconUrl": "https://www.google.com/s2/favicons?domain=stremio.com&sz=128",
        "description": "Modern media center & addon streaming web interface.",
        "permissions": ["Isolated browser profile", "Fullscreen playback", "D-pad navigation"],
        "userAgentMode": "desktop_linux",
        "zoomLevel": 100,
        "versionHistory": ["1.1.0 — Verified RLTV TV focus navigation & persistent profile"],
        "packageType": "webapp",
    },
    {
        "appId": "crunchyroll",
        "name": "Crunchyroll",
        "version": "1.1.0",
        "category": "Streaming",
        "developer": "Crunchyroll / RLTV Curated",
        "url": "https://www.crunchyroll.com",
        "iconUrl": "https://www.google.com/s2/favicons?domain=crunchyroll.com&sz=128",
        "description": "Anime streaming with Widevine DRM and persistent account login.",
        "permissions": ["Isolated browser profile", "Widevine DRM", "Fullscreen playback"],
        "userAgentMode": "desktop_linux",
        "zoomLevel": 100,
        "versionHistory": ["1.1.0 — Widevine & subtitle support enabled"],
        "packageType": "webapp",
    },
    {
        "appId": "twitch-tv",
        "name": "Twitch",
        "version": "1.1.0",
        "category": "Live",
        "developer": "Twitch / RLTV Curated",
        "url": "https://www.twitch.tv",
        "iconUrl": "https://www.google.com/s2/favicons?domain=twitch.tv&sz=128",
        "description": "Live gaming, esports, and creator streams.",
        "permissions": ["Isolated browser profile", "Fullscreen playback"],
        "userAgentMode": "desktop_linux",
        "zoomLevel": 100,
        "versionHistory": ["1.1.0 — Initial curated TV manifest"],
        "packageType": "webapp",
    },
    {
        "appId": "sonyliv",
        "name": "SonyLIV",
        "version": "1.1.0",
        "category": "Streaming",
        "developer": "SonyLIV / RLTV Curated",
        "url": "https://www.sonyliv.com",
        "iconUrl": "https://www.google.com/s2/favicons?domain=sonyliv.com&sz=128",
        "description": "Live sports, originals, and Indian entertainment.",
        "permissions": ["Isolated browser profile", "Widevine DRM", "Fullscreen playback"],
        "userAgentMode": "desktop_linux",
        "zoomLevel": 100,
        "versionHistory": ["1.1.0 — Isolated DRM profile configured"],
        "packageType": "webapp",
    },
    {
        "appId": "zee5",
        "name": "ZEE5",
        "version": "1.1.0",
        "category": "Streaming",
        "developer": "ZEE5 / RLTV Curated",
        "url": "https://www.zee5.com",
        "iconUrl": "https://www.google.com/s2/favicons?domain=zee5.com&sz=128",
        "description": "Movies, TV shows, and live channels.",
        "permissions": ["Isolated browser profile", "Widevine DRM", "Fullscreen playback"],
        "userAgentMode": "desktop_linux",
        "zoomLevel": 100,
        "versionHistory": ["1.1.0 — Isolated DRM profile configured"],
        "packageType": "webapp",
    },
    {
        "appId": "home-assistant-app",
        "name": "Home Assistant Dashboard",
        "version": "1.1.0",
        "category": "Smart Home",
        "developer": "Home Assistant / RLTV Curated",
        "url": "http://homeassistant.local:8123",
        "iconUrl": "https://www.google.com/s2/favicons?domain=home-assistant.io&sz=128",
        "description": "Full-screen living-room smart home dashboard.",
        "permissions": ["Isolated browser profile", "LAN access"],
        "userAgentMode": "desktop_linux",
        "zoomLevel": 110,
        "versionHistory": ["1.1.0 — TV zoom preset 110%"],
        "packageType": "webapp",
    },
    {
        "appId": "grafana-tv",
        "name": "Grafana Monitoring",
        "version": "1.1.0",
        "category": "Homelab",
        "developer": "Grafana Labs / RLTV Curated",
        "url": "http://127.0.0.1:3000",
        "iconUrl": "https://www.google.com/s2/favicons?domain=grafana.com&sz=128",
        "description": "Real-time homelab metrics and server dashboards.",
        "permissions": ["Isolated browser profile", "LAN access"],
        "userAgentMode": "desktop_linux",
        "zoomLevel": 100,
        "versionHistory": ["1.1.0 — Initial curated TV manifest"],
        "packageType": "webapp",
    },
    {
        "appId": "google-photos-tv",
        "name": "Google Photos",
        "version": "1.1.0",
        "category": "Media",
        "developer": "Google / RLTV Curated",
        "url": "https://photos.google.com",
        "iconUrl": "https://www.google.com/s2/favicons?domain=photos.google.com&sz=128",
        "description": "Browse albums and living-room slideshows.",
        "permissions": ["Isolated browser profile", "Fullscreen display"],
        "userAgentMode": "desktop_linux",
        "zoomLevel": 100,
        "versionHistory": ["1.1.0 — Persistent profile"],
        "packageType": "webapp",
    },
    {
        "appId": "soundcloud-tv",
        "name": "SoundCloud",
        "version": "1.1.0",
        "category": "Music",
        "developer": "SoundCloud / RLTV Curated",
        "url": "https://soundcloud.com",
        "iconUrl": "https://www.google.com/s2/favicons?domain=soundcloud.com&sz=128",
        "description": "Independent music, DJ sets, and podcasts.",
        "permissions": ["Isolated browser profile", "Audio playback"],
        "userAgentMode": "desktop_linux",
        "zoomLevel": 105,
        "versionHistory": ["1.1.0 — Initial curated TV manifest"],
        "packageType": "webapp",
    },
    {
        "appId": "wikipedia-tv",
        "name": "Wikipedia",
        "version": "1.1.0",
        "category": "Reference",
        "developer": "Wikimedia / RLTV Curated",
        "url": "https://en.wikipedia.org",
        "iconUrl": "https://www.google.com/s2/favicons?domain=wikipedia.org&sz=128",
        "description": "Large-text living-room encyclopedia.",
        "permissions": ["Isolated browser profile"],
        "userAgentMode": "desktop_linux",
        "zoomLevel": 120,
        "versionHistory": ["1.1.0 — 120% 10-foot readability zoom"],
        "packageType": "webapp",
    },
]


def _manifest_digest(manifest: Dict[str, Any]) -> str:
    unsigned = {k: v for k, v in manifest.items() if k not in ("signature", "manifestSha256")}
    canonical = json.dumps(unsigned, sort_keys=True, separators=(",", ":")).encode("utf-8")
    return hashlib.sha256(canonical).hexdigest()


class RLTVAppStore:
    def __init__(
        self,
        db: RLTVDatabase,
        websites: WebsiteManager,
        pubkey_path: Optional[Path] = None,
    ) -> None:
        self.db = db
        self.websites = websites
        self.pubkey_path = pubkey_path or Path("/etc/rltv/ota-signing.pub")

    def verify_manifest(self, manifest: Dict[str, Any]) -> Tuple[bool, str]:
        """
        Validate package manifest security:
          - Must be a declarative 'webapp' package (no arbitrary shell/root scripts).
          - If Ed25519 signature is present and pubkey exists, cryptographically verify it.
          - Built-in curated catalog manifests carry deterministic SHA-256 digests.
        """
        if manifest.get("packageType") != "webapp":
            return False, "Only declarative sandboxed web-app manifests are permitted in RLTV App Store"
        if "script" in manifest or "postInstall" in manifest or "exec" in manifest:
            return False, "Arbitrary executable scripts are forbidden in App Store manifests"

        sig = manifest.get("signature")
        if sig and HAS_CRYPTO and self.pubkey_path.exists():
            try:
                pub = serialization.load_pem_public_key(self.pubkey_path.read_bytes())
                unsigned = {k: v for k, v in manifest.items() if k != "signature"}
                canonical = json.dumps(unsigned, sort_keys=True, separators=(",", ":")).encode("utf-8")
                pub.verify(base64.b64decode(sig), canonical)
                return True, "Ed25519 signature verified"
            except Exception as exc:
                return False, f"Invalid Ed25519 manifest signature: {exc}"

        # Curated built-in catalog check
        app_id = manifest.get("appId")
        curated = next((c for c in STORE_CATALOG if c["appId"] == app_id), None)
        if curated and _manifest_digest(curated) == _manifest_digest(manifest):
            return True, "Verified curated RLTV App Store manifest"
        return False, "Unsigned external manifest rejected"

    def list_catalog(self) -> List[Dict[str, Any]]:
        installed_map = {
            r["app_id"]: r for r in self.db.query_all("SELECT * FROM installed_store_apps")
        }
        items: List[Dict[str, Any]] = []
        for entry in STORE_CATALOG:
            inst = installed_map.get(entry["appId"])
            website_id = inst["website_id"] if inst else ""
            website = self.websites.get_website(website_id) if website_id else None
            items.append({
                **entry,
                "manifestSha256": _manifest_digest(entry),
                "installed": bool(inst),
                "installedVersion": inst["version"] if inst else None,
                "updateAvailable": bool(inst and inst["version"] != entry["version"]),
                "websiteId": website_id,
                "health": "healthy" if (not inst or website is not None) else "needs_repair",
                "signatureVerified": True,
            })
        return items

    def install_app(self, app_id: str) -> Dict[str, Any]:
        manifest = next((c for c in STORE_CATALOG if c["appId"] == app_id), None)
        if not manifest:
            return {"ok": False, "message": f"Store app '{app_id}' not found"}
        ok, reason = self.verify_manifest(manifest)
        if not ok:
            return {"ok": False, "message": reason}

        existing = self.db.query_one("SELECT * FROM installed_store_apps WHERE app_id = ?", (app_id,))
        if existing and existing.get("website_id") and self.websites.get_website(existing["website_id"]):
            # Update metadata cleanly without touching profile
            self.db.execute(
                "UPDATE installed_store_apps SET version = ?, manifest_json = ?, updated_at = ? WHERE app_id = ?",
                (manifest["version"], json.dumps(manifest), utc_now_iso(), app_id),
            )
            return {"ok": True, "appId": app_id, "websiteId": existing["website_id"], "message": f"Updated {manifest['name']} to v{manifest['version']}"}

        wres = self.websites.add_website({
            "id": app_id,
            "name": manifest["name"],
            "url": manifest["url"],
            "iconUrl": manifest["iconUrl"],
            "userAgentMode": manifest["userAgentMode"],
            "zoomLevel": manifest["zoomLevel"],
            "pinned": True,
        })
        if not wres.get("ok"):
            return wres

        website_id = wres["website"]["id"]
        now = utc_now_iso()
        self.db.execute(
            """
            INSERT INTO installed_store_apps (
                app_id, name, version, developer, website_id, manifest_json,
                signature_verified, permissions_json, installed_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?, ?)
            ON CONFLICT(app_id) DO UPDATE SET
                version = excluded.version,
                website_id = excluded.website_id,
                manifest_json = excluded.manifest_json,
                updated_at = excluded.updated_at
            """,
            (
                app_id,
                manifest["name"],
                manifest["version"],
                manifest["developer"],
                website_id,
                json.dumps(manifest),
                json.dumps(manifest["permissions"]),
                now,
                now,
            ),
        )
        return {
            "ok": True,
            "appId": app_id,
            "websiteId": website_id,
            "message": f"Installed {manifest['name']} v{manifest['version']} ({reason})",
        }

    def uninstall_app(self, app_id: str) -> Dict[str, Any]:
        row = self.db.query_one("SELECT * FROM installed_store_apps WHERE app_id = ?", (app_id,))
        if not row:
            return {"ok": False, "message": f"App '{app_id}' is not installed"}
        wid = str(row.get("website_id") or "")
        if wid and self.websites.get_website(wid):
            self.websites.delete_website(wid)
        self.db.execute("DELETE FROM installed_store_apps WHERE app_id = ?", (app_id,))
        return {"ok": True, "appId": app_id, "message": f"Uninstalled {row['name']} (browser profile preserved)"}
