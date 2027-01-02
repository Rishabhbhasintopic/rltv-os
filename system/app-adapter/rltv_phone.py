"""One-use, short-lived QR invitations and revocable LAN phone controls."""
import asyncio
from collections import deque
import hashlib
import secrets
import time


class PhonePairing:
    def __init__(self, db):
        self.db = db
        self.devices = db.get_kv("connectivity", "phone_devices", [])
        self.failed = deque(maxlen=10)
        self.ticket = ""
        self.expires = 0.0
        self.previous = ("", 0.0)
        self.host = ""

    def invalidate(self):
        self.previous = ("", 0.0)
        self.ticket = ""

    def invite(self):
        now = time.monotonic()
        if now >= self.expires - 3 or not self.ticket:
            # Permit scans already in flight during proactive refresh, only
            # until their original deadline. Either redemption consumes both.
            self.previous = (self.ticket, self.expires)
            self.ticket = secrets.token_urlsafe(16)
            self.expires = now + 120
        return self.ticket, max(1, int(self.expires - now))

    def redeem(self, ticket, existing=""):
        # No await between checking and consuming. Only hashes survive a reboot.
        now = time.monotonic()
        if not isinstance(ticket, str) or not ticket.isascii() or not ticket:
            return None
        if not any(now < until and secrets.compare_digest(ticket, value)
                   for value, until in ((self.ticket, self.expires), self.previous)):
            return None
        self.invalidate()
        return existing if self.known(existing) else self.enroll()

    def enroll(self):
        key = secrets.token_urlsafe(32)
        self._save((self.devices + [self._digest(key)])[-16:])
        return key

    @staticmethod
    def _digest(key):
        return hashlib.sha256(key.encode()).hexdigest()

    def known(self, key):
        return len(key) == 43 and self._digest(key) in self.devices

    def _save(self, devices):
        self.db.set_kv("connectivity", "phone_devices", devices)
        self.devices = devices

    def forget(self, digest):
        self._save([item for item in self.devices if item != digest])

    def revoke(self):
        self.invalidate()
        self.failed.clear()
        self._save([])

    def pin_ok(self, pin, get_pin):
        if len(pin) != 4 or not pin.isascii() or not pin.isdigit():
            return False
        now = time.monotonic()
        if len(self.failed) == self.failed.maxlen and self.failed[0] > now - 60:
            return False
        if secrets.compare_digest(pin, get_pin()):
            return True
        self.failed.append(now)
        return False


class PhonePresence:
    """Ephemeral, per-credential presence. Only opaque row IDs reach the launcher."""

    def __init__(self, pairing, broadcast, grace=6.0):
        self.pairing = pairing
        self.broadcast = broadcast
        self.grace = grace
        self.sockets = {}
        self.local_keyboards = set()
        self.rows = {}
        self.pending = {}
        self.legacy = {}
        self.interrupted = {}
        self.failed_until = 0
        self.timer = None
        self.last = None
        self.sequence = 0

    async def set_local_keyboard(self, client, active):
        """Only relay availability. A closed launcher cannot leave phones locked."""
        previous = bool(self.local_keyboards)
        if active:
            self.local_keyboards.add(client)
        else:
            self.local_keyboards.discard(client)
        if previous != bool(self.local_keyboards):
            state = "local-keyboard" if self.local_keyboards else "ready"
            await asyncio.gather(*(ws.send_str(state) for group in self.sockets.values()
                                   for ws in group if not ws.closed), return_exceptions=True)

    def snapshot(self):
        active = set(self.sockets) | set(self.legacy)
        return {"devices": [row for key, row in self.rows.items() if key in active],
                "pending": bool(self.pending), "lost": bool(self.interrupted),
                "failed": bool(self.failed_until)}

    async def changed(self):
        if self.timer:
            self.timer.cancel()
            self.timer = None
        deadlines = [*self.legacy.values(), *self.pending.values(), *self.interrupted.values()]
        if self.failed_until:
            deadlines.append(self.failed_until)
        if deadlines:
            loop = asyncio.get_running_loop()
            self.timer = loop.call_at(min(deadlines), lambda: loop.create_task(self.expire()))
        state = self.snapshot()
        if self.last != state:
            self.last = state
            # Invalidate only. TV reads authoritative state via guarded loopback.
            await self.broadcast({"type": "PHONE_CHANGED"})

    async def expire(self):
        now = time.monotonic()
        if self.failed_until <= now:
            self.failed_until = 0
        for key, until in list(self.pending.items()):
            if until <= now:
                self.pending.pop(key)
                self.failed_until = now + 3
        for key, until in list(self.legacy.items()):
            if until <= now:
                self.legacy.pop(key)
                self.interrupted[key] = now + self.grace
        for key, until in list(self.interrupted.items()):
            if until <= now:
                self.interrupted.pop(key)
                self.rows.pop(key, None)
        await self.changed()

    async def pairing_started(self, device):
        key = self.pairing._digest(device)
        if key not in self.sockets and key not in self.legacy:
            self.pending[key] = time.monotonic() + 8
        self.failed_until = 0
        await self.prune()
        # A consumed invitation must also rotate if an active phone scans again.
        await self.broadcast({"type": "PHONE_PAIRED"})

    async def failed(self):
        if not self.failed_until:
            self.failed_until = time.monotonic() + 3
            await self.changed()

    async def online(self, key, ws=None):
        if key not in self.rows:
            self.sequence += 1
            self.rows[key] = {"id": secrets.token_hex(8), "number": self.sequence}
        self.pending.pop(key, None)
        self.interrupted.pop(key, None)
        self.failed_until = 0
        if ws is not None:
            self.legacy.pop(key, None)
            self.sockets.setdefault(key, set()).add(ws)
        elif key not in self.sockets:
            # Previous phone pages already send an authenticated status every
            # 15–20 seconds, or a command in its place.
            self.legacy[key] = time.monotonic() + 24
        await self.changed()

    async def offline(self, key, ws):
        group = self.sockets.get(key)
        if not group or ws not in group:
            return
        group.remove(ws)
        if not group:
            del self.sockets[key]
            self.interrupted[key] = time.monotonic() + self.grace
            await self.changed()

    async def prune(self):
        closing = []
        for key in (set(self.rows) | set(self.pending)) - set(self.pairing.devices):
            self.rows.pop(key, None)
            self.interrupted.pop(key, None)
            self.pending.pop(key, None)
            self.legacy.pop(key, None)
            closing.extend(self.sockets.pop(key, ()))
        await self.changed()
        await asyncio.gather(*(ws.close(code=4003) for ws in closing), return_exceptions=True)

    async def disconnect(self, row_id):
        for key, row in self.rows.items():
            if row["id"] == row_id:
                self.pairing.forget(key)
                await self.prune()
                return True
        return False

    async def shutdown(self, app):
        if self.timer:
            self.timer.cancel()
        sockets, self.sockets = self.sockets, {}
        await asyncio.gather(*(ws.close(code=1001) for group in sockets.values()
                               for ws in group), return_exceptions=True)
