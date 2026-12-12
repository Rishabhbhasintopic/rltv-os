import { describe, it, expect, beforeEach, vi } from "vitest";
import fs from "node:fs";
import path from "node:path";

const SONYLIV_JS_PATH = path.resolve(
  __dirname,
  "../../system/app-adapter/chromium-tv-extension/sonyliv_tv.js"
);

function setRect(el: Element, rect: { left: number; top: number; width: number; height: number }) {
  (el as any).getBoundingClientRect = () => ({
    left: rect.left,
    top: rect.top,
    right: rect.left + rect.width,
    bottom: rect.top + rect.height,
    width: rect.width,
    height: rect.height,
    x: rect.left,
    y: rect.top,
    toJSON: () => ({}),
  });
}

function loadSonyLivEngine(url: string) {
  delete (window as any).__RLTV_SONYLIV_TV_ACTIVE__;
  delete (window as any).__RLTV_SONYLIV_TV__;
  delete (window as any).__RLTV_OSK__;
  Object.defineProperty(window, "location", {
    configurable: true,
    value: new URL(url),
  });
  Object.defineProperty(window, "innerWidth", { configurable: true, value: 1920 });
  Object.defineProperty(window, "innerHeight", { configurable: true, value: 1080 });
  const src = fs.readFileSync(SONYLIV_JS_PATH, "utf-8");
  const fn = new Function(src);
  fn();
}

describe("SonyLIV 10-Foot TV Remote Engine (sonyliv_tv.js)", () => {
  beforeEach(() => {
    if ((window as any).__RLTV_SONYLIV_TV__?.destroy) {
      (window as any).__RLTV_SONYLIV_TV__.destroy();
    }
    document.body.innerHTML = "";
    document.documentElement.className = "";
    vi.useFakeTimers();
  });

  it("navigates Hero, Carousel trays, and auto-paginates horizontally with D-pad", () => {
    document.body.innerHTML = `
      <header>
        <a id="nav-home" href="/">Home</a>
        <a id="nav-sports" href="/sports">Sports</a>
      </header>
      <div class="hero-banner">
        <button id="hero-watch">Watch Now</button>
      </div>
      <section class="content-tray" id="tray-1">
        <a id="card-1" class="poster-card" href="/shows/scam-1992">Scam 1992</a>
        <a id="card-2" class="poster-card" href="/shows/gullak">Gullak</a>
        <button id="tray-next" class="slick-next" aria-label="Next">Next</button>
      </section>
    `;

    setRect(document.querySelector("header")!, { left: 0, top: 0, width: 1920, height: 70 });
    setRect(document.getElementById("nav-home")!, { left: 40, top: 15, width: 90, height: 40 });
    setRect(document.getElementById("nav-sports")!, { left: 150, top: 15, width: 90, height: 40 });
    setRect(document.querySelector(".hero-banner")!, { left: 0, top: 80, width: 1920, height: 420 });
    setRect(document.getElementById("hero-watch")!, { left: 80, top: 360, width: 180, height: 52 });
    setRect(document.getElementById("tray-1")!, { left: 0, top: 520, width: 1920, height: 320 });
    setRect(document.getElementById("card-1")!, { left: 60, top: 560, width: 240, height: 160 });
    setRect(document.getElementById("card-2")!, { left: 320, top: 560, width: 240, height: 160 });
    setRect(document.getElementById("tray-next")!, { left: 1840, top: 610, width: 48, height: 48 });

    const nextClick = vi.fn();
    document.getElementById("tray-next")!.addEventListener("click", nextClick);

    loadSonyLivEngine("https://www.sonyliv.com/");
    vi.advanceTimersByTime(500);

    // Initial focus lands on Hero Watch Now CTA
    expect(document.getElementById("hero-watch")!.classList.contains("rltv-sl-focus")).toBe(true);

    // ArrowDown moves into first card of carousel tray
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true, cancelable: true }));
    expect(document.getElementById("card-1")!.classList.contains("rltv-sl-focus")).toBe(true);
    expect(document.getElementById("rltv-sl-title-bar")!.classList.contains("visible")).toBe(true);

    // ArrowRight moves to card-2
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true, cancelable: true }));
    expect(document.getElementById("card-2")!.classList.contains("rltv-sl-focus")).toBe(true);

    // ArrowRight at edge triggers carousel next button pagination
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true, cancelable: true }));
    expect(nextClick).toHaveBeenCalledTimes(1);
  });

  it("traps focus inside login/OTP modal and opens OSK on text input Enter", () => {
    document.body.innerHTML = `
      <div role="dialog" id="login-modal">
        <input id="phone-input" type="tel" placeholder="Mobile Number" />
        <button id="continue-btn">Continue</button>
        <button id="close-btn" aria-label="Close">X</button>
      </div>
    `;
    setRect(document.getElementById("login-modal")!, { left: 500, top: 200, width: 600, height: 400 });
    setRect(document.getElementById("phone-input")!, { left: 560, top: 280, width: 320, height: 48 });
    setRect(document.getElementById("continue-btn")!, { left: 560, top: 360, width: 180, height: 48 });
    setRect(document.getElementById("close-btn")!, { left: 1020, top: 220, width: 40, height: 40 });

    const oskOpen = vi.fn();
    loadSonyLivEngine("https://www.sonyliv.com/");
    (window as any).__RLTV_OSK__ = { open: oskOpen, isOpen: () => false };
    vi.advanceTimersByTime(500);

    expect(document.getElementById("phone-input")!.classList.contains("rltv-sl-focus")).toBe(true);
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
    expect(oskOpen).toHaveBeenCalledTimes(1);

    // Escape closes modal cleanly
    const closeSpy = vi.fn();
    document.getElementById("close-btn")!.addEventListener("click", closeSpy);
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
    expect(closeSpy).toHaveBeenCalledTimes(1);
  });

  it("keeps /watch/* and /live-tv/* playback 100% native with ZERO overlays and ZERO key hijacking", () => {
    document.body.innerHTML = `
      <div class="video-player">
        <video id="sl-video"></video>
        <button id="native-pause">Pause</button>
      </div>
    `;
    setRect(document.getElementById("sl-video")!, { left: 0, top: 0, width: 1920, height: 1080 });
    setRect(document.getElementById("native-pause")!, { left: 80, top: 960, width: 80, height: 44 });

    loadSonyLivEngine("https://www.sonyliv.com/watch/india-vs-australia-live");
    vi.advanceTimersByTime(500);

    expect((window as any).__RLTV_SONYLIV_TV__.isWatchMode()).toBe(true);
    expect(document.getElementById("rltv-sl-title-bar")).toBeNull();
    expect(document.querySelector(".rltv-sl-focus")).toBeNull();

    // Navigation & playback keys MUST NOT be intercepted during playback
    for (const key of ["ArrowRight", "ArrowLeft", "ArrowUp", "ArrowDown", "Enter", " "]) {
      const ev = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true });
      window.dispatchEvent(ev);
      expect(ev.defaultPrevented).toBe(false);
    }
  });
});
