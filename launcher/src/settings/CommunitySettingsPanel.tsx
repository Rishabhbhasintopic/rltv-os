import React from "react";
import type { CommunityPreferences } from "../services/communityPreferences";
import { translate } from "../services/translations";

interface Props {
  value: CommunityPreferences;
  onChange: (patch: Partial<CommunityPreferences>) => void;
}

export function CommunitySettingsPanel({ value, onChange }: Props) {
  const t = (label: string) => translate(value.language, label);
  const button = (label: string, pressed: boolean, row: number, col: number, action: () => void) => (
    <button key={label} type="button" className="display-preference-button" aria-pressed={pressed}
      data-focus-id={`community-${row}-${col}`} data-focus-scope="root"
      data-focus-down={row === 16 ? "home-greeting" : undefined}
      data-focus-row={row} data-focus-col={col} onClick={action}>{t(label)}</button>
  );
  return (
    <section data-testid="community-display-settings" className="community-prefs">
      <div className="pref-line">
        <h3>{t("Text size")}</h3>
        <div className="pref-options">
          {(["normal","large"] as const).map((textSize,i) =>
            button(i ? "Large" : "Normal", value.textSize === textSize, 12, i + 1, () => onChange({textSize})))}
        </div>
      </div>
      <div className="pref-line">
        <h3>{t("Home weather")}</h3>
        <button type="button" className="display-preference-button pref-switch" aria-pressed={value.showWeather}
          aria-label={t("Show weather")} data-focus-id="community-15-1" data-focus-scope="root"
          data-focus-row={15} data-focus-col={1} onClick={() => onChange({showWeather: !value.showWeather})}>
          {t(value.showWeather ? "On" : "Off")}
        </button>
      </div>
      <div className="pref-line">
        <h3>{t("Temperature")}</h3>
        <div className="pref-options">
          {(["auto","C","F"] as const).map((weatherUnit,i) =>
            button(["Automatic","°C","°F"][i], value.weatherUnit === weatherUnit, 16, i + 1, () => onChange({weatherUnit})))}
        </div>
      </div>
    </section>
  );
}

export function LanguagePicker({value, onChange}: Props) {
  return (
    <section className="community-prefs">
      <div className="pref-line">
        <h3>{translate(value.language,"Language")}
          <small>{value.language === "hi" ? "मुख्य मेन्यू और डिस्प्ले सेटिंग्स" : "Main menus and display controls"}</small>
        </h3>
        <div className="pref-options">
          {(["en", "hi"] as const).map((language,i) =>
            <button key={language} type="button" lang={language} aria-pressed={value.language === language}
              className="display-preference-button" data-focus-id={"language-"+language}
              data-focus-scope="root" data-focus-row={6} data-focus-col={i+1}
              data-focus-up="system-subtab-overview" data-focus-down={i ? "sys-shutdown" : "sys-reboot"}
              data-focus-left={i ? "language-en" : "settings-cat-system"} data-focus-right={i ? undefined : "language-hi"}
              onClick={() => onChange({language})}>{i ? "हिन्दी" : "English"}</button>)}
        </div>
      </div>
    </section>
  );
}
