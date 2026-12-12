import { UITheme } from "./systemBridge";

export interface WallpaperOption {
  id: string;
  name: string;
  palette: string;
  theme: UITheme;
  src: string;
  waveColors: [string, string, string];
}

export const DARK_WALLPAPERS: WallpaperOption[] = [
  {
    id: "dark-silk",
    name: "Silk Obsidian",
    palette: "Studio Glass",
    theme: "dark",
    src: "/wallpapers/wallpaper-dark.jpg",
    waveColors: ["rgba(122, 162, 247, 0.34)", "rgba(187, 154, 247, 0.24)", "rgba(244, 179, 138, 0.18)"]
  },
  {
    id: "dark-tokyo",
    name: "Tokyo Night",
    palette: "Midnight Alpine",
    theme: "dark",
    src: "/wallpapers/dark-tokyo.jpg",
    waveColors: ["rgba(125, 207, 255, 0.34)", "rgba(122, 162, 247, 0.25)", "rgba(187, 154, 247, 0.16)"]
  },
  {
    id: "dark-catppuccin",
    name: "Catppuccin Mocha",
    palette: "Lavender Silk",
    theme: "dark",
    src: "/wallpapers/dark-catppuccin.jpg",
    waveColors: ["rgba(203, 166, 247, 0.34)", "rgba(137, 180, 250, 0.24)", "rgba(245, 194, 231, 0.16)"]
  },
  {
    id: "dark-nord",
    name: "Nordic Polar",
    palette: "Arctic Fjord",
    theme: "dark",
    src: "/wallpapers/dark-nord.jpg",
    waveColors: ["rgba(136, 192, 208, 0.34)", "rgba(129, 161, 193, 0.24)", "rgba(143, 188, 187, 0.17)"]
  },
  {
    id: "dark-everforest",
    name: "Everforest Dusk",
    palette: "Misty Pine",
    theme: "dark",
    src: "/wallpapers/dark-everforest.jpg",
    waveColors: ["rgba(131, 192, 146, 0.32)", "rgba(127, 187, 179, 0.24)", "rgba(167, 192, 128, 0.16)"]
  },
  {
    id: "dark-rosepine",
    name: "Rosé Pine",
    palette: "Dusk Horizon",
    theme: "dark",
    src: "/wallpapers/dark-rosepine.jpg",
    waveColors: ["rgba(235, 188, 186, 0.32)", "rgba(156, 207, 216, 0.24)", "rgba(196, 167, 231, 0.17)"]
  }
];

export const LIGHT_WALLPAPERS: WallpaperOption[] = [
  {
    id: "light-silk",
    name: "Silk Alabaster",
    palette: "Studio Glass",
    theme: "light",
    src: "/wallpapers/wallpaper-light.jpg",
    waveColors: ["rgba(99, 118, 224, 0.26)", "rgba(142, 122, 214, 0.20)", "rgba(218, 148, 118, 0.16)"]
  },
  {
    id: "light-latte",
    name: "Catppuccin Latte",
    palette: "Porcelain Lavender",
    theme: "light",
    src: "/wallpapers/light-latte.jpg",
    waveColors: ["rgba(114, 135, 253, 0.26)", "rgba(136, 57, 239, 0.17)", "rgba(220, 138, 120, 0.16)"]
  },
  {
    id: "light-nord",
    name: "Nordic Frost",
    palette: "Glacier Peaks",
    theme: "light",
    src: "/wallpapers/light-nord.jpg",
    waveColors: ["rgba(94, 129, 172, 0.28)", "rgba(136, 192, 208, 0.22)", "rgba(129, 161, 193, 0.16)"]
  },
  {
    id: "light-everforest",
    name: "Everforest Morning",
    palette: "Linen Sage",
    theme: "light",
    src: "/wallpapers/light-everforest.jpg",
    waveColors: ["rgba(53, 167, 124, 0.24)", "rgba(141, 161, 1, 0.18)", "rgba(127, 187, 179, 0.18)"]
  },
  {
    id: "light-tokyo",
    name: "Tokyo Day",
    palette: "Cobalt Mist",
    theme: "light",
    src: "/wallpapers/light-tokyo.jpg",
    waveColors: ["rgba(52, 84, 138, 0.26)", "rgba(90, 124, 194, 0.21)", "rgba(120, 108, 196, 0.15)"]
  },
  {
    id: "light-rosepine",
    name: "Rosé Dawn",
    palette: "Ivory Blush",
    theme: "light",
    src: "/wallpapers/light-rosepine.jpg",
    waveColors: ["rgba(215, 130, 126, 0.26)", "rgba(86, 148, 159, 0.21)", "rgba(144, 122, 169, 0.16)"]
  }
];

export const SCREENSAVER_TIMEOUT_OPTIONS: { seconds: number; label: string }[] = [
  { seconds: 60, label: "1 min" },
  { seconds: 120, label: "2 min" },
  { seconds: 300, label: "5 min" },
  { seconds: 600, label: "10 min" },
  { seconds: 900, label: "15 min" },
  { seconds: 1800, label: "30 min" },
  { seconds: 0, label: "Off" }
];

export function getWallpaperById(theme: UITheme, id: string): WallpaperOption {
  const list = theme === "dark" ? DARK_WALLPAPERS : LIGHT_WALLPAPERS;
  return list.find((w) => w.id === id) || list[0];
}
