import React, { useState } from "react";
import { translate } from "../services/translations";
import type { Language } from "../services/communityPreferences";
import { v11Bridge, WatchlistItem } from "../services/v11Bridge";

const PROVIDERS = [
  ["YouTube", "youtube"], ["Netflix", "netflix"], ["Prime Video", "primevideo"],
  ["JioHotstar", "jiohotstar"], ["Kodi", "kodi"], ["Jellyfin", "jellyfin"]
] as const;
type Filter = "All" | "Up next" | "Watched";

interface Props {
  onBack?: () => void;
  items: WatchlistItem[];
  language: Language;
  onEditText: (label: string, initial: string, commit: (value: string) => void) => void;
  onOpen: (item: WatchlistItem) => void;
  onRefresh: () => void;
  onToast: (message: string) => void;
}

export function WatchlistScreen({ items, language, onEditText, onOpen, onRefresh, onToast, onBack }: Props) {
  const [title, setTitle] = useState("");
  const [notes, setNotes] = useState("");
  const [providerIndex, setProviderIndex] = useState(0);
  const [filter, setFilter] = useState<Filter>("Up next");
  const [busy, setBusy] = useState(false);
  const t = (label: string) => translate(language, label);
  const shown = items.filter(item => filter === "All" || (filter === "Watched" ? item.completed : !item.completed));
  const [provider, appId] = PROVIDERS[providerIndex];
  const run = async (action: () => Promise<{ ok: boolean; message?: string }>, success: () => void) => {
    if (busy) return;
    setBusy(true);
    try {
      const result = await action();
      if (!result.ok) { onToast(result.message || "Watchlist unavailable"); return; }
      success();
      onRefresh();
    } catch { onToast("Watchlist unavailable"); }
    finally { setBusy(false); }
  };
  const attrs = (id: string, row: number, col: number) => ({
    "data-focus-id": id, "data-focus-scope": "root", "data-focus-row": row, "data-focus-col": col
  });
  return (
    <section data-testid="watchlist-screen" className="watchlist-screen overflow-y-auto min-h-0 space-y-4">
      {onBack && <button {...attrs("watchlist-back", 1, 0)} onClick={onBack}>Back to Search</button>}
      <h1 className="text-2xl font-bold">{t("Watchlist")}</h1>
      <div className="flex flex-wrap gap-3">
        <button {...attrs("watchlist-title", 2, 0)} onClick={() => onEditText(t("Title"), title, setTitle)}>
          {t("Title")}: {title || "…"}
        </button>
        <button {...attrs("watchlist-provider", 2, 1)} onClick={() => setProviderIndex(i => (i + 1) % PROVIDERS.length)}>
          {t("Provider")}: {provider}
        </button>
        <button {...attrs("watchlist-notes", 2, 2)} onClick={() => onEditText(t("Notes"), notes, setNotes)}>
          {t("Notes")}: {notes || "…"}
        </button>
        <button {...attrs("watchlist-add", 2, 3)} disabled={!title.trim() || busy} onClick={() => {
          void run(() => v11Bridge.addWatchlist({ title: title.trim(), notes: notes.trim(), provider, appId }), () => {
            setTitle(""); setNotes(""); setFilter("Up next"); onToast("Added to watchlist");
          });
        }}>{t("Add")}</button>
      </div>
      <div className="flex gap-2">
        {(["Up next", "Watched", "All"] as const).map((option, i) =>
          <button key={option} {...attrs("watchlist-filter-" + i, 3, i)} aria-pressed={filter === option}
            onClick={() => setFilter(option)}>{t(option)}</button>)}
      </div>
      {shown.length === 0 && <p>{t("No saved titles")}</p>}
      {shown.map((item, i) => (
        <article key={item.id} className="watchlist-item">
          <h2>{item.title}</h2><p>{item.provider}{item.notes ? ` · ${item.notes}` : ""}</p>
          <div className="flex flex-wrap gap-2">
            <button {...attrs("watchlist-open-" + item.id, i + 4, 0)} onClick={() => onOpen(item)}>{t("Open")}</button>
            <button {...attrs("watchlist-toggle-" + item.id, i + 4, 1)} disabled={busy}
              onClick={() => void run(() => v11Bridge.updateWatchlist(item.id, { completed: !item.completed }), () => {})}>
              {t(item.completed ? "Mark unwatched" : "Mark watched")}
            </button>
            <button {...attrs("watchlist-remove-" + item.id, i + 4, 2)} disabled={busy}
              onClick={() => void run(() => v11Bridge.deleteWatchlist(item.id), () => onToast("Removed from watchlist"))}>
              {t("Remove")}
            </button>
          </div>
        </article>
      ))}
    </section>
  );
}
