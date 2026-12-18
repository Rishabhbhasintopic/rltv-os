#!/usr/bin/env python3
"""
RLTV OS 1.1 — Universal Search Engine (Provider Adapters) & Watchlist / Continue Watching
Never scrapes private APIs or bypasses authentication. Provides native search shortcuts
for external streaming providers alongside live search across local apps, websites,
watchlist, recent activity, and local media folders.
"""

import logging
import os
import secrets
import urllib.parse
from pathlib import Path
from typing import Any, Dict, List, Optional

from rltv_database import RLTVDatabase, utc_now_iso
from rltv_website_manager import WebsiteManager

logger = logging.getLogger("rltv-search")

MEDIA_EXTENSIONS = {".mp4", ".mkv", ".avi", ".mov", ".webm", ".mp3", ".flac", ".m4a", ".wav"}


class WatchlistAndSearchService:
    def __init__(self, db: RLTVDatabase, websites: WebsiteManager, app_registry: Dict[str, Dict[str, str]]) -> None:
        self.db = db
        self.websites = websites
        self.app_registry = app_registry
        self.local_media_dirs = [
            Path("/home/rltv/Videos"),
            Path("/home/rltv/Music"),
            Path("/media"),
            Path("/mnt"),
        ]

    # ------------------------------------------------------------------
    # Watchlist CRUD
    # ------------------------------------------------------------------
    def list_watchlist(self, include_completed: bool = True) -> List[Dict[str, Any]]:
        sql = "SELECT * FROM watchlist" + ("" if include_completed else " WHERE completed = 0") + " ORDER BY completed ASC, last_accessed_at DESC"
        rows = self.db.query_all(sql)
        return [
            {
                "id": str(r["id"]),
                "title": str(r["title"]),
                "provider": str(r["provider"]),
                "url": str(r["url"]),
                "appId": str(r["app_id"]),
                "thumbnailUrl": str(r["thumbnail_url"]),
                "notes": str(r["notes"]),
                "completed": bool(r["completed"]),
                "progressLabel": str(r["progress_label"]),
                "addedAt": str(r["added_at"]),
                "lastAccessedAt": str(r["last_accessed_at"]),
            }
            for r in rows
        ]

    def add_watchlist_item(self, payload: Dict[str, Any]) -> Dict[str, Any]:
        title = str(payload.get("title", "")).strip()
        if not title:
            return {"ok": False, "message": "Title is required"}
        wid = str(payload.get("id") or f"wl-{secrets.token_hex(4)}")
        provider = str(payload.get("provider", "custom")).strip() or "custom"
        url = str(payload.get("url", "")).strip()
        app_id = str(payload.get("appId", "")).strip()
        thumb = str(payload.get("thumbnailUrl", "")).strip()
        notes = str(payload.get("notes", "")).strip()[:400]
        progress = str(payload.get("progressLabel", "")).strip()[:80]
        now = utc_now_iso()
        self.db.execute(
            """
            INSERT INTO watchlist (
                id, title, provider, url, app_id, thumbnail_url, notes,
                completed, progress_label, added_at, last_accessed_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?)
            ON CONFLICT(id) DO UPDATE SET
                title = excluded.title,
                provider = excluded.provider,
                url = excluded.url,
                app_id = excluded.app_id,
                notes = excluded.notes,
                progress_label = excluded.progress_label,
                last_accessed_at = excluded.last_accessed_at
            """,
            (wid, title, provider, url, app_id, thumb, notes, progress, now, now),
        )
        return {"ok": True, "id": wid, "items": self.list_watchlist(), "message": f"Added '{title}' to Watchlist"}

    def update_watchlist_item(self, item_id: str, payload: Dict[str, Any]) -> Dict[str, Any]:
        cur = self.db.query_one("SELECT * FROM watchlist WHERE id = ?", (item_id,))
        if not cur:
            return {"ok": False, "message": "Watchlist item not found"}
        completed = 1 if payload.get("completed", bool(cur["completed"])) else 0
        notes = str(payload.get("notes", cur["notes"]))[:400]
        progress = str(payload.get("progressLabel", cur["progress_label"]))[:80]
        self.db.execute(
            "UPDATE watchlist SET completed = ?, notes = ?, progress_label = ?, last_accessed_at = ? WHERE id = ?",
            (completed, notes, progress, utc_now_iso(), item_id),
        )
        return {"ok": True, "items": self.list_watchlist()}

    def remove_watchlist_item(self, item_id: str) -> Dict[str, Any]:
        self.db.execute("DELETE FROM watchlist WHERE id = ?", (item_id,))
        return {"ok": True, "items": self.list_watchlist(), "message": "Removed from Watchlist"}

    # ------------------------------------------------------------------
    # Recently Opened / Continue Watching
    # ------------------------------------------------------------------
    def record_activity(
        self,
        kind: str,
        item_id: str,
        title: str,
        provider: str = "",
        url: str = "",
        thumbnail_url: str = "",
    ) -> None:
        rec_id = f"{kind}:{item_id}"
        self.db.execute(
            """
            INSERT INTO recent_activity (id, kind, item_id, title, provider, url, thumbnail_url, accessed_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(id) DO UPDATE SET
                title = excluded.title,
                provider = excluded.provider,
                url = excluded.url,
                thumbnail_url = excluded.thumbnail_url,
                accessed_at = excluded.accessed_at
            """,
            (rec_id, kind, item_id, title, provider, url, thumbnail_url, utc_now_iso()),
        )

    def get_recent_activity(self, kind: Optional[str] = None, limit: int = 16) -> List[Dict[str, Any]]:
        if kind:
            rows = self.db.query_all(
                "SELECT * FROM recent_activity WHERE kind = ? ORDER BY accessed_at DESC LIMIT ?",
                (kind, limit),
            )
        else:
            rows = self.db.query_all(
                "SELECT * FROM recent_activity ORDER BY accessed_at DESC LIMIT ?",
                (limit,),
            )
        return [
            {
                "id": str(r["id"]),
                "kind": str(r["kind"]),
                "itemId": str(r["item_id"]),
                "title": str(r["title"]),
                "provider": str(r["provider"]),
                "url": str(r["url"]),
                "thumbnailUrl": str(r["thumbnail_url"]),
                "accessedAt": str(r["accessed_at"]),
            }
            for r in rows
        ]

    # ------------------------------------------------------------------
    # Local Media Scanner (safe bounded walk)
    # ------------------------------------------------------------------
    def scan_local_media(self, query: str = "", limit: int = 24) -> List[Dict[str, Any]]:
        q = query.strip().lower()
        found: List[Dict[str, Any]] = []
        for root in self.local_media_dirs:
            if not root.exists() or not root.is_dir():
                continue
            try:
                for dirpath, _, filenames in os.walk(root):
                    depth = len(Path(dirpath).relative_to(root).parts)
                    if depth > 3:
                        continue
                    for fn in sorted(filenames):
                        p = Path(dirpath) / fn
                        if p.suffix.lower() not in MEDIA_EXTENSIONS:
                            continue
                        if q and q not in fn.lower():
                            continue
                        found.append({
                            "id": f"local:{p}",
                            "title": p.stem,
                            "filename": fn,
                            "path": str(p),
                            "provider": "Local Media",
                            "appId": "kodi",
                        })
                        if len(found) >= limit:
                            return found
            except OSError:
                continue
        return found

    # ------------------------------------------------------------------
    # Provider-Adapter Universal Search
    # ------------------------------------------------------------------
    def universal_search(self, query: str, record_history: bool = True) -> Dict[str, Any]:
        q = (query or "").strip()
        ql = q.lower()
        if q and record_history:
            self.db.execute(
                "INSERT INTO search_history (query, provider, created_at) VALUES (?, 'all', ?)",
                (q[:160], utc_now_iso()),
            )

        # Provider 1: Installed Apps
        apps_res = []
        for aid, meta in self.app_registry.items():
            if not ql or ql in meta["name"].lower() or ql in aid.lower():
                apps_res.append({
                    "id": f"app:{aid}",
                    "kind": "app",
                    "appId": aid,
                    "title": meta["name"],
                    "provider": "Installed App",
                    "url": meta.get("url", ""),
                })

        # Provider 2: Saved Websites
        web_res = []
        for w in self.websites.list_websites(include_disabled=False):
            if not ql or ql in w["name"].lower() or ql in w["url"].lower():
                web_res.append({
                    "id": f"web:{w['id']}",
                    "kind": "website",
                    "websiteId": w["id"],
                    "title": w["name"],
                    "provider": "Web App",
                    "url": w["url"],
                    "iconUrl": w["iconUrl"],
                })

        # Provider 3: Watchlist
        wl_res = [
            {**item, "kind": "watchlist"}
            for item in self.list_watchlist()
            if not ql or ql in item["title"].lower() or ql in item["provider"].lower()
        ]

        # Provider 4: Recently Opened
        recent_res = [
            item
            for item in self.get_recent_activity(limit=12)
            if not ql or ql in item["title"].lower()
        ]

        # Provider 5: Local Media
        media_res = self.scan_local_media(query=q, limit=12)

        # Provider 6: Legitimate Native External Search Shortcuts (never scrapes private APIs!)
        external_shortcuts = []
        if q:
            enc = urllib.parse.quote_plus(q)
            external_shortcuts = [
                {
                    "id": "ext:youtube",
                    "kind": "external_search",
                    "provider": "YouTube TV",
                    "appId": "youtube",
                    "title": f"Search YouTube for \"{q}\"",
                    "url": f"https://www.youtube.com/tv#/search?q={enc}",
                },
                {
                    "id": "ext:netflix",
                    "kind": "external_search",
                    "provider": "Netflix",
                    "appId": "netflix",
                    "title": f"Search Netflix for \"{q}\"",
                    "url": f"https://www.netflix.com/search?q={enc}",
                },
                {
                    "id": "ext:prime",
                    "kind": "external_search",
                    "provider": "Prime Video",
                    "appId": "primevideo",
                    "title": f"Search Prime Video for \"{q}\"",
                    "url": f"https://www.primevideo.com/search?phrase={enc}",
                },
                {
                    "id": "ext:spotify",
                    "kind": "external_search",
                    "provider": "Spotify",
                    "appId": "spotify",
                    "title": f'Search Spotify for "{q}"',
                    "url": f"https://open.spotify.com/search/{urllib.parse.quote(q, safe='')}",
                },
                {
                    "id": "ext:web",
                    "kind": "external_search",
                    "provider": "Google Search",
                    "appId": "browser",
                    "title": f"Search Web for \"{q}\"",
                    "url": f"https://www.google.com/search?q={enc}",
                },
            ]

        history = [
            str(r["query"])
            for r in self.db.query_all("SELECT DISTINCT query FROM search_history ORDER BY id DESC LIMIT 8")
        ]

        return {
            "query": q,
            "providers": {
                "apps": apps_res,
                "websites": web_res,
                "watchlist": wl_res,
                "recent": recent_res,
                "localMedia": media_res,
                "externalShortcuts": external_shortcuts,
            },
            "recentSearches": history,
        }
