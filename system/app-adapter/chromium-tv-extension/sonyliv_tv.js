/**
 * RLTV OS — Dedicated SonyLIV 10-Foot Living-Room Full UI & Remote Engine (v2.0)
 * - Full UI Navigation:
 *   • Left-side vertical navigation toolbar / rail (Search, Home, Sports, Shows,
 *     Movies, Originals, My List, Settings, Profile) with auto-expand on focus,
 *     ArrowUp/ArrowDown traversal, ArrowLeft entry from main content, ArrowRight exit.
 *   • Top header tabs, Hero banner CTAs, horizontal Carousels with auto-pagination,
 *     Search input + results, Show/Episode grids, Settings/Account toggles, and Modals.
 *   • On-Screen Keyboard integration for Search, Mobile Number, and OTP inputs.
 * - Video Playback (/watch*, /live-tv*, /player*, fullscreen, or active playing <video>):
 *   100% NATIVE SonyLIV DRM player (ZERO button overlays, ZERO key hijacking,
 *   ZERO <video> tampering — prevents Widevine/EME playback errors completely!).
 */
(function () {
  if (!/(^|\.)sonyliv\.com$/i.test(window.location.hostname)) return;
  if (window.__RLTV_SONYLIV_TV_ACTIVE__) return;
  window.__RLTV_SONYLIV_TV_ACTIVE__ = true;

  document.documentElement.classList.add("rltv-sl-tv");
  if (document.body) document.body.classList.add("rltv-sl-tv");

  let focusedEl = null;
  let lastMainEl = null;
  let lastSidebarEl = null;
  let activeSidebarRef = null;
  let activeModalRef = null;
  let lastUrl = window.location.href;
  let cursorTimer = null;
  let titleBarTimer = null;
  let pendingSliderTimer = null;

  // Auto-hide mouse cursor during remote navigation & playback
  function hideCursorNow() {
    document.documentElement.classList.add("rltv-sl-hide-cursor");
  }
  function scheduleCursorHide(ms) {
    if (cursorTimer) clearTimeout(cursorTimer);
    cursorTimer = setTimeout(hideCursorNow, ms || 2200);
  }
  const onMouseMove = () => {
    document.documentElement.classList.remove("rltv-sl-hide-cursor");
    scheduleCursorHide(2400);
  };
  window.addEventListener("mousemove", onMouseMove, { passive: true });
  scheduleCursorHide(1200);

  /**
   * Detect active SonyLIV video playback cleanly so playback stays 100% native & DRM-safe.
   * Ignores silent looping hero trailer background previews while browsing.
   */
  function isWatchMode() {
    const path = (window.location.pathname || "").toLowerCase();
    const search = (window.location.search || "").toLowerCase();
    if (
      /\/(watch|player|live-tv|play)(\/|$)/i.test(path) ||
      search.includes("watch=")
    ) {
      return true;
    }
    if (document.fullscreenElement) return true;

    const videos = document.querySelectorAll("video");
    const vw = window.innerWidth || 1920;
    const vh = window.innerHeight || 1080;
    for (const v of videos) {
      const r = v.getBoundingClientRect();
      const isLarge = r.width >= vw * 0.55 && r.height >= vh * 0.45;
      if (!isLarge) continue;
      if (v.muted && v.loop && !v.controls && !v.closest('[class*="player" i], [id*="player" i]')) {
        continue;
      }
      if (!v.paused && v.readyState >= 2) return true;
      if (v.closest('[class*="player-container" i], [class*="video-player" i], [id*="player" i]')) {
        return true;
      }
    }
    return false;
  }

  function ensureTitleBar() {
    if (isWatchMode()) return null;
    const root = document.body || document.documentElement;
    if (!root) return null;
    let tb = document.getElementById("rltv-sl-title-bar");
    if (!tb) {
      tb = document.createElement("div");
      tb.id = "rltv-sl-title-bar";
      tb.innerHTML = `<span class="sl-dot"></span><span class="sl-label"></span><span class="sl-hint"></span>`;
      root.appendChild(tb);
    }
    return tb;
  }

  function hideTitleBar() {
    const tb = document.getElementById("rltv-sl-title-bar");
    if (tb) tb.classList.remove("visible");
  }

  function showTitleBar(label, hint) {
    if (isWatchMode() || !label) {
      hideTitleBar();
      return;
    }
    const tb = ensureTitleBar();
    if (!tb) return;
    const lbl = tb.querySelector(".sl-label");
    const hnt = tb.querySelector(".sl-hint");
    if (lbl) lbl.textContent = label;
    if (hnt) hnt.textContent = hint || "OK: Open  •  Back: Return";
    tb.classList.add("visible");
    if (titleBarTimer) clearTimeout(titleBarTimer);
    titleBarTimer = setTimeout(() => tb.classList.remove("visible"), 2800);
  }

  function isVisible(el) {
    if (!el || !document.contains(el)) return false;
    if (el.closest("#rltv-inline-osk, #rltv-sl-title-bar")) return false;
    const style = window.getComputedStyle(el);
    if (!style || style.display === "none" || style.visibility === "hidden" || parseFloat(style.opacity || "1") < 0.05) {
      return false;
    }
    const r = el.getBoundingClientRect();
    return r.width >= 14 && r.height >= 14;
  }

  function isTextInput(el) {
    if (!el) return false;
    if (el.tagName === "TEXTAREA") return true;
    if (el.tagName === "INPUT") {
      const t = (el.type || "text").toLowerCase();
      return !["checkbox", "radio", "button", "submit", "hidden", "range"].includes(t);
    }
    return el.isContentEditable === true;
  }

  function getAccessibleLabel(el) {
    if (!el) return "";
    const aria = el.getAttribute("aria-label") || el.getAttribute("title") || el.getAttribute("data-tooltip") || "";
    if (aria && aria.trim()) return aria.trim();
    const img = el.querySelector && el.querySelector("img[alt]");
    if (img && img.alt && img.alt.trim()) return img.alt.trim();
    const svgTitle = el.querySelector && el.querySelector("svg title");
    if (svgTitle && svgTitle.textContent && svgTitle.textContent.trim()) return svgTitle.textContent.trim();
    const heading = el.querySelector && el.querySelector("h1, h2, h3, h4, [class*='title' i], [class*='name' i], [class*='label' i]");
    if (heading && heading.textContent && heading.textContent.trim()) {
      return heading.textContent.replace(/\s+/g, " ").trim().slice(0, 64);
    }
    const txt = (el.innerText || el.textContent || "").replace(/\s+/g, " ").trim();
    if (txt) return txt.slice(0, 64);
    const href = el.getAttribute && (el.getAttribute("href") || "");
    if (href) {
      const clean = href.replace(/^\/+|\/+$/g, "").split("/")[0] || "Home";
      return clean.replace(/[-_]/g, " ").replace(/\b\w/g, (m) => m.toUpperCase());
    }
    return "";
  }

  function dispatchHoverEnter(el) {
    if (!el) return;
    try {
      el.dispatchEvent(new MouseEvent("pointerenter", { bubbles: false }));
      el.dispatchEvent(new MouseEvent("mouseenter", { bubbles: false }));
      el.dispatchEvent(new MouseEvent("mouseover", { bubbles: true }));
    } catch {}
  }

  function dispatchHoverLeave(el) {
    if (!el) return;
    try {
      el.dispatchEvent(new MouseEvent("pointerleave", { bubbles: false }));
      el.dispatchEvent(new MouseEvent("mouseleave", { bubbles: false }));
      el.dispatchEvent(new MouseEvent("mouseout", { bubbles: true }));
    } catch {}
  }

  // ============================================================================
  // LEFT-SIDE VERTICAL NAVIGATION TOOLBAR / SIDEBAR ENGINE
  // Detects SonyLIV's left icon/label rail (Search, Home, Sports, Shows, Movies,
  // My List, Settings, Profile) whether rendered as <aside>, <nav>, or custom <div>.
  // ============================================================================
  function getLeftSidebar() {
    const vw = window.innerWidth || 1920;
    const vh = window.innerHeight || 1080;
    const candidates = Array.from(
      document.querySelectorAll(
        'aside, nav, [role="navigation"], [class*="sidebar" i], [class*="side-nav" i], [class*="sidenav" i], [class*="left-nav" i], [class*="leftnav" i], [class*="left-bar" i], [class*="left-menu" i], [class*="rail-nav" i], [class*="vertical-nav" i], [class*="menu-bar" i]'
      )
    );

    let bestContainer = null;
    let bestScore = -1;

    for (const el of candidates) {
      if (!isVisible(el)) continue;
      if (el.closest('[role="dialog"], [aria-modal="true"], main')) continue;
      const r = el.getBoundingClientRect();
      // Left-anchored vertical rail: starts near left edge, narrow width, tall height
      if (r.left > 120) continue;
      if (r.width < 36 || r.width > Math.min(400, vw * 0.28)) continue;
      if (r.height < Math.min(220, vh * 0.30)) continue;
      if (r.height < r.width * 1.15) continue;

      const items = collectSidebarItems(el);
      if (items.length < 2) continue;

      // Prefer containers with vertically stacked distinct items
      const score = items.length * 10 - r.left * 0.1 + (r.height / vh) * 15;
      if (score > bestScore) {
        bestScore = score;
        bestContainer = el;
      }
    }

    return bestContainer;
  }

  function isClickableMenuNode(el) {
    if (!el || !isVisible(el)) return false;
    const tag = el.tagName;
    if (/^(A|BUTTON|INPUT|LI)$/.test(tag)) {
      if (tag === "LI") {
        // Only treat LI as clickable if it doesn't just wrap a child A/BUTTON we already collect
        if (el.querySelector('a[href], button:not([disabled]), [role="button"], [role="link"]')) {
          return false;
        }
      }
      return true;
    }
    const role = (el.getAttribute("role") || "").toLowerCase();
    if (["button", "link", "menuitem", "tab", "option"].includes(role)) return true;
    if (el.hasAttribute("tabindex") && el.getAttribute("tabindex") !== "-1") return true;
    if (typeof el.onclick === "function") return true;
    const style = window.getComputedStyle(el);
    if (style && style.cursor === "pointer") {
      const r = el.getBoundingClientRect();
      // Reasonable menu item bounds (not the whole sidebar container itself)
      if (r.height >= 24 && r.height <= 110 && r.width >= 24 && r.width <= 360) {
        if (el.querySelector("svg, img") || (el.innerText || "").trim().length > 0) {
          return true;
        }
      }
    }
    return false;
  }

  function collectSidebarItems(sidebar) {
    if (!sidebar) return [];
    const sel = [
      "a[href]",
      "a:not([href])",
      "button:not([disabled])",
      'input:not([type="hidden"]):not([disabled])',
      '[role="button"]:not([aria-disabled="true"])',
      '[role="link"]',
      '[role="menuitem"]',
      '[role="tab"]',
      "[tabindex]",
      "li",
      "div",
      "span"
    ].join(", ");

    const raw = Array.from(sidebar.querySelectorAll(sel)).filter((el) => {
      if (el === sidebar) return false;
      if (!isClickableMenuNode(el)) return false;
      const r = el.getBoundingClientRect();
      return r.height >= 22 && r.height <= 120 && r.width >= 22;
    });

    // Deduplicate nested elements (keep the semantic A/BUTTON or innermost clickable row)
    const deduped = [];
    for (const el of raw) {
      const hasSemanticChild = raw.some(
        (other) => other !== el && el.contains(other) && /^(A|BUTTON)$/.test(other.tagName)
      );
      if (hasSemanticChild) continue;
      const hasSemanticParent = raw.some(
        (other) => other !== el && other.contains(el) && /^(A|BUTTON)$/.test(other.tagName)
      );
      if (hasSemanticParent) continue;
      if (deduped.some((prev) => prev.contains(el) || el.contains(prev))) continue;
      deduped.push(el);
    }

    // Group items that share the same visual row (keep one per vertical band if tightly overlapping)
    deduped.sort((a, b) => {
      const ra = a.getBoundingClientRect();
      const rb = b.getBoundingClientRect();
      if (Math.abs(ra.top - rb.top) > 12) return ra.top - rb.top;
      return ra.left - rb.left;
    });

    return deduped;
  }

  function getSidebarItems() {
    const sb = getLeftSidebar();
    if (sb) return { container: sb, items: collectSidebarItems(sb) };

    // Structural fallback: detect 3+ vertically stacked left-edge nav icons/links even without <nav>/<aside>
    const allLeft = Array.from(
      document.querySelectorAll('a[href], button:not([disabled]), [role="button"], [role="link"], [role="menuitem"], [role="tab"]')
    ).filter((el) => {
      if (!isVisible(el)) return false;
      if (el.closest('[role="dialog"], [aria-modal="true"]')) return false;
      const r = el.getBoundingClientRect();
      return r.left <= 95 && r.right <= 260 && r.top >= 40 && r.height >= 24 && r.height <= 90;
    });

    if (allLeft.length >= 3) {
      allLeft.sort((a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top);
      // Verify they are vertically stacked (increasing top)
      let stacked = 0;
      for (let i = 1; i < allLeft.length; i++) {
        if (allLeft[i].getBoundingClientRect().top - allLeft[i - 1].getBoundingClientRect().top >= 18) {
          stacked++;
        }
      }
      if (stacked >= 2) {
        return { container: allLeft[0].parentElement, items: allLeft };
      }
    }
    return { container: null, items: [] };
  }

  function isInSidebar(el) {
    if (!el) return false;
    const { container, items } = getSidebarItems();
    if (!items.length) return false;
    if (items.includes(el)) return true;
    return Boolean(container && container.contains(el));
  }

  function enterSidebar(referenceEl) {
    const { container, items } = getSidebarItems();
    if (!items.length) return false;

    if (focusedEl && !isInSidebar(focusedEl)) {
      lastMainEl = focusedEl;
    }

    if (container && activeSidebarRef !== container) {
      activeSidebarRef = container;
      container.classList.add("rltv-sl-sidebar-active");
      dispatchHoverEnter(container);
    }

    // Pick vertically closest sidebar item to current main focus, or lastSidebarEl
    let target = items[0];
    if (referenceEl && document.contains(referenceEl)) {
      const refY = referenceEl.getBoundingClientRect().top + referenceEl.getBoundingClientRect().height / 2;
      let bestDist = Infinity;
      for (const item of items) {
        const r = item.getBoundingClientRect();
        const dist = Math.abs(r.top + r.height / 2 - refY);
        if (dist < bestDist) {
          bestDist = dist;
          target = item;
        }
      }
    } else if (lastSidebarEl && items.includes(lastSidebarEl)) {
      target = lastSidebarEl;
    }

    setFocus(target);
    return true;
  }

  function leaveSidebar() {
    if (activeSidebarRef) {
      activeSidebarRef.classList.remove("rltv-sl-sidebar-active");
      dispatchHoverLeave(activeSidebarRef);
      activeSidebarRef = null;
    }

    if (lastMainEl && document.contains(lastMainEl) && isVisible(lastMainEl) && !isInSidebar(lastMainEl)) {
      setFocus(lastMainEl);
      return true;
    }

    const rows = getBrowseRows();
    if (rows.length) {
      const preferred =
        rows.find((r) => r.kind === "hero") ||
        rows.find((r) => r.kind === "carousel") ||
        rows[0];
      if (preferred && preferred.items.length) {
        setFocus(preferred.items[0]);
        return true;
      }
    }

    const mainItems = getMainFocusables();
    if (mainItems.length) {
      setFocus(mainItems[0]);
      return true;
    }
    return false;
  }

  function clearFocus() {
    if (focusedEl) {
      focusedEl.classList.remove("rltv-sl-focus");
      focusedEl = null;
    }
    if (activeSidebarRef) {
      activeSidebarRef.classList.remove("rltv-sl-sidebar-active");
      dispatchHoverLeave(activeSidebarRef);
      activeSidebarRef = null;
    }
  }

  function setFocus(el, opts) {
    const options = opts || {};
    if (!el || !document.contains(el) || isWatchMode()) return;
    if (focusedEl && focusedEl !== el) {
      focusedEl.classList.remove("rltv-sl-focus");
      dispatchHoverLeave(focusedEl);
    }
    focusedEl = el;
    el.classList.add("rltv-sl-focus");
    dispatchHoverEnter(el);

    const inSb = isInSidebar(el);
    if (inSb) {
      lastSidebarEl = el;
      const { container } = getSidebarItems();
      if (container && activeSidebarRef !== container) {
        activeSidebarRef = container;
        container.classList.add("rltv-sl-sidebar-active");
        dispatchHoverEnter(container);
      }
    } else {
      if (!getOpenModal()) lastMainEl = el;
      if (activeSidebarRef) {
        activeSidebarRef.classList.remove("rltv-sl-sidebar-active");
        dispatchHoverLeave(activeSidebarRef);
        activeSidebarRef = null;
      }
    }

    try {
      if (el.tabIndex < 0 && !/^(A|BUTTON|INPUT|TEXTAREA|SELECT)$/.test(el.tagName)) {
        el.setAttribute("tabindex", "-1");
      }
      el.focus({ preventScroll: true });
    } catch {}

    if (!options.noScroll && !inSb) {
      const rowParent = el.closest(
        '[class*="tray" i], [class*="rail" i], [class*="carousel" i], [class*="slider" i], section'
      );
      if (rowParent && !el.closest('[role="dialog"], [aria-modal="true"], [class*="modal" i]')) {
        try {
          rowParent.scrollIntoView({ behavior: "smooth", block: "center", inline: "nearest" });
        } catch {}
      }
      try {
        el.scrollIntoView({ behavior: "smooth", block: "nearest", inline: "center" });
      } catch {}
    } else if (!options.noScroll && inSb) {
      try {
        el.scrollIntoView({ behavior: "smooth", block: "nearest", inline: "nearest" });
      } catch {}
    }

    if (!options.silent) {
      const lbl = getAccessibleLabel(el);
      const hint = inSb
        ? "OK: Open  •  Up/Down: Menu  •  Right: Content"
        : getOpenModal()
          ? "OK: Select  •  Back: Close"
          : isTextInput(el)
            ? "OK: Open Keyboard  •  Arrows: Move"
            : "OK: Open  •  Left Edge: Menu";
      showTitleBar(lbl, hint);
    }
  }

  function activateElement(el) {
    if (!el || !document.contains(el)) return;
    if (isTextInput(el)) {
      el.focus();
      if (window.__RLTV_OSK__ && typeof window.__RLTV_OSK__.open === "function") {
        window.__RLTV_OSK__.open(el);
      }
      return;
    }
    const wasInSidebar = isInSidebar(el);
    let target = el;
    if (!/^(A|BUTTON|INPUT|SELECT)$/.test(el.tagName)) {
      const inner = el.querySelector('a[href], button:not([disabled]), [role="button"], [role="link"]');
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

    // After clicking a sidebar item (e.g. Search, Settings, Movies, Shows),
    // automatically focus any newly revealed Search input or main page content.
    if (wasInSidebar) {
      setTimeout(() => {
        if (isWatchMode()) return;
        const searchInput = document.querySelector(
          'input[type="search"], input[placeholder*="search" i], input[aria-label*="search" i]'
        );
        if (searchInput && isVisible(searchInput)) {
          setFocus(searchInput);
          return;
        }
        const modal = getOpenModal();
        if (modal) {
          ensureInitialFocus();
        }
      }, 320);
    }
  }

  function getOpenModal() {
    const selectors = [
      '[role="dialog"]',
      '[aria-modal="true"]',
      '[class*="modal-content" i]',
      '[class*="modal-body" i]',
      '[class*="login-modal" i]',
      '[class*="signin-modal" i]',
      '[class*="profile-modal" i]',
      '[class*="popup-container" i]',
      '[class*="dialog" i]'
    ];
    for (const sel of selectors) {
      const nodes = document.querySelectorAll(sel);
      for (const n of nodes) {
        if (n.closest("#rltv-inline-osk, #rltv-sl-title-bar")) continue;
        const r = n.getBoundingClientRect();
        if (isVisible(n) && r.width > 220 && r.height > 150) {
          return n;
        }
      }
    }
    return null;
  }

  function getFocusableIn(root, excludeSidebar) {
    if (!root) return [];
    const { container: sbContainer } = excludeSidebar ? getSidebarItems() : { container: null };
    const sel = [
      "button:not([disabled])",
      "a[href]",
      'input:not([type="hidden"]):not([disabled])',
      "textarea:not([disabled])",
      "select:not([disabled])",
      '[role="button"]:not([aria-disabled="true"])',
      '[role="link"]',
      '[role="menuitem"]',
      '[role="option"]',
      '[role="tab"]',
      '[role="switch"]',
      '[role="checkbox"]',
      '[role="radio"]',
      '[tabindex]:not([tabindex="-1"])',
      '[class*="card" i]',
      '[class*="tile" i]',
      '[class*="episode" i]'
    ].join(", ");

    const raw = Array.from(root.querySelectorAll(sel)).filter((el) => {
      if (!isVisible(el)) return false;
      if (sbContainer && sbContainer.contains(el)) return false;
      if (/^(DIV|SPAN|LI|SECTION|ARTICLE)$/.test(el.tagName)) {
        const hasInteractiveAttr =
          el.hasAttribute("role") ||
          el.hasAttribute("tabindex") ||
          typeof el.onclick === "function";
        if (!hasInteractiveAttr) {
          const style = window.getComputedStyle(el);
          if (!style || style.cursor !== "pointer") return false;
        }
      }
      return true;
    });

    // Deduplicate nested clickable wrappers cleanly
    return raw.filter((el) => {
      const hasInteractiveChild = raw.some(
        (other) => other !== el && el.contains(other) && /^(A|BUTTON|INPUT|SELECT|TEXTAREA)$/.test(other.tagName)
      );
      if (hasInteractiveChild) return false;
      const hasAnchorParent = raw.some(
        (other) => other !== el && other.contains(el) && other.tagName === "A"
      );
      if (hasAnchorParent) return false;
      return true;
    });
  }

  function getMainFocusables() {
    return getFocusableIn(document.body, true);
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

      const score = primary + secondary * 2.4;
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

  function dedupeRowItems(items, sbContainer) {
    const out = [];
    for (const el of items) {
      if (!isVisible(el)) continue;
      if (sbContainer && sbContainer.contains(el)) continue;
      if (out.some((prev) => prev === el || prev.contains(el) || el.contains(prev))) continue;
      out.push(el);
    }
    out.sort((a, b) => a.getBoundingClientRect().left - b.getBoundingClientRect().left);
    return out;
  }

  function getBrowseRows() {
    const rows = [];
    const seenContainers = new Set();
    const { container: sbContainer } = getSidebarItems();

    // 1. Top Horizontal Header Bar (skip if it's actually the vertical left sidebar)
    const headers = Array.from(document.querySelectorAll('header, [class*="top-nav" i], [class*="header" i]'));
    for (const header of headers) {
      if (!isVisible(header)) continue;
      if (sbContainer && (header === sbContainer || sbContainer.contains(header))) continue;
      const r = header.getBoundingClientRect();
      if (r.width < r.height * 1.5 || r.top > 180) continue;
      const navItems = dedupeRowItems(
        Array.from(
          header.querySelectorAll('a[href], button:not([disabled]), input:not([type="hidden"]), [role="button"], [role="tab"]')
        ),
        sbContainer
      );
      if (navItems.length) {
        rows.push({ kind: "nav", container: header, items: navItems });
        seenContainers.add(header);
        break;
      }
    }

    // 2. Active Search Input Row (if on Search page)
    const searchInputs = Array.from(
      document.querySelectorAll('input[type="search"], input[placeholder*="search" i], input[aria-label*="search" i]')
    ).filter((el) => isVisible(el) && (!sbContainer || !sbContainer.contains(el)));
    if (searchInputs.length) {
      const alreadyInNav = rows.some((r) => r.items.includes(searchInputs[0]));
      if (!alreadyInNav) {
        rows.push({ kind: "search", container: searchInputs[0].parentElement, items: searchInputs });
      }
    }

    // 3. Hero / Masthead Banner CTAs
    const hero = document.querySelector(
      '[class*="masthead" i], [class*="hero" i], [class*="banner" i], [class*="spotlight" i]'
    );
    if (hero && isVisible(hero) && !seenContainers.has(hero) && (!sbContainer || !sbContainer.contains(hero))) {
      const heroBtns = dedupeRowItems(
        Array.from(hero.querySelectorAll('a[href], button:not([disabled]), [role="button"]')).filter((el) => {
          const r = el.getBoundingClientRect();
          const cls = String(el.className || "").toLowerCase();
          if (cls.includes("prev") || cls.includes("next") || cls.includes("arrow")) return false;
          return r.width >= 36 && r.height >= 24;
        }),
        sbContainer
      );
      if (heroBtns.length) {
        rows.push({ kind: "hero", container: hero, items: heroBtns });
        seenContainers.add(hero);
      }
    }

    // 4. Content Carousels / Trays / Horizontal Rails
    const railNodes = Array.from(
      document.querySelectorAll(
        '[class*="tray" i], [class*="rail" i], [class*="carousel" i], [class*="slider" i], [class*="swiper" i], [class*="slick-slider" i], section'
      )
    );
    for (const railEl of railNodes) {
      if (seenContainers.has(railEl)) continue;
      if (sbContainer && (railEl === sbContainer || sbContainer.contains(railEl))) continue;
      if (railEl.closest('[role="dialog"], [aria-modal="true"], header')) continue;
      if (!isVisible(railEl)) continue;

      const cards = dedupeRowItems(
        Array.from(
          railEl.querySelectorAll(
            'a[href], [class*="card" i], [class*="tile" i], [class*="poster" i], [role="button"]'
          )
        ).filter((el) => {
          const cls = String(el.className || "").toLowerCase();
          if (cls.includes("prev") || cls.includes("next") || cls.includes("arrow")) return false;
          const r = el.getBoundingClientRect();
          return r.width >= 56 && r.height >= 40 && r.right > 16 && r.left < window.innerWidth - 16;
        }),
        sbContainer
      );

      if (cards.length >= 2) {
        const alreadyClaimed = rows.some(
          (r) => r.items.length > 0 && cards.every((c) => r.items.includes(c))
        );
        if (!alreadyClaimed) {
          rows.push({ kind: "carousel", container: railEl, items: cards });
          seenContainers.add(railEl);
        }
      }
    }

    // 5. Full-Page Y-Grouped Grid Fallback (Settings, Account, Search Results, Episodes, Sports, Login)
    const claimed = new Set();
    for (const r of rows) r.items.forEach((it) => claimed.add(it));
    const remaining = getMainFocusables().filter((el) => !claimed.has(el));
    if (remaining.length) {
      const byY = [];
      for (const c of remaining) {
        const cy = Math.round(c.getBoundingClientRect().top / 52) * 52;
        let grp = byY.find((g) => Math.abs(g.y - cy) <= 56);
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
      ? '.slick-next, .swiper-button-next, button[class*="next" i], [role="button"][class*="next" i], [aria-label*="next" i]'
      : '.slick-prev, .swiper-button-prev, button[class*="prev" i], [role="button"][class*="prev" i], [aria-label*="prev" i]';
    const btn = rowContainer.querySelector(sel);

    if (btn && isVisible(btn) && !btn.disabled && btn.getAttribute("aria-disabled") !== "true") {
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
      }, 320);
      return true;
    }

    const scroller = [rowContainer, ...Array.from(rowContainer.querySelectorAll("div, ul"))].find(
      (el) => el.scrollWidth > el.clientWidth + 40
    );
    if (scroller) {
      if (direction === "LEFT" && scroller.scrollLeft <= 4) return false;
      if (direction === "RIGHT" && scroller.scrollLeft + scroller.clientWidth >= scroller.scrollWidth - 4) return false;
      const delta = Math.round(scroller.clientWidth * 0.72) * (direction === "RIGHT" ? 1 : -1);
      try {
        scroller.scrollBy({ left: delta, behavior: "smooth" });
      } catch {
        scroller.scrollLeft += delta;
      }
      return true;
    }
    return false;
  }

  function moveInSidebar(dir) {
    const { items } = getSidebarItems();
    if (!items.length) return false;
    const idx = focusedEl ? items.indexOf(focusedEl) : -1;

    if (dir === "DOWN") {
      const next = idx === -1 ? 0 : Math.min(items.length - 1, idx + 1);
      setFocus(items[next]);
      return true;
    }
    if (dir === "UP") {
      const prev = idx === -1 ? 0 : Math.max(0, idx - 1);
      setFocus(items[prev]);
      return true;
    }
    if (dir === "RIGHT") {
      return leaveSidebar();
    }
    // ArrowLeft inside left sidebar stays cleanly at edge
    return true;
  }

  function moveBrowse(dir) {
    // Handle vertical navigation inside the left sidebar cleanly!
    if (focusedEl && isInSidebar(focusedEl)) {
      return moveInSidebar(dir);
    }

    const rows = getBrowseRows();
    if (!rows.length) {
      if (dir === "LEFT" && enterSidebar(focusedEl)) return true;
      return moveSpatialInList(getMainFocusables(), dir);
    }

    let pos = focusedEl ? findRowPosition(rows, focusedEl) : null;
    if (!pos) {
      const preferred =
        rows.find((r) => r.kind === "search") ||
        rows.find((r) => r.kind === "hero") ||
        rows.find((r) => r.kind === "carousel") ||
        rows[0];
      setFocus(preferred.items[0]);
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
      // At leftmost item of a carousel: try paginating left first; if already at start, step into Left Sidebar!
      if (row.kind === "carousel" && paginateCarousel(row.container, "LEFT")) {
        return true;
      }
      if (enterSidebar(focusedEl)) {
        return true;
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
        return true;
      }
      window.scrollBy({ top: -Math.round(window.innerHeight * 0.55), behavior: "smooth" });
      return true;
    }

    return false;
  }

  function handleBackKey() {
    const modal = getOpenModal();
    if (modal) {
      const closeBtn = modal.querySelector(
        'button[aria-label*="close" i], [class*="close" i], button[data-testid*="close" i]'
      );
      if (closeBtn && isVisible(closeBtn)) {
        closeBtn.click();
      } else {
        window.history.back();
      }
      setTimeout(() => {
        if (lastMainEl && document.contains(lastMainEl) && isVisible(lastMainEl)) {
          setFocus(lastMainEl);
        }
      }, 220);
      return;
    }

    // If currently in main content and a left sidebar exists, pressing Back on Home root
    // steps cleanly into the sidebar first (classic Android TV / Fire TV UX); pressing Back
    // again from inside the sidebar exits back to RLTV Launcher!
    const path = (window.location.pathname || "/").replace(/\/+$/, "") || "/";
    if (path !== "/" && path !== "/home" && window.history.length > 1) {
      window.history.back();
      return;
    }

    if (focusedEl && !isInSidebar(focusedEl) && getSidebarItems().items.length > 0) {
      enterSidebar(focusedEl);
      return;
    }

    try {
      chrome.runtime.sendMessage({ type: "RLTV_SWITCH_APP", appId: "launcher" });
    } catch {}
  }

  function ensureInitialFocus() {
    if (isWatchMode()) {
      clearFocus();
      hideTitleBar();
      return;
    }
    const modal = getOpenModal();
    if (modal) {
      if (activeModalRef !== modal) {
        if (focusedEl && !modal.contains(focusedEl) && !isInSidebar(focusedEl)) {
          lastMainEl = focusedEl;
        }
        activeModalRef = modal;
        const mItems = getFocusableIn(modal, false);
        if (mItems.length) setFocus(mItems[0]);
      }
      return;
    } else if (activeModalRef) {
      activeModalRef = null;
      if (lastMainEl && document.contains(lastMainEl) && isVisible(lastMainEl)) {
        setFocus(lastMainEl, { silent: true });
        return;
      }
    }

    if (!focusedEl || !document.contains(focusedEl) || !isVisible(focusedEl)) {
      const rows = getBrowseRows();
      if (rows.length) {
        const preferred =
          rows.find((r) => r.kind === "search") ||
          rows.find((r) => r.kind === "hero") ||
          rows.find((r) => r.kind === "carousel") ||
          rows[0];
        if (preferred.items.length) {
          setFocus(preferred.items[0], { silent: true, noScroll: true });
          return;
        }
      }
      const { items: sbItems } = getSidebarItems();
      if (sbItems.length) {
        setFocus(sbItems[0], { silent: true, noScroll: true });
      }
    }
  }

  // Main TV Remote Key Listener (capture phase; 100% hands-off during playback & OSK!)
  const onKeyDown = (e) => {
    if (window.__RLTV_OSK__ && window.__RLTV_OSK__.isOpen && window.__RLTV_OSK__.isOpen()) {
      return;
    }
    if (
      e.key === "F12" ||
      e.key === "BrowserHome" ||
      e.key === "HomePage" ||
      e.key === "ACHome" ||
      e.code === "BrowserHome" ||
      e.key === "F3" ||
      e.key === "F6"
    ) {
      return;
    }

    // 100% NATIVE DRM-SAFE PLAYBACK: never intercept keys or render overlays during playback!
    if (isWatchMode()) {
      clearFocus();
      hideTitleBar();
      scheduleCursorHide(800);
      return;
    }

    const activeEl = document.activeElement;
    if (isTextInput(activeEl) && (e.key === "ArrowLeft" || e.key === "ArrowRight")) {
      // Allow ArrowLeft at caret position 0 to step into Left Sidebar!
      const selStart = typeof activeEl.selectionStart === "number" ? activeEl.selectionStart : -1;
      if (e.key === "ArrowLeft" && selStart === 0 && getSidebarItems().items.length > 0) {
        e.preventDefault();
        e.stopPropagation();
        enterSidebar(activeEl);
        return;
      }
      return;
    }

    const dirMap = {
      ArrowUp: "UP",
      ArrowDown: "DOWN",
      ArrowLeft: "LEFT",
      ArrowRight: "RIGHT"
    };

    if (dirMap[e.key]) {
      e.preventDefault();
      e.stopPropagation();
      hideCursorNow();
      const modal = getOpenModal();
      if (modal) {
        moveSpatialInList(getFocusableIn(modal, false), dirMap[e.key]);
      } else {
        moveBrowse(dirMap[e.key]);
      }
      return;
    }

    if (e.key === "Enter" || e.key === "Select") {
      if (focusedEl && document.contains(focusedEl)) {
        e.preventDefault();
        e.stopPropagation();
        activateElement(focusedEl);
      }
      return;
    }

    if (e.key === "Escape" || e.key === "GoBack" || e.key === "BrowserBack") {
      e.preventDefault();
      e.stopPropagation();
      handleBackKey();
    }
  };
  window.addEventListener("keydown", onKeyDown, true);

  const observer = new MutationObserver(() => {
    if (typeof window === "undefined") return;
    if (window.location.href !== lastUrl) {
      lastUrl = window.location.href;
      if (isWatchMode()) {
        clearFocus();
        hideTitleBar();
      } else {
        setTimeout(ensureInitialFocus, 260);
      }
      return;
    }
    if (isWatchMode()) {
      clearFocus();
      hideTitleBar();
    } else if (getOpenModal() && activeModalRef !== getOpenModal()) {
      ensureInitialFocus();
    }
  });

  if (document.body) {
    observer.observe(document.body, { childList: true, subtree: true });
  }
  const onFullscreenChange = () => {
    if (isWatchMode()) {
      clearFocus();
      hideTitleBar();
    } else {
      setTimeout(ensureInitialFocus, 200);
    }
  };
  document.addEventListener("fullscreenchange", onFullscreenChange);

  setTimeout(ensureInitialFocus, 450);

  // Expose diagnostic hook for automated Vitest tests
  window.__RLTV_SONYLIV_TV__ = {
    isWatchMode,
    getFocused: () => focusedEl,
    getLeftSidebar,
    getSidebarItems,
    enterSidebar,
    ensureInitialFocus,
    destroy: () => {
      window.removeEventListener("keydown", onKeyDown, true);
      window.removeEventListener("mousemove", onMouseMove);
      document.removeEventListener("fullscreenchange", onFullscreenChange);
      observer.disconnect();
      delete window.__RLTV_SONYLIV_TV_ACTIVE__;
    },
  };
})();
