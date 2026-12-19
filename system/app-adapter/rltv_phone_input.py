"""Bounded phone input for the active RLTV session. No text in logs or broadcasts."""
import asyncio
import secrets
import string
import time
from dataclasses import dataclass

from aiohttp import web


@dataclass
class PhoneEdit:
    app: str
    edit: dict
    applied: asyncio.Future
    origin: str = ""
    receipt: str = ""


class TVInput:
    """Keep virtual devices alive between gestures, without a polling thread."""

    # Deliver D-pad events on the same seat as a physical keyboard. A synthetic
    # DOM event cannot operate native controls, browser UI or a focused frame.
    NAVIGATION = {
        "UP": "UP", "DOWN": "DOWN", "LEFT": "LEFT", "RIGHT": "RIGHT",
        "OK": "ENTER", "BACK": "ESC", "POINTER": "F6",
        "PLAY_PAUSE": "PLAYPAUSE", "NEXT_TRACK": "NEXTSONG", "PREV_TRACK": "PREVIOUSSONG",
        "REWIND": "REWIND", "FAST_FORWARD": "FASTFORWARD",
    }
    WEB_APPS = frozenset({"youtube", "netflix", "prime-video", "primevideo", "jiohotstar",
                          "spotify", "plex", "sonyliv", "browser"})
    PLAYERS = frozenset({"kodi", "native:kodi", "jellyfin"})

    def __init__(self, manager):
        self.manager = manager
        self.mouse = self.keyboard = None
        self.lock = asyncio.Lock()
        self.pending = {}

    async def close(self, app):
        for device in (self.mouse, self.keyboard):
            if device:
                device.close()

    def _mouse_event(self, op, dx, dy):
        from evdev import UInput, ecodes as e
        if self.mouse is None:
            self.mouse = UInput({
                e.EV_REL: [e.REL_X, e.REL_Y, e.REL_WHEEL],
                e.EV_KEY: [e.BTN_LEFT, e.BTN_RIGHT],
            }, name="RLTV Phone Trackpad")
            time.sleep(.22)  # Allow udev and libinput to attach the new seat device.
        mouse = self.mouse
        if op == "move":
            if dx:
                mouse.write(e.EV_REL, e.REL_X, dx)
            if dy:
                mouse.write(e.EV_REL, e.REL_Y, dy)
        elif op == "scroll":
            mouse.write(e.EV_REL, e.REL_WHEEL, dy)
        else:
            button = e.BTN_LEFT if op == "click" else e.BTN_RIGHT
            mouse.write(e.EV_KEY, button, 1)
            mouse.syn()
            mouse.write(e.EV_KEY, button, 0)
        mouse.syn()

    @staticmethod
    def native_keys(op, text):
        # Native apps receive only US-layout printing keys, Enter or Backspace.
        if op != "insert":
            return [(op.upper(), False)]
        base = string.ascii_lowercase + "1234567890-=[]\\;',./\x60 "
        shift = string.ascii_uppercase + "!@#$%^&*()_+{}|:\"<>?~ "
        keys = list(string.ascii_uppercase + "1234567890") + [
            "MINUS", "EQUAL", "LEFTBRACE", "RIGHTBRACE", "BACKSLASH", "SEMICOLON",
            "APOSTROPHE", "COMMA", "DOT", "SLASH", "GRAVE", "SPACE"]
        return [(keys[base.index(c)], False) if c in base else (keys[shift.index(c)], True)
                for c in text]

    async def navigate(self, app, action):
        """None keeps the old route. Never retry a key that may have reached the app."""
        if app not in self.WEB_APPS and app not in self.PLAYERS and not app.startswith("web:"):
            return None
        key = self.NAVIGATION.get(action)
        if not key or not self.manager.is_supervisor_active():
            return None
        if app in self.PLAYERS:
            if action == "POINTER":
                return False
            key = {"PLAY_PAUSE": "SPACE", "REWIND": "R", "FAST_FORWARD": "F"}.get(action, key)
            if action == "BACK" and app != "jellyfin":
                key = "BACKSPACE"
        async with self.lock:
            if self.manager.get_active_supervised_app() != app:
                return False
            try:
                await asyncio.to_thread(self._type, [(key, False)], app)
            except (ImportError, OSError):
                if self.keyboard is None and self.manager.get_active_supervised_app() == app:
                    return None  # Device creation failed before the first write.
                if self.keyboard is not None:
                    self.keyboard.close()
                    self.keyboard = None
                return False
            return True

    def _type(self, seq, app):
        from evdev import UInput, ecodes as e
        if self.keyboard is None:
            codes = {getattr(e, "KEY_" + k) for k, _ in self.native_keys(
                "insert", "".join(chr(i) for i in range(32, 127)))}
            # Advertise the standard typing block so udev identifies a full keyboard
            # even on TVs without another keyboard attached. Only mapped keys are sent.
            codes.update(range(e.KEY_ESC, e.KEY_D + 1))
            codes.add(e.KEY_LEFTSHIFT)
            codes.update(getattr(e, "KEY_" + k) for k in self.NAVIGATION.values())
            self.keyboard = UInput({e.EV_KEY: sorted(codes)}, name="RLTV Phone Keyboard")
            time.sleep(.22)
        kb = self.keyboard
        for key, shift in seq:
            if self.manager.get_active_supervised_app() != app or not self.manager.is_supervisor_active():
                raise OSError("TV session changed")
            if shift:
                kb.write(e.EV_KEY, e.KEY_LEFTSHIFT, 1)
            try:
                code = getattr(e, "KEY_" + key)
                kb.write(e.EV_KEY, code, 1)
                kb.syn()
                kb.write(e.EV_KEY, code, 0)
            finally:
                if shift:
                    kb.write(e.EV_KEY, e.KEY_LEFTSHIFT, 0)
                kb.syn()
            time.sleep(.009)

    async def take_edit(self, request):
        # Same loopback-only guard as the rest of the TV APIs. A short-lived
        # notification carries a random handle, never the user's typed text.
        origin = request.headers.get("Origin", "")
        entry = self.pending.get(request.match_info["ticket"])
        if not entry or entry.app != self.manager.get_active_supervised_app():
            raise web.HTTPNotFound()
        if entry.app == "launcher":
            if origin != request.scheme + "://" + request.host or request.headers.get("Sec-Fetch-Site") != "same-origin":
                raise web.HTTPForbidden()
        elif not origin.startswith("chrome-extension://"):
            raise web.HTTPForbidden()
        if entry.receipt or entry.applied.done():
            raise web.HTTPGone()
        entry.origin = origin
        entry.receipt = secrets.token_urlsafe(24)
        return web.json_response({**entry.edit, "receipt": entry.receipt},
                                 headers={"Cache-Control": "no-store"})

    async def finish_edit(self, request):
        # Only the consumer that claimed this edit can confirm delivery.
        entry = self.pending.get(request.match_info["ticket"])
        if not entry or not entry.receipt or entry.applied.done():
            raise web.HTTPNotFound()
        if request.headers.get("Origin") != entry.origin:
            raise web.HTTPForbidden()
        result = await request.json()
        if not isinstance(result, dict) or result.get("receipt") != entry.receipt:
            raise web.HTTPForbidden()
        if entry.applied.done():
            raise web.HTTPGone()
        entry.applied.set_result(result.get("applied") is True and
                                 entry.app == self.manager.get_active_supervised_app())
        return web.json_response({"ok": True})

    async def _edit(self, app, op, text):
        ticket = secrets.token_urlsafe(24)
        entry = PhoneEdit(app, {"op": op, "text": text}, asyncio.get_running_loop().create_future())
        self.pending[ticket] = entry
        try:
            await self.manager.broadcast({"type": "PHONE_EDIT", "ticket": ticket,
                                          "launcher": app == "launcher"})
            return await asyncio.wait_for(entry.applied, 1.25)
        except asyncio.TimeoutError:
            # An unclaimed ticket never delivered any text. A lost receipt,
            # however, might mean a retry would type the same text twice.
            if entry.receipt:
                raise
            return False
        finally:
            self.pending.pop(ticket, None)

    async def handle(self, body):
        kind, op = body["kind"], body.get("op")
        dx, dy, text = body.get("dx", 0), body.get("dy", 0), body.get("text", "")
        if kind == "pointer":
            if (op not in ("move", "click", "right", "scroll") or
                    type(dx) is not int or type(dy) is not int or
                    abs(dx) > 2048 or abs(dy) > (8 if op == "scroll" else 2048)):
                return self.error("Invalid gesture", 400)
        elif (op not in ("insert", "enter", "backspace") or not isinstance(text, str) or
              len(text) > 512 or (op == "insert" and not text) or
              any(ord(c) < 32 or 0xD800 <= ord(c) <= 0xDFFF or ord(c) == 127 for c in text)):
            return self.error("Use one line of up to 512 characters.", 400)
        if self.lock.locked():
            return self.error("Remote busy. Try again.", 409)
        async with self.lock:
            app = self.manager.get_active_supervised_app()
            try:
                if kind == "pointer" or app in ("jellyfin", "kodi", "native:kodi"):
                    if not self.manager.is_supervisor_active():
                        return self.error("TV session is starting.", 503)
                    if kind == "pointer":
                        await asyncio.to_thread(self._mouse_event, op, dx, dy)
                    else:
                        try:
                            keys = self.native_keys(op, text)
                        except ValueError:
                            return self.error("This native player accepts US keyboard characters only.", 400)
                        await asyncio.to_thread(self._type, keys, app)
                elif app == "mirror":
                    return self.error("Use the keyboard on the device being mirrored.", 409)
                else:
                    if not await self._edit(app, op, text):
                        return self.error("Highlight Search or select a text field on the TV, then try again.", 409)
            except asyncio.TimeoutError:
                return self.error("No confirmation. Check the TV before retrying.", 409)
            except (ImportError, OSError):
                return self.error("TV input unavailable. Check the TV session.", 503)
        return web.json_response({"ok": True})

    @staticmethod
    def error(message, status):
        return web.json_response({"ok": False, "message": message}, status=status)
