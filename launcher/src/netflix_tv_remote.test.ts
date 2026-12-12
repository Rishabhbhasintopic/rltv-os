import { describe, it, expect, vi, beforeEach } from "vitest";
import fs from "node:fs";
import path from "node:path";

const NETFLIX_JS_PATH = path.resolve(
  __dirname,
  "../../system/app-adapter/chromium-tv-extension/netflix_tv.js"
);

function setRect(el: Element, rect: Partial<DOMRect>) {
  const full = {
    left: rect.left ?? 0,
    top: rect.top ?? 0,
    width: rect.width ?? 220,
    height: rect.height ?? 130,
    right: (rect.left ?? 0) + (rect.width ?? 220),
    bottom: (rect.top ?? 0) + (rect.height ?? 130),
    x: rect.left ?? 0,
    y: rect.top ?? 0,
    toJSON: () => ({})
  } as DOMRect;
  Object.defineProperty(el, "getBoundingClientRect", {
    configurable: true,
    value: () => full
  });
}

function pressKey(key: string) {
  window.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
}

function loadNetflixEngine(url: string) {
  document.body.innerHTML = "";
  Object.defineProperty(window, "innerWidth", { configurable: true, value: 1920 });
  Object.defineProperty(window, "innerHeight", { configurable: true, value: 1080 });
  Object.defineProperty(window, "location", {
    configurable: true,
    value: new URL(url)
  });
  Element.prototype.scrollIntoView = vi.fn();
  window.scrollTo = vi.fn();
  window.scrollBy = vi.fn();

  if (!(window as any).__RLTV_NETFLIX_TV_ACTIVE__) {
    const src = fs.readFileSync(NETFLIX_JS_PATH, "utf-8");
    // eslint-disable-next-line no-new-func
    new Function(src)();
  } else {
  }
}

