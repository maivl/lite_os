import { useEffect, useRef, useState, useCallback } from "react";
import { Terminal } from "@xterm/xterm";
import { FitAddon } from "@xterm/addon-fit";
import "@xterm/xterm/css/xterm.css";
import {
  createTailscaleConfig,
  handleTailscaleEvent,
  openTailscaleLogin,
  tailscaleLogout,
  type TailscaleStatus,
} from "./tailscale";
import { wispServers, hasOwnWispServer, WISP_CHOICES, loadWispChoice, saveWispChoice, selectedWispUrl, wispUrlOf } from "./network";

// One icon set: 24-grid, 1.5 stroke, currentColor. No fills, no emoji.
const icon = "h-5 w-5";
const Glyph = ({ children }: { children: React.ReactNode }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round" className={icon} aria-hidden="true">
    {children}
  </svg>
);

const KickoffMark = () => (
  <svg viewBox="0 0 24 24" fill="none" aria-hidden="true" className="h-[22px] w-[22px]">
    <rect x="2.5" y="2.5" width="8" height="8" rx="1.5" stroke="currentColor" strokeWidth={1.5} />
    <rect x="13.5" y="2.5" width="8" height="8" rx="1.5" stroke="currentColor" strokeWidth={1.5} className="opacity-45" />
    <rect x="2.5" y="13.5" width="8" height="8" rx="1.5" stroke="currentColor" strokeWidth={1.5} className="opacity-45" />
    <rect x="13.5" y="13.5" width="8" height="8" rx="1.5" stroke="var(--k-accent)" strokeWidth={1.5} />
  </svg>
);

const TerminalGlyph = () => (
  <Glyph>
    <rect x="3" y="4" width="18" height="16" rx="2" />
    <path d="M7 9l3.5 3-3.5 3" />
    <path d="M13.5 16h4" />
  </Glyph>
);

const PlusGlyph = () => (
  <Glyph>
    <path d="M12 6v12M6 12h12" />
  </Glyph>
);

const CloseGlyph = () => (
  <Glyph>
    <path d="M7 7l10 10M17 7L7 17" />
  </Glyph>
);

const MinGlyph = () => (
  <Glyph>
    <path d="M7 12h10" />
  </Glyph>
);

const MaxGlyph = () => (
  <Glyph>
    <rect x="7" y="7" width="10" height="10" rx="1.5" />
  </Glyph>
);

const RestoreGlyph = () => (
  <Glyph>
    <rect x="5.5" y="9.5" width="9" height="9" rx="1.5" />
    <path d="M9.5 5.5h9v9" />
  </Glyph>
);

const PeekGlyph = () => (
  <Glyph>
    <rect x="3.5" y="5.5" width="17" height="13" rx="1.5" />
    <path d="M3.5 9.5h17" />
  </Glyph>
);

const NetworkGlyph = ({ tone }: { tone: string }) => (
  <svg viewBox="0 0 24 24" fill="none" strokeWidth={1.5} strokeLinejoin="round" className={icon} aria-hidden="true">
    <path d="M12 3l9 4.5v9L12 21 3 16.5V7.5L12 3z" stroke="currentColor" className="opacity-55" />
    <circle cx="12" cy="12" r="2.5" fill={tone} stroke="none" />
  </svg>
);

// ─── Clock ────────────────────────────────────────────────
function Clock() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(t);
  }, []);
  const time = now.toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit", hour12: false });
  const date = now.toLocaleDateString("en-US", { weekday: "short", day: "numeric", month: "short" });
  return (
    <button
      type="button"
      className="u-focus group flex h-dock items-center gap-2.5 rounded-control px-3 text-ink transition-colors duration-120 hover:bg-raised"
      title={now.toString()}
      aria-label={`${time}, ${date}`}
    >
      <span className="font-mono text-[13px] font-medium tabular-nums tracking-tight">{time}</span>
      <span className="hidden text-[11px] text-subtle sm:inline">{date}</span>
    </button>
  );
}

// ─── Boot overlay ─────────────────────────────────────────
function BootScreen({ status, progress, logs }: { status: string; progress: number; logs: string[] }) {
  return (
    <div className="animate-boot-in fixed inset-0 z-[999] flex flex-col items-center justify-center bg-canvas">
      <div className="absolute inset-0 bg-[radial-gradient(120%_80%_at_50%_0%,var(--k-accent-wash),transparent_60%)]" aria-hidden="true" />

      <div className="relative flex flex-col items-center">
        <div className="relative mb-9 flex h-16 w-16 items-center justify-center">
          <span className="absolute inset-0 rounded-full border border-line" />
          <span className="animate-mark-spin absolute inset-0 rounded-full border-2 border-transparent [border-top-color:var(--k-accent)]" />
          <span className="font-mono text-[10px] tabular-nums tracking-tight text-muted">{Math.round(progress)}%</span>
        </div>

        <p className="mb-1.5 text-[13px] font-medium tracking-tight text-ink">{status}</p>
        <p className="mb-7 font-mono text-[10px] uppercase tracking-[0.18em] text-subtle">Alpine Linux · aarch64</p>

        <div
          className="h-[3px] w-60 overflow-hidden rounded-full bg-line"
          role="progressbar"
          aria-valuenow={Math.round(progress)}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-label="Boot progress"
        >
          <div
            className="h-full rounded-full bg-accent transition-[width] duration-240 ease-sharp"
            style={{ width: `${Math.max(progress, 4)}%` }}
          />
        </div>
      </div>

      <div className="absolute inset-x-0 bottom-0 max-h-48 overflow-hidden px-7 pb-6 font-mono text-[11px] leading-relaxed text-subtle">
        {logs.slice(-4).map((l, i) => (
          <div key={i} className="truncate border-t border-line/60 pt-1 first:border-t-0">
            <span className="mr-2 select-none text-subtle/60">›</span>
            {l}
          </div>
        ))}
      </div>
    </div>
  );
}

