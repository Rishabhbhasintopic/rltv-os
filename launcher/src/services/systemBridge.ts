import { RemoteAction, RemoteKeyEventLog } from "../navigation/NavigationEngine";

export type UITheme = "light" | "dark";
export type ThemeMode = "manual" | "auto";
export type NightScheduleType = "custom" | "solar";

export interface NightScheduleInfo {
  isNight: boolean;
  resolvedTheme: UITheme;
  scheduleType: NightScheduleType;
  activeStart: string;
  activeEnd: string;
  sunriseTime: string;
  sunsetTime: string;
  currentTime: string;
}

export interface CECStatusReport {
  cecInstalled: boolean;
  adapterDetected: boolean;
  adapters: string[];
  daemonRunning: boolean;
  enabled: boolean;
  autoPowerOn: boolean;
  autoStandby: boolean;
  volumeControl: boolean;
  lastAction: string;
  lastTimestamp: string;
}

export interface BrightnessStatusReport {
  brightnessPercent: number;
  mode: "auto" | "software";
  ddcInstalled: boolean;
  hardwareSupported: boolean;
  displays: string[];
  activeBackend: "ddcutil" | "software";
}

export interface HardwareStatusReport {
  cec: CECStatusReport;
  brightness: BrightnessStatusReport;
  nightSchedule: NightScheduleInfo;
  themeMode: ThemeMode;
}

export interface RunningAppProcess {
  appId: string;
  name: string;
  pid: number;
  mode: string;
  startedAt: string;
  state: "running" | "suspended" | "foreground";
}

export interface AudioSinkItem {
  id: string;
  name: string;
  description: string;
  active: boolean;
  type: "hdmi" | "analog" | "usb" | "bluetooth" | "digital" | "other";
}


export interface CustomKeyBinding {
  key: string;
  label: string;
  task: string;
  taskLabel: string;
}

export interface RemoteTaskOption {
  task: string;
  label: string;
  group: "Apps" | "System";
}

export const CUSTOM_REMOTE_TASKS: RemoteTaskOption[] = [
  { task: "app:youtube", label: "Open YouTube", group: "Apps" },
  { task: "app:netflix", label: "Open Netflix", group: "Apps" },
  { task: "app:primevideo", label: "Open Prime Video", group: "Apps" },
  { task: "app:jiohotstar", label: "Open JioHotstar", group: "Apps" },
  { task: "app:spotify", label: "Open Spotify", group: "Apps" },
  { task: "app:kodi", label: "Open Kodi", group: "Apps" },
  { task: "app:plex", label: "Open Plex", group: "Apps" },
  { task: "app:mirror", label: "Open Screen Mirroring", group: "Apps" },
  { task: "app:jellyfin", label: "Open Jellyfin", group: "Apps" },
  { task: "app:browser", label: "Open Browser", group: "Apps" },
  { task: "system:home", label: "Go to Home Screen", group: "System" },
  { task: "system:settings", label: "Open Settings", group: "System" },
  { task: "system:toggle_theme", label: "Toggle Dark / Light Mode", group: "System" },
  { task: "system:brightness_up", label: "TV Brightness Up (+10%)", group: "System" },
  { task: "system:brightness_down", label: "TV Brightness Down (-10%)", group: "System" },
  { task: "system:cec_wake", label: "Wake TV & Switch Input (CEC)", group: "System" },
  { task: "system:cec_standby", label: "TV Standby (CEC)", group: "System" },
  { task: "system:next_audio_sink", label: "Switch Audio Output Source", group: "System" },
  { task: "system:vol_up", label: "Volume Up (+5%)", group: "System" },
  { task: "system:vol_down", label: "Volume Down (-5%)", group: "System" },
  { task: "system:mute", label: "Mute / Unmute Audio", group: "System" },
  { task: "system:osk", label: "Toggle On-Screen Keyboard", group: "System" },
  { task: "system:reboot", label: "Restart TV OS", group: "System" },
  { task: "system:tv_power_toggle", label: "Toggle TV power", group: "System" },
  { task: "system:tv_power_on", label: "Turn TV on", group: "System" },
  { task: "system:tv_power_off", label: "Turn TV off", group: "System" },
  { task: "system:shutdown", label: "Power Off TV OS", group: "System" }
];


