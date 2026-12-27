import { CommunitySettingsPanel } from "./CommunitySettingsPanel";
import { CommunityPreferences } from "../services/communityPreferences";
import { translate } from "../services/translations";
import { DisplayPreferences } from "../services/displayPreferences";
import { SLEEP_TIMER_MINUTES } from "../services/useSleepTimer";
import { DisplayPreferencesPanel } from "./DisplayPreferencesPanel";
import { PhoneSettingsEntry } from "../components/PhoneRemote";
import React, { useState, useEffect, useCallback } from "react";
import {
  Wifi,
  Volume2,
  Monitor,
  Gamepad2,
  Info,
  RefreshCw,
  Power,
  RotateCcw,
  Sun,
  Moon,
  Speaker,
  Check,
  Plus,
  Trash2,
  Radio,
  ShieldCheck,
  Wrench,
  FileText,
  AlertCircle,
  Terminal,
  Download,
  Copy,
  Image as ImageIcon,
  Clock,
  Play,
  Sparkles,
  SunDim,
  Tv,
  Sunrise,
  LayoutGrid,
  Smartphone,
  Home as HomeIcon,
  Gauge,
  Activity,
  ArrowUp,
  ArrowDown
} from "lucide-react";
import {
  CustomWebsite,
  DEFAULT_HOME_CONFIG,
  HomeConfig,
  WeatherInfo,
  v11Bridge
} from "../services/v11Bridge";
import { SoftwareUpdates } from "./SoftwareUpdates";
import { AmbientStudio, Modes } from "./AmbientStudio";
import { V11SettingsPanels } from "./V11SettingsPanels";
import {
  DARK_WALLPAPERS,
  LIGHT_WALLPAPERS,
  getWallpaperById,
  SCREENSAVER_TIMEOUT_OPTIONS
} from "../services/wallpapers";
import {
  SystemTelemetry,
  WifiNetworkItem,
  AudioSinkItem,
  UITheme,
  ThemeMode,
  NightScheduleType,
  HardwareStatusReport,
  CustomKeyBinding,
  CUSTOM_REMOTE_TASKS,
  AuthDiagnosticsReport,
  RemoteAccessStatus,
  OTAStatusReport,
  systemBridge
} from "../services/systemBridge";
import { RemoteKeyEventLog } from "../navigation/NavigationEngine";

export type SettingsCategory =
  | "display"
  | "screensaver"
  | "audio"
  | "network"
  | "applications"
  | "streaming"
  | "remote"
  | "connectivity"
  | "smarthome"
  | "performance"
  | "system"
  | "updates"
  | "diagnostics";

const HOME_SECTION_LABELS: Record<string, string> = {
  hero: "Featured Spotlight",
  pinned: "Pinned Apps",
  recent: "Recently Opened",
  quick_bar: "Quick Actions"
};

interface SettingsScreenProps {
  telemetry: SystemTelemetry;
  weather?: WeatherInfo | null;
  previewVisible: boolean;
  onFocusUpdate?: () => void;
  onFocusCategory: (id: SettingsCategory) => void;
  overscanPx: number;
  volume: number;
  muted: boolean;
  theme: UITheme;
  themeMode: ThemeMode;
  nightScheduleType: NightScheduleType;
  nightStartTime: string;
  nightEndTime: string;
  sunriseTime: string;
  sunsetTime: string;
  brightnessPercent: number;
  brightnessBackend: "ddcutil" | "software";
  wallpaperLight: string;
  wallpaperDark: string;
  communityPreferences?: CommunityPreferences;
  onChangeCommunityPreferences?: (patch: Partial<CommunityPreferences>) => void;
  sleepTimerRemainingSeconds?: number;
  onSelectSleepTimer?: (minutes: number) => void;
  displayPreferences?: DisplayPreferences;
  onChangeDisplayPreferences?: (patch: Partial<DisplayPreferences>) => void;
  screensaverTimeoutSeconds: number;
  lastKeyEvent: RemoteKeyEventLog | null;
  customBindings: Record<string, CustomKeyBinding>;
  onSaveBinding: (binding: CustomKeyBinding) => void;
  onDeleteBinding: (key: string) => void;
  onCaptureModeChange: (capturing: boolean) => void;
  onChangeOverscan: (px: number) => void;
  onChangeTheme: (theme: UITheme) => void;
  onChangeThemeMode: (mode: ThemeMode) => void;
  onChangeNightSchedule: (patch: {
    nightScheduleType?: NightScheduleType;
    nightStartTime?: string;
    nightEndTime?: string;
  }) => void;
  onChangeBrightness: (percent: number) => void;
  onChangeWallpaper: (theme: UITheme, wallpaperId: string) => void;
  onChangeScreensaverTimeout: (seconds: number) => void;
  onPreviewScreensaver: () => void;
  onChangeVolume: (vol: number) => void;
  navigationSounds: boolean;
  onToggleSounds: () => void;
  onToggleMute: () => void;
  onRefreshTelemetry: () => void;
  onSshPassword: (needsCurrent: boolean, save: (current: string, password: string, confirm: string) => void) => void;
  onOpenPasswordKeyboard: (ssid: string, onSubmit: (password: string) => void) => void;
  homeConfig?: HomeConfig;
  websites?: CustomWebsite[];
  onSaveHomeConfig?: (patch: Partial<HomeConfig>) => void;
  onLaunchApp?: (appId: string) => void;
  onOpenVoice?: () => void;
  onRefreshWebsites?: () => void;
  onOpenWebAppsTab?: () => void;
  onToast?: (msg: string) => void;
}

const CATEGORIES: { id: SettingsCategory; label: string; icon: React.ReactNode }[] = [
  { id: "display", label: "Display", icon: <Monitor className="w-4 h-4" /> },
  { id: "audio", label: "Audio", icon: <Volume2 className="w-4 h-4" /> },
  { id: "screensaver", label: "Screensaver", icon: <Clock /> },
  { id: "network", label: "Network", icon: <Wifi className="w-4 h-4" /> },
  { id: "remote", label: "Remote & Accessories", icon: <Gamepad2 className="w-4 h-4" /> },
  { id: "applications", label: "Applications", icon: <LayoutGrid className="w-4 h-4" /> },
  { id: "streaming", label: "Streaming", icon: <Tv className="w-4 h-4" /> },
  { id: "connectivity", label: "Connectivity", icon: <Smartphone className="w-4 h-4" /> },
  { id: "smarthome", label: "Smart Home", icon: <HomeIcon className="w-4 h-4" /> },
  { id: "performance", label: "Performance", icon: <Gauge className="w-4 h-4" /> },
  { id: "system", label: "System", icon: <Info className="w-4 h-4" /> },
  { id: "updates", label: "Software Updates", icon: <Download className="w-4 h-4" /> },
  { id: "diagnostics", label: "Diagnostics", icon: <Activity className="w-4 h-4" /> }
];

// A broken diagnostic response must leave Home and the category rail usable.
class PanelBoundary extends React.Component<React.PropsWithChildren, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() {
    if (!this.state.failed) return this.props.children;
    return <div role="alert" className="space-y-5">
      <h2>Unable to load this panel</h2>
      <p>Choose another category or try loading these settings again.</p>
      <button type="button" className="rounded-xl border px-6" onClick={() => this.setState({failed:false})}>Try again</button>
    </div>;
  }
}

