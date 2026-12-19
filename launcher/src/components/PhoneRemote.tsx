import { createContext, memo, ReactNode, useContext, useEffect, useLayoutEffect, useRef, useState } from "react";
import { QRCodeSVG } from "qrcode.react";
import { Check, ChevronRight, CirclePlus, RefreshCw, Smartphone, Unplug, WifiOff, X } from "lucide-react";
import { HomeConfig, PhonePreferences, v11Bridge } from "../services/v11Bridge";
import { Phase, PhoneState, usePhoneState } from "../services/phoneState";
import { SpatialNavigationEngine } from "../navigation/NavigationEngine";
import "./phone.css";

type Panel = "pair" | "manage";
type Controls = {
  open: (page: Panel) => void;
  save: (patch: Partial<HomeConfig>) => void;
};
const defaults: PhonePreferences = {
  phoneVisibility: "automatic", phoneAppearance: "titanium", phoneSize: "standard", phoneNotifications: true
};
const Remote = createContext<Controls & PhoneState & PhonePreferences>({
  ...defaults, phase: "INITIALIZING", invite: null, open: () => {}, save: () => {}
});
export function PhoneProvider({ address, config, open, save, children }: Controls & {
  address: string; config: HomeConfig; children: ReactNode;
}) {
  const {phoneVisibility = defaults.phoneVisibility, phoneAppearance = defaults.phoneAppearance,
    phoneSize = defaults.phoneSize, phoneNotifications = true} = config;
  const state = usePhoneState(address, phoneNotifications);
  return <Remote.Provider value={{...state, phoneVisibility, phoneAppearance, phoneSize, phoneNotifications, open, save}}>
    {children}
  </Remote.Provider>;
}

const colors = {
  graphite: ["#EDF0F3", "#191D23"], titanium: ["#15191F", "#D5DAE0"], contrast: ["#000000", "#FFFFFF"]
};
const Matrix = memo(function Matrix({ url, appearance }: { url: string; appearance: PhonePreferences["phoneAppearance"] }) {
  const ref = useRef<SVGSVGElement>(null);
  const [fg, bg] = colors[appearance] || colors.titanium;
  useLayoutEffect(() => {
    const code = ref.current;
    if (!code?.parentElement) return;
    const tile = code.parentElement;
    const resize = () => {
      const modules = code.viewBox.baseVal.width;
      const ratio = window.devicePixelRatio || 1;
      const scale = Math.max(2, Math.floor(tile.clientWidth * ratio / modules));
      code.style.width = code.style.height = modules * scale / ratio + "px";
    };
    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(tile);
    return () => observer.disconnect();
  }, [url]);
  return <QRCodeSVG ref={ref} value={url} level="M" marginSize={4} fgColor={fg} bgColor={bg}
    title="Scan to pair your phone" className="phone-qr"/>;
});

const copy: Record<Phase, [string, string]> = {
  INITIALIZING: ["Preparing remote…", ""],
  DISCONNECTED: ["Phone Remote", "Scan to connect"],
  CONNECTING: ["Phone Remote", "Connecting…"],
  CONNECTED_SUCCESS: ["Phone connected", ""],
  CONNECTED_IDLE: ["Phone Remote", "Connected"],
  RECONNECTING: ["Reconnecting…", ""],
  NETWORK_UNAVAILABLE: ["Remote unavailable", "Connect to a network"],
  SERVICE_UNAVAILABLE: ["Remote unavailable", "Service offline"],
  CONNECTION_FAILED: ["Couldn’t connect", "Scan to try again"]
};

