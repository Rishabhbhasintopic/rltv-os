#!/usr/bin/env python3
"""
RLTV OS — Administrative OTA Release Publishing CLI (rltv-ota)
Commands:
  rltv-ota publish <package> [--version X.Y.Z] [--channel stable|beta|development] ...
  rltv-ota releases [--channel ...]
  rltv-ota release-info <version> [--channel ...]
  rltv-ota rollback <version> [--channel ...]
  rltv-ota keygen
"""

import argparse
import json
import os
import re
import shutil
import subprocess
import sys
import time
from pathlib import Path

OTA_ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(OTA_ROOT))

from app.crypto import compute_file_sha256, sign_manifest  # noqa: E402
from app.db import OTADatabase, VALID_CHANNELS  # noqa: E402
from app.main import DEFAULT_PUBLIC_BASE_URL, build_manifest  # noqa: E402


def infer_version_and_arch(filename: str):
    ver_match = re.search(r"(\d+\.\d+\.\d+(?:-[a-zA-Z0-9.]+)?)", filename)
    version = ver_match.group(1) if ver_match else ""
    arch = "amd64"
    for cand in ("amd64", "x86_64", "arm64", "aarch64"):
        if cand in filename.lower():
            arch = "amd64" if cand == "x86_64" else ("arm64" if cand == "aarch64" else cand)
            break
    return version, arch


