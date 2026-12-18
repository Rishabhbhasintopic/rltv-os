"""Render the TV's controls without creating a window or pausing the foreground app."""
import array
import asyncio
import json
import logging
import math
import os
import socket
import time
from functools import lru_cache
from pathlib import Path

import aiohttp
from PIL import Image, ImageDraw, ImageFont

RUN = Path("/run/rltv")
API = "http://127.0.0.1:8765/api/"
ROWS = (
    ("Close", "Home", "Settings"),
    ("−10%", "Mute", "+10%"),
    ("Switch audio output",),
    ("Dim", "40%", "70%", "100%", "Bright"),
    ("Light", "Dark", "Auto"),
    ("Next wallpaper", "Screensaver"),
    ("Wake TV", "Standby", "TV mute"),
    ("Restart", "Power off"),
)
Y = (113, 285, 355, 524, 653, 723, 808, 893)
WALLPAPERS = {
    "dark": ["silk", "tokyo", "catppuccin", "nord", "everforest", "rosepine"],
    "light": ["silk", "latte", "nord", "everforest", "tokyo", "rosepine"],
}
ACCENT = "#ffb77a"
FG = "#f6f8ff"
SUB = "#bac9df"
DARK = "#10192b"


@lru_cache(maxsize=2)
def menu_tone(click):
    """Mono S16LE at 48 kHz, with the launcher's soft attack and decay."""
    duration, start, end, peak = (.085, 660, 990, .085) if click else (.046, 880, 740, .055)
    samples = array.array("h")
    phase = 0.0
    for i in range(round(48000 * duration)):
        t = i / 48000
        gain = peak * t / .004 if t < .004 else peak * (.0001 / peak) ** ((t - .004) / (duration - .004))
        samples.append(round(32767 * gain * math.sin(phase)))
        phase += math.tau * start * (end / start) ** (t / duration) / 48000
    return samples.tobytes()


async def play_tone(click):
    # Never wait for audio on the input or compositor path.
    try:
        player = await asyncio.create_subprocess_exec(
            "/usr/bin/paplay", "--raw", "--format=s16le", "--rate=48000", "--channels=1",
            "--latency-msec=25", "--client-name=RLTV", "--stream-name=Menu",
            stdin=asyncio.subprocess.PIPE, stderr=asyncio.subprocess.DEVNULL)
        try:
            await asyncio.wait_for(player.communicate(menu_tone(click)), 1)
        except (asyncio.TimeoutError, asyncio.CancelledError):
            if player.returncode is None:
                player.kill()
            await player.wait()
    except OSError:
        pass


@lru_cache(maxsize=20)
def font(size, bold):
    name = "DejaVuSans-Bold.ttf" if bold else "DejaVuSans.ttf"
    return ImageFont.truetype("/usr/share/fonts/truetype/dejavu/" + name, size)


def label(draw, x, y, text, size=22, color=FG, anchor="lm", bold=True, width=None):
    face = font(size, bold)
    text = " ".join(str(text).split())[:80]
    if width and face.getlength(text) > width:
        while text and face.getlength(text + "…") > width:
            text = text[:-1]
        text += "…"
    draw.text((x, y), text, font=face, anchor=anchor, fill=color)


def meter(draw, x, y, width, level):
    draw.rounded_rectangle((x, y, x + width, y + 10), 5, "#37445c")
    if level:
        draw.rounded_rectangle((x, y, x + width * min(100, max(1, level)) / 100, y + 10), 5, ACCENT)


def volume_image(state):
    im = Image.new("RGBA", (492, 114))
    d = ImageDraw.Draw(im)
    d.rounded_rectangle((2, 2, 489, 111), 55, fill=(13, 23, 40, 247), outline="#54617a", width=2)
    muted, vol = state["muted"], state["volumePercent"]
    d.polygon([(32, 49), (42, 49), (55, 38), (55, 76), (42, 65), (32, 65)], fill=FG)
    if muted or not vol:
        for sign in (1, -1):
            d.line((65, 57 + sign * 7, 79, 57 - sign * 7), "#ff9188", width=4)
    else:
        for radius in ([15, 25] if vol > 45 else [15]):
            d.arc((55 - radius, 57 - radius, 55 + radius, 57 + radius), -45, 45, fill=ACCENT, width=4)
    label(d, 102, 43, state.get("activeAudioSink") or "System audio", 21, width=235)
    label(d, 452, 43, "Muted" if muted else f"{vol}%", 25, ACCENT, "rm")
    meter(d, 102, 73, 350, 0 if muted else vol)
    return im


