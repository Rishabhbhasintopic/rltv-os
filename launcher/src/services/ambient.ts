import type { ScreensaverMode } from "./v11Bridge";

export const SCENES = {
  fjord: "Northern lights", dunes: "Dunes", orbit: "Orbit",
  cinema: "Neon rain", music: "Encore", wallpaper: "Wallpaper"
};
export const MODES: Record<ScreensaverMode, string> = {
  clock_waves: "Clock", weather: "Weather", calendar: "Calendar", music: "Audio",
  smarthome: "Smart home", network: "Network", minimal_clock: "Minimal", scenic: "Art only"
};

export const AMBIENT_OPTIONS = {
  scene: SCENES,
  rotation: { off: "Off", minute: "1 min", five: "5 min", fifteen: "15 min" },
  motion: { still: "Still", gentle: "Gentle", vivid: "Lively" },
  position: { left: "Left", center: "Center", right: "Right", drift: "Roam" },
  face: { airy: "Light", strong: "Bold", classic: "Serif" },
  size: { small: "Small", regular: "Medium", large: "Large" },
  format: { twelve: "12 hours", military: "24 hours" },
  seconds: { off: "Off", on: "On" },
  date: { off: "Off", short: "Short", full: "Full" },
  brightness: { dim: "30%", soft: "60%", full: "100%" }
};
export type AmbientSettings = { [K in keyof typeof AMBIENT_OPTIONS]: keyof (typeof AMBIENT_OPTIONS)[K] };
export const defaults: AmbientSettings = {
  scene: "fjord", rotation: "off", motion: "gentle", position: "left",
  face: "airy", size: "regular", format: "twelve", seconds: "off", date: "full", brightness: "full"
};

export function preferences(value?: Partial<AmbientSettings>): AmbientSettings {
  const result = { ...defaults };
  for (const name of Object.keys(defaults) as (keyof AmbientSettings)[]) {
    const choice = value?.[name];
    if (typeof choice === "string" && Object.prototype.hasOwnProperty.call(AMBIENT_OPTIONS[name], choice)) {
      Object.assign(result, { [name]: choice });
    }
  }
  return result;
}

export const imageFor = (scene: AmbientSettings["scene"], wallpaper: string) =>
  scene === "wallpaper" ? wallpaper : `/scenes/${scene}.webp`;
