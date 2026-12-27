import { afterEach, describe, expect, it } from "vitest";
import {
  COMMUNITY_DEFAULTS, COMMUNITY_KEY, formatTemperature,
  readCommunityPreferences, saveCommunityPreferences
} from "./communityPreferences";
import { translate } from "./translations";

afterEach(() => localStorage.clear());

describe("community preferences", () => {
  it("validates stored values and restores valid choices", () => {
    localStorage.setItem(COMMUNITY_KEY, "{");
    expect(readCommunityPreferences()).toEqual(COMMUNITY_DEFAULTS);
    localStorage.setItem(COMMUNITY_KEY, JSON.stringify({ palette: "bad", textSize: "large", language: "hi" }));
    expect(readCommunityPreferences()).toMatchObject({ palette: "classic", textSize: "large", language: "hi" });
    const chosen = { ...COMMUNITY_DEFAULTS, palette: "ocean" as const, highContrast: true };
    saveCommunityPreferences(chosen);
    expect(readCommunityPreferences()).toEqual(chosen);
  });

  it("converts weather from the API's reported units", () => {
    expect(formatTemperature(0, "°C", "F")).toBe("32°F");
    expect(formatTemperature(68, "°F", "C")).toBe("20°C");
    expect(formatTemperature(22.6, "°C", "auto")).toBe("23°C");
    expect(formatTemperature(null, "°C", "C")).toBeNull();
    expect(formatTemperature(NaN, "°C", "C")).toBeNull();
  });

  it("translates core labels and falls back for unknown strings", () => {
    expect(translate("hi", "Home")).toBe("होम");
    expect(translate("en", "Home")).toBe("Home");
    expect(translate("hi", "Untranslated label")).toBe("Untranslated label");
  });
});