def panel_rows(state):
    if state.get("mirrorMode") in ("fit", "fill"):
        return ROWS[:2] + (("Stretch", "Fit screen", "Audio output"),) + ROWS[3:]
    return ROWS


def panel_image(s, row, col, hint):
    im = Image.new("RGBA", (632, 1000))
    d = ImageDraw.Draw(im)
    d.rounded_rectangle((2, 2, 629, 997), 42, fill=(10, 19, 35, 248), outline="#52627d", width=2)
    label(d, 38, 65, "Quick controls", 36)
    label(d, 592, 66, time.strftime("%H:%M"), 24, ACCENT, "rm")
    vol = s["volumePercent"]
    muted = s["muted"]
    bright = s["brightnessPercent"]
    for title, value, pct, top in (("Volume", "Muted" if muted else f"{vol}%", 0 if muted else vol, 213),
                                   ("Brightness", f"{bright}%", bright, 452)):
        label(d, 38, top, title, 23)
        label(d, 592, top, value, 23, ACCENT, "rm")
        meter(d, 38, top + 29, 556, pct)
    label(d, 38, 617, "Appearance", 23)
    mode = "auto" if s.get("themeMode") == "auto" else s.get("theme")
    for i, names in enumerate(panel_rows(s)):
        step = 566 / len(names)
        for j, name in enumerate(names):
            x, y = round(38 + j * step), Y[i]
            w = round(step - 10)
            focus = (i, j) == (row, col)
            active = name.lower() == mode or (name == "Mute" and muted)
            if name == "Mute" and muted:
                name = "Unmute"
            if name in ("Stretch", "Fit screen"):
                active = s.get("mirrorMode") == ("fill" if j == 0 else "fit")
            if name == "Switch audio output":
                name = "Switch  ·  " + (s.get("activeAudioSink") or "Audio output")
            d.rounded_rectangle((x, y, x + w, y + 58), 19,
                                fill=ACCENT if focus else "#293750" if active else "#1e2b41",
                                outline=ACCENT if active else None, width=2)
            label(d, x + w / 2, y + 28, name, 19 if i == 3 else 21,
                  DARK if focus else "#ffa69e" if name == "Power off" else FG, "mm", width=w - 12)
    if not hint and row == 2 and s.get("mirrorMode") and col < 2:
        hint = "Stretch shows every edge at full TV size" if col == 0 else "Fit preserves the original proportions"
    label(d, 316, 974, hint or "Back to return to your app", 17, SUB, "mm", False, 542)
    return im


