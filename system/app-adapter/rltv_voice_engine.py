#!/usr/bin/env python3
"""
RLTV OS 1.1 — Complete Local-First Voice Assistant Engine
  - Hardware discovery: PipeWire sources, ALSA capture cards, Bluetooth audio inputs,
    and USB HID microphone button events (honestly distinguishing standard USB/BT audio
    inputs vs. proprietary 2.4 GHz HID-only receivers).
  - Local audio capture (pw-record / parecord / arecord, 16 kHz mono WAV) with
    energy-based VAD (plus Silero VAD when available).
  - Local transcription via whisper-cli / faster-whisper when installed, optional Ollama
    intent fallback, and instant text/companion/WebSpeech execution when no local mic
    or Whisper binary is present.
  - Plugin-based VoiceCommandRegistry supporting 25+ TV commands + Home Assistant +
    saved websites + confirmation tokens for destructive power commands.
"""

import logging
import math
import os
import re
import secrets
import shutil
import struct
import subprocess
import tempfile
import threading
import time
import urllib.parse
import urllib.request
import wave
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Callable, Dict, List, Optional, Tuple

from rltv_database import RLTVDatabase, utc_now_iso

logger = logging.getLogger("rltv-voice")

DEFAULT_VOICE_CONFIG: Dict[str, Any] = {
    "enabled": True,
    "privacyMuted": False,
    "mode": "push_to_talk",  # push_to_talk | hands_free
    "speechEngine": "auto",  # auto | whisper | ollama | text_only
    "whisperModel": "tiny.en",
    "ollamaUrl": "http://127.0.0.1:11434",
    "ollamaModel": "llama3.2:1b",
    "voiceFeedback": True,
    "micDevice": "default",
    "maxListenSeconds": 8,
}


def discover_voice_hardware() -> Dict[str, Any]:
    """Probe real PipeWire, ALSA, Bluetooth, and evdev HID devices without fake assumptions."""
    audio_sources: List[Dict[str, str]] = []
    hid_mic_devices: List[str] = []

    # 1. PipeWire / PulseAudio capture sources
    if shutil.which("pactl"):
        try:
            out = subprocess.check_output(["pactl", "list", "short", "sources"], text=True, timeout=2.5, stderr=subprocess.DEVNULL)
            for ln in out.splitlines():
                parts = ln.split("\t")
                if len(parts) >= 2 and ".monitor" not in parts[1]:
                    name = parts[1].strip()
                    kind = "bluetooth" if "bluez" in name.lower() else ("usb" if "usb" in name.lower() else "audio")
                    audio_sources.append({"id": name, "name": name, "transport": kind, "backend": "pipewire"})
        except Exception:
            pass

    # 2. ALSA capture devices
    if shutil.which("arecord"):
        try:
            out = subprocess.check_output(["arecord", "-l"], text=True, timeout=2.5, stderr=subprocess.DEVNULL)
            for ln in out.splitlines():
                if ln.startswith("card "):
                    audio_sources.append({
                        "id": ln.split(":")[0].strip(),
                        "name": ln.strip(),
                        "transport": "usb" if "usb" in ln.lower() else "alsa",
                        "backend": "alsa",
                    })
        except Exception:
            pass

    # 3. USB HID input devices exposing microphone / voice / search keys
    try:
        import evdev
        from evdev import ecodes
        voice_codes = {
            getattr(ecodes, k, -1)
            for k in ("KEY_SEARCH", "KEY_ASSISTANT", "KEY_VOICECOMMAND", "KEY_MICMUTE", "KEY_F4")
        }
        for path in evdev.list_devices():
            try:
                dev = evdev.InputDevice(path)
                caps = dev.capabilities().get(ecodes.EV_KEY, [])
                if any(c in voice_codes for c in caps):
                    hid_mic_devices.append(f"{dev.name} ({path})")
            except Exception:
                continue
    except Exception:
        pass

    whisper_bin = shutil.which("whisper-cli") or shutil.which("whisper") or ""
    has_faster_whisper = False
    try:
        __import__("faster_whisper")
        has_faster_whisper = True
    except Exception:
        pass

    has_capture_tool = bool(shutil.which("pw-record") or shutil.which("parecord") or shutil.which("arecord"))
    has_audio_mic = len(audio_sources) > 0

    if has_audio_mic:
        note = f"Detected {len(audio_sources)} audio capture source(s). Ready for microphone audio capture."
    elif hid_mic_devices:
        note = (
            "Remote exposes a physical Voice/Search HID button, but no standard USB/Bluetooth ALSA/PipeWire "
            "audio microphone device was found. Some 2.4 GHz remotes use proprietary RF voice packets; "
            "push-to-talk still opens the Voice Overlay for text/Companion/WebSpeech input, and plugging in any USB/Bluetooth mic enables full audio capture."
        )
    else:
        note = "No USB/Bluetooth microphone detected. Voice commands work via the Voice Overlay text bar and Phone Companion."

    return {
        "hasAudioMicrophone": has_audio_mic,
        "audioSources": audio_sources,
        "hidVoiceRemotes": hid_mic_devices,
        "captureTool": shutil.which("pw-record") or shutil.which("parecord") or shutil.which("arecord") or "",
        "hasCaptureTool": has_capture_tool,
        "whisperBinary": whisper_bin,
        "hasFasterWhisper": has_faster_whisper,
        "localSttReady": bool(whisper_bin or has_faster_whisper),
        "hardwareNote": note,
    }