def main() -> int:
    default_data = os.environ.get("RLTV_OTA_DATA_DIR", str(OTA_ROOT / "data"))
    default_key = os.environ.get("RLTV_OTA_PRIVATE_KEY", str(OTA_ROOT / "keys" / "rltv-ota-signing.key"))
    default_pub = os.environ.get("RLTV_OTA_PUBLIC_KEY", str(OTA_ROOT / "keys" / "rltv-ota-signing.pub"))
    default_url = os.environ.get("RLTV_OTA_PUBLIC_URL", DEFAULT_PUBLIC_BASE_URL)

    parser = argparse.ArgumentParser(prog="rltv-ota", description="RLTV OS OTA Release Publishing CLI")
    parser.add_argument("--data-dir", default=default_data, help="OTA server persistent data directory")
    parser.add_argument("--private-key", default=default_key, help="Ed25519 private signing key PEM path")
    parser.add_argument("--public-key", default=default_pub, help="Ed25519 public key PEM path")
    parser.add_argument("--public-url", default=default_url, help="Public OTA HTTPS base URL")

    sub = parser.add_subparsers(dest="cmd", required=True)

    p_pub = sub.add_parser("publish", help="Publish, sign, and activate a new RLTV OS release")
    p_pub.add_argument("package", help="Path to update package (.tar.gz, .tar.zst, .img)")
    p_pub.add_argument("--version", default="", help="Semantic version (auto-detected from filename if omitted)")
    p_pub.add_argument("--channel", default="stable", choices=VALID_CHANNELS, help="Release channel (default: stable)")
    p_pub.add_argument("--arch", default="", help="Target architecture (default: auto-detected/amd64)")
    p_pub.add_argument("--min-version", default="1.0.0", help="Minimum supported OS version")
    p_pub.add_argument("--name", default="", help="Human-readable release name")
    p_pub.add_argument("--notes", default="", help="Release notes text")
    p_pub.add_argument("--notes-file", default="", help="Path to release notes file")
    p_pub.add_argument("--mandatory", action="store_true", help="Mark release as mandatory")
    p_pub.add_argument("--no-reboot", action="store_true", help="Mark release as not requiring reboot")

    p_list = sub.add_parser("releases", help="List published releases")
    p_list.add_argument("--channel", default=None, choices=VALID_CHANNELS)

    p_info = sub.add_parser("release-info", help="Show signed manifest & metadata for a release")
    p_info.add_argument("version")
    p_info.add_argument("--channel", default="stable", choices=VALID_CHANNELS)

    p_rb = sub.add_parser("rollback", help="Roll back a channel latest pointer to a previous release")
    p_rb.add_argument("version")
    p_rb.add_argument("--channel", default="stable", choices=VALID_CHANNELS)

    sub.add_parser("keygen", help="Generate a new Ed25519 signing keypair")

    args = parser.parse_args()
    data_dir = Path(args.data_dir)
    db = OTADatabase(data_dir / "ota.db")

    if args.cmd == "keygen":
        priv = Path(args.private_key)
        pub = Path(args.public_key)
        priv.parent.mkdir(parents=True, exist_ok=True)
        subprocess.run(["openssl", "genpkey", "-algorithm", "ED25519", "-out", str(priv)], check=True)
        os.chmod(priv, 0o600)
        subprocess.run(["openssl", "pkey", "-in", str(priv), "-pubout", "-out", str(pub)], check=True)
        os.chmod(pub, 0o644)
        print(f"Generated Ed25519 keypair:\n  Private (SERVER ONLY): {priv}\n  Public  (EMBED IN TV): {pub}")
        return 0

    if args.cmd == "publish":
        pkg_src = Path(args.package).resolve()
        if not pkg_src.is_file():
            print(f"ERROR: Package file not found: {pkg_src}", file=sys.stderr)
            return 1
        inferred_ver, inferred_arch = infer_version_and_arch(pkg_src.name)
        version = args.version or inferred_ver
        if not version:
            print("ERROR: Could not infer version from filename; pass --version X.Y.Z", file=sys.stderr)
            return 1
        arch = args.arch or inferred_arch
        notes = args.notes
        if args.notes_file:
            notes = Path(args.notes_file).read_text(encoding="utf-8").strip()
        if not notes:
            notes = f"RLTV OS {version} ({args.channel}) release."
        release_name = args.name or f"RLTV OS {version} ({args.channel.title()})"
        release_date = time.strftime("%Y-%m-%d", time.gmtime())

        dest_dir = data_dir / "releases" / args.channel / version
        dest_dir.mkdir(parents=True, exist_ok=True)
        dest_pkg = dest_dir / pkg_src.name
        if pkg_src != dest_pkg:
            shutil.copy2(pkg_src, dest_pkg)

        pkg_size = dest_pkg.stat().st_size
        sha256 = compute_file_sha256(dest_pkg)

        priv_key = Path(args.private_key)
        if not priv_key.is_file():
            print(f"ERROR: Ed25519 private signing key missing: {priv_key}", file=sys.stderr)
            return 1

        base = args.public_url.rstrip("/")
        manifest_unsigned = {
            "product": "RLTV OS",
            "channel": args.channel,
            "latest_version": version,
            "minimum_supported_version": args.min_version,
            "architecture": arch,
            "release_date": release_date,
            "release_name": release_name,
            "release_notes": notes,
            "package_url": f"{base}/api/v1/ota/{args.channel}/releases/{version}/download",
            "package_size": pkg_size,
            "sha256": sha256,
            "mandatory": bool(args.mandatory),
            "reboot_required": not bool(args.no_reboot),
        }
        signature = sign_manifest(manifest_unsigned, priv_key)
        manifest_signed = {**manifest_unsigned, "signature": signature}

        # Persist signed manifest & release notes alongside package
        (dest_dir / "manifest.json").write_text(json.dumps(manifest_signed, indent=2), encoding="utf-8")
        (dest_dir / "release-notes.txt").write_text(notes + "\n", encoding="utf-8")

        db.publish_release(
            {
                "product": "RLTV OS",
                "channel": args.channel,
                "version": version,
                "minimum_supported_version": args.min_version,
                "architecture": arch,
                "release_date": release_date,
                "release_name": release_name,
                "release_notes": notes,
                "filename": pkg_src.name,
                "package_size": pkg_size,
                "sha256": sha256,
                "signature": signature,
                "mandatory": bool(args.mandatory),
                "reboot_required": not bool(args.no_reboot),
            },
            set_active=True,
        )
        print(json.dumps(manifest_signed, indent=2))
        return 0

    if args.cmd == "releases":
        rows = db.list_releases(args.channel)
        if not rows:
            print("No releases published.")
            return 0
        for r in rows:
            active_tag = "*ACTIVE*" if r["is_active"] else "        "
            print(f"{active_tag} [{r['channel']:11s}] v{r['version']:10s} arch={r['architecture']} size={r['package_size']} sha256={r['sha256'][:12]}... date={r['release_date']}")
        return 0

    if args.cmd == "release-info":
        rec = db.get_release(args.channel, args.version)
        if not rec:
            print(f"ERROR: Release {args.version} not found in channel {args.channel}", file=sys.stderr)
            return 1
        print(json.dumps(build_manifest(rec, args.public_url), indent=2))
        return 0

    if args.cmd == "rollback":
        try:
            rec = db.rollback_to(args.channel, args.version)
        except KeyError as exc:
            print(f"ERROR: {exc}", file=sys.stderr)
            return 1
        print(f"Rolled back channel {args.channel} active release to v{rec['version']}.")
        print(json.dumps(build_manifest(rec, args.public_url), indent=2))
        return 0

    return 1


if __name__ == "__main__":
    raise SystemExit(main())
