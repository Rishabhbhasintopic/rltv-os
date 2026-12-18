import React from "react";
import { Globe2 } from "lucide-react";
import type { UniversalAppManifest } from "../services/appCatalog";

const screens: Record<string, string> = {
  netflix: "cinema", plex: "cinema", sonyliv: "sport", jiohotstar: "sport",
  spotify: "music", jellyfin: "music", kodi: "cinema"
};
export const sceneFor = (id: string) => "/scenes/" + (screens[id] || "orbit") + ".webp";

export function TVBrand({app}: {app: UniversalAppManifest}) {
  const glyph = (id: string) => {
    switch (id) {
      case "youtube": return <><svg viewBox="0 0 48 34"><rect x="1" y="1" width="46" height="32" rx="9" fill="#ff0033"/><path d="M20 10v14l12-7z" fill="white"/></svg>YouTube</>;
      case "netflix": return <strong>NETFLIX</strong>;
      case "primevideo": return <strong>prime video<svg viewBox="0 0 100 20"><path d="M4 2 Q48 24 92 4M83 4 Q92 1 96 2 Q96 9 90 14" stroke="currentColor" strokeWidth="3.5" strokeLinecap="round" fill="none"/></svg></strong>;
      case "jiohotstar": return <><svg viewBox="0 0 48 48"><path fill="#ff6ddd" d="M24 0Q27 21 48 24Q27 27 24 48Q21 27 0 24Q21 21 24 0"/></svg>JioHotstar</>;
      case "spotify": return <><svg viewBox="0 0 48 48"><circle cx="24" cy="24" r="23" fill="#1ed760"/><path d="M10 18 Q24 13 38 20 M12 25 Q24 21 35 27 M14 32 Q24 28 33 33" strokeWidth="3.4" strokeLinecap="round" stroke="#09120d" fill="none"/></svg>Spotify</>;
      case "plex": return <strong>ple<span>x</span></strong>;
      case "mirror": return <><img src={app.icon} alt=""/><span>Screen<br/>Mirroring</span></>;
      case "browser": return <><Globe2/>Browser</>;
      case "sonyliv": return <><b>SONY</b>LIV</>;
      case "jellyfin": case "kodi": return <><img src={app.icon} alt=""/>{app.name}</>;
      default: return <img className="extra-icon" alt="" src={app.icon}/>;
    }
  };
  return <div aria-hidden="true" data-brand={app.id} className="tv-app-tile tv-brand">{glyph(app.id)}</div>;
}
