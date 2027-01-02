import { CommunityPreferences, readCommunityPreferences, saveCommunityPreferences } from "./services/communityPreferences";
import { translate } from "./services/translations";
import { HomeWeather } from "./components/HomeWeather";
import { WatchlistScreen } from "./components/WatchlistScreen";
import { DisplayPreferences, readDisplayPreferences, saveDisplayPreferences, formatHomeClock } from "./services/displayPreferences";
import { useSleepTimer } from "./services/useSleepTimer";
import { listenForTyping } from "./services/phoneTyping";
import { PhoneButton, PhoneDialog, PhoneProvider } from "./components/PhoneRemote";
import { playCue, soundsEnabled, SOUNDS_KEY } from "./services/navigationSounds";
import { TVBrand, sceneFor } from "./components/TVBrand";
import React, { useState, useEffect, useLayoutEffect, useMemo, useRef, useCallback } from "react";
import {
  Home,
  LayoutGrid,
  Search,
  SlidersHorizontal,
  Wifi,
  WifiOff,
  Play,
  MoveHorizontal,
  Star,
  Sun,
  Moon,
  Sparkles,
  Bookmark,
  Speaker,
  Activity
} from "lucide-react";
import {
  SpatialNavigationEngine,
  RemoteAction,
  RemoteKeyEventLog
} from "./navigation/NavigationEngine";
import { INITIAL_APPS } from "./services/appCatalog";
import { cacheOrder, moveApp, orderedApps, readOrder } from "./services/homeOrder";
import {
  EMPTY_TELEMETRY,
  SystemTelemetry,
  UITheme,
  ThemeMode,
  NightScheduleType,
  CustomKeyBinding,
  systemBridge
} from "./services/systemBridge";
import {
  OnScreenKeyboard,
  InputFieldCategory
} from "./keyboard/OnScreenKeyboard";
import { SettingsScreen } from "./settings/SettingsScreen";
import { GlobalNavOverlay } from "./components/GlobalNavOverlay";
import { VolumeOsd } from "./components/VolumeOsd";
import { AmbientScreensaver } from "./components/AmbientScreensaver";
import {
  DEFAULT_HOME_CONFIG,
  HomeConfig,
  RecentActivityItem,
  WeatherInfo,
  WatchlistItem,
  v11Bridge
} from "./services/v11Bridge";
import { DARK_WALLPAPERS, LIGHT_WALLPAPERS, getWallpaperById } from "./services/wallpapers";

type TopTab = "home" | "apps" | "search" | "settings";

const TOP_TABS: { id: TopTab; label: string; icon: React.ReactNode }[] = [
  { id: "home", label: "Home", icon: <Home className="w-4 h-4" /> },
  { id: "apps", label: "Apps", icon: <LayoutGrid className="w-4 h-4" /> },
  { id: "search", label: "Search", icon: <Search className="w-4 h-4" /> },
  { id: "settings", label: "Settings", icon: <SlidersHorizontal className="w-4 h-4" /> }
];

function getGreetingForHour(h: number): string {
  if (h < 12) return "Good morning";
  if (h < 17) return "Good afternoon";
  return "Good evening";
}

const FAVORITES_STORAGE_KEY = "rltv_favorites_v1";
const THEME_STORAGE_KEY = "rltv_theme_v1";
const WALLPAPER_LIGHT_KEY = "rltv_wallpaper_light_v1";
const WALLPAPER_DARK_KEY = "rltv_wallpaper_dark_v1";
const SCREENSAVER_TIMEOUT_KEY = "rltv_screensaver_timeout_v1";
const THEME_MODE_KEY = "rltv_theme_mode_v1";
const NIGHT_SCHED_TYPE_KEY = "rltv_night_sched_type_v1";
const NIGHT_START_KEY = "rltv_night_start_v1";
const NIGHT_END_KEY = "rltv_night_end_v1";
const BRIGHTNESS_KEY = "rltv_brightness_v1";

function parseHHMM(val: string, fallbackMin: number): number {
  const parts = val.split(":");
  const h = Number(parts[0]);
  const m = Number(parts[1] || 0);
  if (Number.isFinite(h) && Number.isFinite(m) && h >= 0 && h <= 23 && m >= 0 && m <= 59) {
    return h * 60 + m;
  }
  return fallbackMin;
}

function fmtHHMM(minFromMidnight: number): string {
  const m = ((minFromMidnight % 1440) + 1440) % 1440;
  return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
}

function computeLocalSolar(now: Date): { sunriseMin: number; sunsetMin: number } {
  const startOfYear = new Date(now.getFullYear(), 0, 0);
  const doy = Math.floor((now.getTime() - startOfYear.getTime()) / 86400000);
  const tzOffsetHours = -now.getTimezoneOffset() / 60;
  const lat = 28.6139;
  const lon = tzOffsetHours * 15.0;
  const gamma = ((2 * Math.PI) / 365) * (doy - 1);
  const eqtime =
    229.18 *
    (0.000075 +
      0.001868 * Math.cos(gamma) -
      0.032077 * Math.sin(gamma) -
      0.014615 * Math.cos(2 * gamma) -
      0.040849 * Math.sin(2 * gamma));
  const decl =
    0.006918 -
    0.399912 * Math.cos(gamma) +
    0.070257 * Math.sin(gamma) -
    0.006758 * Math.cos(2 * gamma) +
    0.000907 * Math.sin(2 * gamma) -
    0.002697 * Math.cos(3 * gamma) +
    0.00148 * Math.sin(3 * gamma);
  const latRad = (lat * Math.PI) / 180;
  const zenRad = (90.833 * Math.PI) / 180;
  const cosHa =
    Math.cos(zenRad) / (Math.cos(latRad) * Math.cos(decl)) - Math.tan(latRad) * Math.tan(decl);
  if (cosHa > 1 || cosHa < -1) return { sunriseMin: 360, sunsetMin: 1080 };
  const haDeg = (Math.acos(cosHa) * 180) / Math.PI;
  const sunriseUtc = 720 - 4 * (lon + haDeg) - eqtime;
  const sunsetUtc = 720 - 4 * (lon - haDeg) - eqtime;
  return {
    sunriseMin: ((Math.round(sunriseUtc + tzOffsetHours * 60) % 1440) + 1440) % 1440,
    sunsetMin: ((Math.round(sunsetUtc + tzOffsetHours * 60) % 1440) + 1440) % 1440
  };
}

function evaluateAutoNightTheme(
  schedType: NightScheduleType,
  startTime: string,
  endTime: string,
  now: Date = new Date()
): { theme: UITheme; sunrise: string; sunset: string } {
  const { sunriseMin, sunsetMin } = computeLocalSolar(now);
  const curMin = now.getHours() * 60 + now.getMinutes();
  const darkStart = schedType === "solar" ? sunsetMin : parseHHMM(startTime, 19 * 60);
  const darkEnd = schedType === "solar" ? sunriseMin : parseHHMM(endTime, 7 * 60);
  let isNight = false;
  if (darkStart > darkEnd) {
    isNight = curMin >= darkStart || curMin < darkEnd;
  } else if (darkStart < darkEnd) {
    isNight = curMin >= darkStart && curMin < darkEnd;
  }
  return {
    theme: isNight ? "dark" : "light",
    sunrise: fmtHHMM(sunriseMin),
    sunset: fmtHHMM(sunsetMin)
  };
}

function loadSavedString(key: string, fallback: string): string {
  try {
    return localStorage.getItem(key) || fallback;
  } catch {
    return fallback;
  }
}

function loadSavedScreensaverTimeout(): number {
  try {
    const raw = localStorage.getItem(SCREENSAVER_TIMEOUT_KEY);
    if (raw !== null) {
      const n = Number(raw);
      if (Number.isFinite(n) && n >= 0) return n;
    }
  } catch {
    // ignore
  }
  return 300;
}

function loadFavorites(): string[] {
  try {
    const raw = localStorage.getItem(FAVORITES_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed.filter((x) => typeof x === "string");
    }
  } catch {
    // ignore
  }
  return [];
}

function loadSavedTheme(): UITheme {
  try {
    const raw = localStorage.getItem(THEME_STORAGE_KEY);
    if (raw === "dark" || raw === "light") return raw;
  } catch {
    // ignore
  }
  return "light";
}

