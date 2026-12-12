import React from "react";
import {
  Home,
  Volume2,
  VolumeX,
  Settings,
  Power,
  RotateCcw,
  Sun,
  Moon,
  Sparkles,
  SunDim,
  Tv,
  Clock,
  Image as ImageIcon,
  Speaker,
  Wifi,
  WifiOff,
  X
} from "lucide-react";
import { UITheme, ThemeMode } from "../services/systemBridge";

interface GlobalNavOverlayProps {
  visible: boolean;
  volume: number;
  muted: boolean;
  audioSinkName?: string;
  brightnessPercent: number;
  theme?: UITheme;
  themeMode: ThemeMode;
  wallpaperName: string;
  clockText?: string;
  isOnline?: boolean;
  onClose: () => void;
  onGoHome: () => void;
  onOpenSettings: () => void;
  onAdjustVolume: (delta: number) => void;
  onToggleMute: () => void;
  onSwitchAudioSink: () => void;
  onChangeBrightness: (percent: number) => void;
  onChangeTheme: (theme: UITheme) => void;
  onChangeThemeMode: (mode: ThemeMode) => void;
  onCycleWallpaper: () => void;
  onStartScreensaver: () => void;
  onCecAction: (action: "wake" | "standby" | "mute") => void;
  onRestart: () => void;
  onPowerOff: () => void;
}

