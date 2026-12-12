/**
 * RL TV OS — Clean Universal Companion Content Script (v2.0)
 * - Zero permanent overlay bar on streaming apps (edge-to-edge fullscreen).
 * - Zero direct localhost/127.0.0.1 calls from page origin (uses MV3 background.js),
 *   so Chromium never prompts "access other apps and services on this device".
 * - Auto-hiding sleek System-Wide Volume HUD.
 * - Custom remote button bindings active inside every app.
 * - Auto-showing Remote On-Screen Keyboard on input focus / F3.
 */
(function () {
  if (window.__RLTV_EXTENSION_ACTIVE__) return;
  window.__RLTV_EXTENSION_ACTIVE__ = true;

  if (
    window.location.hostname === "127.0.0.1" &&
    window.location.port === "8765"
  ) {
    return;
  }

  let currentSpatialEl = null;
  let activeInputEl = null;
  let oskOpen = false;
  let forwardedSubmit = null;
  let oskRow = 0;
  let oskCol = 0;
  let rltvTheme = "light";
  let customBindings = {};
  let volHudTimer = null;

  const style = document.createElement("style");
  style.textContent = `
    .rltv-spatial-focus {
      outline: max(3px, .28vw) solid #ffb06d !important;
      outline-offset: 4px !important;
      scroll-margin: 5vh 2vw !important;
      box-shadow: 0 10px 26px rgba(0, 0, 0, 0.55) !important;
    }
    #rltv-sys-vol-hud {
      position: fixed !important;
      top: 72px !important;
      left: 50% !important;
      transform: translateX(-50%) translateY(-16px) scale(0.96) !important;
      opacity: 0 !important;
      pointer-events: none !important;
      z-index: 2147483647 !important;
      min-width: 280px !important;
      max-width: 380px !important;
      padding: 12px 18px !important;
      border-radius: 999px !important;
      font-family: -apple-system, BlinkMacSystemFont, "Inter", "Segoe UI", Roboto, sans-serif !important;
      display: flex !important;
      align-items: center !important;
      gap: 14px !important;
      backdrop-filter: blur(22px) saturate(1.4) !important;
      -webkit-backdrop-filter: blur(22px) saturate(1.4) !important;
      transition: opacity 220ms cubic-bezier(0.22, 1, 0.36, 1), transform 260ms cubic-bezier(0.22, 1, 0.36, 1) !important;
    }
    #rltv-sys-vol-hud.rltv-hud-visible {
      opacity: 1 !important;
      transform: translateX(-50%) translateY(0) scale(1) !important;
    }
    #rltv-sys-vol-hud.rltv-hud-light {
      background: rgba(255, 255, 255, 0.9) !important;
      color: #09090b !important;
      border: 1px solid rgba(255, 255, 255, 0.95) !important;
      box-shadow: 0 14px 36px rgba(15, 23, 42, 0.16) !important;
    }
    #rltv-sys-vol-hud.rltv-hud-dark {
      background: rgba(18, 20, 28, 0.92) !important;
      color: #fafafa !important;
      border: 1px solid rgba(255, 255, 255, 0.14) !important;
      box-shadow: 0 16px 40px rgba(0, 0, 0, 0.55) !important;
    }
    .rltv-hud-track {
      flex: 1 !important;
      height: 6px !important;
      border-radius: 999px !important;
      overflow: hidden !important;
      background: rgba(113, 113, 122, 0.25) !important;
    }
    .rltv-hud-fill {
      height: 100% !important;
      border-radius: 999px !important;
      transition: width 180ms cubic-bezier(0.22, 1, 0.36, 1) !important;
    }
    #rltv-sys-vol-hud.rltv-hud-light .rltv-hud-fill { background: #09090b !important; }
    #rltv-sys-vol-hud.rltv-hud-dark .rltv-hud-fill { background: #ffffff !important; }
    #rltv-inline-osk {
      position: fixed;
      left: 50%;
      bottom: 18px;
      transform: translateX(-50%);
      z-index: 2147483647;
      width: min(92vw, 122vh);
      background: rgba(18, 20, 26, 0.96);
      border: 1px solid rgba(255, 255, 255, 0.18);
      border-radius: 22px;
      padding: 16px;
      box-shadow: 0 24px 60px rgba(0, 0, 0, 0.85);
      backdrop-filter: blur(20px);
      font-family: -apple-system, BlinkMacSystemFont, "Inter", system-ui, sans-serif;
      color: #f4f4f5;
      display: none;
    }
    #rltv-inline-osk.visible { display: block; }
    .rltv-osk-grid {
      display: grid;
      grid-template-columns: repeat(10, 1fr);
      gap: 6px;
      margin-top: 10px;
    }
    .rltv-osk-key {
      background: rgba(255, 255, 255, 0.08);
      color: #f4f4f5;
      border: 1px solid rgba(255, 255, 255, 0.1);
      border-radius: 10px;
      padding: 1.25vh 4px;
      text-align: center;
      font-size: max(15px, 2.2vh);
      font-weight: 600;
      cursor: pointer;
    }
    .rltv-osk-key.focused {
      background: #ffffff !important;
      color: #09090b !important;
      font-weight: 800;
    }
  `;
  (document.head || document.documentElement).appendChild(style);

  // Auto-hiding System-Wide Volume HUD
  const volHud = document.createElement("div");
  volHud.id = "rltv-sys-vol-hud";
  volHud.className = "rltv-hud-light";
  volHud.innerHTML = `
    <span id="rltv-hud-icon" style="font-size:17px;line-height:1;">🔊</span>
    <div style="flex:1;display:flex;flex-direction:column;gap:4px;min-width:160px;">
      <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;">
        <span id="rltv-hud-sink" style="font-size:11px;font-weight:600;opacity:0.7;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:190px;">System Audio</span>
        <span id="rltv-hud-pct" style="font-size:12px;font-weight:700;font-variant-numeric:tabular-nums;">80%</span>
      </div>
      <div class="rltv-hud-track"><div id="rltv-hud-fill" class="rltv-hud-fill" style="width:80%;"></div></div>
    </div>
  `;
  (document.body || document.documentElement).appendChild(volHud);

  function showSystemVolumeHud(vol, muted, sinkName, theme) {
    if (theme === "dark" || theme === "light") rltvTheme = theme;
    const pct = Math.max(0, Math.min(100, Math.round(Number(vol) || 0)));
    volHud.classList.toggle("rltv-hud-dark", rltvTheme === "dark");
    volHud.classList.toggle("rltv-hud-light", rltvTheme !== "dark");
    const iconEl = document.getElementById("rltv-hud-icon");
    const pctEl = document.getElementById("rltv-hud-pct");
    const fillEl = document.getElementById("rltv-hud-fill");
    const sinkEl = document.getElementById("rltv-hud-sink");
    if (iconEl) iconEl.textContent = (muted || pct === 0) ? "🔇" : (pct < 45 ? "🔉" : "🔊");
    if (pctEl) pctEl.textContent = muted ? "Muted" : `${pct}%`;
    if (fillEl) fillEl.style.width = `${muted ? 0 : pct}%`;
    if (sinkEl) sinkEl.textContent = sinkName || "System Audio";
    volHud.classList.add("rltv-hud-visible");
    if (volHudTimer) clearTimeout(volHudTimer);
    volHudTimer = setTimeout(() => volHud.classList.remove("rltv-hud-visible"), 2200);
  }

  // On-Screen Keyboard (only visible on input focus or F3 / custom OSK key)
  let oskMode = "lower"; // "lower" | "upper" | "symbols"
  const OSK_LAYOUTS = {
    lower: [
      ["1", "2", "3", "4", "5", "6", "7", "8", "9", "0"],
      ["q", "w", "e", "r", "t", "y", "u", "i", "o", "p"],
      ["a", "s", "d", "f", "g", "h", "j", "k", "l", "@"],
      ["SHIFT", "z", "x", "c", "v", "b", "n", "m", ".", "_"],
      ["!@#", "SPACE", "BACKSPACE", "CLEAR", ".com", "ENTER", "CLOSE"]
    ],
    upper: [
      ["1", "2", "3", "4", "5", "6", "7", "8", "9", "0"],
      ["Q", "W", "E", "R", "T", "Y", "U", "I", "O", "P"],
      ["A", "S", "D", "F", "G", "H", "J", "K", "L", "@"],
      ["shift", "Z", "X", "C", "V", "B", "N", "M", "-", "_"],
      ["!@#", "SPACE", "BACKSPACE", "CLEAR", ".com", "ENTER", "CLOSE"]
    ],
    symbols: [
      ["!", "@", "#", "$", "%", "^", "&", "*", "(", ")"],
      ["-", "_", "=", "+", "[", "]", "{", "}", "/", "?"],
      [":", ";", "~", "`", "|", "\\", "<", ">", ",", "."],
      ["abc", "'", "\"", "1", "2", "3", "4", "5", "6", "7"],
      ["abc", "SPACE", "BACKSPACE", "CLEAR", ".com", "ENTER", "CLOSE"]
    ]
  };
  function getOskRows() {
    return OSK_LAYOUTS[oskMode] || OSK_LAYOUTS.lower;
  }

  const osk = document.createElement("div");
  osk.id = "rltv-inline-osk";
  osk.innerHTML = `
    <div style="display:flex;justify-content:space-between;align-items:center;font-size:12px;color:#a1a1aa;">
      <span><strong style="color:#fff;">On-Screen Keyboard</strong> — Arrows &amp; Enter</span>
      <span id="rltv-osk-preview" style="color:#fff;font-family:monospace;font-size:14px;"></span>
    </div>
    <div id="rltv-osk-rows"></div>
  `;
  (document.body || document.documentElement).appendChild(osk);

  function renderOskKeys() {
    const container = document.getElementById("rltv-osk-rows");
    const preview = document.getElementById("rltv-osk-preview");
    if (!container) return;
    if (preview) {
      const isPw = activeInputEl && (activeInputEl.type || "").toLowerCase() === "password";
      const rawVal = activeInputEl ? (activeInputEl.value || "") : "";
      preview.textContent = isPw ? "•".repeat(rawVal.length) : rawVal;
    }
    container.innerHTML = "";
    getOskRows().forEach((row, rIdx) => {
      const rowDiv = document.createElement("div");
      rowDiv.className = "rltv-osk-grid";
      if (row.length < 10) rowDiv.style.gridTemplateColumns = `repeat(${row.length}, 1fr)`;
      row.forEach((keyLabel, cIdx) => {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "rltv-osk-key" + (rIdx === oskRow && cIdx === oskCol ? " focused" : "");
        btn.textContent = keyLabel;
        btn.addEventListener("click", () => triggerOskKey(keyLabel));
        rowDiv.appendChild(btn);
      });
      container.appendChild(rowDiv);
    });
  }

  function showOsk(inputEl) {
    activeInputEl = inputEl || activeInputEl;
    oskOpen = true;
    oskRow = 1;
    oskCol = 0;
    const low = activeInputEl && activeInputEl.getBoundingClientRect().top > innerHeight / 2;
    osk.style.top = low ? "3vh" : "auto";
    osk.style.bottom = low ? "auto" : "3vh";
    osk.classList.add("visible");
    renderOskKeys();
  }

  function hideOsk() {
    oskOpen = false;
    osk.classList.remove("visible");
  }
  window.__RLTV_OSK__ = {
    open: showOsk,
    close: hideOsk,
    isOpen: () => oskOpen
  };

  function setNativeValue(el, val) {
    if (!el) return;
    const proto = Object.getPrototypeOf(el);
    const desc = Object.getOwnPropertyDescriptor(proto, "value") || Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value");
    if (desc && desc.set) desc.set.call(el, val);
    else el.value = val;
    el.dispatchEvent(new Event("input", { bubbles: true }));
    el.dispatchEvent(new Event("change", { bubbles: true }));
  }

  function triggerOskKey(keyLabel) {
    if (keyLabel === "CLOSE") { hideOsk(); return; }
    if (keyLabel === "SHIFT") { oskMode = "upper"; renderOskKeys(); return; }
    if (keyLabel === "shift" || keyLabel === "abc") { oskMode = "lower"; renderOskKeys(); return; }
    if (keyLabel === "!@#") { oskMode = "symbols"; renderOskKeys(); return; }
    if (!activeInputEl) return;
    const cur = activeInputEl.value || "";
    if (keyLabel === "BACKSPACE") setNativeValue(activeInputEl, cur.slice(0, -1));
    else if (keyLabel === "CLEAR") setNativeValue(activeInputEl, "");
    else if (keyLabel === "SPACE") setNativeValue(activeInputEl, cur + " ");
    else if (keyLabel === "ENTER") {
      hideOsk();
      const form = activeInputEl.closest("form");
      if (form) form.requestSubmit ? form.requestSubmit() : form.submit();
      else {
        const submit = new KeyboardEvent("keydown", { key: "Enter", code: "Enter", bubbles: true, cancelable: true });
        forwardedSubmit = submit;
        activeInputEl.dispatchEvent(submit);
        forwardedSubmit = null;
      }
      return;
    } else {
      setNativeValue(activeInputEl, cur + keyLabel);
    }
    renderOskKeys();
  }

  document.addEventListener("focusin", (e) => {
    const t = e.target;
    if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA")) {
      const type = (t.type || "text").toLowerCase();
      if (!["checkbox", "radio", "button", "submit", "range", "hidden"].includes(type)) {
        activeInputEl = t;
        if (!window.location.href.includes("youtube.com/tv")) showOsk(t);
      }
    }
  });

  // Keep navigation inside the active dialog, including controls just outside a scroll port.
  const targets = [
    "a[href]", "button", "textarea", "input", "[tabindex]", "[onclick]",
    "[role=button]", "[role=link]", "[role=option]", "[role=tab]", "[role=menuitem]",
    "[role=checkbox]", "[role=radio]", "[role=switch]", "[role=gridcell]",
    "[data-testid=tracklist-row]", "[data-testid=play-button]", ".listItem", ".cardBox"
  ].join(",");
  function visible(el) {
    if (!el || !el.isConnected || el.closest("#rltv-inline-osk,#rltv-sys-vol-hud,[hidden],[inert],[aria-hidden=true],[aria-disabled=true],:disabled")) return false;
    const r = el.getBoundingClientRect();
    const css = getComputedStyle(el);
    return r.width > 8 && r.height > 8 && css.display !== "none" && css.visibility !== "hidden" &&
      css.opacity !== "0" && css.pointerEvents !== "none" && r.right > -innerWidth &&
      r.left < innerWidth * 2 && r.top < innerHeight * 2 && r.bottom > -innerHeight;
  }
  function activeLayer() {
    const layers = Array.from(document.querySelectorAll("dialog[open],[aria-modal=true],[role=dialog]")).filter(visible);
    return layers.at(-1) || document;
  }
  function getSpatialCandidates() {
    const root = activeLayer();
    return Array.from(root.querySelectorAll(targets)).filter(visible).filter(el => {
      if (el.matches("[tabindex='-1']:not(a,button,input,textarea,[role],[onclick])")) return false;
      // Do not land on a decorative card wrapper when its actual control is nested.
      if (el.matches(".listItem,.cardBox,[role=gridcell]") && el.querySelector("a[href],button")) return false;
      return true;
    });
  }
  function onScreen(el) {
    const r = el.getBoundingClientRect();
    return r.top < innerHeight && r.bottom > 0 && r.left < innerWidth && r.right > 0;
  }
  function highlightSpatial(el) {
    if (currentSpatialEl) currentSpatialEl.classList.remove("rltv-spatial-focus");
    currentSpatialEl = el;
    if (!el) return;
    el.classList.add("rltv-spatial-focus");
    if (!el.matches("input,textarea")) el.focus({preventScroll:true});
    el.scrollIntoView({behavior:"instant",block:"nearest",inline:"nearest"});
  }
  function moveSpatial(dir) {
    const pool = getSpatialCandidates();
    if (!pool.includes(currentSpatialEl)) {
      const first = pool.includes(document.activeElement) ? document.activeElement : pool.find(onScreen) || pool[0];
      highlightSpatial(first);
      if (first) return;
    }
    const vertical = dir === "UP" || dir === "DOWN";
    const sign = dir === "LEFT" || dir === "UP" ? -1 : 1;
    if (currentSpatialEl) {
      const a = currentSpatialEl.getBoundingClientRect();
      let best, score = Infinity;
      for (const el of pool) {
        if (el === currentSpatialEl) continue;
        const b = el.getBoundingClientRect();
        const x = (b.left + b.right - a.left - a.right) / 2;
        const y = (b.top + b.bottom - a.top - a.bottom) / 2;
        const towards = sign * (vertical ? y : x);
        if (towards < 5) continue;
        const across = Math.abs(vertical ? x : y);
        const overlap = vertical ? Math.min(a.right,b.right) - Math.max(a.left,b.left)
                                 : Math.min(a.bottom,b.bottom) - Math.max(a.top,b.top);
        if (!vertical && overlap <= 0 && across > towards) continue;
        const cost = towards + across * 1.8 + (overlap > 0 ? 0 : 140);
        if (cost < score) {score = cost; best = el;}
      }
      if (best) {highlightSpatial(best); return;}
    }
    if (vertical) {
      const layer = activeLayer();
      const scroller = layer === document ? window : layer;
      scroller.scrollBy({top:sign * innerHeight * 0.58,behavior:"smooth"});
      highlightSpatial(null);
    }
  }

  function activateSpatial() {
    const layer = activeLayer();
    const target = visible(currentSpatialEl) && layer.contains(currentSpatialEl) && onScreen(currentSpatialEl)
      ? currentSpatialEl : getSpatialCandidates().find(onScreen);
    if (!target) return;
    highlightSpatial(target);
    if (target.matches("input:not([type=checkbox],[type=radio],[type=button],[type=submit],[type=range]),textarea")) {
      target.focus();
      showOsk(target);
    } else {
      target.click();
    }
  }

  function handleBack() {
    const layer = activeLayer();
    if (layer !== document) {
      const close = layer.querySelector('[aria-label*="close" i],[data-testid*="close" i],[aria-label*="dismiss" i]');
      if (close && visible(close)) close.click();
      else if (layer.matches("dialog[open]")) layer.close();
      else return false; // allow the site's Escape handler to run
      highlightSpatial(null);
      return true;
    }
    if (history.length > 1) history.back();
    else executeCustomTask("system:home");
    return true;
  }


  // A remote-only fallback for sites with custom, non-focusable controls.
  let pointer = null, px = 0, py = 0;
  function togglePointer() {
    if (pointer) { pointer.remove(); pointer = null; return; }
    highlightSpatial(null);
    pointer = document.createElement("div");
    pointer.setAttribute("aria-hidden", "true");
    pointer.style.cssText = "position:fixed;z-index:2147483647;pointer-events:none;width:1.45vw;height:1.45vw;" +
      "min-width:18px;min-height:18px;border:3px solid white;border-radius:50%;background:#ff8c45dd;" +
      "transform:translate(-50%,-50%);box-shadow:0 0 0 2px #101624,0 4px 14px #0008";
    (document.fullscreenElement || document.body).appendChild(pointer);
    px = innerWidth / 2; py = innerHeight / 2;
    movePointer(0, 0);
  }
  function movePointer(dx, dy) {
    const y = py + dy;
    if (y < 3 || y > innerHeight - 3) {
      const layer = activeLayer();
      (layer === document ? window : layer).scrollBy(0, Math.sign(dy) * innerHeight / 4);
    }
    px = Math.max(3, Math.min(innerWidth - 3, px + dx));
    py = Math.max(3, Math.min(innerHeight - 3, y));
    pointer.style.left = px + "px";
    pointer.style.top = py + "px";
    document.elementFromPoint(px, py)?.dispatchEvent(new MouseEvent("mousemove", {
      bubbles: true, clientX: px, clientY: py
    }));
  }
  function handlePointer(e) {
    if (e.key === "F6") {
      if (!e.repeat) togglePointer();
      return true;
    }
    if (!pointer) return false;
    if (["Escape","GoBack","Backspace","BrowserBack"].includes(e.key)) {
      togglePointer();
    } else if (e.key === "Enter") {
      if (!e.repeat) {
        const el = document.elementFromPoint(px, py);
        el?.focus?.({ preventScroll: true });
        el?.dispatchEvent(new MouseEvent("click", {bubbles:true,cancelable:true,clientX:px,clientY:py,view:window}));
      }
    } else {
      const delta = {ArrowUp:[0,-1],ArrowDown:[0,1],ArrowLeft:[-1,0],ArrowRight:[1,0]}[e.key];
      if (!delta) return false;
      const step = Math.max(10, innerWidth / (e.repeat ? 48 : 100));
      movePointer(delta[0] * step, delta[1] * step);
    }
    return true;
  }
  document.addEventListener("fullscreenchange", () => {
    if (pointer) (document.fullscreenElement || document.body).appendChild(pointer);
  });

  function sendVolumeViaBg(payload) {
    try {
      chrome.runtime.sendMessage({ type: "RLTV_VOLUME_CMD", payload }, (resp) => {
        if (resp && resp.ok && resp.data && typeof resp.data.volumePercent === "number") {
          showSystemVolumeHud(resp.data.volumePercent, Boolean(resp.data.muted), resp.data.activeAudioSink, resp.data.theme);
        }
      });
    } catch {}
  }

  function executeCustomTask(task) {
    if (!task) return;
    if (task === "system:osk") {
      if (oskOpen) hideOsk();
      else showOsk(activeInputEl);
      return;
    }
    if (task === "system:home") {
      try { chrome.runtime.sendMessage({ type: "RLTV_SWITCH_APP", appId: "launcher" }); } catch {}
      return;
    }
    if (task === "system:settings") {
      try { chrome.runtime.sendMessage({ type: "RLTV_SWITCH_APP", appId: "launcher", query: "/?tab=settings" }); } catch {}
      return;
    }
    if (task === "system:vol_up") { sendVolumeViaBg({ delta: 5 }); return; }
    if (task === "system:vol_down") { sendVolumeViaBg({ delta: -5 }); return; }
    if (task === "system:mute") { sendVolumeViaBg({ toggleMute: true }); return; }
    try {
      chrome.runtime.sendMessage({ type: "RLTV_EXEC_TASK", task });
    } catch {}
  }

  // Pull initial theme + custom button bindings via MV3 background worker
  try {
  let dimmerEl = null;
  function applySoftwareBrightness(percent, backend) {
    if (window.location.hostname === "127.0.0.1" || window.location.hostname === "localhost") return;
    const clamped = Math.max(20, Math.min(100, Number(percent) || 100));
    const dimOpacity = backend === "ddcutil" ? 0 : Math.max(0, Math.min(0.8, (100 - clamped) / 100));
    if (dimOpacity <= 0.005) {
      if (dimmerEl) dimmerEl.style.opacity = "0";
      return;
    }
    if (!dimmerEl) {
      dimmerEl = document.createElement("div");
      dimmerEl.id = "rltv-brightness-dimmer";
      Object.assign(dimmerEl.style, {
        position: "fixed",
        inset: "0",
        background: "#000000",
        pointerEvents: "none",
        zIndex: "2147483644",
        transition: "opacity 220ms ease-out",
        opacity: "0"
      });
      (document.body || document.documentElement).appendChild(dimmerEl);
    }
    dimmerEl.style.opacity = String(dimOpacity.toFixed(3));
  }

    chrome.runtime.sendMessage({ type: "RLTV_GET_INIT" }, (resp) => {
      if (resp) {
        if (resp.theme === "dark" || resp.theme === "light") rltvTheme = resp.theme;
        if (resp.bindings && typeof resp.bindings === "object") customBindings = resp.bindings;
        if (typeof resp.brightnessPercent === "number") {
          applySoftwareBrightness(resp.brightnessPercent, resp.brightnessBackend || "software");
        }
      }
    });
    chrome.runtime.onMessage.addListener((msg) => {
      if (!msg || !msg.type) return;
      if (msg.type === "REMOTE_KEY" && !document.hidden) {
        const key = {UP:"ArrowUp",DOWN:"ArrowDown",LEFT:"ArrowLeft",RIGHT:"ArrowRight",OK:"Enter",
          BACK:"Escape",MENU:"ContextMenu",POINTER:"F6",PLAY_PAUSE:"MediaPlayPause",REWIND:"MediaRewind",FAST_FORWARD:"MediaFastForward"}[msg.action];
        if (!key) return;
        const keyCode = {ArrowLeft:37,ArrowRight:39,ArrowUp:38,ArrowDown:40,Enter:13,Escape:27}[key];
        for (const type of ["keydown", "keyup"]) (document.activeElement || document.body).dispatchEvent(
          new KeyboardEvent(type,{key,code:key,keyCode,which:keyCode,bubbles:true,cancelable:true}));
      } else if (msg.type === "TV_POWER_STATE") {
        let shade = document.getElementById("rltv-standby");
        if (msg.isStandby && !shade) {
          shade = document.createElement("div");
          shade.id = "rltv-standby";
          shade.style.cssText = "position:fixed;inset:0;z-index:2147483647;background:black";
          (document.fullscreenElement || document.body).appendChild(shade);
        } else if (!msg.isStandby && shade) shade.remove();
      } else if (msg.type === "VOLUME_OSD") {
        showSystemVolumeHud(msg.volumePercent, Boolean(msg.muted), msg.activeAudioSink, msg.theme);
      } else if (msg.type === "BRIGHTNESS_OSD" && typeof msg.brightnessPercent === "number") {
        applySoftwareBrightness(msg.brightnessPercent, msg.activeBackend || "software");
      } else if (msg.type === "THEME_CHANGE" && (msg.theme === "dark" || msg.theme === "light")) {
        rltvTheme = msg.theme;
      } else if (msg.type === "BINDINGS_UPDATED" && msg.bindings) {
        customBindings = msg.bindings;
      }
    });
  } catch {}

  window.addEventListener("keydown", (e) => {
    if (e === forwardedSubmit) return;
    // 1. Check user-customized remote button bindings FIRST (works in every app!)
    const binding = customBindings[e.code] || customBindings[e.key];
    if (binding && binding.task && !oskOpen) {
      e.preventDefault();
      e.stopPropagation();
      const repeatableTask = binding.task === "system:vol_up" || binding.task === "system:vol_down";
      if (e.repeat && !repeatableTask) {
        return;
      }
      executeCustomTask(binding.task);
      return;
    }

    // 2. System-wide volume keys
    if (e.key === "AudioVolumeUp" || e.key === "VolumeUp" || e.key === "F12") {
      e.preventDefault();
      sendVolumeViaBg({ delta: 5 });
      return;
    }
    if (e.key === "AudioVolumeDown" || e.key === "VolumeDown" || e.key === "F11") {
      e.preventDefault();
      sendVolumeViaBg({ delta: -5 });
      return;
    }
    if (e.key === "AudioVolumeMute" || e.key === "VolumeMute" || e.key === "F10") {
      e.preventDefault();
      sendVolumeViaBg({ toggleMute: true });
      return;
    }

    // 3. Home / OSK shortcuts (handles USB TV remote BrowserHome / GoHome / ACHome / Home / F1)
    // Suppress key-repeat (press-and-hold Home) so a single clean HOME transition occurs!
    if (
      e.key === "F1" ||
      e.key === "Home" ||
      e.key === "BrowserHome" ||
      e.key === "GoHome" ||
      e.key === "ACHome" ||
      e.code === "BrowserHome"
    ) {
      e.preventDefault();
      e.stopPropagation();
      if (e.repeat) {
        return;
      }
      try {
        chrome.runtime.sendMessage({
          type: "RLTV_EXEC_TASK",
          task: "system:home",
          source: "extension_key",
          key: e.key || e.code || "Home"
        });
      } catch {}
      return;
    }
    // Voice assistant disabled in RLTV OS
    // USB Remote TV Power Toggle inside streaming apps (Power / Standby / Sleep / F8)
    if (e.key === "Power" || e.key === "Standby" || e.key === "Sleep" || e.key === "F8") {
      e.preventDefault();
      e.stopPropagation();
      if (!e.repeat) {
        try {
          chrome.runtime.sendMessage({
            type: "RLTV_EXEC_TASK",
            task: "system:tv_power_toggle",
            source: "extension_key",
            key: e.key
          });
        } catch {}
      }
      return;
    }
    if (!oskOpen && ["F2","ContextMenu","Menu"].includes(e.key)) {
      e.preventDefault(); e.stopImmediatePropagation();
      if (!e.repeat) chrome.runtime.sendMessage({type:"RLTV_SWITCH_APP", appId:"launcher", query:"/?controls=1"});
      return;
    }
    if (!oskOpen && handlePointer(e)) {
      e.preventDefault(); e.stopImmediatePropagation();
      return;
    }
    if (e.key === "F3") {
      e.preventDefault();
      if (oskOpen) hideOsk();
      else showOsk(activeInputEl);
      return;
    }

    if (oskOpen) {
      if (["ArrowUp","ArrowDown","ArrowLeft","ArrowRight","Enter","Escape","GoBack","Backspace","BrowserBack"].includes(e.key)) {
        e.preventDefault(); e.stopImmediatePropagation();
      }
      if (e.key === "Backspace" || e.key === "BrowserBack") { hideOsk(); return; }
      const rows = getOskRows();
      if (e.key === "ArrowUp") { e.preventDefault(); e.stopPropagation(); oskRow = Math.max(0, oskRow - 1); oskCol = Math.min(oskCol, rows[oskRow].length - 1); renderOskKeys(); }
      else if (e.key === "ArrowDown") { e.preventDefault(); e.stopPropagation(); oskRow = Math.min(rows.length - 1, oskRow + 1); oskCol = Math.min(oskCol, rows[oskRow].length - 1); renderOskKeys(); }
      else if (e.key === "ArrowLeft") { e.preventDefault(); e.stopPropagation(); oskCol = Math.max(0, oskCol - 1); renderOskKeys(); }
      else if (e.key === "ArrowRight") { e.preventDefault(); e.stopPropagation(); oskCol = Math.min(rows[oskRow].length - 1, oskCol + 1); renderOskKeys(); }
      else if (e.key === "Enter") { e.preventDefault(); e.stopPropagation(); triggerOskKey(rows[oskRow][oskCol]); }
      else if (e.key === "Escape" || e.key === "GoBack") { e.preventDefault(); e.stopPropagation(); hideOsk(); }
      return;
    }

    const isNativeLeanback =
      window.location.href.includes("youtube.com/tv") ||
      /(^|\.)netflix\.com$/i.test(window.location.hostname) ||
      /(^|\.)sonyliv\.com$/i.test(window.location.hostname);
    if (!isNativeLeanback) {
      const video = Array.from(document.querySelectorAll("video")).find(v => {
        const r = v.getBoundingClientRect();
        return r.width >= innerWidth * .72 && r.height >= innerHeight * .65 && onScreen(v) && !v.ended;
      });
      if (video && activeLayer() === document) {
        // Native player navigation & controls keep their own D-pad semantics.
        highlightSpatial(null);
        if (e.key === "MediaPlayPause") {
          e.preventDefault(); e.stopImmediatePropagation();
          if (video.paused) video.play().catch(() => {}); else video.pause();
        } else if (e.key === "MediaRewind" || e.key === "MediaFastForward") {
          e.preventDefault(); e.stopImmediatePropagation();
          video.currentTime = Math.max(0, Math.min(video.duration || Infinity, video.currentTime + (e.key === "MediaRewind" ? -10 : 10)));
        }
        return;
      }
      if (["Escape","GoBack","BrowserBack","Backspace"].includes(e.key)) {
        if (handleBack()) { e.preventDefault(); e.stopImmediatePropagation(); }
        return;
      }
      if (["ArrowUp","ArrowDown","ArrowLeft","ArrowRight","Enter"].includes(e.key)) {
        e.preventDefault(); e.stopImmediatePropagation();
      }
      if (e.key === "ArrowUp") { e.preventDefault(); moveSpatial("UP"); }
      else if (e.key === "ArrowDown") { e.preventDefault(); moveSpatial("DOWN"); }
      else if (e.key === "ArrowLeft") { e.preventDefault(); moveSpatial("LEFT"); }
      else if (e.key === "ArrowRight") { e.preventDefault(); moveSpatial("RIGHT"); }
      else if (e.key === "Enter" && !e.repeat) activateSpatial();
    }
  }, true);
})();
