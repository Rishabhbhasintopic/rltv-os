"""RLTV OS Production OTA Update Server (FastAPI)."""

import os
import re
import time
from pathlib import Path
from typing import Any, Dict, Iterator, Optional

from fastapi import FastAPI, HTTPException, Request, Response
from fastapi.responses import JSONResponse, PlainTextResponse, StreamingResponse
from fastapi.staticfiles import StaticFiles

from .db import OTADatabase, VALID_CHANNELS

DEFAULT_PUBLIC_BASE_URL = "https://rltvota.rishabhslab.in"


def build_manifest(rec: Dict[str, Any], public_base_url: str) -> Dict[str, Any]:
    base = public_base_url.rstrip("/")
    ch = rec["channel"]
    ver = rec["version"]
    return {
        "product": rec["product"],
        "channel": ch,
        "latest_version": ver,
        "minimum_supported_version": rec["minimum_supported_version"],
        "architecture": rec.get("architecture", "amd64"),
        "release_date": rec["release_date"],
        "release_name": rec["release_name"],
        "release_notes": rec["release_notes"],
        "package_url": f"{base}/api/v1/ota/{ch}/releases/{ver}/download",
        "package_size": int(rec["package_size"]),
        "sha256": rec["sha256"],
        "signature": rec["signature"],
        "mandatory": bool(rec["mandatory"]),
        "reboot_required": bool(rec["reboot_required"]),
    }


