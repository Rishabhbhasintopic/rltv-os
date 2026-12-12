"""Ed25519 release metadata signing and verification for RLTV OS OTA."""

import base64
import hashlib
import json
import subprocess
import tempfile
from pathlib import Path
from typing import Dict, Any

try:
    from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey, Ed25519PublicKey
    from cryptography.hazmat.primitives import serialization
    HAS_CRYPTO = True
except ImportError:
    HAS_CRYPTO = False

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


def canonical_manifest_bytes(manifest: Dict[str, Any]) -> bytes:
    """Deterministic canonical JSON serialization of authenticated manifest fields."""
    payload = {k: manifest.get(k) for k in SIGNED_MANIFEST_FIELDS}
    return json.dumps(payload, sort_keys=True, separators=(",", ":"), ensure_ascii=True).encode("utf-8")


def compute_file_sha256(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as fh:
        for chunk in iter(lambda: fh.read(1024 * 1024), b""):
            h.update(chunk)
    return h.hexdigest()


def sign_manifest(manifest: Dict[str, Any], private_key_path: Path) -> str:
    data = canonical_manifest_bytes(manifest)
    if HAS_CRYPTO:
        key = serialization.load_pem_private_key(private_key_path.read_bytes(), password=None)
        if not isinstance(key, Ed25519PrivateKey):
            raise ValueError("OTA signing key must be Ed25519")
        sig = key.sign(data)
        return base64.b64encode(sig).decode("ascii")

    with tempfile.TemporaryDirectory() as td:
        msg_file = Path(td) / "msg.bin"
        sig_file = Path(td) / "sig.bin"
        msg_file.write_bytes(data)
        res = subprocess.run(
            ["openssl", "pkeyutl", "-sign", "-inkey", str(private_key_path), "-rawin", "-in", str(msg_file), "-out", str(sig_file)],
            capture_output=True,
            check=False,
        )
        if res.returncode != 0:
            raise RuntimeError(f"OpenSSL Ed25519 sign failed: {res.stderr.decode(errors='ignore')}")
        return base64.b64encode(sig_file.read_bytes()).decode("ascii")


def verify_manifest_signature(manifest: Dict[str, Any], signature_b64: str, public_key_path: Path) -> bool:
    if not signature_b64 or not public_key_path.exists():
        return False
    try:
        sig = base64.b64decode(signature_b64.encode("ascii"), validate=True)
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
        msg_file = Path(td) / "msg.bin"
        sig_file = Path(td) / "sig.bin"
        msg_file.write_bytes(data)
        sig_file.write_bytes(sig)
        res = subprocess.run(
            ["openssl", "pkeyutl", "-verify", "-pubin", "-inkey", str(public_key_path), "-rawin", "-in", str(msg_file), "-sigfile", str(sig_file)],
            capture_output=True,
            check=False,
        )
        return res.returncode == 0
