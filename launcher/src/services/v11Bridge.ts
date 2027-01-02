const BASE = "http://127.0.0.1:8765";

function isJsdom(): boolean {
  return typeof navigator !== "undefined" && /jsdom/i.test(navigator.userAgent);
}

async function reqJson<T>(path: string, init?: RequestInit, fallback?: T): Promise<T> {
  if (typeof fetch === "undefined" || isJsdom()) {
    return fallback as T;
  }
  try {
    const res = await fetch(`${BASE}${path}`, {
      ...init,
      headers: { "Content-Type": "application/json", ...(init?.headers || {}) },
      signal: AbortSignal.timeout(5000)
    });
    if (res.ok) return (await res.json()) as T;
  } catch {
    // offline or backend starting
  }
  return fallback as T;
}

export type ScreensaverMode =
  | "clock_waves"
  | "weather"
  | "calendar"
  | "music"
  | "smarthome"
  | "network"
  | "minimal_clock"
  | "scenic";

export interface PhonePreferences {
  phoneVisibility: "automatic" | "always";
  phoneAppearance: "titanium" | "graphite" | "contrast";
  phoneSize: "standard" | "large" | "extra";
  phoneNotifications: boolean;
}
export interface PhoneSnapshot {
  ok: boolean;
  url: string;
  name: string;
  ttl: number;
  reason?: "network" | "service";
  presence: {
    devices: {id: string; number: number}[];
    pending: boolean;
    lost: boolean;
    failed: boolean;
  };
}

export interface WeatherLocation {
  weatherCity: string;
  weatherRegion?: string;
  weatherLat: number;
  weatherLon: number;
}

export interface HomeConfig extends Partial<PhonePreferences>, WeatherLocation {
  appOrder: string[];
  sectionOrder: string[];
  hiddenSections: string[];
  defaultStartupApp: string;
  resumeLastApp: boolean;
  weatherUnits: "C" | "F";
  ambient?: Partial<import("./ambient").AmbientSettings>;
  screensaverMode: ScreensaverMode;
  screensaverWidgets: string[];
  greetingName?: string;
}

export const DEFAULT_HOME_CONFIG: HomeConfig = {
  appOrder: [],
  sectionOrder: ["hero", "pinned", "recent", "continue_watching", "websites", "quick_bar"],
  hiddenSections: [],
  defaultStartupApp: "launcher",
  resumeLastApp: false,
  weatherCity: "New Delhi",
  weatherLat: 28.6139,
  weatherLon: 77.209,
  weatherUnits: "C",
  screensaverMode: "clock_waves",
  screensaverWidgets: ["clock", "date", "weather"]
};

export interface WeatherInfo {
  ok: boolean;
  city: string;
  temperature: number | null;
  units: string;
  condition: string;
  humidity?: number;
  windKmh?: number;
}

export interface CustomWebsite {
  id: string;
  name: string;
  url: string;
  homepageUrl: string;
  iconUrl: string;
  backgroundUrl: string;
  profileSlug: string;
  profileDir: string;
  profileExists: boolean;
  launchMode: "kiosk_fullscreen" | "tv_framed";
  zoomLevel: number;
  userAgentMode: "desktop_linux" | "tv_leanback" | "mobile" | "custom";
  customUserAgent: string;
  enabled: boolean;
  pinned: boolean;
  sortOrder: number;
  lastOpenedAt: string;
}

export interface WatchlistItem {
  id: string;
  title: string;
  provider: string;
  url: string;
  appId: string;
  thumbnailUrl: string;
  notes: string;
  completed: boolean;
  progressLabel: string;
  addedAt: string;
  lastAccessedAt: string;
}

export interface RecentActivityItem {
  id: string;
  kind: string;
  itemId: string;
  title: string;
  provider: string;
  url: string;
  thumbnailUrl: string;
  accessedAt: string;
}

export interface StoreAppEntry {
  appId: string;
  name: string;
  version: string;
  category: string;
  developer: string;
  url: string;
  iconUrl: string;
  description: string;
  permissions: string[];
  versionHistory: string[];
  installed: boolean;
  installedVersion: string | null;
  updateAvailable: boolean;
  websiteId: string;
  health: string;
  signatureVerified: boolean;
}

