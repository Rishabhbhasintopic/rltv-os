export type Palette = "classic" | "amoled" | "ocean" | "sunset";
export type Language = "en" | "hi";
export type WeatherUnit = "auto" | "C" | "F";
export interface CommunityPreferences {
  palette: Palette;
  textSize: "normal" | "large";
  highContrast: boolean;
  language: Language;
  showWeather: boolean;
  weatherUnit: WeatherUnit;
}

export const COMMUNITY_KEY = "rltv_community_preferences_v1";
export const COMMUNITY_DEFAULTS: CommunityPreferences = {
  palette: "classic", textSize: "normal", highContrast: false,
  language: "en", showWeather: true, weatherUnit: "auto"
};

export function readCommunityPreferences(): CommunityPreferences {
  try {
    const p = JSON.parse(localStorage.getItem(COMMUNITY_KEY) || "{}");
    return {
      palette: ["classic", "amoled", "ocean", "sunset"].includes(p?.palette) ? p.palette : "classic",
      textSize: p?.textSize === "large" ? "large" : "normal",
      highContrast: p?.highContrast === true,
      language: p?.language === "hi" ? "hi" : "en",
      showWeather: p?.showWeather !== false,
      weatherUnit: ["C", "F"].includes(p?.weatherUnit) ? p.weatherUnit : "auto"
    };
  } catch { return { ...COMMUNITY_DEFAULTS }; }
}

export function saveCommunityPreferences(p: CommunityPreferences): void {
  try { localStorage.setItem(COMMUNITY_KEY, JSON.stringify(p)); } catch { /* session only */ }
}

/** Weather API values already use the units in its response. */
export function formatTemperature(value: number | null | undefined, source: string, unit: WeatherUnit): string | null {
  if (typeof value !== "number" || !Number.isFinite(value)) return null;
  const from = /f/i.test(source) ? "F" : "C";
  const to = unit === "auto" ? from : unit;
  const converted = from === to ? value : to === "F" ? value * 9 / 5 + 32 : (value - 32) * 5 / 9;
  return `${Math.round(converted)}°${to}`;
}
