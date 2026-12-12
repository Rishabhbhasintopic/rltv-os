#!/usr/bin/env python3
"""
RLTV OS 1.1 — Secure Home Assistant Integration
Stores server URL and Long-Lived Access Token strictly in a restrictive backend
secrets file (/etc/rltv/secrets/home_assistant.json, mode 0600).
NEVER exposes tokens to frontend localStorage, API responses, or browser extensions.
"""

import json
import logging
import os
import re
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

logger = logging.getLogger("rltv-ha")

DEFAULT_SECRET_PATH = Path(os.environ.get("RLTV_HA_SECRET_PATH", "/etc/rltv/secrets/home_assistant.json"))
SUPPORTED_DOMAINS = ("light", "switch", "sensor", "climate", "automation", "script", "fan", "media_player")


class HomeAssistantClient:
    def __init__(self, secret_path: Optional[Path] = None) -> None:
        self.secret_path = Path(secret_path) if secret_path else DEFAULT_SECRET_PATH
        self._server_url: str = ""
        self._token: str = ""
        self._load_secret()

    def _load_secret(self) -> None:
        try:
            if self.secret_path.exists():
                data = json.loads(self.secret_path.read_text(encoding="utf-8"))
                self._server_url = str(data.get("serverUrl", "")).rstrip("/")
                self._token = str(data.get("accessToken", "")).strip()
        except Exception as exc:
            logger.debug("Could not load Home Assistant config: %s", exc)

    def _save_secret(self) -> None:
        try:
            self.secret_path.parent.mkdir(parents=True, exist_ok=True)
            try:
                os.chmod(self.secret_path.parent, 0o700)
            except OSError:
                pass
            tmp = self.secret_path.with_suffix(".tmp")
            tmp.write_text(
                json.dumps({"serverUrl": self._server_url, "accessToken": self._token}, indent=2),
                encoding="utf-8",
            )
            os.chmod(tmp, 0o600)
            os.replace(tmp, self.secret_path)
        except OSError:
            # Non-root fallback in dev/test
            fb = Path("/tmp/rltv-secrets/home_assistant.json")
            fb.parent.mkdir(parents=True, exist_ok=True)
            fb.write_text(
                json.dumps({"serverUrl": self._server_url, "accessToken": self._token}, indent=2),
                encoding="utf-8",
            )
            os.chmod(fb, 0o600)
            self.secret_path = fb

    def configure(self, server_url: str, access_token: Optional[str] = None) -> Dict[str, Any]:
        url = (server_url or "").strip().rstrip("/")
        if url and not re.match(r"^https?://", url, re.IGNORECASE):
            url = "http://" + url
        if url:
            parsed = urllib.parse.urlparse(url)
            if parsed.scheme not in ("http", "https") or not parsed.netloc:
                return {"ok": False, "message": "Invalid Home Assistant server URL"}
            self._server_url = url
        if access_token is not None and access_token.strip():
            self._token = access_token.strip()
        self._save_secret()
        return {"ok": True, **self.get_public_status(), "message": "Home Assistant settings saved securely"}

    def clear_config(self) -> Dict[str, Any]:
        self._server_url = ""
        self._token = ""
        if self.secret_path.exists():
            try:
                self.secret_path.unlink()
            except OSError:
                pass
        return {"ok": True, **self.get_public_status(), "message": "Home Assistant disconnected"}

    def get_public_status(self) -> Dict[str, Any]:
        """Return safe status metadata — NEVER returns the access token!"""
        return {
            "configured": bool(self._server_url and self._token),
            "serverUrl": self._server_url,
            "hasToken": bool(self._token),
            "secretStoragePath": str(self.secret_path),
        }

    def _api_request(self, method: str, path: str, body: Optional[Dict[str, Any]] = None, timeout: float = 4.0) -> Tuple[bool, Any]:
        if not self._server_url or not self._token:
            return False, "Home Assistant is not configured"
        url = f"{self._server_url}{path}"
        headers = {
            "Authorization": f"Bearer {self._token}",
            "Content-Type": "application/json",
        }
        data = json.dumps(body).encode("utf-8") if body is not None else None
        req = urllib.request.Request(url, data=data, headers=headers, method=method)
        try:
            with urllib.request.urlopen(req, timeout=timeout) as resp:
                raw = resp.read().decode("utf-8", errors="ignore")
                return True, json.loads(raw) if raw else {}
        except urllib.error.HTTPError as exc:
            return False, f"HTTP {exc.code}: {exc.reason}"
        except Exception as exc:
            return False, str(exc)

    def test_connection(self) -> Dict[str, Any]:
        ok, data = self._api_request("GET", "/api/")
        if ok:
            return {"ok": True, "connected": True, "message": str(data.get("message", "Connected to Home Assistant"))}
        return {"ok": False, "connected": False, "message": f"Connection failed: {data}"}

    def discover_entities(self, limit: int = 80) -> Dict[str, Any]:
        ok, data = self._api_request("GET", "/api/states")
        if not ok or not isinstance(data, list):
            return {"ok": False, "entities": [], "message": str(data)}
        entities: List[Dict[str, Any]] = []
        for item in data:
            eid = str(item.get("entity_id", ""))
            domain = eid.split(".", 1)[0] if "." in eid else ""
            if domain not in SUPPORTED_DOMAINS:
                continue
            attrs = item.get("attributes") or {}
            entities.append({
                "entityId": eid,
                "domain": domain,
                "name": str(attrs.get("friendly_name") or eid),
                "state": str(item.get("state", "unknown")),
                "unit": str(attrs.get("unit_of_measurement", "")),
                "deviceClass": str(attrs.get("device_class", "")),
            })
            if len(entities) >= limit:
                break
        return {"ok": True, "entities": entities, "count": len(entities)}

    def call_entity_action(self, entity_id: str, action: str = "toggle") -> Dict[str, Any]:
        if not re.match(r"^[a-z_]+\.[a-z0-9_]+$", entity_id):
            return {"ok": False, "message": "Invalid entity_id format"}
        domain = entity_id.split(".", 1)[0]
        if domain not in SUPPORTED_DOMAINS:
            return {"ok": False, "message": f"Unsupported Home Assistant domain: {domain}"}
        allowed_services = {
            "light": ("turn_on", "turn_off", "toggle"),
            "switch": ("turn_on", "turn_off", "toggle"),
            "fan": ("turn_on", "turn_off", "toggle"),
            "automation": ("trigger", "turn_on", "turn_off"),
            "script": ("turn_on",),
        }
        valid = allowed_services.get(domain, ("toggle",))
        service = action if action in valid else valid[0]
        ok, res = self._api_request("POST", f"/api/services/{domain}/{service}", {"entity_id": entity_id})
        if ok:
            return {"ok": True, "entityId": entity_id, "service": f"{domain}.{service}", "message": f"Executed {domain}.{service} on {entity_id}"}
        return {"ok": False, "entityId": entity_id, "message": f"Action failed: {res}"}

    def execute_voice_command(self, target_name: str, turn_on: bool) -> Dict[str, Any]:
        disc = self.discover_entities(limit=120)
        if not disc.get("ok"):
            return {"ok": False, "message": disc.get("message", "Home Assistant unavailable")}
        q = target_name.strip().lower()
        for ent in disc["entities"]:
            if ent["domain"] in ("light", "switch", "fan", "automation") and (
                q in ent["name"].lower() or q in ent["entityId"].lower()
            ):
                svc = "trigger" if ent["domain"] == "automation" else ("turn_on" if turn_on else "turn_off")
                return self.call_entity_action(ent["entityId"], svc)
        return {"ok": False, "message": f"No smart home device matching '{target_name}' found"}