// ─── Wisp server picker ───────────────────────────────────
/**
 * Which Wisp server carries the guest's internet. The two public ones both
 * work from any origin; the choice is saved and applied by the next boot
 * (a running machine keeps the backend it started with).
 */
function WispPicker({ selected, booted, onSelect, onRestart }: {
  /** The saved choice (an id or a custom URL). */
  selected: string;
  /** The URL this machine actually booted with. */
  booted: string;
  onSelect: (idOrUrl: string) => void;
  onRestart: () => void;
}) {
  const currentUrl = wispUrlOf(selected);
  const isKnown = WISP_CHOICES.some((c) => c.url === currentUrl);
  // Known by the backend only after a reboot: a running machine keeps the
  // server it connected with.
  const pending = currentUrl !== booted;

  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center justify-between">
        <span className="text-[12px] font-medium text-ink">Wisp server</span>
        <span className="font-mono text-[10px] text-subtle">guest network</span>
      </div>

      <div className="flex flex-col gap-1" role="radiogroup" aria-label="Wisp server">
        {WISP_CHOICES.map((c) => {
          const active = c.url === currentUrl;
          return (
            <button
              key={c.id}
              type="button"
              role="radio"
              aria-checked={active}
              onClick={() => onSelect(c.id)}
              className={`u-focus flex items-start gap-2.5 rounded-control border px-2.5 py-2 text-left transition-colors duration-120 ${
                active ? "border-accent/40 bg-accent-soft" : "border-line hover:border-line-strong hover:bg-raised"
              }`}
            >
              <span className={`mt-[3px] flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded-full border ${active ? "border-accent" : "border-line-strong"}`}>
                {active && <span className="h-1.5 w-1.5 rounded-full bg-accent" />}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-[12px] text-ink">{c.label}</span>
                <span className="block text-[11px] leading-snug text-subtle">{c.note}</span>
              </span>
            </button>
          );
        })}
        {!isKnown && (
          <div className="rounded-control border border-line px-2.5 py-2">
            <span className="block text-[12px] text-ink">Custom server</span>
            <span className="block truncate font-mono text-[10px] text-subtle">{currentUrl}</span>
          </div>
        )}
      </div>

      {pending && (
        <div className="flex items-center justify-between gap-2 rounded-control bg-raised px-2.5 py-1.5">
          <span className="text-[11px] leading-snug text-muted">Applies on the next boot.</span>
          <button
            type="button"
            onClick={onRestart}
            className="u-focus shrink-0 rounded-chip bg-accent px-2 py-1 text-[11px] font-medium text-accent-ink transition-[filter] duration-120 hover:brightness-105"
          >
            Restart
          </button>
        </div>
      )}
    </div>
  );
}

// ─── Tailscale popup ──────────────────────────────────────
const toneOf = (s: TailscaleStatus["state"]) =>
  s === "running" ? "var(--k-positive)" : s === "needs-login" || s === "needs-approval" ? "var(--k-warning)" : s === "error" ? "var(--k-negative)" : s === "starting" ? "var(--k-accent)" : "var(--k-text-subtle)";

const labelOf: Record<TailscaleStatus["state"], string> = {
  off: "Off",
  loading: "Starting",
  "needs-login": "Needs login",
  "needs-approval": "Needs approval",
  starting: "Connecting",
  running: "Connected",
  stopped: "Stopped",
  error: "Error",
};