export function Code() {
  const {invite, phoneAppearance} = useContext(Remote);
  return invite ? <Matrix url={invite.url} appearance={phoneAppearance}/> : <WifiOff aria-hidden/>;
}
export function PhoneButton() {
  const {phase, invite, phoneVisibility, phoneSize, phoneNotifications, open} = useContext(Remote);
  const count = invite?.presence.devices.length ?? 0;
  const visible = !!invite && (phoneVisibility === "always" ||
    (!count && phase !== "RECONNECTING"));
  const success = phase === "CONNECTED_SUCCESS" && phoneNotifications;
  const compact = count > 0 && !success && !visible;
  const [title, subtitle] = copy[phase];
  const Icon = success ? Check : phase === "RECONNECTING" ? RefreshCw :
    phase === "NETWORK_UNAVAILABLE" ? WifiOff : phase === "SERVICE_UNAVAILABLE" ? Unplug : Smartphone;
  const label = count ? count + (count === 1 ? " phone connected" : " phones connected") : title + " " + subtitle;
  return <button type="button" data-focus-id="phone-remote" data-focus-scope="root" data-focus-row={0} data-focus-col={4}
    className="phone-trigger" aria-label={"Phone Remote · " + label} aria-haspopup="dialog"
    data-phase={phase} data-size={phoneSize} data-shape={visible ? "qr" : compact ? "dot" : "status"}
    onClick={() => open(count || !invite ? "manage" : "pair")}>
    <span className="phone-glass">
      {visible && <span className="phone-tile"><Code/></span>}
      <span className="phone-label">
        <span className="phone-glyph"><Icon key={Icon.displayName} aria-hidden/>
          {count > 0 && !success && <i>{count > 1 && count}</i>}
        </span>
        {!compact && <span className="phone-copy" key={phase}>
          <b>{visible && count ? "Phone Remote" : title}</b>
          {(subtitle || visible && count > 0) && <small>{visible && count ? label : subtitle}</small>}
        </span>}
      </span>
    </span>
    <span className="sr-only" role="status">{label}</span>
  </button>;
}

export function PhoneSettingsEntry() {
  const {invite, open, phase} = useContext(Remote);
  const count = invite?.presence.devices.length ?? 0;
  return <button type="button" className="phone-entry" data-focus-id="phone-settings" data-focus-scope="root"
    onClick={() => open("manage")}><Smartphone/><span>Phone Remote<small>Pair a device, manage connections and customize the QR code</small></span>
    <b>{count ? count + " connected" : copy[phase][1] || copy[phase][0]}</b><ChevronRight/></button>;
}

export function PhoneSettingsCode() {
  const {invite, phase} = useContext(Remote);
  return <div className="phone-block" aria-label={invite ? "Pair phone" : copy[phase].join(" ")}><Code/></div>;
}

function Choice<T extends string>({ label, id, options, value, update }: {
  label: string; id: string; options: Record<T, string>; value: T; update: (next: T) => void;
}) {
  const values = Object.keys(options) as T[];
  return <button type="button" data-focus-id={id} data-focus-scope="phone"
    onClick={() => update(values[(values.indexOf(value) + 1) % values.length])}>
    {label}<span>{options[value]} <ChevronRight/></span>
  </button>;
}