export const GlobalNavOverlay: React.FC<GlobalNavOverlayProps> = ({
  visible,
  volume,
  muted,
  audioSinkName,
  brightnessPercent,
  theme = "light",
  themeMode,
  wallpaperName,
  clockText = "",
  isOnline = false,
  onClose,
  onGoHome,
  onOpenSettings,
  onAdjustVolume,
  onToggleMute,
  onSwitchAudioSink,
  onChangeBrightness,
  onChangeTheme,
  onChangeThemeMode,
  onCycleWallpaper,
  onStartScreensaver,
  onCecAction,
  onRestart,
  onPowerOff
}) => {
  if (!visible) return null;
  const isDark = theme === "dark";

  const panelBg = isDark
    ? "bg-[#0f111a]/92 border-white/14 text-white shadow-[-24px_0_64px_rgba(0,0,0,0.65)]"
    : "bg-white/90 border-white text-zinc-950 shadow-[-24px_0_64px_rgba(15,23,42,0.18)]";
  const cardBg = isDark
    ? "bg-white/[0.06] border-white/10"
    : "bg-zinc-100/80 border-zinc-200/80";
  const btnBg = isDark
    ? "bg-white/[0.08] border-white/10 text-white hover:bg-white/15"
    : "bg-white border-zinc-200 text-zinc-900 hover:bg-zinc-50";
  const activeBtn = isDark
    ? "bg-white text-zinc-950 border-transparent shadow-sm"
    : "bg-zinc-950 text-white border-transparent shadow-sm";
  const subCls = isDark ? "text-zinc-400" : "text-zinc-500";

  return (
    <div
      data-testid="global-nav-overlay"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-50 bg-black/40 backdrop-blur-md flex justify-end p-5 animate-view-fade"
    >
      <aside
        data-testid="quick-control-panel"
        aria-label="RL TV Quick Control Panel"
        className={`w-full max-w-[440px] h-full rounded-[2rem] backdrop-blur-2xl border p-6 flex flex-col gap-4 overflow-y-auto ${panelBg}`}
      >
        {/* Header */}
        <div className="flex items-center justify-between shrink-0">
          <div>
            <div className="text-[11px] font-bold uppercase tracking-[0.22em] text-indigo-400">
              Quick Control Panel
            </div>
            <div className="flex items-center gap-2.5 mt-0.5">
              <h2 className="text-xl font-bold tracking-tight">RL TV</h2>
              {clockText && (
                <span className={`text-sm font-semibold tabular-nums ${subCls}`}>• {clockText}</span>
              )}
              {isOnline ? (
                <Wifi className="w-3.5 h-3.5 text-emerald-400" />
              ) : (
                <WifiOff className="w-3.5 h-3.5 text-zinc-500" />
              )}
            </div>
          </div>
          <button
            type="button"
            data-testid="qcp-close-btn"
            data-focus-id="overlay-close"
            data-focus-scope="overlay"
            data-focus-row={0}
            data-focus-col={0}
            onClick={onClose}
            className={`p-2.5 rounded-full border tv-spring ${btnBg}`}
            aria-label="Close Quick Control Panel"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* 1. Night Mode & Wallpaper */}
        <div className={`p-4 rounded-2xl border space-y-3 ${cardBg}`}>
          <div className="flex items-center justify-between text-xs font-semibold">
            <span className="flex items-center gap-1.5 opacity-85">
              <Sparkles className="w-3.5 h-3.5 text-amber-400" />
              Night Mode & Theme
            </span>
            <span className={`text-[11px] ${subCls}`}>
              {themeMode === "auto" ? `Auto (${isDark ? "Dark" : "Light"})` : isDark ? "Dark" : "Light"}
            </span>
          </div>
          <div className="grid grid-cols-3 gap-2">
            <button
              type="button"
              data-testid="qcp-mode-light"
              data-focus-id="overlay-mode-light"
              data-focus-scope="overlay"
              data-focus-row={1}
              data-focus-col={0}
              onClick={() => onChangeTheme("light")}
              className={`py-2.5 rounded-xl border text-xs font-semibold flex items-center justify-center gap-1.5 tv-spring ${
                themeMode === "manual" && !isDark ? activeBtn : btnBg
              }`}
            >
              <Sun className="w-3.5 h-3.5" />
              <span>Day</span>
            </button>
            <button
              type="button"
              data-testid="qcp-mode-dark"
              data-focus-id="overlay-mode-dark"
              data-focus-scope="overlay"
              data-focus-row={1}
              data-focus-col={1}
              onClick={() => onChangeTheme("dark")}
              className={`py-2.5 rounded-xl border text-xs font-semibold flex items-center justify-center gap-1.5 tv-spring ${
                themeMode === "manual" && isDark ? activeBtn : btnBg
              }`}
            >
              <Moon className="w-3.5 h-3.5" />
              <span>Night</span>
            </button>
            <button
              type="button"
              data-testid="qcp-mode-auto"
              data-focus-id="overlay-mode-auto"
              data-focus-scope="overlay"
              data-focus-row={1}
              data-focus-col={2}
              onClick={() => onChangeThemeMode(themeMode === "auto" ? "manual" : "auto")}
              className={`py-2.5 rounded-xl border text-xs font-semibold flex items-center justify-center gap-1.5 tv-spring ${
                themeMode === "auto" ? activeBtn : btnBg
              }`}
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>Auto</span>
            </button>
          </div>
          <button
            type="button"
            data-testid="qcp-next-wallpaper"
            data-focus-id="overlay-next-wallpaper"
            data-focus-scope="overlay"
            data-focus-row={2}
            data-focus-col={0}
            onClick={onCycleWallpaper}
            className={`w-full py-2 px-3 rounded-xl border text-xs font-semibold flex items-center justify-between tv-spring ${btnBg}`}
          >
            <span className="flex items-center gap-2">
              <ImageIcon className="w-3.5 h-3.5 opacity-75" />
              <span>Wallpaper: {wallpaperName}</span>
            </span>
            <span className={`text-[11px] ${subCls}`}>Next →</span>
          </button>
        </div>

        {/* 2. Volume & Audio Output */}
        <div className={`p-4 rounded-2xl border space-y-3 ${cardBg}`}>
          <div className="flex items-center justify-between text-xs font-semibold">
            <span className="flex items-center gap-1.5 opacity-85">
              {muted ? <VolumeX className="w-4 h-4 text-rose-400" /> : <Volume2 className="w-4 h-4" />}
              Volume
            </span>
            <span data-testid="qcp-volume-value" className="tabular-nums font-bold">
              {muted ? "Muted" : `${volume}%`}
            </span>
          </div>
          <div className={`w-full h-2 rounded-full overflow-hidden ${isDark ? "bg-white/15" : "bg-zinc-200"}`}>
            <div
              className={`h-full rounded-full transition-all duration-150 ${
                muted ? "bg-rose-500" : isDark ? "bg-white" : "bg-zinc-950"
              }`}
              style={{ width: `${muted ? 0 : volume}%` }}
            />
          </div>
          <div className="grid grid-cols-3 gap-2">
            <button
              type="button"
              data-testid="qcp-vol-down"
              data-focus-id="overlay-vol-down"
              data-focus-scope="overlay"
              data-focus-row={3}
              data-focus-col={0}
              onClick={() => onAdjustVolume(-10)}
              className={`py-2.5 rounded-xl border text-xs font-semibold tv-spring ${btnBg}`}
            >
              -10%
            </button>
            <button
              type="button"
              data-testid="qcp-vol-mute"
              data-focus-id="overlay-vol-mute"
              data-focus-scope="overlay"
              data-focus-row={3}
              data-focus-col={1}
              onClick={onToggleMute}
              className={`py-2.5 rounded-xl border text-xs font-semibold tv-spring ${muted ? activeBtn : btnBg}`}
            >
              {muted ? "Unmute" : "Mute"}
            </button>
            <button
              type="button"
              data-testid="qcp-vol-up"
              data-focus-id="overlay-vol-up"
              data-focus-scope="overlay"
              data-focus-row={3}
              data-focus-col={2}
              onClick={() => onAdjustVolume(10)}
              className={`py-2.5 rounded-xl border text-xs font-semibold tv-spring ${btnBg}`}
            >
              +10%
            </button>
          </div>
          <button
            type="button"
            data-testid="qcp-switch-audio"
            data-focus-id="overlay-switch-audio"
            data-focus-scope="overlay"
            data-focus-row={4}
            data-focus-col={0}
            onClick={onSwitchAudioSink}
            className={`w-full py-2 px-3 rounded-xl border text-xs font-semibold flex items-center justify-between tv-spring ${btnBg}`}
          >
            <span className="flex items-center gap-2 truncate">
              <Speaker className="w-3.5 h-3.5 opacity-75 shrink-0" />
              <span className="truncate">{audioSinkName || "Audio Output"}</span>
            </span>
            <span className={`text-[11px] shrink-0 ml-2 ${subCls}`}>Switch</span>
          </button>
        </div>

        {/* 3. TV Brightness */}
        <div className={`p-4 rounded-2xl border space-y-3 ${cardBg}`}>
          <div className="flex items-center justify-between text-xs font-semibold">
            <span className="flex items-center gap-1.5 opacity-85">
              <SunDim className="w-4 h-4 text-amber-400" />
              TV Brightness
            </span>
            <span data-testid="qcp-brightness-value" className="tabular-nums font-bold">
              {brightnessPercent}%
            </span>
          </div>
          <div className={`w-full h-2 rounded-full overflow-hidden ${isDark ? "bg-white/15" : "bg-zinc-200"}`}>
            <div
              className={`h-full rounded-full transition-all duration-150 ${isDark ? "bg-amber-300" : "bg-zinc-900"}`}
              style={{ width: `${brightnessPercent}%` }}
            />
          </div>
          <div className="grid grid-cols-5 gap-1.5">
            <button
              type="button"
              data-testid="qcp-bright-down"
              data-focus-id="overlay-bright-down"
              data-focus-scope="overlay"
              data-focus-row={5}
              data-focus-col={0}
              onClick={() => onChangeBrightness(Math.max(20, brightnessPercent - 10))}
              className={`py-2 rounded-xl border text-xs font-semibold tv-spring ${btnBg}`}
            >
              -10%
            </button>
            {[40, 70, 100].map((pct, i) => (
              <button
                key={pct}
                type="button"
                data-testid={`qcp-bright-${pct}`}
                data-focus-id={`overlay-bright-${pct}`}
                data-focus-scope="overlay"
                data-focus-row={5}
                data-focus-col={i + 1}
                onClick={() => onChangeBrightness(pct)}
                className={`py-2 rounded-xl border text-xs font-semibold tv-spring ${
                  brightnessPercent === pct ? activeBtn : btnBg
                }`}
              >
                {pct}%
              </button>
            ))}
            <button
              type="button"
              data-testid="qcp-bright-up"
              data-focus-id="overlay-bright-up"
              data-focus-scope="overlay"
              data-focus-row={5}
              data-focus-col={4}
              onClick={() => onChangeBrightness(Math.min(100, brightnessPercent + 10))}
              className={`py-2 rounded-xl border text-xs font-semibold tv-spring ${btnBg}`}
            >
              +10%
            </button>
          </div>
        </div>

        {/* 4. Screensaver & HDMI-CEC TV Quick Actions */}
        <div className="grid grid-cols-2 gap-2.5">
          <button
            type="button"
            data-testid="qcp-screensaver"
            data-focus-id="overlay-screensaver"
            data-focus-scope="overlay"
            data-focus-row={6}
            data-focus-col={0}
            onClick={onStartScreensaver}
            className={`py-3 px-3 rounded-2xl border text-xs font-semibold flex items-center justify-center gap-2 tv-spring ${btnBg}`}
          >
            <Clock className="w-3.5 h-3.5 text-indigo-400" />
            <span>Screensaver</span>
          </button>
          <button
            type="button"
            data-testid="qcp-cec-wake"
            data-focus-id="overlay-cec-wake"
            data-focus-scope="overlay"
            data-focus-row={6}
            data-focus-col={1}
            onClick={() => onCecAction("wake")}
            className={`py-3 px-3 rounded-2xl border text-xs font-semibold flex items-center justify-center gap-2 tv-spring ${btnBg}`}
          >
            <Tv className="w-3.5 h-3.5 text-emerald-400" />
            <span>Wake TV (CEC)</span>
          </button>
          <button
            type="button"
            data-testid="qcp-cec-standby"
            data-focus-id="overlay-cec-standby"
            data-focus-scope="overlay"
            data-focus-row={7}
            data-focus-col={0}
            onClick={() => onCecAction("standby")}
            className={`py-2.5 px-3 rounded-2xl border text-xs font-semibold flex items-center justify-center gap-2 tv-spring ${btnBg}`}
          >
            <Tv className="w-3.5 h-3.5 opacity-75" />
            <span>TV Standby</span>
          </button>
          <button
            type="button"
            data-testid="qcp-cec-mute"
            data-focus-id="overlay-cec-mute"
            data-focus-scope="overlay"
            data-focus-row={7}
            data-focus-col={1}
            onClick={() => onCecAction("mute")}
            className={`py-2.5 px-3 rounded-2xl border text-xs font-semibold flex items-center justify-center gap-2 tv-spring ${btnBg}`}
          >
            <VolumeX className="w-3.5 h-3.5 opacity-75" />
            <span>TV Mute (CEC)</span>
          </button>
        </div>

        {/* 5. Navigation & Power Footer */}
        <div className="grid grid-cols-2 gap-2.5 mt-auto pt-1">
          <button
            type="button"
            data-focus-id="overlay-home"
            data-focus-scope="overlay"
            data-focus-row={8}
            data-focus-col={0}
            onClick={onGoHome}
            className={`py-3 px-3 rounded-2xl text-xs font-semibold flex items-center justify-center gap-2 tv-spring ${activeBtn}`}
          >
            <Home className="w-3.5 h-3.5" />
            <span>Home</span>
          </button>
          <button
            type="button"
            data-focus-id="overlay-settings"
            data-focus-scope="overlay"
            data-focus-row={8}
            data-focus-col={1}
            onClick={onOpenSettings}
            className={`py-3 px-3 rounded-2xl border text-xs font-semibold flex items-center justify-center gap-2 tv-spring ${btnBg}`}
          >
            <Settings className="w-3.5 h-3.5" />
            <span>Settings</span>
          </button>
          <button
            type="button"
            data-testid="qcp-restart"
            data-focus-id="overlay-restart"
            data-focus-scope="overlay"
            data-focus-row={9}
            data-focus-col={0}
            onClick={onRestart}
            className={`py-2.5 px-3 rounded-2xl border text-xs font-semibold flex items-center justify-center gap-2 tv-spring ${btnBg}`}
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Restart</span>
          </button>
          <button
            type="button"
            data-testid="qcp-power"
            data-focus-id="overlay-power"
            data-focus-scope="overlay"
            data-focus-row={9}
            data-focus-col={1}
            onClick={onPowerOff}
            className={`py-2.5 px-3 rounded-2xl border text-xs font-semibold flex items-center justify-center gap-2 tv-spring ${btnBg}`}
          >
            <Power className="w-3.5 h-3.5 text-rose-400" />
            <span>Power Off</span>
          </button>
        </div>
      </aside>
    </div>
  );
};
