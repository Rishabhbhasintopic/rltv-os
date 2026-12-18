import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { App } from "./App";
import { INITIAL_APPS } from "./services/appCatalog";
import { DEFAULT_HOME_CONFIG, v11Bridge } from "./services/v11Bridge";
import { moveApp, orderedApps, readOrder } from "./services/homeOrder";

const original = INITIAL_APPS.map(a => a.id);
const row = () => Array.from(document.querySelectorAll<HTMLElement>(".tv-rail button"),
  el => el.dataset.focusId!.slice("home-app-".length));
const focused = () => document.querySelector<HTMLElement>("[data-focused=true]")?.dataset.focusId;

function keys(...codes: string[]) {
  for (const code of codes) {
    fireEvent.keyDown(window, { code, key: code });
    fireEvent.keyUp(window, { code, key: code });
  }
}

describe("Home app order", () => {
  beforeEach(() => {
    window.history.replaceState({}, "", "/");
    localStorage.clear();
  });
  afterEach(() => { vi.restoreAllMocks(); });

  it("keeps favorites first until a manual order is saved and reconciles catalog changes", () => {
    const fav = ["netflix"];
    expect(orderedApps([], fav)[0].id).toBe("netflix");
    expect(orderedApps(["gone", "kodi", "kodi", "youtube"], fav).map(a => a.id))
      .toEqual(["kodi", ...original.filter(id => id !== "kodi")]);
    expect(orderedApps(["gone"], fav)[0].id).toBe("netflix");
    expect(moveApp(original, original[0], -1)).toBe(original);
    expect(moveApp(original, original.at(-1)!, 1)).toBe(original);
    expect(moveApp(original, "gone", 1)).toBe(original);
  });

  it("moves a tile across the whole rail, saves once and restores it on startup", async () => {
    const config = { ...DEFAULT_HOME_CONFIG, hiddenSections: ["hero"] };
    vi.spyOn(v11Bridge, "getHomeConfig").mockImplementation(async () => ({ ok: true, config }));
    const save = vi.spyOn(v11Bridge, "saveHomeConfig").mockImplementation(async patch => {
      Object.assign(config, patch);
      return { ok: true, config };
    });
    const first = render(<App/>);
    await waitFor(() => expect(focused()).toBe("home-app-youtube"));
    keys(...Array(8).fill("ArrowRight"), "ArrowDown");
    expect(focused()).toBe("move-app");
    keys("Enter", ...Array(10).fill("ArrowLeft"));
    expect(focused()).toBe("home-app-jellyfin");
    expect(screen.getByText("Move Jellyfin")).toBeVisible();
    const expected = ["jellyfin", ...original.filter(id => id !== "jellyfin")];
    expect(row()).toEqual(expected);
    expect(save).not.toHaveBeenCalled();
    keys("Enter");
    await waitFor(() => expect(save).toHaveBeenCalledWith({appOrder: expected}));
    expect(save).toHaveBeenCalledTimes(1);
    expect(readOrder()).toEqual(expected);
    first.unmount();
    localStorage.clear();
    render(<App/>);
    await waitFor(() => expect(focused()).toBe("home-app-jellyfin"));
    expect(row()).toEqual(expected);
    keys("ArrowDown", "Enter", "ArrowRight", "Escape");
    expect(row()).toEqual(expected);
    expect(focused()).toBe("home-app-jellyfin");
    expect(save).toHaveBeenCalledTimes(1);
  });

  it("keeps manual positions after starring, previews reset and allows Back to undo it", async () => {
    const config = { ...DEFAULT_HOME_CONFIG, appOrder: ["plex", "netflix"] };
    vi.spyOn(v11Bridge, "getHomeConfig").mockResolvedValue({ ok: true, config });
    const save = vi.spyOn(v11Bridge, "saveHomeConfig").mockResolvedValue({ok: true, config: DEFAULT_HOME_CONFIG});
    render(<App/>);
    await waitFor(() => expect(focused()).toBe("home-app-plex"));
    keys("ArrowRight", "ArrowUp", "ArrowRight", "Enter", "ArrowDown");
    expect(focused()).toBe("home-app-netflix");
    expect(row().slice(0, 2)).toEqual(["plex", "netflix"]);
    keys("ArrowDown", "Enter", "ArrowUp");
    expect(row()[0]).toBe("netflix");
    keys("Escape");
    expect(row()[0]).toBe("plex");
    expect(save).not.toHaveBeenCalled();
    keys("ArrowDown", "Enter", "ArrowUp", "Enter");
    await waitFor(() => expect(save).toHaveBeenCalledWith({appOrder: []}));
    expect(row()[0]).toBe("netflix");
    expect(readOrder()).toEqual([]);
  });

  it("keeps the focused app when settings arrive late and discards edits on Home", async () => {
    let resolve!: (value: {ok: boolean; config: typeof DEFAULT_HOME_CONFIG}) => void;
    vi.spyOn(v11Bridge, "getHomeConfig").mockReturnValue(new Promise(r => { resolve = r; }));
    const save = vi.spyOn(v11Bridge, "saveHomeConfig");
    render(<App/>);
    await waitFor(() => expect(focused()).toBe("home-app-youtube"));
    keys("ArrowRight");
    await act(async () => resolve({ ok: true, config: { ...DEFAULT_HOME_CONFIG, appOrder: ["browser"] } }));
    await waitFor(() => expect(row()[0]).toBe("browser"));
    keys("ArrowDown", "Enter", "ArrowLeft", "ArrowLeft", "F1");
    await act(async () => { await new Promise(r => setTimeout(r, 50)); });
    expect(row()[0]).toBe("browser");
    expect(focused()).toBe("home-app-netflix");
    expect(save).not.toHaveBeenCalled();
    expect(screen.queryByText("Reset order")).toBeNull();
  });
});