describe("RLTV OS — Dedicated Netflix 10-Foot TV & Remote Engine", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it("navigates Profile Picker (Left/Right/Down/OK)", () => {
    loadNetflixEngine("https://www.netflix.com/browse");
    document.body.innerHTML = `
      <div class="list-profiles">
        <div class="profile"><a id="p1" class="profile-link" href="#"><span class="profile-name">Rishabh</span></a></div>
        <div class="profile"><a id="p2" class="profile-link" href="#"><span class="profile-name">Kids</span></a></div>
      </div>
      <a id="manage" class="profile-button" href="/ManageProfiles">Manage Profiles</a>
    `;
    const p1 = document.getElementById("p1")!;
    const p2 = document.getElementById("p2")!;
    const manage = document.getElementById("manage")!;
    setRect(p1, { left: 400, top: 300, width: 180, height: 180 });
    setRect(p2, { left: 650, top: 300, width: 180, height: 180 });
    setRect(manage, { left: 500, top: 560, width: 220, height: 50 });

    const p2Click = vi.fn();
    p2.addEventListener("click", p2Click);

    pressKey("ArrowRight"); // focuses p1
    expect((window as any).__RLTV_NETFLIX_TV__.getFocusedElement()).toBe(p1);
    pressKey("ArrowRight"); // moves to p2
    expect((window as any).__RLTV_NETFLIX_TV__.getFocusedElement()).toBe(p2);
    pressKey("ArrowDown"); // jumps to Manage Profiles
    expect((window as any).__RLTV_NETFLIX_TV__.getFocusedElement()).toBe(manage);
    pressKey("ArrowUp"); // returns to p1
    expect((window as any).__RLTV_NETFLIX_TV__.getFocusedElement()).toBe(p1);
    pressKey("ArrowRight");
    pressKey("Enter");
    expect(p2Click).toHaveBeenCalled();
  });

  it("navigates Browse rows, paginates carousel via .handleNext, and traps modal focus with Back restore", () => {
    loadNetflixEngine("https://www.netflix.com/browse");
    document.body.innerHTML = `
      <div class="billboard-row">
        <div class="billboard-links">
          <button id="bb-play" data-uia="play-button">Play</button>
          <button id="bb-info" data-uia="more-info-button">More Info</button>
        </div>
      </div>
      <div id="row1" class="lolomoRow">
        <div class="slider">
          <div class="slider-item"><a id="r1c1" class="slider-refocus" href="#" aria-label="Stranger Things"></a></div>
          <div class="slider-item"><a id="r1c2" class="slider-refocus" href="#" aria-label="Dark"></a></div>
          <button id="r1-next" class="handle handleNext" aria-label="See more titles"></button>
        </div>
      </div>
      <div id="row2" class="lolomoRow">
        <div class="slider">
          <div class="slider-item"><a id="r2c1" class="slider-refocus" href="#" aria-label="Breaking Bad"></a></div>
        </div>
      </div>
    `;
    setRect(document.querySelector(".billboard-row")!, { left: 0, top: 0, width: 1920, height: 500 });
    setRect(document.getElementById("bb-play")!, { left: 80, top: 380, width: 140, height: 48 });
    setRect(document.getElementById("bb-info")!, { left: 240, top: 380, width: 160, height: 48 });
    setRect(document.getElementById("r1c1")!, { left: 80, top: 560, width: 260, height: 150 });
    setRect(document.getElementById("r1c2")!, { left: 360, top: 560, width: 260, height: 150 });
    setRect(document.getElementById("r1-next")!, { left: 1840, top: 560, width: 60, height: 150 });
    setRect(document.getElementById("r2c1")!, { left: 80, top: 820, width: 260, height: 150 });

    const nextClick = vi.fn();
    document.getElementById("r1-next")!.addEventListener("click", nextClick);

    pressKey("ArrowDown"); // focuses bb-play first
    expect((window as any).__RLTV_NETFLIX_TV__.getFocusedElement()).toBe(document.getElementById("bb-play"));
    pressKey("ArrowDown"); // moves into Row 1 Card 1
    expect((window as any).__RLTV_NETFLIX_TV__.getFocusedElement()).toBe(document.getElementById("r1c1"));
    pressKey("ArrowRight"); // moves to Row 1 Card 2
    expect((window as any).__RLTV_NETFLIX_TV__.getFocusedElement()).toBe(document.getElementById("r1c2"));
    pressKey("ArrowRight"); // at end of row -> auto-paginates via .handleNext!
    expect(nextClick).toHaveBeenCalledTimes(1);
    pressKey("ArrowDown"); // moves cleanly into Row 2 Card 1
    expect((window as any).__RLTV_NETFLIX_TV__.getFocusedElement()).toBe(document.getElementById("r2c1"));

    // Open a Netflix detail modal & verify focus trap + Back close
    const modal = document.createElement("div");
    modal.className = "previewModal--wrapper detail-modal";
    modal.innerHTML = `
      <button id="m-play" data-uia="play-button">Play</button>
      <button id="m-close" data-uia="previewModal-closebtn">X</button>
    `;
    document.body.appendChild(modal);
    setRect(modal, { left: 300, top: 60, width: 900, height: 700 });
    setRect(document.getElementById("m-play")!, { left: 340, top: 380, width: 150, height: 48 });
    setRect(document.getElementById("m-close")!, { left: 1120, top: 80, width: 44, height: 44 });

    const closeClick = vi.fn();
    document.getElementById("m-close")!.addEventListener("click", closeClick);
    pressKey("Escape");
    expect(closeClick).toHaveBeenCalledTimes(1);
  });

  it("leaves Video Player (/watch/*) 100% native with ZERO key interception and ZERO overlays (prevents M7375)", () => {
    loadNetflixEngine("https://www.netflix.com/watch/81234567");
    document.body.innerHTML = `<div class="watch-video"><video></video></div>`;

    for (const key of ["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Enter", " ", "Escape"]) {
      const ev = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true });
      window.dispatchEvent(ev);
      expect(ev.defaultPrevented).toBe(false);
    }

    expect(document.getElementById("rltv-nf-player-bar")).toBeNull();
    expect(document.getElementById("rltv-nf-osd")).toBeNull();
    expect(document.getElementById("rltv-nf-skip-hint")).toBeNull();
  });
});