export interface AuthAppDiagnostic {
  appId: string;
  slug: string;
  name: string;
  profileDir: string;
  profileExists: boolean;
  ownership: string;
  ownershipOk: boolean;
  lastBrowserShutdown: string | null;
  lastShutdownClean: boolean | null;
  lastProfileWrite: string | null;
  cookieDbExists: boolean;
  cookieDbAccessible: boolean;
  cookieDbStatus: string;
  indexedDbExists: boolean;
  indexedDbAccessible: boolean;
  localStorageExists: boolean;
  serviceWorkerExists: boolean;
  runningPids: number[];
  singletonLockPresent: boolean;
  processLockStatus: string;
  lastAuthError: string | null;
}

export interface RemoteAccessStatus {
  passwordMode?: "change" | "initial" | "unset" | "unavailable";
  installed: boolean;
  serviceName: string;
  status: "Running" | "Stopped";
  running: boolean;
  enabledAtBoot: boolean;
  lanIp: string;
  hostname: string;
  port: number;
  username: string;
  tailscaleIp: string | null;
  sshCommand: string;
  tailscaleCommand: string | null;
  rootLoginDisabled: boolean;
  pubkeyAuthEnabled: boolean;
  authorizedKeysCount: number;
}

export interface OTAHistoryItem {
  timestamp: string;
  action: string;
  channel: string;
  fromVersion?: string;
  toVersion?: string;
  status: string;
  message: string;
}

export type OTAStatusCode =
  | "idle"
  | "up_to_date"
  | "update_available"
  | "downloading"
  | "verifying"
  | "installing"
  | "restart_required"
  | "failed";

export type OTAChannel = "stable" | "beta" | "development";

export interface OTAStatusReport {
  status: OTAStatusCode;
  currentVersion: string;
  latestVersion: string | null;
  channel: OTAChannel;
  availableChannels: OTAChannel[];
  autoCheck: boolean;
  lastCheckedAt: string | null;
  serverStatus: "online" | "offline" | "unknown";
  serverUrl: string;
  updateAvailable: boolean;
  releaseName: string;
  releaseDate: string;
  releaseNotes: string;
  mandatory?: boolean;
  rebootRequired: boolean;
  downloaded: boolean;
  downloadProgress: number;
  downloadedBytes?: number;
  totalBytes?: number;
  installProgress: number;
  lastError: string | null;
  pendingRebootVersion?: string | null;
  rollbackVersions?: string[];
  history: OTAHistoryItem[];
}

export interface AuthDiagnosticsReport {
  ok: boolean;
  checkedAt: string;
  profilesRoot: string;
  lastGlobalShutdown: string | null;
  lastGlobalShutdownClean: boolean | null;
  clock: {
    utcTime: string;
    ntpSynchronized: boolean | null;
  };
  apps: AuthAppDiagnostic[];
}

export interface VolumeOsdPayload {
  volumePercent: number;
  muted: boolean;
  activeAudioSink?: string;
  theme?: UITheme;
}

export interface SystemTelemetry {
  cpuPercent: number;
  ramUsedMb: number;
  ramTotalMb: number;
  diskUsedGb: number;
  diskTotalGb: number;
  cpuTempC: number | null;
  wifiConnected: boolean;
  wifiSsid: string;
  ethernetConnected: boolean;
  ipAddress: string;
  dnsServer: string;
  gpuModel: string;
  volumePercent: number;
  muted: boolean;
  activeAudioSink: string;
  audioSinks: AudioSinkItem[];
  theme: UITheme;
  wallpaperLight?: string;
  wallpaperDark?: string;
  navigationSounds?: boolean;
  screensaverEnabled?: boolean;
  screensaverTimeoutSeconds?: number;
  themeMode?: ThemeMode;
  nightScheduleType?: NightScheduleType;
  nightStartTime?: string;
  nightEndTime?: string;
  brightnessPercent?: number;
  brightnessMode?: "auto" | "software";
  cecEnabled?: boolean;
  cecAutoPowerOn?: boolean;
  cecAutoStandby?: boolean;
  cecVolumeControl?: boolean;
  uptimeSeconds: number;
  detectedRemotes: string[];
}

