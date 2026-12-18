import React from "react";
import { Volume1, Volume2, VolumeX } from "lucide-react";
import { UITheme } from "../services/systemBridge";

interface VolumeOsdProps {
  visible: boolean;
  volume: number;
  muted: boolean;
  sinkName?: string;
  theme: UITheme;
}

export const VolumeOsd: React.FC<VolumeOsdProps> = ({
  visible,
  volume,
  muted,
  sinkName,
  theme
}) => {
  const isDark = theme === "dark";
  const pct = Math.max(0, Math.min(100, Math.round(volume)));
  const Icon = muted || pct === 0 ? VolumeX : pct < 45 ? Volume1 : Volume2;

  return (
    <div
      data-testid="system-volume-osd"
      aria-live="polite"
      className={`fixed top-20 left-1/2 -translate-x-1/2 z-[2147483647] pointer-events-none transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${
        visible
          ? "opacity-100 translate-y-0 scale-100"
          : "opacity-0 -translate-y-4 scale-95"
      }`}
    >
      <div
        className={`min-w-[18rem] max-w-[24rem] px-5 py-3 rounded-full flex items-center gap-3.5 backdrop-blur-2xl border ${
          isDark
            ? "bg-zinc-900/90 text-white border-white/15 shadow-[0_18px_44px_rgba(0,0,0,0.55)]"
            : "bg-white/88 text-zinc-950 border-white/95 shadow-[0_14px_38px_rgba(15,23,42,0.14)]"
        }`}
      >
        <Icon className={`w-5 h-5 shrink-0 ${muted ? "text-rose-500" : ""}`} />
        <div className="flex-1 min-w-0">
          <div className="flex items-center justify-between gap-3 mb-1.5">
            <span
              className={`text-[11px] font-semibold truncate ${
                isDark ? "text-zinc-400" : "text-zinc-500"
              }`}
            >
              {sinkName || "System Audio"}
            </span>
            <span
              data-testid="system-volume-osd-value"
              className="text-xs font-bold tabular-nums shrink-0"
            >
              {muted ? "Muted" : `${pct}%`}
            </span>
          </div>
          <div
            className={`w-full h-1.5 rounded-full overflow-hidden ${
              isDark ? "bg-white/15" : "bg-zinc-200/90"
            }`}
          >
            <div
              className={`h-full rounded-full transition-all duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] ${
                muted
                  ? "bg-rose-500"
                  : isDark
                  ? "bg-white"
                  : "bg-zinc-950"
              }`}
              style={{ width: `${muted ? 0 : pct}%` }}
            />
          </div>
        </div>
      </div>
    </div>
  );
};
