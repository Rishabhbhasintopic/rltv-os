import React from "react";
import { Check, Play, RotateCcw } from "lucide-react";
import { AmbientScreensaver } from "../components/AmbientScreensaver";
import { AMBIENT_OPTIONS, AmbientSettings, defaults, imageFor, MODES, preferences, SCENES } from "../services/ambient";
import { HomeConfig, ScreensaverMode } from "../services/v11Bridge";
import { SCREENSAVER_TIMEOUT_OPTIONS } from "../services/wallpapers";

type StudioProps = Omit<React.ComponentProps<typeof AmbientScreensaver>, "visible" | "mode" | "settings"> & {
  config: HomeConfig;
  previewVisible: boolean;
  save: (patch: Partial<HomeConfig>) => void;
  timeout: number;
  setTimeoutSeconds: (seconds: number) => void;
  start: () => void;
};

const fields: [Exclude<keyof AmbientSettings,"scene">,string][] = [
  ["rotation","Change scene every"], ["motion","Motion"], ["brightness","Screensaver brightness"],
  ["position","Clock position"], ["face","Typeface"], ["size","Clock size"],
  ["format","Time format"], ["seconds","Show seconds"], ["date","Date"]
];

export function Modes({config, save}: Pick<StudioProps, "config" | "save">) {
  return <div className="studio-modes" data-testid="screensaver-mode-card">
    {(Object.keys(MODES) as ScreensaverMode[]).map(mode =>
      <button type="button" key={mode} data-testid={`screensaver-mode-${mode}`}
        aria-pressed={config.screensaverMode === mode} onClick={() => save({screensaverMode: mode})}>{MODES[mode]}</button>)}
  </div>;
}

export function AmbientStudio({config, previewVisible, save, timeout, setTimeoutSeconds, start, ...preview}: StudioProps) {
  const prefs = preferences(config.ambient);
  const mode = config.screensaverMode;
  return <div className="studio" data-testid="settings-panel-screensaver">
    <header>
      <h2>Screensaver</h2>
      <button type="button" className="studio-play" data-testid="studio-play" onClick={start}><Play fill="currentColor"/>Full preview</button>
    </header>
    <div className="studio-showcase">
      {previewVisible ? <AmbientScreensaver visible preview settings={prefs} mode={mode} {...preview}/>
        : <div className="ambient-mini" aria-hidden="true"/>}
      <div className="scene-tiles">
        {(Object.keys(SCENES) as AmbientSettings["scene"][]).map(scene =>
          <button type="button" key={scene} aria-pressed={scene === prefs.scene}
            data-testid={`scene-${scene}`} onClick={() => save({ambient:{...prefs, scene}})}>
            <img src={imageFor(scene, preview.wallpaper.src)} alt=""/>
            <span>{SCENES[scene]}</span>{scene === prefs.scene && <Check/>}
          </button>)}
      </div>
    </div>
    <h3>On screen</h3>
    <Modes config={config} save={save}/>
    <div className="studio-row">
      <h3>Start after</h3>
      {SCREENSAVER_TIMEOUT_OPTIONS.map(opt =>
        <button type="button" key={opt.seconds} data-testid={`studio-timeout-${opt.seconds}`}
          aria-pressed={timeout === opt.seconds} onClick={() => setTimeoutSeconds(opt.seconds)}>{opt.label}</button>)}
    </div>
    {fields.map(([name,label]) => {
      if (mode === "scenic" && !["rotation","motion","brightness"].includes(name)) return null;
      if (mode === "minimal_clock" && name === "date") return null;
      return <div key={name} className="studio-row">
        <h3>{label}</h3>
        {Object.entries(AMBIENT_OPTIONS[name]).map(([key,text]) =>
          <button type="button" key={key} data-testid={`studio-${name}-${key}`}
            aria-pressed={prefs[name] === key}
            onClick={() => save({ambient:{...prefs, [name]:key}})}>{text}</button>)}
      </div>;
    })}
    <footer>
      <button type="button" data-testid="studio-reset" onClick={() => save({ambient:defaults, screensaverMode:"clock_waves"})}><RotateCcw/>Reset appearance</button>
      <button type="button" className="studio-play" data-testid="studio-review" onClick={start}><Play fill="currentColor"/>Full preview</button>
    </footer>
  </div>;
}
