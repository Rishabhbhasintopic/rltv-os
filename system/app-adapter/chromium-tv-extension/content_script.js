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

  let activeInputEl = null;
  let focusingForPhone = false;
  let oskOpen = false;
  let forwardedSubmit = null;
  let oskRow = 0;
  let oskCol = 0;
  let rltvTheme = "light";
  let customBindings = {};
  let volHudTimer = null;

  const style = document.createElement("style");
  style.textContent = `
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
    const topLayer = document.fullscreenElement || document.body || document.documentElement;
    if (volHud.parentNode !== topLayer) topLayer.appendChild(volHud);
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

  let renderedMode = null;
  function renderOskKeys() {
    const container = document.getElementById("rltv-osk-rows");
    const preview = document.getElementById("rltv-osk-preview");
    if (!container) return;
    if (preview) {
      const isPw = activeInputEl && (activeInputEl.type || "").toLowerCase() === "password";
      const rawVal = activeInputEl ? (activeInputEl.value || "") : "";
      preview.textContent = isPw ? "•".repeat(rawVal.length) : rawVal;
    }
    if (renderedMode === oskMode) {
      const next = container.children[oskRow]?.children[oskCol];
      const prev = container.querySelector(".focused");
      if (next !== prev) {
        prev?.classList.remove("focused");
        next?.classList.add("focused");
      }
      return;
    }
    renderedMode = oskMode;
    container.replaceChildren();
    getOskRows().forEach((row, rIdx) => {
      const rowDiv = document.createElement("div");
      rowDiv.className = "rltv-osk-grid";
      if (row.length < 10) rowDiv.style.gridTemplateColumns = `repeat(${row.length}, 1fr)`;
      row.forEach((keyLabel, cIdx) => {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "rltv-osk-key" + (rIdx === oskRow && cIdx === oskCol ? " focused" : "");
        btn.textContent = keyLabel;
        // A mouse click on the TV keyboard must leave the caret in the field.
        btn.addEventListener("mousedown", event => event.preventDefault());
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

  function setNativeValue(el, val, edit = null) {
    if (!el) return;
    const proto = Object.getPrototypeOf(el);
    const desc = Object.getOwnPropertyDescriptor(proto, "value") || Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value");
    if (desc && desc.set) desc.set.call(el, val);
    else el.value = val;
    el.dispatchEvent(edit ? new InputEvent("input", edit) : new Event("input", { bubbles: true }));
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
      // The TV keyboard cannot type into Chromium's native address bar.
      // Let the Google search box accept web addresses as well as queries.
      if (["www.google.com", "google.com"].includes(location.hostname) &&
          activeInputEl.matches('input[name=q],textarea[name=q]')) {
        const value = cur.trim();
        if (!value) return;
        const address = /^(?:https?:\/\/[^\s]+|(?:[a-z0-9-]+\.)+[a-z]{2,}(?::\d+)?(?:[/?#]\S*)?)$/i.test(value);
        if (address) {
          try {
            const url = new URL(/^https?:/i.test(value) ? value : "https://" + value);
            if (["https:", "http:"].includes(url.protocol) && !url.username && !url.password) {
              location.assign(url.href);
              return;
            }
          } catch { /* Search for malformed addresses normally. */ }
        }
        location.assign("https://www.google.com/search?q=" + encodeURIComponent(value));
        return;
      }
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
        if (focusingForPhone) return;
        if (!/(^|\.)youtube\.com$/i.test(location.hostname) || !location.pathname.startsWith("/tv")) showOsk(t);
      }
    }
  });

  const navigation = globalThis.createRLTVNavigation({
    keyboard(el) {
      el.focus({preventScroll:true});
      if (!oskOpen && !focusingForPhone) showOsk(el);
    },
    home() { executeCustomTask("system:home"); }
  });

  let pointer = null, px = 0, py = 0;
  function togglePointer() {
    if (pointer) { pointer.remove(); pointer = null; return; }
    navigation.clear();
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
      const layer = navigation.activeLayer();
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
    (document.fullscreenElement || document.body).appendChild(volHud);
  });

  function sendVolumeViaBg(payload) {
    try {
      chrome.runtime.sendMessage({ type: "RLTV_VOLUME_CMD", payload }, (resp) => {
        if (resp && resp.ok && resp.data && !resp.data.composited && typeof resp.data.volumePercent === "number") {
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
    let phoneTarget;
    function focusedEditor() {
      if (document.hidden || !document.hasFocus()) return null;
      let field = document.activeElement;
      while (field?.shadowRoot?.activeElement) field = field.shadowRoot.activeElement;
      if (!field?.isConnected || field.disabled || field.readOnly || !field.getClientRects().length) return null;
      const editable = field instanceof HTMLTextAreaElement || field.isContentEditable ||
        (field instanceof HTMLInputElement && /^(text|search|email|tel|url|password|number)$/.test(field.type));
      return editable && navigation.visibleEditor(field) ? field : null;
    }
    // Leanback has a virtual keyboard. Use RLTV's existing YouTube search
    // route only while the TV is already displaying that search page.
    function youtubeSearch() {
      return location.origin === "https://www.youtube.com" && /^\/tv\/?$/.test(location.pathname) &&
        /^#\/?search(?:[?/]|$)/.test(location.hash) && !document.hidden && document.hasFocus() &&
        !document.getElementById("rltv-standby") && navigation.activeLayer() === document &&
        !document.activeElement?.matches("input:not([type=search],[role=searchbox]),textarea,[contenteditable]");
    }
    async function preparePhoneSearch(ticket) {
      focusingForPhone = true;
      try {
        const field = await navigation.focusPhoneSearch();
        if (!field || field !== focusedEditor()) return {ready:false};
        phoneTarget = {field, ticket, url:location.href};
        return {ready:true};
      } finally {
        focusingForPhone = false;
      }
    }
    function applyPhoneEdit(field, {op, text}) {
      if (field.isContentEditable) {
        return document.execCommand(op === "backspace" ? "delete" : op === "enter" ? "insertParagraph" : "insertText", false, text);
      }
      if (op === "enter") {
        activeInputEl = field;
        triggerOskKey("ENTER");
        return true;
      }
      let start = field.selectionStart ?? field.value.length;
      const end = field.selectionEnd ?? start;
      if (op === "backspace" && start === end) start -= Array.from(field.value.slice(0,start)).pop()?.length || 0;
      const insert = op === "insert" ? text : "";
      const next = field.value.slice(0,start) + insert + field.value.slice(end);
      if (field.maxLength >= 0 && next.length > field.maxLength) return false;
      const edit = {bubbles:true, composed:true, inputType:op === "insert" ? "insertText" : "deleteContentBackward",
                    data:op === "insert" ? text : null};
      const previous = field.value;
      if (!field.dispatchEvent(new InputEvent("beforeinput", {...edit, cancelable:true})) ||
          field !== focusedEditor() || field.value !== previous) return false;
      setNativeValue(field, next, edit);
      // Search suggestions may open over the field in response to input.
      // Acknowledge the actual write, even if the list took focus afterwards.
      if (field.value !== next) return false;
      if (field === focusedEditor() && field.selectionStart !== null) {
        field.setSelectionRange(start+insert.length,start+insert.length);
      }
      if (oskOpen) renderOskKeys();
      return true;
    }
    chrome.runtime.onMessage.addListener((msg, sender, respond) => {
      if (msg?.type === "PHONE_FOCUS") {
        const field = focusedEditor();
        phoneTarget = null;
        if (field || youtubeSearch()) {
          phoneTarget = {field, ticket:msg.ticket, url:location.href};
          respond({ready:true});
          return;
        }
        preparePhoneSearch(msg.ticket).then(respond, () => respond({ready:false}));
        return true;
      }
      if (msg?.type === "PHONE_TYPE") {
        const target = phoneTarget;
        if (!target || msg.ticket !== target.ticket) return respond({applied:false});
        phoneTarget = null;
        if (target.url !== location.href) return respond({applied:false});
        if (!target.field) {
          if (!youtubeSearch() || focusedEditor() || msg.edit.op !== "insert") return respond({applied:false});
          location.hash = "/search?q=" + encodeURIComponent(msg.edit.text);
          respond({applied:true});
          return;
        }
        const applied = target.field === focusedEditor() && applyPhoneEdit(target.field, msg.edit);
        respond({applied});
        return;
      }
      if (!msg || !msg.type) return;
      if (msg.type === "REMOTE_KEY" && !document.hidden) {
        const key = {UP:"ArrowUp",DOWN:"ArrowDown",LEFT:"ArrowLeft",RIGHT:"ArrowRight",OK:"Enter",
          BACK:"Escape",MENU:"ContextMenu",POINTER:"F6",PLAY_PAUSE:"MediaPlayPause",REWIND:"MediaRewind",FAST_FORWARD:"MediaFastForward",
          NEXT_TRACK:"MediaTrackNext",PREV_TRACK:"MediaTrackPrevious"}[msg.action];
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
      } else if (msg.type === "VOLUME_OSD" && !msg.composited) {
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
      // Hardware Mute is handled by evdev even on the stock Cage fallback.
      if (e.key === "F10" && !e.repeat) sendVolumeViaBg({ toggleMute: true });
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
      else if (e.key === "Enter" && !e.repeat) { e.preventDefault(); e.stopPropagation(); triggerOskKey(rows[oskRow][oskCol]); }
      else if (e.key === "Escape" || e.key === "GoBack") { e.preventDefault(); e.stopPropagation(); hideOsk(); }
      return;
    }

    if (navigation.handleKey(e)) {
      e.preventDefault();
      e.stopImmediatePropagation();
    }
  }, true);
})();
