import { useEffect, useRef, useState } from "react";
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

// ─── Breeze SVG icons ──────────────────────────────────────
const KickoffIcon = () => (
  <svg width="28" height="28" viewBox="0 0 32 32" fill="none">
    <rect x="3" y="3" width="12" height="12" rx="2" fill="#3daee9" />
    <rect x="17" y="3" width="12" height="12" rx="2" fill="#1d99f3" />
    <rect x="3" y="17" width="12" height="12" rx="2" fill="#27ae60" />
    <rect x="17" y="17" width="12" height="12" rx="2" fill="#da4453" />
  </svg>
);

const TerminalIcon = () => (
  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
    <rect x="2" y="3" width="20" height="18" rx="2" />
    <path d="M6 8l4 4-4 4" />
    <line x1="13" y1="16" x2="18" y2="16" />
  </svg>
);

const CloseIcon = () => (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round">
    <line x1="6" y1="6" x2="18" y2="18" /><line x1="18" y1="6" x2="6" y2="18" />
  </svg>
);
const MinIcon = () => (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round">
    <line x1="6" y1="12" x2="18" y2="12" />
  </svg>
);
const MaxIcon = () => (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round">
    <rect x="6" y="6" width="12" height="12" rx="1" />
  </svg>
);
const PeekIcon = () => (
  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round">
    <rect x="3" y="4" width="18" height="14" rx="1" /><line x1="3" y1="8" x2="21" y2="8" />
  </svg>
);

// ─── Tailscale icon (color changes by state) ──────────────
const TailscaleIcon = ({ state }: { state: TailscaleStatus["state"] }) => {
  const color =
    state === "running" ? "#27ae60" :
    state === "needs-login" ? "#f67400" :
    state === "error" ? "#da4453" :
    state === "starting" ? "#3daee9" :
    "#a1a9b1";
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none">
      <path d="M12 2L2 7v10l10 5 10-5V7L12 2z" stroke={color} strokeWidth="1.5" strokeLinejoin="round" />
      <circle cx="12" cy="12" r="3" fill={color} />
    </svg>
  );
};

// ─── Clock ─────────────────────────────────────────────────
function Clock() {
  const [now, setNow] = useState(new Date());
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(t);
  }, []);
  const time = now.toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit", hour12: false });
  const date = now.toLocaleDateString("en-US", { weekday: "short", day: "numeric", month: "short" });
  return (
    <button className="kde-clock" title={now.toString()}>
      <span className="kde-clock-time">{time}</span>
      <span className="kde-clock-date">{date}</span>
    </button>
  );
}

// ─── Boot overlay ──────────────────────────────────────────
function BootScreen({ status, progress, logs }: { status: string; progress: number; logs: string[] }) {
  return (
    <div className="kde-boot animate-fade-in">
      <div className="kde-boot-logo animate-pulse-slow">🐧</div>
      <div className="kde-boot-status">{status}</div>
      <div className="kde-boot-bar"><div className="kde-boot-bar-fill animate-shimmer" style={{ width: `${progress}%` }} /></div>
      <div className="kde-boot-log">{logs.slice(-4).map((l, i) => <div key={i}>{l}</div>)}</div>
    </div>
  );
}

// ─── Tailscale popup ───────────────────────────────────────
function TailscalePopup({ ts, onLogin, onLogout, onClose }: {
  ts: TailscaleStatus; onLogin: () => void; onLogout: () => void; onClose: () => void;
}) {
  return (
    <div className={`kde-ts-popup animate-slide-up${typeof window !== "undefined" && window.innerWidth <= 768 ? " kde-ts-popup-mobile" : ""}`} onClick={(e) => e.stopPropagation()}>
      <div className="kde-ts-header">
        <span>Tailscale</span>
        <button onClick={onClose}>✕</button>
      </div>
      <div className="kde-ts-body">
        {ts.state === "off" && <p>Tailscale is not enabled.</p>}
        {ts.state === "loading" && <p>Starting Tailscale…</p>}
        {ts.state === "needs-login" && (
          <>
            <p>Log in to add this device to your tailnet.</p>
            <button className="kde-ts-login-btn transition-transform duration-150 hover:scale-105 active:scale-95" onClick={onLogin}>🔑 Log in with Tailscale</button>
            <p className="kde-ts-hint">Opens OAuth in a new tab.</p>
          </>
        )}
        {ts.state === "starting" && <p>Connecting to tailnet…</p>}
        {ts.state === "running" && (
          <>
            <p className="kde-ts-ok">✓ Connected{ts.name ? ` as ${ts.name}` : ""}</p>
            {ts.address && <p className="kde-ts-addr">{ts.address}</p>}
            {ts.onlinePeers && ts.onlinePeers > 0 && <p>{ts.onlinePeers} peer(s) online</p>}
            <button className="kde-ts-logout-btn transition-colors duration-150" onClick={onLogout}>Log out</button>
          </>
        )}
        {ts.state === "error" && <p className="kde-ts-err">✗ {ts.error || "Error"}</p>}
        {ts.state === "stopped" && <p>Tailscale is stopped.</p>}
      </div>
    </div>
  );
}