export interface WifiNetworkItem {
  ssid: string;
  signal: number;
  security: string;
  connected: boolean;
}

export const EMPTY_TELEMETRY: SystemTelemetry = {
  cpuPercent: 0,
  ramUsedMb: 0,
  ramTotalMb: 0,
  diskUsedGb: 0,
  diskTotalGb: 0,
  cpuTempC: null,
  wifiConnected: false,
  wifiSsid: "",
  ethernetConnected: false,
  ipAddress: "",
  dnsServer: "",
  gpuModel: "",
  volumePercent: 80,
  muted: false,
  activeAudioSink: "",
  audioSinks: [],
  theme: "light",
  uptimeSeconds: 0,
  detectedRemotes: []
};

type RemoteListener = (action: RemoteAction, rawEvent?: Partial<RemoteKeyEventLog>) => void;
type ExternalOskListener = (payload: {
  visible: boolean;
  label?: string;
  fieldType?: string;
  initialValue?: string;
  targetApp?: string;
}) => void;
type VolumeOsdListener = (payload: VolumeOsdPayload) => void;
type ThemeListener = (theme: UITheme) => void;
type BindingsListener = (bindings: Record<string, CustomKeyBinding>) => void;

const isJsdom = () =>
  typeof navigator !== "undefined" && navigator.userAgent.includes("jsdom");

class RLTVSystemBridge {
  private ws: WebSocket | null = null;
  private remoteListeners: Set<RemoteListener> = new Set();
  private oskListeners: Set<ExternalOskListener> = new Set();
  private volumeOsdListeners: Set<VolumeOsdListener> = new Set();
  private themeListeners: Set<ThemeListener> = new Set();
  private bindingsListeners: Set<BindingsListener> = new Set();
  private rawListeners: Set<(msg: any) => void> = new Set();
  private backendBaseUrl = "http://127.0.0.1:8765";

  public get launcherConnected() {
    return this.ws?.readyState === 1;
  }

  private localKeyboard = false;

  public setLocalKeyboard(active: boolean): void {
    this.localKeyboard = active;
    if (this.ws?.readyState === 1) {
      this.ws.send(JSON.stringify({type: "LOCAL_KEYBOARD", active}));
    }
  }

  public connectWebSocket(): void {
    if (typeof window === "undefined" || typeof WebSocket === "undefined" || isJsdom()) return;
    try {
      if (this.ws && (this.ws.readyState === WebSocket.CONNECTING || this.ws.readyState === WebSocket.OPEN)) return;
      this.ws = new WebSocket("ws://127.0.0.1:8765/ws");
      this.ws.onopen = () => {
        if (this.localKeyboard) this.setLocalKeyboard(true);
        this.rawListeners.forEach(cb => cb({type:"LAUNCHER_SOCKET", online:true}));
      };
      this.ws.onmessage = (event) => {
        try {
          const msg = JSON.parse(event.data);
          this.rawListeners.forEach((cb) => cb(msg));
          if (msg.type === "REMOTE_KEY" && msg.action) {
            this.remoteListeners.forEach((cb) => cb(msg.action, msg));
          } else if (msg.type === "OSK_REQUEST") {
            this.oskListeners.forEach((cb) => cb(msg));
          } else if (msg.type === "VOLUME_OSD" && typeof msg.volumePercent === "number") {
            this.volumeOsdListeners.forEach((cb) =>
              cb({
                volumePercent: msg.volumePercent,
                muted: Boolean(msg.muted),
                activeAudioSink: msg.activeAudioSink || "",
                theme: msg.theme === "dark" ? "dark" : "light"
              })
            );
          } else if (msg.type === "THEME_CHANGE" && (msg.theme === "dark" || msg.theme === "light")) {
            this.themeListeners.forEach((cb) => cb(msg.theme));
          } else if (msg.type === "BINDINGS_UPDATED" && msg.bindings) {
            this.bindingsListeners.forEach((cb) => cb(msg.bindings));
          }
        } catch {
          // ignore
        }
      };
      this.ws.onclose = () => {
        this.rawListeners.forEach(cb => cb({type:"LAUNCHER_SOCKET", online:false}));
        setTimeout(() => this.connectWebSocket(), 4000);
      };
    } catch {
      // ignore
    }
  }

