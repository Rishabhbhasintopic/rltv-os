import React, { useEffect, useRef, useState } from "react";
import { CloudSun, Wifi, WifiOff, Music, Home as HomeIcon, Calendar } from "lucide-react";
import { UITheme } from "../services/systemBridge";
import { WallpaperOption } from "../services/wallpapers";
import { ScreensaverMode, WeatherInfo } from "../services/v11Bridge";

interface AmbientScreensaverProps {
  visible: boolean;
  theme: UITheme;
  wallpaper: WallpaperOption;
  mode?: ScreensaverMode;
  weather?: WeatherInfo | null;
  isOnline?: boolean;
  wifiSsid?: string;
  ipAddress?: string;
  onWake: () => void;
}

export const AmbientScreensaver: React.FC<AmbientScreensaverProps> = ({
  visible,
  theme,
  wallpaper,
  mode = "clock_waves",
  weather = null,
  isOnline = false,
  wifiSsid = "",
  ipAddress = "",
  onWake
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [now, setNow] = useState<Date>(() => new Date());
  const [drift, setDrift] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const isDark = theme === "dark";

  useEffect(() => {
    if (!visible) return;
    setNow(new Date());
    const tick = setInterval(() => {
      const d = new Date();
      setNow(d);
      const t = d.getTime() / 45000;
      setDrift({
        x: Math.round(Math.sin(t) * 18),
        y: Math.round(Math.cos(t * 0.7) * 10)
      });
    }, 1000);
    return () => clearInterval(tick);
  }, [visible]);

  useEffect(() => {
    if (!visible) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    let ctx: CanvasRenderingContext2D | null = null;
    try {
      ctx = canvas.getContext("2d");
    } catch {
      ctx = null;
    }
    if (!ctx) return;

    let rafId = 0;
    let width = window.innerWidth || 1920;
    let height = window.innerHeight || 1080;
    const resize = () => {
      width = window.innerWidth || 1920;
      height = window.innerHeight || 1080;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      ctx?.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    window.addEventListener("resize", resize);

    const [c1, c2, c3] = wallpaper.waveColors;
    const waves = [
      { baseY: 0.67, amp: 34, freq: 0.0022, speed: 0.00052, phase: 0.0, fill: c3, stroke: isDark ? "rgba(255,255,255,0.10)" : "rgba(255,255,255,0.55)" },
      { baseY: 0.73, amp: 42, freq: 0.0018, speed: -0.00044, phase: 1.8, fill: c2, stroke: isDark ? "rgba(255,255,255,0.14)" : "rgba(255,255,255,0.65)" },
      { baseY: 0.79, amp: 32, freq: 0.0026, speed: 0.00068, phase: 3.4, fill: c1, stroke: isDark ? "rgba(255,255,255,0.20)" : "rgba(255,255,255,0.78)" },
      { baseY: 0.85, amp: 24, freq: 0.0031, speed: -0.00058, phase: 5.1, fill: c2, stroke: isDark ? "rgba(255,255,255,0.16)" : "rgba(255,255,255,0.62)" },
      { baseY: 0.91, amp: 18, freq: 0.0020, speed: 0.00038, phase: 2.5, fill: c1, stroke: isDark ? "rgba(255,255,255,0.12)" : "rgba(255,255,255,0.48)" }
    ];
    const startTime = performance.now();
    const showWaves = mode !== "minimal_clock" && mode !== "scenic";

    const draw = (ts: number) => {
      if (!ctx) return;
      ctx.clearRect(0, 0, width, height);
      if (showWaves) {
        const elapsed = ts - startTime;
        for (let i = 0; i < waves.length; i++) {
          const w = waves[i];
          const yCenter = height * w.baseY;
          const shift = elapsed * w.speed + w.phase;
          ctx.beginPath();
          ctx.moveTo(0, height);
          const step = Math.max(12, Math.floor(width / 120));
          for (let x = 0; x <= width + step; x += step) {
            const y = yCenter + Math.sin(x * w.freq + shift) * w.amp + Math.cos(x * w.freq * 0.55 - shift * 0.72) * (w.amp * 0.45);
            ctx.lineTo(x, y);
          }
          ctx.lineTo(width, height);
          ctx.closePath();
          const grad = ctx.createLinearGradient(0, yCenter - w.amp * 1.4, 0, height);
          grad.addColorStop(0, w.fill);
          grad.addColorStop(1, isDark ? "rgba(6, 8, 14, 0.04)" : "rgba(244, 246, 252, 0.04)");
          ctx.fillStyle = grad;
          ctx.fill();
          ctx.beginPath();
          for (let x = 0; x <= width + step; x += step) {
            const y = yCenter + Math.sin(x * w.freq + shift) * w.amp + Math.cos(x * w.freq * 0.55 - shift * 0.72) * (w.amp * 0.45);
            if (x === 0) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
          }
          ctx.strokeStyle = w.stroke;
          ctx.lineWidth = 1.5;
          ctx.stroke();
        }
      }
      rafId = window.requestAnimationFrame(draw);
    };

    rafId = window.requestAnimationFrame(draw);
    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener("resize", resize);
    };
  }, [visible, isDark, wallpaper, mode]);

  if (!visible) return null;

  const hours24 = now.getHours();
  const hours12 = hours24 % 12 || 12;
  const minutes = String(now.getMinutes()).padStart(2, "0");
  const seconds = String(now.getSeconds()).padStart(2, "0");
  const ampm = hours24 >= 12 ? "PM" : "AM";
  const dateStr = now.toLocaleDateString([], { weekday: "long", month: "long", day: "numeric" });

  return (
    <div
      data-testid="ambient-screensaver"
      data-screensaver-mode={mode}
      role="dialog"
      aria-label="RL TV Ambient Screensaver"
      onClick={onWake}
      onMouseMove={onWake}
      className={`fixed inset-0 z-50 overflow-hidden select-none cursor-none animate-view-fade ${
        isDark ? "bg-[#070910] text-white" : "bg-[#eef1f8] text-zinc-900"
      }`}
    >
      <img
        src={wallpaper.src}
        alt=""
        aria-hidden="true"
        className={`absolute inset-0 w-full h-full object-cover transition-opacity duration-700 ${
          mode === "scenic" ? "opacity-95" : isDark ? "opacity-35 scale-105" : "opacity-65 scale-105"
        }`}
      />
      <div
        aria-hidden="true"
        className="absolute inset-0"
        style={{
          background: isDark
            ? mode === "scenic"
              ? "linear-gradient(180deg, rgba(0,0,0,0.12) 0%, rgba(0,0,0,0.45) 100%)"
              : "radial-gradient(65% 60% at 50% 34%, rgba(16, 20, 34, 0.25) 0%, rgba(5, 7, 13, 0.86) 100%)"
            : "radial-gradient(65% 60% at 50% 34%, rgba(255, 255, 255, 0.22) 0%, rgba(232, 237, 248, 0.72) 100%)"
        }}
      />

      <canvas
        ref={canvasRef}
        data-testid="screensaver-waves-canvas"
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 w-full h-full"
      />

      <div
        className="relative z-10 h-full flex flex-col items-center justify-center pb-20 transition-transform duration-1000 ease-out"
        style={{ transform: `translate3d(${drift.x}px, ${drift.y}px, 0)` }}
      >
        <div className={`text-xs font-semibold uppercase tracking-[0.34em] mb-4 ${isDark ? "text-white/50" : "text-zinc-600"}`}>
          RL TV OS 1.1 • {mode.replace("_", " ")}
        </div>

        <div className="flex items-baseline gap-3">
          <span
            data-testid="screensaver-clock-time"
            className={`text-[9rem] leading-none font-extralight tracking-tight tabular-nums ${
              isDark ? "text-white drop-shadow-[0_12px_40px_rgba(0,0,0,0.65)]" : "text-zinc-900"
            }`}
          >
            {hours12}:{minutes}
          </span>
          <div className="flex flex-col items-start justify-end pb-4 gap-1">
            <span className={`text-2xl font-medium tracking-widest uppercase ${isDark ? "text-white/65" : "text-zinc-600"}`}>{ampm}</span>
            {mode !== "minimal_clock" && (
              <span className={`text-xl font-light tabular-nums ${isDark ? "text-white/40" : "text-zinc-500"}`}>:{seconds}</span>
            )}
          </div>
        </div>

        <div data-testid="screensaver-clock-date" className={`mt-4 text-2xl font-light tracking-wide ${isDark ? "text-white/75" : "text-zinc-700"}`}>
          {dateStr}
        </div>

        {/* Mode-Specific Ambient Dashboard Widget Pill */}
        {mode === "weather" && (
          <div className="mt-6 px-6 py-3 rounded-full bg-white/10 backdrop-blur-xl border border-white/15 flex items-center gap-3 text-lg">
            <CloudSun className="w-6 h-6 text-amber-300" />
            <span>{weather?.city || "Local"}: <strong>{weather?.temperature != null ? `${weather.temperature}${weather.units}` : weather?.condition || "Clear"}</strong></span>
          </div>
        )}
        {mode === "calendar" && (
          <div className="mt-6 px-6 py-3 rounded-full bg-white/10 backdrop-blur-xl border border-white/15 flex items-center gap-3 text-base">
            <Calendar className="w-5 h-5 text-indigo-300" />
            <span>Week {Math.ceil(now.getDate() / 7)} • {now.toLocaleDateString([], { month: "long", year: "numeric" })}</span>
          </div>
        )}
        {mode === "music" && (
          <div className="mt-6 px-6 py-3 rounded-full bg-white/10 backdrop-blur-xl border border-white/15 flex items-center gap-3 text-base">
            <Music className="w-5 h-5 text-emerald-300" />
            <span>Ambient Audio Ready • Spotify / Kodi / YouTube</span>
          </div>
        )}
        {mode === "smarthome" && (
          <div className="mt-6 px-6 py-3 rounded-full bg-white/10 backdrop-blur-xl border border-white/15 flex items-center gap-3 text-base">
            <HomeIcon className="w-5 h-5 text-amber-300" />
            <span>Smart Home Ambient Dashboard</span>
          </div>
        )}
        {mode === "network" && (
          <div className="mt-6 px-6 py-3 rounded-full bg-white/10 backdrop-blur-xl border border-white/15 flex items-center gap-3 text-base">
            {isOnline ? <Wifi className="w-5 h-5 text-emerald-400" /> : <WifiOff className="w-5 h-5 text-rose-400" />}
            <span>{isOnline ? `${wifiSsid || "Connected"} • ${ipAddress || "LAN Online"}` : "Offline"}</span>
          </div>
        )}
      </div>

      <div className={`absolute bottom-7 inset-x-0 z-10 text-center text-xs font-medium tracking-[0.22em] uppercase ${isDark ? "text-white/35" : "text-zinc-600/65"}`}>
        Press any button to wake
      </div>
    </div>
  );
};
