import { INITIAL_APPS } from "./appCatalog";

const CACHE = "rltv_app_order_v1";

// Keep old profiles usable across app additions, removals and rollbacks.
export function knownOrder(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const installed = new Set(INITIAL_APPS.map(app => app.id));
  return [...new Set(value.filter(id => installed.has(id)))];
}

export function readOrder(): string[] {
  try { return knownOrder(JSON.parse(localStorage.getItem(CACHE) || "[]")); }
  catch { return []; }
}

export function cacheOrder(order: string[]) {
  try { localStorage.setItem(CACHE, JSON.stringify(knownOrder(order))); }
  catch { /* The TV settings database is the primary store. */ }
}

export function orderedApps(order: string[], favorites: string[]) {
  const ids = knownOrder(order);
  if (!ids.length) {
    return [...INITIAL_APPS].sort((a, b) => Number(favorites.includes(b.id)) - Number(favorites.includes(a.id)));
  }
  const rank = new Map(ids.map((id, i) => [id, i]));
  return [...INITIAL_APPS].sort((a, b) => (rank.get(a.id) ?? ids.length) - (rank.get(b.id) ?? ids.length));
}

export function moveApp(order: string[], id: string, offset: -1 | 1) {
  const from = order.indexOf(id);
  const to = from + offset;
  if (from < 0 || to < 0 || to >= order.length) return order;
  const next = [...order];
  [next[from], next[to]] = [next[to], next[from]];
  return next;
}
