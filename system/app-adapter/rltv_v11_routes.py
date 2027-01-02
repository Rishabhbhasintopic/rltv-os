#!/usr/bin/env python3
"""
RLTV OS 1.1 — Unified Backend Route Registrar
Mounts all 1.1 subsystems (SQLite DB, Streaming/YouTube/Netflix/Hotstar Diagnostics,
Website Manager, Voice Assistant, Remote 2.0 Diagnostics, Universal Search,
Watchlist & Continue Watching, Signed App Store, Home Assistant, Performance Center,
Network & A/V Diagnostics, Weather, and PIN-protected Phone Companion) directly onto
the existing aiohttp application on 127.0.0.1:8765 (and optional LAN Companion bind).
"""

import asyncio
import glob
import ipaddress
import json
import logging
import os
import re
import urllib.parse
from pathlib import Path
from typing import Any, Dict, List

from aiohttp import web

from rltv_phone import PhonePairing, PhonePresence
from rltv_phone_input import TVInput
from rltv_database import RLTVDatabase
from rltv_website_manager import WebsiteManager, DEFAULT_WEBSITE_TEMPLATES, validate_web_url
from rltv_app_store import RLTVAppStore
from rltv_home_assistant import HomeAssistantClient
from rltv_streaming_engine import StreamingEngine
from rltv_search_watchlist import WatchlistAndSearchService
from rltv_performance_network import PerformanceAndNetworkService
from rltv_voice_engine import VoiceAssistantEngine

logger = logging.getLogger("rltv-v11")

PHONE_OPTIONS = {
    "phoneVisibility": ("automatic", "always"),
    "phoneAppearance": ("titanium", "graphite", "contrast"),
    "phoneSize": ("standard", "large", "extra"),
    "phoneNotifications": (True, False),
}

DEFAULT_HOME_CONFIG: Dict[str, Any] = {
    **{name: values[0] for name, values in PHONE_OPTIONS.items()},
    "appOrder": [],
    "sectionOrder": ["hero", "pinned", "recent", "continue_watching", "websites", "quick_bar"],
    "hiddenSections": [],
    "defaultStartupApp": "launcher",
    "resumeLastApp": False,
    "greetingName": "",
    "weatherCity": "New Delhi",
    "weatherRegion": "",
    "weatherLat": 28.6139,
    "weatherLon": 77.2090,
    "weatherUnits": "C",
    "screensaverMode": "clock_waves",  # clock_waves | weather | calendar | music | smarthome | network | minimal_clock | scenic
    "ambient": {},
    "screensaverWidgets": ["clock", "date", "weather"],
}


def _discover_remotes_and_batteries() -> Dict[str, Any]:
    devices: List[Dict[str, Any]] = []
    try:
        import evdev
        for p in evdev.list_devices():
            try:
                d = evdev.InputDevice(p)
                devices.append({"path": p, "name": d.name, "phys": d.phys or "", "connected": True})
            except Exception:
                continue
    except Exception:
        pass

    batteries: List[Dict[str, Any]] = []
    for cap_file in sorted(glob.glob("/sys/class/power_supply/*hid*/capacity")):
        try:
            ps_dir = Path(cap_file).parent
            pct = int(Path(cap_file).read_text().strip())
            status_p = ps_dir / "status"
            status = status_p.read_text().strip() if status_p.exists() else "Unknown"
            batteries.append({"device": ps_dir.name, "percent": pct, "status": status})
        except Exception:
            continue

    return {"devices": devices, "batteries": batteries}


