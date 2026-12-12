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

  const key = (id: string, row: number, col: number, action: () => void, label: React.ReactNode, selected?: boolean) => (
    <button key={id} type="button" data-testid={`qcp-${id === "close" ? "close-btn" : id}`}
      data-focus-id={`overlay-${id}`} data-focus-scope="overlay" data-focus-row={row} data-focus-col={col}
      aria-label={id === "close" ? "Close controls" : undefined} aria-pressed={selected} onClick={action}>
      {label}
    </button>
  );
  const meter = (value: number) => <div className="level"><i style={{width: value+"%"}}/></div>;
  return (
    <div data-testid="global-nav-overlay" className="controls-shade animate-view-fade"
        onClick={e => { if (e.target === e.currentTarget) onClose(); }}>
      <aside className="quick-panel" role="dialog" aria-modal="true" aria-label="Quick controls"
          data-testid="quick-control-panel">
        <header>
          <h2>Quick controls</h2>
          {isOnline ? <Wifi aria-label="Online"/> : <WifiOff aria-label="Offline"/>}
          <time>{clockText}</time>
          {key("close",0,5,onClose,<X/>)}
        </header>
        <div className="quick-grid main-tools">
          {key("home",1,1,onGoHome,<><Home/>Home</>)}
          {key("settings",1,3,onOpenSettings,<><Settings/>Settings</>)}
          {key("screensaver",1,5,onStartScreensaver,<><Clock/>Screensaver</>)}
        </div>

        <section>
          <h3><Volume2/>Volume<strong data-testid="qcp-volume-value">{muted ? "Muted" : volume+"%"}</strong></h3>
          {meter(muted ? 0 : volume)}
          <div className="quick-grid">
            {key("vol-down",2,1,() => onAdjustVolume(-10),"−10%")}
            {key("vol-mute",2,3,onToggleMute,muted ? <><Volume2/>Unmute</> : <><VolumeX/>Mute</>,muted)}
            {key("vol-up",2,5,() => onAdjustVolume(10),"+10%")}
          </div>
          {key("switch-audio",3,3,onSwitchAudioSink,<><Speaker/><span>{audioSinkName || "Audio output"}</span><small>Switch →</small></>)}
        </section>

        <section>
          <h3><SunDim/>Brightness<strong data-testid="qcp-brightness-value">{brightnessPercent}%</strong></h3>
          {meter(brightnessPercent)}
          <div className="quick-grid">
            {key("bright-down",4,1,() => onChangeBrightness(Math.max(20,brightnessPercent-10)),"−10%")}
            {[40,70,100].map((p,i) => key(`bright-${p}`,4,i+2,() => onChangeBrightness(p),p+"%",brightnessPercent === p))}
            {key("bright-up",4,5,() => onChangeBrightness(Math.min(100,brightnessPercent+10)),"+10%")}
          </div>
        </section>

        <section>
          <h3><Sparkles/>Appearance</h3>
          <div className="quick-grid">
            {key("mode-light",5,1,() => onChangeTheme("light"),<><Sun/>Light</>,themeMode === "manual" && !isDark)}
            {key("mode-dark",5,3,() => onChangeTheme("dark"),<><Moon/>Dark</>,themeMode === "manual" && isDark)}
            {key("mode-auto",5,5,() => onChangeThemeMode("auto"),<><Clock/>Auto</>,themeMode === "auto")}
          </div>
          {key("next-wallpaper",6,3,onCycleWallpaper,<><ImageIcon/><span>{wallpaperName}</span><small>Next wallpaper →</small></>)}
        </section>
        <div className="quick-grid cec-tools">
          {key("cec-wake",7,1,() => onCecAction("wake"),<><Tv/>Wake TV</>)}
          {key("cec-standby",7,3,() => onCecAction("standby"),<><Moon/>Standby</>)}
          {key("cec-mute",7,5,() => onCecAction("mute"),<><VolumeX/>TV mute</>)}
        </div>
        <footer className="quick-grid">
          {key("restart",8,2,onRestart,<><RotateCcw/>Restart</>)}
          {key("power",8,4,onPowerOff,<><Power/>Power off</>)}
        </footer>
      </aside>
    </div>
  );
};
