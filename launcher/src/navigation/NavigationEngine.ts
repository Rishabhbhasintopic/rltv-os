export type RemoteAction =
  | "UP"
  | "DOWN"
  | "LEFT"
  | "RIGHT"
  | "OK"
  | "BACK"
  | "HOME"
  | "MENU"
  | "LONG_PRESS_OK"
  | "PLAY_PAUSE"
  | "REWIND"
  | "FAST_FORWARD"
  | "VOL_UP"
  | "VOL_DOWN"
  | "MUTE";

export interface RemoteKeyEventLog {
  timestamp: string;
  deviceName: string;
  rawCode: string;
  keyCode: number;
  normalizedAction: RemoteAction | "UNMAPPED";
  focusedElementId: string;
  activeAppId: string;
  activeScope: string;
}

export type KeyMapConfig = Record<string, RemoteAction>;

export const DEFAULT_KEYMAP: KeyMapConfig = {
  ArrowUp: "UP",
  KeyW: "UP",
  KEY_UP: "UP",
  "103": "UP",

  ArrowDown: "DOWN",
  KeyS: "DOWN",
  KEY_DOWN: "DOWN",
  "108": "DOWN",

  ArrowLeft: "LEFT",
  KeyA: "LEFT",
  KEY_LEFT: "LEFT",
  "105": "LEFT",

  ArrowRight: "RIGHT",
  KeyD: "RIGHT",
  KEY_RIGHT: "RIGHT",
  "106": "RIGHT",

  Enter: "OK",
  NumpadEnter: "OK",
  KEY_OK: "OK",
  KEY_ENTER: "OK",
  "28": "OK",
  "352": "OK",

  Escape: "BACK",
  Backspace: "BACK",
  BrowserBack: "BACK",
  GoBack: "BACK",
  Exit: "BACK",
  Select: "OK",
  OK: "OK",
  Menu: "MENU",
  GoHome: "HOME",
  KEY_BACK: "BACK",
  KEY_ESC: "BACK",
  "1": "BACK",
  "158": "BACK",

  Home: "HOME",
  BrowserHome: "HOME",
  F1: "HOME",
  KEY_HOME: "HOME",
  KEY_HOMEPAGE: "HOME",
  "102": "HOME",
  "172": "HOME",

  ContextMenu: "MENU",
  F2: "MENU",
  KEY_MENU: "MENU",
  "139": "MENU",

  MediaPlayPause: "PLAY_PAUSE",
  F8: "PLAY_PAUSE",
  KEY_PLAYPAUSE: "PLAY_PAUSE",
  "164": "PLAY_PAUSE",

  MediaRewind: "REWIND",
  F7: "REWIND",
  KEY_REWIND: "REWIND",
  "168": "REWIND",

  MediaFastForward: "FAST_FORWARD",
  F9: "FAST_FORWARD",
  KEY_FASTFORWARD: "FAST_FORWARD",
  "208": "FAST_FORWARD",

  AudioVolumeUp: "VOL_UP",
  PageUp: "VOL_UP",
  F10: "VOL_UP",
  KEY_VOLUMEUP: "VOL_UP",
  "115": "VOL_UP",

  AudioVolumeDown: "VOL_DOWN",
  PageDown: "VOL_DOWN",
  F11: "VOL_DOWN",
  KEY_VOLUMEDOWN: "VOL_DOWN",
  "114": "VOL_DOWN",

  AudioVolumeMute: "MUTE",
  F12: "MUTE",
  KEY_MUTE: "MUTE",
  "113": "MUTE"
};

export interface FocusNodeMeta {
  id: string;
  scope: string;
  group?: string;
  row?: number;
  col?: number;
  up?: string;
  down?: string;
  left?: string;
  right?: string;
}

function getEffectiveZone(el: HTMLElement): string {
  const directGroup = el.getAttribute("data-focus-group");
  if (directGroup) return directGroup;
  const zoneEl = el.closest<HTMLElement>("[data-focus-zone]");
  return zoneEl?.getAttribute("data-focus-zone") || "";
}

function isElementVisibleAndEnabled(el: HTMLElement): boolean {
  if (el.hasAttribute("disabled") || el.getAttribute("aria-hidden") === "true") {
    return false;
  }
  if (el.getAttribute("data-focus-skip") === "true") {
    return false;
  }
  return true;
}

export class SpatialNavigationEngine {
  private keymap: KeyMapConfig;
  private scopeStack: string[] = ["root"];
  private scopeFocusMemory: Record<string, string> = {};
  private groupFocusMemory: Record<string, string> = {};
  private currentFocusId: string = "";