function TailscalePopup({ ts, onLogin, onLogout, onClose, wisp, bootedWisp, onSelectWisp, onRestart }: {
  ts: TailscaleStatus;
  onLogin: () => void;
  onLogout: () => void;
  onClose: () => void;
  wisp: string;
  bootedWisp: string;
  onSelectWisp: (idOrUrl: string) => void;
  onRestart: () => void;
}) {
  const [opened, setOpened] = useState(false);
  useEffect(() => setOpened(false), [ts.state]);

  return (
    <div
      role="dialog"
      aria-label="Network"
      className="animate-popover-in fixed bottom-[calc(var(--k-dock-h)+24px)] right-4 z-[200] w-[320px] overflow-hidden rounded-panel border border-line bg-surface shadow-popup sm:right-6"
      onClick={(e) => e.stopPropagation()}
    >
      <div className="flex items-center justify-between border-b border-line px-4 py-3">
        <div className="flex items-center gap-2">
          <span className="h-1.5 w-1.5 rounded-full" style={{ background: toneOf(ts.state) }} />
          <span className="text-[13px] font-medium text-ink">Network</span>
        </div>
        <div className="flex items-center gap-2">
          <span className="rounded-chip bg-raised px-1.5 py-0.5 font-mono text-[10px] uppercase tracking-wide text-muted">{labelOf[ts.state]}</span>
          <button
            type="button"
            onClick={onClose}
            className="u-focus flex h-6 w-6 items-center justify-center rounded-control text-muted transition-colors duration-120 hover:bg-raised hover:text-ink"
            aria-label="Close network panel"
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" className="h-3.5 w-3.5"><path d="M7 7l10 10M17 7L7 17" /></svg>
          </button>
        </div>
      </div>

      <div className="border-b border-line p-3">
        <WispPicker selected={wisp} booted={bootedWisp} onSelect={onSelectWisp} onRestart={onRestart} />
      </div>

      <div className="flex items-center justify-between border-b border-line px-4 pb-2 pt-3">
        <span className="text-[12px] font-medium text-ink">Tailscale</span>
      </div>

      <div className="flex flex-col gap-3 p-4 pt-3">
        {ts.state === "off" && <p className="text-[13px] leading-relaxed text-muted">Tailscale is not enabled.</p>}
        {ts.state === "loading" && <p className="text-[13px] leading-relaxed text-muted">Starting the node.</p>}

        {ts.state === "needs-login" && (
          <>
            <p className="text-[13px] leading-relaxed text-ink">Log in to add this device to your tailnet.</p>
            <button
              type="button"
              onClick={() => { onLogin(); setOpened(true); }}
              className="u-focus h-9 rounded-control bg-accent px-3 text-[13px] font-medium text-accent-ink transition-[filter,transform] duration-120 hover:brightness-105 active:scale-[0.99]"
            >
              {opened ? "Open the login page again" : "Log in"}
            </button>
            <p className="text-[11px] leading-relaxed text-subtle">
              {opened
                ? "Authorize the device in the tab that opened. This panel turns green on its own once the node connects."
                : "Opens the OAuth page in a new tab. The device connects by itself once you approve it there."}
            </p>
          </>
        )}

        {ts.state === "starting" && <p className="text-[13px] leading-relaxed text-muted">Connecting to the tailnet.</p>}

        {ts.state === "needs-approval" && (
          <>
            <p className="text-[13px] leading-relaxed text-ink">This machine is registered and waits for an admin to approve it in the tailnet.</p>
            <p className="text-[11px] leading-relaxed text-subtle">
              Open the Tailscale admin console, find <span className="font-mono text-muted">{ts.name || "this machine"}</span>, and approve it. The node connects on its own once it is.
            </p>
          </>
        )}

        {ts.state === "running" && (
          <>
            <div className="flex items-center gap-2">
              <svg viewBox="0 0 24 24" fill="none" stroke="var(--k-positive)" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4"><path d="M4 12.5l4.5 4.5L20 5.5" /></svg>
              <span className="text-[13px] font-medium text-ink">Connected{ts.name ? ` as ${ts.name}` : ""}</span>
            </div>
            {ts.address && <p className="rounded-control bg-sunken px-2.5 py-1.5 font-mono text-[12px] text-ink">{ts.address}</p>}
            {!!ts.onlinePeers && ts.onlinePeers > 0 && <p className="text-[12px] text-muted">{ts.onlinePeers} peer{ts.onlinePeers === 1 ? "" : "s"} online</p>}
            <button
              type="button"
              onClick={onLogout}
              className="u-focus mt-0.5 h-8 self-start rounded-control border border-line px-3 text-[12px] font-medium text-muted transition-colors duration-120 hover:border-line-strong hover:bg-raised hover:text-ink"
            >
              Log out
            </button>
          </>
        )}

        {ts.state === "error" && <p className="text-[13px] leading-relaxed text-negative">{ts.error || "Something went wrong."}</p>}
        {ts.state === "stopped" && <p className="text-[13px] leading-relaxed text-muted">The node is stopped.</p>}
      </div>
    </div>
  );
}

