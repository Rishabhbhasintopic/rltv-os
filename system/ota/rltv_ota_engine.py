#!/usr/bin/env python3
"""
RLTV OS — Production OTA Update Client Engine
Handles:
  - HTTPS-only manifest retrieval from https://rltvota.rishabhslab.in
  - Internet connectivity pre-check
  - Channel isolation (stable / beta / development)
  - Ed25519 cryptographic signature verification against embedded public key
  - Semantic version compatibility & anti-downgrade protection
  - Resumable HTTP Range downloads surviving reboots
  - SHA-256 integrity verification & free disk space checks
  - Safe delegation of atomic rootfs deployment to /usr/local/sbin/rltv-ota-apply
  - Persistent update history & recovery metadata (never overwrites user data)
"""

import base64
import hashlib
import json
import logging
import os
import re
import shutil
import socket
import subprocess
import tempfile
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

try:
    from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PublicKey
    from cryptography.hazmat.primitives import serialization
    HAS_CRYPTO = True
except ImportError:
    HAS_CRYPTO = False

logger = logging.getLogger("rltv-ota-engine")

VALID_CHANNELS = ("stable", "beta", "development")
DEFAULT_OTA_BASE_URL = "https://rltvota.rishabhslab.in"
SIGNED_MANIFEST_FIELDS = (
    "product",
    "channel",
    "latest_version",
    "minimum_supported_version",
    "architecture",
    "release_date",
    "release_name",
    "release_notes",
    "package_url",
    "package_size",
    "sha256",
    "mandatory",
    "reboot_required",
)


def parse_semver(ver: str) -> Tuple[int, int, int, str]:
    m = re.match(r"^\s*v?(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?\s*$", str(ver or ""))
    if not m:
        raise ValueError(f"Invalid semantic version: {ver!r}")
    return int(m.group(1)), int(m.group(2)), int(m.group(3)), (m.group(4) or "")


def compare_versions(a: str, b: str) -> int:
    """Return -1 if a < b, 0 if a == b, 1 if a > b (SemVer pre-release aware)."""
    amaj, amin, apat, apre = parse_semver(a)
    bmaj, bmin, bpat, bpre = parse_semver(b)
    if (amaj, amin, apat) != (bmaj, bmin, bpat):
        return -1 if (amaj, amin, apat) < (bmaj, bmin, bpat) else 1
    if apre == bpre:
        return 0
    if not apre and bpre:
        return 1
    if apre and not bpre:
        return -1
    # Betas 1–9 use beta.N. The first double-digit beta uses beta10 so
    # pre-existing clients that compare strings can still upgrade directly.
    def identifiers(value):
        value = re.sub(r"^beta([0-9]+)$", r"beta.\1", value)
        return tuple((0, int(item)) if item.isdigit() else (1, item)
                     for item in value.split("."))

    left, right = identifiers(apre), identifiers(bpre)
    return (left > right) - (left < right)


def canonical_manifest_bytes(manifest: Dict[str, Any]) -> bytes:
    payload = {k: manifest.get(k) for k in SIGNED_MANIFEST_FIELDS}
    return json.dumps(payload, sort_keys=True, separators=(",", ":"), ensure_ascii=True).encode("utf-8")


def verify_ed25519_manifest(manifest: Dict[str, Any], public_key_path: Path) -> bool:
    sig_b64 = str(manifest.get("signature", "") or "").strip()
    if not sig_b64 or not public_key_path.is_file():
        return False
    try:
        sig = base64.b64decode(sig_b64.encode("ascii"), validate=True)
    except Exception:
        return False
    data = canonical_manifest_bytes(manifest)
    if HAS_CRYPTO:
        try:
            pub = serialization.load_pem_public_key(public_key_path.read_bytes())
            if not isinstance(pub, Ed25519PublicKey):
                return False
            pub.verify(sig, data)
            return True
        except Exception:
            return False

    with tempfile.TemporaryDirectory() as td:
        msg_f = Path(td) / "msg.bin"
        sig_f = Path(td) / "sig.bin"
        msg_f.write_bytes(data)
        sig_f.write_bytes(sig)
        res = subprocess.run(
            ["openssl", "pkeyutl", "-verify", "-pubin", "-inkey", str(public_key_path), "-rawin", "-in", str(msg_f), "-sigfile", str(sig_f)],
            capture_output=True,
            check=False,
        )
        return res.returncode == 0


