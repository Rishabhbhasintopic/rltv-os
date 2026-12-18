import { afterEach, vi } from "vitest";
import fs from "node:fs";
import path from "node:path";

const source = fs.readFileSync(path.resolve(__dirname,
  "../../system/app-adapter/chromium-tv-extension/navigation.js"), "utf-8");
let dispose: (() => void) | undefined;

export function loadNavigation(url: string, keyboard: (el: HTMLElement) => void = vi.fn()) {
  Object.defineProperty(window, "innerWidth", { configurable: true, value: 1920 });
  Object.defineProperty(window, "innerHeight", { configurable: true, value: 1080 });
  const create = new Function("location", "globalThis", source + "\nreturn globalThis.createRLTVNavigation;")(new URL(url), {});
  const nav = create({keyboard,home:vi.fn()});
  const handler = (e: KeyboardEvent) => {
    if (nav.handleKey(e)) e.preventDefault();
  };
  window.addEventListener("keydown",handler);
  dispose = () => {
    window.removeEventListener("keydown",handler);
    nav.destroy();
  };
}

afterEach(() => {
  dispose?.();
  dispose = undefined;
  vi.useRealTimers();
  document.documentElement.className = "";
});
