import React, { useState } from "react";
import { Bookmark, Check, Plus, Trash2, Clock, Film } from "lucide-react";
import { UITheme } from "../services/systemBridge";
import { RecentActivityItem, WatchlistItem, v11Bridge } from "../services/v11Bridge";

interface WatchlistViewProps {
  theme: UITheme;
  items: WatchlistItem[];
  recent: RecentActivityItem[];
  localMedia: any[];
  onRefresh: () => void;
  onLaunchApp: (appId: string) => void;
  onToast: (msg: string) => void;
}

export const WatchlistView: React.FC<WatchlistViewProps> = ({
  theme,
  items,
  recent,
  localMedia,
  onRefresh,
  onLaunchApp,
  onToast
}) => {
  const isDark = theme === "dark";
  const [title, setTitle] = useState("");
  const [provider, setProvider] = useState("YouTube");
  const [notes, setNotes] = useState("");

  const cardBg = isDark ? "bg-white/[0.06] border-white/12 text-white" : "bg-white/85 border-zinc-200 text-zinc-900";
  const subCls = isDark ? "text-zinc-400" : "text-zinc-500";

  const handleAdd = async () => {
    if (!title.trim()) return;
    const providerMap: Record<string, string> = {
      YouTube: "youtube",
      Netflix: "netflix",
      "Prime Video": "primevideo",
      JioHotstar: "jiohotstar",
      Kodi: "kodi"
    };
    const res = await v11Bridge.addWatchlist({
      title: title.trim(),
      provider,
      appId: providerMap[provider] || "youtube",
      notes: notes.trim()
    });
    onToast(res.message || "Added to Watchlist");
    setTitle("");
    setNotes("");
    onRefresh();
  };

  return (
    <div data-testid="watchlist-screen" className="flex-1 flex flex-col gap-5 min-h-0 overflow-y-auto pr-1">
      <div>
        <h1 className="text-2xl font-bold tracking-tight flex items-center gap-2.5">
          <Bookmark className="w-6 h-6 text-indigo-400" />
          <span>Watchlist &amp; Continue Watching</span>
        </h1>
        <p className={`text-sm mt-0.5 ${subCls}`}>
          Persistent local SQLite watchlist, recently opened apps, and local media history.
        </p>
      </div>

      {/* Add to Watchlist */}
      <div className={`p-4 rounded-3xl border flex flex-wrap gap-2.5 items-center ${cardBg}`}>
        <input
          data-testid="watchlist-input-title"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="Movie, series, or video title..."
          className="flex-1 min-w-[220px] px-4 py-2.5 rounded-xl bg-black/30 border border-white/15 text-sm"
        />
        <select
          value={provider}
          onChange={(e) => setProvider(e.target.value)}
          className="px-3.5 py-2.5 rounded-xl bg-black/30 border border-white/15 text-sm"
        >
          <option>YouTube</option>
          <option>Netflix</option>
          <option>Prime Video</option>
          <option>JioHotstar</option>
          <option>Kodi</option>
        </select>
        <input
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          placeholder="Episode / note (optional)"
          className="w-52 px-3.5 py-2.5 rounded-xl bg-black/30 border border-white/15 text-sm"
        />
        <button
          type="button"
          data-testid="watchlist-add-btn"
          onClick={handleAdd}
          className="px-5 py-2.5 rounded-xl bg-indigo-600 text-white text-xs font-bold flex items-center gap-1.5"
        >
          <Plus className="w-4 h-4" /> Add
        </button>
      </div>

      {/* Watchlist Items */}
      <div className="grid grid-cols-3 gap-3.5">
        {items.length === 0 ? (
          <div className={`col-span-3 p-6 rounded-3xl border text-sm text-center ${cardBg} ${subCls}`}>
            Your Watchlist is empty. Add any movie, show, or YouTube video above.
          </div>
        ) : (
          items.map((item) => (
            <div key={item.id} data-testid={`watchlist-item-${item.id}`} className={`p-4 rounded-3xl border flex flex-col gap-2.5 ${cardBg} ${item.completed ? "opacity-60" : ""}`}>
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className={`font-bold text-sm ${item.completed ? "line-through" : ""}`}>{item.title}</div>
                  <div className={`text-xs ${subCls}`}>{item.provider}{item.notes ? ` • ${item.notes}` : ""}</div>
                </div>
                <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-indigo-500/20 text-indigo-300">
                  {item.completed ? "Watched" : "Up Next"}
                </span>
              </div>
              <div className="flex gap-1.5 mt-auto pt-1">
                {item.appId && (
                  <button
                    type="button"
                    onClick={() => onLaunchApp(item.appId)}
                    className="px-3 py-1.5 rounded-xl bg-indigo-600 text-white text-xs font-bold"
                  >
                    Open {item.provider}
                  </button>
                )}
                <button
                  type="button"
                  onClick={async () => {
                    await v11Bridge.updateWatchlist(item.id, { completed: !item.completed });
                    onRefresh();
                  }}
                  className="px-2.5 py-1.5 rounded-xl bg-white/10 text-xs font-semibold flex items-center gap-1"
                >
                  <Check className="w-3.5 h-3.5" /> {item.completed ? "Unwatch" : "Watched"}
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    await v11Bridge.deleteWatchlist(item.id);
                    onRefresh();
                  }}
                  className="px-2.5 py-1.5 rounded-xl bg-rose-500/20 text-rose-300 text-xs ml-auto"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          ))
        )}
      </div>

      {/* Recently Opened */}
      {recent.length > 0 && (
        <div>
          <div className="text-xs font-bold uppercase tracking-wider opacity-60 mb-2 flex items-center gap-1.5">
            <Clock className="w-3.5 h-3.5" /> Continue Watching &amp; Recently Opened
          </div>
          <div className="grid grid-cols-4 gap-3">
            {recent.slice(0, 8).map((r) => (
              <button
                key={r.id}
                type="button"
                onClick={() => r.kind === "app" && onLaunchApp(r.itemId)}
                className={`p-3.5 rounded-2xl border text-left ${cardBg}`}
              >
                <div className="font-semibold text-sm truncate">{r.title}</div>
                <div className={`text-xs ${subCls}`}>{r.provider}</div>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Local Media */}
      {localMedia.length > 0 && (
        <div>
          <div className="text-xs font-bold uppercase tracking-wider opacity-60 mb-2 flex items-center gap-1.5">
            <Film className="w-3.5 h-3.5" /> Local Media (Kodi)
          </div>
          <div className="grid grid-cols-4 gap-3">
            {localMedia.slice(0, 8).map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => onLaunchApp("kodi")}
                className={`p-3 rounded-2xl border text-left ${cardBg}`}
              >
                <div className="font-semibold text-xs truncate">{m.title}</div>
                <div className={`text-[11px] truncate ${subCls}`}>{m.filename}</div>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
