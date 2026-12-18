import React from "react";
import { render, screen, fireEvent, act } from "@testing-library/react";
import { describe, it, expect, beforeEach, vi } from "vitest";
import { App } from "./App";
import { SpatialNavigationEngine } from "./navigation/NavigationEngine";
import { systemBridge } from "./services/systemBridge";

function pressRemoteKey(code: string, key?: string) {
  act(() => {
    fireEvent.keyDown(window, { code, key: key || code });
    fireEvent.keyUp(window, { code, key: key || code });
  });
}

describe("RL TV OS — Minimal UI, Dark Mode, System Volume HUD (0-100%), Audio Output & OSK", () => {
  beforeEach(() => {
    window.history.pushState({}, "", "/");
    localStorage.clear();
  });

  it("1. SpatialNavigationEngine normalizes directional, OK, Back, Home, Menu, and Volume keys", () => {
    const engine = new SpatialNavigationEngine();
    expect(engine.normalizeKey("ArrowUp")).toBe("UP");
    expect(engine.normalizeKey("KEY_DOWN")).toBe("DOWN");
    expect(engine.normalizeKey("Enter")).toBe("OK");
    expect(engine.normalizeKey("Escape")).toBe("BACK");
    expect(engine.normalizeKey("F1")).toBe("HOME");
    expect(engine.normalizeKey("F2")).toBe("MENU");
    expect(engine.normalizeKey("AudioVolumeUp")).toBe("VOL_UP");
    expect(engine.normalizeKey("F10")).toBe("MUTE");
    expect(engine.normalizeKey("F11")).toBe("VOL_DOWN");
    expect(engine.normalizeKey("F12")).toBe("VOL_UP");
  });

  it("leaves physical Mute to evdev and ignores held F10 repeats on Home and Quick controls", async () => {
    const volume = vi.spyOn(systemBridge, "setAudioVolume").mockResolvedValue(null);
    try {
      render(<App />);
      await act(async () => { await new Promise((r) => setTimeout(r, 60)); });
      for (const panel of [false, true]) {
        if (panel) pressRemoteKey("F2");
        expect(Boolean(document.querySelector(".controls-shade"))).toBe(panel);
        volume.mockClear();
        pressRemoteKey("AudioVolumeMute");
        pressRemoteKey("AudioVolumeMute", "VolumeMute");
        expect(volume).not.toHaveBeenCalled();
        fireEvent.keyDown(window, { code: "F10", key: "F10" });
        fireEvent.keyDown(window, { code: "F10", key: "F10", repeat: true });
        fireEvent.keyUp(window, { code: "F10", key: "F10" });
        expect(volume).toHaveBeenCalledTimes(1);
      }
    } finally {
      volume.mockRestore();
    }
  });

  it("2. Renders minimal Home screen with zero dummy data and updates Hero Spotlight on D-pad movement", async () => {
    render(<App />);
    await act(async () => {
      await new Promise((r) => setTimeout(r, 60));
    });

    expect(screen.getByTestId("rltv-root")).toBeInTheDocument();
    expect(screen.getByTestId("home-screen")).toBeInTheDocument();
    expect(document.body.textContent).not.toContain("Tears of Steel");
    expect(document.body.textContent).not.toContain("RishabhsLab-5G");
    expect(document.body.textContent).not.toContain("Continue Watching");

    expect(screen.getByTestId("hero-title").textContent).toBe("YouTube");
    pressRemoteKey("ArrowRight");
    expect(screen.getByTestId("hero-title").textContent).toBe("Netflix");

    pressRemoteKey("ArrowUp");
    pressRemoteKey("ArrowRight");
    pressRemoteKey("Enter");
    expect(document.body.textContent).toContain("Favorited");
  });

  it("3. Switches Light/Dark Mode and sets Volume to 100% with live Volume HUD + Audio Output UI", async () => {
    render(<App />);
    await act(async () => {
      await new Promise((r) => setTimeout(r, 60));
    });

    expect(screen.getByTestId("rltv-root").getAttribute("data-theme")).toBe("light");

    // Open Settings -> Display -> Dark Mode
    act(() => {
      screen.getByTestId("nav-tab-settings").click();
    });
    expect(screen.getByTestId("settings-screen")).toBeInTheDocument();

    act(() => {
      screen.getByTestId("theme-btn-dark").click();
    });
    expect(screen.getByTestId("rltv-root").getAttribute("data-theme")).toBe("dark");
    expect(localStorage.getItem("rltv_theme_v1")).toBe("dark");

    // Open Audio tab -> set Volume to 100% (must NOT cap at 75%)
    act(() => {
      screen.getByTestId("settings-cat-audio").click();
    });
    expect(screen.getByTestId("settings-panel-audio")).toBeInTheDocument();
    expect(screen.getByTestId("audio-sinks-refresh")).toBeInTheDocument();

    act(() => {
      screen.getByTestId("audio-vol-max").click();
    });
    expect(screen.getByTestId("settings-audio-volume-value").textContent).toBe("100%");
    expect(screen.getByTestId("system-volume-osd-value").textContent).toBe("100%");
  });

  it("4. Opens Search tab and types via frosted On-Screen Keyboard using remote keys", async () => {
    render(<App />);
    await act(async () => {
      await new Promise((r) => setTimeout(r, 60));
    });

    act(() => {
      screen.getByTestId("nav-tab-search").click();
    });
    expect(screen.getByTestId("search-screen")).toBeInTheDocument();

    act(() => {
      screen.getByTestId("search-trigger").click();
    });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 50));
    });
    expect(screen.getByTestId("rltv-osk-overlay")).toBeInTheDocument();

    pressRemoteKey("Enter");
    pressRemoteKey("ArrowRight");
    pressRemoteKey("Enter");
    expect(screen.getByTestId("osk-input-preview").textContent).toContain("qw");

    act(() => {
      document.querySelector<HTMLElement>("[data-focus-id=\"osk-key-done\"]")!.click();
    });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 50));
    });
    expect(screen.queryByTestId("rltv-osk-overlay")).not.toBeInTheDocument();
  });

  it("5. Opens Global Quick Menu on F2 and returns Home on F1", async () => {
    render(<App />);
    await act(async () => {
      await new Promise((r) => setTimeout(r, 60));
    });

    pressRemoteKey("F2", "ContextMenu");
    await act(async () => {
      await new Promise((r) => setTimeout(r, 40));
    });
    expect(screen.getByTestId("global-nav-overlay")).toBeInTheDocument();

    pressRemoteKey("F1", "Home");
    await act(async () => {
      await new Promise((r) => setTimeout(r, 40));
    });
    expect(screen.queryByTestId("global-nav-overlay")).not.toBeInTheDocument();
  });

  it("6. Customizes a remote button in Settings -> Remote and executes the assigned task live", async () => {
    render(<App />);
    await act(async () => {
      await new Promise((r) => setTimeout(r, 60));
    });

    act(() => {
      screen.getByTestId("nav-tab-settings").click();
    });
    act(() => {
      screen.getByTestId("settings-cat-remote").click();
    });
    expect(screen.getByTestId("settings-panel-remote")).toBeInTheDocument();

    // Start capture -> press F4 -> bind to Toggle Dark / Light Mode
    act(() => {
      screen.getByTestId("remote-bind-start").click();
    });
    expect(screen.getByTestId("remote-capture-banner")).toBeInTheDocument();

    pressRemoteKey("F4", "F4");
    expect(screen.getByTestId("remote-task-picker")).toBeInTheDocument();

    act(() => {
      screen.getByTestId("remote-task-system:toggle_theme").click();
    });
    expect(screen.getByTestId("remote-binding-F4")).toBeInTheDocument();

    // Now press F4 -> must toggle Dark Mode immediately!
    expect(screen.getByTestId("rltv-root").getAttribute("data-theme")).toBe("light");
    pressRemoteKey("F4", "F4");
    expect(screen.getByTestId("rltv-root").getAttribute("data-theme")).toBe("dark");
  });

  it("7. Opens Settings -> System -> Authentication diagnostics with repair/logs and zero Clear Auth Data action", async () => {
    render(<App />);
    await act(async () => {
      await new Promise((r) => setTimeout(r, 60));
    });

    // Navigate via pure TV remote D-pad keys: Home -> Settings -> System -> Authentication
    const pressKey = (key: string) => {
      fireEvent.keyDown(window, { key, code: key });
      fireEvent.keyUp(window, { key, code: key });
    };
    act(() => {
      pressKey("ArrowUp");
      pressKey("ArrowUp");
      pressKey("ArrowRight");
      pressKey("ArrowRight");
      pressKey("ArrowRight");
      pressKey("Enter");
    });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 60));
    });
    act(() => {
      const system = screen.getByTestId("settings-cat-system");
      const entries = document.querySelectorAll('[data-focus-group="settings-sidebar"]');
      for (let i = 0; i < entries.length && system.dataset.focused !== "true"; i++) pressKey("ArrowDown");
      expect(system).toHaveAttribute("data-focused", "true");
      pressKey("Enter");
    });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 60));
    });
    act(() => {
      pressKey("ArrowRight");
      pressKey("ArrowRight");
      pressKey("Enter");
    });

    expect(screen.getByTestId("settings-panel-authentication")).toBeInTheDocument();
    expect(screen.getByTestId("auth-btn-run-diag")).toBeInTheDocument();
    expect(screen.getByTestId("auth-btn-repair")).toBeInTheDocument();
    expect(screen.getByTestId("auth-btn-logs")).toBeInTheDocument();
    // Explicitly ensure there is NEVER a Clear Authentication Data button
    expect(document.body.textContent).not.toMatch(/Clear Authentication Data/i);
  });

  it("8. Opens Settings -> System -> Remote Access via D-pad and shows SSH info and controls", async () => {
    render(<App />);
    await act(async () => {
      await new Promise((r) => setTimeout(r, 60));
    });
    const pressKey = (key: string) => {
      fireEvent.keyDown(window, { key, code: key });
      fireEvent.keyUp(window, { key, code: key });
    };
    act(() => {
      pressKey("ArrowUp");
      pressKey("ArrowUp");
      pressKey("ArrowRight");
      pressKey("ArrowRight");
      pressKey("ArrowRight");
      pressKey("Enter");
    });
    await act(async () => { await new Promise((r) => setTimeout(r, 60)); });
    act(() => {
      const system = screen.getByTestId("settings-cat-system");
      const entries = document.querySelectorAll('[data-focus-group="settings-sidebar"]');
      for (let i = 0; i < entries.length && system.dataset.focused !== "true"; i++) pressKey("ArrowDown");
      expect(system).toHaveAttribute("data-focused", "true");
      pressKey("Enter");
    });
    await act(async () => { await new Promise((r) => setTimeout(r, 60)); });
    act(() => {
      pressKey("ArrowRight");
      pressKey("ArrowRight");
      pressKey("ArrowRight");
      pressKey("Enter");
    });
    await act(async () => { await new Promise((r) => setTimeout(r, 60)); });

    expect(screen.getByTestId("settings-panel-remote-access")).toBeInTheDocument();
    expect(screen.getByTestId("ssh-btn-enable")).toBeInTheDocument();
    expect(screen.getByTestId("ssh-btn-disable")).toBeInTheDocument();
    expect(screen.getByTestId("ssh-btn-restart")).toBeInTheDocument();
    expect(screen.getByTestId("ssh-command-text").textContent).toContain("ssh rltv@");
  });

  it("9. Opens Settings -> System -> Software Updates via D-pad and exposes the next OTA action and notes", async () => {
    render(<App />);
    await act(async () => {
      await new Promise((r) => setTimeout(r, 60));
    });
    const pressKey = (key: string) => {
      fireEvent.keyDown(window, { key, code: key });
      fireEvent.keyUp(window, { key, code: key });
    };
    act(() => {
      pressKey("ArrowUp");
      pressKey("ArrowUp");
      pressKey("ArrowRight");
      pressKey("ArrowRight");
      pressKey("ArrowRight");
      pressKey("Enter");
    });
    await act(async () => { await new Promise((r) => setTimeout(r, 60)); });
    act(() => {
      const system = screen.getByTestId("settings-cat-system");
      const entries = document.querySelectorAll('[data-focus-group="settings-sidebar"]');
      for (let i = 0; i < entries.length && system.dataset.focused !== "true"; i++) pressKey("ArrowDown");
      expect(system).toHaveAttribute("data-focused", "true");
      pressKey("Enter");
    });
    await act(async () => { await new Promise((r) => setTimeout(r, 60)); });
    act(() => {
      pressKey("ArrowRight");
      pressKey("ArrowRight");
      pressKey("ArrowRight");
      pressKey("ArrowRight");
      pressKey("Enter");
    });
    await act(async () => { await new Promise((r) => setTimeout(r, 60)); });

    expect(screen.getByTestId("settings-panel-ota")).toBeInTheDocument();
    expect(screen.getByTestId("ota-btn-check")).toBeInTheDocument();
    expect(screen.queryByTestId("ota-btn-download")).not.toBeInTheDocument();
    expect(screen.queryByTestId("ota-btn-install")).not.toBeInTheDocument();
    expect(screen.queryByTestId("ota-btn-restart")).not.toBeInTheDocument();
    expect(screen.getByTestId("ota-btn-notes")).toBeInTheDocument();
    expect(screen.getByTestId("ota-channel-stable")).toBeInTheDocument();
    expect(screen.getByTestId("ota-channel-beta")).toBeInTheDocument();
    expect(screen.getByTestId("ota-channel-development")).toBeInTheDocument();
    expect(screen.getByTestId("ota-btn-autocheck")).toBeInTheDocument();
    expect(screen.getByTestId("ota-release-notes-box")).toBeVisible();
  });

  it("10. Selects Omarchy-inspired Light & Dark wallpapers and configures/previews/wakes the Clock & Running Waves Screensaver", () => {
    render(<App />);

    // Open Settings -> Display (default category)
    fireEvent.click(screen.getByTestId("nav-tab-settings"));
    expect(screen.getByTestId("wallpaper-selector")).toBeInTheDocument();

    // Light Mode: verify all 6 Light wallpapers are offered and switching updates the active Light wallpaper
    expect(screen.getByTestId("wallpaper-opt-light-silk")).toBeInTheDocument();
    expect(screen.getByTestId("wallpaper-opt-light-latte")).toBeInTheDocument();
    expect(screen.getByTestId("wallpaper-opt-light-nord")).toBeInTheDocument();
    expect(screen.getByTestId("wallpaper-opt-light-everforest")).toBeInTheDocument();
    expect(screen.getByTestId("wallpaper-opt-light-tokyo")).toBeInTheDocument();
    expect(screen.getByTestId("wallpaper-opt-light-rosepine")).toBeInTheDocument();

    fireEvent.click(screen.getByTestId("wallpaper-opt-light-nord"));
    expect(screen.getByTestId("active-wallpaper-light")).toHaveAttribute("src", "/wallpapers/light-nord.jpg");

    // Switch to Dark Mode: verify all 6 Dark wallpapers are offered and switching updates active Dark wallpaper
    fireEvent.click(screen.getByTestId("theme-btn-dark"));
    expect(screen.getByTestId("wallpaper-opt-dark-silk")).toBeInTheDocument();
    expect(screen.getByTestId("wallpaper-opt-dark-tokyo")).toBeInTheDocument();
    expect(screen.getByTestId("wallpaper-opt-dark-catppuccin")).toBeInTheDocument();
    expect(screen.getByTestId("wallpaper-opt-dark-nord")).toBeInTheDocument();
    expect(screen.getByTestId("wallpaper-opt-dark-everforest")).toBeInTheDocument();
    expect(screen.getByTestId("wallpaper-opt-dark-rosepine")).toBeInTheDocument();

    fireEvent.click(screen.getByTestId("wallpaper-opt-dark-tokyo"));
    expect(screen.getByTestId("active-wallpaper-dark")).toHaveAttribute("src", "/wallpapers/dark-tokyo.jpg");
    // Switching back to Light Mode remembers Nordic Frost independently
    fireEvent.click(screen.getByTestId("theme-btn-light"));
    expect(screen.getByTestId("active-wallpaper-light")).toHaveAttribute("src", "/wallpapers/light-nord.jpg");

    // Configure Ambient Screensaver start time (change from 5 min -> 2 min -> Off -> 1 min)
    expect(screen.getByTestId("screensaver-settings")).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("screensaver-timeout-120"));
    expect(screen.getByTestId("screensaver-timeout-label").textContent).toBe("2 min");
    fireEvent.click(screen.getByTestId("screensaver-timeout-0"));
    expect(screen.getByTestId("screensaver-timeout-label").textContent).toBe("Off");
    fireEvent.click(screen.getByTestId("screensaver-timeout-60"));
    expect(screen.getByTestId("screensaver-timeout-label").textContent).toBe("1 min");

    // Preview Screensaver -> Clock & Running Waves canvas appear
    fireEvent.click(screen.getByTestId("screensaver-preview-btn"));
    expect(screen.getByTestId("ambient-screensaver")).toBeInTheDocument();
    expect(screen.getByTestId("screensaver-clock-time")).toBeInTheDocument();
    expect(screen.getByTestId("screensaver-clock-date")).toBeInTheDocument();
    expect(screen.getByTestId("screensaver-waves-canvas")).toBeInTheDocument();

    // Pressing any key wakes and dismisses the screensaver cleanly
    fireEvent.keyDown(window, { key: "ArrowRight", code: "ArrowRight" });
    expect(screen.queryByTestId("ambient-screensaver")).not.toBeInTheDocument();
  });

  it("11. Controls Auto/Manual Night Mode schedule, TV Brightness dimmer, and HDMI-CEC TV controls", () => {
    render(<App />);

    // Quick Night Mode button in top header cycles Day -> Night -> Auto -> Day
    const quickBtn = screen.getByTestId("quick-night-mode-btn");
    expect(quickBtn).toBeInTheDocument();
    fireEvent.click(quickBtn);
    expect(screen.getByTestId("rltv-root")).toHaveAttribute("data-theme", "dark");
    fireEvent.click(quickBtn);
    expect(quickBtn.textContent).toContain("Auto");

    // Open Settings -> Display
    fireEvent.click(screen.getByTestId("nav-tab-settings"));
    expect(screen.getByTestId("night-schedule-panel")).toBeInTheDocument();

    // Switch between Sunset->Sunrise and Custom Hours (8 PM -> 7 AM)
    fireEvent.click(screen.getByTestId("night-sched-solar"));
    expect(screen.getByTestId("night-solar-summary")).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("night-sched-custom"));
    fireEvent.click(screen.getByTestId("night-preset-20:00-07:00"));
    expect(screen.getByTestId("night-start-label").textContent).toBe("20:00");
    expect(screen.getByTestId("night-end-label").textContent).toBe("07:00");

    // TV Brightness controls update displayed value and software dimmer opacity
    expect(screen.getByTestId("tv-brightness-panel")).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("brightness-preset-40"));
    expect(screen.getByTestId("tv-brightness-value").textContent).toBe("40%");
    expect(screen.getByTestId("launcher-brightness-dimmer")).toHaveStyle({ opacity: "0.6" });
    fireEvent.click(screen.getByTestId("brightness-preset-100"));
    expect(screen.getByTestId("tv-brightness-value").textContent).toBe("100%");

    // HDMI-CEC TV Control panel toggles & actions work cleanly
    expect(screen.getByTestId("hdmi-cec-panel")).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("cec-toggle-volume"));
    expect(screen.getByTestId("cec-toggle-volume").textContent).toContain("OFF");
    fireEvent.click(screen.getByTestId("cec-action-wake"));
    expect(screen.getByTestId("hdmi-cec-feedback")).toBeInTheDocument();
  });

  it("12. Opens Quick Control Panel from top bar and controls theme, wallpaper, volume, brightness, and screensaver", () => {
    render(<App />);

    // Open Quick Control Panel via top bar Controls button
    fireEvent.click(screen.getByTestId("quick-control-panel-btn"));
    expect(screen.getByTestId("quick-control-panel")).toBeInTheDocument();

    // Switch to Night Mode + cycle wallpaper right inside Quick Control Panel
    fireEvent.click(screen.getByTestId("qcp-mode-dark"));
    expect(screen.getByTestId("rltv-root")).toHaveAttribute("data-theme", "dark");
    fireEvent.click(screen.getByTestId("qcp-next-wallpaper"));
    expect(screen.getByTestId("active-wallpaper-dark")).toHaveAttribute("src", "/wallpapers/dark-tokyo.jpg");

    // Adjust TV Brightness & Volume inside Quick Control Panel
    fireEvent.click(screen.getByTestId("qcp-bright-70"));
    expect(screen.getByTestId("qcp-brightness-value").textContent).toBe("70%");
    fireEvent.click(screen.getByTestId("qcp-vol-mute"));
    expect(screen.getByTestId("qcp-volume-value").textContent).toBe("Muted");

    // Start Screensaver directly from Quick Control Panel -> panel closes & screensaver opens
    fireEvent.click(screen.getByTestId("qcp-screensaver"));
    expect(screen.queryByTestId("quick-control-panel")).not.toBeInTheDocument();
    expect(screen.getByTestId("ambient-screensaver")).toBeInTheDocument();
  });

  it("13. Presents ONE unified Smart TV interface with zero separate Android, Voice, Watchlist, Web Apps, or Store sections", () => {
    render(<App />);
    expect(screen.getByTestId("home-greeting-strip")).toBeInTheDocument();
    expect(screen.getByTestId("home-health-pill")).toBeInTheDocument();

    // Only 4 clean commercial Smart TV top tabs: Home, Apps, Search, Settings
    expect(screen.getByTestId("nav-tab-home")).toBeInTheDocument();
    expect(screen.getByTestId("nav-tab-apps")).toBeInTheDocument();
    expect(screen.getByTestId("nav-tab-search")).toBeInTheDocument();
    expect(screen.getByTestId("nav-tab-settings")).toBeInTheDocument();
    expect(screen.queryByTestId("nav-tab-android")).not.toBeInTheDocument();
    expect(screen.queryByTestId("voice-mic-btn")).not.toBeInTheDocument();
    expect(screen.queryByTestId("nav-tab-watchlist")).not.toBeInTheDocument();
    expect(screen.queryByTestId("nav-tab-websites")).not.toBeInTheDocument();
    expect(screen.queryByTestId("nav-tab-store")).not.toBeInTheDocument();

    // Home screen never exposes "Waydroid" or runtime details to ordinary users
    expect(document.body.textContent).not.toMatch(/Waydroid/i);

    fireEvent.click(screen.getByTestId("nav-tab-settings"));
    expect(screen.queryByTestId("settings-cat-android")).not.toBeInTheDocument();
    expect(screen.queryByTestId("settings-cat-voice")).not.toBeInTheDocument();
    expect(screen.queryByTestId("settings-cat-websites")).not.toBeInTheDocument();
  });

  it("14. Provides zone-isolated Settings D-pad navigation across all 12 unified categories without weird jumps", async () => {
    render(<App />);
    await act(async () => { await new Promise((r) => setTimeout(r, 60)); });

    const pressKey = (key: string) => {
      fireEvent.keyDown(window, { key, code: key });
      fireEvent.keyUp(window, { key, code: key });
    };

    fireEvent.click(screen.getByTestId("nav-tab-settings"));
    expect(screen.getByTestId("settings-screen")).toBeInTheDocument();

    const expectedCats = [
      "display",
      "audio",
      "screensaver",
      "network",
      "remote",
      "system",
      "applications",
      "streaming",
      "connectivity",
      "smarthome",
      "performance",
      "updates",
      "diagnostics"
    ];
    for (const c of expectedCats) {
      expect(screen.getByTestId(`settings-cat-${c}`)).toBeInTheDocument();
    }

    act(() => {
      pressKey("ArrowUp");
      pressKey("ArrowUp");
      pressKey("ArrowRight");
      pressKey("ArrowRight");
      pressKey("ArrowRight");
      pressKey("Enter");
    });
    await act(async () => { await new Promise((r) => setTimeout(r, 40)); });
    act(() => {
      pressKey("ArrowDown");
    });
    expect(screen.getByTestId("settings-panel-audio")).toBeInTheDocument();

    act(() => {
      pressKey("ArrowRight");
    });
    const inContent = document.querySelector('[data-focused="true"]');
    expect(inContent?.closest('[data-focus-zone="settings-content"]')).not.toBeNull();

    act(() => {
      pressKey("ArrowDown");
    });
    const stillInContent = document.querySelector('[data-focused="true"]');
    expect(stillInContent?.closest('[data-focus-zone="settings-content"]')).not.toBeNull();

    act(() => {
      pressKey("Escape");
    });
    const backOnSidebar = document.querySelector('[data-focused="true"]');
    expect(backOnSidebar?.getAttribute("data-focus-id")).toBe("settings-cat-audio");
  });

  it("15. Supports hiding Home sections and switching Ambient Screensaver modes from Settings -> Display", () => {
    render(<App />);
    fireEvent.click(screen.getByTestId("nav-tab-settings"));
    fireEvent.click(screen.getByTestId("screensaver-mode-weather"));
    fireEvent.click(screen.getByTestId("home-sec-toggle-hero"));
    expect(screen.getByTestId("home-sec-toggle-hero").textContent).toBe("Hidden");

    fireEvent.click(screen.getByTestId("nav-tab-home"));
    expect(screen.queryByTestId("hero-title")).not.toBeInTheDocument();
    expect(screen.getByTestId("home-app-youtube")).toBeInTheDocument();
  });

  it("16. Offers eleven TV apps directly and keeps diagnostics free of runtime controls", () => {
    render(<App />);
    fireEvent.click(screen.getByTestId("nav-tab-settings"));
    fireEvent.click(screen.getByTestId("settings-cat-applications"));
    expect(screen.getAllByTestId(/^manage-open-/)).toHaveLength(11);
    expect(screen.getByTestId("manage-open-mirror")).toHaveAccessibleName("Open Screen Mirroring");
    expect(screen.getByTestId("manage-open-youtube")).toHaveAccessibleName("Open YouTube");
    expect(screen.getByTestId("manage-open-kodi")).toBeInTheDocument();
    expect(screen.getByTestId("toggle-resume-last-app")).toBeInTheDocument();
    expect(screen.queryByTestId("apps-provision-youtube-btn")).not.toBeInTheDocument();
    expect(document.querySelector('input[type="file"]')).toBeNull();
    expect(screen.queryByTestId("apps-add-toggle-btn")).not.toBeInTheDocument();
    fireEvent.click(screen.getByTestId("settings-cat-diagnostics"));
    expect(screen.getByTestId("diag-db-backup-btn")).toBeInTheDocument();
    expect(screen.queryByTestId("advanced-runtime-diagnostics")).not.toBeInTheDocument();
    expect(screen.queryByTestId("diag-runtime-init-btn")).not.toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/Waydroid|Android|APK installer/i);
  });
});
