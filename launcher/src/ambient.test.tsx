import React from "react";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { App } from "./App";
import { AmbientScreensaver } from "./components/AmbientScreensaver";
import { DARK_WALLPAPERS } from "./services/wallpapers";
import { defaults, preferences } from "./services/ambient";

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  localStorage.clear();
});

it("keeps supported preferences and falls back safely for unknown scene IDs", () => {
  const saved = JSON.parse('{"scene":"__proto__","format":"military","size":25,"motion":null}');
  expect(preferences(saved)).toEqual({...defaults, format:"military"});
});

it("rotates local art, honors clock choices and stops timers on wake", () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date(2026, 11, 12, 20, 45));
  const props = {wallpaper:DARK_WALLPAPERS[0], settings:{...defaults, rotation:"minute", format:"military", date:"off"} as const};
  const {rerender} = render(<AmbientScreensaver visible {...props}/>);
  expect(screen.getByTestId("screensaver-clock-time")).toHaveTextContent("20:45");
  expect(screen.queryByTestId("screensaver-clock-date")).toBeNull();
  act(() => { vi.advanceTimersByTime(60000); });
  expect(screen.getByTestId("ambient-screensaver")).toHaveAttribute("data-scene", "dunes");
  expect(screen.getByTestId("screensaver-clock-time")).toHaveTextContent("20:46");
  rerender(<AmbientScreensaver visible={false} {...props}/>);
  expect(vi.getTimerCount()).toBe(0);
});

it("shows the same scene on idle and in preview, consumes OK on wake and honors Off", async () => {
  vi.useFakeTimers();
  render(<App/>);
  await act(async () => { await vi.advanceTimersByTimeAsync(100); });
  const click = (name: string) => fireEvent.click(screen.getByTestId(name));
  click("nav-tab-settings");
  await act(async () => { await vi.advanceTimersByTimeAsync(80); });
  click("settings-cat-screensaver");
  click("scene-dunes");
  click("screensaver-mode-scenic");
  click("studio-timeout-60");
  expect(screen.getByTestId("ambient-preview")).toHaveAttribute("data-scene","dunes");
  await act(async () => { await vi.advanceTimersByTimeAsync(60000); });
  expect(screen.getByTestId("ambient-screensaver")).toHaveAttribute("data-scene","dunes");
  expect(screen.queryByTestId("screensaver-clock-time")).toBeNull();
  fireEvent.keyDown(window, {code:"Enter", key:"Enter"});
  fireEvent.keyUp(window, {code:"Enter", key:"Enter"});
  expect(screen.queryByTestId("ambient-screensaver")).toBeNull();
  click("studio-timeout-0");
  await act(async () => { await vi.advanceTimersByTimeAsync(65000); });
  expect(screen.queryByTestId("ambient-screensaver")).toBeNull();
  click("studio-reset");
  expect(screen.getByTestId("ambient-preview")).toHaveAttribute("data-scene", "fjord");
});
