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
      data-focus-row={row} data-focus-col={col} onClick={action}>{t(label)}</button>
  );
  return (
    <section data-testid="community-display-settings" className="p-4 rounded-2xl border space-y-4">
      <div>
        <h3>{t("Color palette")}</h3>
        <div className="flex flex-wrap gap-2">
          {(["classic", "amoled", "ocean", "sunset"] as const).map((palette, i) =>
            button(["Classic", "AMOLED", "Ocean", "Sunset"][i], value.palette === palette, 11, i + 1,
              () => onChange({ palette })))}
        </div>
      </div>
      <div>
        <h3>{t("Text size")}</h3>
        <div className="flex gap-2">
          {(["normal", "large"] as const).map((textSize, i) =>
            button(i ? "Large" : "Normal", value.textSize === textSize, 12, i + 1, () => onChange({ textSize })))}
        </div>
      </div>
      <div>{button("High contrast", value.highContrast, 13, 1, () => onChange({ highContrast: !value.highContrast }))}</div>
      <div>
        <h3>{t("Language")}</h3>
        <div className="flex gap-2">
          {button("English", value.language === "en", 14, 1, () => onChange({ language: "en" }))}
          {button("हिन्दी", value.language === "hi", 14, 2, () => onChange({ language: "hi" }))}
        </div>
        <p className="text-xs">Hindi covers core navigation and the new display controls.</p>
      </div>
      <div>
        <h3>{t("Home weather")}</h3>
        {button("Show weather", value.showWeather, 15, 1, () => onChange({ showWeather: !value.showWeather }))}
        <div className="flex gap-2 mt-2">
          {(["auto", "C", "F"] as const).map((weatherUnit, i) =>
            button(["Automatic", "°C", "°F"][i], value.weatherUnit === weatherUnit, 16, i + 1,
              () => onChange({ weatherUnit })))}
        </div>
      </div>
    </section>
  );
}