  public onRemoteAction(cb: RemoteListener): () => void {
    this.remoteListeners.add(cb);
    return () => this.remoteListeners.delete(cb);
  }

  public onExternalOskRequest(cb: ExternalOskListener): () => void {
    this.oskListeners.add(cb);
    return () => this.oskListeners.delete(cb);
  }

  public onVolumeOsd(cb: VolumeOsdListener): () => void {
    this.volumeOsdListeners.add(cb);
    return () => this.volumeOsdListeners.delete(cb);
  }

  public onRawMessage(cb: (msg: any) => void): () => void {
    this.rawListeners.add(cb);
    return () => this.rawListeners.delete(cb);
  }

  public onThemeChange(cb: ThemeListener): () => void {
    this.themeListeners.add(cb);
    return () => this.themeListeners.delete(cb);
  }

  public onBindingsUpdated(cb: BindingsListener): () => void {
    this.bindingsListeners.add(cb);
    return () => this.bindingsListeners.delete(cb);
  }

  public async fetchTelemetry(): Promise<SystemTelemetry> {
    if (typeof fetch === "undefined" || isJsdom()) return EMPTY_TELEMETRY;
    try {
      const res = await fetch(`${this.backendBaseUrl}/api/telemetry`, { signal: AbortSignal.timeout(2500) });
      if (res.ok) {
        return { ...EMPTY_TELEMETRY, ...(await res.json()) };
      }
    } catch {
      // Preserve the selected theme and audio state while the service reconnects.
    }
    throw new Error("Telemetry unavailable");
  }

  public async scanWifi(): Promise<WifiNetworkItem[]> {
    if (typeof fetch === "undefined" || isJsdom()) return [];
    try {
      const res = await fetch(`${this.backendBaseUrl}/api/wifi/scan`, { signal: AbortSignal.timeout(8000) });
      if (res.ok) {
        const data = await res.json();
        return Array.isArray(data.networks) ? data.networks : [];
      }
    } catch {
      // ignore
    }
    return [];
  }