export const App: React.FC = () => {
  const urlParams =
    typeof window !== "undefined" ? new URLSearchParams(window.location.search) : new URLSearchParams();
  const isStandaloneOsk = urlParams.get("mode") === "osk";

  const initialTabParam = urlParams.get("tab");
  const [activeTab, setActiveTab] = useState<TopTab>(
    initialTabParam === "settings" ||
      initialTabParam === "apps" ||
      initialTabParam === "search"
      ? initialTabParam
      : "home"
  );
  const [customBindings, setCustomBindings] = useState<Record<string, CustomKeyBinding>>({});
  const capturingRemoteKeyRef = useRef<boolean>(false);
  const apps = INITIAL_APPS;
  const [favorites, setFavorites] = useState<string[]>(() => loadFavorites());
  const [theme, setThemeState] = useState<UITheme>(() => loadSavedTheme());
  const [wallpaperLight, setWallpaperLight] = useState<string>(() =>
    loadSavedString(WALLPAPER_LIGHT_KEY, "light-silk")
  );
  const [wallpaperDark, setWallpaperDark] = useState<string>(() =>
    loadSavedString(WALLPAPER_DARK_KEY, "dark-silk")
  );
  const [screensaverTimeoutSeconds, setScreensaverTimeoutSeconds] = useState<number>(() =>
    loadSavedScreensaverTimeout()
  );
  const [screensaverActive, setScreensaverActive] = useState<boolean>(false);
  const [themeMode, setThemeMode] = useState<ThemeMode>(() =>
    loadSavedString(THEME_MODE_KEY, "manual") === "auto" ? "auto" : "manual"
  );
  const [nightScheduleType, setNightScheduleType] = useState<NightScheduleType>(() =>
    loadSavedString(NIGHT_SCHED_TYPE_KEY, "custom") === "solar" ? "solar" : "custom"
  );
  const [nightStartTime, setNightStartTime] = useState<string>(() =>
    loadSavedString(NIGHT_START_KEY, "19:00")
  );
  const [nightEndTime, setNightEndTime] = useState<string>(() =>
    loadSavedString(NIGHT_END_KEY, "07:00")
  );
  const [brightnessPercent, setBrightnessPercent] = useState<number>(() => {
    const n = Number(loadSavedString(BRIGHTNESS_KEY, "100"));
    return Number.isFinite(n) ? Math.max(20, Math.min(100, n)) : 100;
  });
  const pendingSaves = useRef(0);
  const saveQueue = useRef(Promise.resolve());
  const [homeConfig, setHomeConfig] = useState<HomeConfig>(() => ({ ...DEFAULT_HOME_CONFIG, appOrder: readOrder() }));
  const [editOrder, setEditOrder] = useState<string[] | null>(null);
  const savedApps = useMemo(() => orderedApps(homeConfig.appOrder, favorites), [homeConfig.appOrder, favorites]);
  const sortedApps = useMemo(() => editOrder === null ? savedApps : orderedApps(editOrder, favorites),
    [editOrder, savedApps, favorites]);
  const firstAppId = savedApps[0].id;
  const [heroAppId, setHeroAppId] = useState(firstAppId);
  const hasInteracted = useRef(false);
  const [weather, setWeather] = useState<WeatherInfo | null>(null);
  const [showWatchlist, setShowWatchlist] = useState(false);
  const closeWatchlist = useCallback(() => {
    setShowWatchlist(false);
    setTimeout(() => { navRef.current.setFocus("open-watchlist"); }, 30);
  }, []);
  const [watchlist, setWatchlist] = useState<WatchlistItem[]>([]);
  const [recentActivity, setRecentActivity] = useState<RecentActivityItem[]>([]);
  const [universalResults, setUniversalResults] = useState<Record<string, any> | null>(null);
  const [brightnessBackend, setBrightnessBackend] = useState<"ddcutil" | "software">("software");
  const screensaverActiveRef = useRef<boolean>(false);
  const idleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [focusedId, setFocusedId] = useState<string>("home-app-" + firstAppId);
  const [overlayOpen, setOverlayOpen] = useState(false);

  const [oskState, setOskState] = useState<{
    visible: boolean;
    label: string;
    fieldType: InputFieldCategory;
    initialValue: string;
    onCommit: (val: string, action: "done" | "search") => void;
  }>({
    visible: isStandaloneOsk || urlParams.get("osk") === "1",
    label: urlParams.get("label") || "Search",
    fieldType: (urlParams.get("type") as InputFieldCategory) || "search",
    initialValue: urlParams.get("value") || "",
    onCommit: (val, act) => {
      systemBridge.commitExternalOskText(val, act === "search" || act === "done");
    }
  });

  const [telemetry, setTelemetry] = useState<SystemTelemetry>(EMPTY_TELEMETRY);
  const [phoneOpen, setPhoneOpen] = useState<false | "manage" | "pair">(false);
  const closePhone = useCallback(() => setPhoneOpen(false), []);
  const [overscanPx, setOverscanPx] = useState<number>(12);
  const [volume, setVolume] = useState<number>(80);
  const [navigationSounds, setNavigationSounds] = useState(soundsEnabled);
  const soundSave = useRef<Promise<unknown> | null>(null);
  const [muted, setMuted] = useState<boolean>(false);
  const [volHudVisible, setVolHudVisible] = useState<boolean>(false);
  const [volHudSink, setVolHudSink] = useState<string>("");
  const volHudTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [searchQuery, setSearchQuery] = useState<string>("");
  const [standby, setStandby] = useState(false);
  const [osdToast, setOsdToast] = useState<string>("");
  const [communityPreferences, setCommunityPreferences] = useState(readCommunityPreferences);
  const t = (label: string) => translate(communityPreferences.language, label);
  const changeCommunityPreferences = (patch: Partial<CommunityPreferences>) =>
    setCommunityPreferences(current => ({ ...current, ...patch }));
  const [displayPreferences, setDisplayPreferences] = useState(readDisplayPreferences);
  const changeDisplayPreferences = useCallback((patch: Partial<DisplayPreferences>) => {
    setDisplayPreferences(current => ({ ...current, ...patch }));
  }, []);
  const [clockText, setClockText] = useState<string>("");
  const [dateText, setDateText] = useState<string>("");
  const [lastKeyEvent, setLastKeyEvent] = useState<RemoteKeyEventLog | null>(null);

  const navRef = useRef<SpatialNavigationEngine>(new SpatialNavigationEngine());
  const okDownTimeRef = useRef<number | null>(null);

  const isDark = theme === "dark";
  const activeLightWp = getWallpaperById("light", wallpaperLight);
  const activeDarkWp = getWallpaperById("dark", wallpaperDark);
  const activeWallpaper = isDark ? activeDarkWp : activeLightWp;
  const solarInfo = evaluateAutoNightTheme(nightScheduleType, nightStartTime, nightEndTime);
  const heroApp = apps.find((a) => a.id === heroAppId) || apps[0] || INITIAL_APPS[0];
  const isHeroFav = favorites.includes(heroApp.id);

  const showToast = useCallback((msg: string) => setOsdToast(msg), []);
  const expireSleepTimer = useCallback(() => {
    void systemBridge.executeRemoteTask("system:tv_power_off").then(result => {
      if (!result.ok) showToast("Sleep timer: TV standby unavailable");
    }).catch(() => showToast("Sleep timer: TV standby unavailable"));
  }, [showToast]);
  const sleepTimer = useSleepTimer(expireSleepTimer);

  const syncFocus = useCallback((id: string) => {
    if (id) {
      setFocusedId(id);
      if (id.startsWith("grid-app-")) setHeroAppId(id.slice(9));
      if (id.startsWith("home-app-")) {
        setHeroAppId(id.replace("home-app-", ""));
      }
    }
  }, []);

  const showVolumeHud = useCallback((vol: number, isMuted: boolean, sinkName?: string) => {
    setVolume(Math.max(0, Math.min(100, Math.round(vol))));
    setMuted(isMuted);
    if (sinkName !== undefined) setVolHudSink(sinkName);
    setVolHudVisible(true);
    if (volHudTimerRef.current) clearTimeout(volHudTimerRef.current);
    volHudTimerRef.current = setTimeout(() => setVolHudVisible(false), 2200);
  }, []);

  useEffect(() => {
    if (!osdToast) return;
    const t = setTimeout(() => setOsdToast(""), 2400);
    return () => clearTimeout(t);
  }, [osdToast]);

  const handleChangeTheme = useCallback((nextTheme: UITheme) => {
    setThemeMode("manual");
    setThemeState(nextTheme);
    try {
      localStorage.setItem(THEME_MODE_KEY, "manual");
      localStorage.setItem(THEME_STORAGE_KEY, nextTheme);
    } catch {
      // ignore
    }
    systemBridge.updateDisplaySettings({ themeMode: "manual", theme: nextTheme });
  }, []);

  const handleChangeThemeMode = useCallback(
    (nextMode: ThemeMode) => {
      setThemeMode(nextMode);
      try { localStorage.setItem(THEME_MODE_KEY, nextMode); } catch {}
      if (nextMode === "auto") {
        const evalRes = evaluateAutoNightTheme(nightScheduleType, nightStartTime, nightEndTime);
        setThemeState(evalRes.theme);
        try { localStorage.setItem(THEME_STORAGE_KEY, evalRes.theme); } catch {}
        systemBridge.updateDisplaySettings({
          themeMode: "auto",
          nightScheduleType,
          nightStartTime,
          nightEndTime
        });
        showToast(
          `Auto Night Mode (${nightScheduleType === "solar" ? `Sunset ${evalRes.sunset} → Sunrise ${evalRes.sunrise}` : `${nightStartTime} → ${nightEndTime}`})`
        );
      } else {
        systemBridge.updateDisplaySettings({ themeMode: "manual", theme });
        showToast(`Manual ${theme === "dark" ? "Dark" : "Light"} Mode`);
      }
    },
    [nightScheduleType, nightStartTime, nightEndTime, theme, showToast]
  );

  const handleChangeNightSchedule = useCallback(
    (patch: {
      nightScheduleType?: NightScheduleType;
      nightStartTime?: string;
      nightEndTime?: string;
    }) => {
      const nextType = patch.nightScheduleType ?? nightScheduleType;
      const nextStart = patch.nightStartTime ?? nightStartTime;
      const nextEnd = patch.nightEndTime ?? nightEndTime;
      setNightScheduleType(nextType);
      setNightStartTime(nextStart);
      setNightEndTime(nextEnd);
      try {
        localStorage.setItem(NIGHT_SCHED_TYPE_KEY, nextType);
        localStorage.setItem(NIGHT_START_KEY, nextStart);
        localStorage.setItem(NIGHT_END_KEY, nextEnd);
      } catch {}
      if (themeMode === "auto") {
        const evalRes = evaluateAutoNightTheme(nextType, nextStart, nextEnd);
        setThemeState(evalRes.theme);
        try { localStorage.setItem(THEME_STORAGE_KEY, evalRes.theme); } catch {}
      }
      systemBridge.updateDisplaySettings({
        themeMode,
        nightScheduleType: nextType,
        nightStartTime: nextStart,
        nightEndTime: nextEnd
      });
      showToast(
        nextType === "solar"
          ? "Night schedule: Sunset → Sunrise"
          : `Night schedule: ${nextStart} → ${nextEnd}`
      );
    },
    [nightScheduleType, nightStartTime, nightEndTime, themeMode, showToast]
  );

  const handleQuickNightModeCycle = useCallback(() => {
    if (themeMode === "manual" && theme === "light") {
      handleChangeTheme("dark");
      showToast("Dark Mode (Manual)");
    } else if (themeMode === "manual" && theme === "dark") {
      handleChangeThemeMode("auto");
    } else {
      handleChangeTheme("light");
      showToast("Light Mode (Manual)");
    }
  }, [themeMode, theme, handleChangeTheme, handleChangeThemeMode, showToast]);

  const handleChangeBrightness = useCallback(
    (nextPercent: number) => {
      const clamped = Math.max(20, Math.min(100, Math.round(nextPercent)));
      setBrightnessPercent(clamped);
      try { localStorage.setItem(BRIGHTNESS_KEY, String(clamped)); } catch {}
      systemBridge.setHardwareBrightness({ brightnessPercent: clamped }).then((res) => {
        if (res.activeBackend === "ddcutil" || res.activeBackend === "software") {
          setBrightnessBackend(res.activeBackend);
        }
      });
      showToast(`Brightness: ${clamped}%`);
    },
    [showToast]
  );

  // Periodic Auto Night Mode schedule check (every 30s)
  useEffect(() => {
    if (themeMode !== "auto") return;
    const apply = () => {
      const evalRes = evaluateAutoNightTheme(nightScheduleType, nightStartTime, nightEndTime);
      setThemeState((cur) => {
        if (cur !== evalRes.theme) {
          try { localStorage.setItem(THEME_STORAGE_KEY, evalRes.theme); } catch {}
          return evalRes.theme;
        }
        return cur;
      });
    };
    apply();
    const timer = setInterval(apply, 30000);
    return () => clearInterval(timer);
  }, [themeMode, nightScheduleType, nightStartTime, nightEndTime]);

  const handleChangeWallpaper = useCallback(
    (targetTheme: UITheme, wallpaperId: string) => {
      if (targetTheme === "dark") {
        setWallpaperDark(wallpaperId);
        try { localStorage.setItem(WALLPAPER_DARK_KEY, wallpaperId); } catch {}
        systemBridge.updateDisplaySettings({ wallpaperDark: wallpaperId });
      } else {
        setWallpaperLight(wallpaperId);
        try { localStorage.setItem(WALLPAPER_LIGHT_KEY, wallpaperId); } catch {}
        systemBridge.updateDisplaySettings({ wallpaperLight: wallpaperId });
      }
      const wp = getWallpaperById(targetTheme, wallpaperId);
      showToast(`Wallpaper: ${wp.name}`);
    },
    [showToast]
  );

  const handleCycleWallpaper = useCallback(() => {
    const list = theme === "dark" ? DARK_WALLPAPERS : LIGHT_WALLPAPERS;
    const curId = theme === "dark" ? wallpaperDark : wallpaperLight;
    const idx = list.findIndex((w) => w.id === curId);
    const next = list[(idx + 1) % list.length];
    handleChangeWallpaper(theme, next.id);
  }, [theme, wallpaperDark, wallpaperLight, handleChangeWallpaper]);

  const handleChangeScreensaverTimeout = useCallback(
    (seconds: number) => {
      setScreensaverTimeoutSeconds(seconds);
      try { localStorage.setItem(SCREENSAVER_TIMEOUT_KEY, String(seconds)); } catch {}
      systemBridge.updateDisplaySettings({
        screensaverEnabled: seconds > 0,
        screensaverTimeoutSeconds: seconds
      });
      showToast(seconds === 0 ? "Screensaver turned off" : `Screensaver starts after ${Math.round(seconds / 60)} min`);
    },
    [showToast]
  );

  const wakeScreensaver = useCallback(() => {
    if (screensaverActiveRef.current) {
      screensaverActiveRef.current = false;
      setScreensaverActive(false);
    }
  }, []);

  const resetIdleTimer = useCallback(() => {
    if (idleTimerRef.current) {
      clearTimeout(idleTimerRef.current);
      idleTimerRef.current = null;
    }
    if (screensaverTimeoutSeconds <= 0 || screensaverActiveRef.current) return;
    idleTimerRef.current = setTimeout(() => {
      if (!capturingRemoteKeyRef.current) {
        screensaverActiveRef.current = true;
        setScreensaverActive(true);
      }
    }, screensaverTimeoutSeconds * 1000);
  }, [screensaverTimeoutSeconds]);

  const handlePreviewScreensaver = useCallback(() => {
    if (idleTimerRef.current) {
      clearTimeout(idleTimerRef.current);
      idleTimerRef.current = null;
    }
    screensaverActiveRef.current = true;
    setScreensaverActive(true);
  }, []);

  useEffect(() => {
    screensaverActiveRef.current = screensaverActive;
  }, [screensaverActive]);

  useEffect(() => {
    if (isStandaloneOsk) return;
    resetIdleTimer();
    const onActivity = () => {
      if (screensaverActiveRef.current) {
        wakeScreensaver();
      }
      resetIdleTimer();
    };
    window.addEventListener("mousemove", onActivity, { passive: true });
    window.addEventListener("mousedown", onActivity, { passive: true });
    window.addEventListener("wheel", onActivity, { passive: true });
    window.addEventListener("touchstart", onActivity, { passive: true });
    return () => {
      if (idleTimerRef.current) clearTimeout(idleTimerRef.current);
      window.removeEventListener("mousemove", onActivity);
      window.removeEventListener("mousedown", onActivity);
      window.removeEventListener("wheel", onActivity);
      window.removeEventListener("touchstart", onActivity);
    };
  }, [isStandaloneOsk, resetIdleTimer, wakeScreensaver]);

  const handleSetVolume = useCallback(
    (nextVol: number) => {
      const clamped = Math.max(0, Math.min(100, Math.round(nextVol)));
      showVolumeHud(clamped, clamped === 0 ? muted : false, telemetry.activeAudioSink);
      systemBridge.setAudioVolume({ volume: clamped, muted: clamped === 0 ? muted : false }).then((res) => {
        if (res) {
          showVolumeHud(res.volumePercent, res.muted, res.activeAudioSink);
        }
      });
    },
    [muted, showVolumeHud, telemetry.activeAudioSink]
  );

  const handleAdjustVolume = useCallback(
    (delta: number) => {
      const next = Math.max(0, Math.min(100, volume + delta));
      const nextMuted = delta > 0 ? false : muted;
      showVolumeHud(next, nextMuted, telemetry.activeAudioSink);
      systemBridge.setAudioVolume({ volume: next, muted: nextMuted }).then((res) => {
        if (res) showVolumeHud(res.volumePercent, res.muted, res.activeAudioSink);
      });
    },
    [volume, muted, showVolumeHud, telemetry.activeAudioSink]
  );

  const handleToggleMute = useCallback(() => {
    showVolumeHud(volume, !muted, telemetry.activeAudioSink);
    systemBridge.setAudioVolume({ muted: !muted }).then((res) => {
      if (res) showVolumeHud(res.volumePercent, res.muted, res.activeAudioSink);
    });
  }, [muted, volume, showVolumeHud, telemetry.activeAudioSink]);

  const polling = useRef(false);
  const refreshTelemetry = useCallback(() => {
    if (polling.current) return;
    polling.current = true;
    const initialPreference = soundSave.current === null;
    systemBridge.fetchTelemetry().then((data) => {
      if (initialPreference && soundSave.current === null &&
          typeof data.navigationSounds === "boolean") {
        setNavigationSounds(data.navigationSounds);
      }
      setTelemetry(data);
      if (typeof data.volumePercent === "number") setVolume(data.volumePercent);
      if (typeof data.muted === "boolean") setMuted(data.muted);
      if (data.activeAudioSink) setVolHudSink(data.activeAudioSink);
      if (data.theme === "dark" || data.theme === "light") {
        setThemeState((cur) => {
          if (cur !== data.theme) {
            try {
              localStorage.setItem(THEME_STORAGE_KEY, data.theme);
            } catch {
              // ignore
            }
          }
          return data.theme;
        });
      }
      if (typeof data.wallpaperLight === "string") {
        setWallpaperLight(data.wallpaperLight);
        try { localStorage.setItem(WALLPAPER_LIGHT_KEY, data.wallpaperLight); } catch {}
      }
      if (typeof data.wallpaperDark === "string") {
        setWallpaperDark(data.wallpaperDark);
        try { localStorage.setItem(WALLPAPER_DARK_KEY, data.wallpaperDark); } catch {}
      }
      if (typeof data.screensaverTimeoutSeconds === "number") {
        setScreensaverTimeoutSeconds(data.screensaverTimeoutSeconds);
        try { localStorage.setItem(SCREENSAVER_TIMEOUT_KEY, String(data.screensaverTimeoutSeconds)); } catch {}
      }
      if (data.themeMode === "auto" || data.themeMode === "manual") {
        setThemeMode(data.themeMode);
        try { localStorage.setItem(THEME_MODE_KEY, data.themeMode); } catch {}
      }
      if (data.nightScheduleType === "solar" || data.nightScheduleType === "custom") {
        setNightScheduleType(data.nightScheduleType);
        try { localStorage.setItem(NIGHT_SCHED_TYPE_KEY, data.nightScheduleType); } catch {}
      }
      if (typeof data.nightStartTime === "string") {
        setNightStartTime(data.nightStartTime);
        try { localStorage.setItem(NIGHT_START_KEY, data.nightStartTime); } catch {}
      }
      if (typeof data.nightEndTime === "string") {
        setNightEndTime(data.nightEndTime);
        try { localStorage.setItem(NIGHT_END_KEY, data.nightEndTime); } catch {}
      }
      if (typeof data.brightnessPercent === "number") {
        setBrightnessPercent(Math.max(20, Math.min(100, data.brightnessPercent)));
        try { localStorage.setItem(BRIGHTNESS_KEY, String(data.brightnessPercent)); } catch {}
      }
    }).catch(() => {}).finally(() => { polling.current = false; });
  }, []);

  useEffect(() => {
    saveCommunityPreferences(communityPreferences);
  }, [communityPreferences]);

  useEffect(() => {
    saveDisplayPreferences(displayPreferences);
  }, [displayPreferences]);

  useEffect(() => {
    const updateClock = () => {
      const now = new Date();
      setClockText(formatHomeClock(now, displayPreferences.clockFormat));
      setDateText(now.toLocaleDateString([], { weekday: "short", month: "short", day: "numeric" }));
    };
    updateClock();
    const timer = setInterval(updateClock, 15000);
    return () => clearInterval(timer);
  }, [displayPreferences.clockFormat]);

  useEffect(() => {
    refreshTelemetry();
    const telemetryTimer = setInterval(refreshTelemetry, 5000);
    systemBridge.connectWebSocket();
    const unsubVol = systemBridge.onVolumeOsd((payload) => {
      showVolumeHud(payload.volumePercent, payload.muted, payload.activeAudioSink);
    });
    systemBridge.fetchRemoteBindings().then((b) => {
      if (b && Object.keys(b).length > 0) setCustomBindings(b);
    });
    const unsubBindings = systemBridge.onBindingsUpdated((b) => setCustomBindings(b));
    const unsubTheme = systemBridge.onThemeChange((nextTheme) => {
      setThemeState(nextTheme);
      try {
        localStorage.setItem(THEME_STORAGE_KEY, nextTheme);
      } catch {
        // ignore
      }
    });
    const unsubRaw = systemBridge.onRawMessage((msg) => {
      if (!msg || typeof msg !== "object") return;
      if (msg.type === "TV_POWER_STATE") {
        setPhoneOpen(false);
        setStandby(Boolean(msg.isStandby));
      } else if (msg.type === "UI_NAVIGATE_TAB" && ["home", "apps", "search", "settings"].includes(msg.tab)) {
        hasInteracted.current = true;
        setEditOrder(null);
        setActiveTab(msg.tab as TopTab);
      } else if (msg.type === "UI_SEARCH" && typeof msg.query === "string") {
        hasInteracted.current = true;
        setSearchQuery(msg.query);
        setActiveTab("search");
      } else if (msg.type === "UI_START_SCREENSAVER") {
        setScreensaverActive(true);
      } else if (msg.type === "HOME_CONFIG_CHANGE" && msg.config && !pendingSaves.current) {
        setHomeConfig((prev) => ({ ...prev, ...msg.config }));
      }
    });
    return () => {
      clearInterval(telemetryTimer);
      unsubVol();
      unsubTheme();
      unsubBindings();
      unsubRaw();
    };
  }, [refreshTelemetry, showVolumeHud]);

  const refreshV11Data = useCallback(() => {
    const before = saveQueue.current;
    v11Bridge.getHomeConfig().then((res) => {
      if (res?.ok && res.config && before === saveQueue.current && !pendingSaves.current) setHomeConfig((prev) => ({ ...prev, ...res.config }));
    });
    v11Bridge.getWatchlist().then((r) => {
      if (r) {
        setRecentActivity(r.recent || []);
        setWatchlist(r.items || []);
      }
    });
  }, []);

  useEffect(() => {
    if (isStandaloneOsk) return;
    refreshV11Data();
  }, [isStandaloneOsk, refreshV11Data]);

  useEffect(() => {
    if (activeTab !== "search") return;
    let current = true;
    setUniversalResults(null);
    v11Bridge.universalSearch(searchQuery).then((res) => {
      if (current) setUniversalResults(res);
    });
    return () => { current = false; };
  }, [activeTab, searchQuery]);

  useEffect(() => {
    if (isStandaloneOsk) return;
    let current = true;
    const refresh = () => v11Bridge.getWeather().then(data => {
      if (current && data) setWeather(data);
    });
    setWeather(null);
    void refresh();
    const interval = setInterval(refresh, 15 * 60 * 1000);
    return () => { current = false; clearInterval(interval); };
  }, [isStandaloneOsk, homeConfig.weatherCity, homeConfig.weatherLat, homeConfig.weatherLon, homeConfig.weatherUnits]);

  const handleSaveHomeConfig = useCallback((patch: Partial<HomeConfig>) => {
    const personal = patch.greetingName !== undefined || patch.weatherCity !== undefined;
    // The forecast endpoint reads the saved coordinates. Wait for the write before refreshing.
    if (!personal) setHomeConfig((prev) => ({ ...prev, ...patch }));
    pendingSaves.current += 1;
    saveQueue.current = saveQueue.current.then(async () => {
      const saved = await v11Bridge.saveHomeConfig(patch);
      if (!saved?.ok) showToast(personal ? "Could not save. Please try again." : "Settings offline · changes apply until restart");
      else if (personal) {
        setHomeConfig(prev => ({ ...prev, ...patch }));
        showToast(patch.weatherCity ? "Weather location saved" : "Greeting saved");
      } else if (patch.appOrder) showToast(patch.appOrder.length ? "App order saved" : "Default order restored");
    }).catch(() => showToast("Could not save preferences")).finally(() => { pendingSaves.current -= 1; });
  }, [showToast]);

  useEffect(() => {
    if (!isStandaloneOsk) cacheOrder(homeConfig.appOrder);
  }, [homeConfig.appOrder, isStandaloneOsk]);

  useEffect(() => {
    if (activeTab !== "home" || standby || screensaverActive || overlayOpen || oskState.visible) {
      setEditOrder(null);
    }
  }, [activeTab, standby, screensaverActive, overlayOpen, oskState.visible]);

  const startMove = () => {
    const id = "home-app-" + heroApp.id;
    if (navRef.current.setFocus(id)) {
      syncFocus(id);
      setEditOrder(savedApps.map(app => app.id));
    }
  };

  const finishMove = useCallback((save: boolean) => {
    if (save && editOrder !== null) {
      const changed = editOrder.length === 0 ? homeConfig.appOrder?.length :
        editOrder.some((id, index) => id !== savedApps[index]?.id);
      if (changed) handleSaveHomeConfig({ appOrder: editOrder });
    }
    setEditOrder(null);
  }, [editOrder, savedApps, homeConfig.appOrder, handleSaveHomeConfig]);

  const moveSelected = useCallback((direction: -1 | 1) => {
    setEditOrder(order => {
      if (!order) return null;
      const ids = order.length ? order : orderedApps([], favorites).map(app => app.id);
      const next = moveApp(ids, heroApp.id, direction);
      return next === ids ? order : next;
    });
  }, [heroApp.id, favorites]);

  const openOsk = useCallback(
    (config: {
      label: string;
      fieldType: InputFieldCategory;
      initialValue: string;
      onCommit: (val: string, action: "done" | "search") => void;
    }) => {
      setOskState({
        visible: true,
        label: config.label,
        fieldType: config.fieldType,
        initialValue: config.initialValue,
        onCommit: config.onCommit
      });
      setTimeout(() => {
        navRef.current.pushScope("osk", "osk-char-1-0");
        syncFocus(navRef.current.getCurrentFocusId());
      }, 25);
    },
    [syncFocus]
  );

  const enteringSsh = oskState.visible && oskState.fieldType === "ssh-password";
  useEffect(() => {
    if (!enteringSsh) return;
    systemBridge.setLocalKeyboard(true);
    return () => systemBridge.setLocalKeyboard(false);
  }, [enteringSsh]);

  // Each SSH step remounts the keyboard to discard the previous secret.
  useEffect(() => {
    if (enteringSsh && navRef.current.getActiveScope() === "osk") {
      if (navRef.current.setFocus("osk-char-1-0")) syncFocus("osk-char-1-0");
    }
  }, [enteringSsh, oskState.label, syncFocus]);

  const closeOsk = useCallback(() => {
    setOskState((prev) => ({ ...prev, visible: false, initialValue: "",
      onCommit: prev.fieldType === "ssh-password" ? () => {} : prev.onCommit }));
    setTimeout(() => {
      navRef.current.popScope("osk");
      syncFocus(navRef.current.getCurrentFocusId());
    }, 25);
  }, [syncFocus]);

  useEffect(() => {
    if (isStandaloneOsk) return;
    const unsubOsk = systemBridge.onExternalOskRequest((payload) => {
      if (payload.visible) {
        openOsk({
          label: payload.label || "Text Input",
          fieldType: (payload.fieldType as InputFieldCategory) || "text",
          initialValue: payload.initialValue || "",
          onCommit: (val, act) => {
            systemBridge.commitExternalOskText(val, act === "search" || act === "done");
            closeOsk();
          }
        });
      }
    });
    return () => unsubOsk();
  }, [isStandaloneOsk, openOsk, closeOsk]);

  const toggleFavorite = useCallback((appId: string) => {
    setFavorites((prev) => {
      const next = prev.includes(appId) ? prev.filter((id) => id !== appId) : [...prev, appId];
      try {
        localStorage.setItem(FAVORITES_STORAGE_KEY, JSON.stringify(next));
      } catch {
        // ignore
      }
      return next;
    });
  }, []);

  useEffect(() => {
    if (isStandaloneOsk) return;
    fetch("/api/apps/last-launch-error")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d && d.hasError && d.message) {
          showToast(String(d.message));
        }
      })
      .catch(() => {});
  }, [isStandaloneOsk, showToast]);

  const launchAppById = useCallback(
    (appId: string) => {
      const app = apps.find((a) => a.id === appId);
      if (!app) return;
      showToast(`Opening ${app.name}...`);
      systemBridge.launchApp(app.id, true).then((res: any) => {
        if (res && res.supervised) return;
        if (res && res.message && res.ok === false) {
          showToast(String(res.message));
          return;
        }
        if (app.id !== "kodi" && app.url && app.url.startsWith("http")) {
          const isJsdom = typeof navigator !== "undefined" && navigator.userAgent.includes("jsdom");
          if (!isJsdom) {
            setTimeout(() => {
              window.location.href = app.url!;
            }, 180);
          }
        }
      });
    },
    [apps, showToast]
  );

  const handleSaveBinding = useCallback((binding: CustomKeyBinding) => {
    setCustomBindings((prev) => ({ ...prev, [binding.key]: binding }));
    systemBridge.saveRemoteBinding(binding).then((updated) => {
      if (updated) setCustomBindings(updated);
    });
  }, []);

  const handleDeleteBinding = useCallback((key: string) => {
    setCustomBindings((prev) => {
      const next = { ...prev };
      delete next[key];
      return next;
    });
    systemBridge.deleteRemoteBinding(key).then((updated) => {
      if (updated) setCustomBindings(updated);
    });
  }, []);

  const handleCaptureModeChange = useCallback((capturing: boolean) => {
    capturingRemoteKeyRef.current = capturing;
  }, []);

  const executeCustomTask = useCallback(
    (task: string) => {
      if (task.startsWith("app:")) {
        launchAppById(task.slice(4));
        return;
      }
      if (task === "system:home") {
        setEditOrder(null);
        setActiveTab("home");
        return;
      }
      if (task === "system:settings") {
        setActiveTab("settings");
        return;
      }
      if (task === "system:toggle_theme") {
        handleChangeTheme(theme === "dark" ? "light" : "dark");
        showToast(theme === "dark" ? "Light Mode" : "Dark Mode");
        return;
      }
      if (task === "system:vol_up") {
        handleAdjustVolume(5);
        return;
      }
      if (task === "system:vol_down") {
        handleAdjustVolume(-5);
        return;
      }
      if (task === "system:mute") {
        handleToggleMute();
        return;
      }
      if (task === "system:next_audio_sink") {
        systemBridge.executeRemoteTask("system:next_audio_sink").then((res) => {
          if (res.activeSink) showToast(`Audio Output: ${res.activeSink}`);
          refreshTelemetry();
        });
        return;
      }
      if (task === "system:osk") {
        setActiveTab("search");
        openOsk({
          label: "Search Apps",
          fieldType: "search",
          initialValue: searchQuery,
          onCommit: (val) => {
            setSearchQuery(val);
            closeOsk();
          }
        });
        return;
      }
      if (task.startsWith("system:tv_power_")) {
        systemBridge.executeRemoteTask(task).then(res => showToast(res.ok ? "TV power requested" : "TV power is unavailable"));
        return;
      }
      if (task === "system:reboot") {
        systemBridge.powerAction("reboot");
        return;
      }
      if (task === "system:shutdown") {
        systemBridge.powerAction("shutdown");
        return;
      }
    },
    [
      launchAppById,
      handleChangeTheme,
      theme,
      showToast,
      handleAdjustVolume,
      handleToggleMute,
      refreshTelemetry,
      openOsk,
      searchQuery,
      closeOsk
    ]
  );

  const openOverlay = useCallback(() => {
    setOverlayOpen(true);
    setTimeout(() => {
      navRef.current.pushScope("overlay", "overlay-home");
      syncFocus(navRef.current.getCurrentFocusId());
    }, 20);
  }, [syncFocus]);

  const closeOverlay = useCallback(() => {
    setOverlayOpen(false);
    setTimeout(() => {
      navRef.current.popScope("overlay");
      syncFocus(navRef.current.getCurrentFocusId());
    }, 20);
  }, [syncFocus]);

  const cue = useCallback((kind: "move" | "click") => {
    if (navigationSounds && !muted && volume > 0 && !standby) playCue(kind);
  }, [navigationSounds, muted, volume, standby]);

  const toggleSounds = () => {
    const enabled = !navigationSounds;
    setNavigationSounds(enabled);
    try { localStorage.setItem(SOUNDS_KEY, enabled ? "on" : "off"); } catch {}
    if (enabled && !muted && volume > 0) playCue("click");
    // Preserve rapid remote toggles in order, even if the backend is busy.
    const save = () => systemBridge.updateDisplaySettings({ navigationSounds: enabled });
    soundSave.current = soundSave.current ? soundSave.current.then(save, save) : save();
  };

  useEffect(() => {
    if (standby || phoneOpen || overlayOpen || screensaverActive || oskState.visible) return;
    return listenForTyping();
  }, [standby, phoneOpen, overlayOpen, screensaverActive, oskState.visible]);

  const dispatchAction = useCallback(
    (action: RemoteAction, rawEvent?: Partial<RemoteKeyEventLog>) => {
      const engine = navRef.current;
      hasInteracted.current = true;
      if (["UP", "DOWN", "LEFT", "RIGHT"].includes(action)) cue("move");
      if (["BACK", "HOME", "MENU", "LONG_PRESS_OK"].includes(action)) cue("click");
      if (phoneOpen) {
        if (action === "UP" || action === "DOWN" || action === "LEFT" || action === "RIGHT") {
          engine.move(action);
          return;
        }
        if (action === "OK") { engine.activateCurrent(); return; }
        if (["BACK", "HOME", "MENU"].includes(action)) setPhoneOpen(false);
        if (!["HOME", "MENU", "VOL_UP", "VOL_DOWN", "MUTE"].includes(action)) return;
      }
      // OK normally triggers a DOM click. In edit mode we consume it here.
      if (action === "OK" && editOrder !== null && activeTab === "home" &&
          engine.getActiveScope() === "root") cue("click");
      setLastKeyEvent({
        timestamp: new Date().toLocaleTimeString([], { hour12: false }),
        rawCode: rawEvent?.rawCode || action,
        keyCode: rawEvent?.keyCode || 0,
        normalizedAction: action,
        deviceName: rawEvent?.deviceName || "Remote / Keyboard",
        focusedElementId: engine.getCurrentFocusId(),
        activeAppId: "rltv-launcher",
        activeScope: engine.getActiveScope()
      });

      if (editOrder !== null && activeTab === "home" && engine.getActiveScope() === "root") {
        if (action === "LEFT" || action === "RIGHT") {
          moveSelected(action === "LEFT" ? -1 : 1);
          return;
        }
        if (action === "UP") { setEditOrder([]); return; }
        if (action === "DOWN") return;
        if (action === "OK" || action === "BACK") {
          finishMove(action === "OK");
          return;
        }
        if (action === "HOME" || action === "MENU" || action === "LONG_PRESS_OK") finishMove(false);
      }
      if (action === "UP" || action === "DOWN" || action === "LEFT" || action === "RIGHT") {
        const nextId = engine.move(action);
        syncFocus(nextId);
        return;
      }
      if (action === "OK") {
        engine.activateCurrent();
        return;
      }
      if (action === "VOL_UP") {
        handleAdjustVolume(5);
        return;
      }
      if (action === "VOL_DOWN") {
        handleAdjustVolume(-5);
        return;
      }
      if (action === "MUTE") {
        handleToggleMute();
        return;
      }
      if (action === "HOME") {
        if (oskState.visible) closeOsk();
        if (overlayOpen) closeOverlay();
        setActiveTab("home");
        setTimeout(() => {
          const id = "home-app-" + heroApp.id;
          syncFocus(engine.setFocus(id) ? id : engine.ensureValidFocus());
        }, 30);
        return;
      }
      if (action === "MENU" || action === "LONG_PRESS_OK") {
        if (oskState.visible) return;
        if (overlayOpen) closeOverlay();
        else openOverlay();
        return;
      }
      if (action === "BACK") {
        if (activeTab === "search" && showWatchlist && !oskState.visible) {
          closeWatchlist();
          return;
        }
        if (oskState.visible) {
          closeOsk();
          return;
        }
        if (overlayOpen) {
          closeOverlay();
          return;
        }
        if (activeTab === "settings") {
          const curEl = engine.getElementById(engine.getCurrentFocusId());
          if (curEl && curEl.closest('[data-focus-zone="settings-content"]')) {
            const activeSide = document.querySelector<HTMLElement>(
              '[data-focus-group="settings-sidebar"][data-active="true"]'
            );
            const sideId = activeSide?.getAttribute("data-focus-id");
            if (sideId) {
              engine.setFocus(sideId);
              syncFocus(sideId);
              return;
            }
          }
        }
        if (activeTab !== "home") {
          setActiveTab("home");
          setTimeout(() => {
            engine.setFocus(`home-app-${heroAppId}`);
            syncFocus(`home-app-${heroAppId}`);
          }, 30);
          return;
        }
      }
    },
    [
      activeTab,
      showWatchlist,
      closeWatchlist,
      cue,
      phoneOpen,
      editOrder,
      moveSelected,
      finishMove,
      heroAppId,
      oskState.visible,
      overlayOpen,
      closeOsk,
      closeOverlay,
      openOverlay,
      handleAdjustVolume,
      handleToggleMute,
      syncFocus
    ]
  );

  useEffect(() => {
    const engine = navRef.current;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (standby) {
        e.preventDefault();
        if (!e.repeat) {
          setStandby(false);
          void systemBridge.executeRemoteTask("system:tv_power_on");
        }
        return;
      }
      if (screensaverActiveRef.current) {
        e.preventDefault();
        e.stopPropagation();
        wakeScreensaver();
        resetIdleTimer();
        return;
      }
      resetIdleTimer();
      if (capturingRemoteKeyRef.current) return;

      const targetTag = (e.target as HTMLElement | null)?.tagName;
      if (targetTag === "INPUT" || targetTag === "TEXTAREA" || targetTag === "SELECT") {
        if (!["ArrowUp", "ArrowDown", "Escape", "F1", "F2", "F10", "F11", "F12"].includes(e.key)) {
          return;
        }
      }

      if (e.key === "F8" && !oskState.visible && !customBindings[e.code]) {
        e.preventDefault();
        if (!e.repeat) executeCustomTask("system:tv_power_toggle");
        return;
      }
      const customBinding = customBindings[e.code] || customBindings[e.key];
      if (customBinding && customBinding.task && !oskState.visible) {
        e.preventDefault();
        executeCustomTask(customBinding.task);
        return;
      }

      if (e.key === "AudioVolumeUp" || e.key === "VolumeUp" || e.key === "F12") {
        e.preventDefault();
        handleAdjustVolume(5);
        return;
      }
      if (e.key === "AudioVolumeDown" || e.key === "VolumeDown" || e.key === "F11") {
        e.preventDefault();
        handleAdjustVolume(-5);
        return;
      }
      if (e.key === "AudioVolumeMute" || e.key === "VolumeMute" || e.key === "F10") {
        e.preventDefault();
        // The input daemon already toggles hardware Mute and sends VOLUME_OSD.
        // Only the keyboard shortcut needs a request from the launcher.
        if (e.key === "F10" && !e.repeat) handleToggleMute();
        return;
      }

      const action = engine.normalizeKey(e.code || e.key, e.keyCode);
      const fallbackAction = action === "UNMAPPED" ? engine.normalizeKey(e.key, e.keyCode) : action;
      if (fallbackAction === "UNMAPPED") return;
      e.preventDefault();

      if (fallbackAction === "OK") {
        if (okDownTimeRef.current === null) {
          okDownTimeRef.current = performance.now();
        }
        return;
      }

      dispatchAction(fallbackAction, { rawCode: e.code || e.key, keyCode: e.keyCode });
    };

    const handleKeyUp = (e: KeyboardEvent) => {
      const action = engine.normalizeKey(e.code || e.key, e.keyCode);
      const fallbackAction = action === "UNMAPPED" ? engine.normalizeKey(e.key, e.keyCode) : action;
      if (fallbackAction === "OK" && okDownTimeRef.current !== null) {
        const heldMs = performance.now() - okDownTimeRef.current;
        okDownTimeRef.current = null;
        if (heldMs >= 600) {
          dispatchAction("LONG_PRESS_OK", { rawCode: e.code || e.key, keyCode: e.keyCode });
        } else {
          dispatchAction("OK", { rawCode: e.code || e.key, keyCode: e.keyCode });
        }
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    window.addEventListener("keyup", handleKeyUp);
    const unsubRemote = systemBridge.onRemoteAction((action, raw) => {
      if (screensaverActiveRef.current) {
        wakeScreensaver();
        resetIdleTimer();
        return;
      }
      resetIdleTimer();
      // The backend already changed PipeWire volume and broadcast the HUD.
      if (!["VOL_UP", "VOL_DOWN", "MUTE"].includes(action)) dispatchAction(action, raw);
    });

    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener("keyup", handleKeyUp);
      unsubRemote();
    };
  }, [standby, dispatchAction, handleAdjustVolume, handleToggleMute, customBindings, executeCustomTask, oskState.visible, wakeScreensaver, resetIdleTimer]);

  useEffect(() => {
    const engine = navRef.current;
    const initTimer = setTimeout(() => {
      if (isStandaloneOsk) {
        engine.pushScope("osk", "osk-char-1-0");
        syncFocus("osk-char-1-0");
      } else if ((!hasInteracted.current || !engine.getCurrentFocusId()) && engine.getActiveScope() === "root") {
        const id = initialTabParam === "settings" ? "settings-cat-display" :
          initialTabParam === "search" ? "search-trigger" : initialTabParam === "apps" ? "grid-app-" + firstAppId : "home-app-" + firstAppId;
        syncFocus(engine.setFocus(id) ? id : engine.ensureValidFocus());
        if (urlParams.get("controls") === "1") openOverlay();
        else if (urlParams.get("ambient") === "1") handlePreviewScreensaver();
      }
    }, 30);
    return () => clearTimeout(initTimer);
  }, [isStandaloneOsk, syncFocus, firstAppId]);

  useLayoutEffect(() => {
    if (isStandaloneOsk || activeTab !== "home" || navRef.current.getActiveScope() !== "root") return;
    const id = navRef.current.getCurrentFocusId();
    if (id.startsWith("home-app-") && !navRef.current.getElementById(id)) {
      if (navRef.current.setFocus("home-app-" + heroApp.id)) syncFocus("home-app-" + heroApp.id);
    }
    // Reordering a keyed button doesn't fire a focus event. Keep both
    // neighbors visible while moving so the next swap can be anticipated.
    if (id.startsWith("home-app-")) navRef.current.getElementById(id)?.scrollIntoView?.({
      behavior: "instant", inline: editOrder === null ? "nearest" : "center", block: "nearest"
    });
  }, [sortedApps, activeTab, isStandaloneOsk, syncFocus]);

  const filteredSearchApps = searchQuery.trim()
    ? apps.filter(
        (a) =>
          a.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
          a.description.toLowerCase().includes(searchQuery.toLowerCase())
      )
    : apps;

  const isOnline = telemetry.wifiConnected || telemetry.ethernetConnected || Boolean(telemetry.ipAddress);

  const clickCue = (event: React.MouseEvent) => {
    hasInteracted.current = true;
    if ((event.target as Element).closest("button, [data-focus-id], [role=button], input, select, a")) {
      cue("click");
    }
  };

  if (isStandaloneOsk) {
    return (
      <div onClickCapture={clickCue} className={`w-screen h-screen bg-transparent flex items-end justify-center ${isDark ? "theme-dark" : ""}`}>
        <OnScreenKeyboard
          visible={true}
          label={oskState.label}
          fieldType={oskState.fieldType}
          initialValue={oskState.initialValue}
          theme={theme}
          onCommit={(val, act) => {
            oskState.onCommit(val, act);
            if (typeof window !== "undefined") window.close();
          }}
          onCancel={() => {
            if (typeof window !== "undefined") window.close();
          }}
        />
      </div>
    );
  }

  return (
    <PhoneProvider address={telemetry.ipAddress} config={homeConfig} open={setPhoneOpen} save={handleSaveHomeConfig}>
    <div
      data-testid="rltv-root"
      lang={communityPreferences.language}
      data-clock-format={displayPreferences.clockFormat}
      data-text-size={communityPreferences.textSize}
      data-reduced-motion={displayPreferences.reduceMotion}
      onClickCapture={clickCue}
      data-theme={theme}
      data-view={activeTab}
      className={`relative w-screen h-screen overflow-hidden flex flex-col transition-colors duration-500 ${
        isDark ? "theme-dark bg-[#090a0f] text-white" : "bg-[#f6f6fa] text-zinc-950"
      }`}
      style={{
        padding: `${overscanPx}px`
      }}
    >
      {/* Dynamic Dual-Theme Living-Room Wallpapers (Light & Dark cross-fade) */}
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
        <img
          data-testid="active-wallpaper-light"
          src={activeLightWp.src}
          alt=""
          className={`absolute inset-0 w-full h-full object-cover transition-opacity duration-700 ease-out ${
            isDark ? "opacity-0" : "opacity-100"
          }`}
        />
        <img
          data-testid="active-wallpaper-dark"
          src={activeDarkWp.src}
          alt=""
          className={`absolute inset-0 w-full h-full object-cover transition-opacity duration-700 ease-out ${
            isDark ? "opacity-100" : "opacity-0"
          }`}
        />
      </div>

      {/* Subtle Ambient Hero Tint Overlay (preserves crisp text contrast over wallpaper) */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 transition-all duration-700 ease-out"
        style={
          isDark
            ? {
                background: `
                  radial-gradient(58% 68% at 82% 24%, ${heroApp.ambientTo} 0%, rgba(10, 12, 20, 0) 65%),
                  radial-gradient(54% 64% at 14% 34%, ${heroApp.ambientFrom} 0%, rgba(10, 12, 20, 0) 65%),
                  linear-gradient(90deg, rgba(8, 10, 18, 0.42) 0%, rgba(8, 10, 18, 0.14) 55%, rgba(8, 10, 18, 0.08) 100%)
                `
              }
            : {
                background: `
                  radial-gradient(60% 70% at 84% 24%, ${heroApp.ambientTo} 0%, rgba(255,255,255,0) 68%),
                  radial-gradient(55% 65% at 16% 34%, ${heroApp.ambientFrom} 0%, rgba(255,255,255,0) 68%),
                  linear-gradient(90deg, rgba(250, 249, 253, 0.36) 0%, rgba(250, 249, 253, 0.12) 55%, rgba(250, 249, 253, 0.04) 100%)
                `
              }
        }
      />

      {/* Delicate Translucent Flowing Wave Curves */}
      <svg
        aria-hidden="true"
        viewBox="0 0 1440 900"
        preserveAspectRatio="none"
        className="pointer-events-none absolute inset-0 w-full h-full opacity-75"
      >
        <path
          d="M-80,140 C260,120 420,460 760,340 C1040,240 1220,380 1520,210"
          fill="none"
          stroke={isDark ? "rgba(255,255,255,0.06)" : "rgba(255,255,255,0.68)"}
          strokeWidth="1.6"
        />
        <path
          d="M-60,460 C320,360 560,620 920,430 C1180,290 1320,410 1520,310"
          fill="none"
          stroke={isDark ? "rgba(255,255,255,0.045)" : "rgba(255,255,255,0.52)"}
          strokeWidth="1.2"
        />
        <path
          d="M-40,680 C380,550 740,760 1120,560 C1300,470 1420,520 1520,470"
          fill="none"
          stroke={isDark ? "rgba(255,255,255,0.035)" : "rgba(255,255,255,0.42)"}
          strokeWidth="1"
        />
      </svg>

      {activeTab === "settings" && <div className="settings-backdrop" aria-hidden="true"/>}
      {activeTab === "home" && (
        <div className="cinema-backdrop" aria-hidden="true">
          <img key={sceneFor(heroApp.id) + activeWallpaper.id}
            src={activeWallpaper.id.endsWith("-silk") ? sceneFor(heroApp.id) : activeWallpaper.src}
            decoding="async" alt="" />
        </div>
      )}
      {/* Main Content Shell */}
      <div className="tv-shell relative z-10 flex-1 flex flex-col min-h-0">
        {/* Top Minimal Navigation Bar */}
        <header className="flex items-center justify-between shrink-0 mb-4">
          <div className="tv-logo" aria-label="RL TV">
            <svg viewBox="0 0 42 38" aria-hidden="true"><path d="M5 5 Q5 1 9 3 L36 17 Q40 19 36 21 L9 35 Q5 37 5 33Z" fill="#ff9352"/><path d="M7 6 20 19 7 32Z" fill="#ffdb91"/></svg>
            <b>RL</b>TV
          </div>
          <nav
            aria-label="Primary Navigation"
            className={`flex items-center gap-1 p-1.5 rounded-full backdrop-blur-xl border ${
              isDark
                ? "bg-white/[0.08] border-white/12 shadow-[0_8px_28px_rgba(0,0,0,0.4)]"
                : "bg-white/65 border-white/80 shadow-[0_6px_24px_rgba(15,23,42,0.06)]"
            }`}
          >
            {TOP_TABS.map((tab, idx) => {
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  data-testid={`nav-tab-${tab.id}`}
                  data-focus-id={`nav-tab-${tab.id}`}
                  data-focus-scope="root"
                  data-active={active ? "true" : "false"}
                  data-focus-row={0}
                  data-focus-col={idx}
                  onClick={() => {
                    setActiveTab(tab.id);
                    if (tab.id === "apps" || tab.id === "home") {
                      const id = (tab.id === "apps" ? "grid-app-" : "home-app-") + heroApp.id;
                      requestAnimationFrame(() => { if (navRef.current.setFocus(id)) syncFocus(id); });
                    }
                    if (tab.id === "search") {
                      setShowWatchlist(false);
                      setTimeout(() => {
                        if (navRef.current.getActiveScope() === "root") {
                          navRef.current.setFocus("search-trigger");
                          syncFocus("search-trigger");
                        }
                      }, 30);
                    } else if (tab.id === "settings") {
                      setTimeout(() => {
                        if (navRef.current.getActiveScope() === "root") {
                          navRef.current.setFocus("settings-cat-display");
                          syncFocus("settings-cat-display");
                        }
                      }, 30);
                    }
                  }}
                  className={`flex items-center gap-2 px-5 py-2 rounded-full text-sm font-semibold tv-spring ${
                    active
                      ? isDark
                        ? "bg-white text-zinc-950 shadow-sm"
                        : "bg-white text-zinc-950 shadow-[0_2px_10px_rgba(15,23,42,0.08)]"
                      : isDark
                      ? "text-zinc-300 hover:text-white"
                      : "text-zinc-600 hover:text-zinc-900"
                  }`}
                >
                  {tab.icon}
                  <span>{t(tab.label)}</span>
                </button>
              );
            })}
          </nav>

          <div
            data-testid="top-right-status-cluster"
            className={`flex items-center gap-3 text-sm ${isDark ? "text-zinc-200" : "text-zinc-700"}`}
          >
            <PhoneButton/>
            <button
              type="button"
              data-testid="quick-night-mode-btn"
              data-focus-id="quick-night-mode-btn"
              data-focus-scope="root"
              data-focus-row={0}
              data-focus-col={5}
              onClick={handleQuickNightModeCycle}
              title="Switch Light / Dark / Auto Night Mode"
              className={`px-3 py-1.5 rounded-full backdrop-blur-md border text-xs font-semibold flex items-center gap-1.5 tv-spring ${
                isDark
                  ? "bg-white/[0.08] border-white/15 text-zinc-100 hover:bg-white/15"
                  : "bg-white/70 border-white/90 text-zinc-800 shadow-[0_2px_10px_rgba(15,23,42,0.06)]"
              }`}
            >
              {themeMode === "auto" ? (
                <Sparkles className="w-3.5 h-3.5 text-amber-400" />
              ) : isDark ? (
                <Moon className="w-3.5 h-3.5 text-indigo-300" />
              ) : (
                <Sun className="w-3.5 h-3.5 text-amber-500" />
              )}
              <span>
                {themeMode === "auto"
                  ? `Auto • ${isDark ? "Night" : "Day"}`
                  : isDark
                  ? "Night"
                  : "Day"}
              </span>
            </button>
            <button
              type="button"
              data-testid="quick-control-panel-btn"
              data-focus-id="quick-control-panel-btn"
              data-focus-scope="root"
              data-focus-row={0}
              data-focus-col={6}
              onClick={openOverlay}
              title="Open Quick Control Panel (or press Menu / F2)"
              className={`px-3 py-1.5 rounded-full backdrop-blur-md border text-xs font-semibold flex items-center gap-1.5 tv-spring ${
                isDark
                  ? "bg-white/[0.08] border-white/15 text-zinc-100 hover:bg-white/15"
                  : "bg-white/70 border-white/90 text-zinc-800 shadow-[0_2px_10px_rgba(15,23,42,0.06)]"
              }`}
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
              <span>Controls</span>
            </button>
            {isOnline ? (
              <Wifi data-testid="status-wifi-on" className={`w-4 h-4 ${isDark ? "text-zinc-100" : "text-zinc-800"}`} />
            ) : (
              <WifiOff data-testid="status-wifi-off" className="w-4 h-4 text-zinc-500" />
            )}
            <span data-testid="status-date" className={`text-xs font-medium ${isDark ? "text-zinc-400" : "text-zinc-500"}`}>
              {dateText}
            </span>
            <span data-testid="status-time" className={`text-sm font-bold tabular-nums ${isDark ? "text-white" : "text-zinc-900"}`}>
              {clockText}
            </span>
          </div>
        </header>

        {/* Active View Stage */}
        <main className="flex-1 flex flex-col min-h-0">
          {activeTab === "home" && (
            <div data-testid="home-screen" className="cinema-home">
              <div className="feature-space">
                <div data-testid="home-greeting-strip" className="welcome">
                  <span>{t(getGreetingForHour(new Date().getHours()))}{homeConfig.greetingName ? ", " + homeConfig.greetingName : ""}</span>
                  {communityPreferences.showWeather && <HomeWeather weather={weather} unit={communityPreferences.weatherUnit}/>}
                </div>
                {!homeConfig.hiddenSections?.includes("hero") && (
                  <section aria-label="Featured App" className="feature">
                    <div key={heroApp.id} className="animate-hero-text">
                      <div className="feature-genre"><i/>{heroApp.categoryKicker}</div>
                      <h1 data-testid="hero-title" className={heroApp.name.length > 12 ? "long-title" : ""}>{heroApp.name}</h1>
                      <p>{heroApp.description}</p>
                    </div>
                    <div className="hero-actions" data-editing={editOrder !== null}>
                      <button type="button" data-testid="hero-open-btn" data-focus-id="hero-open-btn" data-focus-scope="root"
                        disabled={editOrder !== null}
                        data-focus-row={1} data-focus-col={0} data-focus-down={"home-app-" + heroApp.id}
                        onClick={() => launchAppById(heroApp.id)}><Play fill="currentColor"/> {t("Open")}</button>
                      <button type="button" data-testid="hero-fav-btn" data-focus-id="hero-fav-btn" data-focus-scope="root"
                        disabled={editOrder !== null}
                        data-focus-row={1} data-focus-col={1} data-focus-down={"home-app-" + heroApp.id}
                        aria-pressed={isHeroFav} onClick={() => toggleFavorite(heroApp.id)}>
                        <Star fill={isHeroFav ? "#ffd580" : "none"}/>{t(isHeroFav ? "Favorited" : "Add to favorites")}
                      </button>
                    </div>
                  </section>
                )}
              </div>
              <section aria-label="Apps Dock" className="shelf" data-editing={editOrder !== null}>
                <div className="shelf-head" aria-live="polite" aria-atomic="true">
                  <h2>{editOrder === null ? t("Your apps") : <><MoveHorizontal/> Move {heroApp.name}</>}</h2>
                  <span>{String(sortedApps.findIndex(a => a.id === heroApp.id) + 1).padStart(2, "0")} <em>/</em> {String(sortedApps.length).padStart(2, "0")}</span>
                  {editOrder?.length === 0 && <span className="order-preview">Default order · Favorites first</span>}
                </div>
                <div className="tv-rail">
                  {sortedApps.map((app, idx) => (
                    <button key={app.id} type="button" aria-label={app.name}
                      data-testid={"home-app-" + app.id} data-focus-id={"home-app-" + app.id}
                      data-focus-scope="root" data-focus-row={2} data-focus-col={idx} data-focus-group="dock"
                      data-focus-down="move-app"
                      data-moving={editOrder !== null && app.id === heroApp.id}
                      data-selected={focusedId === "move-app" && app.id === heroApp.id}
                      onFocus={() => { if (editOrder === null) setHeroAppId(app.id); }}
                      onClick={() => {
                        if (editOrder === null) launchAppById(app.id);
                        else if (app.id === heroApp.id) finishMove(true);
                      }}>
                      <TVBrand app={app}/>
                      <span>{favorites.includes(app.id) && <Star fill="currentColor"/>}{app.name}</span>
                      {editOrder !== null && app.id === heroApp.id && <>
                        {idx > 0 && <i aria-hidden="true" className="move-left">‹</i>}
                        {idx < sortedApps.length - 1 && <i aria-hidden="true" className="move-right">›</i>}
                      </>}
                    </button>
                  ))}
                </div>
              </section>
              <div className="remote-guide">
                {editOrder !== null ? <div className="move-guide">
                  <button type="button" onClick={() => moveSelected(-1)} disabled={sortedApps[0].id === heroApp.id}><kbd>←</kbd> Left</button>
                  <button type="button" onClick={() => moveSelected(1)} disabled={sortedApps.at(-1)?.id === heroApp.id}><kbd>→</kbd> Right</button>
                  <button type="button" onClick={() => finishMove(true)}><kbd>OK</kbd> Save</button>
                  <button type="button" onClick={() => finishMove(false)}><kbd>Back</kbd> Cancel</button>
                  <button type="button" onClick={() => setEditOrder([])}><kbd>↑</kbd> Reset order</button>
                </div> : <>
                  <span><kbd>OK</kbd> Select</span><span><kbd>↑</kbd> {homeConfig.hiddenSections?.includes("hero") ? "Menu" : "Options"}</span>
                  <button type="button" data-testid="move-app" data-focus-id="move-app" data-focus-row={3} data-focus-col={0}
                    className="move-action" data-focus-up={"home-app-" + heroApp.id} data-focus-scope="root"
                    aria-label={"Move " + heroApp.name} onClick={startMove}><kbd>↓</kbd> Move app</button>
                  <span><kbd>Hold OK</kbd> Controls</span>
                  {!homeConfig.hiddenSections?.includes("recent") && recentActivity.filter(r => r.kind === "app" && apps.some(a => a.id === r.itemId)).slice(0,2).map((rec,i) =>
                    <button type="button" key={rec.id} data-focus-id={"recent-" + i} data-focus-scope="root"
                      data-focus-row={3} data-focus-col={i+1} data-focus-up={"home-app-" + heroApp.id}
                      onClick={() => launchAppById(rec.itemId)}><Play/> {rec.title}</button>)}
                </>}
                <span data-testid="home-health-pill" className="sound-indicator"><Speaker/>{muted ? "Muted" : volume + "%"}{telemetry.activeAudioSink && <span>{telemetry.activeAudioSink}</span>}</span>
              </div>
            </div>
          )}

          {activeTab === "apps" && (
            <div data-testid="apps-screen" className="flex-1 flex flex-col pt-3 animate-view-fade min-h-0">
              <div className="library-head">
                <img alt="" src={sceneFor(heroApp.id)}/>
                <div><span>All Apps · {apps.length}</span>
                  <h1>{heroApp.name}</h1>
                  <p>{heroApp.description}</p>
                </div>
              </div>

              <div className="tv-library grid grid-cols-5 gap-5 overflow-y-auto pb-4">
                {sortedApps.map((app, idx) => (
                  <button
                    key={app.id}
                    type="button"
                    data-testid={`grid-app-${app.id}`}
                    data-focus-id={`grid-app-${app.id}`}
                    data-focus-scope="root"
                    data-focus-row={Math.floor(idx / 5) + 1}
                    data-focus-col={idx % 5}
                    onClick={() => launchAppById(app.id)}
                    className={`p-5 rounded-3xl backdrop-blur-xl border flex flex-col items-center gap-3.5 tv-spring ${
                      isDark
                        ? "bg-white/[0.06] border-white/10"
                        : "bg-white/75 border-white/90 shadow-[0_8px_28px_rgba(15,23,42,0.05)]"
                    }`}
                  >
                    <TVBrand app={app}/>
                    <div className="text-center">
                      <div className={`font-bold text-sm ${isDark ? "text-white" : "text-zinc-950"}`}>{app.name}</div>
                      <div className={`text-xs mt-0.5 ${isDark ? "text-zinc-400" : "text-zinc-500"}`}>{app.typeLabel}</div>
                    </div>
                  </button>
                ))}
              </div>
            </div>
          )}

          {activeTab === "search" && (
            showWatchlist ? (
              <WatchlistScreen onFocus={id => { if (navRef.current.getActiveScope() === "root") navRef.current.setFocus(id); }} onBack={closeWatchlist} items={watchlist} language={communityPreferences.language}
              onRefresh={refreshV11Data} onToast={showToast}
              onEditText={(label, initialValue, commit) => openOsk({
                label, initialValue, fieldType: "text",
                onCommit: value => { commit(value); closeOsk(); }
              })}
              onOpen={item => {
                if (!item.appId) { showToast("No app is linked to this title"); return; }
                void systemBridge.launchApp(item.appId, true, item.title).then(result => {
                  if (!result.ok) showToast(result.message || "Unable to open title");
                });
              }}/>
            ) : <div data-testid="search-screen" className="flex-1 flex flex-col pt-3 w-full mx-auto animate-view-fade min-h-0 overflow-y-auto">
              <button
                type="button"
                data-testid="search-trigger"
                data-focus-id="search-trigger"
                data-focus-scope="root"
                data-focus-row={1}
                data-focus-col={0}
                onClick={() =>
                  openOsk({
                    label: "Search Apps",
                    fieldType: "search",
                    initialValue: searchQuery,
                    onCommit: (val) => {
                      setSearchQuery(val);
                      closeOsk();
                    }
                  })
                }
                className={`w-full px-6 py-4 rounded-full backdrop-blur-xl border flex items-center justify-between text-left mb-6 tv-spring ${
                  isDark
                    ? "bg-white/[0.08] border-white/15"
                    : "bg-white/80 border-white/90 shadow-[0_8px_28px_rgba(15,23,42,0.06)]"
                }`}
              >
                <span className="flex items-center gap-3 text-base">
                  <Search className="w-5 h-5 text-zinc-400" />
                  <span
                    className={
                      searchQuery
                        ? isDark
                          ? "text-white font-semibold"
                          : "text-zinc-950 font-semibold"
                        : "text-zinc-400"
                    }
                  >
                    {searchQuery || "Search installed apps..."}
                  </span>
                </span>
                <span className={`text-xs font-semibold px-3 py-1 rounded-full ${isDark ? "bg-white/10 text-zinc-300" : "bg-zinc-100 text-zinc-500"}`}>
                  Press OK to type
                </span>
              </button>

              <button type="button" data-focus-id="open-watchlist" data-focus-scope="root"
                data-focus-row={2} data-focus-col={0} className="display-preference-button mb-4"
                onClick={() => {
                  setShowWatchlist(true);
                  refreshV11Data();
                  setTimeout(() => { navRef.current.setFocus("watchlist-title"); }, 30);
                }}><Bookmark className="inline w-4 h-4"/> {t("Watchlist")}</button>
              {filteredSearchApps.length === 0 ? (
                <div className={`text-center py-12 text-sm ${isDark ? "text-zinc-400" : "text-zinc-500"}`}>
                  No apps match &ldquo;{searchQuery}&rdquo;
                </div>
              ) : (
                <div className="grid grid-cols-3 gap-4">
                  {filteredSearchApps.map((app, idx) => (
                    <button
                      key={app.id}
                      type="button"
                      data-focus-id={`search-res-${app.id}`}
                      data-focus-scope="root"
                      data-focus-row={Math.floor(idx / 3) + 3}
                      data-focus-col={idx % 3}
                      onClick={() => launchAppById(app.id)}
                      className={`p-4 rounded-3xl backdrop-blur-xl border flex items-center gap-4 text-left tv-spring ${
                        isDark
                          ? "bg-white/[0.06] border-white/10"
                          : "bg-white/75 border-white/90 shadow-[0_6px_20px_rgba(15,23,42,0.05)]"
                      }`}
                    >
                      <div className="w-14 h-14 rounded-2xl overflow-hidden shrink-0 shadow-sm">
                        <img src={app.icon} alt={app.name} className="w-full h-full object-cover" />
                      </div>
                      <div className="min-w-0">
                        <div className={`font-bold text-sm truncate ${isDark ? "text-white" : "text-zinc-950"}`}>{app.name}</div>
                        <div className={`text-xs truncate mt-0.5 ${isDark ? "text-zinc-400" : "text-zinc-500"}`}>{app.categoryKicker}</div>
                      </div>
                    </button>
                  ))}
                </div>
              )}

              {/* Universal Search: Websites, Watchlist, Local Media & External Streaming Search */}
              {searchQuery.trim().length > 0 && (
                <div data-testid="universal-search-extras" className="mt-6 space-y-4">
                  <div className="flex flex-wrap gap-2">
                    {(universalResults?.providers?.externalShortcuts?.length ? universalResults.providers.externalShortcuts : [
                      { provider: "YouTube TV", appId: "youtube", url: `https://www.youtube.com/tv#/results?search_query=${encodeURIComponent(searchQuery)}` },
                      { provider: "Netflix", appId: "netflix", url: `https://www.netflix.com/search?q=${encodeURIComponent(searchQuery)}` },
                      { provider: "Prime Video", appId: "primevideo", url: `https://www.primevideo.com/search/ref=atv_nb_sr?phrase=${encodeURIComponent(searchQuery)}` },
                      { provider: "Spotify", appId: "spotify", url: `https://open.spotify.com/search/${encodeURIComponent(searchQuery)}` },
                      { provider: "Google Search", appId: "browser", url: `https://www.google.com/search?q=${encodeURIComponent(searchQuery)}` }
                    ]).map((ext: any, idx: number) => (
                      <button
                        key={ext.provider}
                        data-focus-id={"search-provider-" + idx} data-focus-scope="root"
                        data-focus-row={Math.ceil(filteredSearchApps.length / 3) + 3} data-focus-col={idx}
                        type="button"
                        onClick={() => {
                          showToast(`Searching ${ext.provider}...`);
                          void systemBridge.launchApp(ext.appId, true, searchQuery.trim()).then(res => {
                            if (!res.ok) showToast(res.message || "Search is unavailable");
                          });
                        }}
                        className={`px-4 py-2 rounded-full border text-xs font-semibold tv-spring ${
                          isDark
                            ? "bg-indigo-500/15 border-indigo-400/30 text-indigo-200 hover:bg-indigo-500/25"
                            : "bg-indigo-50 border-indigo-200 text-indigo-800"
                        }`}
                      >
                        Search {ext.provider}
                      </button>
                    ))}
                  </div>

                </div>
              )}
            </div>
          )}

          {activeTab === "settings" && (
            <SettingsScreen
              telemetry={telemetry}
              overscanPx={overscanPx}
              volume={volume}
              muted={muted}
              theme={theme}
              themeMode={themeMode}
              nightScheduleType={nightScheduleType}
              nightStartTime={nightStartTime}
              nightEndTime={nightEndTime}
              sunriseTime={solarInfo.sunrise}
              sunsetTime={solarInfo.sunset}
              brightnessPercent={brightnessPercent}
              brightnessBackend={brightnessBackend}
              wallpaperLight={wallpaperLight}
              wallpaperDark={wallpaperDark}
              weather={weather}
              previewVisible={!screensaverActive && !overlayOpen}
              sleepTimerRemainingSeconds={sleepTimer.remainingSeconds}
              onSelectSleepTimer={sleepTimer.selectMinutes}
              communityPreferences={communityPreferences}
              onChangeCommunityPreferences={changeCommunityPreferences}
              displayPreferences={displayPreferences}
              onChangeDisplayPreferences={changeDisplayPreferences}
              screensaverTimeoutSeconds={screensaverTimeoutSeconds}
              lastKeyEvent={lastKeyEvent}
              customBindings={customBindings}
              onSaveBinding={handleSaveBinding}
              onDeleteBinding={handleDeleteBinding}
              onCaptureModeChange={handleCaptureModeChange}
              onChangeOverscan={setOverscanPx}
              onChangeTheme={handleChangeTheme}
              onChangeThemeMode={handleChangeThemeMode}
              onChangeNightSchedule={handleChangeNightSchedule}
              onChangeBrightness={handleChangeBrightness}
              onChangeWallpaper={handleChangeWallpaper}
              onChangeScreensaverTimeout={handleChangeScreensaverTimeout}
              onPreviewScreensaver={handlePreviewScreensaver}
              onFocusUpdate={() => {
                if (navRef.current.setFocus("ota-primary")) syncFocus("ota-primary");
              }}
              onFocusCategory={(id) => {
                const target = "settings-cat-" + id;
                if (navRef.current.setFocus(target)) syncFocus(target);
              }}
              onChangeVolume={handleSetVolume}
              navigationSounds={navigationSounds}
              onToggleSounds={toggleSounds}
              onToggleMute={handleToggleMute}
              onRefreshTelemetry={refreshTelemetry}
              onSshPassword={(needsCurrent, save) => {
                const next = (label: string, onCommit: (v: string) => void) => {
                  setOskState({visible:true, fieldType:"ssh-password", initialValue:"", label, onCommit});
                };
                const start = (current: string) => ({
                  fieldType: "ssh-password" as const, initialValue: "", label: "New SSH password · 10–128 characters, no colons",
                  onCommit: (password: string) => next("Confirm new SSH password", confirm => {
                    closeOsk();
                    save(current, password, confirm);
                  })
                });
                if (needsCurrent) {
                  openOsk({fieldType:"ssh-password", initialValue:"", label:"Current SSH password",
                    onCommit: current => setOskState({...start(current), visible:true})});
                } else openOsk(start(""));
              }}
              focusHomeControl={id => {
                if (navRef.current.setFocus(id)) syncFocus(id);
              }}
              editHomeText={(label, initialValue, commit) =>
                openOsk({label, initialValue, fieldType: "text", onCommit: text => {
                  closeOsk();
                  commit(text);
                }})}
              onOpenPasswordKeyboard={(ssid, onSubmit) =>
                openOsk({
                  label: `Wi-Fi Password — ${ssid}`,
                  fieldType: "password",
                  initialValue: "",
                  onCommit: (pwd) => {
                    closeOsk();
                    onSubmit(pwd);
                  }
                })
              }
              homeConfig={homeConfig}
              onSaveHomeConfig={handleSaveHomeConfig}
              onLaunchApp={launchAppById}
              onToast={showToast}
            />
          )}
        </main>
      </div>

      {/* System-Wide Floating Volume HUD */}
      <VolumeOsd
        visible={volHudVisible && !standby}
        volume={volume}
        muted={muted}
        sinkName={volHudSink || telemetry.activeAudioSink}
        theme={theme}
      />

      {/* Minimal Toast Notification */}
      {osdToast && (
        <div
          data-testid="osd-toast"
          className={`fixed top-16 right-8 z-40 px-4 py-2 rounded-full text-xs font-semibold shadow-lg animate-view-fade ${
            isDark ? "bg-white text-zinc-950" : "bg-zinc-950 text-white"
          }`}
        >
          {osdToast}
        </div>
      )}

      {standby && <div data-testid="tv-standby" className="fixed inset-0 z-[9999] bg-black" />}
      {/* Quick Control Panel Drawer */}
      {phoneOpen && !screensaverActive && <PhoneDialog key={phoneOpen} page={phoneOpen} close={closePhone} engine={navRef.current}/>}
      <GlobalNavOverlay
        visible={overlayOpen && !standby}
        volume={volume}
        muted={muted}
        audioSinkName={volHudSink || telemetry.activeAudioSink}
        brightnessPercent={brightnessPercent}
        theme={theme}
        themeMode={themeMode}
        wallpaperName={activeWallpaper.name}
        clockText={clockText}
        isOnline={isOnline}
        onClose={closeOverlay}
        onGoHome={() => {
          closeOverlay();
          setActiveTab("home");
          setTimeout(() => {
            const id = "home-app-" + heroApp.id;
            if (navRef.current.setFocus(id)) syncFocus(id);
          }, 40);
        }}
        onOpenSettings={() => {
          closeOverlay();
          setActiveTab("settings");
          setTimeout(() => {
            const id = document.querySelector('[data-focus-group="settings-sidebar"][data-active="true"]')?.getAttribute("data-focus-id");
            if (id && navRef.current.setFocus(id)) syncFocus(id);
          }, 40);
        }}
        onAdjustVolume={handleAdjustVolume}
        onToggleMute={handleToggleMute}
        onSwitchAudioSink={() => {
          systemBridge.executeRemoteTask("system:next_audio_sink").then((res) => {
            if (res && typeof res.activeSink === "string") {
              setVolHudSink(res.activeSink);
              showToast(`Audio: ${res.activeSink}`);
            } else {
              showToast("No other audio output available");
            }
          });
        }}
        onChangeBrightness={handleChangeBrightness}
        onChangeTheme={handleChangeTheme}
        onChangeThemeMode={handleChangeThemeMode}
        onCycleWallpaper={handleCycleWallpaper}
        onStartScreensaver={() => {
          closeOverlay();
          handlePreviewScreensaver();
        }}
        onCecAction={(act) => {
          systemBridge.updateHardwareCec({ action: act }).then((res) => {
            showToast(res.command?.message || (res.ok ? `HDMI-CEC ${act} sent` : "HDMI-CEC unavailable"));
          });
        }}
        onRestart={() => systemBridge.powerAction("reboot")}
        onPowerOff={() => systemBridge.powerAction("shutdown")}
      />

      {/* Smooth Software TV Brightness Dimmer (active when <100% and no DDC/CI hardware backlight) */}
      <div
        data-testid="launcher-brightness-dimmer"
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 z-[60] bg-black transition-opacity duration-200"
        style={{
          opacity:
            brightnessBackend === "ddcutil"
              ? 0
              : Math.max(0, Math.min(0.8, (100 - brightnessPercent) / 100))
        }}
      />

      {/* Living-Room Ambient Dashboard Screensaver (8 Configurable Modes) */}
      <AmbientScreensaver
        reduceMotion={displayPreferences.reduceMotion}
        visible={screensaverActive}
        settings={homeConfig.ambient}
        audioSink={telemetry.activeAudioSink}
        wallpaper={activeWallpaper}
        mode={homeConfig.screensaverMode || "clock_waves"}
        weather={weather}
        isOnline={isOnline}
        wifiSsid={telemetry.wifiSsid}
        ipAddress={telemetry.ipAddress}
        onWake={() => {
          wakeScreensaver();
          resetIdleTimer();
        }}
      />

      {/* Frosted On-Screen Keyboard */}
      <OnScreenKeyboard
        key={oskState.fieldType === "ssh-password" ? String(oskState.visible) + oskState.label : "standard"}
        visible={oskState.visible}
        label={oskState.label}
        fieldType={oskState.fieldType}
        initialValue={oskState.initialValue}
        theme={theme}
        onCommit={oskState.onCommit}
        onCancel={closeOsk}
      />
    </div>
    </PhoneProvider>
  );
};

export default App;
