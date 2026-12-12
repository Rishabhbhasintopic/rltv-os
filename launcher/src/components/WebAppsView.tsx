import React, { useState } from "react";
import { Globe, Plus, Pin, Trash2, Play, Eraser, Download, Upload, Edit3, Keyboard } from "lucide-react";
import { UITheme } from "../services/systemBridge";
import { CustomWebsite, v11Bridge } from "../services/v11Bridge";

interface WebAppsViewProps {
  theme: UITheme;
  websites: CustomWebsite[];
  templates: any[];
  onRefresh: () => void;
  onLaunchWebsite: (site: CustomWebsite) => void;
  onOpenKeyboard?: (label: string, initialValue: string, onCommit: (val: string) => void) => void;
  onToast: (msg: string) => void;
}

export const WebAppsView: React.FC<WebAppsViewProps> = ({
  theme,
  websites,
  templates,
  onRefresh,
  onLaunchWebsite,
  onOpenKeyboard,
  onToast
}) => {
  const isDark = theme === "dark";
  const [formOpen, setFormOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [url, setUrl] = useState("");
  const [zoomLevel, setZoomLevel] = useState(100);
  const [uaMode, setUaMode] = useState<"desktop_linux" | "tv_leanback" | "mobile">("desktop_linux");
  const [importText, setImportText] = useState("");
  const [showImport, setShowImport] = useState(false);

  const cardBg = isDark
    ? "bg-white/[0.06] border-white/12 text-white"
    : "bg-white/85 border-zinc-200 text-zinc-900";
  const subCls = isDark ? "text-zinc-400" : "text-zinc-500";
  const pillBtn = isDark
    ? "bg-white/10 hover:bg-white/15 text-white border border-white/10"
    : "bg-zinc-100 hover:bg-zinc-200 text-zinc-900 border border-zinc-200";

  const resetForm = () => {
    setEditingId(null);
    setName("");
    setUrl("");
    setZoomLevel(100);
    setUaMode("desktop_linux");
    setFormOpen(false);
  };

  const handleSave = async () => {
    if (!name.trim() || !url.trim()) {
      onToast("Please enter both a name and URL");
      return;
    }
    const payload = {
      name: name.trim(),
      url: url.trim(),
      zoomLevel,
      userAgentMode: uaMode,
      pinned: true
    };
    const res = editingId
      ? await v11Bridge.updateWebsite(editingId, payload)
      : await v11Bridge.addWebsite(payload);
    if (res.ok) {
      onToast(editingId ? `Updated ${name.trim()}` : `Added ${name.trim()} with isolated profile`);
      resetForm();
      onRefresh();
    } else {
      onToast(res.message || "Could not save website");
    }
  };

  const handleExport = async () => {
    const data = await v11Bridge.exportWebsites();
    const jsonStr = JSON.stringify(data, null, 2);
    try {
      await navigator.clipboard.writeText(jsonStr);
      onToast("Website config JSON copied to clipboard");
    } catch {
      setImportText(jsonStr);
      setShowImport(true);
      onToast("Exported JSON opened below");
    }
  };

  const handleImport = async () => {
    try {
      const parsed = JSON.parse(importText);
      const res = await v11Bridge.importWebsites(parsed);
      onToast(res.message || "Imported websites");
      setShowImport(false);
      onRefresh();
    } catch {
      onToast("Invalid JSON format");
    }
  };

  // Dynamic row indexing so D-pad moves top -> form -> saved cards -> quick templates with zero dead zones
  let nextRow = 2;
  const formStartRow = nextRow;
  if (formOpen) nextRow += 3;
  const importRow = nextRow;
  if (showImport) nextRow += 1;
  const cardsStartRow = nextRow;
  const cardRowsCount = Math.ceil(websites.length / 3);
  nextRow += cardRowsCount;
  const templatesStartRow = nextRow;

  return (
    <div
      data-testid="webapps-screen"
      data-focus-zone="webapps-content"
      className="flex-1 flex flex-col gap-5 min-h-0 overflow-y-auto pr-1 pb-6"
    >
      {/* Header Toolbar (Row 1) */}
      <div className="flex items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight flex items-center gap-2.5">
            <Globe className="w-6 h-6 text-indigo-400" />
            <span>Web Apps & Custom Websites</span>
          </h1>
          <p className={`text-sm mt-0.5 ${subCls}`}>
            Each website runs fullscreen in its own isolated persistent Chromium profile. Use Web pointer on the phone remote or press F6. Press Back to exit.
          </p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            data-testid="webapp-export-btn"
            data-focus-id="webapp-export-btn"
            data-focus-scope="root"
            data-focus-row={1}
            data-focus-col={0}
            onClick={handleExport}
            className={`px-3.5 py-2 rounded-2xl border text-xs font-semibold flex items-center gap-1.5 tv-spring ${cardBg}`}
          >
            <Download className="w-3.5 h-3.5" /> Export
          </button>
          <button
            type="button"
            data-testid="webapp-import-toggle"
            data-focus-id="webapp-import-toggle"
            data-focus-scope="root"
            data-focus-row={1}
            data-focus-col={1}
            onClick={() => setShowImport((v) => !v)}
            className={`px-3.5 py-2 rounded-2xl border text-xs font-semibold flex items-center gap-1.5 tv-spring ${cardBg}`}
          >
            <Upload className="w-3.5 h-3.5" /> Import
          </button>
          <button
            type="button"
            data-testid="webapp-add-toggle"
            data-focus-id="webapp-add-toggle"
            data-focus-scope="root"
            data-focus-row={1}
            data-focus-col={2}
            onClick={() => setFormOpen((v) => !v)}
            className="px-4 py-2 rounded-2xl bg-indigo-600 text-white text-xs font-bold flex items-center gap-1.5 tv-spring"
          >
            <Plus className="w-4 h-4" /> {formOpen ? "Close Form" : "Add Website"}
          </button>
        </div>
      </div>

      {/* Add / Edit Form (TV Remote + OSK friendly!) */}
      {formOpen && (
        <div data-testid="webapp-form" className={`p-5 rounded-3xl border space-y-4 ${cardBg}`}>
          <div className="grid grid-cols-2 gap-3">
            <div className="flex gap-2">
              <input
                type="text"
                data-testid="webapp-input-name"
                data-focus-id="webapp-input-name"
                data-focus-scope="root"
                data-focus-row={formStartRow}
                data-focus-col={0}
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Website Name (e.g., Immich, Nextcloud, Plex)"
                className="flex-1 px-4 py-2.5 rounded-2xl bg-black/25 border border-white/15 text-sm outline-none"
              />
              {onOpenKeyboard && (
                <button
                  type="button"
                  data-focus-id="webapp-osk-name"
                  data-focus-scope="root"
                  data-focus-row={formStartRow}
                  data-focus-col={1}
                  onClick={() => onOpenKeyboard("Website Name", name, (val) => setName(val))}
                  className={`px-3 rounded-2xl text-xs font-semibold flex items-center gap-1 tv-spring ${pillBtn}`}
                  title="Type with On-Screen Keyboard"
                >
                  <Keyboard className="w-4 h-4" />
                </button>
              )}
            </div>
            <div className="flex gap-2">
              <input
                type="text"
                data-testid="webapp-input-url"
                data-focus-id="webapp-input-url"
                data-focus-scope="root"
                data-focus-row={formStartRow}
                data-focus-col={2}
                value={url}
                onChange={(e) => setUrl(e.target.value)}
                placeholder="https://example.com or http://192.168.1.50:2283"
                className="flex-1 px-4 py-2.5 rounded-2xl bg-black/25 border border-white/15 text-sm outline-none"
              />
              {onOpenKeyboard && (
                <button
                  type="button"
                  data-focus-id="webapp-osk-url"
                  data-focus-scope="root"
                  data-focus-row={formStartRow}
                  data-focus-col={3}
                  onClick={() => onOpenKeyboard("Website URL", url, (val) => setUrl(val))}
                  className={`px-3 rounded-2xl text-xs font-semibold flex items-center gap-1 tv-spring ${pillBtn}`}
                  title="Type URL with On-Screen Keyboard"
                >
                  <Keyboard className="w-4 h-4" />
                </button>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className={subCls}>Zoom:</span>
            {[90, 100, 110, 125].map((z, idx) => (
              <button
                key={z}
                type="button"
                data-focus-id={`webapp-zoom-${z}`}
                data-focus-scope="root"
                data-focus-row={formStartRow + 1}
                data-focus-col={idx}
                onClick={() => setZoomLevel(z)}
                className={`px-3 py-1.5 rounded-xl font-semibold tv-spring ${
                  zoomLevel === z ? "bg-indigo-600 text-white" : pillBtn
                }`}
              >
                {z}%
              </button>
            ))}
            <span className={`ml-3 ${subCls}`}>Profile Mode:</span>
            {(["desktop_linux", "tv_leanback", "mobile"] as const).map((m, idx) => (
              <button
                key={m}
                type="button"
                data-focus-id={`webapp-ua-${m}`}
                data-focus-scope="root"
                data-focus-row={formStartRow + 1}
                data-focus-col={4 + idx}
                onClick={() => setUaMode(m)}
                className={`px-3 py-1.5 rounded-xl font-semibold tv-spring ${
                  uaMode === m ? "bg-indigo-600 text-white" : pillBtn
                }`}
              >
                {m === "desktop_linux" ? "Desktop" : m === "tv_leanback" ? "TV" : "Mobile"}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              data-testid="webapp-save-btn"
              data-focus-id="webapp-save-btn"
              data-focus-scope="root"
              data-focus-row={formStartRow + 2}
              data-focus-col={0}
              onClick={handleSave}
              className="px-5 py-2 rounded-xl bg-emerald-600 text-white text-xs font-bold tv-spring"
            >
              {editingId ? "Update Website" : "Save Web App"}
            </button>
            <button
              type="button"
              data-focus-id="webapp-cancel-btn"
              data-focus-scope="root"
              data-focus-row={formStartRow + 2}
              data-focus-col={1}
              onClick={resetForm}
              className={`px-4 py-2 rounded-xl text-xs font-semibold tv-spring ${pillBtn}`}
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      {/* Import JSON drawer */}
      {showImport && (
        <div className={`p-4 rounded-3xl border space-y-2 ${cardBg}`}>
          <textarea
            value={importText}
            onChange={(e) => setImportText(e.target.value)}
            rows={4}
            placeholder='Paste exported JSON {"websites": [...]}'
            className="w-full p-3 rounded-2xl bg-black/25 border border-white/15 text-xs font-mono"
          />
          <div className="flex gap-2">
            <button
              type="button"
              data-focus-id="webapp-import-submit"
              data-focus-scope="root"
              data-focus-row={importRow}
              data-focus-col={0}
              onClick={handleImport}
              className="px-4 py-1.5 rounded-xl bg-indigo-600 text-white text-xs font-bold flex items-center gap-1.5 tv-spring"
            >
              <Upload className="w-3.5 h-3.5" /> Import JSON
            </button>
          </div>
        </div>
      )}

      {/* Saved Websites Grid */}
      {websites.length > 0 && (
        <div className="grid grid-cols-3 gap-4">
          {websites.map((site, idx) => {
            const row = cardsStartRow + Math.floor(idx / 3);
            const colBase = (idx % 3) * 5;
            return (
              <div
                key={site.id}
                data-testid={`webapp-card-${site.id}`}
                className={`p-4 rounded-3xl border flex flex-col gap-3 ${cardBg}`}
              >
                <div className="flex items-center gap-3">
                  <div className="w-11 h-11 rounded-2xl bg-indigo-500/20 flex items-center justify-center overflow-hidden shrink-0">
                    {site.iconUrl ? (
                      <img src={site.iconUrl} alt="" className="w-7 h-7 object-contain" />
                    ) : (
                      <Globe className="w-5 h-5 text-indigo-400" />
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="font-bold text-sm truncate">{site.name}</div>
                    <div className={`text-xs truncate ${subCls}`}>{site.url}</div>
                  </div>
                  {site.pinned && <Pin className="w-4 h-4 text-amber-400 shrink-0" />}
                </div>
                <div className={`text-[11px] ${subCls}`}>
                  Profile: <span className="font-mono">{site.profileSlug}</span> • Zoom {site.zoomLevel}%
                </div>
                <div className="flex flex-wrap gap-1.5 mt-auto">
                  <button
                    type="button"
                    data-testid={`webapp-launch-${site.id}`}
                    data-focus-id={`webapp-launch-${site.id}`}
                    data-focus-scope="root"
                    data-focus-row={row}
                    data-focus-col={colBase}
                    onClick={() => onLaunchWebsite(site)}
                    className="px-3 py-1.5 rounded-xl bg-indigo-600 text-white text-xs font-bold flex items-center gap-1 tv-spring"
                  >
                    <Play className="w-3 h-3" /> Open
                  </button>
                  <button
                    type="button"
                    data-focus-id={`webapp-pin-${site.id}`}
                    data-focus-scope="root"
                    data-focus-row={row}
                    data-focus-col={colBase + 1}
                    onClick={async () => {
                      await v11Bridge.updateWebsite(site.id, { pinned: !site.pinned });
                      onRefresh();
                    }}
                    className={`px-2.5 py-1.5 rounded-xl text-xs font-semibold tv-spring ${pillBtn}`}
                  >
                    {site.pinned ? "Unpin" : "Pin"}
                  </button>
                  <button
                    type="button"
                    data-focus-id={`webapp-edit-${site.id}`}
                    data-focus-scope="root"
                    data-focus-row={row}
                    data-focus-col={colBase + 2}
                    onClick={() => {
                      setEditingId(site.id);
                      setName(site.name);
                      setUrl(site.url);
                      setZoomLevel(site.zoomLevel);
                      setUaMode((site.userAgentMode as any) || "desktop_linux");
                      setFormOpen(true);
                    }}
                    className={`px-2.5 py-1.5 rounded-xl text-xs tv-spring ${pillBtn}`}
                    title="Edit URL / Name"
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    data-focus-id={`webapp-cache-${site.id}`}
                    data-focus-scope="root"
                    data-focus-row={row}
                    data-focus-col={colBase + 3}
                    onClick={async () => {
                      const res = await v11Bridge.clearWebsiteCache(site.id);
                      onToast(res.message || "Cache cleared");
                    }}
                    className={`px-2.5 py-1.5 rounded-xl text-xs tv-spring ${pillBtn}`}
                    title="Clear Temporary Cache (keeps login)"
                  >
                    <Eraser className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    data-focus-id={`webapp-delete-${site.id}`}
                    data-focus-scope="root"
                    data-focus-row={row}
                    data-focus-col={colBase + 4}
                    onClick={async () => {
                      const res = await v11Bridge.deleteWebsite(site.id);
                      onToast(res.message || "Removed");
                      onRefresh();
                    }}
                    className="px-2.5 py-1.5 rounded-xl bg-rose-500/20 text-rose-400 text-xs tv-spring"
                    title="Delete"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Quick Templates (including Immich & Nextcloud) */}
      {templates.length > 0 && (
        <div>
          <div className="text-xs font-bold uppercase tracking-wider opacity-60 mb-2.5">
            Quick-Add Templates (Press OK to add)
          </div>
          <div className="grid grid-cols-3 gap-3">
            {templates.map((tpl, idx) => (
              <button
                key={tpl.id}
                type="button"
                data-testid={`webapp-template-${tpl.id}`}
                data-focus-id={`webapp-template-${tpl.id}`}
                data-focus-scope="root"
                data-focus-row={templatesStartRow + Math.floor(idx / 3)}
                data-focus-col={idx % 3}
                onClick={async () => {
                  const res = await v11Bridge.addWebsite({ ...tpl, pinned: true });
                  onToast(res.message || `Added ${tpl.name}`);
                  onRefresh();
                }}
                className={`p-3.5 rounded-2xl border text-left hover:border-indigo-400/50 tv-spring ${cardBg}`}
              >
                <div className="font-semibold text-sm">{tpl.name}</div>
                <div className={`text-xs mt-0.5 ${subCls}`}>{tpl.description}</div>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