// ─── ANSI strip ────────────────────────────────────────────
function stripAnsi(s: string): string {
  return s.replace(/\x1b\[[0-9;]*[A-Za-z]/g, "");
}

// ─── Main App ──────────────────────────────────────────────
type Phase = "booting" | "ready" | "error";

export function App() {
  const [phase, setPhase] = useState<Phase>("booting");
  const [bootStatus, setBootStatus] = useState("Initializing...");
  const [bootProgress, setBootProgress] = useState(0);
  const [bootLogs, setBootLogs] = useState<string[]>([]);
  const [maximized, setMaximized] = useState(true);
  const [isMobile, setIsMobile] = useState(typeof window !== "undefined" && window.innerWidth <= 768);
  const [tsStatus, setTsStatus] = useState<TailscaleStatus>({ state: "off" });
  const [tsPopupOpen, setTsPopupOpen] = useState(false);
  const tsStatusRef = useRef<TailscaleStatus>({ state: "off" });
  const termRef = useRef<HTMLDivElement>(null);
  const workerRef = useRef<Worker | null>(null);

  useEffect(() => {
    if (!termRef.current) return;
    const term = new Terminal({
      fontFamily: "'JetBrains Mono', 'Cascadia Code', monospace",
      fontSize: 13, cursorBlink: true,
      theme: { background: "#141618", foreground: "#fcfcfc", cursor: "#3daee9" },
    });
    const fitAddon = new FitAddon();
    term.loadAddon(fitAddon);
    term.open(termRef.current);
    fitAddon.fit();

    const addLog = (line: string) => setBootLogs((prev) => [...prev, line]);
    let outputBuf = "";
    let bootDone = false;
    const finishBoot = () => {
      if (bootDone) return;
      bootDone = true;
      setBootProgress(100); setBootStatus("Ready"); setPhase("ready");
      addLog("Ready.");
    };

    const worker = new Worker(new URL("./worker/kernel-worker.ts", import.meta.url), { type: "module" });
    workerRef.current = worker;

    worker.addEventListener("message", (e: MessageEvent) => {
      const msg = e.data;
      switch (msg.type) {
        case "output": {
          const text = new TextDecoder().decode(msg.data);
          term.write(text);
          outputBuf += stripAnsi(text);
          if (outputBuf.length > 4096) outputBuf = outputBuf.slice(-4096);
          if (outputBuf.includes("Welcome to Alpine")) { setBootProgress(80); setBootStatus("Starting services..."); }
          if (outputBuf.match(/login:\s*$/m) || outputBuf.includes("login:")) finishBoot();
          break;
        }
        case "ready":
          setBootProgress(60); setBootStatus("Booting Alpine Linux...");
          addLog("Booting Alpine Linux...");
          break;
        case "error":
          setPhase("error"); setBootStatus(`Error: ${msg.message}`);
          addLog(`Error: ${msg.message}`);
          break;
        case "tailscale": {
          const ns = handleTailscaleEvent(msg.event, tsStatusRef.current);
          tsStatusRef.current = ns;
          setTsStatus(ns);
          if (msg.event.type === "status" && msg.event.status?.status === "Running") addLog("Tailscale connected.");
          break;
        }
      }
    });

    setBootStatus("Loading kernel..."); setBootProgress(10);

    const tsConfig = createTailscaleConfig({ hostname: "liteos" });
    worker.postMessage({
      type: "boot",
      config: { distro: "/alpine.erofs", wispUrl: "wss://wisp.unkernel.dev:6680/", memoryMiB: 256, tailscale: tsConfig },
    });
    setBootProgress(30); setTsStatus({ state: "loading" });

    const bootTimeout = setTimeout(() => { if (!bootDone) { addLog("Ready (timeout)."); finishBoot(); } }, 30000);
    term.onData((data) => worker.postMessage({ type: "input", data: new TextEncoder().encode(data) }));
    const onResize = () => fitAddon.fit();
    window.addEventListener("resize", onResize);
    return () => { clearTimeout(bootTimeout); window.removeEventListener("resize", onResize); worker.terminate(); term.dispose(); };
  }, []);

  // Mobile detection on resize
  useEffect(() => {
    const checkMobile = () => setIsMobile(window.innerWidth <= 768);
    window.addEventListener("resize", checkMobile);
    return () => window.removeEventListener("resize", checkMobile);
  }, []);

  const handleTsLogin = () => { if (tsStatus.authUrl) openTailscaleLogin(tsStatus.authUrl); };
  const handleTsLogout = () => {
    tailscaleLogout();
    workerRef.current?.postMessage({ type: "tailscale-logout" });
    setTsStatus({ state: "off" }); setTsPopupOpen(false);
  };

  const tsTooltip = {
    off: "Tailscale: off", loading: "Tailscale: starting…", "needs-login": "Tailscale: needs login",
    starting: "Tailscale: connecting…", running: `Tailscale: connected${tsStatus.address ? ` (${tsStatus.address})` : ""}`,
    stopped: "Tailscale: stopped", error: "Tailscale: error",
  }[tsStatus.state];

  return (
    <div id="app">
      <div className="kde-wallpaper" />
      <div id="desktop">
        <div className="wm-window transition-all duration-200 ease-out" data-focused="true" data-maximized={maximized || isMobile}
          style={(maximized || isMobile) ? { top: 0, left: 0, right: 0, bottom: 0, width: "100%", height: "100%" } : { top: 40, left: 80, width: 720, height: 460 }}>
          <div className="kde-title">
            <button className="kde-wicon"><TerminalIcon /></button>
            <span className="kde-title-text">Terminal — Alpine Linux</span>
            <div className="kde-wbtns">
              {!isMobile && <button className="kde-wbtn" onClick={() => setMaximized(false)} title="Minimize"><MinIcon /></button>}
              {!isMobile && <button className="kde-wbtn" onClick={() => setMaximized(!maximized)} title="Maximize"><MaxIcon /></button>}
              <button className="kde-wbtn" data-kind="close" title="Close"><CloseIcon /></button>
            </div>
          </div>
          <div className="wm-body"><div ref={termRef} className="kde-terminal" /></div>
        </div>
      </div>

      <div className="kde-panel-strip" data-floating="true">
        <div className="kde-panel transition-all duration-300">
          <button className="kde-kickoff-btn transition-transform duration-150 hover:scale-110" title="Applications"><KickoffIcon /></button>
          <div className="kde-tasks">
            <button className="kde-task transition-colors duration-150" data-state={phase === "ready" ? "focus" : "normal"} title="Terminal"><TerminalIcon /></button>
          </div>
          <button className="kde-tray-btn transition-colors duration-150" title={tsTooltip} onClick={() => setTsPopupOpen(!tsPopupOpen)}>
            <TailscaleIcon state={tsStatus.state} />
            {tsStatus.state === "needs-login" && <span className="kde-ts-badge" />}
          </button>
          <Clock />
          <button className="kde-showdesktop" title="Peek at Desktop"><PeekIcon /></button>
        </div>
      </div>

      {tsPopupOpen && (
        <>
          <div className="kde-ts-overlay" onClick={() => setTsPopupOpen(false)} />
          <TailscalePopup ts={tsStatus} onLogin={handleTsLogin} onLogout={handleTsLogout} onClose={() => setTsPopupOpen(false)} />
        </>
      )}

      {phase === "booting" && <BootScreen status={bootStatus} progress={bootProgress} logs={bootLogs} />}
      {phase === "error" && <BootScreen status={bootStatus} progress={100} logs={bootLogs} />}
    </div>
  );
}