export const SettingsScreen: React.FC<SettingsScreenProps> = ({
  telemetry,
  weather,
  previewVisible,
  onFocusCategory,
  onFocusUpdate,
  overscanPx,
  volume,
  muted,
  theme,
  themeMode,
  nightScheduleType,
  nightStartTime,
  nightEndTime,
  sunriseTime,
  sunsetTime,
  brightnessPercent,
  brightnessBackend,
  wallpaperLight,
  wallpaperDark,
  communityPreferences,
  onChangeCommunityPreferences,
  sleepTimerRemainingSeconds = 0,
  onSelectSleepTimer,
  displayPreferences,
  onChangeDisplayPreferences,
  screensaverTimeoutSeconds,
  lastKeyEvent,
  customBindings,
  onSaveBinding,
  onDeleteBinding,
  onCaptureModeChange,
  onChangeOverscan,
  onChangeTheme,
  onChangeThemeMode,
  onChangeNightSchedule,
  onChangeBrightness,
  onChangeWallpaper,
  onChangeScreensaverTimeout,
  onPreviewScreensaver,
  onChangeVolume,
  onToggleMute,
  navigationSounds,
  onToggleSounds,
  onRefreshTelemetry,
  onOpenPasswordKeyboard,
  onSshPassword,
  homeConfig = DEFAULT_HOME_CONFIG,
  websites = [],
  onSaveHomeConfig = () => {},
  onLaunchApp = (id) => {
    void systemBridge.launchApp(id);
  },
  onOpenVoice = () => {},
  onRefreshWebsites = () => {},
  onOpenWebAppsTab = () => {},
  onToast = () => {}
}) => {
  const isDark = theme === "dark";
  const [category, setCategory] = useState<SettingsCategory>("display");
  const [wifiList, setWifiList] = useState<WifiNetworkItem[]>([]);
  const [scanningWifi, setScanningWifi] = useState(false);
  const [wifiStatusMsg, setWifiStatusMsg] = useState<string>("");

  const [audioSinks, setAudioSinks] = useState<AudioSinkItem[]>(telemetry.audioSinks || []);
  const [loadingSinks, setLoadingSinks] = useState(false);
  const [audioStatusMsg, setAudioStatusMsg] = useState<string>("");
  const [capturingKey, setCapturingKey] = useState<boolean>(false);
  const [pendingKey, setPendingKey] = useState<{ code: string; label: string } | null>(null);
  const [bindingStatusMsg, setBindingStatusMsg] = useState<string>("");
  const [systemSubTab, setSystemSubTab] = useState<"overview" | "authentication" | "remote_access" | "updates">("overview");
  const [remoteAccess, setRemoteAccess] = useState<RemoteAccessStatus | null>(null);
  const [loadingRemoteAccess, setLoadingRemoteAccess] = useState<boolean>(false);
  const [remoteAccessMsg, setRemoteAccessMsg] = useState<string>("");
  const [otaStatus, setOtaStatus] = useState<OTAStatusReport | null>(null);
  const [authReport, setAuthReport] = useState<AuthDiagnosticsReport | null>(null);
  const [loadingAuth, setLoadingAuth] = useState<boolean>(false);
  const [authActionMsg, setAuthActionMsg] = useState<string>("");
  const [authLogsOpen, setAuthLogsOpen] = useState<boolean>(false);
  const [authLogs, setAuthLogs] = useState<string[]>([]);
  const [authLogPath, setAuthLogPath] = useState<string>("");
  const [hwStatus, setHwStatus] = useState<HardwareStatusReport | null>(null);
  const [cecEnabled, setCecEnabled] = useState<boolean>(telemetry.cecEnabled ?? true);
  const [cecAutoPowerOn, setCecAutoPowerOn] = useState<boolean>(telemetry.cecAutoPowerOn ?? true);
  const [cecAutoStandby, setCecAutoStandby] = useState<boolean>(telemetry.cecAutoStandby ?? true);
  const [cecVolumeControl, setCecVolumeControl] = useState<boolean>(telemetry.cecVolumeControl ?? true);
  const [cecMsg, setCecMsg] = useState<string>("");
  const [remoteDevices, setRemoteDevices] = useState<any[]>([]);
  const [remoteBatteries, setRemoteBatteries] = useState<any[]>([]);
  const [weatherCityDraft, setWeatherCityDraft] = useState<string>(homeConfig.weatherCity || "New Delhi");
  const [greetingDraft, setGreetingDraft] = useState<string>(homeConfig.greetingName || "Rishabh");

  const hardwareRequest = React.useRef(0);
  const refreshHardwareStatus = useCallback(async () => {
    const id = ++hardwareRequest.current;
    const res = await systemBridge.fetchHardwareStatus();
    if (id !== hardwareRequest.current) return;
    if (res?.cec) {
      setHwStatus(res);
      setCecEnabled(res.cec.enabled);
      setCecAutoPowerOn(res.cec.autoPowerOn);
      setCecAutoStandby(res.cec.autoStandby);
      setCecVolumeControl(res.cec.volumeControl);
    }
  }, []);

  useEffect(() => {
    if (category === "display") {
      const timer = window.setTimeout(refreshHardwareStatus, 200);
      return () => { clearTimeout(timer); hardwareRequest.current++; };
    }
  }, [category, refreshHardwareStatus]);

  const handleCecToggle = useCallback(
    async (patch: {
      cecEnabled?: boolean;
      cecAutoPowerOn?: boolean;
      cecAutoStandby?: boolean;
      cecVolumeControl?: boolean;
    }) => {
      hardwareRequest.current++;
      if (typeof patch.cecEnabled === "boolean") setCecEnabled(patch.cecEnabled);
      if (typeof patch.cecAutoPowerOn === "boolean") setCecAutoPowerOn(patch.cecAutoPowerOn);
      if (typeof patch.cecAutoStandby === "boolean") setCecAutoStandby(patch.cecAutoStandby);
      if (typeof patch.cecVolumeControl === "boolean") setCecVolumeControl(patch.cecVolumeControl);
      const res = await systemBridge.updateHardwareCec(patch);
      if (res.cec) {
        setHwStatus((prev) => (prev ? { ...prev, cec: res.cec! } : prev));
      }
      setCecMsg(res.ok ? "HDMI-CEC preference saved" : "Could not save HDMI-CEC settings");
      if (!res.ok) void refreshHardwareStatus();
    },
    [refreshHardwareStatus]
  );

  const handleCecAction = useCallback(
    async (action: "wake" | "active_source" | "standby" | "vol_up" | "vol_down" | "mute") => {
      setCecMsg("Sending HDMI-CEC command...");
      const res = await systemBridge.updateHardwareCec({ action });
      if (res.command?.message) {
        setCecMsg(res.command.message);
      } else {
        setCecMsg(res.ok ? `HDMI-CEC ${action} sent` : "HDMI-CEC command unavailable");
      }
      refreshHardwareStatus();
    },
    [refreshHardwareStatus]
  );

  const runAuthDiagnostics = useCallback(async () => {
    setLoadingAuth(true);
    setAuthActionMsg("");
    const report = await systemBridge.fetchAuthDiagnostics();
    setAuthReport(report);
    setLoadingAuth(false);
  }, []);

  const handleRepairPermissions = useCallback(async () => {
    setLoadingAuth(true);
    const res = await systemBridge.repairProfilePermissions();
    if (res.diagnostics) setAuthReport(res.diagnostics);
    else await runAuthDiagnostics();
    setAuthActionMsg(res.message || (res.ok ? "Permissions repaired." : "Repair failed."));
    setLoadingAuth(false);
  }, [runAuthDiagnostics]);

  const handleRestartAuthApp = useCallback(
    async (appId: string, name: string) => {
      setAuthActionMsg(`Gracefully restarting ${name} (preserving authentication profile)...`);
      const res = await systemBridge.restartAuthApp(appId);
      setAuthActionMsg(res.message || `Restarted ${name}.`);
      runAuthDiagnostics();
    },
    [runAuthDiagnostics]
  );

  const handleOpenAuthLogs = useCallback(async () => {
    const res = await systemBridge.fetchAuthLogs();
    setAuthLogs(res.lines || []);
    setAuthLogPath(res.logPath || "/var/lib/rltv/auth-diagnostics.log");
    setAuthLogsOpen(true);
  }, []);

  const refreshRemoteAccess = useCallback(async () => {
    setLoadingRemoteAccess(true);
    const st = await systemBridge.fetchRemoteAccessStatus();
    if (st) setRemoteAccess(st);
    setLoadingRemoteAccess(false);
  }, []);

  const changePassword = () => {
    if (!remoteAccess || loadingRemoteAccess) return;
    setRemoteAccessMsg("");
    onSshPassword(remoteAccess.passwordMode === "change", async (current, password, confirm) => {
      setLoadingRemoteAccess(true);
      const result = await systemBridge.changeSshPassword(current, password, confirm);
      setRemoteAccessMsg(result.message);
      await refreshRemoteAccess();
    });
  };

  const handleControlSsh = useCallback(async (action: "enable" | "disable" | "restart") => {
    setLoadingRemoteAccess(true);
    setRemoteAccessMsg("");
    const res = await systemBridge.controlRemoteAccess(action);
    if (res.remoteAccess) setRemoteAccess(res.remoteAccess);
    else await refreshRemoteAccess();
    setRemoteAccessMsg(res.message);
    setLoadingRemoteAccess(false);
  }, [refreshRemoteAccess]);

  const handleCopySshCmd = useCallback(async () => {
    const cmd = remoteAccess?.sshCommand || "";
    if (!cmd) return;
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(cmd);
      }
      setRemoteAccessMsg(`Copied: ${cmd}`);
    } catch {
      setRemoteAccessMsg(`SSH command: ${cmd}`);
    }
  }, [remoteAccess]);

  const refreshOtaStatus = useCallback(async () => {
    const st = await systemBridge.fetchOtaStatus();
    if (st) setOtaStatus(st);
  }, []);

  useEffect(() => {
    if (category === "system" && systemSubTab === "authentication") {
      runAuthDiagnostics();
    } else if (category === "system" && systemSubTab === "remote_access") {
      refreshRemoteAccess();
    } else if (category === "system" && systemSubTab === "overview") {
      refreshOtaStatus();
    } else if (category === "remote") {
      v11Bridge.getRemoteDevices().then((r) => {
        if (r) {
          setRemoteDevices(Array.isArray(r.devices) ? r.devices : []);
          setRemoteBatteries(Array.isArray(r.batteries) ? r.batteries : []);
        }
      });
    }
  }, [category, systemSubTab, runAuthDiagnostics, refreshRemoteAccess, refreshOtaStatus]);

  useEffect(() => {
    onCaptureModeChange(capturingKey);
    return () => onCaptureModeChange(false);
  }, [capturingKey, onCaptureModeChange]);

  useEffect(() => {
    if (!capturingKey) return;
    const onKeyCapture = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (e.key === "Escape" || e.code === "Escape") {
        setCapturingKey(false);
        setBindingStatusMsg("Button capture canceled.");
        return;
      }
      const code = e.code || e.key;
      const label = e.key && e.key.length === 1 ? e.key.toUpperCase() : (e.code || e.key);
      setCapturingKey(false);
      setPendingKey({ code, label });
      setBindingStatusMsg(`Captured "${label}" — choose a task below.`);
    };
    window.addEventListener("keydown", onKeyCapture, true);
    return () => window.removeEventListener("keydown", onKeyCapture, true);
  }, [capturingKey]);

  useEffect(() => {
    if (category !== "audio" && Array.isArray(telemetry.audioSinks) && telemetry.audioSinks.length > 0) {
      setAudioSinks(telemetry.audioSinks);
    }
  }, [category, telemetry.audioSinks]);

  const runWifiScan = useCallback(async () => {
    setScanningWifi(true);
    setWifiStatusMsg("");
    const list = await systemBridge.scanWifi();
    setWifiList(Array.isArray(list) ? list : []);
    setScanningWifi(false);
  }, []);

  const refreshAudioSinks = useCallback(async () => {
    setLoadingSinks(true);
    const res = await systemBridge.fetchAudioSinks();
    setAudioSinks(Array.isArray(res?.sinks) ? res.sinks : []);
    setLoadingSinks(false);
  }, []);

  useEffect(() => {
    if (category === "network") {
      const timer = window.setTimeout(runWifiScan, 180);
      return () => clearTimeout(timer);
    } else if (category === "audio") {
      const timer = window.setTimeout(refreshAudioSinks, 180);
      return () => clearTimeout(timer);
    }
  }, [category, runWifiScan, refreshAudioSinks]);

  const handleWifiSelect = (net: WifiNetworkItem) => {
    if (net.connected) {
      setWifiStatusMsg(`Already connected to ${net.ssid}`);
      return;
    }
    if (net.security === "Open" || net.security === "--") {
      setWifiStatusMsg(`Connecting to ${net.ssid}...`);
      systemBridge.connectWifi(net.ssid).then((res) => {
        setWifiStatusMsg(res.message);
        runWifiScan();
        onRefreshTelemetry();
      });
      return;
    }
    onOpenPasswordKeyboard(net.ssid, (password) => {
      setWifiStatusMsg(`Connecting to ${net.ssid}...`);
      systemBridge.connectWifi(net.ssid, password).then((res) => {
        setWifiStatusMsg(res.message);
        runWifiScan();
        onRefreshTelemetry();
      });
    });
  };

  const handleSelectSink = async (sink: AudioSinkItem) => {
    if (loadingSinks || sink.active) return;
    setLoadingSinks(true);
    setAudioStatusMsg(`Switching output to ${sink.description}...`);
    const res = await systemBridge.selectAudioSink(sink.id);
    if (res.sinks && res.sinks.length > 0) {
      setAudioSinks(Array.isArray(res?.sinks) ? res.sinks : []);
    } else {
      await refreshAudioSinks();
    }
    setLoadingSinks(false);
    setAudioStatusMsg(res.message || (res.ok ? `Active output: ${sink.description}` : "Switch failed"));
    onRefreshTelemetry();
  };

  const cardBg = isDark
    ? "bg-white/[0.06] border-white/10"
    : "bg-white/75 border-white/90 shadow-[0_8px_32px_rgba(15,23,42,0.05)]";

  const tileBg = isDark
    ? "bg-white/[0.07] border-white/10 text-zinc-100 hover:bg-white/[0.11]"
    : "bg-white border-zinc-200/80 text-zinc-800 hover:bg-zinc-50";

  const activePill = isDark
    ? "bg-white text-zinc-950 shadow-sm"
    : "bg-zinc-950 text-white shadow-sm";

  const titleCls = isDark ? "text-white" : "text-zinc-950";
  const subCls = isDark ? "text-zinc-400" : "text-zinc-500";

  return (
    <div
      data-testid="settings-screen"
      className="tv-settings animate-view-fade"
    >
      <aside className="settings-rail" aria-label="Settings categories">
        {CATEGORIES.map((cat, idx) => {
          const active = category === cat.id;
          return (
            <button
              key={cat.id}
              type="button"
              data-testid={`settings-cat-${cat.id}`}
              data-focus-id={`settings-cat-${cat.id}`}
              data-focus-scope="root"
              data-focus-group="settings-sidebar"
              data-active={active ? "true" : "false"}
              data-focus-row={idx + 1}
              data-focus-col={0}
              onClick={() => { setCategory(cat.id); onFocusCategory(cat.id); }}
            >
              {cat.icon}
              <span>{translate(communityPreferences?.language || "en", cat.label)}</span>{active && <span aria-hidden="true" className="rail-mark"/>}
            </button>
          );
        })}
      </aside>

      <section key={category} data-focus-zone="settings-content" className="settings-body" aria-label={CATEGORIES.find(c => c.id === category)?.label}>
        <PanelBoundary>
        {category === "screensaver" && <AmbientStudio previewVisible={previewVisible} config={homeConfig} save={onSaveHomeConfig}
            wallpaper={getWallpaperById(theme, isDark ? wallpaperDark : wallpaperLight)}
            reduceMotion={displayPreferences?.reduceMotion}
            timeout={screensaverTimeoutSeconds} setTimeoutSeconds={onChangeScreensaverTimeout}
            start={onPreviewScreensaver} weather={weather} audioSink={telemetry.activeAudioSink}
            wifiSsid={telemetry.wifiSsid} ipAddress={telemetry.ipAddress}
            isOnline={!!(telemetry.wifiConnected || telemetry.ethernetConnected || telemetry.ipAddress)}/>}
        {category === "display" && (
          <div data-testid="settings-panel-display" className="space-y-7 animate-view-fade">
            <header className="display-title">
              <div>
                <h2>Display</h2>
                <p>{window.innerWidth} × {window.innerHeight} <span>·</span> {isDark ? "Dark" : "Light"} mode</p>
              </div>
              <button type="button" data-testid="open-studio" onClick={() => {
                setCategory("screensaver");
                onFocusCategory("screensaver");
              }}><Sparkles/>Customize screensaver</button>
            </header>

            {/* Theme Mode: Manual Light / Manual Dark / Auto Night Mode Schedule */}
            <div>
              <div className="flex items-center justify-between mb-3">
                <div className={`text-sm font-semibold ${isDark ? "text-zinc-200" : "text-zinc-800"}`}>
                  Appearance
                </div>
                <span data-testid="night-mode-status-badge" className={`text-xs font-medium ${subCls}`}>
                  {themeMode === "auto"
                    ? `Auto (${isDark ? "Dark" : "Light"} active • ${nightScheduleType === "solar" ? `Sunset ${sunsetTime} → Sunrise ${sunriseTime}` : `${nightStartTime} → ${nightEndTime}`})`
                    : `Manual • ${isDark ? "Dark Mode" : "Light Mode"}`}
                </span>
              </div>
              <div className="theme-tiles grid grid-cols-3 gap-3">
                <button
                  type="button"
                  data-testid="theme-btn-light"
                  aria-pressed={themeMode === "manual" && !isDark}
                  data-focus-id="theme-btn-light"
                  data-focus-scope="root"
                  data-focus-row={1}
                  data-focus-col={1}
                  onClick={() => onChangeTheme("light")}
                  className={`py-3.5 px-4 rounded-2xl text-sm font-semibold flex items-center justify-center gap-2 border tv-spring ${
                    themeMode === "manual" && !isDark ? activePill + " border-transparent" : tileBg
                  }`}
                >
                  <Sun className="w-4 h-4" />
                  <span>Light Mode</span>
                </button>
                <button
                  type="button"
                  data-testid="theme-btn-dark"
                  aria-pressed={themeMode === "manual" && isDark}
                  data-focus-id="theme-btn-dark"
                  data-focus-scope="root"
                  data-focus-row={1}
                  data-focus-col={2}
                  onClick={() => onChangeTheme("dark")}
                  className={`py-3.5 px-4 rounded-2xl text-sm font-semibold flex items-center justify-center gap-2 border tv-spring ${
                    themeMode === "manual" && isDark ? activePill + " border-transparent" : tileBg
                  }`}
                >
                  <Moon className="w-4 h-4" />
                  <span>Dark Mode</span>
                </button>
                <button
                  type="button"
                  data-testid="theme-btn-auto"
                  aria-pressed={themeMode === "auto"}
                  data-focus-id="theme-btn-auto"
                  data-focus-scope="root"
                  data-focus-row={1}
                  data-focus-col={3}
                  onClick={() => onChangeThemeMode(themeMode === "auto" ? "manual" : "auto")}
                  className={`py-3.5 px-4 rounded-2xl text-sm font-semibold flex items-center justify-center gap-2 border tv-spring ${
                    themeMode === "auto" ? activePill + " border-transparent" : tileBg
                  }`}
                >
                  <Sparkles className="w-4 h-4" />
                  <span>Auto Night</span>
                </button>
              </div>

              {themeMode === "auto" && (
                <div data-testid="night-schedule-panel" className={`mt-3.5 p-4 rounded-2xl border space-y-3 ${tileBg}`}>
                  <div className="flex items-center justify-between gap-3">
                    <div className={`text-xs font-semibold flex items-center gap-2 ${titleCls}`}>
                      <Sunrise className="w-4 h-4 opacity-75" />
                      <span>Automatic Light / Dark Schedule (switches wallpapers automatically)</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        data-testid="night-sched-solar"
                        onClick={() => onChangeNightSchedule({ nightScheduleType: "solar" })}
                        className={`px-3 py-1.5 rounded-xl text-xs font-semibold border tv-spring ${
                          nightScheduleType === "solar" ? activePill + " border-transparent" : tileBg
                        }`}
                      >
                        Sunset → Sunrise
                      </button>
                      <button
                        type="button"
                        data-testid="night-sched-custom"
                        onClick={() => onChangeNightSchedule({ nightScheduleType: "custom" })}
                        className={`px-3 py-1.5 rounded-xl text-xs font-semibold border tv-spring ${
                          nightScheduleType === "custom" ? activePill + " border-transparent" : tileBg
                        }`}
                      >
                        Custom Hours
                      </button>
                    </div>
                  </div>

                  {nightScheduleType === "solar" ? (
                    <div data-testid="night-solar-summary" className={`text-xs ${subCls}`}>
                      Switches to <strong>Dark Mode</strong> at local sunset (<strong>{sunsetTime}</strong>) and returns to <strong>Light Mode</strong> at sunrise (<strong>{sunriseTime}</strong>).
                    </div>
                  ) : (
                    <div className="space-y-2.5">
                      <div className={`text-xs ${subCls}`}>
                        Dark Mode active from <strong data-testid="night-start-label">{nightStartTime}</strong> to <strong data-testid="night-end-label">{nightEndTime}</strong>:
                      </div>
                      <div className="grid grid-cols-5 gap-2">
                        {[
                          { label: "6 PM → 6 AM", start: "18:00", end: "06:00" },
                          { label: "7 PM → 7 AM", start: "19:00", end: "07:00" },
                          { label: "8 PM → 7 AM", start: "20:00", end: "07:00" },
                          { label: "9 PM → 6:30 AM", start: "21:00", end: "06:30" },
                          { label: "10 PM → 6 AM", start: "22:00", end: "06:00" }
                        ].map((preset) => {
                          const active = nightStartTime === preset.start && nightEndTime === preset.end;
                          return (
                            <button
                              key={preset.label}
                              type="button"
                              data-testid={`night-preset-${preset.start}-${preset.end}`}
                              onClick={() =>
                                onChangeNightSchedule({
                                  nightScheduleType: "custom",
                                  nightStartTime: preset.start,
                                  nightEndTime: preset.end
                                })
                              }
                              className={`py-2 px-2 rounded-xl text-xs font-semibold border tv-spring ${
                                active ? activePill + " border-transparent" : tileBg
                              }`}
                            >
                              {preset.label}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* TV Brightness Control (HDMI DDC/CI Hardware + Smooth Software Dimmer Fallback) */}
            <div data-testid="tv-brightness-panel" className={`p-4 rounded-2xl border space-y-3 ${tileBg}`}>
              <div className="flex items-center justify-between">
                <div>
                  <div className={`text-sm font-semibold flex items-center gap-2 ${titleCls}`}>
                    <SunDim className="w-4 h-4 opacity-75" />
                    <span>TV Brightness</span>
                  </div>
                  <p className={`text-xs mt-0.5 ${subCls}`}>
                    {brightnessBackend === "ddcutil" ? "Display backlight · HDMI DDC/CI" : "Software dimmer"}
                  </p>
                </div>
                <span data-testid="tv-brightness-value" className={`text-xl font-bold tabular-nums ${titleCls}`}>
                  {brightnessPercent}%
                </span>
              </div>
              <div className={`w-full h-2 rounded-full overflow-hidden ${isDark ? "bg-white/15" : "bg-zinc-200/80"}`}>
                <div
                  className={`h-full rounded-full transition-all duration-200 ${isDark ? "bg-amber-300" : "bg-zinc-900"}`}
                  style={{ width: `${brightnessPercent}%` }}
                />
              </div>
              <div className="grid grid-cols-5 gap-2">
                <button
                  type="button"
                  data-testid="brightness-down-btn"
                  onClick={() => onChangeBrightness(Math.max(20, brightnessPercent - 10))}
                  className={`py-2 rounded-xl text-xs font-semibold border tv-spring ${tileBg}`}
                >
                  -10%
                </button>
                <button
                  type="button"
                  data-testid="brightness-preset-40"
                  onClick={() => onChangeBrightness(40)}
                  className={`py-2 rounded-xl text-xs font-semibold border tv-spring ${
                    brightnessPercent === 40 ? activePill + " border-transparent" : tileBg
                  }`}
                >
                  40% Night
                </button>
                <button
                  type="button"
                  data-testid="brightness-preset-70"
                  onClick={() => onChangeBrightness(70)}
                  className={`py-2 rounded-xl text-xs font-semibold border tv-spring ${
                    brightnessPercent === 70 ? activePill + " border-transparent" : tileBg
                  }`}
                >
                  70% Cinema
                </button>
                <button
                  type="button"
                  data-testid="brightness-preset-100"
                  onClick={() => onChangeBrightness(100)}
                  className={`py-2 rounded-xl text-xs font-semibold border tv-spring ${
                    brightnessPercent === 100 ? activePill + " border-transparent" : tileBg
                  }`}
                >
                  100% Day
                </button>
                <button
                  type="button"
                  data-testid="brightness-up-btn"
                  onClick={() => onChangeBrightness(Math.min(100, brightnessPercent + 10))}
                  className={`py-2 rounded-xl text-xs font-semibold border tv-spring ${tileBg}`}
                >
                  +10%
                </button>
              </div>
            </div>

            {/* Wallpaper Selector (6 curated Omarchy-inspired presets per theme) */}
            <div data-testid="wallpaper-selector">
              <div className="flex items-center justify-between mb-3">
                <div className={`text-sm font-semibold flex items-center gap-2 ${isDark ? "text-zinc-200" : "text-zinc-800"}`}>
                  <ImageIcon className="w-4 h-4 opacity-75" />
                  <span>{isDark ? "Dark Mode Wallpapers" : "Light Mode Wallpapers"}</span>
                </div>
                <span className={`text-xs ${subCls}`}>
                  Saved separately for light and dark mode
                </span>
              </div>
              <div className="grid grid-cols-6 gap-3.5">
                {(isDark ? DARK_WALLPAPERS : LIGHT_WALLPAPERS).map((wp, idx) => {
                  const selectedId = isDark ? wallpaperDark : wallpaperLight;
                  const isSelected = selectedId === wp.id;
                  const gridRow = 2;
                  const gridCol = idx + 1;
                  return (
                    <button
                      key={wp.id}
                      type="button"
                      data-testid={`wallpaper-opt-${wp.id}`}
                      data-focus-id={`display-wallpaper-${wp.id}`}
                      data-focus-scope="root"
                      data-focus-row={gridRow}
                      data-focus-col={gridCol}
                      onClick={() => onChangeWallpaper(theme, wp.id)}
                      className={`group relative rounded-2xl overflow-hidden text-left border transition-all tv-spring ${
                        isSelected
                          ? isDark
                            ? "border-white ring-2 ring-white/80 shadow-lg"
                            : "border-zinc-950 ring-2 ring-zinc-950/80 shadow-lg"
                          : isDark
                          ? "border-white/12 hover:border-white/30"
                          : "border-zinc-300/80 hover:border-zinc-500"
                      }`}
                    >
                      <div className="relative h-24 w-full overflow-hidden">
                        <img
                          src={wp.src}
                          alt={wp.name}
                          className="w-full h-full object-cover"
                        />
                        {isSelected && (
                          <div
                            className={`absolute top-2 right-2 w-6 h-6 rounded-full flex items-center justify-center shadow ${
                              isDark ? "bg-white text-zinc-950" : "bg-zinc-950 text-white"
                            }`}
                          >
                            <Check className="w-3.5 h-3.5" />
                          </div>
                        )}
                      </div>
                      <span className="wallpaper-name">{wp.name}</span>
                    </button>
                  );
                })}
              </div>
            </div>


            <div data-testid="screensaver-settings" className={`p-4 rounded-2xl border ${tileBg}`}>
              <div className="flex items-center justify-between gap-4 mb-3">
                <div>
                  <div className={`text-sm font-semibold flex items-center gap-2 ${titleCls}`}>
                    <Clock className="w-4 h-4 opacity-75" />
                    <span>Ambient Screensaver</span>
                  </div>
                  <p className={`text-xs mt-0.5 ${subCls}`}>
                    Start after
                    {" "}
                    Current:{" "}
                    <strong data-testid="screensaver-timeout-label">
                      {screensaverTimeoutSeconds === 0
                        ? "Off"
                        : `${Math.round(screensaverTimeoutSeconds / 60)} min`}
                    </strong>
                  </p>
                </div>
                <button
                  type="button"
                  data-testid="screensaver-preview-btn"
                  data-focus-id="display-screensaver-preview"
                  data-focus-scope="root"
                  data-focus-row={4}
                  data-focus-col={1}
                  onClick={onPreviewScreensaver}
                  className={`px-4 py-2 rounded-xl text-xs font-semibold flex items-center gap-1.5 border tv-spring ${
                    isDark
                      ? "bg-white text-zinc-950 border-transparent"
                      : "bg-zinc-950 text-white border-transparent"
                  }`}
                >
                  <Play className="w-3.5 h-3.5" />
                  <span>Preview Now</span>
                </button>
              </div>
              <div className="grid grid-cols-7 gap-2">
                {SCREENSAVER_TIMEOUT_OPTIONS.map((opt, idx) => (
                  <button
                    key={opt.seconds}
                    type="button"
                    data-testid={`screensaver-timeout-${opt.seconds}`}
                    data-focus-id={`display-screensaver-timeout-${opt.seconds}`}
                    data-focus-scope="root"
                    data-focus-row={5}
                    data-focus-col={idx + 1}
                    onClick={() => onChangeScreensaverTimeout(opt.seconds)}
                    className={`py-2.5 rounded-xl text-xs font-semibold border tv-spring ${
                      screensaverTimeoutSeconds === opt.seconds
                        ? activePill + " border-transparent"
                        : tileBg
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            {displayPreferences && onChangeDisplayPreferences && (
              <DisplayPreferencesPanel value={displayPreferences} onChange={onChangeDisplayPreferences} language={communityPreferences?.language || "en"}/>
            )}

            {onSelectSleepTimer && (
              <section className={`p-4 rounded-2xl border space-y-3 ${tileBg}`} data-testid="sleep-timer-settings">
                <h3>{translate(communityPreferences?.language || "en", "TV sleep timer")}</h3>
                <p className="text-xs">{sleepTimerRemainingSeconds > 0
                  ? `Standby in ${Math.floor(sleepTimerRemainingSeconds / 60)}:${String(sleepTimerRemainingSeconds % 60).padStart(2, "0")}`
                  : "Off"} · Sends the TV standby command when time is up.</p>
                <div className="grid grid-cols-6 gap-2">
                  {[0, ...SLEEP_TIMER_MINUTES].map((minutes, idx) => (
                    <button type="button" key={minutes} data-focus-id={`display-sleep-timer-${minutes}`}
                      data-focus-scope="root" data-focus-row={9} data-focus-col={idx + 1}
                      className="display-preference-button" onClick={() => onSelectSleepTimer(minutes)}>
                      {minutes ? `${minutes} min` : "Off"}
                    </button>
                  ))}
                </div>
              </section>
            )}
            {communityPreferences && onChangeCommunityPreferences && (
              <CommunitySettingsPanel value={communityPreferences} onChange={onChangeCommunityPreferences}/>
            )}
            {/* Overscan Margin */}
            <div>
              <div className={`text-sm font-semibold mb-3 ${isDark ? "text-zinc-200" : "text-zinc-800"}`}>
                Screen Overscan Safe Margin ({overscanPx}px)
              </div>
              <div className="grid grid-cols-4 gap-3">
                {[0, 12, 24, 36].map((px, idx) => (
                  <button
                    key={px}
                    type="button"
                    data-focus-id={`display-overscan-${px}`}
                    data-focus-scope="root"
                    data-focus-row={17}
                    data-focus-col={idx + 1}
                    onClick={() => onChangeOverscan(px)}
                    className={`py-3.5 rounded-2xl text-sm font-semibold border tv-spring ${
                      overscanPx === px ? activePill + " border-transparent" : tileBg
                    }`}
                  >
                    {px}px
                  </button>
                ))}
              </div>
            </div>

            {/* HDMI-CEC TV Remote, Power & TV Volume Control */}
            <div data-testid="hdmi-cec-panel" className={`p-4 rounded-2xl border space-y-3.5 ${tileBg}`}>
              <div className="flex items-center justify-between gap-3">
                <div>
                  <div className={`text-sm font-semibold flex items-center gap-2 ${titleCls}`}>
                    <Tv className="w-4 h-4 opacity-75" />
                    <span>HDMI-CEC TV Control</span>
                  </div>
                  <p className={`text-xs mt-0.5 ${subCls}`}>
                    Use your regular TV remote over HDMI, auto-wake/switch input on boot, power off TV on shutdown, and forward TV volume.
                  </p>
                </div>
                <span
                  data-testid="hdmi-cec-adapter-badge"
                  className={`px-3 py-1 rounded-full text-xs font-semibold shrink-0 ${
                    hwStatus?.cec.adapterDetected
                      ? "bg-emerald-500/20 text-emerald-400"
                      : isDark
                      ? "bg-white/10 text-zinc-300"
                      : "bg-zinc-200/80 text-zinc-700"
                  }`}
                >
                  {hwStatus?.cec.adapterDetected
                    ? `CEC Ready (${hwStatus.cec.adapters?.[0] || "HDMI"})`
                    : hwStatus?.cec.cecInstalled
                    ? "Waiting for CEC Adapter"
                    : "CEC Ready (Software Fallback)"}
                </span>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                {[
                  { id: "cec-toggle-enabled", label: "HDMI-CEC Remote & Control", val: cecEnabled, patch: { cecEnabled: !cecEnabled } },
                  { id: "cec-toggle-poweron", label: "Auto Wake & Switch Input on Boot", val: cecAutoPowerOn, patch: { cecAutoPowerOn: !cecAutoPowerOn } },
                  { id: "cec-toggle-standby", label: "Auto Standby TV on Shutdown", val: cecAutoStandby, patch: { cecAutoStandby: !cecAutoStandby } },
                  { id: "cec-toggle-volume", label: "Forward Volume Keys to TV (CEC)", val: cecVolumeControl, patch: { cecVolumeControl: !cecVolumeControl } }
                ].map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    data-testid={item.id}
                    onClick={() => handleCecToggle(item.patch)}
                    className={`px-3.5 py-2.5 rounded-xl text-xs font-semibold flex items-center justify-between border tv-spring ${tileBg}`}
                  >
                    <span>{item.label}</span>
                    <span className={item.val ? "text-emerald-400 font-bold" : subCls}>
                      {item.val ? "ON" : "OFF"}
                    </span>
                  </button>
                ))}
              </div>

              <div className="grid grid-cols-5 gap-2">
                <button
                  type="button"
                  data-testid="cec-action-wake"
                  onClick={() => handleCecAction("wake")}
                  className={`py-2 px-2 rounded-xl text-xs font-semibold border tv-spring ${tileBg}`}
                >
                  Wake TV
                </button>
                <button
                  type="button"
                  data-testid="cec-action-standby"
                  onClick={() => handleCecAction("standby")}
                  className={`py-2 px-2 rounded-xl text-xs font-semibold border tv-spring ${tileBg}`}
                >
                  TV Standby
                </button>
                <button
                  type="button"
                  data-testid="cec-action-voldown"
                  onClick={() => handleCecAction("vol_down")}
                  className={`py-2 px-2 rounded-xl text-xs font-semibold border tv-spring ${tileBg}`}
                >
                  TV Vol -
                </button>
                <button
                  type="button"
                  data-testid="cec-action-volup"
                  onClick={() => handleCecAction("vol_up")}
                  className={`py-2 px-2 rounded-xl text-xs font-semibold border tv-spring ${tileBg}`}
                >
                  TV Vol +
                </button>
                <button
                  type="button"
                  data-testid="cec-action-mute"
                  onClick={() => handleCecAction("mute")}
                  className={`py-2 px-2 rounded-xl text-xs font-semibold border tv-spring ${tileBg}`}
                >
                  TV Mute
                </button>
              </div>
              {cecMsg && (
                <div data-testid="hdmi-cec-feedback" className={`text-xs ${subCls}`}>
                  {cecMsg}
                </div>
              )}
            </div>

            <Modes config={homeConfig} save={onSaveHomeConfig}/>

            {/* Home Screen Layout & Weather Personalization */}
            <div data-testid="home-layout-card" className={`p-5 rounded-2xl border space-y-4 ${tileBg}`}>
              <div>
                <div className="text-sm font-semibold">Home Screen Sections & Weather</div>
                <div className={`text-xs mt-0.5 ${subCls}`}>
                  Reorder or hide Home sections and set your greeting name and local weather city.
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className={`text-xs block mb-1 ${subCls}`}>Greeting Name</label>
                  <div className="flex gap-2">
                    <input
                      value={greetingDraft}
                      onChange={(e) => setGreetingDraft(e.target.value)}
                      className="flex-1 px-3 py-1.5 rounded-xl bg-black/20 border border-white/15 text-xs"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        onSaveHomeConfig({ greetingName: greetingDraft.trim() || "Rishabh" });
                        onToast("Greeting name updated");
                      }}
                      className={`px-3 py-1.5 rounded-xl text-xs font-semibold ${activePill}`}
                    >
                      Save
                    </button>
                  </div>
                </div>
                <div>
                  <label className={`text-xs block mb-1 ${subCls}`}>Weather City</label>
                  <div className="flex gap-2">
                    <input
                      value={weatherCityDraft}
                      onChange={(e) => setWeatherCityDraft(e.target.value)}
                      className="flex-1 px-3 py-1.5 rounded-xl bg-black/20 border border-white/15 text-xs"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        onSaveHomeConfig({ weatherCity: weatherCityDraft.trim() || "New Delhi" });
                        onToast("Weather city updated");
                      }}
                      className={`px-3 py-1.5 rounded-xl text-xs font-semibold ${activePill}`}
                    >
                      Save
                    </button>
                  </div>
                </div>
              </div>
              <div className="space-y-1.5">
                {(homeConfig.sectionOrder || []).map((sec, idx) => {
                  const hidden = (homeConfig.hiddenSections || []).includes(sec);
                  return (
                    <div
                      key={sec}
                      className="flex items-center justify-between px-3 py-2 rounded-xl border border-white/10 bg-black/10 text-xs"
                    >
                      <span className={hidden ? "line-through opacity-55" : "font-medium"}>
                        {HOME_SECTION_LABELS[sec] || sec}
                      </span>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          disabled={idx === 0}
                          onClick={() => {
                            const next = [...homeConfig.sectionOrder];
                            [next[idx - 1], next[idx]] = [next[idx], next[idx - 1]];
                            onSaveHomeConfig({ sectionOrder: next });
                          }}
                          className={`p-1 rounded-lg border disabled:opacity-30 ${tileBg}`}
                          title="Move up"
                        >
                          <ArrowUp className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={idx === homeConfig.sectionOrder.length - 1}
                          onClick={() => {
                            const next = [...homeConfig.sectionOrder];
                            [next[idx + 1], next[idx]] = [next[idx], next[idx + 1]];
                            onSaveHomeConfig({ sectionOrder: next });
                          }}
                          className={`p-1 rounded-lg border disabled:opacity-30 ${tileBg}`}
                          title="Move down"
                        >
                          <ArrowDown className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          data-testid={`home-sec-toggle-${sec}`}
                          onClick={() => {
                            const nextHidden = hidden
                              ? (homeConfig.hiddenSections || []).filter((x) => x !== sec)
                              : [...(homeConfig.hiddenSections || []), sec];
                            onSaveHomeConfig({ hiddenSections: nextHidden });
                          }}
                          className={`px-2.5 py-1 rounded-lg font-semibold ${
                            hidden ? tileBg + " border" : activePill
                          }`}
                        >
                          {hidden ? "Hidden" : "Visible"}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        )}

        {category === "audio" && (
          <div data-testid="settings-panel-audio" className="space-y-6 animate-view-fade">
            <div className="flex items-center justify-between">
              <div>
                <h2 className={`text-2xl font-bold ${titleCls}`}>Audio</h2>
                <p className={`text-sm mt-1 ${subCls}`}>
                  {telemetry.activeAudioSink || "Default audio output"}
                </p>
              </div>
              <span
                data-testid="settings-audio-volume-value"
                className={`text-2xl font-bold tabular-nums ${titleCls}`}
              >
                {muted ? "Muted" : `${volume}%`}
              </span>
            </div>

            <div className={`w-full h-2.5 rounded-full overflow-hidden ${isDark ? "bg-white/15" : "bg-zinc-200/80"}`}>
              <div
                className={`h-full rounded-full transition-all duration-200 ${
                  muted ? "bg-rose-500" : isDark ? "bg-white" : "bg-zinc-950"
                }`}
                style={{ width: `${muted ? 0 : volume}%` }}
              />
            </div>

            <div className="grid grid-cols-4 gap-3">
              <button
                type="button"
                data-testid="audio-vol-down"
                data-focus-id="audio-vol-down"
                data-focus-scope="root"
                data-focus-row={1}
                data-focus-col={1}
                onClick={() => onChangeVolume(Math.max(0, volume - 10))}
                className={`py-3.5 rounded-2xl border font-semibold text-sm tv-spring ${tileBg}`}
              >
                -10%
              </button>
              <button
                type="button"
                data-testid="audio-vol-up"
                data-focus-id="audio-vol-up"
                data-focus-scope="root"
                data-focus-row={1}
                data-focus-col={2}
                onClick={() => onChangeVolume(Math.min(100, volume + 10))}
                className={`py-3.5 rounded-2xl border font-semibold text-sm tv-spring ${tileBg}`}
              >
                +10%
              </button>
              <button
                type="button"
                data-testid="audio-vol-max"
                data-focus-id="audio-vol-max"
                data-focus-scope="root"
                data-focus-row={1}
                data-focus-col={3}
                onClick={() => onChangeVolume(100)}
                className={`py-3.5 rounded-2xl border font-semibold text-sm tv-spring ${
                  volume === 100 && !muted ? activePill + " border-transparent" : tileBg
                }`}
              >
                100%
              </button>
              <button
                type="button"
                data-testid="audio-vol-mute"
                data-focus-id="audio-vol-mute"
                data-focus-scope="root"
                data-focus-row={1}
                data-focus-col={4}
                onClick={onToggleMute}
                className={`py-3.5 rounded-2xl border font-semibold text-sm tv-spring ${
                  muted ? activePill + " border-transparent" : tileBg
                }`}
              >
                {muted ? "Unmute" : "Mute"}
              </button>
            </div>

            <button
              type="button" role="switch" aria-label="Navigation sounds"
              aria-checked={navigationSounds} onClick={onToggleSounds}
              data-testid="audio-navigation-sounds" data-focus-id="audio-navigation-sounds"
              data-focus-scope="root" data-focus-row={2} data-focus-col={1}
              className={`w-full flex items-center gap-4 px-5 py-4 rounded-2xl border text-left tv-spring ${tileBg}`}
            >
              <Volume2 className="w-5 h-5" />
              <span className="flex-1">
                <span className="block font-semibold">Navigation sounds</span>
                <span className={`block text-xs mt-1 ${subCls}`}>Play soft tones when moving and selecting in TV menus.</span>
              </span>
              <span className="text-sm font-semibold">{navigationSounds ? "On" : "Off"}</span>
              <span aria-hidden className={`flex w-12 h-7 p-1 rounded-full ${navigationSounds ? "bg-orange-400 justify-end" : "bg-zinc-500"}`}>
                <span className="w-5 h-5 rounded-full bg-white shadow" />
              </span>
            </button>

            {/* Audio Output Source Switcher */}
            <div className="pt-2 space-y-3">
              <div className="flex items-center justify-between">
                <div>
                  <div className={`text-sm font-semibold ${isDark ? "text-zinc-200" : "text-zinc-800"}`}>
                    Audio Output Source
                  </div>
                  <div className={`text-xs ${subCls}`}>
                    Choose your TV or speakers. Turn on the TV and refresh if HDMI is missing.
                  </div>
                </div>
                <button
                  type="button"
                  data-testid="audio-sinks-refresh"
                  data-focus-id="audio-sinks-refresh"
                  data-focus-scope="root"
                  data-focus-row={3}
                  data-focus-col={1}
                  onClick={refreshAudioSinks}
                  className={`px-3.5 py-2 rounded-full border text-xs font-semibold flex items-center gap-1.5 tv-spring ${tileBg}`}
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${loadingSinks ? "animate-spin" : ""}`} />
                  <span>{loadingSinks ? "Scanning..." : "Refresh"}</span>
                </button>
              </div>

              {audioStatusMsg && (
                <div className={`px-4 py-2.5 rounded-2xl text-xs font-medium ${activePill}`}>
                  {audioStatusMsg}
                </div>
              )}

              {audioSinks.length === 0 ? (
                <div className={`p-6 rounded-2xl border text-center ${tileBg}`}>
                  <div className="text-sm font-semibold">
                    {loadingSinks ? "Detecting audio outputs..." : "No audio output devices detected"}
                  </div>
                  <p className={`text-xs mt-1 ${subCls}`}>
                    Connect HDMI audio, speakers, or a USB/Bluetooth audio device and press Refresh.
                  </p>
                </div>
              ) : (
                <div className="space-y-2" data-testid="audio-sinks-list">
                  {audioSinks.map((sink, idx) => (
                    <button
                      key={sink.id}
                      type="button"
                      data-testid={`audio-sink-${idx}`}
                      data-focus-id={`audio-sink-${idx}`}
                      data-focus-scope="root"
                      data-focus-row={idx + 4}
                      aria-pressed={sink.active}
                      data-focus-col={1}
                      onClick={() => handleSelectSink(sink)}
                      className={`w-full px-5 py-3.5 rounded-2xl border flex items-center justify-between text-left tv-spring ${
                        sink.active ? activePill + " border-transparent" : tileBg
                      }`}
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        {sink.type === "hdmi" ? <Monitor className="w-5 h-5 shrink-0" /> : <Speaker className="w-5 h-5 shrink-0" />}
                        <div className="min-w-0">
                          <div className="font-semibold text-sm truncate">{sink.description}</div>
                          <div className="text-xs opacity-65 uppercase tracking-wider">{sink.type}</div>
                        </div>
                      </div>
                      {sink.active ? (
                        <span className="flex items-center gap-1 text-xs font-bold shrink-0">
                          <Check className="w-4 h-4" />
                          Active
                        </span>
                      ) : (
                        <span className="text-xs font-semibold text-indigo-500 shrink-0">Select</span>
                      )}
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {category === "network" && (
          <div data-testid="settings-panel-network" className="space-y-5 animate-view-fade">
            <div className="flex items-center justify-between">
              <div>
                <h2 className={`text-2xl font-bold ${titleCls}`}>Network & Wi-Fi</h2>
                <p className={`text-sm mt-0.5 ${subCls}`}>
                  {telemetry.ipAddress
                    ? `Connected • IP ${telemetry.ipAddress}${telemetry.wifiSsid ? ` • Wi-Fi: ${telemetry.wifiSsid}` : ""}`
                    : "No active network connection"}
                </p>
              </div>
              <button
                type="button"
                data-focus-id="wifi-btn-rescan"
                data-focus-scope="root"
                data-focus-row={1}
                data-focus-col={1}
                onClick={runWifiScan}
                className={`px-4 py-2 rounded-full border text-xs font-semibold flex items-center gap-1.5 tv-spring ${tileBg}`}
              >
                <RefreshCw className={`w-3.5 h-3.5 ${scanningWifi ? "animate-spin" : ""}`} />
                <span>{scanningWifi ? "Scanning..." : "Scan Wi-Fi"}</span>
              </button>
            </div>

            {wifiStatusMsg && (
              <div className={`px-4 py-3 rounded-2xl text-xs font-medium ${activePill}`}>
                {wifiStatusMsg}
              </div>
            )}

            {wifiList.length === 0 ? (
              <div className={`p-8 rounded-2xl border text-center ${tileBg}`}>
                <div className="text-sm font-semibold">
                  {scanningWifi ? "Scanning nearby Wi-Fi networks..." : "No Wi-Fi networks detected"}
                </div>
                <p className={`text-xs mt-1 ${subCls}`}>
                  {telemetry.ethernetConnected
                    ? "Wired Ethernet connection is active."
                    : "Connect a Wi-Fi adapter or Ethernet cable."}
                </p>
              </div>
            ) : (
              <div className="space-y-2">
                {wifiList.map((net, idx) => (
                  <button
                    key={net.ssid}
                    type="button"
                    data-focus-id={`wifi-net-${idx}`}
                    data-focus-scope="root"
                    data-focus-row={idx + 2}
                    data-focus-col={1}
                    onClick={() => handleWifiSelect(net)}
                    className={`w-full px-5 py-3.5 rounded-2xl border flex items-center justify-between text-left tv-spring ${tileBg}`}
                  >
                    <div>
                      <div className="font-semibold text-sm">{net.ssid}</div>
                      <div className={`text-xs ${subCls}`}>{net.security} • Signal {net.signal}%</div>
                    </div>
                    <span className="text-xs font-semibold text-indigo-500">
                      {net.connected ? "Connected" : "Connect"}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        {category === "remote" && (
          <div data-testid="settings-panel-remote" className="space-y-6 animate-view-fade">
            <PhoneSettingsEntry/>
            <div className="flex items-center justify-between gap-4">
              <div>
                <h2 className={`text-2xl font-bold ${titleCls}`}>Remote control</h2>
                <p className={`text-sm mt-1 ${subCls}`}>
                  Assign shortcuts to your remote or keyboard.
                </p>
              </div>
              <button
                type="button"
                data-testid="remote-bind-start"
                data-focus-id="remote-bind-start"
                data-focus-scope="root"
                data-focus-row={1}
                data-focus-col={1}
                onClick={() => {
                  setPendingKey(null);
                  setBindingStatusMsg("");
                  setCapturingKey(true);
                }}
                className={`px-4 py-2.5 rounded-full text-xs font-semibold flex items-center gap-1.5 shrink-0 tv-spring ${activePill}`}
              >
                <Plus className="w-4 h-4" />
                <span>Assign Remote Button</span>
              </button>
            </div>

            <div data-testid="remote-v2-devices" className={`p-4 rounded-2xl border space-y-2 ${tileBg}`}>
              <div className="flex items-center justify-between">
                <div className="text-xs font-semibold">Connected Remotes, Voice Mic Keys & Battery (Remote 2.0)</div>
                <span className={`text-[11px] ${subCls}`}>Long-press BACK ≥700ms → HOME • Mic/F4 → Voice</span>
              </div>
              {remoteDevices.length > 0 ? (
                <div className="grid grid-cols-2 gap-2">
                  {remoteDevices.map((d: any) => (
                    <div key={d.path} className="p-2.5 rounded-xl bg-black/15 border border-white/10 text-xs">
                      <div className="font-semibold truncate">{d.name}</div>
                      <div className={`text-[11px] font-mono ${subCls}`}>
                        {d.path} {d.hasVoiceKey ? "• Voice Mic Key" : ""}
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <div className={`text-xs ${subCls}`}>
                  Using standard keyboard/HID input. Plug in a USB/Bluetooth TV remote to view evdev device details.
                </div>
              )}
              {remoteBatteries.length > 0 && (
                <div className="flex flex-wrap gap-2 pt-1">
                  {remoteBatteries.map((b: any) => (
                    <span key={b.name} className="px-2.5 py-1 rounded-full text-[11px] bg-emerald-500/15 text-emerald-300 border border-emerald-400/25">
                      {b.name}: {b.capacity}% ({b.status})
                    </span>
                  ))}
                </div>
              )}
            </div>

            {capturingKey && (
              <div
                data-testid="remote-capture-banner"
                className={`p-5 rounded-2xl border flex items-center justify-between gap-4 animate-view-fade ${
                  isDark
                    ? "bg-indigo-500/15 border-indigo-400/40 text-white"
                    : "bg-indigo-50 border-indigo-200 text-zinc-950"
                }`}
              >
                <div className="flex items-center gap-3">
                  <Radio className="w-5 h-5 text-indigo-500 animate-pulse" />
                  <div>
                    <div className="text-sm font-bold">Press any button on your remote or keyboard now...</div>
                    <div className={`text-xs mt-0.5 ${subCls}`}>Press Escape / Back to cancel capture.</div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setCapturingKey(false)}
                  className={`px-3 py-1.5 rounded-full border text-xs font-semibold ${tileBg}`}
                >
                  Cancel
                </button>
              </div>
            )}

            {bindingStatusMsg && !capturingKey && (
              <div className={`px-4 py-2.5 rounded-2xl text-xs font-medium ${activePill}`}>
                {bindingStatusMsg}
              </div>
            )}

            {pendingKey && (
              <div data-testid="remote-task-picker" className="space-y-3 animate-view-fade">
                <div className="flex items-center justify-between">
                  <div className={`text-sm font-semibold ${isDark ? "text-zinc-200" : "text-zinc-800"}`}>
                    Choose Task for Button &ldquo;{pendingKey.label}&rdquo;
                  </div>
                  <button
                    type="button"
                    onClick={() => setPendingKey(null)}
                    className={`text-xs font-semibold ${subCls}`}
                  >
                    Cancel
                  </button>
                </div>
                <div className="grid grid-cols-2 gap-2.5 max-h-64 overflow-y-auto pr-1">
                  {CUSTOM_REMOTE_TASKS.map((opt, idx) => (
                    <button
                      key={opt.task}
                      type="button"
                      data-testid={`remote-task-${opt.task}`}
                      data-focus-id={`remote-task-${opt.task}`}
                      data-focus-scope="root"
                      data-focus-row={Math.floor(idx / 2) + 2}
                      data-focus-col={(idx % 2) + 1}
                      onClick={() => {
                        onSaveBinding({
                          key: pendingKey.code,
                          label: pendingKey.label,
                          task: opt.task,
                          taskLabel: opt.label
                        });
                        setBindingStatusMsg(`Saved: "${pendingKey.label}" → ${opt.label}`);
                        setPendingKey(null);
                      }}
                      className={`px-4 py-3 rounded-2xl border text-left flex items-center justify-between gap-2 tv-spring ${tileBg}`}
                    >
                      <span className="text-xs font-semibold truncate">{opt.label}</span>
                      <span className={`text-[10px] font-bold uppercase tracking-wider shrink-0 ${subCls}`}>
                        {opt.group}
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Saved Custom Button Shortcuts */}
            <div className="space-y-2.5">
              <div className={`text-sm font-semibold ${isDark ? "text-zinc-200" : "text-zinc-800"}`}>
                Saved Custom Button Shortcuts
              </div>
              {Object.values(customBindings).length === 0 ? (
                <div className={`p-5 rounded-2xl border text-center ${tileBg}`}>
                  <div className="text-xs font-semibold">No custom remote buttons assigned yet</div>
                  <p className={`text-xs mt-1 ${subCls}`}>
                    Click &ldquo;Assign Remote Button&rdquo; above to map any remote key to an app or action.
                  </p>
                </div>
              ) : (
                <div className="space-y-2" data-testid="remote-bindings-list">
                  {Object.values(customBindings).map((b, idx) => (
                    <div
                      key={b.key}
                      data-testid={`remote-binding-${b.key}`}
                      className={`px-4 py-3 rounded-2xl border flex items-center justify-between gap-3 ${tileBg}`}
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <span
                          className={`px-3 py-1 rounded-xl text-xs font-bold font-mono shrink-0 ${activePill}`}
                        >
                          {b.label}
                        </span>
                        <span className="text-sm font-semibold truncate">{b.taskLabel}</span>
                      </div>
                      <button
                        type="button"
                        data-testid={`remote-binding-del-${b.key}`}
                        data-focus-id={`remote-binding-del-${b.key}`}
                        data-focus-scope="root"
                        data-focus-row={idx + 14}
                        data-focus-col={1}
                        onClick={() => {
                          onDeleteBinding(b.key);
                          setBindingStatusMsg(`Removed shortcut for "${b.label}".`);
                        }}
                        className={`p-2 rounded-xl border text-xs font-semibold flex items-center gap-1 tv-spring ${tileBg}`}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>Remove</span>
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Live Input Hardware Info */}
            <div className="grid grid-cols-2 gap-3 text-sm pt-1">
              <div className={`p-4 rounded-2xl border ${tileBg}`}>
                <div className={`text-xs ${subCls}`}>Last Action</div>
                <div className="font-bold mt-1">
                  {lastKeyEvent ? lastKeyEvent.normalizedAction : "None"}
                </div>
              </div>
              <div className={`p-4 rounded-2xl border ${tileBg}`}>
                <div className={`text-xs ${subCls}`}>Detected Input Devices</div>
                <div className="font-bold mt-1">
                  {telemetry.detectedRemotes.length}
                </div>
              </div>
            </div>
          </div>
        )}

        {category === "system" && (
          <div data-testid="settings-panel-system" className="space-y-6 animate-view-fade">
            <div className="flex items-center justify-between gap-4">
              <div>
                <h2 className={`text-2xl font-bold ${titleCls}`}>System</h2>
                <p className={`text-sm mt-1 ${subCls}`}>RL TV OS {otaStatus?.currentVersion || ""} • Debian 13 (Trixie)</p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  data-testid="system-subtab-overview"
                  data-focus-id="system-subtab-overview"
                  data-focus-scope="root"
                  data-focus-row={5}
                  data-focus-col={1}
                  onClick={() => setSystemSubTab("overview")}
                  className={`px-4 py-2 rounded-full border text-xs font-semibold tv-spring ${
                    systemSubTab === "overview" ? activePill + " border-transparent" : tileBg
                  }`}
                >
                  Overview
                </button>
                <button
                  type="button"
                  data-testid="system-subtab-authentication"
                  data-focus-id="system-subtab-authentication"
                  data-focus-scope="root"
                  data-focus-row={5}
                  data-focus-col={2}
                  onClick={() => setSystemSubTab("authentication")}
                  className={`px-4 py-2 rounded-full border text-xs font-semibold flex items-center gap-1.5 tv-spring ${
                    systemSubTab === "authentication" ? activePill + " border-transparent" : tileBg
                  }`}
                >
                  <ShieldCheck className="w-3.5 h-3.5" />
                  <span>Authentication</span>
                </button>
                <button
                  type="button"
                  data-testid="system-subtab-remote-access"
                  data-focus-id="system-subtab-remote-access"
                  data-focus-scope="root"
                  data-focus-row={5}
                  data-focus-col={3}
                  onClick={() => setSystemSubTab("remote_access")}
                  className={`px-4 py-2 rounded-full border text-xs font-semibold flex items-center gap-1.5 tv-spring ${
                    systemSubTab === "remote_access" ? activePill + " border-transparent" : tileBg
                  }`}
                >
                  <Terminal className="w-3.5 h-3.5" />
                  <span>Remote Access</span>
                </button>
                <button
                  type="button"
                  data-testid="system-subtab-updates"
                  data-focus-id="system-subtab-updates"
                  data-focus-scope="root"
                  data-focus-row={5}
                  data-focus-col={4}
                  onClick={() => setSystemSubTab("updates")}
                  className={`px-4 py-2 rounded-full border text-xs font-semibold flex items-center gap-1.5 tv-spring ${
                    systemSubTab === "updates" ? activePill + " border-transparent" : tileBg
                  }`}
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Software Updates</span>
                </button>
              </div>
            </div>

            {systemSubTab === "overview" && (
              <div data-testid="system-overview-section" className="space-y-6 animate-view-fade">
                <div className="grid grid-cols-2 gap-3 text-sm">
                  <div className={`p-4 rounded-2xl border ${tileBg}`}>
                    <div className={`text-xs ${subCls}`}>Graphics</div>
                    <div className="font-semibold mt-1 truncate">
                      {telemetry.gpuModel || "Standard Linux DRM/Mesa"}
                    </div>
                  </div>
                  <div className={`p-4 rounded-2xl border ${tileBg}`}>
                    <div className={`text-xs ${subCls}`}>Memory</div>
                    <div className="font-semibold mt-1">
                      {telemetry.ramTotalMb > 0 ? `${telemetry.ramUsedMb} / ${telemetry.ramTotalMb} MB` : "—"}
                    </div>
                  </div>
                  <div className={`p-4 rounded-2xl border ${tileBg}`}>
                    <div className={`text-xs ${subCls}`}>Storage</div>
                    <div className="font-semibold mt-1">
                      {telemetry.diskTotalGb > 0 ? `${telemetry.diskUsedGb} / ${telemetry.diskTotalGb} GB` : "—"}
                    </div>
                  </div>
                  <div className={`p-4 rounded-2xl border ${tileBg}`}>
                    <div className={`text-xs ${subCls}`}>CPU / Thermal</div>
                    <div className="font-semibold mt-1">
                      {telemetry.cpuPercent}%{telemetry.cpuTempC !== null ? ` • ${telemetry.cpuTempC}°C` : ""}
                    </div>
                  </div>
                </div>

                <div className="flex gap-3 pt-2">
                  <button
                    type="button"
                    data-focus-id="sys-reboot"
                    data-focus-scope="root"
                    data-focus-row={6}
                    data-focus-col={1}
                    onClick={() => systemBridge.powerAction("reboot")}
                    className={`px-5 py-3 rounded-2xl border text-sm font-semibold flex items-center gap-2 tv-spring ${tileBg}`}
                  >
                    <RotateCcw className="w-4 h-4" />
                    <span>Restart</span>
                  </button>
                  <button
                    type="button"
                    data-focus-id="sys-shutdown"
                    data-focus-scope="root"
                    data-focus-row={6}
                    data-focus-col={2}
                    onClick={() => systemBridge.powerAction("shutdown")}
                    className={`px-5 py-3 rounded-2xl text-sm font-semibold flex items-center gap-2 tv-spring ${activePill}`}
                  >
                    <Power className="w-4 h-4" />
                    <span>Power Off</span>
                  </button>
                </div>
              </div>
            )}

            {systemSubTab === "authentication" && (
              <div data-testid="settings-panel-authentication" className="space-y-5 animate-view-fade">
                <div className="flex flex-wrap items-center gap-2.5">
                  <button
                    type="button"
                    data-testid="auth-btn-run-diag"
                    data-focus-id="auth-btn-run-diag"
                    data-focus-scope="root"
                    data-focus-row={6}
                    data-focus-col={1}
                    onClick={runAuthDiagnostics}
                    className={`px-4 py-2.5 rounded-full text-xs font-semibold flex items-center gap-1.5 tv-spring ${activePill}`}
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${loadingAuth ? "animate-spin" : ""}`} />
                    <span>{loadingAuth ? "Checking..." : "Run Authentication Diagnostics"}</span>
                  </button>
                  <button
                    type="button"
                    data-testid="auth-btn-repair"
                    data-focus-id="auth-btn-repair"
                    data-focus-scope="root"
                    data-focus-row={6}
                    data-focus-col={2}
                    onClick={handleRepairPermissions}
                    className={`px-4 py-2.5 rounded-full border text-xs font-semibold flex items-center gap-1.5 tv-spring ${tileBg}`}
                  >
                    <Wrench className="w-3.5 h-3.5" />
                    <span>Repair Profile Permissions</span>
                  </button>
                  <button
                    type="button"
                    data-testid="auth-btn-logs"
                    data-focus-id="auth-btn-logs"
                    data-focus-scope="root"
                    data-focus-row={6}
                    data-focus-col={3}
                    onClick={handleOpenAuthLogs}
                    className={`px-4 py-2.5 rounded-full border text-xs font-semibold flex items-center gap-1.5 tv-spring ${tileBg}`}
                  >
                    <FileText className="w-3.5 h-3.5" />
                    <span>Open Authentication Troubleshooting Logs</span>
                  </button>
                </div>

                {authActionMsg && (
                  <div className={`px-4 py-2.5 rounded-2xl text-xs font-medium ${activePill}`}>
                    {authActionMsg}
                  </div>
                )}

                {authLogsOpen && (
                  <div data-testid="auth-logs-viewer" className={`p-4 rounded-2xl border space-y-2.5 ${tileBg}`}>
                    <div className="flex items-center justify-between">
                      <div className="text-xs font-bold">
                        Troubleshooting Logs ({authLogPath})
                      </div>
                      <button
                        type="button"
                        onClick={() => setAuthLogsOpen(false)}
                        className={`px-3 py-1 rounded-full border text-xs font-semibold ${tileBg}`}
                      >
                        Close
                      </button>
                    </div>
                    <pre className={`text-[11px] font-mono max-h-44 overflow-y-auto whitespace-pre-wrap break-all p-3 rounded-xl ${isDark ? "bg-black/40 text-zinc-300" : "bg-zinc-100 text-zinc-700"}`}>
                      {authLogs.length > 0 ? authLogs.join("\n") : "No events recorded yet."}
                    </pre>
                  </div>
                )}

                {authReport ? (
                  <div className="space-y-4">
                    {/* Clock Sync & Last Global Shutdown Summary */}
                    <div className="grid grid-cols-3 gap-2.5 text-xs">
                      <div className={`p-3 rounded-2xl border ${tileBg}`}>
                        <div className={subCls}>System Clock (UTC)</div>
                        <div className="font-semibold mt-0.5 tabular-nums">{authReport.clock.utcTime}</div>
                      </div>
                      <div className={`p-3 rounded-2xl border ${tileBg}`}>
                        <div className={subCls}>NTP Synchronization</div>
                        <div className="font-semibold mt-0.5">
                          {authReport.clock.ntpSynchronized === true
                            ? "Synchronized"
                            : authReport.clock.ntpSynchronized === false
                            ? "Not Synchronized"
                            : "Unknown"}
                        </div>
                      </div>
                      <div className={`p-3 rounded-2xl border ${tileBg}`}>
                        <div className={subCls}>Last OS Browser Flush</div>
                        <div className="font-semibold mt-0.5 truncate">
                          {authReport.lastGlobalShutdown
                            ? `${authReport.lastGlobalShutdown} (${authReport.lastGlobalShutdownClean ? "Clean" : "Forced"})`
                            : "Not recorded yet"}
                        </div>
                      </div>
                    </div>

                    {/* Per-App Persistent Profile Cards */}
                    <div className="space-y-2.5" data-testid="auth-apps-list">
                      {authReport.apps.map((appDiag, idx) => (
                        <div
                          key={appDiag.slug}
                          data-testid={`auth-app-card-${appDiag.slug}`}
                          className={`p-4 rounded-2xl border space-y-2.5 ${tileBg}`}
                        >
                          <div className="flex items-center justify-between gap-3">
                            <div className="min-w-0">
                              <div className="font-bold text-sm">{appDiag.name}</div>
                              <div className={`text-[11px] font-mono truncate ${subCls}`}>
                                {appDiag.profileDir}
                              </div>
                            </div>
                            <button
                              type="button"
                              data-testid={`auth-restart-${appDiag.slug}`}
                              data-focus-id={`auth-restart-${appDiag.slug}`}
                              data-focus-scope="root"
                              data-focus-row={idx + 7}
                              data-focus-col={1}
                              onClick={() => handleRestartAuthApp(appDiag.appId, appDiag.name)}
                              className={`px-3.5 py-1.5 rounded-full border text-xs font-semibold flex items-center gap-1.5 shrink-0 tv-spring ${tileBg}`}
                            >
                              <RotateCcw className="w-3 h-3" />
                              <span>Restart Application</span>
                            </button>
                          </div>

                          <div className="grid grid-cols-3 gap-x-4 gap-y-1.5 text-[11px]">
                            <div>
                              <span className={subCls}>Profile: </span>
                              <span className="font-semibold">
                                {appDiag.profileExists ? "Exists" : "Missing"}
                              </span>
                            </div>
                            <div>
                              <span className={subCls}>Owner: </span>
                              <span className={`font-semibold ${appDiag.ownershipOk ? "" : "text-amber-500"}`}>
                                {appDiag.ownership}
                              </span>
                            </div>
                            <div>
                              <span className={subCls}>Process / Lock: </span>
                              <span className="font-semibold">{appDiag.processLockStatus}</span>
                            </div>
                            <div>
                              <span className={subCls}>Cookie DB: </span>
                              <span className="font-semibold">{appDiag.cookieDbStatus}</span>
                            </div>
                            <div>
                              <span className={subCls}>IndexedDB: </span>
                              <span className="font-semibold">
                                {appDiag.indexedDbExists
                                  ? appDiag.indexedDbAccessible
                                    ? "Accessible"
                                    : "Unreadable"
                                  : "Not initialized"}
                              </span>
                            </div>
                            <div>
                              <span className={subCls}>Last Write: </span>
                              <span className="font-semibold tabular-nums">
                                {appDiag.lastProfileWrite || "—"}
                              </span>
                            </div>
                            <div className="col-span-3">
                              <span className={subCls}>Last Shutdown: </span>
                              <span className="font-semibold">
                                {appDiag.lastBrowserShutdown
                                  ? `${appDiag.lastBrowserShutdown} (${appDiag.lastShutdownClean ? "Clean" : "Unclean"})`
                                  : "Not recorded yet"}
                              </span>
                            </div>
                          </div>

                          {appDiag.lastAuthError && (
                            <div className="flex items-center gap-1.5 text-xs text-rose-500 font-medium pt-0.5">
                              <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                              <span>{appDiag.lastAuthError}</span>
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                ) : (
                  <div className={`p-6 rounded-2xl border text-center ${tileBg}`}>
                    <div className="text-sm font-semibold">
                      {loadingAuth ? "Running live authentication diagnostics..." : "Live diagnostics unavailable"}
                    </div>
                    <p className={`text-xs mt-1 ${subCls}`}>
                      Press &ldquo;Run Authentication Diagnostics&rdquo; to inspect per-service profile health.
                    </p>
                  </div>
                )}
              </div>
            )}

            {systemSubTab === "remote_access" && (
              <div data-testid="settings-panel-remote-access" className="space-y-5 animate-view-fade">
                <div className="flex flex-wrap items-center gap-2.5">
                  <button
                    type="button"
                    data-testid="ssh-btn-enable"
                    data-focus-id="ssh-btn-enable"
                    data-focus-scope="root"
                    data-focus-row={6}
                    data-focus-col={1}
                    onClick={() => handleControlSsh("enable")}
                    className={`px-4 py-2.5 rounded-full text-xs font-semibold flex items-center gap-1.5 tv-spring ${
                      remoteAccess?.running ? activePill : tileBg + " border"
                    }`}
                  >
                    <Check className="w-3.5 h-3.5" />
                    <span>Enable SSH</span>
                  </button>
                  <button
                    type="button"
                    data-testid="ssh-btn-disable"
                    data-focus-id="ssh-btn-disable"
                    data-focus-scope="root"
                    data-focus-row={6}
                    data-focus-col={2}
                    onClick={() => handleControlSsh("disable")}
                    className={`px-4 py-2.5 rounded-full border text-xs font-semibold flex items-center gap-1.5 tv-spring ${tileBg}`}
                  >
                    <Power className="w-3.5 h-3.5" />
                    <span>Disable SSH</span>
                  </button>
                  <button
                    type="button"
                    data-testid="ssh-btn-restart"
                    data-focus-id="ssh-btn-restart"
                    data-focus-scope="root"
                    data-focus-row={6}
                    data-focus-col={3}
                    onClick={() => handleControlSsh("restart")}
                    className={`px-4 py-2.5 rounded-full border text-xs font-semibold flex items-center gap-1.5 tv-spring ${tileBg}`}
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${loadingRemoteAccess ? "animate-spin" : ""}`} />
                    <span>Restart SSH</span>
                  </button>
                  <button
                    type="button"
                    data-testid="ssh-btn-copy"
                    data-focus-id="ssh-btn-copy"
                    data-focus-scope="root"
                    data-focus-row={6}
                    data-focus-col={4}
                    onClick={handleCopySshCmd}
                    className={`px-4 py-2.5 rounded-full border text-xs font-semibold flex items-center gap-1.5 tv-spring ${tileBg}`}
                  >
                    <Copy className="w-3.5 h-3.5" />
                    <span>Copy Command</span>
                  </button>
                </div>

                <button type="button" data-testid="ssh-password" data-focus-id="ssh-password"
                  data-focus-scope="root" data-focus-row={7} data-focus-col={1}
                  onClick={changePassword} disabled={loadingRemoteAccess || !remoteAccess || remoteAccess.passwordMode === "unavailable"}
                  className={`w-full rounded-2xl border px-5 py-4 flex items-center gap-4 text-left tv-spring ${tileBg}`}>
                  <ShieldCheck className="w-6 h-6 shrink-0" />
                  <span>
                    <strong className="block">{remoteAccess?.passwordMode === "change" ? "Change SSH password" : "Set SSH password"}</strong>
                    <span className="block text-sm mt-1 opacity-80">
                      {remoteAccess?.passwordMode === "initial" ? "Set a personal password first, then choose Enable SSH." :
                        "Use the TV keyboard. This account has administrator access."}
                    </span>
                  </span>
                </button>
                {remoteAccessMsg && (
                  <div className={`px-4 py-2.5 rounded-2xl text-xs font-medium ${activePill}`}>
                    {remoteAccessMsg}
                  </div>
                )}

                <div className="grid grid-cols-2 gap-3 text-sm">
                  <div className={`p-4 rounded-2xl border ${tileBg}`}>
                    <div className={`text-xs ${subCls}`}>SSH Status</div>
                    <div
                      data-testid="ssh-status-value"
                      className={`font-bold mt-1 ${
                        remoteAccess?.running ? "text-emerald-600 dark:text-emerald-400" : "text-rose-500"
                      }`}
                    >
                      {remoteAccess ? remoteAccess.status : "Checking..."}
                    </div>
                  </div>
                  <div className={`p-4 rounded-2xl border ${tileBg}`}>
                    <div className={`text-xs ${subCls}`}>LAN IP Address</div>
                    <div className="font-mono font-semibold mt-1">{remoteAccess?.lanIp || "Unavailable"}</div>
                  </div>
                  <div className={`p-4 rounded-2xl border ${tileBg}`}>
                    <div className={`text-xs ${subCls}`}>Hostname</div>
                    <div className="font-mono font-semibold mt-1">{remoteAccess?.hostname || "rltv-os"}</div>
                  </div>
                  <div className={`p-4 rounded-2xl border ${tileBg}`}>
                    <div className={`text-xs ${subCls}`}>SSH Port & Username</div>
                    <div className="font-mono font-semibold mt-1">
                      Port {remoteAccess?.port ?? 22} • {remoteAccess?.username || "rltv"}
                    </div>
                  </div>
                  <div className={`p-4 rounded-2xl border ${tileBg}`}>
                    <div className={`text-xs ${subCls}`}>Tailscale IP</div>
                    <div className="font-mono font-semibold mt-1">
                      {remoteAccess?.tailscaleIp || "Not connected"}
                    </div>
                  </div>
                  <div className={`p-4 rounded-2xl border ${tileBg}`}>
                    <div className={`text-xs ${subCls}`}>Security Policy</div>
                    <div className="font-semibold mt-1 text-xs">
                      Root login disabled • Pubkey auth enabled ({remoteAccess?.authorizedKeysCount ?? 0} keys)
                    </div>
                  </div>
                </div>

                <div className={`p-4 rounded-2xl border ${tileBg}`}>
                  <div className={`text-xs ${subCls}`}>SSH Connection Command</div>
                  <div data-testid="ssh-command-text" className="font-mono text-sm font-bold mt-1.5 select-text">
                    {remoteAccess?.sshCommand || "ssh rltv@rltv-os.local"}
                  </div>
                  {remoteAccess?.tailscaleCommand && (
                    <div className={`font-mono text-xs mt-1 ${subCls}`}>
                      Tailscale: {remoteAccess.tailscaleCommand}
                    </div>
                  )}
                </div>
              </div>
            )}

            {systemSubTab === "updates" && <SoftwareUpdates focusPrimary={onFocusUpdate}/>}
          </div>
        )}

        {category === "updates" && (
          <section data-testid="settings-panel-updates" className="animate-view-fade">
            <SoftwareUpdates focusPrimary={onFocusUpdate}/>
          </section>
        )}

        {(["applications", "streaming", "connectivity", "smarthome", "performance", "diagnostics"] as SettingsCategory[]).includes(category) && (
          <V11SettingsPanels
            panel={category}
            theme={theme}
            homeConfig={homeConfig}
            websites={websites}
            onSaveHomeConfig={onSaveHomeConfig}
            onLaunchApp={onLaunchApp}
            onOpenVoice={onOpenVoice}
            onRefreshWebsites={onRefreshWebsites}
            onOpenWebAppsTab={onOpenWebAppsTab}
            onToast={onToast}
          />
        )}
        </PanelBoundary>
      </section>
      <footer className="settings-legend">
        <kbd>↑ ↓</kbd> Browse <kbd>→</kbd> Open <kbd>OK</kbd> Select <kbd>Back</kbd> Return
      </footer>
    </div>
  );
};