def register_v11_subsystems(app: web.Application, manager: Any, app_registry: Dict[str, Dict[str, str]]) -> Dict[str, Any]:
    db = RLTVDatabase()
    websites = WebsiteManager(db)
    store = RLTVAppStore(db, websites)
    ha = HomeAssistantClient()
    streaming = StreamingEngine(db)
    phones = PhonePairing(db)
    try:
        grace = int(os.environ.get("RLTV_PHONE_GRACE_SECONDS", "6"))
    except ValueError:
        grace = 6
    presence = PhonePresence(phones, manager.broadcast, grace=max(5, min(8, grace)))
    app.on_shutdown.append(presence.shutdown)
    phone_input = TVInput(manager)
    app.on_cleanup.append(phone_input.close)
    app.router.add_post("/api/connectivity/edit/{ticket}", phone_input.take_edit)
    app.router.add_post("/api/connectivity/edit/{ticket}/result", phone_input.finish_edit)
    search_wl = WatchlistAndSearchService(db, websites, app_registry)
    perf_net = PerformanceAndNetworkService()
    voice = VoiceAssistantEngine(db)

    ctx = {
        "db": db,
        "websites": websites,
        "store": store,
        "ha": ha,
        "streaming": streaming,
        "search_wl": search_wl,
        "perf_net": perf_net,
        "voice": voice,
        "presence": presence,
    }
    app["rltv_v11"] = ctx
    manager.v11 = ctx

    def get_home_config() -> Dict[str, Any]:
        saved = db.get_namespace("home")
        out = dict(DEFAULT_HOME_CONFIG)
        out.update(saved)
        return out

    async def execute_voice_intent(intent_obj, confirmed: bool = False) -> Dict[str, Any]:
        if intent_obj.requires_confirmation and not confirmed:
            token = voice.create_confirmation(intent_obj)
            res = {
                "ok": True,
                "requiresConfirmation": True,
                "confirmToken": token,
                "confirmationPrompt": intent_obj.confirmation_prompt,
                "intent": intent_obj.intent,
                "transcript": intent_obj.raw_text,
                "message": intent_obj.confirmation_prompt,
            }
            await manager.broadcast({"type": "VOICE_STATE", **res})
            return res

        kind = intent_obj.intent
        p = intent_obj.params
        msg = intent_obj.description or "Command executed"
        extra: Dict[str, Any] = {}

        if kind == "launch_app":
            aid = str(p["appId"])
            lres = manager.launch_app(aid, spawn_real_process=True)
            streaming.record_app_launch(aid)
            search_wl.record_activity("app", aid, app_registry.get(aid, {}).get("name", aid), "App")
            if not lres.get("supervised") and lres.get("navigateUrl"):
                await manager.broadcast({"type": "NAVIGATE_URL", "url": lres["navigateUrl"]})
            msg = f"Opening {app_registry.get(aid, {}).get('name', aid)}"
        elif kind == "open_home_assistant":
            ha_stat = ha.get_public_status()
            site = websites.find_by_name("home assistant")
            if site:
                websites.record_launch(site["id"])
                manager.request_supervisor_switch(f"web:{site['id']}", query="", reason="VOICE_LAUNCH")
                msg = f"Opening {site['name']}"
            elif ha_stat["configured"]:
                manager.request_supervisor_switch("browser", query=ha_stat["serverUrl"], reason="VOICE_LAUNCH")
                msg = "Opening Home Assistant dashboard"
            else:
                await manager.broadcast({"type": "UI_NAVIGATE_TAB", "tab": "settings", "category": "smarthome"})
                msg = "Opening Smart Home setup"
        elif kind == "open_website_or_app":
            target = str(p["target"])
            site = websites.find_by_name(target)
            if site:
                websites.record_launch(site["id"])
                search_wl.record_activity("website", site["id"], site["name"], "Web App", site["url"], site["iconUrl"])
                manager.request_supervisor_switch(f"web:{site['id']}", query="", reason="VOICE_LAUNCH")
                msg = f"Opening {site['name']}"
            else:
                await manager.broadcast({"type": "UI_SEARCH", "query": target})
                msg = f"Searching TV for '{target}'"
        elif kind == "search_youtube":
            q = str(p["query"])
            url = f"https://www.youtube.com/tv#/search?q={urllib.parse.quote_plus(q)}"
            manager.request_supervisor_switch("youtube", query=url, reason="VOICE_SEARCH")
            search_wl.record_activity("search", f"yt:{q}", f"YouTube: {q}", "YouTube", url)
            msg = f"Searching YouTube for '{q}'"
        elif kind == "search_web":
            q = str(p["query"])
            url = f"https://www.google.com/search?q={urllib.parse.quote_plus(q)}"
            manager.request_supervisor_switch("browser", query=url, reason="VOICE_SEARCH")
            msg = f"Searching web for '{q}'"
        elif kind == "universal_search":
            q = str(p["query"])
            await manager.broadcast({"type": "UI_SEARCH", "query": q})
            msg = f"Searching for '{q}'"
        elif kind == "set_volume":
            vres = await manager.io.change(manager.set_audio_volume, volume=int(p["percent"]))
            await manager.broadcast({"type": "VOLUME_OSD", **vres})
            msg = f"Volume set to {vres['volumePercent']}%"
        elif kind == "adjust_volume":
            vres = await manager.io.change(manager.set_audio_volume, delta=int(p["delta"]))
            await manager.broadcast({"type": "VOLUME_OSD", **vres})
            msg = f"Volume {vres['volumePercent']}%"
        elif kind == "toggle_mute":
            vres = await manager.io.change(manager.set_audio_volume, toggle_mute=True)
            await manager.broadcast({"type": "VOLUME_OSD", **vres})
            msg = "Muted" if vres["muted"] else f"Unmuted ({vres['volumePercent']}%)"
        elif kind == "set_brightness":
            bres = await manager.io.change(manager.set_brightness, percent=int(p["percent"]))
            await manager.broadcast({"type": "BRIGHTNESS_OSD", **bres})
            msg = f"Brightness set to {bres['brightnessPercent']}%"
        elif kind == "adjust_brightness":
            bres = await manager.io.change(manager.set_brightness, delta=int(p["delta"]))
            await manager.broadcast({"type": "BRIGHTNESS_OSD", **bres})
            msg = f"Brightness {bres['brightnessPercent']}%"
        elif kind == "set_theme":
            t = str(p["theme"])
            await manager.io.change(manager.update_display_settings, theme_mode="manual", theme=t)
            await manager.broadcast({"type": "THEME_CHANGE", "theme": manager.theme, "themeMode": "manual"})
            msg = f"Switched to {'Dark' if t == 'dark' else 'Light'} Mode"
        elif kind == "set_theme_mode":
            await manager.io.change(manager.update_display_settings, theme_mode="auto")
            await manager.broadcast({"type": "THEME_CHANGE", "theme": manager.theme, "themeMode": "auto"})
            msg = "Auto Night Mode enabled"
        elif kind == "switch_audio_output":
            ares = await manager.io.change(manager.cycle_next_audio_sink)
            if ares.get("ok"):
                await manager.broadcast({
                    "type": "VOLUME_OSD",
                    "volumePercent": ares["volumePercent"],
                    "muted": ares["muted"],
                    "activeAudioSink": ares["activeSink"],
                    "theme": manager.theme,
                })
                msg = f"Audio output: {ares['activeSink']}"
            else:
                msg = str(ares.get("message", "No alternate audio output"))
        elif kind == "go_home":
            manager.handle_home_transition(source="voice", raw_key="VOICE_HOME")
            msg = "Returning Home"
        elif kind == "go_back":
            await manager.broadcast({"type": "REMOTE_KEY", "action": "BACK", "normalizedAction": "BACK"})
            msg = "Navigating back"
        elif kind == "restart_app":
            active = manager.get_active_supervised_app()
            manager.restart_app_gracefully(active)
            msg = f"Restarting {active}"
        elif kind == "start_screensaver":
            await manager.broadcast({"type": "UI_START_SCREENSAVER"})
            msg = "Starting Ambient Screensaver"
        elif kind == "open_tab":
            await manager.broadcast({"type": "UI_NAVIGATE_TAB", "tab": str(p["tab"])})
            msg = f"Opening {p['tab']}"
        elif kind == "smart_home_control":
            hres = ha.execute_voice_command(str(p["target"]), bool(p["turnOn"]))
            msg = str(hres.get("message", "Smart home command sent"))
            extra["smartHome"] = hres
        elif kind in ("system_power_off", "system_reboot"):
            act = str(p["action"])
            asyncio.get_event_loop().run_in_executor(None, manager.graceful_power, act)
            msg = "Shutting down RLTV OS..." if act == "shutdown" else "Restarting RLTV OS..."
        else:
            return {
                "ok": False,
                "intent": "unknown",
                "transcript": intent_obj.raw_text,
                "message": f"Didn't recognize '{intent_obj.raw_text}'. Try 'Open YouTube' or 'Set volume to 50%'.",
            }

        voice.last_transcript = intent_obj.raw_text
        voice.last_intent = kind
        voice.last_response = msg
        voice.last_updated_at = (await manager.io.probe("telemetry", manager.get_telemetry)).get("timestamp", "")
        result = {
            "ok": True,
            "intent": kind,
            "transcript": intent_obj.raw_text,
            "message": msg,
            "requiresConfirmation": False,
            **extra,
        }
        await manager.broadcast({"type": "VOICE_STATE", **result})
        return result

    # ------------------------------------------------------------------
    # Route Handlers
    # ------------------------------------------------------------------
    async def handle_home_config_get(request: web.Request) -> web.Response:
        return web.json_response({"ok": True, "config": get_home_config()})

    async def handle_home_config_post(request: web.Request) -> web.Response:
        body = await request.json()
        if not isinstance(body, dict):
            return web.json_response({"ok": False, "error": "Expected a settings object"}, status=400)
        if "appOrder" in body:
            order = body["appOrder"]
            if (not isinstance(order, list) or len(order) > 128
                    or not all(isinstance(item, str) and re.fullmatch(r"[a-zA-Z0-9._-]{1,64}", item)
                               for item in order)
                    or len(set(order)) != len(order)):
                return web.json_response({"ok": False, "error": "Invalid app order"}, status=400)
        for k, options in PHONE_OPTIONS.items():
            if k in body and (type(body[k]) is not type(options[0]) or body[k] not in options):
                return web.json_response({"ok": False, "error": "Invalid phone preference"}, status=400)
        for key, limit in (("greetingName", 48), ("weatherCity", 100), ("weatherRegion", 200)):
            if key in body:
                value = body[key]
                if not isinstance(value, str) or len(value.strip()) > limit or not value.strip().isprintable():
                    return web.json_response({"ok": False, "error": "Invalid " + key}, status=400)
                body[key] = value.strip()
        location = {"weatherCity", "weatherLat", "weatherLon"}
        if (location | {"weatherRegion"}).intersection(body):
            lat, lon = body.get("weatherLat"), body.get("weatherLon")
            if (not body.get("weatherCity") or type(lat) not in (int, float) or not -90 <= lat <= 90
                    or type(lon) not in (int, float) or not -180 <= lon <= 180):
                return web.json_response({"ok": False, "error": "Choose a city with coordinates"}, status=400)
            body.setdefault("weatherRegion", "")
        db.set_many("home", {k: body[k] for k in DEFAULT_HOME_CONFIG if k in body})
        cfg = get_home_config()
        await manager.broadcast({"type": "HOME_CONFIG_CHANGE", "config": cfg})
        return web.json_response({"ok": True, "config": cfg})

    async def handle_cities(request: web.Request) -> web.Response:
        query = request.query.get("q", "").strip()
        if not 2 <= len(query) <= 100 or not query.isprintable():
            return web.json_response({"ok": False, "cities": []}, status=400)
        try:
            cities = await asyncio.to_thread(perf_net.find_cities, query)
        except (OSError, ValueError, TypeError, AttributeError):
            return web.json_response({"ok": False, "cities": []}, status=503)
        return web.json_response({"ok": True, "cities": cities})

    async def handle_weather(request: web.Request) -> web.Response:
        cfg = get_home_config()
        res = await asyncio.to_thread(perf_net.get_weather,
            city=str(cfg.get("weatherCity", "New Delhi")),
            lat=float(cfg.get("weatherLat", 28.6139)),
            lon=float(cfg.get("weatherLon", 77.2090)),
            units=str(cfg.get("weatherUnits", "C")),
        )
        return web.json_response(res)

    async def handle_managed_apps(request: web.Request) -> web.Response:
        return web.json_response({"apps": await asyncio.to_thread(streaming.list_managed_apps)})

    async def handle_app_config(request: web.Request) -> web.Response:
        app_id = request.match_info["appId"]
        body = await request.json()
        return web.json_response(streaming.update_app_pref(app_id, body))

    async def handle_app_clear_cache(request: web.Request) -> web.Response:
        app_id = request.match_info["appId"]
        return web.json_response(streaming.clear_app_temp_cache(app_id))

    async def handle_streaming_diag(request: web.Request) -> web.Response:
        svc = request.match_info["service"]
        tel = await manager.io.probe("telemetry", manager.get_telemetry)
        port = int(os.environ.get("RLTV_PORT", "8765"))
        return web.json_response(await asyncio.to_thread(streaming.run_service_diagnostics, svc, lan_ip=str(tel.get("ipAddress", "")), port=port))

    async def handle_connectivity_config(request: web.Request) -> web.Response:
        body = await request.json()
        if "tvDisplayName" in body:
            streaming.set_tv_display_name(str(body["tvDisplayName"]))
        if body.get("rotatePin"):
            streaming.rotate_companion_pin()
            phones.revoke()
            await presence.prune()
            await manager.broadcast({"type": "PHONE_RESET"})
        tel = await manager.io.probe("telemetry", manager.get_telemetry)
        port = int(os.environ.get("RLTV_PORT", "8765"))
        return web.json_response({
            "ok": True,
            "tvDisplayName": streaming.get_tv_display_name(),
            "companionPin": streaming.get_companion_pin(),
            "companionUrl": f"http://{tel.get('ipAddress') or '127.0.0.1'}:{port}/companion",
        })

    # Website Manager CRUD
    async def handle_websites_list(request: web.Request) -> web.Response:
        return web.json_response({"websites": websites.list_websites(), "templates": DEFAULT_WEBSITE_TEMPLATES})

    async def handle_websites_add(request: web.Request) -> web.Response:
        body = await request.json()
        res = websites.add_website(body)
        return web.json_response(res, status=200 if res.get("ok") else 400)

    async def handle_websites_update(request: web.Request) -> web.Response:
        sid = request.match_info["id"]
        body = await request.json()
        res = websites.update_website(sid, body)
        return web.json_response(res, status=200 if res.get("ok") else 400)

    async def handle_websites_delete(request: web.Request) -> web.Response:
        sid = request.match_info["id"]
        return web.json_response(websites.delete_website(sid))

    async def handle_websites_reorder(request: web.Request) -> web.Response:
        body = await request.json()
        ids = body.get("orderedIds", [])
        return web.json_response(websites.reorder_websites(ids if isinstance(ids, list) else []))

    async def handle_websites_launch(request: web.Request) -> web.Response:
        sid = request.match_info["id"]
        site = websites.get_website(sid)
        if not site:
            return web.json_response({"ok": False, "message": "Website not found"}, status=404)
        websites.record_launch(sid)
        search_wl.record_activity("website", sid, site["name"], "Web App", site["url"], site["iconUrl"])
        supervised = manager.request_supervisor_switch(f"web:{sid}", query="", reason="USER_WEB_LAUNCH")
        return web.json_response({"ok": True, "supervised": supervised, "navigateUrl": site["url"], "website": site})

    async def handle_websites_clear_cache(request: web.Request) -> web.Response:
        sid = request.match_info["id"]
        return web.json_response(websites.clear_temporary_cache(sid))

    async def handle_websites_export(request: web.Request) -> web.Response:
        return web.json_response(websites.export_config())

    async def handle_websites_import(request: web.Request) -> web.Response:
        body = await request.json()
        return web.json_response(websites.import_config(body))

    # Voice Assistant
    async def handle_voice_status(request: web.Request) -> web.Response:
        return web.json_response(await asyncio.to_thread(voice.get_status))

    async def handle_voice_config(request: web.Request) -> web.Response:
        body = await request.json()
        cfg = voice.update_config(body)
        await manager.broadcast({"type": "VOICE_CONFIG", "config": cfg})
        return web.json_response({"ok": True, "config": cfg})

    async def handle_voice_ptt(request: web.Request) -> web.Response:
        body = await request.json()
        state = str(body.get("state", "toggle"))
        if state == "down":
            res = voice.start_listening()
            await manager.broadcast({"type": "VOICE_PTT", "listening": bool(res.get("listening")), "message": res.get("message", "")})
            return web.json_response(res)
        elif state == "up":
            res = voice.stop_listening_and_transcribe()
            await manager.broadcast({"type": "VOICE_PTT", "listening": False, "transcript": res.get("transcript", "")})
            if res.get("transcript"):
                intent = voice.registry.resolve(str(res["transcript"]))
                exec_res = await execute_voice_intent(intent, confirmed=False)
                return web.json_response(exec_res)
            return web.json_response(res)
        else:
            if voice._listening:
                res = voice.stop_listening_and_transcribe()
                await manager.broadcast({"type": "VOICE_PTT", "listening": False})
                return web.json_response(res)
            res = voice.start_listening()
            await manager.broadcast({"type": "VOICE_PTT", "listening": bool(res.get("listening")), "message": res.get("message", "")})
            return web.json_response(res)

    async def handle_voice_privacy_toggle(request: web.Request) -> web.Response:
        cur = voice.get_config()
        cfg = voice.update_config({"privacyMuted": not cur["privacyMuted"]})
        await manager.broadcast({"type": "VOICE_CONFIG", "config": cfg})
        return web.json_response({"ok": True, "config": cfg})

    async def handle_voice_command(request: web.Request) -> web.Response:
        body = await request.json()
        confirm_token = str(body.get("confirmToken", "")).strip()
        if confirm_token:
            pending = voice.consume_confirmation(confirm_token)
            if not pending:
                return web.json_response({"ok": False, "message": "Confirmation expired or invalid"}, status=400)
            return web.json_response(await execute_voice_intent(pending, confirmed=True))

        text = str(body.get("text", "")).strip()
        if not text:
            return web.json_response({"ok": False, "message": "Empty voice command"}, status=400)
        intent = voice.registry.resolve(text)
        return web.json_response(await execute_voice_intent(intent, confirmed=bool(body.get("confirmed", False))))

    # Remote 2.0 diagnostics
    async def handle_remote_devices(request: web.Request) -> web.Response:
        info = await asyncio.to_thread(_discover_remotes_and_batteries)
        info["cec"] = await asyncio.to_thread(manager.hw.get_cec_status,
            enabled=manager.cec_enabled,
            auto_power_on=manager.cec_auto_power_on,
            auto_standby=manager.cec_auto_standby,
            volume_control=manager.cec_volume_control,
        )
        return web.json_response(info)

    # Search, Watchlist & Activity
    async def handle_search(request: web.Request) -> web.Response:
        q = request.rel_url.query.get("q", "")
        return web.json_response(search_wl.universal_search(q, record_history=bool(q.strip())))

    async def handle_watchlist_get(request: web.Request) -> web.Response:
        return web.json_response({
            "items": search_wl.list_watchlist(),
            "recent": search_wl.get_recent_activity(limit=16),
            "localMedia": search_wl.scan_local_media(limit=12),
        })

    async def handle_watchlist_add(request: web.Request) -> web.Response:
        body = await request.json()
        res = search_wl.add_watchlist_item(body)
        return web.json_response(res, status=200 if res.get("ok") else 400)

    async def handle_watchlist_update(request: web.Request) -> web.Response:
        wid = request.match_info["id"]
        body = await request.json()
        return web.json_response(search_wl.update_watchlist_item(wid, body))

    async def handle_watchlist_delete(request: web.Request) -> web.Response:
        wid = request.match_info["id"]
        return web.json_response(search_wl.remove_watchlist_item(wid))

    async def handle_recent_activity(request: web.Request) -> web.Response:
        return web.json_response({"recent": search_wl.get_recent_activity(limit=20)})

    # Signed App Store
    async def handle_store_catalog(request: web.Request) -> web.Response:
        return web.json_response({"catalog": store.list_catalog()})

    async def handle_store_install(request: web.Request) -> web.Response:
        body = await request.json()
        res = store.install_app(str(body.get("appId", "")))
        return web.json_response(res, status=200 if res.get("ok") else 400)

    async def handle_store_uninstall(request: web.Request) -> web.Response:
        body = await request.json()
        res = store.uninstall_app(str(body.get("appId", "")))
        return web.json_response(res, status=200 if res.get("ok") else 400)

    # Home Assistant
    async def handle_ha_status(request: web.Request) -> web.Response:
        return web.json_response(ha.get_public_status())

    async def handle_ha_config(request: web.Request) -> web.Response:
        body = await request.json()
        if body.get("disconnect"):
            return web.json_response(ha.clear_config())
        res = await asyncio.to_thread(ha.configure, str(body.get("serverUrl", "")), body.get("accessToken"))
        return web.json_response(res, status=200 if res.get("ok") else 400)

    async def handle_ha_test(request: web.Request) -> web.Response:
        return web.json_response(await asyncio.to_thread(ha.test_connection))

    async def handle_ha_entities(request: web.Request) -> web.Response:
        return web.json_response(await asyncio.to_thread(ha.discover_entities))

    async def handle_ha_action(request: web.Request) -> web.Response:
        body = await request.json()
        res = await asyncio.to_thread(ha.call_entity_action, str(body.get("entityId", "")), str(body.get("action", "toggle")))
        return web.json_response(res, status=200 if res.get("ok") else 400)

    # Performance, Network & A/V Diagnostics
    async def handle_perf_status(request: web.Request) -> web.Response:
        active = manager.get_active_supervised_app()
        return web.json_response(await asyncio.to_thread(perf_net.get_performance_snapshot, active_app=active))

    async def handle_perf_trim_cache(request: web.Request) -> web.Response:
        return web.json_response(await asyncio.to_thread(perf_net.safe_trim_caches))

    async def handle_net_diag(request: web.Request) -> web.Response:
        tel = await manager.io.probe("telemetry", manager.get_telemetry)
        return web.json_response(await asyncio.to_thread(perf_net.get_network_diagnostics, tel))

    async def handle_av_diag(request: web.Request) -> web.Response:
        sinks = await manager.io.probe("sinks", manager.list_audio_sinks)
        return web.json_response(await asyncio.to_thread(perf_net.get_av_diagnostics, sinks))

    async def handle_db_backup(request: web.Request) -> web.Response:
        p = db.backup_database(tag="manual")
        return web.json_response({"ok": p is not None, "backupPath": str(p) if p else "", "schemaVersion": db.get_schema_version()})

    # Phone Companion Web Remote & YouTube/URL Caster
    def require_launcher(request):
        # Loopback guard also restricts this route to the launcher. Never put a
        # reusable credential in an image or expose tickets to a third-party site.
        if (request.headers.get("Sec-Fetch-Site", "same-origin") != "same-origin" or
                request.headers.get("Origin", request.scheme + "://" + request.host) != request.scheme + "://" + request.host or
                request.host.split(":")[0] not in ("127.0.0.1", "localhost")):
            raise web.HTTPForbidden()

    async def handle_phone_invite(request: web.Request) -> web.Response:
        require_launcher(request)
        tel = await manager.io.probe("telemetry", manager.get_telemetry)
        host = tel.get("ipAddress") or ""
        if phones.host != host:
            phones.invalidate()
            phones.host = host
        try:
            ip = ipaddress.IPv4Address(host)
            if ip.is_loopback or ip.is_multicast or ip.is_unspecified or ip.is_reserved or ip.is_link_local:
                raise ValueError
        except ValueError:
            return web.json_response({"ok": False, "reason": "network"})
        bind = os.environ.get("RLTV_BIND_HOST", "0.0.0.0")
        if (bind not in ("0.0.0.0", host) or
                not os.access(Path(__file__).resolve().parent / "companion.html", os.R_OK)):
            return web.json_response({"ok": False, "reason": "service"})
        ticket, ttl = phones.invite()
        port = int(os.environ.get("RLTV_PORT", "8765"))
        return web.json_response({"ok": True, "ttl": ttl, "presence": presence.snapshot(),
                                  "name": streaming.get_tv_display_name(),
                                  "url": f"http://{host}:{port}/companion#{ticket}"})

    async def handle_phone_disconnect(request):
        require_launcher(request)
        if request.content_type != "application/json":
            raise web.HTTPUnsupportedMediaType()
        body = await request.json()
        ok = isinstance(body, dict) and await presence.disconnect(body.get("id"))
        return web.json_response({"ok": ok})

    async def handle_presence(request):
        # This socket is never subscribed to launcher events or commands.
        # Only a same-origin, authenticated companion can register presence.
        if request.headers.get("Origin") != request.scheme + "://" + request.host:
            raise web.HTTPForbidden()
        ws = web.WebSocketResponse(heartbeat=5, max_msg_size=128, timeout=2, compress=False)
        await ws.prepare(request)
        try:
            msg = await ws.receive(timeout=4)
        except asyncio.TimeoutError:
            await ws.close(code=1013)
            return ws
        if msg.type != web.WSMsgType.TEXT or not phones.known(msg.data):
            await ws.close(code=4003)
            return ws
        key = phones._digest(msg.data)
        try:
            await presence.online(key, ws)
            await ws.send_str("local-keyboard" if presence.local_keyboards else "ready")
            async for _ in ws:
                await ws.close(code=1008)
                break
        finally:
            await presence.offline(key, ws)
        return ws

    async def handle_companion_page(request: web.Request) -> web.Response:
        html_path = Path(__file__).resolve().parent / "companion.html"
        return web.Response(
            text=html_path.read_text(encoding="utf-8"),
            content_type="text/html",
            headers={"Cache-Control": "no-store", "Referrer-Policy": "no-referrer", "X-Frame-Options": "DENY"},
        )

    async def handle_companion_action(request: web.Request) -> web.Response:
        if request.headers.get("Origin", request.scheme + "://" + request.host) != request.scheme + "://" + request.host:
            raise web.HTTPForbidden()
        if request.content_type != "application/json":
            raise web.HTTPUnsupportedMediaType()
        body = await request.json()
        if not isinstance(body, dict):
            raise web.HTTPBadRequest()
        kind = str(body.get("kind", ""))
        if kind == "pair":
            device = phones.redeem(body.get("ticket"), request.headers.get("X-RLTV-Device", ""))
            if not device:
                await presence.failed()
                return web.json_response({"ok": False, "message": "Scan the current code on Home."}, status=403)
            await presence.pairing_started(device)
            return web.json_response({"ok": True, "device": device, "name": streaming.get_tv_display_name()})
        device = request.headers.get("X-RLTV-Device", "")
        pin = request.headers.get("X-RLTV-Companion-Pin", "").strip()
        if not phones.known(device) and not phones.pin_ok(pin, streaming.get_companion_pin):
            if kind == "enroll" and pin:
                await presence.failed()
            return web.json_response({"ok": False, "message": "Scan the code on Home or check your PIN."}, status=403)
        if kind == "enroll":
            if not phones.known(device):
                device = phones.enroll()
            await presence.pairing_started(device)
            return web.json_response({"ok": True, "device": device, "name": streaming.get_tv_display_name()})
        if phones.known(device):
            key = phones._digest(device)
            if kind == "forget":
                phones.forget(key)
                await presence.prune()
                return web.json_response({"ok": True})
            if (kind in ("status", "remote", "pointer", "keyboard", "voice_command", "cast_url")
                    and request.headers.get("X-RLTV-Presence") != "socket" and key not in presence.sockets):
                await presence.online(key)
        if kind == "keyboard" and presence.local_keyboards:
            return web.json_response({"ok": False, "message": "Phone typing is off for SSH passwords. Use arrows and OK on the TV keyboard."}, status=409)
        if kind in ("pointer", "keyboard"):
            return await phone_input.handle(body)
        if kind == "status":
            return web.json_response({"ok": True, "name": streaming.get_tv_display_name()})
        if kind == "remote":
            action = str(body.get("action", "")).upper()
            if action not in {"HOME", "MENU", "BACK", "LEFT", "RIGHT", "UP", "DOWN", "OK",
                              "VOL_UP", "VOL_DOWN", "MUTE", "PLAY_PAUSE", "PREV_TRACK", "NEXT_TRACK",
                              "REWIND", "FAST_FORWARD", "POINTER", "LONG_PRESS_OK"}:
                return web.json_response({"ok": False, "message": "Unsupported key"}, status=400)
            if action == "HOME":
                result = manager.handle_home_transition(source="phone_companion", raw_key="COMPANION_HOME")
                if result.get("alreadyOnLauncher"):
                    await manager.broadcast({"type": "REMOTE_KEY", "action": "HOME", "deviceName": "Phone Companion"})
            elif action in ("VOL_UP", "VOL_DOWN", "MUTE"):
                vres = await manager.io.change(manager.set_audio_volume,
                    delta=5 if action == "VOL_UP" else (-5 if action == "VOL_DOWN" else None),
                    toggle_mute=(action == "MUTE"),
                )
                await manager.broadcast({"type": "VOLUME_OSD", **vres})
            else:
                handled = await manager.route_native_remote(action, phone_input=phone_input)
                if handled is False:
                    return web.json_response({"ok": False, "message": "App remote unavailable"}, status=503)
                if handled is None:
                    await manager.broadcast({"type": "REMOTE_KEY", "action": action, "normalizedAction": action, "deviceName": "Phone Companion"})
            return web.json_response({"ok": True, "message": f"Sent {action}"})
        if kind == "voice_command":
            text = str(body.get("text", "")).strip()
            if not text:
                return web.json_response({"ok": False, "message": "Empty command"}, status=400)
            intent = voice.registry.resolve(text)
            return web.json_response(await execute_voice_intent(intent, confirmed=False))
        if kind == "cast_url":
            ok, url = validate_web_url(str(body.get("url", "")))
            if not ok:
                return web.json_response({"ok": False, "message": url}, status=400)
            if "youtube.com" in url or "youtu.be" in url:
                manager.request_supervisor_switch("youtube", query=url, reason="COMPANION_CAST")
                search_wl.record_activity("cast", url[:60], "Cast to YouTube", "YouTube", url)
                return web.json_response({"ok": True, "message": "Opening YouTube link on TV"})
            manager.request_supervisor_switch("browser", query=url, reason="COMPANION_CAST")
            search_wl.record_activity("cast", url[:60], url, "Browser", url)
            return web.json_response({"ok": True, "message": "Opening URL on TV"})
        return web.json_response({"ok": False, "message": "Unknown companion action"}, status=400)

    # Register all routes on existing aiohttp app
    app.router.add_get("/api/home/config", handle_home_config_get)
    app.router.add_post("/api/home/config", handle_home_config_post)
    app.router.add_get("/api/weather", handle_weather)
    app.router.add_get("/api/weather/cities", handle_cities)
    app.router.add_get("/api/apps/managed", handle_managed_apps)
    app.router.add_post("/api/apps/{appId}/config", handle_app_config)
    app.router.add_post("/api/apps/{appId}/clear-cache", handle_app_clear_cache)
    app.router.add_get("/api/streaming/diagnostics/{service}", handle_streaming_diag)
    app.router.add_post("/api/connectivity/config", handle_connectivity_config)

    app.router.add_get("/api/websites", handle_websites_list)
    app.router.add_post("/api/websites", handle_websites_add)
    app.router.add_get("/api/websites/export", handle_websites_export)
    app.router.add_post("/api/websites/import", handle_websites_import)
    app.router.add_post("/api/websites/reorder", handle_websites_reorder)
    app.router.add_post("/api/websites/{id}", handle_websites_update)
    app.router.add_delete("/api/websites/{id}", handle_websites_delete)
    app.router.add_post("/api/websites/{id}/launch", handle_websites_launch)
    app.router.add_post("/api/websites/{id}/clear-cache", handle_websites_clear_cache)

    app.router.add_get("/api/voice/status", handle_voice_status)
    app.router.add_post("/api/voice/config", handle_voice_config)
    app.router.add_post("/api/voice/ptt", handle_voice_ptt)
    app.router.add_post("/api/voice/privacy-toggle", handle_voice_privacy_toggle)
    app.router.add_post("/api/voice/command", handle_voice_command)

    app.router.add_get("/api/remote/devices", handle_remote_devices)

    app.router.add_get("/api/search", handle_search)
    app.router.add_get("/api/watchlist", handle_watchlist_get)
    app.router.add_post("/api/watchlist", handle_watchlist_add)
    app.router.add_post("/api/watchlist/{id}", handle_watchlist_update)
    app.router.add_delete("/api/watchlist/{id}", handle_watchlist_delete)
    app.router.add_get("/api/activity/recent", handle_recent_activity)

    app.router.add_get("/api/store/catalog", handle_store_catalog)
    app.router.add_post("/api/store/install", handle_store_install)
    app.router.add_post("/api/store/uninstall", handle_store_uninstall)

    app.router.add_get("/api/smarthome/status", handle_ha_status)
    app.router.add_post("/api/smarthome/config", handle_ha_config)
    app.router.add_post("/api/smarthome/test", handle_ha_test)
    app.router.add_get("/api/smarthome/entities", handle_ha_entities)
    app.router.add_post("/api/smarthome/action", handle_ha_action)

    app.router.add_get("/api/performance/status", handle_perf_status)
    app.router.add_post("/api/performance/trim-cache", handle_perf_trim_cache)
    app.router.add_get("/api/network/diagnostics", handle_net_diag)
    app.router.add_get("/api/av/diagnostics", handle_av_diag)
    app.router.add_post("/api/db/backup", handle_db_backup)

    app.router.add_get("/api/connectivity/phone", handle_phone_invite)
    app.router.add_post("/api/connectivity/phone/disconnect", handle_phone_disconnect)
    app.router.add_get("/api/companion/action", handle_presence)
    app.router.add_get("/companion", handle_companion_page)
    app.router.add_post("/api/companion/action", handle_companion_action)
    return ctx
