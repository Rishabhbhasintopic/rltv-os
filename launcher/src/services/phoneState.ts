import { useEffect, useReducer } from "react";
import { systemBridge } from "./systemBridge";
import { PhoneSnapshot, v11Bridge } from "./v11Bridge";

export type Phase = "INITIALIZING" | "DISCONNECTED" | "CONNECTING" | "CONNECTED_SUCCESS" |
  "CONNECTED_IDLE" | "RECONNECTING" | "NETWORK_UNAVAILABLE" | "SERVICE_UNAVAILABLE" | "CONNECTION_FAILED";
export type PhoneState = { phase: Phase; invite: PhoneSnapshot | null };
type Event = { type: "snapshot"; data: PhoneSnapshot } |
  { type: "network" | "service" | "invalidate" | "settle" };
const initial: PhoneState = { phase: "INITIALIZING", invite: null };

export function transition(state: PhoneState, event: Event): PhoneState {
  switch (event.type) {
    case "service": return { phase: "SERVICE_UNAVAILABLE", invite: null };
    case "network": return { phase: "NETWORK_UNAVAILABLE", invite: null };
    case "invalidate": return initial;
    case "settle": return state.phase === "CONNECTED_SUCCESS" ? { ...state, phase: "CONNECTED_IDLE" } : state;
  }
  const invite = event.data;
  const {devices, pending, lost, failed} = invite.presence;
  let phase: Phase;
  if (devices.length) {
    // A first snapshot (launcher restart) or recovery is not a new pairing.
    const celebrate = ["DISCONNECTED", "CONNECTING", "CONNECTION_FAILED", "CONNECTED_SUCCESS"].includes(state.phase);
    phase = celebrate ? "CONNECTED_SUCCESS" : "CONNECTED_IDLE";
  } else if (lost) phase = "RECONNECTING";
  else if (pending) phase = "CONNECTING";
  else if (failed) phase = "CONNECTION_FAILED";
  else phase = "DISCONNECTED";
  return {phase, invite};
}

function usable(data: PhoneSnapshot | null): data is PhoneSnapshot {
  if (!data?.ok || !data.presence || !Array.isArray(data.presence.devices) ||
      !(data.ttl > 0 && data.ttl <= 120)) return false;
  try {
    const url = new URL(data.url);
    return ["http:", "https:"].includes(url.protocol) && !!url.hash && !url.username && !url.password &&
      !/^(localhost|127\.|0\.|\[::1\])/i.test(url.hostname);
  } catch { return false; }
}

// One controller per launcher. The local socket carries invalidations only.
// Even after a reconnect the invitation and active devices come from loopback.
export function usePhoneState(address: string, notifications: boolean) {
  const [state, dispatch] = useReducer(transition, initial);
  useEffect(() => {
    if (state.phase !== "CONNECTED_SUCCESS") return;
    if (!notifications) { dispatch({type:"settle"}); return; }
    const timer = window.setTimeout(() => dispatch({type:"settle"}), 2500);
    return () => window.clearTimeout(timer);
  }, [state.phase, notifications]);

  useEffect(() => {
    let stopped = false, version = 0, refresh = 0, expiry = 0, backoff = 1500;
    const clear = () => { clearTimeout(refresh); clearTimeout(expiry); };
    const load = async () => {
      const current = ++version;
      const started = Date.now();
      const data = await v11Bridge.phoneInvite();
      if (stopped || current !== version) return;
      clear();
      if (systemBridge.launcherConnected && usable(data)) {
        const remaining = data.ttl * 1000 - (Date.now() - started);
        if (remaining > 0) {
          backoff = 1500;
          dispatch({type:"snapshot", data});
          refresh = window.setTimeout(load, Math.max(500, remaining - 2000));
          expiry = window.setTimeout(() => dispatch({type:"invalidate"}), remaining);
          return;
        }
      }
      dispatch({type: data?.reason === "network" ? "network" : "service"});
      refresh = window.setTimeout(load, backoff);
      backoff = Math.min(30000, backoff * 2);
    };
    const sync = () => {
      version++;
      clearTimeout(refresh);
      refresh = window.setTimeout(load, 0);
    };
    const resume = () => {
      if (document.hidden) return;
      dispatch({type:"invalidate"});
      sync();
    };
    const off = systemBridge.onRawMessage(msg => {
      if (msg?.type === "LAUNCHER_SOCKET") {
        if (!msg.online) dispatch({type:"service"});
        sync();
      } else if (["PHONE_CHANGED", "PHONE_PAIRED", "PHONE_RESET"].includes(msg?.type)) sync();
    });
    document.addEventListener("visibilitychange", resume);
    window.addEventListener("pageshow", resume);
    resume();
    return () => {
      stopped = true;
      clear();
      off();
      document.removeEventListener("visibilitychange", resume);
      window.removeEventListener("pageshow", resume);
    };
  }, [address]);
  return state;
}