function stripAnsi(s: string): string { return s.replace(/\x1b\[[0-9;]*[A-Za-z]/g, ""); }

// Terminal palette follows the shell theme: ink on white, a cool cursor and
// selection, and the ANSI set tuned for contrast on a pure white background.
const terminalTheme = (dark: boolean) => ({
  background: "rgba(0,0,0,0)",
  foreground: dark ? "#e8e8e8" : "#1a1a1a",
  cursor: dark ? "#7aa7f0" : "#2b6fd4",
  cursorAccent: dark ? "#141414" : "#ffffff",
  selectionBackground: dark ? "rgba(122,167,240,0.3)" : "rgba(43,111,212,0.18)",
  black: dark ? "#565a5e" : "#1a1a1a",
  red: dark ? "#e08a94" : "#b3261e",
  green: dark ? "#8fc6a0" : "#1f6d3a",
  yellow: dark ? "#d8b06a" : "#7a5200",
  blue: dark ? "#8fb6e8" : "#1d5bab",
  magenta: dark ? "#c9a2d0" : "#7b2f8a",
  cyan: dark ? "#8ec7c7" : "#146b6b",
  white: dark ? "#d2d2d2" : "#e8e8e8",
  brightBlack: dark ? "#82868a" : "#6b6f75",
  brightRed: dark ? "#efa5ad" : "#c9403a",
  brightGreen: dark ? "#a9dab8" : "#2f8a4f",
  brightYellow: dark ? "#ecd08f" : "#9a6a00",
  brightBlue: dark ? "#aacbf2" : "#2b6fd4",
  brightMagenta: dark ? "#ddbde3" : "#9a41a8",
  brightCyan: dark ? "#aadcdc" : "#1c8a8a",
  brightWhite: dark ? "#f5f5f5" : "#ffffff",
});

type Theme = "light" | "dark";
const resolveTheme = (): Theme =>
  typeof window !== "undefined" && window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";

// ─── Terminals ─────────────────────────────────────────────
type Phase = "booting" | "ready" | "error";
type WinState = "normal" | "maximized" | "minimized" | "closed";

/** Terminal 0: the kernel's own console. It always exists and cannot be closed. */
const CONSOLE_ID = "console";

type Tab = {
  id: string;
  /** "console" is the kernel's console (hvc0); "pty" is a shell on its own pty. */
  kind: "console" | "pty";
  title: string;
  /** Opened, but the guest has not given it a shell yet. */
  pending: boolean;
  /** A failure kept on the tab (a pty that could not start). */
  error?: string;
};

let tabSeq = 0;
const newPtyId = () => `pty-${++tabSeq}`;

/** One mounted terminal: its xterm, its element, and how input reaches it. */
type TermEntry = {
  term: Terminal;
  fit: FitAddon;
  send: (data: string) => void;
};

export function App() {
  const [phase, setPhase] = useState<Phase>("booting");
  const [bootStatus, setBootStatus] = useState("Initializing");
  const [bootProgress, setBootProgress] = useState(0);
  const [bootLogs, setBootLogs] = useState<string[]>([]);
  const [winState, setWinState] = useState<WinState>("maximized");
  const [isMobile, setIsMobile] = useState(typeof window !== "undefined" && window.innerWidth <= 768);
  const [tsStatus, setTsStatus] = useState<TailscaleStatus>({ state: "off" });
  const [tsPopupOpen, setTsPopupOpen] = useState(false);
  const [winPos, setWinPos] = useState({ x: 96, y: 56 });
  const [theme, setTheme] = useState<Theme>(resolveTheme);
  const [tabs, setTabs] = useState<Tab[]>([{ id: CONSOLE_ID, kind: "console", title: "Console", pending: false }]);
  const [activeId, setActiveId] = useState<string>(CONSOLE_ID);
  /** The guest has no network: the Wisp backend said so. */
  const [netDown, setNetDown] = useState<string | null>(null);
  /** The saved Wisp choice (an id from WISP_CHOICES, or a custom URL). */
  const [wispChoice, setWispChoice] = useState<string>(() => loadWispChoice() ?? WISP_CHOICES[0].id);
  /** The Wisp URL this machine booted with: the pick applies on the next boot. */
  const [bootedWisp, setBootedWisp] = useState<string>(() => selectedWispUrl());

  const dragRef = useRef<{ active: boolean; ox: number; oy: number }>({ active: false, ox: 0, oy: 0 });
  const tsStatusRef = useRef<TailscaleStatus>({ state: "off" });
  const termsRef = useRef<Map<string, TermEntry>>(new Map());
  const workerRef = useRef<Worker | null>(null);
  const themeRef = useRef<Theme>(theme);
  const tabsRef = useRef<Tab[]>(tabs);
  const activeIdRef = useRef<string>(activeId);
  /** Pty tabs already asked for a shell (so a remount does not spawn a second one). */
  const attachedRef = useRef<Set<string>>(new Set());

  useEffect(() => { themeRef.current = theme; }, [theme]);
  useEffect(() => { activeIdRef.current = activeId; }, [activeId]);
  useEffect(() => { tabsRef.current = tabs; }, [tabs]);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    for (const entry of termsRef.current.values()) entry.term.options.theme = terminalTheme(theme === "dark");
  }, [theme]);

  useEffect(() => {
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const apply = () => setTheme(mq.matches ? "dark" : "light");
    mq.addEventListener("change", apply);
    return () => mq.removeEventListener("change", apply);
  }, []);

  /** Ask the worker for a pty shell, once per tab. */
  const ensurePty = useCallback((id: string, cols: number, rows: number) => {
    if (attachedRef.current.has(id)) return;
    const worker = workerRef.current;
    if (!worker) return;
    attachedRef.current.add(id);
    worker.postMessage({ type: "attach", id, cols, rows });
  }, []);

  /**
   * Create one xterm and bind it to `host`. Called once per tab, from the
   * pane's effect: an xterm owns its DOM, so it is never remounted, and its
   * scrollback survives tab switches and a minimized window.
   */
  const mountTerm = useCallback((tab: Tab, host: HTMLDivElement) => {
    const term = new Terminal({
      fontFamily: "'JetBrains Mono', 'Cascadia Code', ui-monospace, monospace",
      fontSize: 13,
      cursorBlink: true,
      theme: terminalTheme(themeRef.current === "dark"),
    });
    const fit = new FitAddon();
    term.loadAddon(fit);
    term.open(host);
    try { fit.fit(); } catch {}

    // Input resolves its worker at call time: the first pane mounts before
    // the worker exists (children's effects run before the parent's).
    const send = (data: string) => {
      const worker = workerRef.current;
      if (!worker) return;
      if (tab.kind === "console") worker.postMessage({ type: "input", data: new TextEncoder().encode(data) });
      else worker.postMessage({ type: "pty-input", id: tab.id, data });
    };
    term.onData(send);
    termsRef.current.set(tab.id, { term, fit, send });
    term.focus();

    if (tab.kind === "pty") ensurePty(tab.id, term.cols, term.rows);

    const onResize = () => {
      try { fit.fit(); } catch { return; }
      if (tab.kind === "pty") workerRef.current?.postMessage({ type: "pty-resize", id: tab.id, cols: term.cols, rows: term.rows });
    };
    window.addEventListener("resize", onResize);
    return () => {
      window.removeEventListener("resize", onResize);
      termsRef.current.delete(tab.id);
      term.dispose();
    };
  }, [ensurePty]);

  useEffect(() => {
    const worker = new Worker(new URL("./worker/kernel-worker.ts", import.meta.url), { type: "module" });
    workerRef.current = worker;
    const addLog = (line: string) => setBootLogs((prev) => [...prev, line]);
    let outputBuf = "";
    let bootDone = false;
    const finishBoot = () => { if (bootDone) return; bootDone = true; setBootProgress(100); setBootStatus("Ready"); setPhase("ready"); addLog("Ready."); };

    worker.addEventListener("message", (e: MessageEvent) => {
      const msg = e.data;
      switch (msg.type) {
        case "output": {
          // The kernel console always belongs to the console tab.
          const text: string = msg.text;
          termsRef.current.get(CONSOLE_ID)?.term.write(text);
          outputBuf += stripAnsi(text);
          if (outputBuf.length > 4096) outputBuf = outputBuf.slice(-4096);
          if (outputBuf.includes("Welcome to Alpine")) { setBootProgress(80); setBootStatus("Starting services"); }
          if (/[#$⇒]\s*$/.test(outputBuf)) finishBoot();
          break;
        }
        case "userspace": finishBoot(); break;
        case "ready": setBootProgress(60); setBootStatus("Booting Alpine Linux"); addLog("Booting Alpine Linux"); break;
        case "error": setPhase("error"); setBootStatus(`Error: ${msg.message}`); addLog(`Error: ${msg.message}`); break;

        // A new tab's shell exists: refit it now that a shell is printing.
        case "attached": {
          setTabs((prev) => prev.map((t) => (t.id === msg.id ? { ...t, pending: false } : t)));
          const entry = termsRef.current.get(msg.id);
          try { entry?.fit.fit(); } catch {}
          break;
        }
        case "attach-error": {
          attachedRef.current.delete(msg.id);
          const message = String(msg.message);
          setTabs((prev) => prev.map((t) => (t.id === msg.id ? { ...t, pending: false, error: message } : t)));
          termsRef.current.get(msg.id)?.term.write(`\x1b[31mCould not open a shell here: ${message}\x1b[0m\r\n`);
          break;
        }
        case "pty-output": {
          termsRef.current.get(msg.id)?.term.write(msg.text);
          break;
        }
        case "pty-closed": {
          // The shell exited or its tab was closed: keep the output, say so.
          termsRef.current.get(msg.id)?.term.write("\r\n\x1b[2m[session ended]\x1b[0m\r\n");
          break;
        }

        case "tailscale": {
          const ns = handleTailscaleEvent(msg.event, tsStatusRef.current);
          tsStatusRef.current = ns; setTsStatus(ns);
          if (msg.event.type === "status" && msg.event.status?.state === "running") addLog("Tailscale connected");
          break;
        }
        case "tailscale-log": {
          const m = String(msg.message).replace(/^\[tailscale\]\s*/, "");
          addLog(`Tailscale: ${m}`);
          setTsStatus((s) => (s.state === "error" ? s : { ...s, error: s.error ?? m }));
          break;
        }
        case "net-log": {
          // The only place a dead Wisp server says so. Two lines matter:
          //   "wisp server <url> unavailable; guest network offline" — the cause
          //   "tcp connect ...: wisp server unavailable" — the guest's symptom
          // Keep the cause; a symptom only stands in until the cause arrives.
          const m = String(msg.message).replace(/^\[net\]\s*/, "");
          addLog(`Network: ${m}`);
          const cause = /wisp servers? .*unavailable/i.test(m);
          const symptom = /wisp server unavailable/i.test(m);
          if (!cause && !symptom) break;
          setNetDown((prev) => {
            const explained = prev?.includes(" — ") ?? false;
            if (!cause && explained) return prev; // the cause is already shown
            if (cause) {
              return hasOwnWispServer()
                ? m
                : `${m} — the public Wisp server only serves unkernel.dev and localhost, so this origin is refused. Build with VITE_WISP_URL set to a Wisp server that allows it.`;
            }
            return prev ?? m;
          });
          break;
        }
      }
    });

    // A pty tab mounted before the worker existed still needs its shell.
    for (const tab of tabsRef.current) {
      if (tab.kind !== "pty") continue;
      const entry = termsRef.current.get(tab.id);
      if (entry) ensurePty(tab.id, entry.term.cols, entry.term.rows);
    }

    setBootStatus("Loading kernel"); setBootProgress(10);
    const tsConfig = createTailscaleConfig({ hostname: "liteos" });
    const bootWisp = wispServers();
    setBootedWisp(bootWisp[0]);
    worker.postMessage({ type: "boot", config: { distro: "/alpine.erofs", wispUrl: bootWisp, memoryMiB: 256, tailscale: tsConfig } });
    setBootProgress(30); setTsStatus({ state: "loading" });
    const bootTimeout = setTimeout(() => { if (!bootDone) { addLog("Ready (timeout)"); finishBoot(); } }, 30000);

    return () => {
      clearTimeout(bootTimeout);
      for (const entry of termsRef.current.values()) entry.term.dispose();
      termsRef.current.clear();
      attachedRef.current.clear();
      worker.terminate();
    };
  }, [ensurePty]);

  useEffect(() => {
    const checkMobile = () => setIsMobile(window.innerWidth <= 768);
    window.addEventListener("resize", checkMobile);
    return () => window.removeEventListener("resize", checkMobile);
  }, []);

  // The visible tab is measured when it appears: it may have been created
  // while hidden, or the window may have been minimized.
  useEffect(() => {
    if (winState === "minimized" || winState === "closed") return;
    const t = setTimeout(() => {
      const entry = termsRef.current.get(activeId);
      try { entry?.fit.fit(); } catch {}
      entry?.term.focus();
      const tab = tabsRef.current.find((x) => x.id === activeId);
      if (tab?.kind === "pty" && entry) {
        workerRef.current?.postMessage({ type: "pty-resize", id: activeId, cols: entry.term.cols, rows: entry.term.rows });
      }
    }, 60);
    return () => clearTimeout(t);
  }, [winState, activeId]);

  const openTab = useCallback(() => {
    const id = newPtyId();
    setTabs((prev) => [...prev, { id, kind: "pty", title: `Terminal ${prev.length}`, pending: true }]);
    setActiveId(id);
    setWinState((s) => (s === "minimized" || s === "closed" ? "maximized" : s));
  }, []);

  /** Close one tab: its pty is hung up in the guest, its xterm thrown away. */
  const closeTab = useCallback((id: string) => {
    const tab = tabsRef.current.find((t) => t.id === id);
    if (!tab || tab.kind === "console") return; // the console is the machine itself
    if (attachedRef.current.delete(id)) workerRef.current?.postMessage({ type: "pty-close", id });
    setTabs((prev) => {
      const idx = prev.findIndex((t) => t.id === id);
      if (idx < 0) return prev;
      const next = prev.filter((t) => t.id !== id);
      if (activeIdRef.current === id && next.length) {
        setActiveId(next[Math.min(idx, next.length - 1)].id);
      }
      return next;
    });
  }, []);

  /** The window's close button: end every session and the machine with them. */
  const destroyMachine = useCallback(() => {
    const worker = workerRef.current;
    for (const tab of tabsRef.current) {
      if (tab.kind === "pty" && attachedRef.current.has(tab.id)) worker?.postMessage({ type: "pty-close", id: tab.id });
    }
    attachedRef.current.clear();
    setTabs([{ id: CONSOLE_ID, kind: "console", title: "Console", pending: false }]);
    setActiveId(CONSOLE_ID);
    setWinState("closed");
  }, []);

  // Tailscale: while a human is approving the node (in another tab, or in the
  // admin console), poll the node's own status. The SDK's "status" events go
  // through the kernel worker as messages and can be missed while the tab is
  // backgrounded; asking the node is what makes the approval show up on its own.
  useEffect(() => {
    const s = tsStatus.state;
    const waiting = s === "needs-login" || s === "needs-approval" || s === "starting" || s === "loading";
    if (!waiting) return;
    const poll = () => workerRef.current?.postMessage({ type: "tailscale-status" });
    poll();
    const t = setInterval(poll, 1500);
    return () => clearInterval(t);
  }, [tsStatus.state]);

  // Ctrl+T opens a tab, Ctrl+W closes the current one (the console stays).
  // Captured on window: xterm stops keydown from bubbling once it has the
  // focus, so a bubble-phase listener never sees these.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey) return;
      if (e.key === "t") { e.preventDefault(); e.stopPropagation(); openTab(); }
      else if (e.key === "w") {
        const id = activeIdRef.current;
        if (id !== CONSOLE_ID) { e.preventDefault(); e.stopPropagation(); closeTab(id); }
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [openTab, closeTab]);

  const handleTsLogin = () => { if (tsStatus.authUrl) openTailscaleLogin(tsStatus.authUrl); };

  /** Pick a Wisp server: saved now, used by the next boot. */
  const handleSelectWisp = (idOrUrl: string) => {
    saveWispChoice(idOrUrl);
    setWispChoice(idOrUrl);
    setNetDown(null);
  };
  /** Reboot to apply a Wisp change: a fresh machine on the new server. */
  const handleRestartForWisp = () => {
    location.reload();
  };
  const handleTsLogout = async () => {
    setTsPopupOpen(false);
    setTsStatus({ state: "off" });
    tsStatusRef.current = { state: "off" };
    const worker = workerRef.current;
    const expire = worker
      ? () =>
          new Promise<void>((resolve, reject) => {
            const onDone = (e: MessageEvent) => {
              if (e.data?.type !== "tailscale-logout-done") return;
              worker.removeEventListener("message", onDone);
              e.data.ok ? resolve() : reject(new Error(e.data.message));
            };
            worker.addEventListener("message", onDone);
            worker.postMessage({ type: "tailscale-logout" });
          })
      : null;
    await tailscaleLogout(expire);
  };

  const onTitleMouseDown = useCallback((e: React.MouseEvent) => {
    if (winState !== "normal" || isMobile) return;
    dragRef.current = { active: true, ox: e.clientX - winPos.x, oy: e.clientY - winPos.y };
  }, [winState, isMobile, winPos]);

  useEffect(() => {
    const onMove = (e: MouseEvent) => {
      if (!dragRef.current.active) return;
      setWinPos({ x: Math.max(0, Math.min(window.innerWidth - 100, e.clientX - dragRef.current.ox)), y: Math.max(0, Math.min(window.innerHeight - 60, e.clientY - dragRef.current.oy)) });
    };
    const onUp = () => { dragRef.current.active = false; };
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
    return () => { window.removeEventListener("mousemove", onMove); window.removeEventListener("mouseup", onUp); };
  }, []);

  const handleMinimize = () => setWinState("minimized");
  const handleMaximize = () => setWinState((s) => (s === "maximized" ? "normal" : "maximized"));
  const handleTaskClick = () => {
    if (winState === "closed") {
      // Closed means destroyed: a fresh machine is a page reload.
      location.reload();
      return;
    }
    setWinState((s) => (s === "minimized" ? "maximized" : "minimized"));
  };

  const showWindow = winState !== "minimized" && winState !== "closed";
  const isMax = winState === "maximized" || isMobile;
  const taskActive = winState !== "closed" && winState !== "minimized";
  const windowFrame = isMax
    ? "inset-0 h-full w-full rounded-none shadow-none"
    : "h-[520px] w-[820px] rounded-win shadow-window-focus";
  const windowPos = isMax ? undefined : { top: winPos.y, left: winPos.x };

  return (
    <div id="app" className="bg-canvas text-ink">
      <div className="kde-wallpaper" />

      <div id="desktop">
        {/* The window stays mounted while minimized: unmounting it would tear
            down every xterm's DOM and lose the scrollback and the input path. */}
        <div
          role="dialog"
          aria-label="Terminal, Alpine Linux"
          aria-hidden={!showWindow}
          className={`animate-window-in absolute flex flex-col overflow-hidden bg-surface ${windowFrame} ${showWindow ? "" : "pointer-events-none invisible"}`}
          style={windowPos}
        >
          {/* Title bar: hairline seam, a lead glyph in a chip, one centered title. */}
          <div
            className="flex h-[30px] shrink-0 select-none items-center gap-2 border-b border-line pl-2.5 pr-1.5"
            onMouseDown={onTitleMouseDown}
            style={{ cursor: winState === "normal" && !isMobile ? "move" : "default" }}
          >
            <span className="flex h-[18px] w-[18px] items-center justify-center rounded-chip bg-accent-soft text-accent">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round" className="h-3 w-3"><path d="M8 8l3 3-3 3" /><path d="M12.5 14h3.5" /></svg>
            </span>
            <span className="flex-1 truncate text-center text-[12px] text-muted">Terminal — Alpine Linux</span>
            <div className="flex items-center gap-0.5">
              {!isMobile && (
                <button type="button" onClick={handleMinimize} aria-label="Minimize" title="Minimize"
                  className="u-focus flex h-[22px] w-[22px] items-center justify-center rounded-chip text-muted transition-colors duration-120 hover:bg-raised hover:text-ink [&_svg]:h-4 [&_svg]:w-4">
                  <MinGlyph />
                </button>
              )}
              {!isMobile && (
                <button type="button" onClick={handleMaximize} aria-label={winState === "maximized" ? "Restore" : "Maximize"} title={winState === "maximized" ? "Restore" : "Maximize"}
                  className="u-focus flex h-[22px] w-[22px] items-center justify-center rounded-chip text-muted transition-colors duration-120 hover:bg-raised hover:text-ink [&_svg]:h-4 [&_svg]:w-4">
                  {winState === "maximized" ? <RestoreGlyph /> : <MaxGlyph />}
                </button>
              )}
              <button type="button" onClick={destroyMachine} aria-label="Close, end the machine" title="Close and end the machine"
                className="u-focus flex h-[22px] w-[22px] items-center justify-center rounded-chip text-muted transition-colors duration-120 hover:bg-negative hover:text-accent-ink [&_svg]:h-4 [&_svg]:w-4">
                <CloseGlyph />
              </button>
            </div>
          </div>

          {/* Tabs: terminal 0 is the kernel console, the rest are shells on their own pty. */}
          <div className="flex h-9 shrink-0 items-stretch gap-0.5 overflow-x-auto border-b border-line bg-raised/40 px-1.5" role="tablist" aria-label="Terminals">
            {tabs.map((tab) => {
              const active = tab.id === activeId;
              return (
                <div
                  key={tab.id}
                  role="tab"
                  aria-selected={active}
                  tabIndex={active ? 0 : -1}
                  onClick={() => setActiveId(tab.id)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") { e.preventDefault(); setActiveId(tab.id); }
                  }}
                  className={`group relative flex min-w-0 max-w-[180px] cursor-pointer items-center gap-1.5 self-center rounded-control px-2.5 py-1 text-[12px] transition-colors duration-120 ${
                    active ? "bg-surface text-ink shadow-[0_1px_2px_rgba(0,0,0,0.06)]" : "text-muted hover:bg-surface/60 hover:text-ink"
                  }`}
                >
                  <span className="truncate">{tab.title}</span>
                  {tab.pending && <span className="h-1.5 w-1.5 shrink-0 animate-breathe rounded-full bg-accent" aria-label="starting" />}
                  {tab.error && <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-negative" aria-label="failed" />}
                  {tab.kind === "pty" && (
                    <button
                      type="button"
                      aria-label={`Close ${tab.title}`}
                      title="Close tab"
                      onClick={(e) => { e.stopPropagation(); closeTab(tab.id); }}
                      className="u-focus -mr-1 flex h-4 w-4 shrink-0 items-center justify-center rounded-chip text-subtle opacity-0 transition-colors duration-120 hover:bg-raised hover:text-ink focus-visible:opacity-100 group-hover:opacity-100"
                    >
                      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" className="h-2.5 w-2.5"><path d="M7 7l10 10M17 7L7 17" /></svg>
                    </button>
                  )}
                </div>
              );
            })}
            <button
              type="button"
              onClick={openTab}
              aria-label="New terminal tab"
              title="New terminal tab (Ctrl+T)"
              className="u-focus flex h-6 w-6 shrink-0 items-center justify-center self-center rounded-control text-muted transition-colors duration-120 hover:bg-surface hover:text-ink [&_svg]:h-3.5 [&_svg]:w-3.5"
            >
              <PlusGlyph />
            </button>
          </div>

          {netDown && (
            <div role="status" className="flex shrink-0 items-start gap-2 border-b border-line bg-warning/10 px-3 py-2 text-[12px] leading-relaxed text-ink">
              <svg viewBox="0 0 24 24" fill="none" stroke="var(--k-warning)" strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round" className="mt-0.5 h-4 w-4 shrink-0">
                <path d="M12 3.5L21.5 20h-19L12 3.5z" /><path d="M12 9.5v5" /><path d="M12 17.2v.3" />
              </svg>
              <div className="min-w-0 flex-1">
                <span className="font-medium">No guest network.</span>{" "}
                <span className="text-muted">{netDown}</span>
              </div>
              <button
                type="button"
                onClick={() => setNetDown(null)}
                aria-label="Dismiss network warning"
                className="u-focus -mr-1 flex h-5 w-5 shrink-0 items-center justify-center rounded-chip text-subtle transition-colors duration-120 hover:bg-raised hover:text-ink"
              >
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" className="h-3 w-3"><path d="M7 7l10 10M17 7L7 17" /></svg>
              </button>
            </div>
          )}

          <div className="relative min-h-0 flex-1 overflow-hidden bg-sunken">
            {tabs.map((tab) => (
              <TermPane key={tab.id} tab={tab} hidden={tab.id !== activeId} mount={mountTerm} />
            ))}
          </div>
        </div>
      </div>

      {/* Panel: solid raised plates, grouped by hairline dividers, no glass. */}
      <div className="relative z-[100] shrink-0 px-3 pb-3">
        <div className="mx-auto flex h-dock max-w-[1180px] items-center gap-1 rounded-panel border border-line bg-surface px-2 shadow-panel">
          <button type="button" aria-label="Applications" title="Applications"
            className="u-focus flex h-10 w-10 items-center justify-center rounded-control text-ink transition-colors duration-120 hover:bg-raised">
            <KickoffMark />
          </button>

          <span className="mx-1.5 h-6 w-px shrink-0 bg-line" aria-hidden="true" />

          <div className="flex min-w-0 flex-1 items-center gap-1">
            <button type="button" aria-label="Terminal" title="Terminal" aria-pressed={taskActive} onClick={handleTaskClick}
              className={`u-focus group relative flex h-10 items-center gap-2 rounded-control px-2.5 transition-colors duration-120 ${taskActive ? "bg-accent-soft text-ink" : "text-muted hover:bg-raised hover:text-ink"}`}>
              <span className="[&_svg]:h-[18px] [&_svg]:w-[18px]"><TerminalGlyph /></span>
              <span className="hidden max-w-[140px] truncate text-[12px] sm:inline">Alpine Linux</span>
              {taskActive && <span className="absolute -bottom-px left-2.5 right-2.5 h-[2px] rounded-full bg-accent" aria-hidden="true" />}
            </button>
            <button type="button" aria-label="New terminal tab" title="New terminal tab (Ctrl+T)" onClick={openTab}
              className="u-focus flex h-8 w-8 items-center justify-center rounded-control text-muted transition-colors duration-120 hover:bg-raised hover:text-ink [&_svg]:h-4 [&_svg]:w-4">
              <PlusGlyph />
            </button>
          </div>

          <span className="mx-1.5 h-6 w-px shrink-0 bg-line" aria-hidden="true" />

          <button type="button" onClick={() => setTsPopupOpen(!tsPopupOpen)} aria-label={`Network, Tailscale ${labelOf[tsStatus.state]}`} aria-expanded={tsPopupOpen} title={`Network — Tailscale ${labelOf[tsStatus.state]}`}
            className="u-focus relative flex h-10 w-10 items-center justify-center rounded-control text-ink transition-colors duration-120 hover:bg-raised">
            <NetworkGlyph tone={toneOf(tsStatus.state)} />
            {(tsStatus.state === "needs-login" || tsStatus.state === "needs-approval" || netDown) && <span className="absolute right-1.5 top-1.5 h-1.5 w-1.5 rounded-full bg-warning" aria-hidden="true" />}
          </button>

          <Clock />

          <button type="button" aria-label="Show desktop" title="Show desktop"
            className="u-focus hidden h-10 w-9 items-center justify-center rounded-control text-muted transition-colors duration-120 hover:bg-raised hover:text-ink md:flex">
            <PeekGlyph />
          </button>
        </div>
      </div>

      {tsPopupOpen && (
        <>
          <div className="fixed inset-0 z-[199] bg-canvas-deep/20" onClick={() => setTsPopupOpen(false)} aria-hidden="true" />
          <TailscalePopup
            ts={tsStatus}
            onLogin={handleTsLogin}
            onLogout={handleTsLogout}
            onClose={() => setTsPopupOpen(false)}
            wisp={wispChoice}
            bootedWisp={bootedWisp}
            onSelectWisp={handleSelectWisp}
            onRestart={handleRestartForWisp}
          />
        </>
      )}

      {phase !== "ready" && <BootScreen status={bootStatus} progress={phase === "error" ? 100 : bootProgress} logs={bootLogs} />}
    </div>
  );
}

/**
 * One terminal pane. Its xterm is created once and never remounted, so its
 * scrollback survives tab switches; hiding uses visibility (not display), so
 * the buffer keeps a measurable size and comes back where it was.
 */
function TermPane({ tab, hidden, mount }: { tab: Tab; hidden: boolean; mount: (tab: Tab, host: HTMLDivElement) => () => void }) {
  const hostRef = useRef<HTMLDivElement>(null);
  const mountRef = useRef(mount);
  useEffect(() => { mountRef.current = mount; }, [mount]);

  useEffect(() => {
    if (!hostRef.current) return;
    return mountRef.current(tab, hostRef.current);
    // A tab's identity never changes: mount its terminal once.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div
      ref={hostRef}
      id={`term-host-${tab.id}`}
      data-term-host=""
      className="absolute inset-0"
      style={{ padding: "10px 16px 12px", visibility: hidden ? "hidden" : "visible" }}
      aria-hidden={hidden}
    />
  );
}
