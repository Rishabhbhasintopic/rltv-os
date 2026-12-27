import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DisplayPreferencesPanel } from "../settings/DisplayPreferencesPanel";
import {
  DEFAULT_DISPLAY_PREFERENCES, DISPLAY_PREFERENCES_KEY, formatHomeClock,
  readDisplayPreferences, saveDisplayPreferences
} from "./displayPreferences";

afterEach(() => localStorage.clear());

describe("display preferences", () => {
  it("defaults safely and restores saved settings", () => {
    expect(readDisplayPreferences()).toEqual(DEFAULT_DISPLAY_PREFERENCES);
    saveDisplayPreferences({ clockFormat: "12h", reduceMotion: true });
    expect(readDisplayPreferences()).toEqual({ clockFormat: "12h", reduceMotion: true });
    localStorage.setItem(DISPLAY_PREFERENCES_KEY, "{broken");
    expect(readDisplayPreferences()).toEqual(DEFAULT_DISPLAY_PREFERENCES);
    localStorage.setItem(DISPLAY_PREFERENCES_KEY, JSON.stringify({ clockFormat: "bad", reduceMotion: "yes" }));
    expect(readDisplayPreferences()).toEqual(DEFAULT_DISPLAY_PREFERENCES);
  });

  it("formats midnight and afternoon in both clock formats", () => {
    const afternoon = new Date(2026, 0, 1, 13, 5);
    expect(formatHomeClock(afternoon, "24h", "en-US")).toBe("13:05");
    expect(formatHomeClock(afternoon, "12h", "en-US")).toMatch(/1:05\s*PM/i);
    expect(formatHomeClock(new Date(2026, 0, 1, 0, 0), "24h", "en-US")).toBe("00:00");
  });

  it("reports changes from remote-focusable buttons", () => {
    const onChange = vi.fn();
    render(<DisplayPreferencesPanel value={{ clockFormat: "24h", reduceMotion: false }} onChange={onChange}/>);
    fireEvent.click(screen.getByRole("button", { name: "12 hour" }));
    fireEvent.click(screen.getByRole("button", { name: /reduce motion/i }));
    expect(onChange).toHaveBeenCalledWith({ clockFormat: "12h" });
    expect(onChange).toHaveBeenCalledWith({ reduceMotion: true });
    expect(screen.getByRole("button", { name: "24 hour" })).toHaveAttribute("aria-pressed", "true");
  });
});