  constructor(customKeymap?: KeyMapConfig) {
    this.keymap = { ...DEFAULT_KEYMAP, ...(customKeymap || {}) };
  }

  public setKeymap(newMap: KeyMapConfig): void {
    this.keymap = { ...DEFAULT_KEYMAP, ...newMap };
  }

  public getKeymap(): KeyMapConfig {
    return { ...this.keymap };
  }

  public remapKey(rawKey: string, action: RemoteAction): void {
    this.keymap[rawKey] = action;
  }

  public normalizeKey(codeOrKey: string, numericKeyCode?: number): RemoteAction | "UNMAPPED" {
    if (this.keymap[codeOrKey]) {
      return this.keymap[codeOrKey];
    }
    if (numericKeyCode !== undefined && this.keymap[String(numericKeyCode)]) {
      return this.keymap[String(numericKeyCode)];
    }
    return "UNMAPPED";
  }

  public getActiveScope(): string {
    return this.scopeStack[this.scopeStack.length - 1] || "root";
  }

  public pushScope(scope: string, initialFocusId?: string): void {
    const currentScope = this.getActiveScope();
    if (this.currentFocusId) {
      this.scopeFocusMemory[currentScope] = this.currentFocusId;
    }
    if (currentScope !== scope) {
      this.scopeStack.push(scope);
    }
    if (initialFocusId) {
      this.setFocus(initialFocusId);
    } else {
      this.ensureValidFocus();
    }
  }

  public popScope(expectedScope?: string): string {
    if (this.scopeStack.length > 1) {
      if (!expectedScope || this.getActiveScope() === expectedScope) {
        this.scopeStack.pop();
      }
    }
    const restoredScope = this.getActiveScope();
    const remembered = this.scopeFocusMemory[restoredScope];
    if (remembered && this.getElementById(remembered)) {
      this.setFocus(remembered);
      return remembered;
    }
    this.ensureValidFocus();
    return this.currentFocusId;
  }

  public getCurrentFocusId(): string {
    return this.currentFocusId;
  }

  /**
   * Auto-stamp deterministic focus attributes onto interactive controls inside
   * [data-focus-zone] containers when they don't already have data-focus-id.
   * Guarantees every button/input in Settings, Store, and Web Apps is remote-navigable.
   */
  private hydrateAutoZones(targetScope: string): void {
    if (typeof document === "undefined" || targetScope !== "root") return;
    const zones = Array.from(document.querySelectorAll<HTMLElement>("[data-focus-zone]"));
    zones.forEach((zone) => {
      const zoneName = zone.getAttribute("data-focus-zone") || "zone";
      const controls = Array.from(
        zone.querySelectorAll<HTMLElement>("button, input, select, textarea, a[href]")
      );
      let idx = 0;
      for (const ctrl of controls) {
        if (ctrl.getAttribute("data-focus-skip") === "true") continue;
        if (!ctrl.getAttribute("data-focus-id")) {
          const testId = ctrl.getAttribute("data-testid");
          ctrl.setAttribute("data-focus-id", testId ? `auto-${testId}` : `auto-${zoneName}-${idx}`);
        }
        if (!ctrl.getAttribute("data-focus-scope")) {
          ctrl.setAttribute("data-focus-scope", "root");
        }
        if (!ctrl.getAttribute("data-focus-group")) {
          ctrl.setAttribute("data-focus-group", zoneName);
        }
        idx += 1;
      }
    });
  }

  public getFocusableElements(scope?: string): HTMLElement[] {
    if (typeof document === "undefined") return [];
    const targetScope = scope || this.getActiveScope();
    this.hydrateAutoZones(targetScope);
    const nodes = Array.from(
      document.querySelectorAll<HTMLElement>(`[data-focus-id][data-focus-scope="${targetScope}"]`)
    );
    return nodes.filter(isElementVisibleAndEnabled);
  }

  public getElementById(focusId: string): HTMLElement | null {
    if (typeof document === "undefined" || !focusId) return null;
    return document.querySelector<HTMLElement>(`[data-focus-id="${CSS.escape(focusId)}"]`);
  }

