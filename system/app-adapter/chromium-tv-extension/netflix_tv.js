/**
 * RLTV OS — Dedicated Netflix 10-Foot Living-Room Browse & Remote Engine (v1.1)
 * - Profile Picker, Login, Browse Carousels (+ auto-pagination), Search, and Detail Modals:
 *   full 5-way D-pad + OK + Back TV remote navigation.
 * - Video Playback (/watch/*): 100% NATIVE Netflix player (ZERO overlays, ZERO key hijacking,
 *   ZERO <video> tampering — prevents Netflix DRM error M7375 completely!).
 */
(function () {
  if (!/(^|\.)netflix\.com$/i.test(window.location.hostname)) return;
  if (window.__RLTV_NETFLIX_TV_ACTIVE__) return;
  window.__RLTV_NETFLIX_TV_ACTIVE__ = true;

  document.documentElement.classList.add("rltv-nf-tv");
  if (document.body) document.body.classList.add("rltv-nf-tv");

  let focusedEl = null;
  let lastBrowseEl = null;
  let lastUrl = window.location.href;
  let activeModalRef = null;
  let cursorTimer = null;
  let titleBarTimer = null;
  let pendingSliderTimer = null;

  // Auto-hide mouse cursor during remote navigation & playback
  function hideCursorNow() {
    document.documentElement.classList.add("rltv-nf-hide-cursor");
  }
  function scheduleCursorHide(ms) {
    if (cursorTimer) clearTimeout(cursorTimer);
    cursorTimer = setTimeout(hideCursorNow, ms || 2200);
  }
  window.addEventListener("mousemove", () => {
    document.documentElement.classList.remove("rltv-nf-hide-cursor");
    scheduleCursorHide(2400);
  }, { passive: true });
  scheduleCursorHide(1200);

  function isWatchMode() {
    return window.location.pathname.startsWith("/watch");
  }

  function ensureTitleBar() {
    if (isWatchMode()) return null;
    const root = document.body || document.documentElement;
    if (!root) return null;
    let tb = document.getElementById("rltv-nf-title-bar");
    if (!tb) {
      tb = document.createElement("div");
      tb.id = "rltv-nf-title-bar";
      tb.innerHTML = `<span class="nf-dot"></span><span class="nf-label"></span><span class="nf-hint"></span>`;
      root.appendChild(tb);
    }
    return tb;
  }

  function hideTitleBar() {
    const tb = document.getElementById("rltv-nf-title-bar");
    if (tb) tb.classList.remove("visible");
  }

  function showTitleBar(label, hint) {
    if (isWatchMode() || !label) {
      hideTitleBar();
      return;
    }
    const tb = ensureTitleBar();
    if (!tb) return;
    const lbl = tb.querySelector(".nf-label");
    const hnt = tb.querySelector(".nf-hint");
    if (lbl) lbl.textContent = label;
    if (hnt) hnt.textContent = hint || "OK: Open  •  Back: Return";
    tb.classList.add("visible");
    if (titleBarTimer) clearTimeout(titleBarTimer);
    titleBarTimer = setTimeout(() => tb.classList.remove("visible"), 2800);
  }

  function isVisible(el) {
    if (!el || !document.contains(el)) return false;
    if (el.closest("#rltv-inline-osk, #rltv-nf-title-bar")) return false;
    const style = window.getComputedStyle(el);
    if (!style || style.display === "none" || style.visibility === "hidden" || parseFloat(style.opacity || "1") < 0.05) {
      return false;
    }
    const r = el.getBoundingClientRect();
    return r.width >= 14 && r.height >= 14;
  }

  function getAccessibleLabel(el) {
    if (!el) return "";
    const aria = el.getAttribute("aria-label") || el.getAttribute("title") || "";
    if (aria && aria.trim()) return aria.trim();
    const img = el.querySelector && el.querySelector("img[alt]");
    if (img && img.alt && img.alt.trim()) return img.alt.trim();
    const fallbackText = el.querySelector && el.querySelector(".fallback-text, .profile-name, .titleCard-title_text");
    if (fallbackText && fallbackText.textContent) return fallbackText.textContent.trim();
    const txt = (el.innerText || el.textContent || "").replace(/\s+/g, " ").trim();
    return txt.slice(0, 64);
  }

  function clearFocus() {
    if (focusedEl) {
      focusedEl.classList.remove("rltv-nf-focus");
      focusedEl = null;
    }
  }

  function setFocus(el, opts) {
    const options = opts || {};
    if (!el || !document.contains(el) || isWatchMode()) return;
    if (focusedEl && focusedEl !== el) {
      focusedEl.classList.remove("rltv-nf-focus");
    }
    focusedEl = el;
    el.classList.add("rltv-nf-focus");

    try {
      if (el.tabIndex < 0 && !/^(A|BUTTON|INPUT|TEXTAREA|SELECT)$/.test(el.tagName)) {
        el.setAttribute("tabindex", "-1");
      }
      el.focus({ preventScroll: true });
    } catch {}

    if (!options.noScroll) {
      const rowParent = el.closest(".lolomoRow, [data-list-context]");
      if (rowParent && !el.closest(".previewModal--wrapper, [role=\"dialog\"]")) {
        try {
          rowParent.scrollIntoView({ behavior: "smooth", block: "center", inline: "nearest" });
        } catch {}
      } else {
        try {
          el.scrollIntoView({ behavior: "smooth", block: "center", inline: "nearest" });
        } catch {}
      }
    }

    if (!options.silent) {
      const lbl = getAccessibleLabel(el);
      const hint = getOpenModal()
        ? "OK: Select  •  Back: Close"
        : isProfilePicker()
          ? "OK: Select Profile"
          : "OK: Open  •  Arrows: Browse";
      showTitleBar(lbl, hint);
    }
  }

  function activateElement(el) {
    if (!el || !document.contains(el)) return;
    if (el.tagName === "INPUT" || el.tagName === "TEXTAREA") {
      const t = (el.type || "text").toLowerCase();
      if (!["checkbox", "radio", "button", "submit", "hidden"].includes(t)) {
        el.focus();
        if (window.__RLTV_OSK__ && typeof window.__RLTV_OSK__.open === "function") {
          window.__RLTV_OSK__.open(el);
        }
        return;
      }
    }
    let target = el;
    if (!/^(A|BUTTON|INPUT)$/.test(el.tagName)) {
      const inner = el.querySelector("a[href], a.slider-refocus, a.profile-link, button, [role=\"button\"]");
      if (inner && isVisible(inner)) target = inner;
    }
    try {
      target.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true, cancelable: true }));
      target.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true }));
      target.dispatchEvent(new MouseEvent("mouseup", { bubbles: true, cancelable: true }));
      target.click();
    } catch {
      try { target.click(); } catch {}
    }
  }

  function getOpenModal() {
    const selectors = [
      ".previewModal--wrapper.detail-modal",
      ".previewModal--wrapper",
      "[data-uia=\"modal-content-wrapper\"]",
      ".nf-modal-body",
      "[role=\"dialog\"]"
    ];
    for (const sel of selectors) {
      const nodes = document.querySelectorAll(sel);
      for (const n of nodes) {
        if (n.closest("#rltv-inline-osk")) continue;
        if (isVisible(n) && n.getBoundingClientRect().width > 240 && n.getBoundingClientRect().height > 180) {
          return n;
        }
      }
    }
    return null;
  }

  function isProfilePicker() {
    return Boolean(
      document.querySelector(".list-profiles .profile-link, [data-uia=\"profile-gate-container\"] .profile-link, .choose-profile .profile")
    );
  }

  function isLoginScreen() {
    return (
      window.location.pathname.includes("/login") ||
      Boolean(document.querySelector("form.login-form, [data-uia=\"login-submit-button\"]"))
    );
  }

  function getFocusableIn(root, customSelector) {
    if (!root) return [];
    const sel = customSelector || [
      "button:not([disabled])",
      "a[href]",
      "input:not([type=\"hidden\"]):not([disabled])",
      "select:not([disabled])",
      "[role=\"button\"]:not([aria-disabled=\"true\"])",
      "[role=\"menuitem\"]",
      "[role=\"option\"]",
      "[role=\"tab\"]",
      ".titleCardList--container",
      ".episode-item",
      ".ptrack-content a"
    ].join(", ");
    const raw = Array.from(root.querySelectorAll(sel)).filter((el) => isVisible(el));
    return raw.filter((el) => {
      if (el.classList.contains("titleCardList--container")) return true;
      return !raw.some((other) => other !== el && other.contains(el) && other.classList.contains("titleCardList--container"));
    });
  }

  function moveSpatialInList(candidates, dir) {
    if (!candidates.length) return false;
    if (!focusedEl || !candidates.includes(focusedEl)) {
      setFocus(candidates[0]);
      return true;
    }
    const cur = focusedEl.getBoundingClientRect();
    const cx = cur.left + cur.width / 2;
    const cy = cur.top + cur.height / 2;
    let best = null;
    let bestScore = Infinity;

    for (const c of candidates) {
      if (c === focusedEl) continue;
      const r = c.getBoundingClientRect();
      const tx = r.left + r.width / 2;
      const ty = r.top + r.height / 2;
      const dx = tx - cx;
      const dy = ty - cy;
      let primary = 0;
      let secondary = 0;

      if (dir === "RIGHT" && dx > 8) { primary = dx; secondary = Math.abs(dy); }
      else if (dir === "LEFT" && dx < -8) { primary = -dx; secondary = Math.abs(dy); }
      else if (dir === "DOWN" && dy > 8) { primary = dy; secondary = Math.abs(dx); }
      else if (dir === "UP" && dy < -8) { primary = -dy; secondary = Math.abs(dx); }
      else continue;

      const score = primary + secondary * 2.6;
      if (score < bestScore) {
        bestScore = score;
        best = c;
      }
    }

    if (best) {
      setFocus(best);
      return true;
    }
    return false;
  }

  function getBrowseRows() {
    const rows = [];

    const header = document.querySelector(".pinning-header, .main-header, header");
    if (header) {
      const navItems = Array.from(
        header.querySelectorAll(
          ".tabbed-primary-navigation a, button[data-uia=\"search-box-launcher\"], .searchTab, .searchInput input, .account-dropdown-button, [data-uia=\"account-dropdown-button\"]"
        )
      ).filter((el) => isVisible(el));
      if (navItems.length) {
        rows.push({ kind: "nav", container: header, items: navItems });
      }
    }

    const billboard = document.querySelector(".billboard-row, .volatile-billboard-animations-container");
    if (billboard && isVisible(billboard)) {
      const bbItems = Array.from(
        billboard.querySelectorAll(".billboard-links a, .billboard-links button, [data-uia=\"play-button\"], [data-uia=\"more-info-button\"]")
      ).filter((el) => isVisible(el));
      if (bbItems.length) {
        rows.push({ kind: "billboard", container: billboard, items: bbItems });
      }
    }

    const lolomoRows = Array.from(document.querySelectorAll(".lolomoRow, [data-list-context]"));
    for (const rowEl of lolomoRows) {
      if (rowEl.closest(".billboard-row, .previewModal--wrapper")) continue;
      const cards = Array.from(
        rowEl.querySelectorAll(".slider-item a.slider-refocus, .slider-item .title-card a, .slider-item .title-card-container")
      ).filter((el) => {
        if (!isVisible(el)) return false;
        const r = el.getBoundingClientRect();
        return r.right > 20 && r.left < window.innerWidth - 20;
      });
      const seenItems = new Set();
      const uniqueCards = [];
      for (const c of cards) {
        const si = c.closest(".slider-item") || c;
        if (seenItems.has(si)) continue;
        seenItems.add(si);
        uniqueCards.push(c);
      }
      uniqueCards.sort((a, b) => a.getBoundingClientRect().left - b.getBoundingClientRect().left);
      if (uniqueCards.length) {
        rows.push({ kind: "carousel", container: rowEl, items: uniqueCards });
      }
    }

    if (rows.filter((r) => r.kind === "carousel").length === 0) {
      const gridCards = Array.from(
        document.querySelectorAll(".galleryLockups .title-card a, .galleryLockups .slider-refocus, .search-results .title-card a, .title-card-container a")
      ).filter((el) => isVisible(el));
      if (gridCards.length) {
        const byY = [];
        for (const c of gridCards) {
          const cy = Math.round(c.getBoundingClientRect().top / 60) * 60;
          let grp = byY.find((g) => Math.abs(g.y - cy) <= 70);
          if (!grp) {
            grp = { y: cy, items: [] };
            byY.push(grp);
          }
          grp.items.push(c);
        }
        byY.sort((a, b) => a.y - b.y);
        for (const g of byY) {
          g.items.sort((a, b) => a.getBoundingClientRect().left - b.getBoundingClientRect().left);
          rows.push({ kind: "grid", container: g.items[0].parentElement, items: g.items });
        }
      }
    }

    return rows;
  }

  function findRowPosition(rows, el) {
    for (let r = 0; r < rows.length; r++) {
      const idx = rows[r].items.indexOf(el);
      if (idx !== -1) return { r, c: idx };
    }
    return null;
  }

  function paginateCarousel(rowContainer, direction) {
    if (!rowContainer) return false;
    const sel = direction === "RIGHT"
      ? ".handle.handleNext, button.handleNext, [aria-label*=\"See more titles\"]"
      : ".handle.handlePrev, button.handlePrev, [aria-label*=\"See previous titles\"]";
    const btn = rowContainer.querySelector(sel);
    if (!btn || !isVisible(btn)) return false;

    btn.click();
    if (pendingSliderTimer) clearTimeout(pendingSliderTimer);
    pendingSliderTimer = setTimeout(() => {
      if (isWatchMode()) return;
      const freshRows = getBrowseRows();
      const matching = freshRows.find((r) => r.container === rowContainer);
      if (matching && matching.items.length) {
        const nextIdx = direction === "RIGHT" ? 0 : matching.items.length - 1;
        setFocus(matching.items[nextIdx]);
      }
    }, 340);
    return true;
  }

  function moveBrowse(dir) {
    const rows = getBrowseRows();
    if (!rows.length) {
      return moveSpatialInList(getFocusableIn(document.body), dir);
    }

    let pos = focusedEl ? findRowPosition(rows, focusedEl) : null;
    if (!pos) {
      const preferredRow = rows.find((r) => r.kind === "billboard") || rows.find((r) => r.kind === "carousel") || rows[0];
      setFocus(preferredRow.items[0]);
      return true;
    }

    const row = rows[pos.r];
    if (dir === "RIGHT") {
      if (pos.c + 1 < row.items.length) {
        setFocus(row.items[pos.c + 1]);
        return true;
      }
      if (row.kind === "carousel") {
        return paginateCarousel(row.container, "RIGHT");
      }
      return true;
    }

    if (dir === "LEFT") {
      if (pos.c - 1 >= 0) {
        setFocus(row.items[pos.c - 1]);
        return true;
      }
      if (row.kind === "carousel") {
        return paginateCarousel(row.container, "LEFT");
      }
      return true;
    }

    if (dir === "DOWN") {
      if (pos.r + 1 < rows.length) {
        const nextRow = rows[pos.r + 1];
        const nextCol = Math.min(pos.c, nextRow.items.length - 1);
        setFocus(nextRow.items[Math.max(0, nextCol)]);
        return true;
      }
      window.scrollBy({ top: Math.round(window.innerHeight * 0.55), behavior: "smooth" });
      return true;
    }

    if (dir === "UP") {
      if (pos.r - 1 >= 0) {
        const prevRow = rows[pos.r - 1];
        const prevCol = Math.min(pos.c, prevRow.items.length - 1);
        setFocus(prevRow.items[Math.max(0, prevCol)]);
        if (prevRow.kind === "nav") {
          window.scrollTo({ top: 0, behavior: "smooth" });
        }
        return true;
      }
      return true;
    }

    return false;
  }

  function moveProfiles(dir) {
    const profiles = Array.from(
      document.querySelectorAll(".list-profiles .profile-link, [data-uia=\"profile-gate-container\"] .profile-link, .choose-profile .profile a")
    ).filter((el) => isVisible(el));
    const manageBtn = document.querySelector(".profile-button, [data-uia=\"profile-manage-button\"], a[href*=\"ManageProfiles\"]");
    const manageVisible = manageBtn && isVisible(manageBtn) ? [manageBtn] : [];
    const all = [...profiles, ...manageVisible];
    if (!all.length) return false;

    if (!focusedEl || !all.includes(focusedEl)) {
      setFocus(profiles[0] || all[0]);
      return true;
    }

    const pIdx = profiles.indexOf(focusedEl);
    if (pIdx !== -1) {
      if (dir === "RIGHT" && pIdx + 1 < profiles.length) { setFocus(profiles[pIdx + 1]); return true; }
      if (dir === "LEFT" && pIdx - 1 >= 0) { setFocus(profiles[pIdx - 1]); return true; }
      if (dir === "DOWN" && manageVisible.length) { setFocus(manageVisible[0]); return true; }
      return true;
    }
    if (manageVisible.includes(focusedEl) && dir === "UP" && profiles.length) {
      setFocus(profiles[0]);
      return true;
    }
    return true;
  }

  function autoFocusForCurrentContext() {
    if (isWatchMode()) {
      clearFocus();
      hideTitleBar();
      return;
    }

    const modal = getOpenModal();
    if (modal) {
      if (activeModalRef !== modal) {
        if (focusedEl && !modal.contains(focusedEl)) {
          lastBrowseEl = focusedEl;
        }
        activeModalRef = modal;
        const primaryPlay =
          modal.querySelector("[data-uia=\"play-button\"], a[href*=\"/watch/\"], button[aria-label*=\"Play\" i], button[aria-label*=\"Resume\" i]") ||
          getFocusableIn(modal)[0];
        if (primaryPlay) setFocus(primaryPlay);
      }
      return;
    } else if (activeModalRef) {
      activeModalRef = null;
      if (lastBrowseEl && document.contains(lastBrowseEl) && isVisible(lastBrowseEl)) {
        setFocus(lastBrowseEl);
        lastBrowseEl = null;
        return;
      }
    }

    if (focusedEl && document.contains(focusedEl) && isVisible(focusedEl)) return;

    if (isProfilePicker()) {
      moveProfiles("RIGHT");
      return;
    }
    if (isLoginScreen()) {
      const firstInput = document.querySelector("input[name=\"userLoginId\"], input[type=\"email\"], input[type=\"text\"], [data-uia=\"login-submit-button\"]");
      if (firstInput && isVisible(firstInput)) setFocus(firstInput);
      return;
    }

    const rows = getBrowseRows();
    if (rows.length) {
      const preferred = rows.find((r) => r.kind === "billboard") || rows.find((r) => r.kind === "carousel") || rows[0];
      if (preferred && preferred.items.length) {
        setFocus(preferred.items[0], { noScroll: true });
      }
    }
  }

  const observer = new MutationObserver(() => {
    if (typeof window === "undefined") return;
    if (window.location.href !== lastUrl) {
      lastUrl = window.location.href;
      clearFocus();
      if (isWatchMode()) hideTitleBar();
    }
    if (!isWatchMode()) {
      autoFocusForCurrentContext();
    }
  });

  function startObserver() {
    if (document.body) {
      document.body.classList.add("rltv-nf-tv");
      observer.observe(document.body, { childList: true, subtree: true });
      setTimeout(autoFocusForCurrentContext, 450);
    }
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", startObserver);
  } else {
    startObserver();
  }

  window.addEventListener("keydown", (e) => {
    // 1. NEVER touch Netflix video playback (/watch/*)! Keep the player 100% native!
    if (isWatchMode()) {
      hideCursorNow();
      return;
    }

    // 2. Let RLTV OSK handle all keys when the On-Screen Keyboard is open
    if (window.__RLTV_OSK__ && typeof window.__RLTV_OSK__.isOpen === "function" && window.__RLTV_OSK__.isOpen()) {
      return;
    }

    // 3. Never interfere with RLTV global system keys (Home, Volume, Mute, OSK F3)
    const k = e.key;
    if (
      k === "F1" || k === "Home" || k === "BrowserHome" || k === "GoHome" || k === "ACHome" ||
      k === "AudioVolumeUp" || k === "VolumeUp" || k === "F12" ||
      k === "AudioVolumeDown" || k === "VolumeDown" || k === "F11" ||
      k === "AudioVolumeMute" || k === "VolumeMute" || k === "F10" ||
      k === "F3"
    ) {
      return;
    }

    hideCursorNow();

    // Detail / Episodes / Preview Modal (strict focus trap)
    const modal = getOpenModal();
    if (modal) {
      const items = getFocusableIn(modal);
      if (k === "ArrowUp") { e.preventDefault(); e.stopPropagation(); moveSpatialInList(items, "UP"); return; }
      if (k === "ArrowDown") { e.preventDefault(); e.stopPropagation(); moveSpatialInList(items, "DOWN"); return; }
      if (k === "ArrowLeft") { e.preventDefault(); e.stopPropagation(); moveSpatialInList(items, "LEFT"); return; }
      if (k === "ArrowRight") { e.preventDefault(); e.stopPropagation(); moveSpatialInList(items, "RIGHT"); return; }
      if (k === "Enter") { e.preventDefault(); e.stopPropagation(); if (focusedEl) activateElement(focusedEl); return; }
      if (k === "Escape" || k === "Backspace" || k === "GoBack") {
        e.preventDefault(); e.stopPropagation();
        const closeBtn = modal.querySelector("[data-uia=\"previewModal-closebtn\"], .previewModal-close, button[aria-label*=\"close\" i]");
        if (closeBtn) closeBtn.click();
        else if (window.history.length > 1) window.history.back();
        return;
      }
      return;
    }

    // Profile Picker ("Who's watching?")
    if (isProfilePicker()) {
      if (k === "ArrowUp") { e.preventDefault(); e.stopPropagation(); moveProfiles("UP"); return; }
      if (k === "ArrowDown") { e.preventDefault(); e.stopPropagation(); moveProfiles("DOWN"); return; }
      if (k === "ArrowLeft") { e.preventDefault(); e.stopPropagation(); moveProfiles("LEFT"); return; }
      if (k === "ArrowRight") { e.preventDefault(); e.stopPropagation(); moveProfiles("RIGHT"); return; }
      if (k === "Enter") { e.preventDefault(); e.stopPropagation(); if (focusedEl) activateElement(focusedEl); return; }
      if (k === "Escape" || k === "Backspace" || k === "GoBack") {
        e.preventDefault(); e.stopPropagation();
        try { chrome.runtime.sendMessage({ type: "RLTV_SWITCH_APP", appId: "launcher" }); } catch {}
        return;
      }
      return;
    }

    // Login Screen
    if (isLoginScreen()) {
      const items = getFocusableIn(document.body);
      if (k === "ArrowUp") { e.preventDefault(); e.stopPropagation(); moveSpatialInList(items, "UP"); return; }
      if (k === "ArrowDown") { e.preventDefault(); e.stopPropagation(); moveSpatialInList(items, "DOWN"); return; }
      if (k === "ArrowLeft") { e.preventDefault(); e.stopPropagation(); moveSpatialInList(items, "LEFT"); return; }
      if (k === "ArrowRight") { e.preventDefault(); e.stopPropagation(); moveSpatialInList(items, "RIGHT"); return; }
      if (k === "Enter") { e.preventDefault(); e.stopPropagation(); if (focusedEl) activateElement(focusedEl); return; }
      if (k === "Escape" || k === "GoBack") {
        e.preventDefault(); e.stopPropagation();
        try { chrome.runtime.sendMessage({ type: "RLTV_SWITCH_APP", appId: "launcher" }); } catch {}
        return;
      }
      return;
    }

    // Browse / Genres / My List / Search (Row-Aware TV Carousels)
    if (k === "ArrowUp") { e.preventDefault(); e.stopPropagation(); moveBrowse("UP"); return; }
    if (k === "ArrowDown") { e.preventDefault(); e.stopPropagation(); moveBrowse("DOWN"); return; }
    if (k === "ArrowLeft") { e.preventDefault(); e.stopPropagation(); moveBrowse("LEFT"); return; }
    if (k === "ArrowRight") { e.preventDefault(); e.stopPropagation(); moveBrowse("RIGHT"); return; }
    if (k === "Enter") {
      e.preventDefault(); e.stopPropagation();
      if (focusedEl) activateElement(focusedEl);
      else autoFocusForCurrentContext();
      return;
    }
    if (k === "Escape" || k === "GoBack" || (k === "Backspace" && !(document.activeElement && /^(INPUT|TEXTAREA)$/.test(document.activeElement.tagName)))) {
      e.preventDefault(); e.stopPropagation();
      if (window.scrollY > 180) {
        window.scrollTo({ top: 0, behavior: "smooth" });
        const rows = getBrowseRows();
        const topRow = rows.find((r) => r.kind === "billboard") || rows[0];
        if (topRow && topRow.items.length) setFocus(topRow.items[0], { noScroll: true });
      } else if (window.location.pathname !== "/browse" && window.location.pathname !== "/browse/") {
        window.location.href = "https://www.netflix.com/browse";
      } else {
        try { chrome.runtime.sendMessage({ type: "RLTV_SWITCH_APP", appId: "launcher" }); } catch {}
      }
      return;
    }
  }, true);

  window.__RLTV_NETFLIX_TV__ = {
    version: "1.1.0",
    getFocusedElement: () => focusedEl,
    isWatchMode,
    getBrowseRows
  };
})();