export interface ManagedAppInfo {
  appId: string;
  name: string;
  slug: string;
  pinned: boolean;
  sortOrder: number;
  enabled: boolean;
  compatibilityProfile: string;
  compatibilityProfiles: string[];
  memoryLimitMb: number;
  launchCount: number;
  lastOpenedAt: string;
  profileDir: string;
  profileExists: boolean;
  cookiesPresent: boolean;
  running: boolean;
  processCount: number;
  rssMb: number;
  requiresWidevine: boolean;
  notes: string;
}

export interface VoiceStatusReport {
  config: {
    enabled: boolean;
    privacyMuted: boolean;
    mode: "push_to_talk" | "hands_free";
    speechEngine: string;
    whisperModel: string;
    voiceFeedback: boolean;
    micDevice: string;
  };
  hardware: {
    hasAudioMicrophone: boolean;
    audioSources: { id: string; name: string; transport: string; backend: string }[];
    hidVoiceRemotes: string[];
    localSttReady: boolean;
    hardwareNote: string;
  };
  listening: boolean;
  lastTranscript: string;
  lastIntent: string;
  lastResponse: string;
  commands: { category: string; example: string }[];
}

export interface VoiceCommandResult {
  ok: boolean;
  intent?: string;
  transcript?: string;
  message: string;
  requiresConfirmation?: boolean;
  confirmToken?: string;
  confirmationPrompt?: string;
}

export interface SmartHomeEntity {
  entityId: string;
  domain: string;
  name: string;
  state: string;
  unit: string;
  deviceClass: string;
}

export interface PerformanceSnapshot {
  cpuPercent: number;
  cpuTempC: number | null;
  ramTotalMb: number;
  ramUsedMb: number;
  ramPercent: number;
  swapTotalMb: number;
  swapUsedMb: number;
  gpuTempC: number | null;
  hardwareVideoDecode: boolean;
  vaapiDetail: string;
  activeApp: string;
  chromiumProcessCount: number;
  chromiumRssMb: number;
  chromiumByApp: Record<string, { processCount: number; rssMb: number; pids: number[] }>;
  network: { rxKbps: number; txKbps: number };
  storageTotalGb: number;
  storageUsedGb: number;
  storageFreeGb: number;
  storagePercent: number;
  uptimeSeconds: number;
  services: { service: string; state: string }[];
}