def compute_sha256(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as fh:
        for chunk in iter(lambda: fh.read(1024 * 1024), b""):
            h.update(chunk)
    return h.hexdigest()


def atomic_write_json(path: Path, data: Any) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(path.suffix + ".tmp")
    tmp.write_text(json.dumps(data, indent=2), encoding="utf-8")
    os.replace(tmp, path)


def read_ota_conf(conf_path: Path) -> Dict[str, str]:
    cfg: Dict[str, str] = {
        "OTA_BASE_URL": DEFAULT_OTA_BASE_URL,
        "OTA_CHANNEL": "stable",
        "OTA_AUTO_CHECK": "true",
        "OTA_CHECK_INTERVAL_SECONDS": "21600",
        "OTA_PUBLIC_KEY": "/etc/rltv/ota-signing.pub",
        "OTA_PRODUCT": "RLTV OS",
        "OTA_ARCH": "amd64",
        "OTA_VERSION_FILE": "/etc/rltv/version",
    }
    if conf_path.is_file():
        for raw in conf_path.read_text(encoding="utf-8", errors="ignore").splitlines():
            line = raw.strip()
            if not line or line.startswith("#") or "=" not in line:
                continue
            k, v = line.split("=", 1)
            cfg[k.strip()] = v.strip().strip('"').strip("'")
    return cfg


class RLTVOTAEngine:
    def __init__(
        self,
        config_path: Optional[Path] = None,
        work_dir: Optional[Path] = None,
        version_file: Optional[Path] = None,
        public_key_path: Optional[Path] = None,
        apply_helper: Optional[Path] = None,
        allow_insecure_http_for_tests: bool = False,
        min_free_bytes_override: Optional[int] = None,
    ):
        self.config_path = Path(config_path or os.environ.get("RLTV_OTA_CONF", "/etc/rltv/ota.conf"))
        self.cfg = read_ota_conf(self.config_path)
        self.work_dir = Path(work_dir or os.environ.get("RLTV_OTA_WORKDIR", "/var/lib/rltv/ota"))
        self.downloads_dir = self.work_dir / "downloads"
        self.staging_dir = self.work_dir / "staging"
        self.rollback_dir = self.work_dir / "rollback"
        self.state_file = self.work_dir / "state.json"
        self.history_file = self.work_dir / "history.json"
        for d in (self.work_dir, self.downloads_dir, self.staging_dir, self.rollback_dir):
            d.mkdir(parents=True, exist_ok=True)

        self.version_file = Path(version_file or self.cfg.get("OTA_VERSION_FILE", "/etc/rltv/version"))
        self.public_key_path = Path(public_key_path or self.cfg.get("OTA_PUBLIC_KEY", "/etc/rltv/ota-signing.pub"))
        self.apply_helper = Path(apply_helper or os.environ.get("RLTV_OTA_APPLY_BIN", "/usr/local/sbin/rltv-ota-apply"))
        self.allow_insecure_http_for_tests = allow_insecure_http_for_tests
        self.min_free_bytes_override = min_free_bytes_override

        self._lock = threading.RLock()
        self.state: Dict[str, Any] = self._load_state()
        self.history: List[Dict[str, Any]] = self._load_history()
        self._published = self.state.copy()

    def _load_state(self) -> Dict[str, Any]:
        default_state: Dict[str, Any] = {
            "status": "idle",
            "channel": self.cfg.get("OTA_CHANNEL", "stable"),
            "autoCheck": self.cfg.get("OTA_AUTO_CHECK", "true").lower() == "true",
            "lastCheckedAt": None,
            "serverStatus": "unknown",
            "updateAvailable": False,
            "latestVersion": None,
            "releaseName": "",
            "releaseDate": "",
            "releaseNotes": "",
            "mandatory": False,
            "rebootRequired": False,
            "downloaded": False,
            "downloadedFile": None,
            "downloadProgress": 0,
            "downloadedBytes": 0,
            "totalBytes": 0,
            "installProgress": 0,
            "lastError": None,
            "manifest": None,
            "pendingRebootVersion": None,
        }
        if self.state_file.is_file():
            try:
                saved = json.loads(self.state_file.read_text(encoding="utf-8"))
                if isinstance(saved, dict):
                    default_state.update(saved)
            except Exception:
                pass
        if default_state.get("status") in ("downloading", "verifying", "installing"):
            default_state["status"] = "update_available" if default_state.get("manifest") else "idle"
        cur = self.get_current_version()
        if default_state.get("pendingRebootVersion") == cur:
            default_state["pendingRebootVersion"] = None
            default_state["status"] = "up_to_date"
            default_state["updateAvailable"] = False
            default_state["rebootRequired"] = False
        dl = default_state.get("downloadedFile")
        if dl and not Path(dl).is_file():
            default_state["downloaded"] = False
            default_state["downloadedFile"] = None
            default_state["downloadProgress"] = 0
        return default_state

    def _save_state(self) -> None:
        atomic_write_json(self.state_file, self.state)
        self._published = self.state.copy()

    def _clear_offer(self) -> None:
        self.state.update({
            "latestVersion": None, "releaseName": "", "releaseNotes": "", "releaseDate": "",
            "manifest": None, "mandatory": False, "rebootRequired": False, "updateAvailable": False,
            "downloaded": False, "downloadedFile": None, "downloadProgress": 0,
            "downloadedBytes": 0, "totalBytes": 0, "installProgress": 0,
        })

    def _load_history(self) -> List[Dict[str, Any]]:
        if self.history_file.is_file():
            try:
                data = json.loads(self.history_file.read_text(encoding="utf-8"))
                if isinstance(data, list):
                    return data
            except Exception:
                pass
        return []

    def _record_history(self, event: Dict[str, Any]) -> None:
        entry = {
            "timestamp": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
            **event,
        }
        self.history.insert(0, entry)
        self.history = self.history[:50]
        atomic_write_json(self.history_file, self.history)

    def get_current_version(self) -> str:
        if self.version_file.is_file():
            try:
                v = self.version_file.read_text(encoding="utf-8").strip()
                if v:
                    return v
            except OSError:
                pass
        return "1.0.0"

    def get_base_url(self) -> str:
        return self.cfg.get("OTA_BASE_URL", DEFAULT_OTA_BASE_URL).rstrip("/")

    def get_product(self) -> str:
        return self.cfg.get("OTA_PRODUCT", "RLTV OS")

    def get_arch(self) -> str:
        return self.cfg.get("OTA_ARCH", "amd64")

    def _validate_url_scheme(self, url: str) -> None:
        parsed = urllib.parse.urlparse(url)
        if parsed.scheme == "https":
            return
        if self.allow_insecure_http_for_tests and parsed.scheme == "http" and parsed.hostname in ("127.0.0.1", "localhost"):
            return
        raise ValueError(f"Refusing non-HTTPS OTA URL: {url}")

    def check_internet_connectivity(self, timeout: float = 3.0) -> bool:
        parsed = urllib.parse.urlparse(self.get_base_url())
        host = parsed.hostname
        port = parsed.port or (443 if parsed.scheme == "https" else 80)
        if not host:
            return False
        try:
            with socket.create_connection((host, port), timeout=timeout):
                return True
        except OSError:
            return False

    def is_playback_active(self) -> bool:
        active_file = Path("/run/rltv/active-app")
        if active_file.is_file():
            try:
                active = active_file.read_text(encoding="utf-8").strip()
                return active not in ("", "launcher")
            except OSError:
                pass
        return False

    def set_config(self, channel: Optional[str] = None, auto_check: Optional[bool] = None) -> Dict[str, Any]:
        with self._lock:
            if channel is not None:
                ch = channel.strip().lower()
                if ch not in VALID_CHANNELS:
                    return {"ok": False, "message": f"Invalid channel: {channel}"}
                if ch != self.state.get("channel"):
                    if self.state.get("pendingRebootVersion"):
                        return {"ok": False, "message": "Restart the TV before changing channels."}
                    self._clear_offer()
                    self.state.update(channel=ch, lastCheckedAt=None, serverStatus="unknown")
                    self.state["status"] = "idle"
                    self.state["lastError"] = None
            if auto_check is not None:
                self.state["autoCheck"] = bool(auto_check)
            self._save_state()
            return {"ok": True, "ota": self.get_status()}

    def _rollback_candidates(self) -> List[str]:
        """Each snapshot is a delta. Only undo an installation of the running version."""
        current = self.get_current_version()
        matches = []
        for directory in self.rollback_dir.iterdir():
            try:
                if directory.is_symlink() or not directory.is_dir():
                    continue
                parse_semver(directory.name)
                recovery = directory / "recovery.json"
                meta = json.loads(recovery.read_text(encoding="utf-8"))
                if (isinstance(meta, dict) and meta.get("fromVersion") == directory.name
                        and meta.get("toVersion") == current and meta.get("status") == "applied"
                        and directory.name != current):
                    matches.append((recovery.stat().st_mtime_ns, directory.name))
            except (OSError, ValueError):
                continue
        return [v for _, v in sorted(matches, reverse=True)]

    def get_status(self) -> Dict[str, Any]:
        # The worker holds the operation lock through network I/O and the
        # installer. Read a completed snapshot so progress requests never
        # wait on that lock or block the daemon's HTTP event loop.
        cur = self.get_current_version()
        rollback_versions = self._rollback_candidates()
        return {
            **self._published,
            "currentVersion": cur,
            "serverUrl": self.get_base_url(),
            "product": self.get_product(),
            "architecture": self.get_arch(),
            "availableChannels": list(VALID_CHANNELS),
            "rollbackVersions": rollback_versions,
            "history": self.history[:20],
            "playbackActive": self.is_playback_active(),
        }

    def validate_manifest(self, manifest: Dict[str, Any], expected_channel: str) -> Tuple[bool, str]:
        required = (
            "product", "channel", "latest_version", "minimum_supported_version",
            "package_url", "package_size", "sha256", "signature",
        )
        for field in required:
            if field not in manifest or manifest[field] in (None, ""):
                return False, f"Manifest missing required field: {field}"

        if not verify_ed25519_manifest(manifest, self.public_key_path):
            return False, "Cryptographic Ed25519 signature verification FAILED"

        try:
            self._validate_url_scheme(str(manifest["package_url"]))
        except ValueError as exc:
            return False, str(exc)

        if str(manifest["product"]).strip() != self.get_product():
            return False, f"Product mismatch: expected {self.get_product()}, got {manifest['product']}"
        if str(manifest["channel"]).strip().lower() != expected_channel:
            return False, f"Cross-channel manifest rejected: expected {expected_channel}, got {manifest['channel']}"
        pkg_arch = str(manifest.get("architecture", "amd64")).strip().lower()
        if pkg_arch != self.get_arch().lower():
            return False, f"Architecture mismatch: device is {self.get_arch()}, package is {pkg_arch}"

        cur = self.get_current_version()
        target = str(manifest["latest_version"])
        min_ver = str(manifest["minimum_supported_version"])
        try:
            if compare_versions(cur, min_ver) < 0:
                return False, f"Unsupported upgrade path: current v{cur} is older than minimum_supported_version v{min_ver}"
            cmp_target = compare_versions(target, cur)
            if cmp_target < 0:
                return False, f"Downgrade blocked: target v{target} is older than installed v{cur}"
        except ValueError as exc:
            return False, str(exc)

        return True, "ok"

    def check_for_updates(self) -> Dict[str, Any]:
        with self._lock:
            channel = self.state.get("channel", "stable")
            base_url = self.get_base_url()
            manifest_url = f"{base_url}/api/v1/ota/{channel}/manifest.json"
            now_ts = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())

            try:
                self._validate_url_scheme(manifest_url)
            except ValueError as exc:
                self.state["status"] = "failed"
                self.state["serverStatus"] = "offline"
                self.state["lastError"] = str(exc)
                self.state["lastCheckedAt"] = now_ts
                self._save_state()
                return {"ok": False, "message": str(exc), "ota": self.get_status()}

            if not self.check_internet_connectivity(timeout=3.0):
                self.state["serverStatus"] = "offline"
                self.state["lastCheckedAt"] = now_ts
                self.state["lastError"] = "OTA update server unreachable (offline or no network)."
                if self.state["status"] == "idle":
                    self.state["status"] = "failed"
                self._save_state()
                return {"ok": False, "message": self.state["lastError"], "ota": self.get_status()}

            try:
                req = urllib.request.Request(
                    manifest_url,
                    headers={"User-Agent": f"RLTV-OTA/{self.get_current_version()} ({self.get_arch()})"},
                )
                with urllib.request.urlopen(req, timeout=10.0) as resp:
                    raw = resp.read().decode("utf-8")
                manifest = json.loads(raw)
            except urllib.error.HTTPError as exc:
                if exc.code == 404:
                    self._clear_offer()
                    self.state["serverStatus"] = "online"
                    self.state["lastCheckedAt"] = now_ts
                    self.state["updateAvailable"] = False
                    self.state["status"] = "up_to_date"
                    self.state["latestVersion"] = self.get_current_version()
                    self.state["lastError"] = None
                    self._save_state()
                    return {"ok": True, "message": "System is up to date (no releases published in channel yet).", "ota": self.get_status()}
                self.state["serverStatus"] = "offline"
                self.state["lastCheckedAt"] = now_ts
                self.state["status"] = "failed"
                self.state["lastError"] = f"Update server returned HTTP {exc.code}"
                self._save_state()
                return {"ok": False, "message": self.state["lastError"], "ota": self.get_status()}
            except Exception as exc:
                self.state["serverStatus"] = "offline"
                self.state["lastCheckedAt"] = now_ts
                self.state["status"] = "failed"
                self.state["lastError"] = f"Failed to contact update server: {exc}"
                self._save_state()
                return {"ok": False, "message": self.state["lastError"], "ota": self.get_status()}

            self.state["serverStatus"] = "online"
            self.state["lastCheckedAt"] = now_ts

            valid, reason = self.validate_manifest(manifest, channel)
            if not valid:
                self._clear_offer()
                self.state["status"] = "failed"
                self.state["updateAvailable"] = False
                self.state["lastError"] = reason
                self._save_state()
                return {"ok": False, "message": reason, "ota": self.get_status()}

            cur = self.get_current_version()
            latest = str(manifest["latest_version"])
            self.state["latestVersion"] = latest
            self.state["releaseName"] = str(manifest.get("release_name", ""))
            self.state["releaseDate"] = str(manifest.get("release_date", ""))
            self.state["releaseNotes"] = str(manifest.get("release_notes", ""))
            self.state["mandatory"] = bool(manifest.get("mandatory", False))
            self.state["rebootRequired"] = bool(manifest.get("reboot_required", True))
            self.state["totalBytes"] = int(manifest.get("package_size", 0))
            self.state["manifest"] = manifest
            self.state["lastError"] = None

            if compare_versions(latest, cur) == 0:
                self.state["updateAvailable"] = False
                self.state["status"] = "up_to_date"
                self._save_state()
                return {"ok": True, "message": f"System is up to date (v{cur}).", "ota": self.get_status()}

            final_pkg = self.downloads_dir / f"rltv-os-{channel}-{latest}.pkg"
            part_pkg = self.downloads_dir / f"rltv-os-{channel}-{latest}.pkg.part"
            if final_pkg.is_file() and compute_sha256(final_pkg) == manifest["sha256"]:
                self.state["downloaded"] = True
                self.state["downloadedFile"] = str(final_pkg)
                self.state["downloadedBytes"] = final_pkg.stat().st_size
                self.state["downloadProgress"] = 100
            elif part_pkg.is_file():
                p_size = part_pkg.stat().st_size
                self.state["downloaded"] = False
                self.state["downloadedFile"] = None
                self.state["downloadedBytes"] = p_size
                self.state["downloadProgress"] = int((p_size * 100) / max(1, int(manifest["package_size"])))
            else:
                self.state["downloaded"] = False
                self.state["downloadedFile"] = None
                self.state["downloadedBytes"] = 0
                self.state["downloadProgress"] = 0

            self.state["updateAvailable"] = True
            self.state["status"] = "update_available"
            self._save_state()
            return {"ok": True, "message": f"Update v{latest} is available.", "ota": self.get_status()}

    def check_free_space(self, required_bytes: int) -> Tuple[bool, int]:
        usage = shutil.disk_usage(str(self.work_dir))
        needed = self.min_free_bytes_override if self.min_free_bytes_override is not None else max(required_bytes * 2 + 16 * 1024 * 1024, 64 * 1024 * 1024)
        return usage.free >= needed, usage.free

    def download_update(self, max_bytes_for_test_interrupt: Optional[int] = None) -> Dict[str, Any]:
        with self._lock:
            manifest = self.state.get("manifest")
            channel = self.state.get("channel", "stable")
            if not manifest:
                return {"ok": False, "message": "No update manifest available. Check for updates first.", "ota": self.get_status()}

            valid, reason = self.validate_manifest(manifest, channel)
            if not valid:
                self.state["status"] = "failed"
                self.state["lastError"] = reason
                self._save_state()
                return {"ok": False, "message": reason, "ota": self.get_status()}

            expected_size = int(manifest["package_size"])
            expected_sha = str(manifest["sha256"]).lower()
            version = str(manifest["latest_version"])
            pkg_url = str(manifest["package_url"])

            has_space, free_bytes = self.check_free_space(expected_size)
            if not has_space:
                msg = f"Insufficient disk space: need more space (free={free_bytes} bytes, package={expected_size} bytes)"
                self.state["status"] = "failed"
                self.state["lastError"] = msg
                self._save_state()
                return {"ok": False, "message": msg, "ota": self.get_status()}

            final_pkg = self.downloads_dir / f"rltv-os-{channel}-{version}.pkg"
            part_pkg = self.downloads_dir / f"rltv-os-{channel}-{version}.pkg.part"

            if final_pkg.is_file() and compute_sha256(final_pkg).lower() == expected_sha:
                self.state["downloaded"] = True
                self.state["downloadedFile"] = str(final_pkg)
                self.state["downloadedBytes"] = expected_size
                self.state["downloadProgress"] = 100
                self.state["status"] = "update_available"
                self._save_state()
                return {"ok": True, "message": f"Update v{version} already downloaded and verified.", "ota": self.get_status()}

            existing = part_pkg.stat().st_size if part_pkg.is_file() else 0
            if existing >= expected_size and part_pkg.is_file():
                part_pkg.unlink(missing_ok=True)
                existing = 0

            self.state["status"] = "downloading"
            self.state["lastError"] = None
            self.state["totalBytes"] = expected_size
            self.state["downloadedBytes"] = existing
            self.state["downloadProgress"] = int((existing * 100) / max(1, expected_size))
            self._save_state()

            headers = {"User-Agent": f"RLTV-OTA/{self.get_current_version()} ({self.get_arch()})"}
            mode = "wb"
            if existing > 0:
                headers["Range"] = f"bytes={existing}-"
                mode = "ab"

            try:
                req = urllib.request.Request(pkg_url, headers=headers)
                with urllib.request.urlopen(req, timeout=30.0) as resp:
                    status_code = getattr(resp, "status", 200)
                    if existing > 0 and status_code != 206:
                        existing = 0
                        mode = "wb"
                    written_this_call = 0
                    with part_pkg.open(mode) as fh:
                        while True:
                            chunk_sz = 1024 * 64
                            if max_bytes_for_test_interrupt is not None:
                                rem = max_bytes_for_test_interrupt - written_this_call
                                if rem <= 0:
                                    raise InterruptedError("Simulated download interruption")
                                chunk_sz = min(chunk_sz, rem)
                            chunk = resp.read(chunk_sz)
                            if not chunk:
                                break
                            fh.write(chunk)
                            fh.flush()
                            existing += len(chunk)
                            written_this_call += len(chunk)
                            self.state["downloadedBytes"] = existing
                            self.state["downloadProgress"] = min(100, int((existing * 100) / max(1, expected_size)))
                            # Resume uses the actual .part size, so progress need
                            # not rewrite state.json for every 64 KiB of data.
                            self._published = self.state.copy()
                        if existing < expected_size:
                            raise InterruptedError("Connection closed early")
            except InterruptedError as exc:
                self.state["status"] = "failed"
                self.state["lastError"] = f"Download interrupted at {existing}/{expected_size} bytes (resumable): {exc}"
                self._save_state()
                return {"ok": False, "interrupted": True, "resumable": True, "downloadedBytes": existing, "message": self.state["lastError"], "ota": self.get_status()}
            except Exception as exc:
                self.state["status"] = "failed"
                self.state["lastError"] = f"Download failed (resumable from {existing} bytes): {exc}"
                self._save_state()
                return {"ok": False, "resumable": True, "downloadedBytes": existing, "message": self.state["lastError"], "ota": self.get_status()}

            self.state["status"] = "verifying"
            self._save_state()
            actual_sha = compute_sha256(part_pkg).lower()
            if actual_sha != expected_sha:
                part_pkg.unlink(missing_ok=True)
                self.state["status"] = "failed"
                self.state["downloaded"] = False
                self.state["downloadedBytes"] = 0
                self.state["downloadProgress"] = 0
                self.state["lastError"] = f"SHA-256 checksum mismatch (expected {expected_sha[:12]}..., got {actual_sha[:12]}...)"
                self._save_state()
                return {"ok": False, "message": self.state["lastError"], "ota": self.get_status()}

            os.replace(part_pkg, final_pkg)
            (self.downloads_dir / f"rltv-os-{channel}-{version}.manifest.json").write_text(
                json.dumps(manifest, indent=2), encoding="utf-8"
            )
            self.state["downloaded"] = True
            self.state["downloadedFile"] = str(final_pkg)
            self.state["downloadedBytes"] = expected_size
            self.state["downloadProgress"] = 100
            self.state["status"] = "update_available"
            self.state["lastError"] = None
            self._save_state()
            return {"ok": True, "message": f"Update v{version} downloaded and verified (SHA-256 + Ed25519).", "ota": self.get_status()}

    def install_update(self, target_root: Optional[Path] = None) -> Dict[str, Any]:
        with self._lock:
            manifest = self.state.get("manifest")
            channel = self.state.get("channel", "stable")
            dl_file = self.state.get("downloadedFile")
            if not manifest or not dl_file or not Path(dl_file).is_file():
                return {"ok": False, "message": "No verified update package downloaded.", "ota": self.get_status()}

            self.state["status"] = "verifying"
            self.state["installProgress"] = 10
            self._save_state()

            valid, reason = self.validate_manifest(manifest, channel)
            if not valid:
                self.state["status"] = "failed"
                self.state["lastError"] = reason
                self._save_state()
                return {"ok": False, "message": reason, "ota": self.get_status()}

            if compute_sha256(Path(dl_file)).lower() != str(manifest["sha256"]).lower():
                self.state["status"] = "failed"
                self.state["lastError"] = "Package SHA-256 changed on disk; refusing installation."
                self._save_state()
                return {"ok": False, "message": self.state["lastError"], "ota": self.get_status()}

            has_space, free_bytes = self.check_free_space(int(manifest["package_size"]))
            if not has_space:
                msg = f"Insufficient disk space to stage update (free={free_bytes} bytes)."
                self.state["status"] = "failed"
                self.state["lastError"] = msg
                self._save_state()
                return {"ok": False, "message": msg, "ota": self.get_status()}

            latest_ver = str(manifest["latest_version"])
            manifest_file = self.downloads_dir / f"rltv-os-{channel}-{latest_ver}.manifest.json"
            manifest_file.write_text(json.dumps(manifest, indent=2), encoding="utf-8")

            from_ver = self.get_current_version()
            to_ver = latest_ver
            self.state["status"] = "installing"
            self.state["installProgress"] = 35
            self.state["lastError"] = None
            self._save_state()

            cmd = [
                str(self.apply_helper),
                "--package", str(dl_file),
                "--manifest", str(manifest_file),
                "--pubkey", str(self.public_key_path),
                "--rollback-dir", str(self.rollback_dir),
                "--version-file", str(self.version_file),
                "--target-root", str(target_root or Path("/")),
            ]
            if os.geteuid() != 0 and target_root is None and shutil.which("sudo"):
                cmd = ["sudo", "-n"] + cmd

            res = subprocess.run(cmd, capture_output=True, text=True, timeout=300, check=False)
            if res.returncode != 0:
                err_msg = " | ".join(line.strip() for line in (res.stderr or res.stdout or "Staged installation failed; rolled back.").strip().splitlines() if line.strip())
                self.state["status"] = "failed"
                self.state["installProgress"] = 0
                self.state["lastError"] = err_msg
                self._record_history({
                    "action": "install_failed",
                    "channel": channel,
                    "fromVersion": from_ver,
                    "toVersion": to_ver,
                    "status": "failed_rolled_back",
                    "message": err_msg,
                })
                self._save_state()
                return {"ok": False, "message": err_msg, "ota": self.get_status()}

            self.state["installProgress"] = 100
            reboot_req = bool(manifest.get("reboot_required", True))
            if reboot_req:
                self.state["status"] = "restart_required"
                self.state["pendingRebootVersion"] = to_ver
            else:
                self.state["status"] = "up_to_date"
                self.state["updateAvailable"] = False
            self.state["lastError"] = None
            self._record_history({
                "action": "install_success",
                "channel": channel,
                "fromVersion": from_ver,
                "toVersion": to_ver,
                "status": "restart_required" if reboot_req else "completed",
                "message": f"Staged & installed v{to_ver} cleanly (rollback snapshot saved for v{from_ver}).",
            })
            self._save_state()
            return {
                "ok": True,
                "rebootRequired": reboot_req,
                "message": f"Update v{to_ver} installed cleanly." + (" Restart required to complete update." if reboot_req else ""),
                "ota": self.get_status(),
            }

    def rollback_last_update(self, version: Optional[str] = None, target_root: Optional[Path] = None) -> Dict[str, Any]:
        with self._lock:
            current = self.get_current_version()
            options = self._rollback_candidates()
            if not options or (version is not None and version != options[0]):
                return {"ok": False, "message": "No matching recovery snapshot for this version.", "ota": self.get_status()}
            version = options[0]
            cmd = [
                str(self.apply_helper),
                "--rollback",
                "--rollback-dir", str(self.rollback_dir),
                "--version-file", str(self.version_file),
                "--target-root", str(target_root or Path("/")),
            ]
            if version:
                cmd += ["--rollback-version", version]
            if os.geteuid() != 0 and target_root is None and shutil.which("sudo"):
                cmd = ["sudo", "-n"] + cmd

            res = subprocess.run(cmd, capture_output=True, text=True, timeout=180, check=False)
            if res.returncode != 0:
                msg = (res.stderr or res.stdout or "Rollback failed").strip()
                self.state["lastError"] = msg
                self._save_state()
                return {"ok": False, "message": msg, "ota": self.get_status()}

            restored = self.get_current_version()
            self.state.update({
                "manifest": None, "downloaded": False, "downloadedFile": None,
                "downloadProgress": 0, "installProgress": 0, "updateAvailable": False,
                "pendingRebootVersion": restored, "rebootRequired": True,
                "latestVersion": None, "releaseName": "", "releaseNotes": "",
            })
            self.state["status"] = "restart_required"
            self.state["lastError"] = None
            self._record_history({
                "action": "rollback",
                "channel": self.state.get("channel", "stable"),
                "fromVersion": current,
                "toVersion": restored,
                "status": "rolled_back",
                "message": f"Rolled back system files to snapshot v{restored}.",
            })
            self._save_state()
            return {"ok": True, "restoredVersion": restored, "message": f"Rolled back cleanly to v{restored}.", "ota": self.get_status()}