  public setFocus(focusId: string): boolean {
    const el = this.getElementById(focusId);
    if (!el || !isElementVisibleAndEnabled(el)) return false;

    if (typeof document !== "undefined") {
      document.querySelectorAll<HTMLElement>('[data-focused="true"]').forEach((prev) => {
        prev.setAttribute("data-focused", "false");
      });
    }

    el.setAttribute("data-focused", "true");
    this.currentFocusId = focusId;
    const scope = el.getAttribute("data-focus-scope") || this.getActiveScope();
    this.scopeFocusMemory[scope] = focusId;

    const group = getEffectiveZone(el);
    if (group) {
      this.groupFocusMemory[group] = focusId;
    }

    try {
      if (typeof el.scrollIntoView === "function") {
        el.scrollIntoView({ behavior: "smooth", block: "nearest", inline: "nearest" });
      }
    } catch {
      // jsdom or older scrollIntoView options fallback
    }
    return true;
  }

  public ensureValidFocus(): string {
    const activeScope = this.getActiveScope();
    const currentEl = this.getElementById(this.currentFocusId);
    if (currentEl && currentEl.getAttribute("data-focus-scope") === activeScope && isElementVisibleAndEnabled(currentEl)) {
      this.setFocus(this.currentFocusId);
      return this.currentFocusId;
    }
    const remembered = this.scopeFocusMemory[activeScope];
    if (remembered) {
      const remEl = this.getElementById(remembered);
      if (remEl && remEl.getAttribute("data-focus-scope") === activeScope && isElementVisibleAndEnabled(remEl)) {
        this.setFocus(remembered);
        return remembered;
      }
    }
    const candidates = this.getFocusableElements(activeScope);
    if (candidates.length > 0) {
      const firstId = candidates[0].getAttribute("data-focus-id") || "";
      this.setFocus(firstId);
      return firstId;
    }
    return "";
  }

  private findGeometryCandidate(
    currentEl: HTMLElement,
    candidates: HTMLElement[],
    direction: "UP" | "DOWN" | "LEFT" | "RIGHT"
  ): HTMLElement | null {
    const curRect = currentEl.getBoundingClientRect();
    if (curRect.width === 0 && curRect.height === 0) return null;
    const curCx = curRect.left + curRect.width / 2;
    const curCy = curRect.top + curRect.height / 2;

    let bestCandidate: HTMLElement | null = null;
    let bestScore = Number.POSITIVE_INFINITY;

    for (const cand of candidates) {
      if (cand === currentEl) continue;
      const rect = cand.getBoundingClientRect();
      if (rect.width === 0 && rect.height === 0) continue;
      const cx = rect.left + rect.width / 2;
      const cy = rect.top + rect.height / 2;
      const dx = cx - curCx;
      const dy = cy - curCy;

      let primary = 0;
      let secondary = 0;
      if (direction === "RIGHT" && dx > 4) {
        // Prefer elements roughly on the same visual row first
        primary = dx;
        secondary = Math.abs(dy);
      } else if (direction === "LEFT" && dx < -4) {
        primary = -dx;
        secondary = Math.abs(dy);
      } else if (direction === "DOWN" && dy > 4) {
        primary = dy;
        secondary = Math.abs(dx);
      } else if (direction === "UP" && dy < -4) {
        primary = -dy;
        secondary = Math.abs(dx);
      } else {
        continue;
      }

      const score = primary + secondary * 2.5;
      if (score < bestScore) {
        bestScore = score;
        bestCandidate = cand;
      }
    }
    return bestCandidate;
  }

  private moveWithinGrid(
    currentEl: HTMLElement,
    pool: HTMLElement[],
    direction: "UP" | "DOWN" | "LEFT" | "RIGHT"
  ): HTMLElement | null {
    const curRowAttr = currentEl.getAttribute("data-focus-row");
    const curColAttr = currentEl.getAttribute("data-focus-col");
    if (curRowAttr === null || curColAttr === null) return null;

    const curRow = parseInt(curRowAttr, 10);
    const curCol = parseInt(curColAttr, 10);

    const gridNodes = pool
      .map((el) => {
        const r = el.getAttribute("data-focus-row");
        const c = el.getAttribute("data-focus-col");
        return r !== null && c !== null
          ? { el, id: el.getAttribute("data-focus-id") || "", row: parseInt(r, 10), col: parseInt(c, 10) }
          : null;
      })
      .filter((x): x is { el: HTMLElement; id: string; row: number; col: number } => x !== null);

    if (direction === "LEFT" || direction === "RIGHT") {
      const sameRow = gridNodes
        .filter((n) => n.row === curRow && (direction === "LEFT" ? n.col < curCol : n.col > curCol))
        .sort((a, b) => (direction === "LEFT" ? b.col - a.col : a.col - b.col));
      return sameRow.length > 0 ? sameRow[0].el : null;
    }

    const targetRows = gridNodes.filter((n) => (direction === "UP" ? n.row < curRow : n.row > curRow));
    if (targetRows.length === 0) return null;

    const nearestRowNum = targetRows.reduce((best, n) => {
      return direction === "UP" ? Math.max(best, n.row) : Math.min(best, n.row);
    }, targetRows[0].row);

    const rowCandidates = targetRows.filter((n) => n.row === nearestRowNum);
    const targetGroup = rowCandidates[0]?.el.getAttribute("data-focus-group");
    if (targetGroup && this.groupFocusMemory[targetGroup]) {
      const rememberedInRow = rowCandidates.find((n) => n.id === this.groupFocusMemory[targetGroup]);
      if (rememberedInRow) return rememberedInRow.el;
    }
    rowCandidates.sort((a, b) => Math.abs(a.col - curCol) - Math.abs(b.col - curCol));
    return rowCandidates[0].el;
  }