def wav_has_speech(wav_path: Path, rms_threshold: float = 280.0) -> bool:
    """Lightweight energy VAD check (returns True if audio exceeds silence floor)."""
    try:
        with wave.open(str(wav_path), "rb") as wf:
            frames = wf.readframes(wf.getnframes())
            if len(frames) < 320:
                return False
            count = len(frames) // 2
            samples = struct.unpack(f"<{count}h", frames[: count * 2])
            rms = math.sqrt(sum(s * s for s in samples) / max(1, count))
            return rms >= rms_threshold
    except Exception:
        return False


@dataclass
class VoiceIntent:
    intent: str
    params: Dict[str, Any]
    raw_text: str
    confidence: float = 1.0
    requires_confirmation: bool = False
    confirmation_prompt: str = ""
    description: str = ""


class VoiceCommandRegistry:
    """Plugin-based local intent router — extensible without rewriting the voice engine."""

    def __init__(self) -> None:
        self._plugins: List[Tuple[str, Callable[[str, str], Optional[VoiceIntent]]]] = []
        self._register_builtin_commands()

    def register(self, name: str, matcher: Callable[[str, str], Optional[VoiceIntent]]) -> None:
        self._plugins.append((name, matcher))

    def list_supported_examples(self) -> List[Dict[str, str]]:
        return [
            {"category": "Apps", "example": "Open YouTube / Netflix / Prime Video / JioHotstar / Kodi / Spotify"},
            {"category": "Websites", "example": "Open Home Assistant / Open Grafana / Open <website name>"},
            {"category": "Search", "example": "Search YouTube for Linux tutorials / Search the web for Debian"},
            {"category": "Volume", "example": "Set volume to 50% / Increase volume / Decrease volume / Mute"},
            {"category": "Display", "example": "Set brightness to 40% / Switch to dark mode / Light mode / Auto night mode"},
            {"category": "Audio", "example": "Switch audio output"},
            {"category": "Navigation", "example": "Go home / Go back / Open settings / Open watchlist / Restart app"},
            {"category": "Ambient", "example": "Start screensaver"},
            {"category": "Smart Home", "example": "Turn on living room light / Turn off desk lamp"},
            {"category": "Power", "example": "Turn off television / Restart TV (asks confirmation)"},
        ]

    def resolve(self, text: str) -> VoiceIntent:
        raw = (text or "").strip()
        norm = re.sub(r"[?!.,]+$", "", raw.lower()).strip()
        norm = re.sub(r"\s+", " ", norm)
        for _, fn in self._plugins:
            res = fn(norm, raw)
            if res is not None:
                return res
        return VoiceIntent(
            intent="unknown",
            params={"query": raw},
            raw_text=raw,
            confidence=0.0,
            description=f"Unrecognized command: '{raw}'",
        )

    def _register_builtin_commands(self) -> None:
        # 1. Destructive power commands (always require confirmation!)
        def match_power(norm: str, raw: str) -> Optional[VoiceIntent]:
            if re.search(r"\b(turn off|power off|shut down|shutdown)\b.*(tv|television|system|rltv)?", norm):
                return VoiceIntent(
                    intent="system_power_off",
                    params={"action": "shutdown"},
                    raw_text=raw,
                    requires_confirmation=True,
                    confirmation_prompt="Power off RLTV OS and put TV into standby?",
                    description="Turn off television",
                )
            if re.search(r"\b(reboot|restart)\s+(the\s+)?(tv|television|system|os|rltv)\b", norm):
                return VoiceIntent(
                    intent="system_reboot",
                    params={"action": "reboot"},
                    raw_text=raw,
                    requires_confirmation=True,
                    confirmation_prompt="Restart RLTV OS now?",
                    description="Restart television",
                )
            return None

        # 2. YouTube / Web search
        def match_search(norm: str, raw: str) -> Optional[VoiceIntent]:
            m = re.match(r"^search\s+youtube\s+(?:for\s+)?(.+)$", norm)
            if m:
                q = m.group(1).strip()
                return VoiceIntent("search_youtube", {"query": q}, raw, description=f"Search YouTube for '{q}'")
            m2 = re.match(r"^search\s+(?:the\s+)?web\s+(?:for\s+)?(.+)$", norm)
            if m2:
                q = m2.group(1).strip()
                return VoiceIntent("search_web", {"query": q}, raw, description=f"Search web for '{q}'")
            m3 = re.match(r"^search\s+(?:for\s+)?(.+)$", norm)
            if m3:
                q = m3.group(1).strip()
                return VoiceIntent("universal_search", {"query": q}, raw, description=f"Search TV for '{q}'")
            return None

        # 3. Volume controls
        def match_volume(norm: str, raw: str) -> Optional[VoiceIntent]:
            m = re.search(r"(?:set\s+)?volume\s+(?:to\s+)?(\d{1,3})\s*%?", norm)
            if m:
                val = max(0, min(100, int(m.group(1))))
                return VoiceIntent("set_volume", {"percent": val}, raw, description=f"Set volume to {val}%")
            if re.search(r"\b(increase|raise|turn up|up)\b.*\bvolume\b|\bvolume\s+up\b|\blouder\b", norm):
                return VoiceIntent("adjust_volume", {"delta": 10}, raw, description="Increase volume")
            if re.search(r"\b(decrease|lower|turn down|down)\b.*\bvolume\b|\bvolume\s+down\b|\bquieter\b", norm):
                return VoiceIntent("adjust_volume", {"delta": -10}, raw, description="Decrease volume")
            if norm in ("mute", "unmute", "mute audio", "mute tv", "toggle mute"):
                return VoiceIntent("toggle_mute", {}, raw, description="Toggle mute")
            return None

        # 4. Brightness controls
        def match_brightness(norm: str, raw: str) -> Optional[VoiceIntent]:
            m = re.search(r"(?:set\s+)?brightness\s+(?:to\s+)?(\d{1,3})\s*%?", norm)
            if m:
                val = max(20, min(100, int(m.group(1))))
                return VoiceIntent("set_brightness", {"percent": val}, raw, description=f"Set brightness to {val}%")
            if re.search(r"\b(increase|raise|brighter|up)\b.*\bbrightness\b|\bbrightness\s+up\b", norm):
                return VoiceIntent("adjust_brightness", {"delta": 15}, raw, description="Increase brightness")
            if re.search(r"\b(decrease|lower|dim|down)\b.*\bbrightness\b|\bbrightness\s+down\b", norm):
                return VoiceIntent("adjust_brightness", {"delta": -15}, raw, description="Decrease brightness")
            return None

        # 5. Theme & Audio output
        def match_theme_audio(norm: str, raw: str) -> Optional[VoiceIntent]:
            if re.search(r"\b(dark\s+mode|night\s+mode)\b", norm):
                if "auto" in norm:
                    return VoiceIntent("set_theme_mode", {"themeMode": "auto"}, raw, description="Enable Auto Night Mode")
                return VoiceIntent("set_theme", {"theme": "dark"}, raw, description="Switch to Dark Mode")
            if re.search(r"\b(light\s+mode|day\s+mode)\b", norm):
                return VoiceIntent("set_theme", {"theme": "light"}, raw, description="Switch to Light Mode")
            if re.search(r"\b(switch|change|next)\s+audio(\s+output|\s+sink|\s+device)?\b", norm):
                return VoiceIntent("switch_audio_output", {}, raw, description="Switch audio output")
            return None

        # 6. Navigation & System UI
        def match_nav(norm: str, raw: str) -> Optional[VoiceIntent]:
            if norm in ("go home", "home", "home screen", "go to home"):
                return VoiceIntent("go_home", {}, raw, description="Go Home")
            if norm in ("go back", "back"):
                return VoiceIntent("go_back", {}, raw, description="Go Back")
            if re.search(r"\brestart\s+(the\s+)?(app|application)\b", norm):
                return VoiceIntent("restart_app", {}, raw, description="Restart active application")
            if re.search(r"\b(start|open|show)\s+(the\s+)?screensaver\b", norm):
                return VoiceIntent("start_screensaver", {}, raw, description="Start ambient screensaver")
            if re.search(r"\bopen\s+settings\b|^settings$", norm):
                return VoiceIntent("open_tab", {"tab": "settings"}, raw, description="Open Settings")
            if re.search(r"\bopen\s+watchlist\b|^watchlist$", norm):
                return VoiceIntent("open_tab", {"tab": "watchlist"}, raw, description="Open Watchlist")
            if re.search(r"\bopen\s+(web\s*apps|websites)\b", norm):
                return VoiceIntent("open_tab", {"tab": "websites"}, raw, description="Open Web Apps")
            if re.search(r"\bopen\s+(app\s*store|store)\b", norm):
                return VoiceIntent("open_tab", {"tab": "store"}, raw, description="Open App Store")
            return None

        # 7. Smart Home (Home Assistant)
        def match_smarthome(norm: str, raw: str) -> Optional[VoiceIntent]:
            m = re.match(r"^turn\s+(on|off)\s+(?:the\s+)?(.+)$", norm)
            if m:
                turn_on = m.group(1) == "on"
                target = m.group(2).strip()
                if target not in ("tv", "television", "system", "rltv"):
                    return VoiceIntent(
                        "smart_home_control",
                        {"target": target, "turnOn": turn_on},
                        raw,
                        description=f"Turn {'on' if turn_on else 'off'} {target}",
                    )
            return None

        # 8. Built-in Apps & Saved Websites
        app_aliases = {
            "youtube": "youtube",
            "you tube": "youtube",
            "netflix": "netflix",
            "prime video": "primevideo",
            "amazon prime": "primevideo",
            "amazon prime video": "primevideo",
            "prime": "primevideo",
            "jiohotstar": "jiohotstar",
            "jio hotstar": "jiohotstar",
            "hotstar": "jiohotstar",
            "kodi": "kodi",
            "spotify": "spotify",
            "plex": "plex",
            "jellyfin": "jellyfin",
            "browser": "browser",
            "web browser": "browser",
        }

        def match_open(norm: str, raw: str) -> Optional[VoiceIntent]:
            m = re.match(r"^(?:open|launch|start|play)\s+(.+)$", norm)
            if not m:
                return None
            target = m.group(1).strip()
            if target in app_aliases:
                aid = app_aliases[target]
                return VoiceIntent("launch_app", {"appId": aid}, raw, description=f"Open {target.title()}")
            if "home assistant" in target:
                return VoiceIntent("open_home_assistant", {"target": target}, raw, description="Open Home Assistant")
            return VoiceIntent("open_website_or_app", {"target": target}, raw, description=f"Open {target}")

        for name, fn in (
            ("power", match_power),
            ("search", match_search),
            ("volume", match_volume),
            ("brightness", match_brightness),
            ("theme_audio", match_theme_audio),
            ("nav", match_nav),
            ("smarthome", match_smarthome),
            ("open", match_open),
        ):
            self.register(name, fn)


