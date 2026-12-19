/**
 * One remote focus manager for Chromium. Each app may describe its markup,
 * but only the companion owns a keyboard listener. There is no idle scan.
 */
globalThis.createRLTVNavigation = function ({ keyboard, home }) {
  const host = location.hostname;
  const youtube = /(^|\.)youtube\.com$/i.test(host);
  const netflix = /(^|\.)netflix\.com$/i.test(host);
  const sony = /(^|\.)sonyliv\.com$/i.test(host);
  const prime = /(^|\.)primevideo\.com$/i.test(host);
  const catalog = prime || sony || netflix;
  const google = host === "www.google.com" || host === "google.com";
  const music = host === "open.spotify.com";
  const track = '[data-testid="tracklist-row"]';
  const nowPlaying = '[data-testid="now-playing-bar"]';
  const group = '[role="listitem"],[data-encore-id="card"]';
  const main = 'main,[role=main],#main-view,.home-main-div';
  const sidebar = 'nav,[role=navigation],.sidebar,[class*="side-menu" i],[class*="sidenav" i],li[class*="menuLI_"]';
  const controls = 'button,a[href],[role=button],[role=link]';
  const header = netflix ? 'header,.pinning-header,.main-header,.tabbed-primary-navigation' :
    prime ? 'header,nav,[data-testid=pv-navigation-bar]' : 'header,[data-testid=global-nav-bar]';
  const searchButton = '.searchTab,[data-uia="search-box-launcher"],[data-testid=pv-nav-search-dropdown-trigger]';
  const searchInput = '.searchInput input,input[type=search],input[data-uia="search-box-input"],[data-testid=pv-nav-search-dropdown] input[name=phrase],input[name=phrase]';
  const phoneSearchInput = searchInput + ',input[data-testid="search-input"],input[role=searchbox],input[id*="search" i],' +
    'input[name=q],textarea[name=q],input[name=search],input[placeholder*="search" i],' +
    'input[aria-label*="search" i],[role=search] input,form[action*="/search"] input';
  const account = '.account-dropdown-button,[data-uia="account-dropdown-button"],.notifications-menu .notifications';
  const profile = '.profile-link,[data-uia="profile-gate-container"] .profile a';
  const poster = '.slider-refocus,.title-card-container,.title-card,[data-uia="title-card"]';
  const titleLink = 'a.slider-refocus,a[href*="/watch/"],a[href*="/title/"],a[href*="jbv="]';
  const primeMenu = '[data-testid^="pv-nav-"][data-testid$="-dropdown"]:not([aria-hidden=true])';
  const dropdown = '.account-drop-down,.notifications-container,.sub-menu,[role=listbox],.dropdown-menu,' + primeMenu;
  const play = '[data-uia=play-button],[data-uia=play],[data-uia=resume-button],a[href*="/watch/"]';
  const text = 'textarea,input:not([type=checkbox],[type=radio],[type=button],[type=submit],[type=range],[type=file],[type=reset],[type=image],[type=hidden])';
  const excluded = '#rltv-inline-osk,#rltv-sys-vol-hud,[hidden],[inert],[aria-hidden=true],[aria-disabled=true],:disabled';
  const layers = [
    'dialog[open],[role=dialog],[role=alertdialog],[aria-modal=true],[role=menu]',
    netflix && '.previewModal--wrapper:not(.mini-modal),.nf-modal-body,[data-uia="modal-content-wrapper"],' + dropdown,
    prime && primeMenu + ',[role=listbox]',
    sony && '.modal-content,.modal-body,[class*="login-modal" i],[class*="popup-container" i]'
  ].filter(Boolean).join(",");
  const selectors = [
    controls, 'input,textarea,select,[onclick],[tabindex]:not([tabindex="-1"])',
    '[role=tab],[role=menuitem],[role=menuitemcheckbox],[role=menuitemradio],[role=option]',
    '[role=checkbox],[role=radio],[role=switch],[role=gridcell],.listItem,.cardBox',
    music && track,
    netflix && [profile,poster,account,searchButton,'.profile-button,[data-uia=profile-manage-button]',
      '.episode-item,.titleCardList--container,.dropdown-toggle,.dropdown-menu li,.sub-menu-link',
      '[data-uia=previewModal-closebtn],[data-uia=episode-play-button]'].join(","),
    sony && '[class*="card" i],[class*="tile" i],[class*="episode" i],[class*="menu-item" i]'
  ].filter(Boolean).join(",");
  const primeList = '[data-testid=card-container-list]';
  const slides = '.slick-slide,.swiper-slide,.slider-item,.poster-card,' + primeList + ' > li';
  const card = '.title-card-container,.slider-item,.slick-slide,.profile,.cardBox,.listItem' +
    (prime || sony ? ',.poster-card,.swiper-slide,' + primeList + ' > li' : '') +
    (netflix ? ',.title-card,[data-uia=title-card]' : '');
  const heroControls = '.hero-banner,.billboard-links,.playBtnRevamp,[data-testid=top-hero-card]';
  const carousel = '.lolomoRow,[data-list-context],.content-tray,.swiper,.swiper-container,.slick-slider,[aria-roledescription=carousel],' + primeList;
  const previous = '.handlePrev,.swiper-button-prev,.slick-prev,[aria-label*="See previous titles" i],[data-testid=left-arrow]';
  const next = '.handleNext,.swiper-button-next,.slick-next,[aria-label*="See more titles" i],[data-testid=right-arrow]';
  const close = '[aria-label*="close" i],[aria-label*="dismiss" i],[data-testid*="close" i],[data-uia="previewModal-closebtn"],.close';
  const transport = {
    MediaPlayPause: "control-button-playpause",
    MediaTrackNext: "control-button-skip-forward",
    MediaTrackPrevious: "control-button-skip-back",
    MediaFastForward: "control-button-skip-forward",
    MediaRewind: "control-button-skip-back"
  };
  const directions = { ArrowUp:[0,-1], ArrowDown:[0,1], ArrowLeft:[-1,0], ArrowRight:[1,0] };
  const backKeys = new Set(["Escape","GoBack","BrowserBack","Backspace"]);
  const focusClass = "rltv-spatial-focus";
  let current = null, last = null, scope = document, index = null;
  let page = location.href, pending = null, pageTimer = 0;
  let sideOrigin = null, restoring = 0, headerOrigin = null;
  const origins = new Map();
  let paging = null, preferredX = null, rowCheck = 0, railFrame = 0;
  let waitingForStart = false, openingSearch = false;
  let awaitingRow = null, awaitingTitle = null;
  const exhausted = new WeakSet();
  const historyFocus = new Map();
  // A virtualized row can replace even the element that opened a dialog.
  const identity = el => el?.getAttribute("data-video-id") ||
    (el?.getAttribute("href") !== "#" && el?.getAttribute("href")) || el?.getAttribute("aria-label") || el?.id;
  const snapshot = item => ({x:item.x, y:item.y, zone:item.zone, id:catalog && identity(item.el)});
  const remember = item => {
    if (historyFocus.size >= 12) historyFocus.delete(historyFocus.keys().next().value);
    historyFocus.set(page, snapshot(item));
  };
  const invalidate = () => { index = null; };
  const inView = r => r.bottom > 0 && r.top < innerHeight && r.right > 0 && r.left < innerWidth;
  const centerX = r => (r.left + r.right) / 2;
  const centerY = r => (r.top + r.bottom) / 2;
  const onScreen = el => el?.isConnected && inView(el.getBoundingClientRect());
  const blocked = el => !el.isConnected || el.closest(excluded);
  const usable = el => {
    if (!el || blocked(el)) return false;
    const r = el.getBoundingClientRect();
    const css = getComputedStyle(el);
    return r.width > 5 && r.height > 5 && css.visibility === "visible" &&
      css.opacity !== "0" && css.pointerEvents !== "none";
  };
  const nativePage = () => (youtube && /^\/tv(?:\/|$)/.test(location.pathname)) ||
    (prime && /^\/(?:region\/[^/]+\/)?(?:watch|player)(?:\/|$)/i.test(location.pathname)) ||
    (netflix && /^\/(?:[a-z]{2}(?:-[a-z]{2})?\/)?watch(?:\/|$)/i.test(location.pathname)) ||
    (sony && (/\/(watch|player|live-tv|play)(\/|$)/i.test(location.pathname) || new URLSearchParams(location.search).has("watch")));

  function activeLayer() {
    const found = [...document.querySelectorAll(layers)].filter(el => onScreen(el) && usable(el) &&
      (!catalog || (!el.closest(".previewModal--wrapper.mini-modal") && el.checkVisibility?.({opacityProperty:true}) !== false)));
    return found.at(-1) || document;
  }

  function visibleEditor(el) {
    if (document.getElementById("rltv-standby") || !usable(el) || !onScreen(el) || fieldClipped(el) || el.readOnly ||
        el.checkVisibility?.({opacityProperty:true}) === false) return false;
    const layer = activeLayer();
    // A combobox can own its suggestions without being inside the listbox.
    return layer === document || layer.contains(el) ||
      (layer.matches("[role=listbox]") && layer.id && el.getAttribute("aria-controls") === layer.id);
  }

  // D-pad focus is visual until OK. Send is also an explicit request to edit,
  // but only the selected search box may acquire focus on the phone's behalf.
  let interaction = 0;
  async function focusPhoneSearch() {
    if (nativePage() || document.hidden || !document.hasFocus() || document.getElementById("rltv-standby")) return null;
    const start = location.href;
    const generation = interaction;
    const trigger = current;
    if (!openingSearch && (netflix || prime) && current?.matches(searchButton) &&
        current.classList.contains(focusClass) && (current === document.activeElement || document.activeElement === document.body) &&
        visibleEditor(current) && current.getAttribute("aria-expanded") !== "true") {
      activate();
    }
    // Reuse the normal delayed Prime/Netflix dropdown handling. Never click a
    // second time while OK is already opening it, or wait indefinitely.
    const deadline = performance.now() + 700;
    while (openingSearch && performance.now() < deadline) {
      await new Promise(resolve => setTimeout(resolve, 25));
      if (generation !== interaction || document.hidden || !document.hasFocus() || location.href !== start ||
          (current !== trigger && !current?.matches(searchInput))) return null;
    }
    if (openingSearch || !current?.classList.contains(focusClass) || !visibleEditor(current)) return null;
    const active = document.activeElement;
    if (active && active !== document.body && active !== current && !current.contains(active)) return null;
    const searchPage = (music || catalog) && /^\/search(?:\/|$)/i.test(location.pathname);
    const fields = current.matches(phoneSearchInput) || (searchPage && current.matches(text))
      ? [current] : [...current.querySelectorAll(phoneSearchInput)];
    const eligible = fields.filter(el => (el instanceof HTMLTextAreaElement ||
      (el instanceof HTMLInputElement && /^(text|search)$/.test(el.type))) && visibleEditor(el));
    if (eligible.length !== 1) return null;
    const field = eligible[0];
    field.focus({preventScroll:true});
    return field;
  }

  function fieldClipped(el) {
    // A collapsed sign-in step can leave full-sized inputs in a zero-height box.
    for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
      if (!p.clientHeight && /hidden|clip/.test(getComputedStyle(p).overflowY)) return true;
    }
    return false;
  }

  function railBounds(rail) {
    const mask = rail.querySelector(".slider,.slick-list");
    // Slick sometimes leaves the list overflow visible and clips at the
    // outer rail. Its narrower list width otherwise cuts off the last title.
    const port = mask && (!mask.matches(".slick-list") || getComputedStyle(mask).overflowX !== "visible") ? mask : rail;
    const r = port.getBoundingClientRect();
    if (!r.width) return [0,innerWidth];
    // Prime reserves the padded edges for its floating arrow buttons.
    const css = port.matches(primeList) && getComputedStyle(port);
    const insetLeft = css ? parseFloat(css.paddingLeft) || 0 : 0;
    const insetRight = css ? parseFloat(css.paddingRight) || 0 : 0;
    const left = port.scrollLeft > insetLeft ? insetLeft : 0;
    const right = port.scrollWidth - port.clientWidth - port.scrollLeft > insetRight ? insetRight : 0;
    const outer = port === rail ? r : rail.getBoundingClientRect();
    return [Math.max(0,r.left + left,outer.left), Math.min(innerWidth,r.right - right,outer.right)];
  }

  function insideRail(r, bounds) {
    const width = Math.min(r.width,bounds[1]-bounds[0]);
    return width > 0 && Math.min(r.right,bounds[1]) - Math.max(r.left,bounds[0]) >= width - 2;
  }

  // Ignore our own focus outline and text-only playback clock ticks. Geometry
  // is reused until the site changes the layout or the user scrolls.
  function changed(records) {
    // Re-rendering a focused link (for example expanding the SonyLIV menu)
    // can replace its class attribute without replacing the node.
    if (catalog && current?.isConnected && !current.classList.contains(focusClass) &&
        !nativePage() && !document.fullscreenElement) current.classList.add(focusClass);
    for (const m of records) {
      const el = m.target;
      if (el.closest?.("#rltv-inline-osk,#rltv-sys-vol-hud,#rltv-software-dimmer")) continue;
      if (m.type === "childList" && ![...m.addedNodes, ...m.removedNodes].some(n => n.nodeType === 1)) continue;
      if (m.attributeName === "class") {
        const clean = s => (s || "").split(/\s+/).filter(c => c && c !== focusClass).join(" ");
        if (clean(m.oldValue) === clean(el.getAttribute("class"))) continue;
      }
      if (m.attributeName === "style" && el.closest?.('[role=progressbar],[data-testid=progress-bar]')) continue;
      invalidate();
      break;
    }
    // Detail panels can arrive long after the click, once the title data loads.
    const newLayer = catalog && current && records.some(m => m.type === "childList" &&
      [...m.addedNodes].some(n => n.nodeType === 1 && (n.matches(layers) || n.querySelector(layers))));
    if (!paging && index === null && !restoring && (waitingForStart || openingSearch || newLayer ||
        (current && (!current.isConnected || page !== location.href || nativePage())) ||
        (catalog && scope !== document && (!scope.isConnected || blocked(scope))))) {
      clearTimeout(pageTimer);
      pageTimer = setTimeout(restore, 65);
    }
  }
  const observer = new MutationObserver(changed);
  let observing = false;
  function observe() {
    if (observing) return;
    observing = true;
    observer.observe(document.documentElement, {childList:true, subtree:true, attributes:true, attributeOldValue:true,
      attributeFilter:["class","style","hidden","disabled","aria-hidden","aria-disabled","inert","open","tabindex","href","role","aria-selected","aria-expanded"]});
  }
  const listeners = new AbortController();
  const { signal } = listeners;
  const noteInteraction = () => { interaction++; };
  for (const event of ["pointerdown", "keydown", "pagehide"]) {
    window.addEventListener(event, noteInteraction, {capture:true, signal});
  }
  function onLayout(event) {
    invalidate();
    // Lazy artwork, a resize or the site's own focus handler can snap a
    // scroller back after keydown. Recheck only that row, once per frame.
    const item = last;
    if (railFrame || !catalog || !item?.rail || !item.tile || paging ||
        (event.type === "scroll" && (!(event.target instanceof Element) || !item.rail.contains(event.target))) ||
        !document.documentElement.classList.contains("rltv-remote")) return;
    railFrame = requestAnimationFrame(() => {
      railFrame = 0;
      if (item !== last || !current?.isConnected || document.hidden || nativePage() || paging) return;
      const bounds = railBounds(item.rail);
      const r = current.getBoundingClientRect();
      if (insideRail(r,bounds) || !inView(item.rail.getBoundingClientRect())) return;
      if (!revealTitle(current,item.rail,r,bounds)) {
        const visible = nearest(railCards(item.rail),item);
        if (visible && visible.el !== current) highlight(visible);
      }
    });
  }
  window.addEventListener("resize", onLayout, {signal});
  window.addEventListener("scroll", onLayout, {capture:true,signal});
  document.addEventListener("fullscreenchange", () => { clear(); invalidate(); }, {signal});
  window.addEventListener("popstate", () => { invalidate(); clearTimeout(pageTimer); pageTimer = setTimeout(restore, 90); }, {signal});
  window.addEventListener("mousemove", e => {
    if (e.isTrusted && (e.movementX || e.movementY)) document.documentElement.classList.remove("rltv-remote");
  }, {passive:true,signal});

  function primaryControl(tile) {
    if (music) return tile.querySelector('[role=button],a[href]');
    if (prime || sony) {
      if (tile.matches(controls)) return tile;
      const link = tile.querySelector('[data-testid=packshot] a[href],a[href],[role=link]');
      if (link) return link;
    }
    if (netflix) {
      if (tile.matches(controls)) return tile;
      const title = tile.querySelector(titleLink) || tile.querySelector(".slider-refocus");
      if (title) return title;
    }
    return tile.querySelector(controls);
  }

  function collect() {
    observe();
    if (index && index.href === location.href && performance.now() < index.until) return index;
    const root = activeLayer();
    const items = [], byNode = new Map(), groups = new Set(), bounds = new Map();
    // Browse trailers can fill the screen. Only the actual watch route owns input.
    const media = !netflix && [...document.querySelectorAll("video")].find(v => {
      if ((prime || sony) && v.closest('[data-testid=top-hero],[data-testid=card],.hero-banner,.spotlight-link-revamp,.slick-slide')) return false;
      const r = v.getBoundingClientRect();
      return !v.ended && inView(r) && r.width >= innerWidth * .72 && r.height >= innerHeight * .65 &&
        !(v.loop && v.muted && !v.controls) && getComputedStyle(v).visibility === "visible";
    });
    if (!media || root !== document) for (const raw of root.querySelectorAll(selectors)) {
      if (raw.closest(excluded)) continue;
      if (prime && (raw.matches('[data-testid=left-arrow],[data-testid=right-arrow]') ||
          raw.matches('[data-testid=image-link]') && raw.closest(heroControls)?.querySelector('[data-testid=details-cta]'))) continue;
      if (netflix && (raw.closest(".previewModal--wrapper.mini-modal") ||
          raw.matches('.dropdown-menu li,.episode-item,.titleCardList--container,.sub-menu-link') &&
          !raw.matches(controls) && raw.querySelector(controls))) continue;
      if (sony && (raw.matches('.home-main-div,.spotlight-link-revamp,.icon_container,img') ||
          raw.closest('.slick-cloned,.spotlight-card-revamp'))) continue;
      if (raw.matches('[role=separator],[role=grid],[role=row],[role=listbox],[role=columnheader]')) continue;
      if (music && (raw.closest('[data-testid=LayoutResizer__resize-bar],[role=columnheader]') ||
          raw.matches('input[type=range]') && !raw.closest(nowPlaying))) continue;
      const row = music && raw.closest(track);
      if (row && raw !== row) continue;
      let el = raw;
      // One stop per tile, even for an image, a title and a nested Play button.
      const tile = music ? raw.closest(group) : raw.closest(card) ||
        (catalog && raw.matches("a[href],[role=link]") && raw.closest(".content-tray,[aria-roledescription=carousel]") ? raw : null);
      if (tile && !row && root.contains(tile) && (!music || tile.closest(main))) {
        if (groups.has(tile)) continue;
        const primary = primaryControl(tile);
        if (primary && !blocked(primary)) {
          el = primary;
        }
      }
      if (byNode.has(el) || !el.getBoundingClientRect || !(el instanceof HTMLElement)) continue;
      const r = el.getBoundingClientRect();
      if (r.width < 8 || r.height < 8 || r.top > innerHeight * 2 || r.bottom < -innerHeight ||
          r.left > innerWidth * 2 || r.right < -innerWidth) continue;
      const css = getComputedStyle(el);
      if (css.opacity === "0" || css.visibility !== "visible" || css.pointerEvents === "none") continue;
      if (catalog && (el.checkVisibility?.({opacityProperty:true}) === false ||
          (el.matches("input,textarea,select") && fieldClipped(el)))) continue;
      if (el.matches('[role=gridcell],.cardBox,.listItem,.title-card-container') && el.querySelector(controls)) continue;
      if (sony && !el.matches(controls + ",[role],[tabindex],[onclick],input,select,textarea") &&
          (css.cursor !== "pointer" || el.querySelector(controls))) continue;
      const rail = el.closest(carousel);
      if (rail && el.matches(next + "," + previous)) continue;
      if (catalog && rail && tile) {
        if (!bounds.has(rail)) bounds.set(rail,railBounds(rail));
        if (!insideRail(r,bounds.get(rail))) continue;
      }
      if (tile && (el !== raw || el.matches(controls))) groups.add(tile);
      const bar = music && el.closest(nowPlaying);
      if (bar && !inView(r)) continue;
      const zone = bar ? "player" : sony && el.closest(sidebar) ? "side" : el.closest(header) ? "header" :
        catalog && (rail || tile || el.closest(heroControls)) ? "main" :
        el.closest(sidebar) ? "side" : el.closest(main) ? "main" : "";
      const item = {el,r,x:centerX(r),y:centerY(r),zone,row:row || null,tile,rail};
      items.push(item);
      byNode.set(el,item);
    }
    return index = {root, items, byNode, media, href:location.href, until:performance.now()+750};
  }

  function clear() {
    current?.classList.remove(focusClass);
    current = null;
    last = null;
    preferredX = null;
  }

  function highlight(item) {
    if (!item || !item.el.isConnected) return;
    clearTimeout(rowCheck);
    const {el,r} = item;
    waitingForStart = false;
    if (!item.rail) preferredX = null;
    if (current && current !== el) {
      current.classList.remove(focusClass);
      if (sony && last?.zone === "side" && item.zone !== "side") {
        current.dispatchEvent(new MouseEvent("mouseout",{bubbles:true,relatedTarget:el}));
      }
    }
    current = el;
    last = item;
    page = location.href;
    if (catalog) document.documentElement.classList.add("rltv-remote");
    el.classList.add(focusClass);
    // Focusing a text field opens the keyboard. Only OK may do that.
    if (!el.matches(text)) el.focus({preventScroll:true});
    else if (document.activeElement !== el) document.activeElement?.blur();
    if (sony && !item.rail) el.dispatchEvent(new MouseEvent("mouseover",{bubbles:true,clientX:item.x,clientY:item.y}));
    // scrollIntoView can pan the shared overflow:hidden wrapper of every
    // SonyLIV row. Only scroll vertically here. The rail owns its x offset.
    if (catalog && item.rail && item.tile) {
      revealRow(item);
      // The SonyLIV hero can reset window scroll on the next animation
      // frame. Recheck once after crossing rows, never on an idle interval.
      if (sony && (r.bottom > innerHeight || r.top < 0)) rowCheck = setTimeout(() => {
        if (current === el && el.isConnected && !document.hidden && !nativePage() && !paging) revealRow(item);
      },110);
    }
    else el.scrollIntoView({behavior:"instant", block:"nearest", inline:"nearest"});
    if (!inView(r)) invalidate();
  }

  function revealRow(item) {
    const r = item.el.getBoundingClientRect();
    const top = Math.min(innerHeight*.18,Math.max(innerHeight*.11,76));
    const bottom = innerHeight*.94;
    if (r.top >= top && r.bottom <= bottom) return;
    let port = item.rail.parentElement;
    while (port && port !== document.body && !(port.scrollHeight > port.clientHeight + 1 &&
        /auto|scroll/.test(getComputedStyle(port).overflowY))) port = port.parentElement;
    const target = port && port !== document.body ? port : document.scrollingElement;
    if (!target?.scrollBy) return;
    target.scrollBy({top:r.top < top || r.height > bottom-top ? r.top-top : r.bottom-bottom,behavior:"instant"});
    invalidate();
  }

  function initial(data) {
    const visible = data.items.filter(i => inView(i.r));
    if (data.root === document && google) {
      const query = visible.find(i => i.el.matches('textarea[name=q],input[name=q]'));
      const hit = visible.find(i => i.el.matches('a[href]') && i.el.querySelector('h3'));
      if (location.pathname === "/search" && hit) return hit;
      if (query) return query;
    }
    if (netflix) {
      if (data.root !== document) return visible.find(i => i.el.matches(text)) ||
        visible.find(i => i.el.matches(play)) || visible.find(i => !i.el.matches(close)) || visible[0];
      const first = visible.find(i => i.el.matches(profile)) ||
        visible.find(i => i.el.matches(text) && i.zone !== "header") ||
        visible.find(i => i.el.closest(heroControls)) || visible.find(i => i.tile);
      if (first) return first;
    }
    if (data.root !== document) return visible.find(i => i.el.matches(text)) ||
      visible.find(i => i.el.matches(close)) || visible[0];
    if (prime || sony) {
      const field = visible.find(i => i.el.matches(text) && i.zone !== "header");
      const featured = visible.find(i => i.el.matches('[data-testid=details-cta],.playBtnRevamp'));
      if (field || featured) return field || featured;
      const title = visible.find(i => i.rail && i.tile && i.r.top < innerHeight*.96);
      if (title && !visible.some(i => i.el.closest(heroControls))) return title;
    }
    if (music) {
      const inMain = visible.filter(i => i.zone === "main");
      const result = inMain.find(i => i.row || i.tile || i.el.matches('[data-testid=play-button]'));
      if (result) return result;
    }
    const hero = visible.find(i => i.el.closest(heroControls));
    return hero || visible.find(i => i.el === document.activeElement) ||
      visible.find(i => i.zone === "main" || i.el.matches(".profile-link,.slider-refocus")) || visible[0];
  }

  function nearest(items, ref) {
    let best, cost = Infinity;
    for (const i of items) {
      if (!inView(i.r) && !ref.id) continue;
      const d = Math.abs(i.x-ref.x) + Math.abs(i.y-ref.y);
      if (ref.id && identity(i.el) === ref.id) return i;
      if (!inView(i.r)) continue;
      if (d < cost) { best = i; cost = d; }
    }
    return best;
  }

  function resolve(data) {
    if (scope !== data.root) {
      const previous = origins.get(data.root);
      if (!previous && last && (scope === document || scope.isConnected)) origins.set(scope,last);
      scope = data.root;
      clear();
      origins.delete(scope);
      if (scope === document) origins.clear();
      if (previous) {
        const prior = data.byNode.get(previous.row || previous.el);
        if (prior) return prior;
        if (catalog) return nearest(data.items,snapshot(previous));
      }
    }
    if (page !== location.href && data.root === document && !(catalog && current?.matches(searchInput))) {
      clear();
      page = location.href;
      sideOrigin = null;
    }
    if (last?.action && current?.isConnected && data.byNode.has(last.row)) return last;
    const item = data.byNode.get(current);
    if (item) return item;
    if (last) return nearest(data.items,snapshot(last));
    return null;
  }

  function restore() {
    if (nativePage() || document.hidden || document.fullscreenElement) { suspend(); return; }
    if (!openingSearch && document.querySelector("#rltv-inline-osk.visible")) return;
    invalidate();
    const data = collect();
    if (waitingForStart && !ready(data)) return;
    if (openingSearch) {
      const input = data.items.find(i => i.el.matches(searchInput) && inView(i.r));
      if (!input && restoring++ < 9) { pageTimer = setTimeout(restore,90); return; }
      openingSearch = false;
      restoring = 0;
      if (input) {
        if (scope !== data.root) resolve(data);
        highlight(input);
        keyboard(input.el);
        return;
      }
    }
    if (page !== location.href && data.root === document && scope === document &&
        !(catalog && current?.matches(searchInput))) {
      // A client-side route can keep the old header for several frames.
      // Give new content a chance to mount instead of focusing the logo.
      const region = data.items.filter(i => i.zone === "main" && inView(i.r));
      if (((music && !region.some(i => i.tile || i.row || i.el.matches('[data-testid=play-button]'))) ||
          (netflix && !region.length && data.items.every(i => i.zone === "header"))) && restoring++ < 15) {
        clearTimeout(pageTimer);
        pageTimer = setTimeout(restore,120);
        return;
      }
      const prior = historyFocus.get(location.href);
      clear();
      page = location.href;
      sideOrigin = null;
      restoring = 0;
      if (prior && region.length) { highlight(nearest(region,prior)); return; }
    }
    restoring = 0;
    const target = resolve(data) || initial(data);
    if (catalog && !target) waitingForStart = true;
    highlight(target);
  }

  function trackPlay(row) {
    return row.querySelector('[data-testid=play-button],[role=gridcell]:first-child button,button[aria-label^="Play " i],button[aria-label^="Pause " i]');
  }

  function rowMove(from, dx, data) {
    if (!from.row || !dx) return false;
    const play = trackPlay(from.row);
    const buttons = [...from.row.querySelectorAll("button,[role=button]")].filter(el => el !== play && usable(el));
    const i = buttons.indexOf(from.el) + dx;
    if (i < 0 && from.action) highlight(data.byNode.get(from.row));
    else if (i >= 0 && i < buttons.length) {
      const el = buttons[i], r = el.getBoundingClientRect();
      highlight({...from,el,r,x:centerX(r),y:centerY(r),action:true});
    } else return dx > 0;
    return true;
  }

  // Read just the visible titles in one moving slider. The clipped "peek"
  // at the edge is a hint to page, not a place the user can land.
  function railCards(rail) {
    const bounds = railBounds(rail);
    const cards = [], seen = new Set();
    const entries = rail.querySelectorAll(slides + "," + poster);
    for (const raw of entries.length ? entries : rail.querySelectorAll(controls)) {
      const el = primaryControl(raw) || raw;
      if (seen.has(el) || blocked(el) || el.closest(".slick-cloned") ||
          el.matches(next+","+previous) || !el.matches(controls+",.slider-refocus,[tabindex]")) continue;
      seen.add(el);
      const r = el.getBoundingClientRect();
      if (r.width < 8 || r.height < 8 || !insideRail(r,bounds) ||
          el.checkVisibility?.({opacityProperty:true,visibilityProperty:true}) === false ||
          getComputedStyle(el).pointerEvents === "none") continue;
      cards.push({el,r,x:centerX(r),y:centerY(r),rail,tile:el.closest(card) || el,zone:"main"});
    }
    return cards.sort((a,b)=>a.x-b.x);
  }

  function cancelPaging() {
    if (paging) clearTimeout(paging.timer);
    paging = null;
  }

  function pageTitles(rail,dx,control) {
    const before = new Set(railCards(rail).map(i => identity(i.el) || i.el));
    const old = current;
    const operation = paging = {dx,timer:0};
    let sample = "", attempts = 0;
    function settle() {
      if (paging !== operation) return;
      if (document.hidden || current !== old || page !== location.href || nativePage() ||
          !rail.isConnected || activeLayer() !== scope) {
        cancelPaging();
        if (current === old && !document.hidden) restore();
        return;
      }
      const cards = railCards(rail);
      const entries = cards.filter(i => !before.has(identity(i.el) || i.el));
      const target = dx > 0 ? entries[0] : entries.at(-1);
      const position = target && [identity(target.el), Math.round(target.x), cards.length].join(":");
      if ((target && position === sample) || ++attempts >= 28) {
        cancelPaging();
        invalidate();
        const landing = target || cards.find(i => i.el === old) || (dx > 0 ? cards[0] : cards.at(-1));
        if (landing) {
          highlight(landing);
          if (operation.reverse && target) move(operation.reverse);
        } else restore();
        return;
      }
      sample = position;
      operation.timer = setTimeout(settle,50);
    }
    control.click();
    operation.timer = setTimeout(settle,45);
  }

  function paginate(rail, dx) {
    // Never mix the site's page-sized jump with single-title scrolling.
    if (rail.matches(primeList) && rail.scrollWidth > rail.clientWidth) return false;
    const wrapper = rail.matches(primeList) ? rail.closest('[data-testid=navigation-carousel-wrapper],[data-testid=standard-carousel]') || rail : rail;
    const control = wrapper.querySelector(dx > 0 ? next : previous);
    if (!control || blocked(control) || control.matches(".slick-disabled,.swiper-button-disabled")) return false;
    // Real catalogue controls can be transparent until mouse hover.
    const hoverOnly = control.matches('.slick-arrow,[data-testid=right-arrow],[data-testid=left-arrow],.handleNext,.handlePrev');
    if (!usable(control) && !(catalog && hoverOnly && control.getBoundingClientRect().width > 0)) return false;
    if (catalog) { pageTitles(rail,dx,control); return true; }
    const old = current;
    control.click();
    clearTimeout(pageTimer);
    pageTimer = setTimeout(() => {
      if (current && current !== old) return;
      invalidate();
      const entries = collect().items.filter(i => i.rail === rail && inView(i.r));
      highlight(dx > 0 ? entries[0] : entries.at(-1));
    }, 340);
    return true;
  }

  // Move only the native horizontal scroll port. A translated Slick/Swiper
  // track must instead be paged with its controls so its internal index agrees.
  function revealTitle(el,rail,r,bounds) {
    if (insideRail(r,bounds)) return r;
    if (rail.matches(".slick-slider,.swiper,.swiper-container") || rail.querySelector(".slick-track,.swiper-wrapper")) return null;
    let port = el.parentElement;
    while (port && rail.contains(port)) {
      if (port.scrollWidth > port.clientWidth + 1 && /auto|scroll/.test(getComputedStyle(port).overflowX)) {
        const delta = r.left < bounds[0] ? r.left - bounds[0] : r.right - bounds[1];
        port.scrollBy({left:delta,behavior:"instant"});
        invalidate();
        const moved = el.getBoundingClientRect();
        return insideRail(moved,bounds) ? moved : null;
      }
      port = port.parentElement;
    }
    return null;
  }

  // Keep the column across short rows without rebuilding the page index.
  function stepTitle(dx,dy) {
    const rail = last?.rail;
    if (!catalog || !rail || !last.tile || !current?.isConnected || page !== location.href ||
        scope !== document || (!index && activeLayer() !== document)) return false;
    if (dx) {
      const slot = current.closest(slides) || last.tile;
      const sibling = dx > 0 ? slot?.nextElementSibling : slot?.previousElementSibling;
      if (rail.matches(primeList)) {
        // Virtualized rows keep empty list items on both sides of the
        // mounted range. They are not the end of the catalogue.
        if (!sibling && dx > 0 && !exhausted.has(slot)) {
          waitForTitle(rail,slot,dx);
          return true;
        }
        if (sibling?.matches("li") && !primaryControl(sibling)) {
          const placeholder = sibling.getBoundingClientRect();
          if (placeholder.width > 0) revealTitle(sibling,rail,placeholder,railBounds(rail));
          waitForTitle(rail,slot,dx);
          return true;
        }
      }
      if (!sibling?.matches(slides + ",a[href],[role=link]") || sibling.matches(".slick-cloned")) return false;
      const el = primaryControl(sibling);
      if (!el || !usable(el) || el.checkVisibility?.({opacityProperty:true}) === false) return false;
      const at = current.getBoundingClientRect(), to = el.getBoundingClientRect();
      if ((centerX(to)-centerX(at))*dx <= 0 || centerY(to) < at.top || centerY(to) > at.bottom) return false;
      const r = revealTitle(el,rail,to,railBounds(rail));
      if (!r) return paginate(rail,dx);
      highlight({el,r,x:centerX(r),y:centerY(r),rail,tile:el.closest(card) || el,zone:"main"});
      return true;
    }
    // A row's "Explore All" link sits directly above its first title.
    if (dy < 0 && !current.closest(".slider-item")?.previousElementSibling &&
        rail.querySelector(".rowTitle,[data-uia=row-title]")) return false;
    const adjacent = dy > 0 ? rail.nextElementSibling : rail.previousElementSibling;
    if (!adjacent?.matches(carousel) || blocked(adjacent)) return false;
    const candidates = railCards(adjacent);
    if (!candidates.length) return false;
    const x = preferredX ??= last.x;
    const target = candidates.reduce((a,b) => Math.abs(a.x-x) <= Math.abs(b.x-x) ? a : b);
    if ((target.y-centerY(current.getBoundingClientRect()))*dy <= 0) return false;
    highlight(target);
    return true;
  }

  function cancelTitleWait() {
    if (!awaitingTitle) return;
    awaitingTitle.watcher.disconnect();
    clearTimeout(awaitingTitle.timer);
    awaitingTitle = null;
  }

  // A Prime row can append another batch at the right edge. Retain just
  // one request, and discard it as soon as the viewer changes direction.
  function waitForTitle(rail,slot,dx) {
    if (awaitingTitle?.slot === slot && awaitingTitle.dx === dx) return;
    cancelTitleWait();
    const old = current;
    const watcher = new MutationObserver(() => {
      const adjacent = dx > 0 ? slot.nextElementSibling : slot.previousElementSibling;
      if (old !== current || !slot.isConnected || document.hidden || page !== location.href) {
        cancelTitleWait();
      } else if (adjacent && primaryControl(adjacent)) {
        cancelTitleWait();
        if (activeLayer() === scope) stepTitle(dx,0);
      }
    });
    const timer = setTimeout(() => { exhausted.add(slot); cancelTitleWait(); },1200);
    awaitingTitle = {slot,dx,watcher,timer};
    watcher.observe(rail,{childList:true,subtree:true});
  }

  // For a list, inspect the adjacent rendered row before rebuilding the
  // document index. Scrolling a virtual list invalidates geometry every frame.
  function nextRow(dy) {
    if (!dy || !last?.row?.isConnected || scope !== document || page !== location.href ||
        document.fullscreenElement || activeLayer() !== document) return false;
    const row = last.row;
    const wrap = row.closest('[role="row"]') || row;
    const sibling = dy > 0 ? wrap.nextElementSibling : wrap.previousElementSibling;
    if (!sibling) return false;
    const el = sibling.matches(track) ? sibling : sibling.matches('[role="row"]') && sibling.querySelector(track);
    if (!el || !usable(el)) return false;
    const r = el.getBoundingClientRect();
    if ((centerY(r)-centerY(row.getBoundingClientRect()))*dy <= 0) return false;
    highlight({el,r,x:centerX(r),y:centerY(r),zone:last.zone,row:el,rail:null,tile:null});
    return true;
  }

  function cancelRowWait() {
    if (!awaitingRow) return;
    awaitingRow.watcher.disconnect();
    clearTimeout(awaitingRow.timer);
    awaitingRow = null;
  }

  // The visible end of an infinite grid can be a temporary page boundary.
  // Hold one movement request, never a backlog of held-key repeats.
  function waitForRow(row) {
    if (awaitingRow?.row === row) return;
    cancelRowWait();
    const wrap = row.closest('[role=row]') || row;
    const watcher = new MutationObserver(() => {
      if (current !== row || !row.isConnected || document.hidden || page !== location.href) {
        cancelRowWait();
      } else if (nextRow(1)) {
        cancelRowWait();
      }
    });
    const timer = setTimeout(() => {
      exhausted.add(row);
      cancelRowWait();
    },1500);
    awaitingRow = {row,watcher,timer};
    watcher.observe(wrap.parentElement, {childList:true,subtree:true});
  }

  function move(key) {
    const [dx,dy] = directions[key];
    restoring = 0;
    if (dx) preferredX = null;
    if (stepTitle(dx,dy)) return;
    if (nextRow(dy)) { cancelRowWait(); return; }
    const data = collect();
    let from = resolve(data);
    if (!from || !current) { highlight(from || initial(data)); return; }
    if (rowMove(from,dx,data)) return;
    if (from.action) from = data.byNode.get(from.row);
    if (!from) return;
    if (catalog && data.root === document) {
      if (from.zone === "header" && dy > 0) {
        const prior = data.byNode.get(headerOrigin);
        headerOrigin = null;
        const result = from.el.matches(searchInput) && data.items.find(i => i.tile && i.zone === "main" && inView(i.r));
        if (result || prior) { highlight(result || prior); return; }
      }
      if (from.rail && from.tile && dx) {
        const titles = data.items.filter(i => i.rail === from.rail && i.tile &&
          i.y >= from.r.top && i.y <= from.r.bottom && (i.x-from.x)*dx > 4);
        if (titles.length) {
          highlight(titles.reduce((a,b) => Math.abs(a.x-from.x) < Math.abs(b.x-from.x) ? a : b));
          return;
        }
        if (paginate(from.rail,dx)) return;
        if (sony && dx < 0) {
          const menu = data.items.filter(i => i.zone === "side" && inView(i.r));
          const jump = menu.find(i => i.el.matches('a[href="/search"]')) || menu[0];
          if (jump) { sideOrigin = from.el; highlight(jump); return; }
        }
        if (dx < 0 && !(from.rail.matches(primeList) && from.rail.scrollLeft > 1 &&
            from.el.closest("li")?.previousElementSibling)) {
          const top = data.items.filter(i => i.zone === "header" && inView(i.r));
          const jump = top.find(i => i.el.matches(searchButton+","+searchInput)) || top[0];
          if (jump) { headerOrigin = from.el; highlight(jump); return; }
        }
        return;
      }
    }
    if (dy > 0 && from.row && location.pathname.startsWith("/search/") &&
        !exhausted.has(from.row) && !data.items.some(i => i.row && i.y > from.y)) {
      if (current !== from.row) highlight(from);
      waitForRow(from.row);
      return;
    }
    if (from.zone === "side" && dx > 0 && data.byNode.has(sideOrigin) && onScreen(sideOrigin)) {
      highlight(data.byNode.get(sideOrigin));
      return;
    }
    let best, score = Infinity;
    for (const item of data.items) {
      if (item.el === from.el) continue;
      const x = item.x - from.x, y = item.y - from.y;
      const towards = dx*x + dy*y;
      if (towards < 4) continue;
      const across = Math.abs(dx ? y : x);
      const a = from.r, b = item.r;
      const overlap = dx ? Math.min(a.bottom,b.bottom) - Math.max(a.top,b.top)
                         : Math.min(a.right,b.right) - Math.max(a.left,b.left);
      if (dx && overlap <= 0 && item.zone !== "side" && from.zone !== "side" &&
          !(catalog && from.zone === "header" && item.zone === "header")) continue;
      if (dy && item.zone === "side" && from.zone !== "side" && from.zone !== "header") continue;
      if (from.zone === "side" && dx > 0 && item.zone === "header") continue;
      if (from.zone === "side" && dy && item.zone === "main") continue;
      if (from.row && dx < 0 && item.zone !== "side" && overlap <= 0) continue;
      if (from.rail && dx && item.rail === from.rail && !inView(b)) continue;
      const gap = dx ? Math.max(0,b.left-a.right,a.left-b.right) : Math.max(0,b.top-a.bottom,a.top-b.bottom);
      const cross = dy && item.row ? Math.max(0, b.left-from.x, from.x-b.right) : across;
      // Prefer same-row siblings, then adjacent rows. Large tiles must not
      // pull focus off a row merely because their centers are further away.
      const cost = gap + towards*.24 + cross*.96 + Math.max(0,-overlap)*1.6 +
        (overlap > 0 ? 0 : 60) + (from.zone === item.zone ? 0 : 60) +
        (dy && item.zone === "player" ? 130 : 0);
      if (cost < score) {score = cost; best = item;}
    }
    if (music && dy && data.root === document) {
      // Search tabs span the width of the list. Keep the selected tab in
      // the path between the first result and the search field.
      const selected = data.items.find(i => i.el.matches('[role=option][aria-selected=true],[role=tab][aria-selected=true]') && inView(i.r));
      const field = data.items.find(i => i.el.matches('[data-testid=search-input]') && inView(i.r));
      if (dy < 0 && from.row && !best?.row && selected && selected.y < from.y) best = selected;
      if (dy < 0 && from.el.matches('[role=option],[role=tab]') && field && field.y < from.y) best = field;
      if (dy > 0 && from === field && selected && selected.y > from.y) best = selected;
    }
    if (dx && from.rail && best?.rail !== from.rail && !(catalog && from.tile) && paginate(from.rail,dx)) return;
    if (best) {
      if (best.zone === "side" && from.zone === "main") sideOrigin = from.el;
      highlight(best);
    } else if (dy) {
      // Virtualized lists insert rows only when their own scroll port moves.
      let port = from.el.parentElement;
      while (port && port !== data.root && port !== document.body) {
        if (port.scrollHeight > port.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(port).overflowY)) break;
        port = port.parentElement;
      }
      const target = port && port !== document.body ? port : document.scrollingElement;
      if (!target || target.scrollHeight <= target.clientHeight) return;
      const before = target.scrollTop;
      target.scrollBy({top:dy*Math.max(from.r.height, target.clientHeight*.42),behavior:"instant"});
      if (target.scrollTop !== before) {
        invalidate();
        const ref = from;
        requestAnimationFrame(() => {
          if (current === ref.el) highlight(nearest(collect().items, ref));
        });
      }
    }
  }

  function activate() {
    const data = collect();
    const item = resolve(data) || initial(data);
    if (!item) return;
    // Never click an unrelated action if a dialog or a list changed under OK.
    if (!current || item.el !== current || !onScreen(item.el)) { highlight(item); return; }
    const el = item.el;
    if (blocked(el)) return;
    if (catalog && item.tile && item.rail && !insideRail(el.getBoundingClientRect(),railBounds(item.rail))) {
      invalidate();
      highlight(nearest(railCards(item.rail),item));
      return;
    }
    if (el.matches(text)) { keyboard(el); return; }
    const info = netflix && item.tile?.querySelector('[data-uia="more-info-button"],[data-uia="expand-to-detail-button"]');
    let target = el;
    if (item.row && !item.action) target = trackPlay(item.row);
    else if (info && usable(info)) target = info;
    if (!target || blocked(target)) return;
    if (item.zone === "main" && !item.row) remember(item);
    openingSearch = (netflix || prime) && el.matches(searchButton);
    target.click();
    if (netflix && el.matches(account) && el.getAttribute("aria-expanded") !== "true" && activeLayer() === scope) {
      el.dispatchEvent(new MouseEvent("mouseover",{bubbles:true,clientX:item.x,clientY:item.y}));
    }
    invalidate();
    if (catalog) {
      clearTimeout(pageTimer);
      pageTimer = setTimeout(() => {
        if (nativePage()) { suspend(); return; }
        if (openingSearch || (current === el && (page !== location.href || !el.isConnected || activeLayer() !== scope))) restore();
      },90);
      return;
    }
    if (item.zone === "side" || item.tile || item.rail || el.hasAttribute("aria-haspopup")) {
      clearTimeout(pageTimer);
      pageTimer = setTimeout(() => {
        if (current !== el || nativePage()) return;
        const fresh = collect();
        if (fresh.root !== scope || page !== location.href) restore();
        else if (item.zone === "side") {
          const nextMain = fresh.items.find(i => i.zone === "main" && inView(i.r));
          if (nextMain) highlight(nextMain);
        }
      },160);
    }
  }

  function back() {
    const root = activeLayer();
    if (root !== document) {
      const dismiss = [...root.querySelectorAll(close)].find(usable);
      const trigger = root === scope ? [...origins.values()].at(-1)?.el : current;
      if (dismiss) dismiss.click();
      else if (root.matches("dialog[open]")) root.close();
      else if (catalog && trigger?.isConnected && root.matches(dropdown+",[role=menu]")) {
        if (trigger.getAttribute("aria-expanded") === "true" || trigger.matches(".dropdown-toggle,[aria-haspopup]")) trigger.click();
        else if (trigger.matches(account)) trigger.dispatchEvent(new MouseEvent("mouseout",{bubbles:true,relatedTarget:document.body}));
        else return false;
      }
      else return false; // allow the site's Escape handler
      invalidate();
      clearTimeout(pageTimer);
      pageTimer = setTimeout(restore,80);
    } else if (last?.action) {
      highlight(collect().byNode.get(last.row));
    } else if (last?.zone === "side" && collect().byNode.has(sideOrigin)) {
      highlight(collect().byNode.get(sideOrigin));
    } else if (history.length > 1) history.back();
    else home();
    return true;
  }

  function handleKey(e) {
    const key = e.key;
    if (key !== "ArrowDown") cancelRowWait();
    if (awaitingTitle && directions[key]?.[0] !== awaitingTitle.dx) cancelTitleWait();
    const mediaKey = Object.hasOwn(transport,key);
    if (!Object.hasOwn(directions,key) && key !== "Enter" && !backKeys.has(key) && !mediaKey) return false;
    if (nativePage()) { if (observing) suspend(); return false; }
    if (paging) {
      // Do not let a burst of repeated keys run ahead of a moving track.
      // Retain at most one reversal to apply after the animation settles.
      if (directions[key]?.[0]) {
        paging.reverse = directions[key][0] === paging.dx ? null : key;
        return true;
      }
      if (key === "Enter") return true;
      cancelPaging();
    }
    if (music && mediaKey) {
      const button = document.querySelector('[data-testid="'+transport[key]+'"]');
      if (!button || blocked(button)) return false;
      if (!e.repeat) button.click();
      return true;
    }
    const updates = observer.takeRecords();
    if (updates.length) changed(updates);
    const listStep = last?.row && directions[key]?.[1] && !document.fullscreenElement && !document.querySelector("video");
    const railStep = catalog && directions[key] && last?.rail && last.tile && !document.fullscreenElement;
    const data = listStep || railStep ? null : collect();
    if (data && data.root === document && (data.media || document.fullscreenElement)) {
      if (current) clear();
      const v = data.media;
      if (!v || catalog) return false;
      if (key === "MediaPlayPause") {
        if (!e.repeat) { if (v.paused) v.play().catch(()=>{}); else v.pause(); }
      } else if (key === "MediaRewind" || key === "MediaFastForward") {
        v.currentTime = Math.max(0, Math.min(v.duration || Infinity, v.currentTime + (key === "MediaRewind" ? -10 : 10)));
      } else return false;
      return true;
    }
    if (mediaKey) return false;
    if (pending && (!e.repeat || pending.key !== key)) {
      cancelAnimationFrame(pending.id);
      pending = null;
    }
    if (backKeys.has(key)) return e.repeat || back();
    if (!document.documentElement.classList.contains("rltv-remote")) document.documentElement.classList.add("rltv-remote");
    if (key === "Enter") {
      if (!e.repeat) activate();
    } else if (e.repeat) {
      if (!pending) pending = {key,id:requestAnimationFrame(() => {
        pending = null;
        if (!nativePage() && !document.hidden) move(key);
      })};
    } else move(key);
    return true;
  }

  function ready(data) {
    if (data.root !== document) return true;
    if (netflix) return data.items.length > 0;
    return data.items.some(i => inView(i.r) && (i.el.closest(heroControls) ||
      (i.zone === "main" && (!catalog || i.tile || !/^\/(?:region\/\w+\/?)?$/.test(location.pathname))) ||
      i.el.matches(text) && i.zone !== "header"));
  }

  if (catalog || music || google) pageTimer = setTimeout(() => {
    if (!current && !nativePage() && !document.hidden && !document.querySelector("#rltv-inline-osk.visible")) {
      const data = collect();
      if (ready(data) || google) {
        scope = data.root;
        highlight(initial(data));
      } else if (catalog) waitingForStart = true;
    }
  },250);

  function suspend() {
    cancelPaging();
    clearTimeout(rowCheck);
    if (railFrame) cancelAnimationFrame(railFrame);
    railFrame = 0;
    cancelTitleWait();
    openingSearch = waitingForStart = false;
    headerOrigin = null;
    origins.clear();
    scope = document;
    cancelRowWait();
    observer.disconnect();
    observing = false;
    invalidate();
    restoring = 0;
    clearTimeout(pageTimer);
    if (pending) cancelAnimationFrame(pending.id);
    pending = null;
    clear();
    document.documentElement.classList.remove("rltv-remote");
  }

  function destroy() {
    suspend();
    listeners.abort();
  }

  return {handleKey, clear, activeLayer, visibleEditor, focusPhoneSearch, destroy};
};
