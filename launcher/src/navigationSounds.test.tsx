import React from "react";
import { afterEach, expect, it, vi } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { App } from "./App";
import * as sounds from "./services/navigationSounds";
import { systemBridge } from "./services/systemBridge";

afterEach(() => { vi.restoreAllMocks(); localStorage.clear(); });

it("plays one cue per remote action or pointer click and remembers silence", async () => {
  localStorage.clear();
  const cue = vi.spyOn(sounds, "playCue").mockImplementation(() => {});
  const save = vi.spyOn(systemBridge, "updateDisplaySettings").mockResolvedValue({});
  const page = render(<App />);
  await waitFor(() => expect(document.querySelector("[data-focused=true]")).toBeTruthy());
  const press = (code: string) => {
    fireEvent.keyDown(window, { code, key: code });
    fireEvent.keyUp(window, { code, key: code });
  };
  press("ArrowRight");
  expect(cue.mock.calls).toEqual([["move"]]);
  fireEvent.click(screen.getByTestId("nav-tab-settings"));
  fireEvent.click(screen.getByTestId("settings-cat-audio"));
  expect(cue.mock.calls.slice(1)).toEqual([["click"], ["click"]]);
  const toggle = screen.getByRole("switch", {name:"Navigation sounds"});
  expect(toggle.getAttribute("aria-checked")).toBe("true");
  fireEvent.click(toggle);
  expect(save).toHaveBeenCalledWith({ navigationSounds: false });
  cue.mockClear();
  press("ArrowRight");
  fireEvent.click(screen.getByTestId("audio-sinks-refresh"));
  expect(cue).not.toHaveBeenCalled();
  page.unmount();
  render(<App />);
  fireEvent.click(screen.getByTestId("nav-tab-settings"));
  fireEvent.click(screen.getByTestId("settings-cat-audio"));
  expect(cue).not.toHaveBeenCalled();
  fireEvent.click(screen.getByTestId("audio-navigation-sounds"));
  expect(cue.mock.calls).toEqual([["click"]]);
  cue.mockClear();
  press("Enter");
  expect(cue.mock.calls).toEqual([["click"]]);
});