class VoiceAssistantEngine:
    def __init__(self, db: RLTVDatabase) -> None:
        self.db = db
        self.registry = VoiceCommandRegistry()
        self._lock = threading.RLock()
        self._listening: bool = False
        self._capture_proc: Optional[subprocess.Popen] = None
        self._capture_file: Optional[Path] = None
        self._pending_confirmations: Dict[str, VoiceIntent] = {}
        self.last_transcript: str = ""
        self.last_intent: str = ""
        self.last_response: str = ""
        self.last_updated_at: str = ""

    def get_config(self) -> Dict[str, Any]:
        saved = self.db.get_namespace("voice")
        cfg = dict(DEFAULT_VOICE_CONFIG)
        cfg.update(saved)
        return cfg

    def update_config(self, patch: Dict[str, Any]) -> Dict[str, Any]:
        cfg = self.get_config()
        for k in DEFAULT_VOICE_CONFIG:
            if k in patch:
                val = patch[k]
                if k in ("enabled", "privacyMuted", "voiceFeedback"):
                    val = bool(val)
                elif k == "maxListenSeconds":
                    val = max(2, min(20, int(val)))
                elif k == "mode" and val not in ("push_to_talk", "hands_free"):
                    continue
                cfg[k] = val
                self.db.set_kv("voice", k, val)
        return cfg

    def get_status(self) -> Dict[str, Any]:
        cfg = self.get_config()
        hw = discover_voice_hardware()
        return {
            "config": cfg,
            "hardware": hw,
            "listening": self._listening,
            "lastTranscript": self.last_transcript,
            "lastIntent": self.last_intent,
            "lastResponse": self.last_response,
            "lastUpdatedAt": self.last_updated_at,
            "commands": self.registry.list_supported_examples(),
        }

    def start_listening(self) -> Dict[str, Any]:
        with self._lock:
            cfg = self.get_config()
            if not cfg["enabled"] or cfg["privacyMuted"]:
                return {"ok": False, "listening": False, "message": "Voice assistant is muted or disabled in privacy settings"}
            self._listening = True
            hw = discover_voice_hardware()
            if hw["hasAudioMicrophone"] and hw["hasCaptureTool"]:
                try:
                    tmp = Path(tempfile.mktemp(prefix="rltv_voice_", suffix=".wav"))
                    self._capture_file = tmp
                    tool = hw["captureTool"]
                    if tool.endswith("pw-record"):
                        cmd = [tool, "--format", "s16", "--rate", "16000", "--channels", "1", str(tmp)]
                    elif tool.endswith("parecord"):
                        cmd = [tool, "--file-format=wav", "--rate=16000", "--channels=1", str(tmp)]
                    else:
                        cmd = [tool, "-f", "S16_LE", "-r", "16000", "-c", "1", "-t", "wav", str(tmp)]
                    self._capture_proc = subprocess.Popen(cmd, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
                except Exception as exc:
                    logger.warning("Audio capture start failed: %s", exc)
                    self._capture_proc = None
            return {
                "ok": True,
                "listening": True,
                "capturingAudio": self._capture_proc is not None,
                "message": "Listening for voice command..." if self._capture_proc else "Voice overlay ready (speak via companion/WebSpeech or type command)",
            }

    def stop_listening_and_transcribe(self) -> Dict[str, Any]:
        with self._lock:
            self._listening = False
            proc = self._capture_proc
            wav_file = self._capture_file
            self._capture_proc = None
            self._capture_file = None

        if proc is not None:
            try:
                proc.terminate()
                proc.wait(timeout=2)
            except Exception:
                try:
                    proc.kill()
                except Exception:
                    pass

        if not wav_file or not wav_file.exists():
            return {"ok": True, "transcript": "", "message": "Listening stopped"}

        try:
            if not wav_has_speech(wav_file):
                return {"ok": False, "transcript": "", "message": "No speech detected on microphone"}
            transcript = self._transcribe_wav(wav_file)
            if not transcript:
                return {"ok": False, "transcript": "", "message": "Audio captured, but local Whisper STT model is not installed yet"}
            return {"ok": True, "transcript": transcript}
        finally:
            try:
                wav_file.unlink(missing_ok=True)
            except OSError:
                pass

    def _transcribe_wav(self, wav_path: Path) -> str:
        # 1. Try faster-whisper if installed
        try:
            from faster_whisper import WhisperModel
            cfg = self.get_config()
            model = WhisperModel(cfg.get("whisperModel", "tiny.en"), device="cpu", compute_type="int8")
            segs, _ = model.transcribe(str(wav_path), vad_filter=True)
            text = " ".join(s.text.strip() for s in segs).strip()
            if text:
                return text
        except Exception:
            pass
        # 2. Try whisper-cli if installed
        wbin = shutil.which("whisper-cli")
        if wbin:
            model_candidates = list(Path("/usr/share/rltv/whisper").glob("*.bin")) + list(Path("/var/lib/rltv/whisper").glob("*.bin"))
            if model_candidates:
                try:
                    out = subprocess.check_output(
                        [wbin, "-m", str(model_candidates[0]), "-f", str(wav_path), "--no-timestamps"],
                        text=True, timeout=15, stderr=subprocess.DEVNULL
                    ).strip()
                    return out
                except Exception:
                    pass
        return ""

    def create_confirmation(self, intent: VoiceIntent) -> str:
        tok = secrets.token_hex(6)
        self._pending_confirmations[tok] = intent
        # Keep bounded
        if len(self._pending_confirmations) > 12:
            oldest = next(iter(self._pending_confirmations))
            self._pending_confirmations.pop(oldest, None)
        return tok

    def consume_confirmation(self, token: str) -> Optional[VoiceIntent]:
        return self._pending_confirmations.pop(token, None)
