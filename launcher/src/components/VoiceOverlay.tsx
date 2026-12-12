import React, { useState } from "react";
import { Mic, MicOff, Send, ShieldAlert, Sparkles, X } from "lucide-react";
import { UITheme } from "../services/systemBridge";
import { v11Bridge, VoiceCommandResult } from "../services/v11Bridge";

interface VoiceOverlayProps {
  visible: boolean;
  listening: boolean;
  privacyMuted: boolean;
  theme: UITheme;
  statusMessage: string;
  onClose: () => void;
  onToggleListen: () => void;
  onLocalActionFallback?: (commandText: string) => void;
}

const QUICK_COMMANDS = [
  "Open YouTube",
  "Open Netflix",
  "Set volume to 50%",
  "Set brightness to 40%",
  "Switch to dark mode",
  "Start screensaver",
  "Open watchlist",
  "Turn off television"
];

export const VoiceOverlay: React.FC<VoiceOverlayProps> = ({
  visible,
  listening,
  privacyMuted,
  theme,
  statusMessage,
  onClose,
  onToggleListen,
  onLocalActionFallback
}) => {
  const [inputText, setInputText] = useState("");
  const [result, setResult] = useState<VoiceCommandResult | null>(null);
  const [busy, setBusy] = useState(false);

  if (!visible) return null;
  const isDark = theme === "dark";

  const executeText = async (cmdText: string) => {
    const clean = cmdText.trim();
    if (!clean) return;
    setBusy(true);
    const res = await v11Bridge.runVoiceCommand(clean);
    setResult(res);
    setBusy(false);
    if (onLocalActionFallback) onLocalActionFallback(clean);
    if (res.ok && !res.requiresConfirmation) {
      setInputText("");
    }
  };

  const confirmDestructive = async () => {
    if (!result?.confirmToken) return;
    setBusy(true);
    const res = await v11Bridge.runVoiceCommand("", result.confirmToken);
    setResult(res);
    setBusy(false);
  };

  return (
    <div
      data-testid="voice-assistant-overlay"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-50 bg-black/55 backdrop-blur-lg flex items-center justify-center p-6 animate-view-fade"
    >
      <div
        className={`w-full max-w-2xl rounded-[2rem] border p-7 space-y-5 ${
          isDark
            ? "bg-[#10131e]/95 border-white/15 text-white shadow-[0_28px_72px_rgba(0,0,0,0.75)]"
            : "bg-white/95 border-zinc-200 text-zinc-950 shadow-2xl"
        }`}
      >
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div
              className={`w-11 h-11 rounded-2xl flex items-center justify-center ${
                privacyMuted
                  ? "bg-rose-500/20 text-rose-400"
                  : listening
                  ? "bg-indigo-500 text-white animate-pulse"
                  : "bg-indigo-500/20 text-indigo-400"
              }`}
            >
              {privacyMuted ? <MicOff className="w-5 h-5" /> : <Mic className="w-5 h-5" />}
            </div>
            <div>
              <div className="text-xs font-bold uppercase tracking-widest text-indigo-400 flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5" />
                RLTV Voice Assistant (Local)
              </div>
              <div data-testid="voice-overlay-status" className="text-sm font-medium opacity-80">
                {privacyMuted
                  ? "Microphone muted by privacy switch"
                  : listening
                  ? "Listening — speak a TV command..."
                  : statusMessage || "Press Mic button or pick/type a voice command"}
              </div>
            </div>
          </div>
          <button
            type="button"
            data-testid="voice-overlay-close"
            onClick={onClose}
            className={`p-2.5 rounded-full border ${
              isDark ? "bg-white/10 border-white/15" : "bg-zinc-100 border-zinc-200"
            }`}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Animated Waveform Indicator */}
        <div className="flex items-center justify-center gap-1.5 h-10">
          {[14, 26, 36, 20, 32, 24, 38, 18, 28, 16].map((h, i) => (
            <div
              key={i}
              className={`w-1.5 rounded-full transition-all duration-300 ${
                listening && !privacyMuted ? "bg-indigo-400 animate-pulse" : isDark ? "bg-white/15" : "bg-zinc-300"
              }`}
              style={{ height: listening && !privacyMuted ? `${h}px` : "8px" }}
            />
          ))}
        </div>

        {/* Command Input & Push-to-Talk Button */}
        <div className="flex gap-2.5">
          <button
            type="button"
            data-testid="voice-ptt-btn"
            disabled={privacyMuted}
            onClick={onToggleListen}
            className={`px-4 py-3 rounded-2xl text-xs font-bold flex items-center gap-2 shrink-0 ${
              listening
                ? "bg-rose-500 text-white"
                : "bg-indigo-600 text-white disabled:opacity-40"
            }`}
          >
            <Mic className="w-4 h-4" />
            <span>{listening ? "Stop & Process" : "Hold / Speak"}</span>
          </button>
          <input
            data-testid="voice-command-input"
            value={inputText}
            onChange={(e) => setInputText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") executeText(inputText);
            }}
            placeholder='Try: "Search YouTube for Linux tutorials" or "Set volume to 50%"'
            className={`flex-1 px-4 py-3 rounded-2xl border text-sm outline-none ${
              isDark
                ? "bg-black/40 border-white/15 text-white placeholder:text-zinc-500"
                : "bg-zinc-50 border-zinc-300 text-zinc-900"
            }`}
          />
          <button
            type="button"
            data-testid="voice-command-submit"
            disabled={busy || !inputText.trim()}
            onClick={() => executeText(inputText)}
            className="px-4 py-3 rounded-2xl bg-white text-zinc-950 font-semibold text-sm flex items-center gap-1.5 disabled:opacity-40"
          >
            <Send className="w-4 h-4" />
            <span>Run</span>
          </button>
        </div>

        {/* Destructive Command Confirmation Banner */}
        {result?.requiresConfirmation && (
          <div
            data-testid="voice-confirm-box"
            className="p-4 rounded-2xl border border-amber-400/40 bg-amber-500/15 flex items-center justify-between gap-4"
          >
            <div className="flex items-center gap-2.5 text-sm">
              <ShieldAlert className="w-5 h-5 text-amber-400 shrink-0" />
              <span>{result.confirmationPrompt}</span>
            </div>
            <div className="flex gap-2 shrink-0">
              <button
                type="button"
                data-testid="voice-confirm-yes"
                onClick={confirmDestructive}
                className="px-4 py-2 rounded-xl bg-rose-600 text-white text-xs font-bold"
              >
                Confirm
              </button>
              <button
                type="button"
                data-testid="voice-confirm-no"
                onClick={() => setResult(null)}
                className="px-4 py-2 rounded-xl bg-white/10 text-xs font-semibold"
              >
                Cancel
              </button>
            </div>
          </div>
        )}

        {/* Result Banner */}
        {result && !result.requiresConfirmation && (
          <div
            data-testid="voice-result-banner"
            className={`px-4 py-3 rounded-2xl text-sm border ${
              result.ok
                ? "bg-emerald-500/15 border-emerald-400/30 text-emerald-300"
                : "bg-rose-500/15 border-rose-400/30 text-rose-300"
            }`}
          >
            <strong>{result.transcript ? `"${result.transcript}" → ` : ""}</strong>
            {result.message}
          </div>
        )}

        {/* Quick Voice Command Chips */}
        <div>
          <div className="text-xs font-semibold opacity-60 mb-2">Quick Commands</div>
          <div className="flex flex-wrap gap-2">
            {QUICK_COMMANDS.map((cmd) => (
              <button
                key={cmd}
                type="button"
                data-testid={`voice-quick-${cmd.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`}
                onClick={() => executeText(cmd)}
                className={`px-3 py-1.5 rounded-full text-xs font-semibold border ${
                  isDark
                    ? "bg-white/[0.07] border-white/12 hover:bg-white/15"
                    : "bg-zinc-100 border-zinc-200 hover:bg-zinc-200"
                }`}
              >
                {cmd}
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};
