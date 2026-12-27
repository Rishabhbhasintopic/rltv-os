import React from "react";
import { translate } from "../services/translations";
import type { Language } from "../services/communityPreferences";
import type { DisplayPreferences } from "../services/displayPreferences";

interface Props {
  language?: Language;
  value: DisplayPreferences;
  onChange: (patch: Partial<DisplayPreferences>) => void;
}

export function DisplayPreferencesPanel({ value, onChange, language = "en" }: Props) {
  const t = (label: string) => translate(language, label);
  return (
    <section data-testid="display-preferences" className="space-y-4">
      <div>
        <h3>{t("Home clock format")}</h3>
        <div className="grid grid-cols-2 gap-2">
          {(["12h", "24h"] as const).map((format, index) => (
            <button key={format} type="button" aria-pressed={value.clockFormat === format}
              data-focus-id={`display-clock-${format}`} data-focus-scope="root"
              data-focus-row={6} data-focus-col={index + 1}
              className="display-preference-button"
              onClick={() => onChange({ clockFormat: format })}>
              {t(format === "12h" ? "12 hour" : "24 hour")}
            </button>
          ))}
        </div>
      </div>
      <div>
        <button type="button" aria-pressed={value.reduceMotion}
          data-focus-id="display-reduce-motion" data-focus-scope="root"
          data-focus-row={7} data-focus-col={1} className="display-preference-button"
          onClick={() => onChange({ reduceMotion: !value.reduceMotion })}>
          {t("Reduce motion")} · {value.reduceMotion ? "On" : "Off"}
        </button>
        <p className="text-xs mt-1">Limits interface and screensaver animation. System reduced-motion settings are also respected.</p>
      </div>
    </section>
  );
}