  public async connectWifi(ssid: string, password?: string): Promise<{ ok: boolean; message: string }> {
    if (typeof fetch === "undefined" || isJsdom()) {
      return { ok: true, message: `Connected to ${ssid}` };
    }
    try {
      const res = await fetch(`${this.backendBaseUrl}/api/wifi/connect`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ssid, password: password || "" }),
        signal: AbortSignal.timeout(15000)
      });
      if (res.ok) return await res.json();
    } catch {
      // ignore
    }
    return { ok: false, message: "Could not reach NetworkManager backend." };
  }

  public async setAudioVolume(opts: {
    volume?: number;
    muted?: boolean;
    delta?: number;
    toggleMute?: boolean;
  }): Promise<VolumeOsdPayload | null> {
    if (typeof fetch === "undefined" || isJsdom()) {
      const vol = typeof opts.volume === "number" ? Math.max(0, Math.min(100, opts.volume)) : 80;
      return { volumePercent: vol, muted: Boolean(opts.muted), activeAudioSink: "" };
    }
    try {
      const res = await fetch(`${this.backendBaseUrl}/api/audio/volume`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(opts),
        signal: AbortSignal.timeout(2000)
      });
      if (res.ok) return await res.json();
    } catch {
      // ignore
    }
    return null;
  }

  public async fetchAudioSinks(): Promise<{ sinks: AudioSinkItem[]; activeAudioSink: string }> {
    if (typeof fetch === "undefined" || isJsdom()) {
      return { sinks: [], activeAudioSink: "" };
    }
    try {
      const res = await fetch(`${this.backendBaseUrl}/api/audio/sinks`, { signal: AbortSignal.timeout(3000) });
      if (res.ok) {
        const data = await res.json();
        return {
          sinks: Array.isArray(data.sinks) ? data.sinks : [],
          activeAudioSink: data.activeAudioSink || ""
        };
      }
    } catch {
      // ignore
    }
    return { sinks: [], activeAudioSink: "" };
  }

  public async selectAudioSink(sinkId: string): Promise<{
    ok: boolean;
    activeSink?: string;
    sinks?: AudioSinkItem[];
    message?: string;
  }> {
    if (typeof fetch === "undefined" || isJsdom()) {
      return { ok: true, activeSink: sinkId, sinks: [], message: `Switched to ${sinkId}` };
    }
    try {
      const res = await fetch(`${this.backendBaseUrl}/api/audio/sink`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sinkId }),
        signal: AbortSignal.timeout(10000)
      });
      if (res.ok) return await res.json();
    } catch {
      // ignore
    }
    return { ok: false, message: "Could not switch audio output." };
  }


  public async fetchRemoteBindings(): Promise<Record<string, CustomKeyBinding>> {
    if (typeof fetch === "undefined" || isJsdom()) return {};
    try {
      const res = await fetch(`${this.backendBaseUrl}/api/remote/bindings`, { signal: AbortSignal.timeout(2000) });
      if (res.ok) {
        const data = await res.json();
        return data.bindings && typeof data.bindings === "object" ? data.bindings : {};
      }
    } catch {
      // ignore
    }
    return {};
  }

  public async saveRemoteBinding(binding: CustomKeyBinding): Promise<Record<string, CustomKeyBinding> | null> {
    if (typeof fetch === "undefined" || isJsdom()) {
      return { [binding.key]: binding };
    }
    try {
      const res = await fetch(`${this.backendBaseUrl}/api/remote/bindings`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(binding),
        signal: AbortSignal.timeout(2000)
      });
      if (res.ok) {
        const data = await res.json();
        return data.bindings || null;
      }
    } catch {
      // ignore
    }
    return null;
  }

  public async deleteRemoteBinding(deleteKey: string): Promise<Record<string, CustomKeyBinding> | null> {
    if (typeof fetch === "undefined" || isJsdom()) {
      return {};
    }
    try {
      const res = await fetch(`${this.backendBaseUrl}/api/remote/bindings`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ deleteKey }),
        signal: AbortSignal.timeout(2000)
      });
      if (res.ok) {
        const data = await res.json();
        return data.bindings || null;
      }
    } catch {
      // ignore
    }
    return null;
  }

  public async executeRemoteTask(task: string): Promise<{ ok: boolean; navigateUrl?: string; message?: string; activeSink?: string }> {
    if (typeof fetch === "undefined" || isJsdom()) return { ok: true };
    try {
      const res = await fetch(`${this.backendBaseUrl}/api/remote/execute`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ task }),
        signal: AbortSignal.timeout(2500)
      });
      if (res.ok) return await res.json();
    } catch {
      // ignore
    }
    return { ok: false };
  }

  public async setTheme(theme: UITheme): Promise<void> {
    await this.updateDisplaySettings({ theme });
  }

  public async updateDisplaySettings(payload: {
    theme?: UITheme;
    themeMode?: ThemeMode;
    nightScheduleType?: NightScheduleType;
    nightStartTime?: string;
    nightEndTime?: string;
    wallpaperLight?: string;
    wallpaperDark?: string;
    navigationSounds?: boolean;
    screensaverEnabled?: boolean;
    screensaverTimeoutSeconds?: number;
    brightnessPercent?: number;
    brightnessMode?: "auto" | "software";
  }): Promise<Record<string, unknown> | null> {
    if (typeof fetch === "undefined" || isJsdom()) return null;
    try {
      const res = await fetch(`${this.backendBaseUrl}/api/settings`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(2000)
      });
      if (res.ok) return await res.json();
    } catch {
      // ignore
    }
    return null;
  }

  public async fetchHardwareStatus(): Promise<HardwareStatusReport | null> {
    if (typeof fetch === "undefined" || isJsdom()) return null;
    try {
      const res = await fetch(`${this.backendBaseUrl}/api/hardware/status`, {
        signal: AbortSignal.timeout(12000)
      });
      if (res.ok) {
        const status = await res.json();
        const cec = status?.cec;
        if (Array.isArray(cec?.adapters) && ["enabled", "autoPowerOn", "autoStandby", "volumeControl"]
          .every(k => typeof cec[k] === "boolean")) return status;
      }
    } catch {
      // A slow or unavailable adapter must not take the display panel down.
    }
    return null;
  }

  public async updateHardwareCec(payload: {
    cecEnabled?: boolean;
    cecAutoPowerOn?: boolean;
    cecAutoStandby?: boolean;
    cecVolumeControl?: boolean;
    action?: "wake" | "active_source" | "standby" | "vol_up" | "vol_down" | "mute";
  }): Promise<{ ok: boolean; cec?: CECStatusReport; command?: { ok: boolean; message?: string } }> {
    if (typeof fetch === "undefined" || isJsdom()) return { ok: true };
    try {
      const res = await fetch(`${this.backendBaseUrl}/api/hardware/cec`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(18000)
      });
      if (res.ok) return await res.json();
    } catch {
      // ignore
    }
    return { ok: false };
  }

  public async setHardwareBrightness(payload: {
    brightnessPercent?: number;
    delta?: number;
    mode?: "auto" | "software";
  }): Promise<{ ok: boolean; brightnessPercent?: number; activeBackend?: "ddcutil" | "software" }> {
    if (typeof fetch === "undefined" || isJsdom()) {
      return { ok: true, brightnessPercent: payload.brightnessPercent, activeBackend: "software" };
    }
    try {
      const res = await fetch(`${this.backendBaseUrl}/api/hardware/brightness`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(10000)
      });
      if (res.ok) return await res.json();
    } catch {
      // ignore
    }
    return { ok: false };
  }


  public async fetchAuthDiagnostics(): Promise<AuthDiagnosticsReport | null> {
    if (typeof fetch === "undefined" || isJsdom()) return null;
    try {
      const res = await fetch(`${this.backendBaseUrl}/api/auth/diagnostics`, { signal: AbortSignal.timeout(4000) });
      if (res.ok) return await res.json();
    } catch {
      // ignore
    }
    return null;
  }

  public async repairProfilePermissions(): Promise<{
    ok: boolean;
    message?: string;
    diagnostics?: AuthDiagnosticsReport;
  }> {
    if (typeof fetch === "undefined" || isJsdom()) {
      return { ok: true, message: "Verified & repaired permissions (no authentication data cleared)." };
    }
    try {
      const res = await fetch(`${this.backendBaseUrl}/api/auth/repair-permissions`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: "{}",
        signal: AbortSignal.timeout(5000)
      });
      if (res.ok) return await res.json();
    } catch {
      // ignore
    }
    return { ok: false, message: "Could not reach backend to repair profile permissions." };
  }

  public async restartAuthApp(appId: string): Promise<{ ok: boolean; message?: string }> {
    if (typeof fetch === "undefined" || isJsdom()) {
      return { ok: true, message: `Gracefully restarted ${appId}.` };
    }
    try {
      const res = await fetch(`${this.backendBaseUrl}/api/auth/restart-app`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ appId }),
        signal: AbortSignal.timeout(12000)
      });
      if (res.ok) return await res.json();
    } catch {
      // ignore
    }
    return { ok: false, message: `Could not restart ${appId}.` };
  }

  public async fetchAuthLogs(): Promise<{ ok: boolean; logPath?: string; lines: string[] }> {
    if (typeof fetch === "undefined" || isJsdom()) {
      return { ok: true, logPath: "/var/lib/rltv/auth-diagnostics.log", lines: [] };
    }
    try {
      const res = await fetch(`${this.backendBaseUrl}/api/auth/logs`, { signal: AbortSignal.timeout(3000) });
      if (res.ok) return await res.json();
    } catch {
      // ignore
    }
    return { ok: false, lines: ["Unable to load troubleshooting logs."] };
  }

  public async fetchRemoteAccessStatus(): Promise<RemoteAccessStatus | null> {
    if (typeof fetch === "undefined" || isJsdom()) {
      return {
        installed: true,
        serviceName: "ssh",
        status: "Running",
        running: true,
        enabledAtBoot: true,
        lanIp: "192.168.1.150",
        hostname: "rltv-os",
        port: 22,
        username: "rltv",
        tailscaleIp: null,
        sshCommand: "ssh rltv@192.168.1.150",
        tailscaleCommand: null,
        rootLoginDisabled: true,
        pubkeyAuthEnabled: true,
        authorizedKeysCount: 0
      };
    }
    try {
      const res = await fetch(`${this.backendBaseUrl}/api/remote-access/status`, {
        signal: AbortSignal.timeout(3000)
      });
      if (res.ok) return (await res.json()) as RemoteAccessStatus;
    } catch {
      // ignore
    }
    return null;
  }

  public async changeSshPassword(current: string, password: string, confirm: string) {
    try {
      const res = await fetch(`${this.backendBaseUrl}/api/remote-access/password`, {
        method: "POST", cache: "no-store", credentials: "omit", redirect: "error",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ current, password, confirm }),
        signal: AbortSignal.timeout(15000)
      });
      return await res.json() as {ok: boolean; message: string};
    } catch {
      return {ok: false, message: "Could not confirm the change. Check Remote Access."};
    }
  }

  public async controlRemoteAccess(
    action: "enable" | "disable" | "restart"
  ): Promise<{ ok: boolean; message: string; remoteAccess?: RemoteAccessStatus }> {
    if (typeof fetch === "undefined" || isJsdom()) {
      return { ok: true, message: `SSH ${action} completed.` };
    }
    try {
      const res = await fetch(`${this.backendBaseUrl}/api/remote-access/control`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action }),
        signal: AbortSignal.timeout(10000)
      });
      if (res.ok) return await res.json();
    } catch {
      // ignore
    }
    return { ok: false, message: `Failed to ${action} SSH service.` };
  }

  public async fetchOtaStatus(): Promise<OTAStatusReport | null> {
    if (typeof fetch === "undefined" || isJsdom()) {
      return {
        status: "up_to_date",
        currentVersion: "1.0.0",
        latestVersion: "1.0.0",
        channel: "stable",
        availableChannels: ["stable", "beta", "development"],
        autoCheck: true,
        lastCheckedAt: null,
        serverStatus: "unknown",
        serverUrl: "https://rltvota.rishabhslab.in",
        updateAvailable: false,
        releaseName: "",
        releaseDate: "",
        releaseNotes: "",
        rebootRequired: false,
        downloaded: false,
        downloadProgress: 0,
        installProgress: 0,
        lastError: null,
        history: []
      };
    }
    try {
      const res = await fetch(`${this.backendBaseUrl}/api/ota/status`, {
        signal: AbortSignal.timeout(3500)
      });
      if (res.ok) return (await res.json()) as OTAStatusReport;
    } catch {
      // ignore
    }
    return null;
  }

  public async checkOtaUpdates(): Promise<{ ok: boolean; message?: string; ota?: OTAStatusReport }> {
    if (typeof fetch === "undefined" || isJsdom()) {
      return { ok: true, message: "System is up to date." };
    }
    try {
      const res = await fetch(`${this.backendBaseUrl}/api/ota/check`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
        signal: AbortSignal.timeout(20000)
      });
      return await res.json();
    } catch {
      return { ok: false, message: "Could not reach OTA update service." };
    }
  }

  public async downloadOtaUpdate(): Promise<{ ok: boolean; message?: string; ota?: OTAStatusReport }> {
    if (typeof fetch === "undefined" || isJsdom()) {
      return { ok: true, message: "Download started." };
    }
    try {
      const res = await fetch(`${this.backendBaseUrl}/api/ota/download`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
        signal: AbortSignal.timeout(600000)
      });
      return await res.json();
    } catch {
      return { ok: false, message: "Download request interrupted (can resume)." };
    }
  }

  public async installOtaUpdate(): Promise<{ ok: boolean; message?: string; rebootRequired?: boolean; ota?: OTAStatusReport }> {
    if (typeof fetch === "undefined" || isJsdom()) {
      return { ok: true, message: "Update installed." };
    }
    try {
      const res = await fetch(`${this.backendBaseUrl}/api/ota/install`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
        signal: AbortSignal.timeout(300000)
      });
      return await res.json();
    } catch {
      return { ok: false, message: "Installation failed." };
    }
  }

  public async rollbackOta(version: string): Promise<{ ok: boolean; message?: string; ota?: OTAStatusReport }> {
    try {
      const response = await fetch(this.backendBaseUrl + "/api/ota/rollback", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ version }), signal: AbortSignal.timeout(185000)
      });
      const result = await response.json();
      return { ...result, ok: response.ok && result.ok === true };
    } catch {
      return { ok: false, message: "Could not confirm the rollback. Check update status before retrying." };
    }
  }

  public async updateOtaConfig(payload: { channel?: OTAChannel; autoCheck?: boolean }): Promise<{ ok: boolean; message?: string; ota?: OTAStatusReport }> {
    if (typeof fetch === "undefined" || isJsdom()) {
      return { ok: true };
    }
    try {
      const res = await fetch(`${this.backendBaseUrl}/api/ota/config`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(5000)
      });
      return await res.json();
    } catch {
      return { ok: false, message: "Failed to save OTA configuration." };
    }
  }

  public async powerAction(action: "reboot" | "shutdown"): Promise<void> {
    await this.sendPowerRequest(action);
  }

  public restartAfterUpdate(): Promise<boolean> {
    return this.sendPowerRequest("reboot");
  }

  private async sendPowerRequest(action: "reboot" | "shutdown"): Promise<boolean> {
    if (typeof fetch === "undefined" || isJsdom()) return false;
    try {
      const response = await fetch(`${this.backendBaseUrl}/api/power`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action }),
        signal: AbortSignal.timeout(2000)
      });
      return response.ok && !!(await response.json()).ok;
    } catch {
      return false;
    }
  }

  public async launchApp(
    appId: string,
    spawnRealProcess = true,
    search = ""
  ): Promise<{ ok: boolean; pid?: number; supervised?: boolean; navigateUrl?: string; message?: string }> {
    if (typeof fetch === "undefined" || isJsdom()) return { ok: true };
    try {
      const res = await fetch(`${this.backendBaseUrl}/api/apps/launch`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ appId, spawnRealProcess, search }),
        signal: AbortSignal.timeout(12000)
      });
      const result = await res.json();
      if (res.ok && result.ok !== false) return result;
      return { ok: false, message: result.message || result.error || "App unavailable" };
    } catch {
      return { ok: false, message: "The TV service did not respond. Try again." };
    }
  }

  public async commitExternalOskText(text: string, submit: boolean): Promise<void> {
    if (typeof fetch === "undefined" || isJsdom()) return;
    try {
      await fetch(`${this.backendBaseUrl}/api/osk/commit`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text, submit, injectUinput: true })
      });
    } catch {
      // ignore
    }
  }
}

export const systemBridge = new RLTVSystemBridge();