def create_app(
    data_dir: Optional[Path] = None,
    public_base_url: Optional[str] = None,
) -> FastAPI:
    base_data = Path(data_dir or os.environ.get("RLTV_OTA_DATA_DIR", "/data"))
    releases_dir = base_data / "releases"
    releases_dir.mkdir(parents=True, exist_ok=True)
    db = OTADatabase(base_data / "ota.db")
    pub_url = (public_base_url or os.environ.get("RLTV_OTA_PUBLIC_URL", DEFAULT_PUBLIC_BASE_URL)).rstrip("/")

    app = FastAPI(title="RLTV OS OTA Update Server", version="1.0.0")
    app.state.db = db
    app.state.releases_dir = releases_dir
    app.state.public_base_url = pub_url

    def _validate_channel(channel: str) -> str:
        ch = channel.lower().strip()
        if ch not in VALID_CHANNELS:
            raise HTTPException(status_code=404, detail=f"Unknown update channel: {channel}")
        return ch

    @app.get("/api/v1/ota/health")
    def health() -> Dict[str, Any]:
        counts = {ch: len(db.list_releases(ch)) for ch in VALID_CHANNELS}
        latest = {ch: (db.get_latest(ch) or {}).get("version") for ch in VALID_CHANNELS}
        return {
            "status": "ok",
            "service": "rltv-ota-server",
            "publicUrl": pub_url,
            "timestamp": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
            "channels": VALID_CHANNELS,
            "releaseCounts": counts,
            "latestVersions": latest,
        }

    @app.get("/api/v1/ota/{channel}/manifest.json")
    def get_manifest(channel: str) -> JSONResponse:
        ch = _validate_channel(channel)
        rec = db.get_latest(ch)
        if not rec:
            raise HTTPException(status_code=404, detail=f"No active release published for channel {ch}")
        return JSONResponse(
            content=build_manifest(rec, pub_url),
            headers={"Cache-Control": "no-store, max-age=0"},
        )

    @app.get("/api/v1/ota/{channel}/releases/latest")
    def get_latest_release(channel: str) -> Dict[str, Any]:
        ch = _validate_channel(channel)
        rec = db.get_latest(ch)
        if not rec:
            raise HTTPException(status_code=404, detail=f"No active release for channel {ch}")
        return build_manifest(rec, pub_url)

    @app.get("/api/v1/ota/{channel}/releases/{version}")
    def get_release(channel: str, version: str) -> Dict[str, Any]:
        ch = _validate_channel(channel)
        rec = db.get_release(ch, version)
        if not rec:
            raise HTTPException(status_code=404, detail=f"Release {version} not found in channel {ch}")
        manifest = build_manifest(rec, pub_url)
        manifest["is_active"] = bool(rec["is_active"])
        return manifest

    @app.get("/api/v1/ota/{channel}/releases/{version}/notes")
    def get_release_notes(channel: str, version: str) -> Response:
        ch = _validate_channel(channel)
        rec = db.get_release(ch, version)
        if not rec:
            raise HTTPException(status_code=404, detail=f"Release {version} not found in channel {ch}")
        return PlainTextResponse(content=rec["release_notes"])

    @app.get("/api/v1/ota/{channel}/history")
    def get_channel_history(channel: str) -> Dict[str, Any]:
        ch = _validate_channel(channel)
        return {
            "channel": ch,
            "releases": [build_manifest(r, pub_url) for r in db.list_releases(ch)],
            "audit": db.get_history(ch),
        }

    @app.get("/api/v1/ota/{channel}/releases/{version}/download")
    def download_release(channel: str, version: str, request: Request) -> StreamingResponse:
        ch = _validate_channel(channel)
        rec = db.get_release(ch, version)
        if not rec:
            raise HTTPException(status_code=404, detail=f"Release {version} not found in channel {ch}")
        pkg_path = releases_dir / ch / version / rec["filename"]
        if not pkg_path.is_file():
            raise HTTPException(status_code=404, detail="Release package file missing on server")

        file_size = pkg_path.stat().st_size
        range_header = request.headers.get("range")
        start = 0
        end = file_size - 1
        status_code = 200

        if range_header:
            m = re.match(r"^bytes=(\d*)-(\d*)$", range_header.strip())
            if not m:
                raise HTTPException(status_code=416, detail="Invalid Range header")
            s_str, e_str = m.groups()
            if s_str:
                start = int(s_str)
            if e_str:
                end = min(int(e_str), file_size - 1)
            if start >= file_size or start > end:
                raise HTTPException(
                    status_code=416,
                    detail="Requested range not satisfiable",
                    headers={"Content-Range": f"bytes */{file_size}"},
                )
            status_code = 206

        content_length = (end - start) + 1

        def file_iterator() -> Iterator[bytes]:
            with pkg_path.open("rb") as fh:
                fh.seek(start)
                remaining = content_length
                while remaining > 0:
                    chunk = fh.read(min(1024 * 256, remaining))
                    if not chunk:
                        break
                    remaining -= len(chunk)
                    yield chunk

        headers = {
            "Accept-Ranges": "bytes",
            "Content-Length": str(content_length),
            "Content-Disposition": f"attachment; filename=\"{rec['filename']}\"",
            "X-RLTV-SHA256": rec["sha256"],
            "X-RLTV-Version": version,
        }
        if status_code == 206:
            headers["Content-Range"] = f"bytes {start}-{end}/{file_size}"

        return StreamingResponse(
            file_iterator(),
            status_code=status_code,
            media_type="application/octet-stream",
            headers=headers,
        )

    iso_dir = base_data / "iso"
    iso_dir.mkdir(parents=True, exist_ok=True)

    @app.api_route("/api/v1/iso/{filename}", methods=["GET", "HEAD"])
    def download_iso(filename: str, request: Request) -> Response:
        if not re.match(r"^[A-Za-z0-9._-]+\.(iso|sha256)$", filename):
            raise HTTPException(status_code=400, detail="Invalid ISO filename")
        target = (iso_dir / filename).resolve()
        if not target.is_file():
            raise HTTPException(status_code=404, detail="ISO file not found")
        file_size = target.stat().st_size
        if filename.endswith(".sha256"):
            return PlainTextResponse(target.read_text(encoding="utf-8"))
        range_header = request.headers.get("range")
        start, end, status_code = 0, file_size - 1, 200
        if range_header:
            m = re.match(r"^bytes=(\d*)-(\d*)$", range_header.strip())
            if not m:
                raise HTTPException(status_code=416, detail="Invalid Range header")
            s_str, e_str = m.groups()
            if s_str:
                start = int(s_str)
            if e_str:
                end = min(int(e_str), file_size - 1)
            if start >= file_size or start > end:
                raise HTTPException(status_code=416, detail="Range not satisfiable", headers={"Content-Range": f"bytes */{file_size}"})
            status_code = 206
        content_length = (end - start) + 1
        headers = {
            "Accept-Ranges": "bytes",
            "Content-Length": str(content_length),
            "Content-Disposition": f"attachment; filename=\"{filename}\"",
        }
        if status_code == 206:
            headers["Content-Range"] = f"bytes {start}-{end}/{file_size}"
        if request.method == "HEAD":
            return Response(status_code=status_code, media_type="application/octet-stream", headers=headers)
        def _iter() -> Iterator[bytes]:
            with target.open("rb") as fh:
                fh.seek(start)
                rem = content_length
                while rem > 0:
                    chunk = fh.read(min(1024 * 512, rem))
                    if not chunk:
                        break
                    rem -= len(chunk)
                    yield chunk
        return StreamingResponse(_iter(), status_code=status_code, media_type="application/octet-stream", headers=headers)

    website_dir = Path(os.environ.get("RLTV_WEBSITE_DIR", str(Path(__file__).resolve().parents[2] / "website")))
    if website_dir.is_dir():
        app.mount("/", StaticFiles(directory=str(website_dir), html=True), name="rltv_website")

    return app


app = create_app()
