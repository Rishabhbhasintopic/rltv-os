import { useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  ArrowDownToLine, ArrowLeft, ArrowRight, Check, CheckCircle2, CircleAlert,
  CloudDownload, FileText, History, LoaderCircle, Power, RefreshCw, RotateCcw, ShieldCheck,
} from "lucide-react";
import { systemBridge, type OTAChannel, type OTAStatusReport } from "../services/systemBridge";

type Action = "check" | "download" | "install" | "restart" | "restore" | "config";
type Options = { channel?: OTAChannel; autoCheck?: boolean };
const channels = { stable: "Stable", beta: "Beta", development: "Development" };
const verbs = {
  check: "Checking for updates", download: "Downloading", install: "Installing",
  restart: "Restarting TV", restore: "Restoring previous version", config: "Saving preferences"
};

function control(id: string, row: number, col: number) {
  return { "data-testid": id, "data-focus-id": id, "data-focus-scope": "root",
    "data-focus-row": row, "data-focus-col": col };
}

function date(value?: string | null) {
  if (!value) return "";
  const day = value.length === 10;
  const stamp = new Date(day ? value + "T00:00:00" : value);
  return Number.isNaN(stamp.valueOf()) ? value : stamp.toLocaleString(undefined, {
    month: "short", day: "numeric", year: "numeric",
    ...(!day && { hour: "numeric", minute: "2-digit" })
  });
}

const size = (bytes?: number) => bytes ? (bytes / 1048576).toFixed(1) + " MB" : "";
const version = (v?: string | null) => v?.replace(/-alpha\.?/i, " Alpha ").replace(/-beta\.?/i, " Beta ") || "";

