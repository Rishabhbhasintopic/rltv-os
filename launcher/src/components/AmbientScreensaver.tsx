import React, { useEffect, useRef, useState } from "react";
import { CloudSun, Wifi, WifiOff, Music, Home } from "lucide-react";
import { AmbientSettings, imageFor, preferences, SCENES } from "../services/ambient";
import { ScreensaverMode, WeatherInfo, v11Bridge } from "../services/v11Bridge";
import type { WallpaperOption } from "../services/wallpapers";

type Props = {
  visible: boolean;
  wallpaper: WallpaperOption;
  mode?: ScreensaverMode;
  settings?: Partial<AmbientSettings>;
  weather?: WeatherInfo | null;
  isOnline?: boolean;
  wifiSsid?: string;
  ipAddress?: string;
  audioSink?: string;
  preview?: boolean;
  reduceMotion?: boolean;
  onWake?: () => void;
};

const scenes = Object.keys(SCENES) as AmbientSettings["scene"][];
const pad = (n: number) => String(n).padStart(2, "0");

// Fixed-size particles and a capped frame rate keep the same cost on 4K panels.
function Atmosphere({ scene, motion, preview }: Pick<AmbientSettings, "scene" | "motion"> & {preview: boolean}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    if (motion === "still" || window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches ||
        /jsdom/i.test(navigator.userAgent)) return;
    const c = canvas.current;
    const ctx = c?.getContext("2d");
    if (!ctx || !c) return;
    const w = c.width = preview ? 480 : 1280;
    const h = c.height = w * 9 / 16;
    const rain = scene === "cinema";
    const stars = scene === "fjord" || scene === "orbit";
    const particles = Array.from({length: rain ? 85 : 58}, () => ({
      x: Math.random(), y: Math.random(), speed: .3 + Math.random(), r: Math.random() + .4
    }));
    let frame = 0, last = -100;
    function animate(ms: number) {
      frame = requestAnimationFrame(animate);
      if (ms - last < (preview ? 90 : 48) || document.hidden || !ctx) return;
      last = ms;
      const t = ms * (motion === "gentle" ? .00055 : .0013);
      ctx.clearRect(0, 0, w, h);
      // Diffuse light painted separately from the artwork. The image stays sharp.
      if (scene === "fjord" || scene === "dunes" || scene === "music") {
        const x = w * (.68 + .12 * Math.cos(t * .21));
        const y = h * (.29 + .11 * Math.sin(t * .3));
        const glow = ctx.createRadialGradient(x,y,0,x,y,w * .26);
        glow.addColorStop(0, scene === "dunes" ? "#ffa44a" : "#38ffc6");
        glow.addColorStop(1, "transparent");
        ctx.globalAlpha = .15 + Math.sin(t * .7) * .085;
        ctx.fillStyle = glow;
        ctx.fillRect(0,0,w,h);
      }
      ctx.fillStyle = scene === "dunes" ? "#ffdfa0" : "#ebfaff";
      for (const p of particles) {
        const x = (p.x + (stars ? 0 : t * p.speed * .012)) % 1;
        const y = stars ? p.y * .55 : (p.y + t * p.speed * (rain ? .43 : .009)) % 1;
        ctx.globalAlpha = (.45 + .36 * Math.sin(p.speed * t * 1.8 + 30 * p.x)) * (rain ? .44 : .9);
        ctx.beginPath();
        if (rain) {
          ctx.strokeStyle = "#ffc4cf";
          ctx.moveTo(x * w, y * h);
          ctx.lineTo(x * w - 2, y * h - h * .026);
          ctx.stroke();
        } else {
          ctx.arc(x * w, y * h, w * .0009 * p.r, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      if (stars && t % 14 < 1.5) {
        const f = (t % 14) / 1.5;
        const x = w * (.62 - f * .21), y = h * (.03 + f * .21);
        const streak = ctx.createLinearGradient(x, y, x + w * .08, y - h * .08);
        streak.addColorStop(0, "white");
        streak.addColorStop(1, "transparent");
        ctx.strokeStyle = streak;
        ctx.globalAlpha = .74 * Math.sin(f * Math.PI);
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(x + w * .08, y - h * .08);
        ctx.stroke();
      }
    }
    frame = requestAnimationFrame(animate);
    return () => cancelAnimationFrame(frame);
  }, [scene, motion, preview]);
  return <canvas ref={canvas} aria-hidden="true" data-testid={preview ? undefined : "screensaver-waves-canvas"}/>;
}

function Detail({ mode, weather, wifiSsid, isOnline, ipAddress, audioSink, now }: Props & { now: Date }) {
  const [home, setHome] = useState("Checking Home Assistant…");
  useEffect(() => {
    if (mode !== "smarthome") return;
    let current = true;
    const refresh = async () => {
      const status = await v11Bridge.getSmartHomeStatus();
      if (!current) return;
      if (!status?.configured) return setHome("Home Assistant not configured");
      const res = await v11Bridge.getSmartHomeEntities();
      if (!current) return;
      const lights = Array.isArray(res?.entities) ? res.entities.filter(e => e.domain === "light") : [];
      setHome(!res?.ok ? "Home Assistant unavailable" : lights.length ?
        `${lights.filter(l => l.state === "on").length} of ${lights.length} lights on` : "Home Assistant connected");
    };
    void refresh();
    const timer = setInterval(refresh, 60000);
    return () => { current = false; clearInterval(timer); };
  }, [mode]);
  if (mode === "calendar") return <div className="ambient-week">
    {Array.from({length: 7}, (_, i) => {
      const day = new Date(now);
      day.setDate(day.getDate() - (now.getDay() + 6) % 7 + i);
      return <span key={i} aria-current={day.getDay() === now.getDay() ? "date" : undefined}>
        {day.toLocaleDateString([], {weekday: "narrow"})}<b>{day.getDate()}</b>
      </span>;
    })}
  </div>;
  if (mode === "weather") return <div><CloudSun/>{weather?.temperature != null
    ? `${weather.city}  ·  ${Math.round(weather.temperature)}${weather.units}  ·  ${weather.condition}` : "Weather unavailable"}</div>;
  if (mode === "network") return <div>{isOnline ? <Wifi/> : <WifiOff/>}
    {isOnline ? [wifiSsid || "Connected", ipAddress].filter(Boolean).join("  ·  ") : "Offline"}</div>;
  if (mode === "music") return <div><Music/>{audioSink || "Default audio output"}</div>;
  if (mode === "smarthome") return <div><Home/>{home}</div>;
  return null;
}

function Scene(props: Props) {
  const { mode = "clock_waves", wallpaper, preview = false } = props;
  const prefs = preferences(props.settings);
  const reduceMotion = !!props.reduceMotion || !!window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches;
  const motion = reduceMotion ? "still" : prefs.motion;
  const [now, setNow] = useState(() => new Date());
  const [slide, setSlide] = useState(0);
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(timer);
  }, []);
  useEffect(() => {
    setSlide(0);
    if (prefs.rotation === "off" || reduceMotion) return;
    const interval = {minute: 1, five: 5, fifteen: 15}[prefs.rotation];
    const timer = setInterval(() => setSlide(i => i + 1), interval * 60000);
    return () => clearInterval(timer);
  }, [prefs.rotation, prefs.scene, reduceMotion]);
  const scene = scenes[(scenes.indexOf(prefs.scene) + slide) % scenes.length];
  const h = now.getHours();
  const hour = prefs.format === "twelve" ? h % 12 || 12 : pad(h);
  const position = prefs.position === "drift" ? (reduceMotion ? "center" : ["left", "center", "right", "center"][Math.floor(now.getTime() / 90000) % 4]) : prefs.position;
  const time = now.getTime() / 75000;
  const minimal = mode === "minimal_clock";
  return <div className={preview ? "ambient-view ambient-mini" : "ambient-view ambient-full"}
      role={preview ? undefined : "dialog"} aria-label={preview ? undefined : "Screensaver"}
      data-testid={preview ? "ambient-preview" : "ambient-screensaver"} onClick={props.onWake}
      data-position={position} data-motion={motion} data-screensaver-mode={mode} data-scene={scene}>
    <div className="ambient-art" style={{opacity: {full:1, soft:.6, dim:.3}[prefs.brightness]}}>
      {slide > 0 && <img key={slide - 1} src={imageFor(scenes[(scenes.indexOf(scene) + scenes.length - 1) % scenes.length], wallpaper.src)} alt=""/>}
      <img key={slide} src={imageFor(scene, wallpaper.src)} alt=""/>
      {mode !== "scenic" && <div className="ambient-shade"/>}
      {!minimal && <Atmosphere scene={scene} motion={motion} preview={preview}/>}
      {mode !== "scenic" && <div className="ambient-clock" data-face={prefs.face} data-size={prefs.size}
          style={{transform: motion === "still" ? undefined : `translate(${Math.sin(time) * 1.5}cqw, ${Math.cos(time) * 2.2}cqw)`}}>
        {!minimal && prefs.date !== "off" && <p data-testid={preview ? undefined : "screensaver-clock-date"}>
          {now.toLocaleDateString([], { weekday: prefs.date === "short" ? "short" : "long", day: "numeric", month: prefs.date === "short" ? "short" : "long" })}
        </p>}
        <div className="ambient-time">
          <span data-testid={preview ? undefined : "screensaver-clock-time"}>{hour}:{pad(now.getMinutes())}</span>
          <aside>{prefs.format === "twelve" && <b>{h < 12 ? "AM" : "PM"}</b>}
            {prefs.seconds === "on" && <span>{pad(now.getSeconds())}</span>}</aside>
        </div>
        <Detail {...props} now={now}/>
      </div>}
    </div>
  </div>;
}

export const AmbientScreensaver = (props: Props) => props.visible ? <Scene {...props}/> : null;