  private getActiveTopbarElement(candidates: HTMLElement[]): HTMLElement | null {
    const activeTab = candidates.find(
      (c) => c.getAttribute("data-focus-row") === "0" && c.getAttribute("data-active") === "true"
    );
    if (activeTab) return activeTab;
    return candidates.find((c) => c.getAttribute("data-focus-row") === "0") || null;
  }

  private getActiveSidebarElement(candidates: HTMLElement[]): HTMLElement | null {
    const activeSide = candidates.find(
      (c) => getEffectiveZone(c) === "settings-sidebar" && c.getAttribute("data-active") === "true"
    );
    if (activeSide) return activeSide;
    const rem = this.groupFocusMemory["settings-sidebar"];
    if (rem) {
      const el = this.getElementById(rem);
      if (el && candidates.includes(el)) return el;
    }
    return candidates.find((c) => getEffectiveZone(c) === "settings-sidebar") || null;
  }

  public move(direction: "UP" | "DOWN" | "LEFT" | "RIGHT"): string {
    const activeScope = this.getActiveScope();
    const candidates = this.getFocusableElements(activeScope);
    if (candidates.length === 0) return "";

    let currentEl = this.getElementById(this.currentFocusId);
    if (!currentEl || currentEl.getAttribute("data-focus-scope") !== activeScope) {
      return this.ensureValidFocus();
    }

    // 1. Explicit directional override attributes first
    const explicitAttr = `data-focus-${direction.toLowerCase()}`;
    const explicitTargetId = currentEl.getAttribute(explicitAttr);
    if (explicitTargetId) {
      if (explicitTargetId.startsWith("group:")) {
        const groupName = explicitTargetId.slice(6);
        const remGroup = this.groupFocusMemory[groupName];
        if (remGroup && this.setFocus(remGroup)) return remGroup;
        const firstInGroup = candidates.find((c) => getEffectiveZone(c) === groupName);
        if (firstInGroup) {
          const fid = firstInGroup.getAttribute("data-focus-id") || "";
          this.setFocus(fid);
          return fid;
        }
      } else if (this.setFocus(explicitTargetId)) {
        return explicitTargetId;
      }
    }

    const curZone = getEffectiveZone(currentEl);

    // 2. Settings Sidebar Zone: clean vertical list, UP at top -> topbar, RIGHT -> settings-content
    if (curZone === "settings-sidebar") {
      const sidebarNodes = candidates.filter((c) => getEffectiveZone(c) === "settings-sidebar");
      const contentNodes = candidates.filter((c) => getEffectiveZone(c) === "settings-content");

      if (direction === "UP" || direction === "DOWN") {
        const nextSide = this.moveWithinGrid(currentEl, sidebarNodes, direction);
        if (nextSide) {
          const fid = nextSide.getAttribute("data-focus-id") || "";
          this.setFocus(fid);
          nextSide.click();
          return fid;
        }
        if (direction === "UP") {
          const topEl = this.getActiveTopbarElement(candidates);
          if (topEl) {
            const fid = topEl.getAttribute("data-focus-id") || "";
            this.setFocus(fid);
            return fid;
          }
        }
        return this.currentFocusId;
      }

      if (direction === "RIGHT" && contentNodes.length > 0) {
        // First try same-row right inside content (keeps D-pad tests & aligned panels exact)
        const sameRowRight = this.moveWithinGrid(currentEl, [...sidebarNodes, ...contentNodes], "RIGHT");
        if (sameRowRight && getEffectiveZone(sameRowRight) === "settings-content") {
          const fid = sameRowRight.getAttribute("data-focus-id") || "";
          this.setFocus(fid);
          return fid;
        }
        // Otherwise jump cleanly to the first focusable control in the right content panel
        const fid = contentNodes[0].getAttribute("data-focus-id") || "";
        this.setFocus(fid);
        return fid;
      }

      return this.currentFocusId;
    }

    // 3. Settings Content Zone: stay inside right panel on UP/DOWN/RIGHT; LEFT at left edge -> active sidebar item!
    if (curZone === "settings-content") {
      const contentNodes = candidates.filter((c) => getEffectiveZone(c) === "settings-content");

      // Prefer 2D visual geometry strictly within settings-content when layout rects exist (real browser / TV)
      const geomHit = this.findGeometryCandidate(currentEl, contentNodes, direction);
      if (geomHit) {
        // For LEFT/RIGHT, only accept geometry match if it's reasonably close vertically (same visual row)
        const curRect = currentEl.getBoundingClientRect();
        const hitRect = geomHit.getBoundingClientRect();
        const sameVisualRow = Math.abs((hitRect.top + hitRect.height / 2) - (curRect.top + curRect.height / 2)) < Math.max(curRect.height, hitRect.height, 44) * 1.15;
        if (direction === "UP" || direction === "DOWN" || sameVisualRow) {
          const fid = geomHit.getAttribute("data-focus-id") || "";
          this.setFocus(fid);
          return fid;
        }
      }

      // Grid coordinate navigation strictly within settings-content (handles jsdom + structured grids)
      const gridHit = this.moveWithinGrid(currentEl, contentNodes, direction);
      if (gridHit) {
        const fid = gridHit.getAttribute("data-focus-id") || "";
        this.setFocus(fid);
        return fid;
      }

      // DOM-order fallback strictly within settings-content for auto-discovered buttons in jsdom
      const curIdx = contentNodes.indexOf(currentEl);
      if (direction === "DOWN" && curIdx >= 0 && curIdx < contentNodes.length - 1) {
        // Only if there are no visual rects (jsdom) or geometry missed a scrollable button below
        const curRect = currentEl.getBoundingClientRect();
        if (curRect.width === 0 && curRect.height === 0) {
          const fid = contentNodes[curIdx + 1].getAttribute("data-focus-id") || "";
          this.setFocus(fid);
          return fid;
        }
      }

      // Edge exits from settings-content:
      if (direction === "LEFT") {
        const sideEl = this.getActiveSidebarElement(candidates);
        if (sideEl) {
          const fid = sideEl.getAttribute("data-focus-id") || "";
          this.setFocus(fid);
          return fid;
        }
      }
      if (direction === "UP") {
        const topEl = this.getActiveTopbarElement(candidates);
        if (topEl) {
          const fid = topEl.getAttribute("data-focus-id") || "";
          this.setFocus(fid);
          return fid;
        }
      }
      return this.currentFocusId;
    }

    // 4. General grid coordinate navigation (Home, Apps, Search, Web Apps, App Store, OSK, Quick Menu)
    const gridHit = this.moveWithinGrid(currentEl, candidates, direction);
    if (gridHit) {
      const fid = gridHit.getAttribute("data-focus-id") || "";
      this.setFocus(fid);
      return fid;
    }

    // Stay on a horizontal rail at its ends. Geometry would jump to unrelated rows.
    if (curZone === "dock" && (direction === "LEFT" || direction === "RIGHT")) return this.currentFocusId;

    // 5. Fallback 2D Bounding-Box Spatial Geometry Calculation
    const geomHit = this.findGeometryCandidate(currentEl, candidates, direction);
    if (geomHit) {
      const nextId = geomHit.getAttribute("data-focus-id") || "";
      this.setFocus(nextId);
      return nextId;
    }

    // 6. Topbar DOWN fallback: if on row 0 and no explicit row > 0 matched, enter first auto-zone element
    if (direction === "DOWN" && currentEl.getAttribute("data-focus-row") === "0") {
      const below = candidates.find((c) => c.getAttribute("data-focus-row") !== "0");
      if (below) {
        const fid = below.getAttribute("data-focus-id") || "";
        this.setFocus(fid);
        return fid;
      }
    }

    return this.currentFocusId;
  }

  public activateCurrent(): boolean {
    const el = this.getElementById(this.currentFocusId);
    if (!el) return false;
    el.click();
    return true;
  }
}