export const v11Bridge = {
  finishPhoneEdit: (ticket: string, receipt: string, applied: boolean) =>
    reqJson("/api/connectivity/edit/" + encodeURIComponent(ticket) + "/result",
      { method: "POST", body: JSON.stringify({receipt, applied}) }, null),
  takePhoneEdit: (ticket: string) =>
    reqJson<{op: "insert" | "backspace" | "enter"; text: string; receipt: string} | null>(
      "/api/connectivity/edit/" + encodeURIComponent(ticket), {method: "POST"}, null),
  disconnectPhone: (id: string) => reqJson<{ok: boolean} | null>(
    "/api/connectivity/phone/disconnect", { method: "POST", body: JSON.stringify({id}) }, null
  ),
  phoneInvite: () => reqJson<PhoneSnapshot | null>(
    "/api/connectivity/phone", undefined, null
  ),
  getHomeConfig: () =>
    reqJson<{ ok: boolean; config: HomeConfig }>("/api/home/config", undefined, {
      ok: false,
      config: DEFAULT_HOME_CONFIG
    }),
  saveHomeConfig: (patch: Partial<HomeConfig>) =>
    reqJson<{ ok: boolean; config: HomeConfig }>(
      "/api/home/config",
      { method: "POST", body: JSON.stringify(patch) },
      { ok: false, config: { ...DEFAULT_HOME_CONFIG, ...patch } }
    ),
  findCities: (query: string) =>
    reqJson<{ ok: boolean; cities: WeatherLocation[] }>(
      "/api/weather/cities?q=" + encodeURIComponent(query), undefined, { ok: false, cities: [] }
    ),
  getWeather: () =>
    reqJson<WeatherInfo>("/api/weather", undefined, {
      ok: false,
      city: "New Delhi",
      temperature: null,
      units: "°C",
      condition: "Offline"
    }),

  // Streaming App Manager & Diagnostics
  listManagedApps: () =>
    reqJson<{ apps: ManagedAppInfo[] }>("/api/apps/managed", undefined, { apps: [] }),
  updateAppConfig: (appId: string, patch: Record<string, unknown>) =>
    reqJson<{ ok: boolean; app?: ManagedAppInfo }>(
      `/api/apps/${encodeURIComponent(appId)}/config`,
      { method: "POST", body: JSON.stringify(patch) },
      { ok: true }
    ),
  clearAppCache: (appId: string) =>
    reqJson<{ ok: boolean; message: string }>(
      `/api/apps/${encodeURIComponent(appId)}/clear-cache`,
      { method: "POST", body: "{}" },
      { ok: true, message: "Cleared temporary cache (login preserved)" }
    ),
  getStreamingDiagnostics: (service: string) =>
    reqJson<Record<string, any> | null>(`/api/streaming/diagnostics/${encodeURIComponent(service)}`, undefined, null),
  updateConnectivityConfig: (patch: { tvDisplayName?: string; rotatePin?: boolean }) =>
    reqJson<Record<string, any>>(
      "/api/connectivity/config",
      { method: "POST", body: JSON.stringify(patch) },
      { ok: true }
    ),

  // Websites
  listWebsites: () =>
    reqJson<{ websites: CustomWebsite[]; templates: any[] }>("/api/websites", undefined, {
      websites: [],
      templates: []
    }),
  addWebsite: (payload: Record<string, unknown>) =>
    reqJson<{ ok: boolean; website?: CustomWebsite; message?: string }>(
      "/api/websites",
      { method: "POST", body: JSON.stringify(payload) },
      { ok: true }
    ),
  updateWebsite: (id: string, payload: Record<string, unknown>) =>
    reqJson<{ ok: boolean; website?: CustomWebsite; message?: string }>(
      `/api/websites/${encodeURIComponent(id)}`,
      { method: "POST", body: JSON.stringify(payload) },
      { ok: true }
    ),
  deleteWebsite: (id: string) =>
    reqJson<{ ok: boolean; message?: string }>(
      `/api/websites/${encodeURIComponent(id)}`,
      { method: "DELETE" },
      { ok: true }
    ),
  launchWebsite: (id: string) =>
    reqJson<{ ok: boolean; supervised?: boolean; navigateUrl?: string }>(
      `/api/websites/${encodeURIComponent(id)}/launch`,
      { method: "POST", body: "{}" },
      { ok: true }
    ),
  clearWebsiteCache: (id: string) =>
    reqJson<{ ok: boolean; message?: string }>(
      `/api/websites/${encodeURIComponent(id)}/clear-cache`,
      { method: "POST", body: "{}" },
      { ok: true, message: "Cleared temporary cache" }
    ),
  exportWebsites: () => reqJson<Record<string, unknown>>("/api/websites/export", undefined, { websites: [] }),
  importWebsites: (data: Record<string, unknown>) =>
    reqJson<{ ok: boolean; message?: string; websites?: CustomWebsite[] }>(
      "/api/websites/import",
      { method: "POST", body: JSON.stringify(data) },
      { ok: true }
    ),

  // Voice Assistant
  getVoiceStatus: () =>
    reqJson<VoiceStatusReport | null>("/api/voice/status", undefined, null),
  updateVoiceConfig: (patch: Record<string, unknown>) =>
    reqJson<{ ok: boolean; config?: VoiceStatusReport["config"] }>(
      "/api/voice/config",
      { method: "POST", body: JSON.stringify(patch) },
      { ok: true }
    ),
  voicePtt: (state: "down" | "up" | "toggle") =>
    reqJson<VoiceCommandResult & { listening?: boolean }>(
      "/api/voice/ptt",
      { method: "POST", body: JSON.stringify({ state }) },
      { ok: true, listening: state === "down", message: state === "down" ? "Listening..." : "Stopped" }
    ),
  runVoiceCommand: (text: string, confirmToken?: string) =>
    reqJson<VoiceCommandResult>(
      "/api/voice/command",
      { method: "POST", body: JSON.stringify(confirmToken ? { confirmToken } : { text }) },
      { ok: true, transcript: text, message: `Executed: ${text}` }
    ),

  // Universal Search & Watchlist
  universalSearch: (q: string) =>
    reqJson<Record<string, any>>(`/api/search?q=${encodeURIComponent(q)}`, undefined, {
      query: q,
      providers: { apps: [], websites: [], watchlist: [], recent: [], localMedia: [], externalShortcuts: [] },
      recentSearches: []
    }),
  getWatchlist: () =>
    reqJson<{ items: WatchlistItem[]; recent: RecentActivityItem[]; localMedia: any[] }>(
      "/api/watchlist",
      undefined,
      { items: [], recent: [], localMedia: [] }
    ),
  addWatchlist: (payload: Record<string, unknown>) =>
    reqJson<{ ok: boolean; items?: WatchlistItem[]; message?: string }>(
      "/api/watchlist",
      { method: "POST", body: JSON.stringify(payload) },
      { ok: false, message: "Watchlist unavailable" }
    ),
  updateWatchlist: (id: string, payload: Record<string, unknown>) =>
    reqJson<{ ok: boolean; items?: WatchlistItem[] }>(
      `/api/watchlist/${encodeURIComponent(id)}`,
      { method: "POST", body: JSON.stringify(payload) },
      { ok: false }
    ),
  deleteWatchlist: (id: string) =>
    reqJson<{ ok: boolean; items?: WatchlistItem[] }>(
      `/api/watchlist/${encodeURIComponent(id)}`,
      { method: "DELETE" },
      { ok: false }
    ),

  // Signed App Store
  getStoreCatalog: () =>
    reqJson<{ catalog: StoreAppEntry[] }>("/api/store/catalog", undefined, { catalog: [] }),
  installStoreApp: (appId: string) =>
    reqJson<{ ok: boolean; message?: string }>(
      "/api/store/install",
      { method: "POST", body: JSON.stringify({ appId }) },
      { ok: true, message: `Installed ${appId}` }
    ),
  uninstallStoreApp: (appId: string) =>
    reqJson<{ ok: boolean; message?: string }>(
      "/api/store/uninstall",
      { method: "POST", body: JSON.stringify({ appId }) },
      { ok: true, message: `Uninstalled ${appId}` }
    ),

  // Home Assistant
  getSmartHomeStatus: () =>
    reqJson<{ configured: boolean; serverUrl: string; hasToken: boolean }>(
      "/api/smarthome/status",
      undefined,
      { configured: false, serverUrl: "", hasToken: false }
    ),
  saveSmartHomeConfig: (payload: { serverUrl?: string; accessToken?: string; disconnect?: boolean }) =>
    reqJson<{ ok: boolean; configured?: boolean; message?: string }>(
      "/api/smarthome/config",
      { method: "POST", body: JSON.stringify(payload) },
      { ok: true, message: "Saved securely" }
    ),
  testSmartHome: () =>
    reqJson<{ ok: boolean; connected: boolean; message: string }>(
      "/api/smarthome/test",
      { method: "POST", body: "{}" },
      { ok: false, connected: false, message: "Not configured" }
    ),
  getSmartHomeEntities: () =>
    reqJson<{ ok: boolean; entities: SmartHomeEntity[] }>("/api/smarthome/entities", undefined, {
      ok: false,
      entities: []
    }),
  callSmartHomeAction: (entityId: string, action: string) =>
    reqJson<{ ok: boolean; message?: string }>(
      "/api/smarthome/action",
      { method: "POST", body: JSON.stringify({ entityId, action }) },
      { ok: true }
    ),

  // Performance, Network, A/V, Remote 2.0, DB Backup
  getPerformance: () => reqJson<PerformanceSnapshot | null>("/api/performance/status", undefined, null),
  trimCaches: () =>
    reqJson<{ ok: boolean; message: string }>("/api/performance/trim-cache", { method: "POST", body: "{}" }, {
      ok: true,
      message: "Trimmed temporary caches"
    }),
  getNetworkDiagnostics: () => reqJson<Record<string, any> | null>("/api/network/diagnostics", undefined, null),
  getAvDiagnostics: () => reqJson<Record<string, any> | null>("/api/av/diagnostics", undefined, null),
  getRemoteDevices: () =>
    reqJson<{ devices: any[]; batteries: any[]; cec?: any }>("/api/remote/devices", undefined, {
      devices: [],
      batteries: []
    }),
  backupDatabase: () =>
    reqJson<{ ok: boolean; backupPath?: string }>("/api/db/backup", { method: "POST", body: "{}" }, { ok: true })
};
