import { PhoneSettingsCode } from "../components/PhoneRemote";
import React, { useEffect, useState } from "react";
import {
  Cpu,
  HardDrive,
  Mic,
  MicOff,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  Tv,
  Home as HomeIcon,
  Eraser,
  Database,
  Activity,
  Wifi,
  Volume2,
  Play,
  Globe,
  Layers
} from "lucide-react";
import { INITIAL_APPS } from "../services/appCatalog";
import { UITheme, systemBridge } from "../services/systemBridge";
import {
  CustomWebsite,
  HomeConfig,
  ManagedAppInfo,
  PerformanceSnapshot,
  SmartHomeEntity,
  VoiceStatusReport,
  v11Bridge
} from "../services/v11Bridge";

export interface V11PanelSharedProps {
  theme: UITheme;
  homeConfig: HomeConfig;
  websites: CustomWebsite[];
  onSaveHomeConfig: (patch: Partial<HomeConfig>) => void;
  onLaunchApp: (appId: string) => void;
  onOpenVoice: () => void;
  onRefreshWebsites: () => void;
  onOpenWebAppsTab: () => void;
  onToast: (msg: string) => void;
}

export const V11SettingsPanels: React.FC<V11PanelSharedProps & { panel: string }> = ({
  panel,
  theme,
  homeConfig,
  websites,
  onSaveHomeConfig,
  onLaunchApp,
  onOpenVoice,
  onOpenWebAppsTab,
  onToast
}) => {
  const isDark = theme === "dark";
  const tileBg = isDark
    ? "bg-white/[0.06] border-white/12 text-zinc-100"
    : "bg-white/75 border-zinc-200/90 text-zinc-900";
  const activePill = isDark ? "bg-white text-zinc-950" : "bg-zinc-950 text-white";
  const subCls = isDark ? "text-zinc-400" : "text-zinc-500";
  const titleCls = isDark ? "text-white" : "text-zinc-950";

  const [managedApps, setManagedApps] = useState<ManagedAppInfo[]>([]);
  const [streamSvc, setStreamSvc] = useState<"youtube" | "netflix" | "jiohotstar">("youtube");
  const [streamDiag, setStreamDiag] = useState<Record<string, any> | null>(null);
  const [voiceStatus, setVoiceStatus] = useState<VoiceStatusReport | null>(null);
  const [perf, setPerf] = useState<PerformanceSnapshot | null>(null);
  const [netDiag, setNetDiag] = useState<Record<string, any> | null>(null);
  const [avDiag, setAvDiag] = useState<Record<string, any> | null>(null);
  const [haStatus, setHaStatus] = useState<{ configured: boolean; serverUrl: string; hasToken: boolean }>({
    configured: false,
    serverUrl: "",
    hasToken: false
  });
  const [haUrl, setHaUrl] = useState("");
  const [haToken, setHaToken] = useState("");
  const [haEntities, setHaEntities] = useState<SmartHomeEntity[]>([]);
  const [haFeedback, setHaFeedback] = useState("");

  const [resetPending, setResetPending] = useState(false);
  useEffect(() => {
    if (!resetPending) return;
    const timer = window.setTimeout(() => setResetPending(false), 6000);
    return () => window.clearTimeout(timer);
  }, [resetPending]);
  const [tvName, setTvName] = useState("RLTV Living Room TV");

  useEffect(() => {
    setResetPending(false);
    if (panel === "applications") {
      v11Bridge.listManagedApps().then((r) => setManagedApps(Array.isArray(r?.apps) ? r.apps : []));
    } else if (panel === "connectivity") {
      // Local pairing must work even if the TV cannot reach streaming services.
      let live = true;
      v11Bridge.updateConnectivityConfig({}).then(config => {
        if (!live || !config?.companionPin) return;
        setStreamDiag({ youtubeConnectivity: config });
        setTvName(config.tvDisplayName);
      });
      return () => { live = false; };
    } else if (panel === "streaming") {
      let live = true;
      v11Bridge.getStreamingDiagnostics(streamSvc).then(d => { if (live) setStreamDiag(d); });
      return () => { live = false; };
    } else if (panel === "voice") {
      v11Bridge.getVoiceStatus().then(setVoiceStatus);
    } else if (panel === "smarthome") {
      v11Bridge.getSmartHomeStatus().then((st) => {
        setHaStatus(st);
        if (st.serverUrl) setHaUrl(st.serverUrl);
        if (st.configured) {
          v11Bridge.getSmartHomeEntities().then((e) => setHaEntities(e.entities || []));
        }
      });
    } else if (panel === "performance") {
      v11Bridge.getPerformance().then(setPerf);
    } else if (panel === "diagnostics") {
      v11Bridge.getNetworkDiagnostics().then(setNetDiag);
      v11Bridge.getAvDiagnostics().then(setAvDiag);
      v11Bridge.getPerformance().then(setPerf);
    }
  }, [panel, streamSvc]);

  // ------------------------------------------------------------------
  // 1. Applications (Central Streaming App Manager + Startup Behavior)
  // ------------------------------------------------------------------
  if (panel === "applications") {
    return (
      <div data-testid="settings-panel-applications" className="space-y-5 animate-view-fade">
        <div>
          <h2 className={`text-2xl font-bold ${titleCls}`}>Applications</h2>
          <p className={`text-sm mt-1 ${subCls}`}>Choose a startup app, open a service or clear its temporary cache.</p>
        </div>

        {/* Startup App & Resume Last App */}
        <div className={`p-4 rounded-2xl border space-y-3 ${tileBg}`}>
          <div className="flex items-center justify-between">
            <span className="text-sm font-semibold">Startup &amp; Resume Behavior</span>
            <button
              type="button"
              data-testid="toggle-resume-last-app"
              data-focus-id="toggle-resume-last-app"
              data-focus-down="startup-launcher"
              onClick={() => onSaveHomeConfig({ resumeLastApp: !homeConfig.resumeLastApp })}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold border ${
                homeConfig.resumeLastApp ? activePill : tileBg
              }`}
            >
              Resume Last App: {homeConfig.resumeLastApp ? "ON" : "OFF"}
            </button>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <span className={`text-xs ${subCls}`}>Default Startup:</span>
            {["launcher", "youtube", "netflix", "primevideo", "jiohotstar", "kodi"].map((aid) => (
              <button
                key={aid}
                type="button"
                data-focus-id={`startup-${aid}`}
                data-focus-up="toggle-resume-last-app"
                data-focus-down="manage-open-youtube"
                onClick={() => onSaveHomeConfig({ defaultStartupApp: aid })}
                className={`px-3 py-1.5 rounded-xl text-xs font-semibold border ${
                  homeConfig.defaultStartupApp === aid ? activePill : tileBg
                }`}
              >
                {aid === "launcher" ? "RLTV Home" : INITIAL_APPS.find(app => app.id === aid)?.name}
              </button>
            ))}
          </div>
        </div>

        <div data-testid="tv-apps-settings-list" className="space-y-2.5">
          {INITIAL_APPS.map(({id, name, icon, integrationMode}, index) => {
            const profile = managedApps.find(app => app.appId === id);
            const native = integrationMode === "MODE_1_NATIVE";
            return (
              <div key={id} className={`p-4 rounded-2xl border flex flex-wrap items-center justify-between gap-3 ${tileBg}`}>
                <div className="flex items-center gap-3">
                  <img src={icon} alt="" className="w-10 h-10 rounded-xl" />
                  <div>
                    <div className="font-bold text-sm">{name}</div>
                    <div className={`text-xs mt-0.5 ${subCls}`}>
                      {id === "mirror" ? "AirPlay · Mac, iPhone and iPad" : id === "jellyfin" ? "Native Jellyfin player · Sign in inside the app" : native ? "Native media center" : id === "youtube" ? "YouTube TV on the web" : "Web app"}
                      {!native && profile?.running && ` · Running · ${profile.rssMb} MB`}
                      {!native && profile?.cookiesPresent && " · Saved session"}
                    </div>
                  </div>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button type="button" data-testid={`manage-open-${id}`} aria-label={`Open ${name}`}
                    data-focus-id={`manage-open-${id}`}
                    data-focus-up={index ? `manage-open-${INITIAL_APPS[index - 1].id}` : "startup-launcher"}
                    data-focus-down={index + 1 < INITIAL_APPS.length ? `manage-open-${INITIAL_APPS[index + 1].id}` : undefined}
                    onClick={() => onLaunchApp(id)}
                    className={`px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-1 ${activePill}`}>
                    <Play className="w-3 h-3" /> Open
                  </button>
                  {!native && profile && (
                    <>
                      <button type="button" aria-label={`Restart ${name}`}
                        onClick={async () => {
                          const res = await systemBridge.restartAuthApp(id);
                          onToast(res.ok ? `Restarting ${name}` : res.message || `Could not restart ${name}`);
                        }}
                        className={`px-3 py-2 rounded-xl border text-xs font-semibold ${tileBg}`}>Restart</button>
                      <button type="button" aria-label={`Clear ${name} cache`}
                        onClick={async () => onToast((await v11Bridge.clearAppCache(id)).message)}
                        className={`px-3 py-2 rounded-xl border text-xs font-semibold flex items-center gap-1 ${tileBg}`}>
                        <Eraser className="w-3 h-3" /> Clear cache
                      </button>
                    </>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    );
  }

  // ------------------------------------------------------------------
  // 2. Streaming (YouTube Compatibility Engine + Netflix + JioHotstar)
  // ------------------------------------------------------------------
  if (panel === "streaming") {
    return (
      <div data-testid="settings-panel-streaming" className="space-y-5 animate-view-fade">
        <div className="flex items-center justify-between">
          <div>
            <h2 className={`text-2xl font-bold ${titleCls}`}>Streaming</h2>
            <p className={`text-sm mt-1 ${subCls}`}>
              Check playback, copy protection and video decoding for each service.
            </p>
          </div>
          <div className="flex gap-2">
            {(["youtube", "netflix", "jiohotstar"] as const).map((svc) => (
              <button
                key={svc}
                type="button"
                data-testid={`streaming-tab-${svc}`}
                aria-pressed={streamSvc === svc}
                onClick={() => setStreamSvc(svc)}
                className={`px-3.5 py-2 rounded-xl text-xs font-bold border capitalize ${
                  streamSvc === svc ? activePill : tileBg
                }`}
              >
                {svc === "youtube" ? "YouTube" : svc === "netflix" ? "Netflix" : "JioHotstar"}
              </button>
            ))}
          </div>
        </div>

        <div className={`p-5 rounded-2xl border space-y-4 ${tileBg}`}>
          <div className="flex items-center justify-between">
            <div>
              <div className="font-bold text-base capitalize">{streamDiag?.name || streamSvc} Compatibility Engine</div>
              <div className={`text-xs mt-0.5 ${subCls}`}>
                Chromium: {streamDiag?.chromiumVersion || "Detecting..."} • Profile: {streamDiag?.compatibilityProfile || "auto"}
              </div>
            </div>
            {streamSvc === "youtube" && (
              <div className="flex gap-2">
                <button
                  type="button"
                  data-testid="yt-mode-leanback"
                  onClick={async () => {
                    await v11Bridge.updateAppConfig("youtube", { compatibilityProfile: "tv_leanback" });
                    onToast("YouTube mode: TV Leanback (recommended)");
                    v11Bridge.getStreamingDiagnostics("youtube").then(setStreamDiag);
                  }}
                  className={`px-3 py-1.5 rounded-xl text-xs font-semibold border ${
                    streamDiag?.compatibilityProfile !== "desktop_fallback" ? activePill : tileBg
                  }`}
                >
                  TV Leanback
                </button>
                <button
                  type="button"
                  data-testid="yt-mode-desktop"
                  onClick={async () => {
                    await v11Bridge.updateAppConfig("youtube", { compatibilityProfile: "desktop_fallback" });
                    onToast("YouTube safe fallback: Desktop Web");
                    v11Bridge.getStreamingDiagnostics("youtube").then(setStreamDiag);
                  }}
                  className={`px-3 py-1.5 rounded-xl text-xs font-semibold border ${
                    streamDiag?.compatibilityProfile === "desktop_fallback" ? activePill : tileBg
                  }`}
                >
                  Safe Desktop Fallback
                </button>
              </div>
            )}
          </div>

          <div className="grid grid-cols-2 gap-3 text-xs">
            <div className="p-3.5 rounded-xl bg-black/25 border border-white/10 space-y-1">
              <div className="font-bold text-indigo-300">Authentication &amp; Profile</div>
              <div>Path: <span className="font-mono">{streamDiag?.profile?.path || "Per-service profile"}</span></div>
              <div>Cookies DB: <strong>{streamDiag?.profile?.cookiesPresent ? "Present (Persisted)" : "Not signed in yet"}</strong></div>
              <div>Last Shutdown: <strong>{streamDiag?.profile?.lastExitType || "Normal"}</strong></div>
            </div>
            <div className="p-3.5 rounded-xl bg-black/25 border border-white/10 space-y-1">
              <div className="font-bold text-emerald-300">DRM, Widevine &amp; Hardware Video</div>
              <div>Widevine CDM: <strong>{streamDiag?.widevine?.available ? "Installed" : "Not detected"}</strong></div>
              <div>HDCP Link: <strong>{streamDiag?.video?.hdcpStatus || "Probing..."}</strong></div>
              <div>HW Decode (VA-API): <strong>{streamDiag?.video?.hardwareAccelerationAvailable ? "Available" : streamDiag?.video?.vaapiDetail || "Software"}</strong></div>
            </div>
          </div>

          {streamDiag?.youtubeConnectivity && (
            <div data-testid="youtube-device-connectivity" className="p-4 rounded-xl bg-indigo-500/10 border border-indigo-400/25 space-y-2 text-xs">
              <div className="font-bold text-sm flex items-center gap-2 text-indigo-300">
                <Smartphone className="w-4 h-4" /> YouTube Device Connectivity &amp; Phone Pairing
              </div>
              <p><strong>Official TV Code Pairing:</strong> {streamDiag.youtubeConnectivity.leanbackPairingInstructions}</p>
              <p className={subCls}><strong>Google Cast Receiver Notice:</strong> {streamDiag.youtubeConnectivity.nativeGoogleCastExplanation}</p>
              <div className="pt-1 flex flex-wrap items-center gap-3">
                Scan the QR code beside the day/night button to control RLTV with your phone.
              </div>
            </div>
          )}

          <p className={`text-xs ${subCls}`}>{streamDiag?.notes || "Dedicated isolated streaming profile active."}</p>
        </div>
      </div>
    );
  }

  // ------------------------------------------------------------------
  // 3. Voice Assistant
  // ------------------------------------------------------------------
  if (panel === "voice") {
    const cfg = voiceStatus?.config;
    const hw = voiceStatus?.hardware;
    return (
      <div data-testid="settings-panel-voice" className="space-y-5 animate-view-fade">
        <div className="flex items-center justify-between">
          <div>
            <h2 className={`text-2xl font-bold ${titleCls}`}>Voice Assistant</h2>
            <p className={`text-sm mt-1 ${subCls}`}>
              Local-first voice commands via remote microphone button, USB/Bluetooth mic, or Phone Companion.
            </p>
          </div>
          <button
            type="button"
            data-testid="settings-open-voice-test"
            onClick={onOpenVoice}
            className="px-4 py-2.5 rounded-xl bg-indigo-600 text-white text-xs font-bold flex items-center gap-2"
          >
            <Mic className="w-4 h-4" /> Test Voice Assistant
          </button>
        </div>

        <div className={`p-4 rounded-2xl border space-y-3 ${tileBg}`}>
          <div className="flex items-center justify-between">
            <div className="text-sm font-bold flex items-center gap-2">
              {cfg?.privacyMuted ? <MicOff className="w-4 h-4 text-rose-400" /> : <Mic className="w-4 h-4 text-emerald-400" />}
              <span>Voice Hardware &amp; Privacy Controls</span>
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                data-testid="voice-privacy-mute-btn"
                onClick={async () => {
                  const res = await v11Bridge.updateVoiceConfig({ privacyMuted: !(cfg?.privacyMuted) });
                  if (res.config) setVoiceStatus((v) => (v ? { ...v, config: res.config! } : v));
                  onToast(cfg?.privacyMuted ? "Microphone enabled" : "Microphone muted (privacy)");
                }}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold border ${
                  cfg?.privacyMuted ? "bg-rose-600 text-white border-transparent" : tileBg
                }`}
              >
                Privacy Mute: {cfg?.privacyMuted ? "MUTED" : "LIVE"}
              </button>
              <button
                type="button"
                onClick={async () => {
                  const next = cfg?.mode === "hands_free" ? "push_to_talk" : "hands_free";
                  const res = await v11Bridge.updateVoiceConfig({ mode: next });
                  if (res.config) setVoiceStatus((v) => (v ? { ...v, config: res.config! } : v));
                }}
                className={`px-3 py-1.5 rounded-xl text-xs font-semibold border ${tileBg}`}
              >
                Mode: {cfg?.mode === "hands_free" ? "Hands-Free" : "Push-to-Talk"}
              </button>
            </div>
          </div>
          <p className={`text-xs ${subCls}`}>{hw?.hardwareNote || "Scanning audio & HID microphone devices..."}</p>
          <div className="grid grid-cols-2 gap-2.5 text-xs">
            <div className="p-3 rounded-xl bg-black/25 border border-white/10">
              <div className="font-semibold">Audio Microphones</div>
              <div className={subCls}>{hw?.hasAudioMicrophone ? hw.audioSources.map((s) => s.name).join(", ") : "None detected"}</div>
            </div>
            <div className="p-3 rounded-xl bg-black/25 border border-white/10">
              <div className="font-semibold">HID Voice Remotes</div>
              <div className={subCls}>{hw?.hidVoiceRemotes?.length ? hw.hidVoiceRemotes.join(", ") : "Standard remote / F4 shortcut"}</div>
            </div>
          </div>
        </div>

        <div className={`p-4 rounded-2xl border space-y-2 ${tileBg}`}>
          <div className="text-sm font-bold">Supported Local Voice Commands</div>
          <div className="grid grid-cols-2 gap-2 text-xs">
            {(voiceStatus?.commands || []).map((c) => (
              <div key={c.category} className="p-2.5 rounded-xl bg-black/20 border border-white/10">
                <span className="font-bold text-indigo-300">{c.category}:</span>{" "}
                <span className={subCls}>{c.example}</span>
              </div>
            ))}
          </div>
        </div>
      </div>
    );
  }

  // ------------------------------------------------------------------
  // 4. Websites shortcut panel inside Settings
  // ------------------------------------------------------------------
  if (panel === "websites") {
    return (
      <div data-testid="settings-panel-websites" className="space-y-4 animate-view-fade">
        <div className="flex items-center justify-between">
          <div>
            <h2 className={`text-2xl font-bold ${titleCls}`}>Websites &amp; Custom Web Apps</h2>
            <p className={`text-sm mt-1 ${subCls}`}>
              {websites.length} saved website(s). Each runs in an isolated persistent profile with D-pad &amp; Web pointer (phone remote or F6).
            </p>
          </div>
          <button
            type="button"
            onClick={onOpenWebAppsTab}
            className="px-4 py-2.5 rounded-xl bg-indigo-600 text-white text-xs font-bold flex items-center gap-2"
          >
            <Globe className="w-4 h-4" /> Open Full Website Manager
          </button>
        </div>
        <div className="grid grid-cols-2 gap-3">
          {websites.map((w) => (
            <div key={w.id} className={`p-4 rounded-2xl border flex items-center justify-between ${tileBg}`}>
              <div className="min-w-0">
                <div className="font-bold text-sm truncate">{w.name}</div>
                <div className={`text-xs truncate ${subCls}`}>{w.url}</div>
              </div>
              <span className="text-[11px] font-mono opacity-60">{w.profileSlug}</span>
            </div>
          ))}
        </div>
      </div>
    );
  }

  // ------------------------------------------------------------------
  // 5. Connectivity (YouTube Pairing + Companion Web Remote + TV Name)
  // ------------------------------------------------------------------
  if (panel === "connectivity") {
    const yc = streamDiag?.youtubeConnectivity;
    return (
      <div data-testid="settings-panel-connectivity" className="space-y-5 animate-view-fade">
        <div>
          <h2 className={`text-2xl font-bold ${titleCls}`}>Phone control</h2>
          <p className={`text-sm mt-1 ${subCls}`}>
            Use a phone on the same Wi-Fi to type, cast links or control the TV.
          </p>
        </div>

        <div className={`p-5 rounded-2xl border space-y-3 ${tileBg}`}>
          <div className="text-sm font-bold flex items-center gap-2">
            <Smartphone className="w-4 h-4 text-indigo-400" /> RLTV Phone Companion Web Remote
          </div>
          <div className="phone-settings">
            <PhoneSettingsCode/>
            <div>
              <p>Connect to the same network and scan to pair. Each code works once.</p>
              <p className={subCls}>Manual PIN for an open remote</p>
              <strong data-testid="companion-pin-text">{yc?.companionPin || "----"}</strong>
              <button type="button" data-focus-id="reset-phones" onBlur={() => setResetPending(false)} onClick={async () => {
                if (!resetPending) { setResetPending(true); return; }
                setResetPending(false);
                const result = await v11Bridge.updateConnectivityConfig({ rotatePin: true });
                if (!result.companionPin) { onToast("Could not reset pairing"); return; }
                setStreamDiag((old: any) => ({ ...old, youtubeConnectivity: { ...old?.youtubeConnectivity, ...result } }));
                onToast("Phones disconnected and PIN changed");
              }}>{resetPending ? "Press again to disconnect everyone" : "Disconnect all phones & change PIN"}</button>
            </div>
          </div>

          <div className="flex gap-2 items-center pt-1">
            <input
              value={tvName}
              onChange={(e) => setTvName(e.target.value)}
              className="flex-1 px-3.5 py-2 rounded-xl bg-black/30 border border-white/15 text-xs"
              placeholder="TV Display Name"
            />
            <button
              type="button"
              onClick={async () => {
                await v11Bridge.updateConnectivityConfig({ tvDisplayName: tvName });
                onToast(`TV name saved: ${tvName}`);
              }}
              className="px-4 py-2 rounded-xl bg-indigo-600 text-white text-xs font-bold"
            >
              Save Name
            </button>
          </div>
        </div>

        <div className={`p-5 rounded-2xl border space-y-2 text-xs ${tileBg}`}>
          <div className="text-sm font-bold flex items-center gap-2">
            <Tv className="w-4 h-4 text-rose-400" /> Official YouTube TV Phone Pairing
          </div>
          <p>{yc?.leanbackPairingInstructions || "In YouTube TV, open Settings → Link with TV code to pair the YouTube mobile app."}</p>
          <p className={subCls}>{yc?.nativeGoogleCastExplanation || ""}</p>
        </div>
      </div>
    );
  }

  // ------------------------------------------------------------------
  // 6. Smart Home (Home Assistant Secure Integration)
  // ------------------------------------------------------------------
  if (panel === "smarthome") {
    return (
      <div data-testid="settings-panel-smarthome" className="space-y-5 animate-view-fade">
        <div>
          <h2 className={`text-2xl font-bold ${titleCls}`}>Smart home</h2>
          <p className={`text-sm mt-1 ${subCls}`}>
            Connect Home Assistant to control devices from your TV.
          </p>
        </div>

        <div className={`p-5 rounded-2xl border space-y-3 ${tileBg}`}>
          <div className="grid grid-cols-2 gap-3">
            <input
              data-testid="ha-url-input"
              value={haUrl}
              onChange={(e) => setHaUrl(e.target.value)}
              placeholder="Server URL (e.g. http://homeassistant.local:8123)"
              className="px-4 py-2.5 rounded-xl bg-black/30 border border-white/15 text-xs"
            />
            <input
              data-testid="ha-token-input"
              type="password"
              value={haToken}
              onChange={(e) => setHaToken(e.target.value)}
              placeholder={haStatus.hasToken ? "Token saved securely (enter new to replace)" : "Long-Lived Access Token"}
              className="px-4 py-2.5 rounded-xl bg-black/30 border border-white/15 text-xs"
            />
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              data-testid="ha-save-btn"
              onClick={async () => {
                const res = await v11Bridge.saveSmartHomeConfig({ serverUrl: haUrl, accessToken: haToken || undefined });
                setHaFeedback(res.message || "Saved");
                setHaToken("");
                v11Bridge.getSmartHomeStatus().then(setHaStatus);
              }}
              className="px-4 py-2 rounded-xl bg-indigo-600 text-white text-xs font-bold"
            >
              Save Securely
            </button>
            <button
              type="button"
              data-testid="ha-test-btn"
              onClick={async () => {
                const res = await v11Bridge.testSmartHome();
                setHaFeedback(res.message);
                if (res.connected) {
                  v11Bridge.getSmartHomeEntities().then((e) => setHaEntities(e.entities || []));
                }
              }}
              className="px-4 py-2 rounded-xl bg-white/10 text-xs font-semibold"
            >
              Test &amp; Discover Entities
            </button>
            {haStatus.configured && (
              <button
                type="button"
                onClick={async () => {
                  await v11Bridge.saveSmartHomeConfig({ disconnect: true });
                  setHaEntities([]);
                  setHaStatus({ configured: false, serverUrl: "", hasToken: false });
                  setHaFeedback("Disconnected");
                }}
                className="px-4 py-2 rounded-xl bg-rose-500/20 text-rose-300 text-xs font-semibold"
              >
                Disconnect
              </button>
            )}
          </div>
          {haFeedback && <div data-testid="ha-feedback" className="text-xs text-indigo-300">{haFeedback}</div>}
        </div>

        {haEntities.length > 0 && (
          <div className="grid grid-cols-3 gap-3">
            {haEntities.slice(0, 18).map((ent) => (
              <button
                key={ent.entityId}
                type="button"
                onClick={async () => {
                  const res = await v11Bridge.callSmartHomeAction(ent.entityId, "toggle");
                  onToast(res.message || ent.name);
                  v11Bridge.getSmartHomeEntities().then((e) => setHaEntities(e.entities || []));
                }}
                className={`p-3.5 rounded-2xl border text-left ${tileBg}`}
              >
                <div className="font-bold text-xs truncate flex items-center gap-1.5">
                  <HomeIcon className="w-3.5 h-3.5 text-indigo-400 shrink-0" />
                  <span className="truncate">{ent.name}</span>
                </div>
                <div className={`text-xs mt-1 ${ent.state === "on" ? "text-amber-300 font-bold" : subCls}`}>
                  {ent.state}{ent.unit ? ` ${ent.unit}` : ""} • {ent.domain}
                </div>
              </button>
            ))}
          </div>
        )}
      </div>
    );
  }

  // ------------------------------------------------------------------
  // 7. Performance
  // ------------------------------------------------------------------
  if (panel === "performance") {
    return (
      <div data-testid="settings-panel-performance" className="space-y-5 animate-view-fade">
        <div className="flex items-center justify-between">
          <div>
            <h2 className={`text-2xl font-bold ${titleCls}`}>Performance</h2>
            <p className={`text-sm mt-1 ${subCls}`}>
              Check memory, processor, graphics, storage and running services.
            </p>
          </div>
          <div className="flex gap-2">
            <button
              type="button"
              data-testid="perf-refresh-btn"
              onClick={() => v11Bridge.getPerformance().then(setPerf)}
              className={`px-3.5 py-2 rounded-xl border text-xs font-semibold flex items-center gap-1.5 ${tileBg}`}
            >
              <RefreshCw className="w-3.5 h-3.5" /> Refresh
            </button>
            <button
              type="button"
              data-testid="perf-trim-cache-btn"
              onClick={async () => {
                const res = await v11Bridge.trimCaches();
                onToast(res.message);
                v11Bridge.getPerformance().then(setPerf);
              }}
              className="px-4 py-2 rounded-xl bg-indigo-600 text-white text-xs font-bold flex items-center gap-1.5"
            >
              <Eraser className="w-3.5 h-3.5" /> Safe Cache Trim
            </button>
          </div>
        </div>

        <div className="grid grid-cols-4 gap-3 text-xs">
          <div className={`p-4 rounded-2xl border ${tileBg}`}>
            <div className={`flex items-center gap-1.5 ${subCls}`}><Cpu className="w-3.5 h-3.5" /> CPU / Temp</div>
            <div className="text-lg font-bold mt-1">{perf ? `${perf.cpuPercent}%` : "--"}{perf?.cpuTempC != null ? ` • ${perf.cpuTempC}°C` : ""}</div>
          </div>
          <div className={`p-4 rounded-2xl border ${tileBg}`}>
            <div className={`flex items-center gap-1.5 ${subCls}`}><Layers className="w-3.5 h-3.5" /> RAM / Swap</div>
            <div className="text-lg font-bold mt-1">{perf ? `${perf.ramUsedMb} / ${perf.ramTotalMb} MB` : "--"}</div>
          </div>
          <div className={`p-4 rounded-2xl border ${tileBg}`}>
            <div className={`flex items-center gap-1.5 ${subCls}`}><Activity className="w-3.5 h-3.5" /> Chromium</div>
            <div className="text-lg font-bold mt-1">{perf ? `${perf.chromiumProcessCount} procs • ${perf.chromiumRssMb} MB` : "--"}</div>
          </div>
          <div className={`p-4 rounded-2xl border ${tileBg}`}>
            <div className={`flex items-center gap-1.5 ${subCls}`}><HardDrive className="w-3.5 h-3.5" /> Storage</div>
            <div className="text-lg font-bold mt-1">{perf ? `${perf.storageUsedGb} / ${perf.storageTotalGb} GB` : "--"}</div>
          </div>
        </div>

        <div className={`p-4 rounded-2xl border space-y-2.5 ${tileBg}`}>
          <div className="text-sm font-bold">Systemd Services Health</div>
          <div className="grid grid-cols-4 gap-2 text-xs">
            {(perf?.services || []).map((s) => (
              <div key={s.service} className="p-2.5 rounded-xl bg-black/20 border border-white/10 flex items-center justify-between">
                <span className="truncate font-mono text-[11px]">{s.service.replace(".service", "")}</span>
                <span className={`font-bold ${s.state === "active" ? "text-emerald-400" : subCls}`}>{s.state}</span>
              </div>
            ))}
          </div>
        </div>
      </div>
    );
  }

  // ------------------------------------------------------------------
  // 8. Unified Diagnostics (A/V, Network, SQLite Backup)
  // ------------------------------------------------------------------
  return (
    <div data-testid="settings-panel-diagnostics" className="space-y-5 animate-view-fade">
      <div className="flex items-center justify-between">
        <div>
          <h2 className={`text-2xl font-bold ${titleCls}`}>Diagnostics</h2>
          <p className={`text-sm mt-1 ${subCls}`}>
            Test audio, video and networking or back up the TV database.
          </p>
        </div>
        <button
          type="button"
          data-testid="diag-db-backup-btn"
          onClick={async () => {
            const res = await v11Bridge.backupDatabase();
            onToast(res.ok ? "SQLite database backup created" : "Backup skipped");
          }}
          className="px-4 py-2 rounded-xl bg-indigo-600 text-white text-xs font-bold flex items-center gap-1.5"
        >
          <Database className="w-3.5 h-3.5" /> Backup Database
        </button>
      </div>

      <div className="grid grid-cols-2 gap-4 text-xs">
        <div className={`p-4 rounded-2xl border space-y-1.5 ${tileBg}`}>
          <div className="text-sm font-bold flex items-center gap-2"><Wifi className="w-4 h-4 text-indigo-400" /> Network Diagnostics</div>
          <div>IP Address: <strong className="font-mono">{netDiag?.ipAddress || "Unavailable"}</strong></div>
          <div>Internet: <strong>{netDiag?.internetReachable ? `Reachable (${netDiag.latencyMs} ms)` : "Offline / Local only"}</strong></div>
          <div>DNS: <span className="font-mono">{(netDiag?.dnsServers || []).join(", ") || "Auto"}</span></div>
          <div>Wi-Fi Signal: <strong>{netDiag?.wifiSignalPercent != null ? `${netDiag.wifiSignalPercent}%` : "N/A"}</strong></div>
        </div>
        <div className={`p-4 rounded-2xl border space-y-1.5 ${tileBg}`}>
          <div className="text-sm font-bold flex items-center gap-2"><Volume2 className="w-4 h-4 text-emerald-400" /> Audio &amp; Video Capabilities</div>
          <div>Audio Backend: <strong>{avDiag?.audio?.backend || "PipeWire + WirePlumber"}</strong></div>
          <div>Active Output: <strong>{avDiag?.audio?.activeSink || "Default"}</strong></div>
          <div>Display Modes: <span className="font-mono">{(avDiag?.video?.detectedModes || []).join(", ") || "Wayland"}</span></div>
          <div>HDCP: <strong>{avDiag?.video?.hdcpStatus || "Unknown"}</strong></div>
          <div className={subCls}>{avDiag?.video?.hdrSupport || ""}</div>
        </div>
      </div>
      <div className={`p-4 rounded-2xl border text-xs flex items-center gap-2 ${tileBg}`}>
        <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" />
        <span>All streaming profiles use isolated directories under <span className="font-mono">/home/rltv/.config/rltv-profiles/</span> with clean SIGINT shutdown flushing.</span>
      </div>
    </div>
  );
};
