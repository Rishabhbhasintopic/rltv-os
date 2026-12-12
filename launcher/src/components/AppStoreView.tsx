import React, { useState } from "react";
import { Store, ShieldCheck, Download, Trash2, CheckCircle2, Play } from "lucide-react";
import { UITheme } from "../services/systemBridge";
import { StoreAppEntry, v11Bridge } from "../services/v11Bridge";

interface AppStoreViewProps {
  theme: UITheme;
  catalog: StoreAppEntry[];
  onRefresh: () => void;
  onLaunchWebsiteId?: (websiteId: string, name: string) => void;
  onToast: (msg: string) => void;
}

export const AppStoreView: React.FC<AppStoreViewProps> = ({
  theme,
  catalog,
  onRefresh,
  onLaunchWebsiteId,
  onToast
}) => {
  const isDark = theme === "dark";
  const [cat, setCat] = useState("All");
  const categories = ["All", ...Array.from(new Set(catalog.map((c) => c.category)))];
  const filtered = cat === "All" ? catalog : catalog.filter((c) => c.category === cat);
  const cardBg = isDark
    ? "bg-white/[0.06] border-white/12 text-white"
    : "bg-white/85 border-zinc-200 text-zinc-900";
  const subCls = isDark ? "text-zinc-400" : "text-zinc-500";

  return (
    <div
      data-testid="app-store-screen"
      data-focus-zone="store-content"
      className="flex-1 flex flex-col gap-5 min-h-0 overflow-y-auto pr-1 pb-6"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight flex items-center gap-2.5">
            <Store className="w-6 h-6 text-indigo-400" />
            <span>RLTV App Store</span>
          </h1>
          <p className={`text-sm mt-0.5 ${subCls}`}>
            Signed, sandboxed web-app manifests running in isolated persistent browser profiles.
          </p>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {categories.map((c, idx) => (
            <button
              key={c}
              type="button"
              data-testid={`store-cat-${c.toLowerCase().replace(/\s+/g, "-")}`}
              data-focus-id={`store-cat-${idx}`}
              data-focus-scope="root"
              data-focus-row={1}
              data-focus-col={idx}
              onClick={() => setCat(c)}
              className={`px-3.5 py-1.5 rounded-full text-xs font-semibold border tv-spring ${
                cat === c ? "bg-indigo-600 text-white border-transparent" : cardBg
              }`}
            >
              {c}
            </button>
          ))}
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className={`p-8 rounded-3xl border text-center text-sm ${cardBg}`}>
          No applications available in this category yet.
        </div>
      ) : (
        <div className="grid grid-cols-3 gap-4">
          {filtered.map((item, idx) => {
            const cardRow = 2 + Math.floor(idx / 3);
            const baseCol = (idx % 3) * 2;
            return (
              <div
                key={item.appId}
                data-testid={`store-card-${item.appId}`}
                className={`p-5 rounded-3xl border flex flex-col gap-3 ${cardBg}`}
              >
                <div className="flex items-center gap-3">
                  <img
                    src={item.iconUrl}
                    alt=""
                    className="w-11 h-11 rounded-2xl bg-white/10 p-1.5 object-contain shrink-0"
                  />
                  <div className="min-w-0 flex-1">
                    <div className="font-bold text-sm truncate">{item.name}</div>
                    <div className={`text-xs truncate ${subCls}`}>
                      {item.developer} • v{item.version}
                    </div>
                  </div>
                  {item.signatureVerified && (
                    <span className="text-emerald-400 shrink-0" title="Verified Manifest">
                      <ShieldCheck className="w-4 h-4" />
                    </span>
                  )}
                </div>
                <p className={`text-xs leading-relaxed ${subCls}`}>{item.description}</p>
                <div className="flex flex-wrap gap-1">
                  {item.permissions.map((perm) => (
                    <span key={perm} className="px-2 py-0.5 rounded-md bg-white/10 text-[10px] font-medium">
                      {perm}
                    </span>
                  ))}
                </div>
                <div className="flex items-center justify-between gap-2 pt-2 mt-auto">
                  <span className={`text-[11px] font-medium truncate ${item.installed ? "text-emerald-400" : subCls}`}>
                    {item.installed ? (
                      <span className="flex items-center gap-1">
                        <CheckCircle2 className="w-3.5 h-3.5 shrink-0" /> Installed
                      </span>
                    ) : (
                      item.category
                    )}
                  </span>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {item.installed ? (
                      <>
                        {item.websiteId && onLaunchWebsiteId && (
                          <button
                            type="button"
                            data-testid={`store-open-${item.appId}`}
                            data-focus-id={`store-open-${item.appId}`}
                            data-focus-scope="root"
                            data-focus-row={cardRow}
                            data-focus-col={baseCol}
                            onClick={() => onLaunchWebsiteId(item.websiteId, item.name)}
                            className="px-3 py-1.5 rounded-xl bg-indigo-600 text-white text-xs font-bold flex items-center gap-1 tv-spring"
                          >
                            <Play className="w-3 h-3" /> Open
                          </button>
                        )}
                        <button
                          type="button"
                          data-testid={`store-uninstall-${item.appId}`}
                          data-focus-id={`store-uninstall-${item.appId}`}
                          data-focus-scope="root"
                          data-focus-row={cardRow}
                          data-focus-col={baseCol + 1}
                          onClick={async () => {
                            const res = await v11Bridge.uninstallStoreApp(item.appId);
                            onToast(res.message || "Uninstalled");
                            onRefresh();
                          }}
                          className="px-3 py-1.5 rounded-xl bg-rose-500/20 text-rose-300 text-xs font-semibold flex items-center gap-1 tv-spring"
                        >
                          <Trash2 className="w-3.5 h-3.5" /> Uninstall
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        data-testid={`store-install-${item.appId}`}
                        data-focus-id={`store-install-${item.appId}`}
                        data-focus-scope="root"
                        data-focus-row={cardRow}
                        data-focus-col={baseCol}
                        onClick={async () => {
                          const res = await v11Bridge.installStoreApp(item.appId);
                          onToast(res.message || `Installed ${item.name}`);
                          onRefresh();
                        }}
                        className="px-4 py-1.5 rounded-xl bg-indigo-600 text-white text-xs font-bold flex items-center gap-1 tv-spring"
                      >
                        <Download className="w-3.5 h-3.5" /> Install
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
