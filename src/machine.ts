import { createTailscaleConfig, handleTailscaleEvent, openTailscaleLogin, tailscaleLogout, type TailscaleStatus } from "./tailscale";
import { WISP_CHOICES, hasOwnWispServer, loadWispChoice, saveWispChoice, selectedWispUrl, wispServers } from "./network";

export type Theme = "light" | "dark";
export type Phase = "booting" | "ready" | "error";
export type WinState = "normal" | "maximized" | "minimized" | "closed";
export type Tab = {
  id: string;
  kind: "console" | "pty";
  title: string;
  pending: boolean;
  error?: string;
};

export const CONSOLE_ID = "console";

export const resolveTheme = (): Theme =>
  typeof window !== "undefined" && window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";

export const terminalTheme = (dark: boolean) => ({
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

const stripAnsi = (s: string): string => s.replace(/\x1b\[[0-9;]*[A-Za-z]/g, "");

let tabSeq = 0;
const newPtyId = () => `pty-${++tabSeq}`;

/**
 * The machine: one worker, its boot sequence, its terminal tabs, its
 * tailnet, and whether the guest has an internet path. The view components
 * read this and listen for "change"; every message the worker sends is turned
 * into an event here so no component touches the worker directly.
 *
 * Events:
 *   change            any observable state moved
 *   console-output    { text }        console (terminal 0) output
 *   pty-output        { id, text }    a pty tab's output
 *   pty-closed        { id }          a pty tab's shell ended
 *   tab-attached      { id }          a pty tab got its shell
 *   tab-error         { id, message } a pty could not start
 */
export class Machine extends EventTarget {
  private _phase: Phase = "booting";
  private _bootStatus = "Initializing";
  private _bootProgress = 0;
  private _bootLogs: string[] = [];
  private _winState: WinState = "maximized";
  private _theme: Theme = resolveTheme();
  private _tabs: Tab[] = [{ id: CONSOLE_ID, kind: "console", title: "Console", pending: false }];
  private _activeId = CONSOLE_ID;
  private _netDown: string | null = null;
  private _wispChoice = loadWispChoice() ?? WISP_CHOICES[0].id;
  private _bootedWisp = selectedWispUrl();
  private _tsStatus: TailscaleStatus = { state: "off" };
  private _settingsOpen = false;

  private worker: Worker | null = null;
  private attached = new Set<string>();
  private tsPoll: ReturnType<typeof setInterval> | null = null;
  private bootTimeout: ReturnType<typeof setTimeout> | null = null;
  private disposed = false;

  get phase() { return this._phase; }
  get bootStatus() { return this._bootStatus; }
  get bootProgress() { return this._bootProgress; }
  get bootLogs() { return this._bootLogs; }
  get winState() { return this._winState; }
  get theme() { return this._theme; }
  get tabs() { return this._tabs; }
  get activeId() { return this._activeId; }
  get netDown() { return this._netDown; }
  get wispChoice() { return this._wispChoice; }
  get bootedWisp() { return this._bootedWisp; }
  get tsStatus() { return this._tsStatus; }
  get settingsOpen() { return this._settingsOpen; }

  get showWindow() { return this._winState !== "minimized" && this._winState !== "closed"; }
  get taskActive() { return this._winState !== "closed" && this._winState !== "minimized"; }

  private changed() { this.dispatchEvent(new Event("change")); }
  private emit<T>(type: string, detail: T) { this.dispatchEvent(new CustomEvent(type, { detail })); }
  private log(line: string) { this._bootLogs = [...this._bootLogs, line]; this.changed(); }

  start(): void {
    if (this.worker || this.disposed) return;
    const worker = new Worker(new URL("./worker/kernel-worker.ts", import.meta.url), { type: "module" });
    this.worker = worker;
    let outputBuf = "";
    let bootDone = false;

    const finishBoot = () => {
      if (bootDone) return;
      bootDone = true;
      this._bootProgress = 100;
      this._bootStatus = "Ready";
      this._phase = "ready";
      this.log("Ready.");
    };

    worker.addEventListener("message", (e: MessageEvent) => {
      const msg = e.data;
      switch (msg.type) {
        case "output": {
          const text: string = msg.text;
          this.emit("console-output", { text });
          outputBuf += stripAnsi(text);
          if (outputBuf.length > 4096) outputBuf = outputBuf.slice(-4096);
          if (outputBuf.includes("Welcome to Alpine")) { this._bootProgress = 80; this._bootStatus = "Starting services"; this.changed(); }
          if (/[#$⇒]\s*$/.test(outputBuf)) finishBoot();
          break;
        }
        case "userspace": finishBoot(); break;
        case "ready": this._bootProgress = 60; this._bootStatus = "Booting Alpine Linux"; this.log("Booting Alpine Linux"); break;
        case "error":
          this._phase = "error";
          this._bootStatus = `Error: ${msg.message}`;
          this.log(`Error: ${msg.message}`);
          break;

        case "attached": {
          this._tabs = this._tabs.map((t) => (t.id === msg.id ? { ...t, pending: false } : t));
          this.emit("tab-attached", { id: msg.id as string });
          this.changed();
          break;
        }
        case "attach-error": {
          this.attached.delete(msg.id);
          const message = String(msg.message);
          this._tabs = this._tabs.map((t) => (t.id === msg.id ? { ...t, pending: false, error: message } : t));
          this.emit("tab-error", { id: msg.id as string, message });
          this.changed();
          break;
        }
        case "pty-output": this.emit("pty-output", { id: msg.id as string, text: msg.text as string }); break;
        case "pty-closed": this.emit("pty-closed", { id: msg.id as string }); break;

        case "tailscale": {
          this.setTsStatus(handleTailscaleEvent(msg.event, this._tsStatus));
          if (msg.event.type === "status" && msg.event.status?.state === "running") this.log("Tailscale connected");
          break;
        }
        case "tailscale-log": {
          const m = String(msg.message).replace(/^\[tailscale\]\s*/, "");
          this.log(`Tailscale: ${m}`);
          this.setTsStatus(this._tsStatus.state === "error" ? this._tsStatus : { ...this._tsStatus, error: this._tsStatus.error ?? m });
          break;
        }
        case "net-log": {
          const m = String(msg.message).replace(/^\[net\]\s*/, "");
          this.log(`Network: ${m}`);
          const cause = /wisp servers? .*unavailable/i.test(m);
          const symptom = /wisp server unavailable/i.test(m);
          if (!cause && !symptom) break;
          const prev = this._netDown;
          const explained = prev?.includes(" — ") ?? false;
          if (!cause && explained) break;
          if (cause) {
            this._netDown = hasOwnWispServer()
              ? m
              : `${m} — the public Wisp server only serves unkernel.dev and localhost, so this origin is refused. Build with VITE_WISP_URL set to a Wisp server that allows it.`;
          } else {
            this._netDown = prev ?? m;
          }
          this.changed();
          break;
        }
      }
    });

    this._bootStatus = "Loading kernel";
    this._bootProgress = 10;
    this.changed();
    const tsConfig = createTailscaleConfig({ hostname: "liteos" });
    const bootWisp = wispServers();
    this._bootedWisp = bootWisp[0];
    this.setTsStatus({ state: "loading" });
    worker.postMessage({ type: "boot", config: { distro: "/alpine.erofs", wispUrl: bootWisp, memoryMiB: 256, tailscale: tsConfig } });
    this._bootProgress = 30;
    this.changed();

    this.bootTimeout = setTimeout(() => { if (!bootDone) { this.log("Ready (timeout)"); finishBoot(); } }, 30000);
  }

  dispose(): void {
    this.disposed = true;
    if (this.bootTimeout) clearTimeout(this.bootTimeout);
    this.stopTsPoll();
    this.worker?.terminate();
    this.worker = null;
    this.attached.clear();
  }

  // ── terminals ─────────────────────────────────────────────
  get activeTab(): Tab | undefined { return this._tabs.find((t) => t.id === this._activeId); }

  selectTab(id: string): void {
    if (!this._tabs.some((t) => t.id === id) || this._activeId === id) return;
    this._activeId = id;
    this.changed();
  }

  openTab(): string {
    const id = newPtyId();
    this._tabs = [...this._tabs, { id, kind: "pty", title: `Terminal ${this._tabs.length}`, pending: true }];
    this._activeId = id;
    if (this._winState === "minimized" || this._winState === "closed") this._winState = "maximized";
    this.changed();
    return id;
  }

  closeTab(id: string): void {
    const tab = this._tabs.find((t) => t.id === id);
    if (!tab || tab.kind === "console") return;
    if (this.attached.delete(id)) this.worker?.postMessage({ type: "pty-close", id });
    const idx = this._tabs.findIndex((t) => t.id === id);
    const next = this._tabs.filter((t) => t.id !== id);
    if (this._activeId === id && next.length) this._activeId = next[Math.min(idx, next.length - 1)].id;
    this._tabs = next;
    this.changed();
  }

  ensurePty(id: string, cols: number, rows: number): void {
    if (this.attached.has(id)) return;
    if (!this.worker) return;
    this.attached.add(id);
    this.worker.postMessage({ type: "attach", id, cols, rows });
  }

  consoleInput(data: string): void {
    this.worker?.postMessage({ type: "input", data: new TextEncoder().encode(data) });
  }

  ptyInput(id: string, data: string): void {
    this.worker?.postMessage({ type: "pty-input", id, data });
  }

  ptyResize(id: string, cols: number, rows: number): void {
    this.worker?.postMessage({ type: "pty-resize", id, cols, rows });
  }

  // ── window ────────────────────────────────────────────────
  minimize(): void { this._winState = "minimized"; this.changed(); }
  toggleMaximize(): void {
    this._winState = this._winState === "maximized" ? "normal" : "maximized";
    this.changed();
  }
  toggleTask(): void {
    if (this._winState === "closed") { location.reload(); return; }
    this._winState = this._winState === "minimized" ? "maximized" : "minimized";
    this.changed();
  }
  closeMachine(): void {
    for (const tab of this._tabs) {
      if (tab.kind === "pty" && this.attached.has(tab.id)) this.worker?.postMessage({ type: "pty-close", id: tab.id });
    }
    this.attached.clear();
    this._tabs = [{ id: CONSOLE_ID, kind: "console", title: "Console", pending: false }];
    this._activeId = CONSOLE_ID;
    this._winState = "closed";
    this.changed();
  }

  // ── theme ─────────────────────────────────────────────────
  setTheme(t: Theme): void {
    if (this._theme === t) return;
    this._theme = t;
    this.changed();
  }

  // ── network ───────────────────────────────────────────────
  selectWisp(idOrUrl: string): void {
    saveWispChoice(idOrUrl);
    this._wispChoice = idOrUrl;
    this._netDown = null;
    this.changed();
  }
  restart(): void { location.reload(); }
  dismissNetDown(): void { this._netDown = null; this.changed(); }

  // ── settings panel ────────────────────────────────────────
  toggleSettings(): void { this._settingsOpen = !this._settingsOpen; this.changed(); }
  closeSettings(): void { if (this._settingsOpen) { this._settingsOpen = false; this.changed(); } }

  // ── tailscale ─────────────────────────────────────────────
  openTsLogin(): void {
    const url = this._tsStatus.authUrl;
    if (url) openTailscaleLogin(url);
  }

  async logoutTailscale(): Promise<void> {
    this._settingsOpen = false;
    this.setTsStatus({ state: "off" });
    const worker = this.worker;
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
  }

  private setTsStatus(next: TailscaleStatus): void {
    this._tsStatus = next;
    const waiting = next.state === "needs-login" || next.state === "needs-approval" || next.state === "starting" || next.state === "loading";
    if (waiting) this.startTsPoll();
    else this.stopTsPoll();
    this.changed();
  }

  private startTsPoll(): void {
    if (this.tsPoll) return;
    const poll = () => this.worker?.postMessage({ type: "tailscale-status" });
    poll();
    this.tsPoll = setInterval(poll, 1500);
  }

  private stopTsPoll(): void {
    if (!this.tsPoll) return;
    clearInterval(this.tsPoll);
    this.tsPoll = null;
  }
}
