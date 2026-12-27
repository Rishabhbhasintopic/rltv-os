import React from "react";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { App } from "./App";
import { AmbientScreensaver } from "./components/AmbientScreensaver";
import { defaults } from "./services/ambient";
import { readDisplayPreferences } from "./services/displayPreferences";
import { DARK_WALLPAPERS } from "./services/wallpapers";

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  localStorage.clear();
});

it("applies and saves display settings from the TV settings panel", async () => {
  render(<App/>);
  fireEvent.click(screen.getByTestId("nav-tab-settings"));
  fireEvent.click(screen.getByTestId("settings-cat-display"));
  fireEvent.click(screen.getByRole("button", { name: "12 hour" }));
  fireEvent.click(screen.getByRole("button", { name: /reduce motion/i }));
  expect(screen.getByTestId("rltv-root")).toHaveAttribute("data-reduced-motion", "true");
  expect(readDisplayPreferences()).toEqual({ clockFormat: "12h", reduceMotion: true });
});

it("keeps the screensaver still and prevents scene rotation when requested", () => {
  vi.useFakeTimers();
  render(<AmbientScreensaver visible reduceMotion wallpaper={DARK_WALLPAPERS[0]}
    settings={{ ...defaults, motion: "vivid", rotation: "minute", position: "drift" }}/>);
  const scene = screen.getByTestId("ambient-screensaver");
  expect(scene).toHaveAttribute("data-motion", "still");
  expect(scene).toHaveAttribute("data-position", "center");
  act(() => vi.advanceTimersByTime(60000));
  expect(scene).toHaveAttribute("data-scene", defaults.scene);
});