export function PhoneDialog({ page, close, engine }: {
  page: Panel; close: () => void; engine: SpatialNavigationEngine;
}) {
  const remote = useContext(Remote);
  const {invite, phase, open, save, phoneSize, phoneVisibility, phoneAppearance, phoneNotifications} = remote;
  const devices = invite?.presence.devices || [];
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState(false);
  const pair = page === "pair";
  const first = pair ? "phone-close" : "phone-add";
  const initialIds = useRef(new Set(devices.map(row => row.id)));
  const wasConnected = useRef(devices.length > 0);
  const panel = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const shell = document.querySelector<HTMLElement>(".tv-shell");
    if (shell) shell.inert = true;
    engine.pushScope("phone", first);
    panel.current?.focus({preventScroll:true});
    return () => {
      if (shell) shell.inert = false;
      const id = engine.popScope("phone");
      engine.getElementById(id)?.focus({preventScroll:true});
    };
  }, [engine, first]);
  useLayoutEffect(() => {
    if (!engine.getElementById(engine.getCurrentFocusId())) engine.setFocus(first);
  }, [devices, engine, first]);
  useEffect(() => {
    if (devices.length) wasConnected.current = true;
    if (pair && devices.some(row => !initialIds.current.has(row.id))) close();
    // A phone-only household must be able to recover even under this modal.
    if (!pair && wasConnected.current && phase === "DISCONNECTED") close();
  }, [pair, phase, devices, close]);
  useEffect(() => {
    if (!confirm) return;
    const timer = window.setTimeout(() => setConfirm(""), 6000);
    return () => clearTimeout(timer);
  }, [confirm]);
  const disconnect = async (id: string) => {
    if (confirm !== id) { setConfirm(id); return; }
    setConfirm("");
    const result = await v11Bridge.disconnectPhone(id);
    if (result?.ok) {
      if (devices.length === 1) close();
    } else setError(true);
  };
  const [title, subtitle] = copy[phase];
  const status = invite?.presence.failed ? "Couldn’t connect · Scan to try again" :
    invite?.presence.pending ? "Connecting…" : devices.length ? devices.length + (devices.length === 1 ? " phone connected" : " phones connected") :
    phase === "DISCONNECTED" ? "Ready to pair" : [title, subtitle].join(" ");
  return <div className="phone-shade" onClick={close}>
    <div className={"phone-panel " + (pair ? "pair-view" : "manage-view")} role="dialog" aria-modal="true"
      ref={panel} tabIndex={-1} style={{outline:"none"}}
      onKeyDown={e => {
        if (e.key === "Tab") {
          e.preventDefault();
          engine.move(e.shiftKey ? "UP" : "DOWN");
        }
      }}
      aria-labelledby="phone-heading" onClick={e => e.stopPropagation()} data-size={phoneSize}>
      <div className="phone-summary">
        <div className="phone-eyebrow"><Smartphone/> {pair ? "Phone Remote" : "Remote & Accessories"}</div>
        <h2 id="phone-heading">{pair ? (invite ? "Connect your phone" : title) : "Phone Remote"}</h2>
        {pair ? invite ? <>
          <p>Scan this QR code with your phone camera to control your TV.</p>
          <p>Connect to the same network as <b>{invite.name}</b>. Each code works once.</p>
          {(invite.presence.pending || invite.presence.failed) && <p role="status">{status}</p>}
          {phoneAppearance === "graphite" && <p>Camera missing the code? Choose Titanium in Remote &amp; Accessories.</p>}
        </> : <p>{subtitle}</p> : <>
          <p className="phone-status" data-live={devices.length > 0}>{status}</p>
          <p>{phoneVisibility === "automatic" ? "The code returns when the last phone disconnects." : "The code stays visible even while a phone is connected."}</p>
          <p>Use a trusted home network. Only share your code with people you trust.</p>
        </>}
        {error && <p role="alert">Couldn’t disconnect. Try again.</p>}
        {pair && <Close close={close}/>}
      </div>
      {pair ? <PhoneSettingsCode/> :
        <div className="phone-options" onBlur={() => setConfirm("")}>
          <button type="button" data-focus-id="phone-add" data-focus-scope="phone"
            onClick={() => open("pair")}>{devices.length ? "Add another device" : "Pair New Device"}<CirclePlus/></button>
          <Choice label="QR Visibility" id="phone-visibility" options={{automatic:"Automatic", always:"Always Visible"}}
            value={phoneVisibility} update={phoneVisibility => save({phoneVisibility})}/>
          <Choice label="QR Appearance" id="phone-appearance" options={{titanium:"Titanium",graphite:"Graphite",contrast:"High Contrast"}}
            value={phoneAppearance} update={phoneAppearance => save({phoneAppearance})}/>
          <Choice label="QR Size" id="phone-size" options={{standard:"Standard",large:"Large",extra:"Extra Large"}}
            value={phoneSize} update={phoneSize => save({phoneSize})}/>
          <button type="button" data-focus-id="phone-notify" data-focus-scope="phone"
            onClick={() => save({phoneNotifications:!phoneNotifications})}>Connection Notifications<span>{phoneNotifications ? "Enabled" : "Disabled"} <ChevronRight/></span></button>
          <h3>Connected Devices</h3>
          {devices.length === 0 && <small>No active phones</small>}
          {devices.map(row => <button type="button" key={row.id} data-focus-id={"phone-device-" + row.id} data-focus-scope="phone"
            onClick={() => disconnect(row.id)}><span><Smartphone/>Phone {row.number}</span>
            <span className="phone-remove">{confirm === row.id ? "Confirm disconnect" : "Disconnect"}</span></button>)}
          <Close close={close}/>
        </div>}
    </div>
  </div>;
}
function Close({close}: {close: () => void}) {
  return <button type="button" className="phone-close" data-focus-id="phone-close" data-focus-scope="phone" onClick={close}><X/> Close</button>;
}
