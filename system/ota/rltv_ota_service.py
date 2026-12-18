#!/usr/bin/env python3
"""
RLTV OS — Background OTA Daemon (rltv-ota.service)
Runs under low-privilege user `rltv-ota` (never root).
"""

import asyncio
import logging
import os
from aiohttp import web

from rltv_ota_engine import RLTVOTAEngine

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [RLTV-OTA] %(levelname)s: %(message)s",
)
logger = logging.getLogger("rltv-ota-service")


def create_ota_daemon_app(engine: RLTVOTAEngine) -> web.Application:
    app = web.Application()
    app["engine"] = engine

    async def handle_status(request: web.Request) -> web.Response:
        return web.json_response(engine.get_status())

    async def handle_check(request: web.Request) -> web.Response:
        loop = asyncio.get_event_loop()
        res = await loop.run_in_executor(None, engine.check_for_updates)
        return web.json_response(res)

    async def handle_download(request: web.Request) -> web.Response:
        loop = asyncio.get_event_loop()
        res = await loop.run_in_executor(None, engine.download_update)
        return web.json_response(res)

    async def handle_install(request: web.Request) -> web.Response:
        loop = asyncio.get_event_loop()
        res = await loop.run_in_executor(None, engine.install_update)
        return web.json_response(res)

    async def handle_config(request: web.Request) -> web.Response:
        body = await request.json()
        res = await asyncio.to_thread(
            engine.set_config,
            channel=body.get("channel"),
            auto_check=body.get("autoCheck") if "autoCheck" in body else None,
        )
        return web.json_response(res)

    async def handle_rollback(request: web.Request) -> web.Response:
        body = {}
        try:
            body = await request.json()
        except Exception:
            pass
        loop = asyncio.get_event_loop()
        res = await loop.run_in_executor(None, engine.rollback_last_update, body.get("version"))
        return web.json_response(res)

    async def periodic_auto_check(app_inst: web.Application) -> None:
        await asyncio.sleep(35)
        interval = max(300, int(engine.cfg.get("OTA_CHECK_INTERVAL_SECONDS", "21600")))
        while True:
            try:
                if (engine.state.get("autoCheck") and not engine.state.get("pendingRebootVersion")
                        and not engine.is_playback_active()):
                    loop = asyncio.get_event_loop()
                    await loop.run_in_executor(None, engine.check_for_updates)
            except Exception as exc:
                logger.warning("Background OTA check failed (TV remains usable): %s", exc)
            await asyncio.sleep(interval)

    async def start_bg(app_inst: web.Application) -> None:
        app_inst["bg_task"] = asyncio.create_task(periodic_auto_check(app_inst))

    async def stop_bg(app_inst: web.Application) -> None:
        task = app_inst.get("bg_task")
        if task:
            task.cancel()
            try:
                await task
            except asyncio.CancelledError:
                pass

    app.on_startup.append(start_bg)
    app.on_cleanup.append(stop_bg)

    app.router.add_get("/ota/status", handle_status)
    app.router.add_post("/ota/check", handle_check)
    app.router.add_post("/ota/download", handle_download)
    app.router.add_post("/ota/install", handle_install)
    app.router.add_post("/ota/config", handle_config)
    app.router.add_post("/ota/rollback", handle_rollback)
    return app


def main() -> None:
    port = int(os.environ.get("RLTV_OTA_LOCAL_PORT", "8766"))
    engine = RLTVOTAEngine()
    app = create_ota_daemon_app(engine)
    logger.info("Starting RLTV OS OTA Background Service on 127.0.0.1:%d (server=%s)", port, engine.get_base_url())
    web.run_app(app, host="127.0.0.1", port=port, print=None)


if __name__ == "__main__":
    main()
