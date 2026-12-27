export type ClockFormat = "12h" | "24h";

export interface DisplayPreferences {
  clockFormat: ClockFormat;
  reduceMotion: boolean;
}

export const DISPLAY_PREFERENCES_KEY = "rltv_display_preferences_v1";
export const DEFAULT_DISPLAY_PREFERENCES: DisplayPreferences = {
  clockFormat: "24h",
  reduceMotion: false
};

export function readDisplayPreferences(): DisplayPreferences {
  try {
    const raw = localStorage.getItem(DISPLAY_PREFERENCES_KEY);
    if (!raw) return { ...DEFAULT_DISPLAY_PREFERENCES };
    const value = JSON.parse(raw);
    return {
      clockFormat: value?.clockFormat === "12h" ? "12h" : "24h",
      reduceMotion: value?.reduceMotion === true
    };
  } catch {
    return { ...DEFAULT_DISPLAY_PREFERENCES };
  }
}

export function saveDisplayPreferences(value: DisplayPreferences): void {
  try {
    localStorage.setItem(DISPLAY_PREFERENCES_KEY, JSON.stringify(value));
  } catch {
    // The current session still works when storage is unavailable.
  }
}

export function formatHomeClock(date: Date, format: ClockFormat, locale?: string): string {
  return date.toLocaleTimeString(locale, {
    hour: format === "12h" ? "numeric" : "2-digit",
    minute: "2-digit",
    hourCycle: format === "12h" ? "h12" : "h23"
  });
}