// Page at real line breaks using the TV's font size. Long notes never
// depend on a nested scroll region that a remote cannot enter.
function ReleaseReader({ report }: { report: OTAStatusReport | null }) {
  const [history, setHistory] = useState(false);
  const [page, setPage] = useState(0);
  const [pages, setPages] = useState(1);
  const ref = useRef<HTMLDivElement>(null);
  const notes = report?.releaseNotes?.trim();
  const entries = report?.history ?? [];
  const body = history ? entries.map(h =>
    [date(h.timestamp), h.action.replaceAll("_", " "), [h.fromVersion, h.toVersion].filter(Boolean).map(version).join(" → "),
      h.channel, h.message].filter(Boolean).join("  ·  ")
  ).join("\n\n") || "No updates or restores yet." : notes ||
    (report?.lastCheckedAt ? "No release notes were published for this channel." : "Check for updates to see what’s new on this channel.");

  useLayoutEffect(() => {
    const el = ref.current!;
    const measure = () => {
      const count = el.clientWidth ? Math.max(1, Math.round(el.scrollWidth / el.clientWidth)) : 1;
      el.scrollLeft = Math.min(count - 1, Number(el.dataset.page)) * el.clientWidth;
      setPages(count);
      setPage(p => Math.min(p, count - 1));
    };
    setPage(0);
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [body, history, report?.channel]);

  useLayoutEffect(() => {
    ref.current!.scrollLeft = page * ref.current!.clientWidth;
  }, [page, pages]);

  return <section className="update-reader">
    <header>
      <button {...control("ota-btn-notes", 7, 1)} aria-pressed={!history} onClick={() => setHistory(false)}>
        <FileText/>Release notes
      </button>
      <button {...control("ota-btn-history", 7, 2)} aria-pressed={history} onClick={() => setHistory(true)}>
        <History/>History
      </button>
      {!history && <span className="update-date">{date(report?.releaseDate)}</span>}
      {pages > 1 && <div className="update-pages">
        <button {...control("ota-prev", 7, 3)} aria-label="Previous page" aria-disabled={!page}
          onClick={() => setPage(p => Math.max(0, p - 1))}><ArrowLeft/></button>
        <span aria-live="polite">{page + 1} / {pages}</span>
        <button {...control("ota-next", 7, 4)} aria-label="Next page" aria-disabled={page === pages - 1}
          onClick={() => setPage(p => Math.min(pages - 1, p + 1))}><ArrowRight/></button>
      </div>}
    </header>
    {!history && report?.releaseName && <h3>{report.releaseName}</h3>}
    <div className="update-copy" data-page={page} data-testid={history ? "ota-history" : "ota-release-notes-box"} ref={ref}>{body}</div>
  </section>;
}

export function SoftwareUpdates({ focusPrimary }: { focusPrimary?: () => void }) {
  const [report, setReport] = useState<OTAStatusReport | null>(null);
  const [busy, setBusy] = useState<Action | "loading" | null>("loading");
  const [error, setError] = useState("");
  const [confirm, setConfirm] = useState("");
  const [restarting, setRestarting] = useState(false);
  const generation = useRef(0);
  const status = report?.status;
  const running = status === "downloading" || status === "installing" || status === "verifying";
  const blocked = !!busy || running || restarting;
  const restart = status === "restart_required" || !!report?.pendingRebootVersion;
  const offer = !!report?.updateAvailable && !!report.latestVersion && !restart;
  const restore = report?.rollbackVersions?.[0];
  const resumable = offer && !report?.downloaded && !!report?.downloadedBytes;
  const action = restart ? "restart" : !offer ? "check" : report?.downloaded ? "install" : "download";
  const target = restart ? report?.pendingRebootVersion : report?.latestVersion;
  const progress = Math.max(0, Math.min(100, Number((status === "installing" ?
    report?.installProgress : report?.downloadProgress) || 0)));
  const problem = error || report?.lastError || (status === "failed" ? "Update failed. Please try again." : "");
  const fault = problem.startsWith("Downgrade blocked") ?
    "This channel offers an older release. Keep the current version or use Restore to go back." :
    problem.startsWith("Download interrupted") || problem.startsWith("Download failed (resumable") ?
      "Download interrupted. Check your connection, then resume the download." : problem;
  const checking = busy === "check";
  const working = busy && busy !== "loading" ? verbs[busy] : "";
  const title = restarting ? verbs.restart : busy === "loading" ? "Loading update status" : checking ? verbs.check :
    status === "verifying" ? "Verifying update" : status === "downloading" ? "Downloading update" :
    status === "installing" ? "Installing update" : working || (restart ? "Restart to finish" :
    fault && !offer ? "Check for updates" : offer ? (report.downloaded ? "Ready to install" :
    resumable ? "Download paused" : "Update available") : status === "up_to_date" ? "You’re up to date" : "Software Updates");
  const label = { check: "Check for updates", download: resumable ? "Resume download" : "Download update",
    install: "Install update", restart: "Restart TV" }[action];
  const Icon = { check: RefreshCw, download: ArrowDownToLine, install: ShieldCheck, restart: Power }[action];
  const Mark = fault && !blocked ? CircleAlert : restart ? Power : running || offer && !report?.downloaded ?
    CloudDownload : offer ? ShieldCheck : status === "up_to_date" ? CheckCircle2 : RefreshCw;

  useEffect(() => {
    const id = ++generation.current;
    systemBridge.fetchOtaStatus().then(data => {
      if (generation.current !== id) return;
      setReport(data);
      if (!data) setError("Update service unavailable. Check your connection and try again.");
      setBusy(null);
    });
    return () => { generation.current++; };
  }, []);

  useEffect(() => {
    if (!running && busy !== "download" && busy !== "install" && busy !== "restore") return;
    let cancelled = false, polling = false;
    const timer = setInterval(async () => {
      if (polling) return;
      const id = generation.current;
      polling = true;
      const data = await systemBridge.fetchOtaStatus();
      polling = false;
      if (!cancelled && data && generation.current === id) setReport(data);
    }, 900);
    return () => { cancelled = true; clearInterval(timer); };
  }, [busy, running]);

  useEffect(() => {
    if (!restarting) return;
    const timer = setTimeout(() => {
      setRestarting(false);
      setError("Still waiting for a restart. Try again or use the TV power menu.");
    }, 30000);
    return () => clearTimeout(timer);
  }, [restarting]);

  useEffect(() => {
    if (!confirm) return;
    const timer = setTimeout(() => setConfirm(""), 12000);
    const cancel = (event: KeyboardEvent) => { if (event.key !== "Enter") setConfirm(""); };
    window.addEventListener("keydown", cancel, true);
    return () => { clearTimeout(timer); window.removeEventListener("keydown", cancel, true); };
  }, [confirm]);

  async function run(task: Action, options: Options = {}) {
    if (blocked || (restart && task !== "restart") || (task === "restore" && !restore)) return;
    if (["restart", "restore", "install"].includes(task) && confirm !== task) {
      setConfirm(task);
      return;
    }
    setConfirm("");
    setError("");
    setBusy(task);
    const id = ++generation.current;
    try {
      if (task === "restart") {
        if (await systemBridge.restartAfterUpdate()) setRestarting(true);
        else setError("Restart failed. Try again or use the TV power menu.");
        return;
      }
      let result = await (task === "restore" ? systemBridge.rollbackOta(restore!) :
        task === "config" ? systemBridge.updateOtaConfig(options) :
        task === "install" ? systemBridge.installOtaUpdate() :
        task === "download" ? systemBridge.downloadOtaUpdate() : systemBridge.checkOtaUpdates());
      if (id !== generation.current) return;
      if (result.ok && options.channel) {
        setReport(result.ota ?? null);
        setBusy("check");
        result = await systemBridge.checkOtaUpdates();
      }
      const updated = result.ota ?? await systemBridge.fetchOtaStatus();
      if (id !== generation.current) return;
      if (updated) {
        // A completed restore or a withdrawn offer removes the focused
        // secondary button. Keep the next action within reach.
        const focused = document.querySelector('[data-focused=true]')?.getAttribute("data-focus-id");
        if ((focused === "ota-btn-restore" && updated.status === "restart_required") ||
            (focused === "ota-btn-check" && !updated.updateAvailable)) focusPrimary?.();
        setReport(updated);
      }
      if (!result.ok || !updated) setError(result.message || "Could not reach the update service. Try again.");
    } catch {
      setError("Could not complete the request. Check your connection and try again.");
    } finally {
      generation.current++;
      setBusy(null);
    }
  }

  return <article data-testid="settings-panel-ota" className="update-center">
    <header className="update-hero">
      <div className="update-eyebrow">RLTV OS <i/> Software Updates {report && <b>{channels[report.channel]}</b>}</div>
      <h2 data-testid="ota-status-label" aria-live="polite">{title}</h2>
      <p>{report && <>Installed {version(report.currentVersion)}</>}
        {(offer || restart) && target && target !== report?.currentVersion && <strong> → {version(target)}</strong>}
        {offer && !!report?.totalBytes && <> · {status === "downloading" && size(report.downloadedBytes) ? size(report.downloadedBytes) + " / " : ""}{size(report.totalBytes)}</>}
        {offer && report?.downloaded && <> · Verified</>}
        {offer && report?.rebootRequired && <> · Restart required</>}
      </p>
      <div className="update-actions">
        <button {...control("ota-primary", 6, 1)} data-testid={"ota-btn-" + action} aria-disabled={blocked}
          onClick={() => run(action)}>
          {blocked ? <LoaderCircle className="animate-spin"/> : <Icon/>}
          {blocked ? (working || title) : confirm === action ? "Press OK again to " + (action === "restart" ? "restart" : "install") : label}
        </button>
        {offer && <button {...control("ota-btn-check", 6, 2)} aria-disabled={blocked} onClick={() => run("check")}>
          <RefreshCw/>Check again</button>}
      </div>
      <div className="update-symbol" aria-hidden="true"><Mark/></div>
      {(status === "downloading" || status === "installing") && <div className="update-meter">
        <progress aria-label={title} value={progress} max="100"/><b>{progress}%</b>
      </div>}
    </header>
    {fault && !blocked && <div role="alert" className="update-warning"><CircleAlert/>{fault}</div>}
    <ReleaseReader report={report}/>
    <section className="update-prefs">
      <div className="update-options">
        <h3>Update channel</h3>
        {(Object.keys(channels) as OTAChannel[]).map((channel, idx) =>
          <button key={channel} {...control("ota-channel-" + channel, 8, idx + 1)}
            aria-pressed={report?.channel === channel} disabled={!report || blocked || restart}
            onClick={() => report?.channel !== channel && run("config", { channel })}>
            {report?.channel === channel && <Check/>}{channels[channel]}
          </button>)}
        <button {...control("ota-btn-autocheck", 8, 4)} aria-pressed={!!report?.autoCheck}
          disabled={!report || blocked || restart} onClick={() => run("config", { autoCheck: !report?.autoCheck })}>
          Auto-check <i/>
        </button>
      </div>
      <footer>
        <span>Last checked {date(report?.lastCheckedAt) || "· Never"}</span>
        {report?.serverStatus !== "unknown" && report && <span>{report.serverStatus === "online" ? "Online" : "Offline"}</span>}
        {restore && !restart && <button {...control("ota-btn-restore", 9, 1)}
          aria-disabled={blocked} onClick={() => run("restore")}><RotateCcw/>
          {confirm === "restore" ? "Press OK again to restore " : "Restore "}{version(restore)}
        </button>}
      </footer>
    </section>
  </article>;
}
