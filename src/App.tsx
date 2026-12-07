import { useEffect, useRef, useState } from "react";
import { Terminal } from "@xterm/xterm";
import { FitAddon } from "@xterm/addon-fit";
import "@xterm/xterm/css/xterm.css";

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

// ─── Clock component ───────────────────────────────────────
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
    <div className="kde-boot">
      <div className="kde-boot-logo">🐧</div>
      <div className="kde-boot-status">{status}</div>
      <div className="kde-boot-bar"><div className="kde-boot-bar-fill" style={{ width: `${progress}%` }} /></div>
      <div className="kde-boot-log">{logs.slice(-12).map((l, i) => <div key={i}>{l}</div>)}</div>
    </div>
  );
}

// ─── Strip ANSI escape codes for pattern matching ─────────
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

  const termRef = useRef<HTMLDivElement>(null);
  const workerRef = useRef<Worker | null>(null);
  const termInstanceRef = useRef<Terminal | null>(null);

  // Boot the kernel
  useEffect(() => {
    if (!termRef.current) return;

    // Create xterm terminal
    const term = new Terminal({
      fontFamily: "'JetBrains Mono', 'Cascadia Code', monospace",
      fontSize: 13,
      cursorBlink: true,
      theme: { background: "#141618", foreground: "#fcfcfc", cursor: "#3daee9" },
    });
    const fitAddon = new FitAddon();
    term.loadAddon(fitAddon);
    term.open(termRef.current);
    fitAddon.fit();
    termInstanceRef.current = term;

    const addLog = (line: string) => setBootLogs((prev) => [...prev, line]);

    // ── Accumulated output buffer for boot detection ──
    // kernel output arrives in chunks; "login:" may be split across messages
    // or surrounded by ANSI escape codes. We accumulate and strip ANSI.
    let outputBuf = "";
    let bootDone = false;

    const finishBoot = () => {
      if (bootDone) return;
      bootDone = true;
      setBootProgress(100);
      setBootStatus("Ready");
      setPhase("ready");
      addLog("✓ Boot complete — Alpine Linux is running");
    };

    // Create kernel worker
    const worker = new Worker(new URL("./worker/kernel-worker.ts", import.meta.url), { type: "module" });
    workerRef.current = worker;

    worker.addEventListener("message", (e: MessageEvent) => {
      const msg = e.data;
      switch (msg.type) {
        case "output": {
          const text = new TextDecoder().decode(msg.data);
          term.write(text);

          // Accumulate and strip ANSI for reliable pattern matching
          outputBuf += stripAnsi(text);
          // Keep only the last 4KB to avoid unbounded growth
          if (outputBuf.length > 4096) outputBuf = outputBuf.slice(-4096);

          // Update boot progress based on accumulated output
          if (outputBuf.includes("Welcome to Alpine")) {
            setBootProgress(80);
            setBootStatus("Starting services...");
          }
          // Detect login prompt — check accumulated buffer, not per-chunk
          // Alpine shows "localhost login:" or similar
          if (outputBuf.match(/login:\s*$/m) || outputBuf.includes("login:")) {
            finishBoot();
          }
          break;
        }
        case "ready":
          setBootProgress(60);
          setBootStatus("Booting Alpine Linux...");
          addLog("✓ Kernel ready, booting Alpine...");
          break;
        case "error":
          setPhase("error");
          setBootStatus(`Error: ${msg.message}`);
          addLog(`✗ ${msg.message}`);
          break;
      }
    });

    // Start boot
    setBootStatus("Loading unkernel...");
    setBootProgress(10);
    addLog("→ Loading unkernel WASM kernel...");
    addLog("→ Creating virtual disk (OPFS)...");
    addLog("→ Configuring Wisp network backend...");

    worker.postMessage({
      type: "boot",
      config: {
        distro: "/alpine.erofs",
        wispUrl: "wss://wisp.unkernel.dev",
        memoryMiB: 256,
      },
    });

    setBootProgress(30);
    addLog("→ Booting Alpine Linux 3.21...");

    // ── Timeout fallback: show desktop after 30s even if login: not detected ──
    // The kernel may boot successfully but output format may not match our patterns.
    // Better to show the terminal than keep the user stuck on boot screen.
    const bootTimeout = setTimeout(() => {
      if (!bootDone) {
        addLog("⚠ Boot detection timeout — showing terminal anyway");
        finishBoot();
      }
    }, 30000);

    // Terminal input → worker
    term.onData((data) => worker.postMessage({ type: "input", data: new TextEncoder().encode(data) }));

    // Resize handling
    const onResize = () => fitAddon.fit();
    window.addEventListener("resize", onResize);
    return () => {
      clearTimeout(bootTimeout);
      window.removeEventListener("resize", onResize);
      worker.terminate();
      term.dispose();
    };
  }, []);

  return (
    <div id="app">
      {/* Wallpaper */}
      <div className="kde-wallpaper" />

      {/* Desktop area */}
      <div id="desktop">
        {/* Terminal window */}
        <div
          className="wm-window"
          data-focused="true"
          data-maximized={maximized}
          style={maximized
            ? { top: 0, left: 0, right: 0, bottom: 0, width: "100%", height: "100%" }
            : { top: 40, left: 80, width: 720, height: 460 }}
        >
          {/* Breeze title bar */}
          <div className="kde-title">
            <button className="kde-wicon"><TerminalIcon /></button>
            <span className="kde-title-text">Terminal — Alpine Linux</span>
            <div className="kde-wbtns">
              <button className="kde-wbtn" onClick={() => setMaximized(false)} title="Minimize"><MinIcon /></button>
              <button className="kde-wbtn" onClick={() => setMaximized(!maximized)} title="Maximize"><MaxIcon /></button>
              <button className="kde-wbtn" data-kind="close" title="Close"><CloseIcon /></button>
            </div>
          </div>
          {/* Terminal body */}
          <div className="wm-body">
            <div ref={termRef} className="kde-terminal" />
          </div>
        </div>
      </div>

      {/* KDE Panel */}
      <div className="kde-panel-strip" data-floating="true">
        <div className="kde-panel">
          {/* Kickoff button */}
          <button className="kde-kickoff-btn" title="Applications">
            <KickoffIcon />
          </button>

          {/* Task manager */}
          <div className="kde-tasks">
            <button className="kde-task" data-state={phase === "ready" ? "focus" : "normal"} title="Terminal">
              <TerminalIcon />
            </button>
          </div>

          {/* Clock */}
          <Clock />

          {/* Peek at desktop */}
          <button className="kde-showdesktop" title="Peek at Desktop"><PeekIcon /></button>
        </div>
      </div>

      {/* Boot overlay */}
      {phase === "booting" && (
        <BootScreen status={bootStatus} progress={bootProgress} logs={bootLogs} />
      )}
      {phase === "error" && (
        <BootScreen status={bootStatus} progress={100} logs={bootLogs} />
      )}
    </div>
  );
}