class Controls:
    def __init__(self, channel, http):
        self.channel = channel
        self.http = http
        self.loop = asyncio.get_running_loop()
        self.state = dict(volumePercent=0, muted=False, brightnessPercent=100)
        self.active = None
        self.row = self.col = 0
        self.inputs = None
        self.dismiss = None
        self.confirm = self.hint = ""
        self.lock = asyncio.Lock()
        self.generation = 0
        self.volume_seq = 0
        self.cues = set()

    def cue(self, click):
        if self.state.get("navigationSounds") and not self.state.get("muted") and len(self.cues) < 3:
            task = asyncio.create_task(play_tone(click))
            self.cues.add(task)
            task.add_done_callback(self.cues.discard)

    async def sound_preference(self, app):
        try:
            settings = await self.fetch("GET", "settings")
            if app == self.active:
                self.state["navigationSounds"] = settings.get("navigationSounds", True)
        except (OSError, aiohttp.ClientError, asyncio.TimeoutError, ValueError):
            pass

    def frame(self, op, image=None):
        # The reader owns a copy after sendmsg. Avoid files, pipes and partial
        # image reads in the compositor, especially during video playback.
        if image is None:
            self.channel.send(op)
            return
        fd = os.memfd_create("rltv-display", os.MFD_CLOEXEC)
        with os.fdopen(fd, "wb", buffering=0) as file:
            file.write(image.convert("RGBa").tobytes("raw", "BGRa"))
            self.channel.sendmsg([op], [(socket.SOL_SOCKET, socket.SCM_RIGHTS, array.array("i", [fd]))])

    def listen(self, name):
        path = RUN / name
        path.unlink(missing_ok=True)
        sock = socket.socket(socket.AF_UNIX, socket.SOCK_DGRAM)
        sock.bind(str(path))
        sock.setblocking(False)
        self.loop.add_reader(sock, self.read_event, sock)
        return sock

    def switch(self):
        try:
            app = (RUN / "active-app").read_text().strip() or "launcher"
        except OSError:
            app = "launcher"
        if app != self.active:
            self.close()
            if self.dismiss:
                self.dismiss.cancel()
            self.active = app
            self.state.pop("navigationSounds", None)
            if app != "launcher" and self.http is not None:
                asyncio.create_task(self.sound_preference(app))
            self.state.pop("mirrorMode", None)
            self.frame(b"L" if app == "launcher" else b"A")

    def read_event(self, sock):
        try:
            data = json.loads(sock.recv(8192))
            self.switch()
            if self.active == "launcher":
                return
            if data.get("type") == "MENU_SOUND" and self.active == "mirror":
                self.cue(bool(data.get("click")))
                return
            if data.get("type") == "MIRROR_SIZE" and self.active == "mirror":
                if data.get("mode") in ("fit", "fill"):
                    self.state["mirrorMode"] = data["mode"]
                else:
                    self.state.pop("mirrorMode", None)
                    if self.row == 2:
                        self.col = 0
                self.draw()
            elif data.get("type") == "VOLUME_OSD":
                self.volume_seq += 1
                self.state.update(volumePercent=max(0, min(100, int(data["volumePercent"]))),
                                  muted=bool(data.get("muted")), activeAudioSink=str(data.get("activeAudioSink") or ""))
                self.frame(b"V", volume_image(self.state))
                if self.dismiss:
                    self.dismiss.cancel()
                self.dismiss = self.loop.call_later(2.2, self.frame, b"v")
                self.draw()
            else:
                self.key(data["action"])
        except (KeyError, TypeError, ValueError, AttributeError, OSError):
            logging.warning("Invalid overlay event or unavailable display")

    def draw(self):
        if self.inputs:
            self.frame(b"P", panel_image(self.state, self.row, self.col, self.hint))

    def close(self):
        if self.inputs:
            self.generation += 1
            self.loop.remove_reader(self.inputs)
            self.inputs.close()
            self.inputs = None
            (RUN / "control-keys.sock").unlink(missing_ok=True)
            self.frame(b"p")

    def key(self, action):
        rows = panel_rows(self.state)
        if action in ("VOL_UP", "VOL_DOWN", "MUTE"):
            asyncio.create_task(self.request("audio/volume", {"toggleMute": True} if action == "MUTE"
                                             else {"delta": 5 if action == "VOL_UP" else -5}))
        elif action in ("MENU", "LONG_PRESS_OK") and not self.inputs:
            self.cue(True)
            self.inputs = self.listen("control-keys.sock")
            self.confirm = self.hint = ""
            self.row = self.col = 0
            if self.state.get("mirrorMode"):
                self.row = 2
                self.col = int(self.state["mirrorMode"] == "fit")
            self.draw()
            asyncio.create_task(self.refresh(self.generation))
        elif not self.inputs:
            return
        elif action in ("BACK", "MENU", "CLOSE", "LONG_PRESS_OK"):
            if action != "CLOSE":
                self.cue(True)
            self.close()
        elif action in ("UP", "DOWN", "LEFT", "RIGHT"):
            self.cue(False)
            self.confirm = self.hint = ""
            if action in ("UP", "DOWN"):
                old = len(rows[self.row])
                self.row = min(len(rows) - 1, max(0, self.row + (1 if action == "DOWN" else -1)))
                self.col = int((self.col + .5) * len(rows[self.row]) / old)
            else:
                self.col = min(len(rows[self.row]) - 1, max(0, self.col + (1 if action == "RIGHT" else -1)))
            self.draw()
        elif action == "OK":
            self.cue(True)
            self.activate(rows[self.row][self.col])

    async def fetch(self, method, path, body=None):
        async with self.http.request(method, API + path, json=body) as res:
            res.raise_for_status()
            return await res.json()

    async def refresh(self, generation):
        seq = self.volume_seq
        for path in ("settings", "telemetry"):
            try:
                data = await self.fetch("GET", path)
                if generation != self.generation:
                    return
                if seq != self.volume_seq:
                    for k in ("volumePercent", "muted", "activeAudioSink"):
                        data.pop(k, None)
                self.state.update(data)
                self.draw()
            except (OSError, aiohttp.ClientError, asyncio.TimeoutError, ValueError):
                continue

    async def request(self, path, body):
        async with self.lock:
            try:
                data = await self.fetch("POST", path, body)
                command = data.get("command") or data
                self.hint = "" if command.get("ok", True) else "Control unavailable"
                for k in ("theme", "themeMode", "brightnessPercent", "wallpaperDark", "wallpaperLight"):
                    if k in data:
                        self.state[k] = data[k]
                if path == "settings" and self.hint == "" and "themeMode" in body:
                    self.state.update(body)
            except (OSError, aiohttp.ClientError, asyncio.TimeoutError, ValueError):
                self.hint = "TV service unavailable"
            self.draw()

    def activate(self, name):
        self.hint = ""
        if self.active == "mirror" and name in ("Stretch", "Fit screen"):
            try:
                with socket.socket(socket.AF_UNIX, socket.SOCK_DGRAM) as remote:
                    remote.setblocking(False)
                    remote.sendto(b"FILL" if name == "Stretch" else b"FIT", str(RUN / "mirror.sock"))
                self.close()
            except OSError:
                self.hint = "Reopen Screen Mirroring to change the picture"
                self.draw()
            return
        if name == "Close":
            self.close()
            return
        if name in ("Home", "Settings", "Screensaver"):
            self.close()
            if name == "Screensaver":
                path, body = "apps/launch", {"appId": "launcher", "spawnRealProcess": True, "query": "/?ambient=1"}
            else:
                path, body = "remote/execute", {"task": "system:" + name.lower()}
        elif self.row == 1:
            path = "audio/volume"
            body = {"toggleMute": True} if name == "Mute" else {"delta": 10 if self.col == 2 else -10}
        elif self.row == 2:
            path, body = "remote/execute", {"task": "system:next_audio_sink"}
        elif self.row == 3:
            path = "hardware/brightness"
            body = {"brightnessPercent": int(name[:-1])} if name.endswith("%") else {"delta": 10 if self.col else -10}
        elif self.row == 4:
            path = "settings"
            body = {"themeMode": "auto"} if name == "Auto" else {"themeMode": "manual", "theme": name.lower()}
        elif name == "Next wallpaper":
            mode = self.state.get("theme", "dark")
            key = "wallpaper" + mode.title()
            choices = [mode + "-" + item for item in WALLPAPERS[mode]]
            current = self.state.get(key)
            i = choices.index(current) if current in choices else 0
            path, body = "settings", {key: choices[(i + 1) % len(choices)]}
        elif self.row == 6:
            path, body = "hardware/cec", {"action": ("wake", "standby", "mute")[self.col]}
        elif name in ("Restart", "Power off"):
            if self.confirm != name:
                self.confirm = name
                self.hint = "Press OK again to " + name.lower()
                self.draw()
                return
            self.close()
            path, body = "power", {"action": "reboot" if name == "Restart" else "shutdown"}
        else:
            return
        asyncio.create_task(self.request(path, body))


async def run(channel):
    async with aiohttp.ClientSession(timeout=aiohttp.ClientTimeout(total=6)) as http:
        controls = Controls(channel, http)
        events = controls.listen("display-events.sock")
        controls.switch()
        channel.setblocking(False)
        try:
            while True:
                try:
                    packet = await asyncio.wait_for(controls.loop.sock_recv(channel, 32), .25)
                except asyncio.TimeoutError:
                    controls.switch()
                    continue
                if not packet:
                    break
                controls.switch()
                controls.key(packet.decode("ascii"))
        finally:
            controls.loop.remove_reader(events)
            events.close()
            (RUN / "display-events.sock").unlink(missing_ok=True)


if __name__ == "__main__":
    os.umask(0o077)
    with socket.socket(fileno=3) as connection:
        asyncio.run(run(connection))
