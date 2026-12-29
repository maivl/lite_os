import type { TerminalThemeColors } from "@wterm/core";
import { createTailscaleConfig, handleTailscaleEvent, openTailscaleLogin, setTailscaleEnabled, tailscaleLogout, wantsTailscale, type TailscaleStatus } from "./tailscale";
import { WISP_CHOICES, hasOwnWispServer, loadWispChoice, saveWispChoice, selectedWispUrl, wispServers } from "./network";
import { loadGitSettings, noteFilename, noteToMarkdown, parseNoteMarkdown, saveGitSettings, stickerMeta, type GitSettings, type NoteMeta } from "./git-settings";
import {
  gridLayout,
  relayoutStacked,
  ringSpot,
  stackLayout,
  unstackPosition,
} from "./sticker-layout";
import {
  NOTE_COLORS,
  NOTE_DEFAULT_H,
  NOTE_DEFAULT_W,
  NOTE_MAX_H,
  NOTE_MAX_W,
  NOTE_MIN_H,
  NOTE_MIN_W,
  createNote,
  loadStickers,
  nextOrder,
  nextZ,
  normalizeNote,
  reorderStickers,
  saveStickers,
  type NoteColor,
  type NoteOrderOp,
  type Sticker,
} from "./stickers";
import {
  FILES_ROOT,
  base64ToBytes,
  joinPath,
  listCommand,
  parentPath,
  parseListing,
  safeName,
  shq,
  uniqueName,
  type FileEntry,
} from "./files";

export type Theme = "light" | "dark";
export type Phase = "booting" | "ready" | "error";
export type WinState = "normal" | "maximized" | "minimized" | "closed";

export interface ExecReply {
  stdout: string;
  stderr: string;
  exitCode: number | null;
}
export type Tab = {
  id: string;
  kind: "console" | "pty";
  title: string;
  pending: boolean;
  error?: string;
};

export const CONSOLE_ID = "console";

/** One file being written into the guest, shown as a row in the Files window. */
export interface UploadJob {
  id: string;
  name: string;
  /** Directory it is being written into, absolute in the guest. */
  dir: string;
  total: number;
  done: number;
  status: "uploading" | "done" | "error";
  error?: string;
}

export const resolveTheme = (): Theme =>
  typeof window !== "undefined" && window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";

const hex = (s: string): number => parseInt(s.slice(1), 16);

export const terminalTheme = (dark: boolean): TerminalThemeColors => ({
  foreground: hex(dark ? "#e8e8e8" : "#1a1a1a"),
  background: hex(dark ? "#141414" : "#ffffff"),
  cursor: hex(dark ? "#7aa7f0" : "#2b6fd4"),
  palette: [
    hex(dark ? "#565a5e" : "#1a1a1a"),   // 0 black
    hex(dark ? "#e08a94" : "#b3261e"),   // 1 red
    hex(dark ? "#8fc6a0" : "#1f6d3a"),   // 2 green
    hex(dark ? "#d8b06a" : "#7a5200"),   // 3 yellow
    hex(dark ? "#8fb6e8" : "#1d5bab"),   // 4 blue
    hex(dark ? "#c9a2d0" : "#7b2f8a"),   // 5 magenta
    hex(dark ? "#8ec7c7" : "#146b6b"),   // 6 cyan
    hex(dark ? "#d2d2d2" : "#e8e8e8"),   // 7 white
    hex(dark ? "#82868a" : "#6b6f75"),   // 8 bright black
    hex(dark ? "#efa5ad" : "#c9403a"),   // 9 bright red
    hex(dark ? "#a9dab8" : "#2f8a4f"),   // 10 bright green
    hex(dark ? "#ecd08f" : "#9a6a00"),   // 11 bright yellow
    hex(dark ? "#aacbf2" : "#2b6fd4"),   // 12 bright blue
    hex(dark ? "#ddbde3" : "#9a41a8"),   // 13 bright magenta
    hex(dark ? "#aadcdc" : "#1c8a8a"),   // 14 bright cyan
    hex(dark ? "#f5f5f5" : "#ffffff"),   // 15 bright white
  ],
});

const stripAnsi = (s: string): string => s.replace(/\x1b\[[0-9;]*[A-Za-z]/g, "");

/** Value-wise equality, independent of key order or absent optional fields. */
const sameSticker = (a: Sticker, b: Sticker): boolean =>
  (Object.keys(a) as (keyof Sticker)[]).every((k) => a[k] === b[k]);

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
  private _winState: WinState = "minimized";
  /** What "show desktop" hid, so a second press can put it back. */
  private _peekSaved: { win: WinState; files: boolean } | null = null;
  private _theme: Theme = resolveTheme();
  private _tabs: Tab[] = [{ id: CONSOLE_ID, kind: "console", title: "Console", pending: false }];
  private _activeId = CONSOLE_ID;
  private _netDown: string | null = null;
  private _wispChoice = loadWispChoice() ?? WISP_CHOICES[0].id;
  private _bootedWisp = selectedWispUrl();
  private _tsStatus: TailscaleStatus = { state: "off" };
  private _settingsOpen = false;
  private _stickers: Sticker[] = loadStickers();
  private _editingId: string | null = null;
  private _git: GitSettings = loadGitSettings();
  private _gitBusy = false;
  private _gitLog: string[] = [];
  private _noteGitOpen = false;
  private _filesOpen = false;
  private _filesPath = FILES_ROOT;
  private _filesEntries: FileEntry[] = [];
  private _filesBusy = false;
  private _filesError: string | null = null;
  private _filesSelected = new Set<string>();
  private _filesDropping = false;
  private _filesUploads: UploadJob[] = [];
  /** Open markdown viewer: which guest file is on screen, and its text. */
  private _viewer: { path: string; name: string; text: string; loading: boolean; error: string | null } | null = null;
  private viewerReq = 0;
  /** A command to feed a freshly opened tab once its shell attaches. */
  private _pendingRun = new Map<string, string>();
  /** Fallback timer per queued run, so a silent shell still gets its command. */
  private _pendingRunTimer = new Map<string, ReturnType<typeof setTimeout>>();
  private filesReq = 0;
  private gitWatch: ReturnType<typeof setInterval> | null = null;
  /** Last seen repo signature; a change here means someone edited a .md file. */
  private gitSignature = "";
  /** The front-matter metadata as of the last write/pull, per note id. */
  private gitMeta = new Map<string, NoteMeta>();
  private worker: Worker | null = null;
  private attached = new Set<string>();
  private execPending = new Map<string, { resolve: (r: ExecReply) => void; reject: (e: Error) => void; timer?: ReturnType<typeof setTimeout> }>();
  private execSeq = 0;
  private tsPoll: ReturnType<typeof setInterval> | null = null;
  private bootTimeout: ReturnType<typeof setTimeout> | null = null;
  private bootTicker: ReturnType<typeof setInterval> | null = null;
  /** Progress won't creep past this until the next boot stage raises it. */
  private bootCeil = 0;
  private disposed = false;
  private flushOnHide = () => { this.worker?.postMessage({ type: "sync" }); };
  private onVisibilityHidden = () => {
    if (document.visibilityState === "hidden") this.flushOnHide();
  };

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
  get stickers() { return this._stickers; }
  get editingId() { return this._editingId; }
  get git() { return this._git; }
  get gitBusy() { return this._gitBusy; }
  get gitLog() { return this._gitLog; }
  get noteGitOpen() { return this._noteGitOpen; }
  /** True while the repo watcher is running (autoSync on, repo configured). */
  get gitWatching() { return this.gitWatch !== null; }

  get filesOpen() { return this._filesOpen; }
  get filesPath() { return this._filesPath; }
  get filesEntries() { return this._filesEntries; }
  get filesBusy() { return this._filesBusy; }
  get filesError() { return this._filesError; }
  get filesSelected() { return this._filesSelected; }
  get filesDropping() { return this._filesDropping; }
  get filesUploads() { return this._filesUploads; }

  get viewer() { return this._viewer; }
  /** Notes that are off the desk, oldest first. */
  get archivedNotes() { return this._stickers.filter((s) => s.archived).sort((a, b) => (a.order ?? 0) - (b.order ?? 0)); }
  /** Notes currently on the desk, in creation order. */
  get deskNotes() { return this._stickers.filter((s) => !s.archived); }

  get showWindow() { return this._winState !== "minimized" && this._winState !== "closed"; }
  get taskActive() { return this._winState !== "closed" && this._winState !== "minimized"; }
  /** True while the desk is bare and a second "show desktop" would restore it. */
  get desktopPeeked() { return this._peekSaved !== null; }

  private changed() { this.dispatchEvent(new Event("change")); }
  private emit<T>(type: string, detail: T) { this.dispatchEvent(new CustomEvent(type, { detail })); }
  private log(line: string) { this._bootLogs = [...this._bootLogs, line]; this.changed(); }

  /**
   * Creep the progress toward the stage's ceiling so the bar advances
   * continuously while a slow step (WASM load, kernel boot) is in flight,
   * instead of jumping one milestone to the next.
   */
  private tickBoot(): void {
    if (this._phase !== "booting") { this.stopBootTicker(); return; }
    if (this._bootProgress >= this.bootCeil) return;
    const step = Math.max(0.6, (this.bootCeil - this._bootProgress) * 0.12);
    this._bootProgress = Math.min(this.bootCeil, this._bootProgress + step);
    this.changed();
  }
  private startBootTicker(): void {
    if (this.bootTicker) return;
    this.bootTicker = setInterval(() => this.tickBoot(), 160);
  }
  private stopBootTicker(): void {
    if (!this.bootTicker) return;
    clearInterval(this.bootTicker);
    this.bootTicker = null;
  }

  /**
   * Drive progress from the SDK's real boot stages: download fills by bytes,
   * then compile → memory → instantiate → start raise the ceiling the ticker
   * eases toward.
   */
  private onBootProgress(p: { stage?: string; what?: string; loaded?: number; total?: number }): void {
    const ceil = (v: number) => { this.bootCeil = Math.max(this.bootCeil, v); };
    switch (p.stage) {
      case "download": {
        this._bootStatus = p.what === "kernel" ? "Downloading kernel" : "Loading files";
        if (p.total && p.total > 0) {
          const frac = Math.min(1, (p.loaded ?? 0) / p.total);
          this._bootProgress = Math.max(this._bootProgress, 8 + frac * 40);
          this.bootCeil = Math.max(this.bootCeil, this._bootProgress);
        } else {
          ceil(48);
        }
        break;
      }
      case "compile":
        this._bootStatus = "Compiling kernel";
        ceil(66);
        break;
      case "compiled":
        ceil(70);
        break;
      case "memory":
        this._bootStatus = "Allocating memory";
        ceil(78);
        break;
      case "instantiate":
        this._bootStatus = "Instantiating kernel";
        ceil(85);
        break;
      case "start":
        this._bootStatus = "Booting Alpine Linux";
        ceil(92);
        break;
    }
    this.changed();
  }

  start(): void {
    if (this.worker || this.disposed) return;
    const worker = new Worker(new URL("./worker/kernel-worker.ts", import.meta.url), { type: "module" });
    this.worker = worker;
    window.addEventListener("pagehide", this.flushOnHide);
    document.addEventListener("visibilitychange", this.onVisibilityHidden);
    let outputBuf = "";
    let bootDone = false;

    const finishBoot = () => {
      if (bootDone) return;
      bootDone = true;
      this.stopBootTicker();
      const reveal = () => {
        this._bootProgress = 100;
        this._bootStatus = "Ready";
        this._phase = "ready";
        this.log("Ready.");
        this.syncGitWatch();
      };
      // A boot that beats the progress ceiling would otherwise cut the bar off
      // mid-way; fill the last stretch over a few frames before revealing the desk.
      const remaining = 100 - this._bootProgress;
      if (remaining <= 1) { reveal(); return; }
      let steps = 0;
      const ramp = () => {
        if (this.disposed) return;
        steps++;
        this._bootProgress = Math.min(100, this._bootProgress + remaining / 6);
        this.changed();
        if (steps >= 6) reveal();
        else setTimeout(ramp, 30);
      };
      ramp();
    };

    worker.addEventListener("message", (e: MessageEvent) => {
      const msg = e.data;
      switch (msg.type) {
        case "output": {
          const text: string = msg.text;
          this.emit("console-output", { text });
          outputBuf += stripAnsi(text);
          if (outputBuf.length > 4096) outputBuf = outputBuf.slice(-4096);
          if (outputBuf.includes("Welcome to Alpine")) { this.bootCeil = 99; this._bootStatus = "Starting services"; this.changed(); }
          if (/[#$⇒]\s*$/.test(outputBuf)) finishBoot();
          break;
        }
        case "userspace": finishBoot(); break;
        case "ready": this.bootCeil = 97; this._bootStatus = "Booting Alpine Linux"; this.log("Booting Alpine Linux"); break;
        case "boot-progress": {
          this.onBootProgress(msg.progress as { stage?: string; what?: string; loaded?: number; total?: number });
          break;
        }
        case "error":
          this._phase = "error";
          this.stopBootTicker();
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
          this.clearPendingRun(msg.id as string);
          const message = String(msg.message);
          this._tabs = this._tabs.map((t) => (t.id === msg.id ? { ...t, pending: false, error: message } : t));
          this.emit("tab-error", { id: msg.id as string, message });
          this.changed();
          break;
        }
        case "pty-output": {
          const text = msg.text as string;
          this.emit("pty-output", { id: msg.id as string, text });
          // A queued "run this file" goes in once the tab has printed anything:
          // that first byte means the pty is alive and reading. Writing at
          // attach time races the login shell and the first bytes are eaten.
          if (this._pendingRun.has(msg.id as string)) this.sendPendingRun(msg.id as string);
          break;
        }
        case "pty-closed": {
          this.clearPendingRun(msg.id as string);
          this.emit("pty-closed", { id: msg.id as string });
          break;
        }

        case "exec-result": {
          const pending = this.execPending.get(msg.id as string);
          if (pending) {
            this.execPending.delete(msg.id as string);
            if (pending.timer) clearTimeout(pending.timer);
            if (msg.ok) pending.resolve(msg.result as ExecReply);
            else pending.reject(new Error(String(msg.message)));
          }
          break;
        }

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
    this._bootProgress = 8;
    this.bootCeil = 36;
    this.startBootTicker();
    this.changed();
    const withTailscale = wantsTailscale();
    const bootWisp = wispServers();
    this._bootedWisp = bootWisp[0];
    this.setTsStatus(withTailscale ? { state: "loading" } : { state: "off" });
    worker.postMessage({
      type: "boot",
      config: {
        distro: "/alpine.erofs",
        wispUrl: bootWisp,
        memoryMiB: 256,
        tailscale: withTailscale ? createTailscaleConfig({ hostname: "liteos" }) : undefined,
      },
    });
    this.bootCeil = 42;

    this.bootTimeout = setTimeout(() => { if (!bootDone) { this.log("Ready (timeout)"); finishBoot(); } }, 30000);
  }

  dispose(): void {
    this.disposed = true;
    window.removeEventListener("pagehide", this.flushOnHide);
    document.removeEventListener("visibilitychange", this.onVisibilityHidden);
    this.stopBootTicker();
    if (this.bootTimeout) clearTimeout(this.bootTimeout);
    if (this.gitWatch) { clearInterval(this.gitWatch); this.gitWatch = null; }
    this.stopTsPoll();
    // Reject all pending exec promises so callers don't hang forever.
    for (const [, entry] of this.execPending) {
      if (entry.timer) clearTimeout(entry.timer);
      entry.reject(new Error("disposed"));
    }
    this.execPending.clear();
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
    this._peekSaved = null;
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

  consoleResize(cols: number, rows: number): void {
    this.worker?.postMessage({ type: "resize", cols, rows });
  }

  ptyInput(id: string, data: string): void {
    this.worker?.postMessage({ type: "pty-input", id, data });
  }

  ptyResize(id: string, cols: number, rows: number): void {
    this.worker?.postMessage({ type: "pty-resize", id, cols, rows });
  }

  /** Run a shell command in the guest; resolves with its output and exit code. */
  exec(command: string, opts?: { cwd?: string; input?: string | Uint8Array; timeout?: number }): Promise<ExecReply> {
    if (!this.worker) return Promise.reject(new Error("VM not running"));
    const id = `exec-${++this.execSeq}`;
    return new Promise<ExecReply>((resolve, reject) => {
      const entry: { resolve: (r: ExecReply) => void; reject: (e: Error) => void; timer?: ReturnType<typeof setTimeout> } = { resolve, reject };
      this.execPending.set(id, entry);
      this.worker!.postMessage({ type: "exec", id, command, ...opts });
      if (opts?.timeout) {
        entry.timer = setTimeout(() => {
          if (this.execPending.delete(id)) reject(new Error("exec timed out"));
        }, opts.timeout + 2000);
      }
    });
  }

  // ── window ────────────────────────────────────────────────
  minimize(): void { this._winState = "minimized"; this.changed(); }
  toggleMaximize(): void {
    this._winState = this._winState === "maximized" ? "normal" : "maximized";
    this.changed();
  }
  toggleTask(): void {
    this._peekSaved = null;
    // Closed is just a hidden window: the machine keeps running, so reopening
    // shows the same sessions instead of reloading the page to get a new VM.
    const away = this._winState === "minimized" || this._winState === "closed";
    this._winState = away ? "maximized" : "minimized";
    this.changed();
  }
  /**
   * Show the bare desk: hide the terminal and the file window, remembering what
   * was up so the same button brings it all back. Only the parts that were
   * visible are restored — a closed terminal stays closed.
   */
  showDesktop(): void {
    if (this._peekSaved) {
      this._winState = this._peekSaved.win;
      this._filesOpen = this._peekSaved.files;
      this._peekSaved = null;
      this.changed();
      return;
    }
    const win = this._winState;
    const files = this._filesOpen;
    if (win === "minimized" || win === "closed") {
      if (!files) return;
    }
    this._peekSaved = { win, files };
    if (win !== "closed") this._winState = "minimized";
    this._filesOpen = false;
    this.changed();
  }
  /**
   * Close the window without ending the machine: the VM, its console and every
   * pty stay alive, so the dock button brings the same session back. Ending the
   * machine for real is the explicit "Restart session" action.
   */
  closeMachine(): void {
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
  toggleSettings(): void {
    this._settingsOpen = !this._settingsOpen;
    this.changed();
  }
  closeSettings(): void { if (this._settingsOpen) { this._settingsOpen = false; this.changed(); } }

  // ── stickers ──────────────────────────────────────────────
  private commitStickers(next: Sticker[]): void {
    this._stickers = next;
    saveStickers(next);
    this.changed();
  }

  /** Update a single sticker by id with a partial patch. */
  private patchSticker(id: string, patch: Partial<Sticker>): void {
    this.commitStickers(this._stickers.map((s) => (s.id === id ? { ...s, ...patch } : s)));
  }

  /** Read the desktop dimensions once; all layout methods share this. */
  private deskSize(): { w: number; h: number } {
    const desk = document.getElementById("desktop");
    return {
      w: desk?.clientWidth ?? window.innerWidth,
      h: desk?.clientHeight ?? Math.max(320, window.innerHeight - 60),
    };
  }



  addNote(color: NoteColor, x: number, y: number): string {
    const note = createNote(color, x, y, nextZ(this._stickers), nextOrder(this._stickers));
    this.commitStickers([...this._stickers, note]);
    return note.id;
  }

  /**
   * Drop a new note, cycling through paper colours. Without a spot it lands on
   * a golden-angle ring so successive drops spread out; the desktop menu passes
   * the right-click point so the note opens under the cursor.
   */
  newNote(at?: { x: number; y: number }): string {
    const n = this._stickers.length;
    const color = NOTE_COLORS[n % NOTE_COLORS.length].id;
    let x: number;
    let y: number;
    if (at) {
      x = at.x;
      y = at.y;
    } else {
      const spot = ringSpot(n);
      x = spot.x;
      y = spot.y;
    }
    const id = this.addNote(color, x, y);
    this.editSticker(id);
    return id;
  }

  moveSticker(id: string, x: number, y: number): void {
    // Dragging a card out of the pile makes it a loose note again.
    this.patchSticker(id, { x, y, stacked: false });
  }

  updateNote(id: string, patch: Partial<Pick<Sticker, "text" | "color" | "ink">>): void {
    this.commitStickers(this._stickers.map((s) => (s.id === id ? { ...s, ...patch } : s)));
  }

  resizeSticker(id: string, w: number, h: number): void {
    const cw = Math.min(NOTE_MAX_W, Math.max(NOTE_MIN_W, w));
    const ch = Math.min(NOTE_MAX_H, Math.max(NOTE_MIN_H, h));
    this.patchSticker(id, { w: cw, h: ch });
  }

  togglePin(id: string): void {
    const ps = this._stickers.find((x) => x.id === id);
    if (ps) this.patchSticker(id, { pinned: !ps.pinned });
  }

  toggleOnTop(id: string): void {
    const ps = this._stickers.find((x) => x.id === id);
    if (ps) this.patchSticker(id, { onTop: !ps.onTop });
  }

  removeSticker(id: string): void {
    if (this._editingId === id) this._editingId = null;
    this.commitStickers(this._stickers.filter((s) => s.id !== id));
    // A deleted note should not leave an orphan file in the repo.
    if (this._git.repoPath.trim()) {
      this.gitRemoveNote(id).catch((e) => this.gitLogLine(`Error: ${(e as Error).message}`));
    }
  }

  /**
   * Take a note off the desk without deleting it. The .md file is left alone,
   * so an archived note reappears with its content when restored.
   */
  archiveSticker(id: string): void {
    if (this._editingId === id) this._editingId = null;
    this.patchSticker(id, { archived: true, onTop: false });
    this.touchGit(id);
  }

  /** Put an archived note back on the desk, on top so it is easy to find. */
  restoreSticker(id: string): void {
    const z = nextZ(this._stickers);
    this.patchSticker(id, { archived: false, z });
    this.touchGit(id);
  }

  /** Change a note's stacking order within its current layer or within the stack. */
  reorderSticker(id: string, op: NoteOrderOp): void {
    const next = reorderStickers(this._stickers, id, op);
    if (next === this._stickers) return;
    const target = this._stickers.find((s) => s.id === id);
    this.commitStickers(target?.stacked ? this.relayoutStack(next) : next);
  }

  /** Raise a note above the rest (it is above windows only if onTop). */
  bringToFront(id: string): void {
    const s = this._stickers.find((x) => x.id === id);
    if (!s) return;
    // A stacked note keeps the z its pile position gave it: raising it would
    // leave the card sitting in its old fan slot while drawing over the rest.
    if (s.stacked) return;
    const z = nextZ(this._stickers);
    this.commitStickers([...this._stickers.filter((x) => x.id !== id), { ...s, z }]);
  }

  /**
   * Lay every note out in a neat grid, in creation order. Columns fit the desk
   * width and, if the rows would overflow, the whole grid scales down (down to
   * a floor) so every note stays visible. z follows creation order.
   */
  arrangeNotesGrid(): void {
    const { w: dw, h: dh } = this.deskSize();
    this.commitStickers(gridLayout(this._stickers, dw, dh));
  }

  /**
   * Stack every note in the top-right corner as a pile: right edges line up
   * with the corner, each older note steps down-left a little so a strip of
   * every card shows. z follows creation order, so the newest is on top.
   *
   * Every note is flagged `stacked`, which lets the view slide a hovered or
   * selected card out to the left without touching the pile's geometry.
   */
  stackNotesCorner(): void {
    const { w: dw, h: dh } = this.deskSize();
    this.commitStickers(stackLayout(this._stickers, dw, dh));
  }

  /**
   * Re-arrange all stacked notes in the top-right corner with the same offset
   * pattern as stackNotesCorner: newest flush, older ones fan out down-left.
   * Non-stacked notes are left untouched. Returns a new list.
   */
  private relayoutStack(list: Sticker[]): Sticker[] {
    const { w: dw, h: dh } = this.deskSize();
    return relayoutStacked(list, dw, dh);
  }

  /** Stack a single note in the top-right corner, then re-layout the whole stack. */
  stackNoteCorner(id: string): void {
    const note = this._stickers.find((s) => s.id === id && !s.archived);
    if (!note) return;
    const marked = this._stickers.map((s) =>
      s.id === id ? { ...s, stacked: true } : s,
    );
    this.commitStickers(this.relayoutStack(marked));
  }

  /** Remove a single note from the stack and move it clear of the corner. */
  unstackNoteCorner(id: string): void {
    const note = this._stickers.find((s) => s.id === id && !s.archived);
    if (!note) return;
    const { w: dw, h: dh } = this.deskSize();
    // Place the freed note on the left side, well clear of the top-right stack.
    const h = note.h ?? NOTE_DEFAULT_H;
    const pos = unstackPosition(dw, dh, h);
    const safeX = pos.x;
    const safeY = pos.y;

    const unmarked = this._stickers.map((s) =>
      s.id === id ? { ...s, stacked: false, x: safeX, y: safeY } : s,
    );
    this.commitStickers(this.relayoutStack(unmarked));
  }

  /** Drop the stack flag once a note is moved by hand or the desk is re-laid out. */
  private clearStacked(list: Sticker[]): Sticker[] {
    return list.map((s) => (s.stacked ? { ...s, stacked: false } : s));
  }

  editSticker(id: string | null): void {
    if (this._editingId === id) return;
    this._editingId = id;
    // Always emit change: entering edit on the already-topmost note used to
    // return early through bringToFront, so the view never re-rendered and the
    // note stayed non-editable.
    if (id) this.bringToFront(id);
    this.changed();
  }

  // ── git ───────────────────────────────────────────────────
  toggleNoteGit(): void {
    this._noteGitOpen = !this._noteGitOpen;
    this.changed();
  }
  closeNoteGit(): void {
    if (this._noteGitOpen) { this._noteGitOpen = false; this.changed(); }
  }

  updateGit(patch: Partial<GitSettings>): void {
    this._git = { ...this._git, ...patch };
    saveGitSettings(this._git);
    this.syncGitWatch();
    this.changed();
  }

  private gitLogLine(line: string): void {
    this._gitLog = [...this._gitLog.slice(-49), line];
    this.changed();
  }

  /** A note's .md filename: the stored one, else derived from the id. */
  private fileFor(id: string): string {
    return this._stickers.find((s) => s.id === id)?.file ?? noteFilename(id);
  }

  /** Absolute path for a note's markdown file inside the configured repo. */
  private notePath(id: string): string {
    const repo = this._git.repoPath.replace(/\/+$/, "");
    const sub = this._git.subdir.replace(/^\/+|\/+$/g, "");
    const name = this.fileFor(id);
    return sub ? `${repo}/${sub}/${name}` : `${repo}/${name}`;
  }

  /**
   * Make sure the repo exists, has the configured identity and branch, and that
   * the notes subdir is present. Idempotent: safe to call before every write.
   */
  private async gitEnsure(repo: string): Promise<void> {
    const g = this._git;
    const fail = (step: string, r: ExecReply) => {
      const msg = (r.stderr || r.stdout || "").trim() || `exit ${r.exitCode}`;
      throw new Error(`${step}: ${msg}`);
    };
    let r = await this.exec(`mkdir -p ${shq(repo)}`, { timeout: 15000 });
    if (r.exitCode !== 0) fail("mkdir", r);
    r = await this.exec(`cd ${shq(repo)} && (git rev-parse --is-inside-work-tree >/dev/null 2>&1 || git init -q)`, { timeout: 20000 });
    if (r.exitCode !== 0) fail("git init", r);
    r = await this.exec(`cd ${shq(repo)} && git config user.name 'liteos' && git config user.email 'notes@liteos.local'`, { timeout: 15000 });
    if (r.exitCode !== 0) fail("git config", r);
    r = await this.exec(`cd ${shq(repo)} && git rev-parse --verify ${shq(g.branch)} >/dev/null 2>&1 || git checkout -q -b ${shq(g.branch)}`, { timeout: 15000 });
    if (r.exitCode !== 0) fail("checkout", r);
    if (g.subdir) {
      r = await this.exec(`mkdir -p ${shq(joinPath(repo, g.subdir))}`, { timeout: 15000 });
      if (r.exitCode !== 0) fail("mkdir subdir", r);
    }
  }

  /** Persist one note to the repo as Markdown. */
  private async gitWriteNote(id: string): Promise<void> {
    const s = this._stickers.find((x) => x.id === id);
    if (!s) return;
    const repo = this._git.repoPath.trim();
    if (!repo) return;
    await this.gitEnsure(repo);
    const path = this.notePath(id);
    const body = noteToMarkdown(s);
    // A heredoc keeps arbitrary note text out of shell quoting trouble.
    const marker = "LITEOS_NOTE_EOF";
    let r = await this.exec(`cat > ${shq(path)} <<'${marker}'\n${body}\n${marker}\n`, { timeout: 15000 });
    if (r.exitCode !== 0) throw new Error(`write ${path}: ${(r.stderr || r.stdout).trim()}`);
    this.gitMeta.set(id, stickerMeta(s));
    if (this._git.autoCommit) {
      const msg = `note: save ${noteFilename(id)}`;
      r = await this.exec(`cd ${shq(repo)} && git add -A && git commit -q -m ${shq(msg)} || true`, { timeout: 20000 });
      if (r.exitCode !== 0) throw new Error(`commit: ${(r.stderr || r.stdout).trim()}`);
    }
  }

  /** Delete a note's file and commit the removal (used when a note ends up empty). */
  private async gitRemoveNote(id: string): Promise<void> {
    const repo = this._git.repoPath.trim();
    if (!repo) return;
    const path = this.notePath(id);
    let r = await this.exec(`rm -f ${shq(path)}`, { timeout: 15000 });
    if (r.exitCode !== 0) throw new Error(`rm ${path}: ${(r.stderr || r.stdout).trim()}`);
    this.gitMeta.delete(id);
    if (this._git.autoCommit) {
      const msg = `note: remove ${noteFilename(id)}`;
      r = await this.exec(`cd '${repo}' && git add -A && git commit -q -m '${msg}' || true`, { timeout: 20000 });
      if (r.exitCode !== 0) throw new Error(`commit: ${(r.stderr || r.stdout).trim()}`);
    }
  }

  /** Write every note to the repo (manual "sync all"). */
  async gitSyncAll(): Promise<void> {
    const repo = this._git.repoPath.trim();
    if (!repo) return;
    if (this._gitBusy) return;
    this._gitBusy = true;
    this.changed();
    try {
      this.gitLogLine(`Syncing ${this._stickers.length} note(s) → ${repo}`);
      for (const s of this._stickers) {
        await (s.text.trim() ? this.gitWriteNote(s.id) : this.gitRemoveNote(s.id));
      }
      this.gitLogLine("Done.");
    } catch (err) {
      this.gitLogLine(`Error: ${(err as Error).message}`);
    } finally {
      this._gitBusy = false;
      this.changed();
    }
  }

  /** Read whatever .md files the repo has back into notes (manual "pull"). */
  async gitPullNotes(): Promise<void> {
    const repo = this._git.repoPath.trim();
    if (!repo || this._gitBusy) return;
    this._gitBusy = true;
    this.changed();
    try {
      this.gitLogLine(`Pulling notes ← ${repo}`);
      const changed = await this.pullIntoDesk();
      this.gitLogLine(changed ? `Synced ${changed} note(s).` : "Already up to date.");
    } catch (err) {
      this.gitLogLine(`Error: ${(err as Error).message}`);
    } finally {
      this._gitBusy = false;
      this.changed();
    }
  }

  /** Directory the .md files live in, in the guest. */
  private gitDir(): string {
    const repo = this._git.repoPath.trim().replace(/\/+$/, "");
    const sub = this._git.subdir.replace(/^\/+|\/+$/g, "");
    return sub ? `${repo}/${sub}` : repo;
  }

  /**
   * Read every .md file in the repo and reconcile it with the desk.
   *
   * A file whose note already exists updates that note's text; a file with no
   * matching note becomes a new sticker, so hand-written .md files appear on the
   * desk on their own. Returns how many notes actually changed.
   */
  private async pullIntoDesk(): Promise<number> {
    const dir = this.gitDir();
    const res = await this.exec(
      `cd ${shq(dir)} && for f in *.md; do [ -e "$f" ] || continue; echo "===FILE:$f==="; cat "$f"; echo; done`,
      { timeout: 20000 },
    );
    return this.mergePulled(res.stdout);
  }

  /** Reconcile a concatenated file dump with the desk; see pullIntoDesk. */
  private mergePulled(dump: string): number {
    const chunks = dump.split(/^===FILE:(.+?)===$/m).slice(1);
    const byFile = new Map<string, string>();
    for (let i = 0; i + 1 < chunks.length; i += 2) {
      // The header's own newline sits before the body; the `echo` after `cat`
      // adds one more at the end. Strip both so the text round-trips cleanly.
      byFile.set(chunks[i].trim(), chunks[i + 1].replace(/^\n/, "").replace(/\n$/, ""));
    }

    // Match a file back to the note that owns it, so a rename-free edit lands
    // on the same sticker instead of creating a twin.
    const byName = new Map<string, Sticker>();
    const byId = new Map<string, Sticker>();
    for (const s of this._stickers) {
      byName.set(s.file ?? noteFilename(s.id), s);
      byId.set(s.id, s);
    }

    let changed = 0;
    const next = [...this._stickers];

    for (const [file, raw] of byFile) {
      const { meta, text: rawText } = parseNoteMarkdown(raw);
      const text = rawText.replace(/\n$/, "");
      const owner = byName.get(file) ?? (meta.id ? byId.get(meta.id) : undefined);
      if (owner) {
        const idx = next.findIndex((s) => s.id === owner.id);
        if (idx < 0) continue;
        // Only fields whose front-matter value moved since our last sync are
        // applied: local layout/style changes stay put until they get written.
        const prev = this.gitMeta.get(owner.id);
        const delta: NoteMeta = {};
        if (prev) {
          for (const key of Object.keys(meta) as (keyof NoteMeta)[]) {
            if (meta[key] !== prev[key]) (delta as Record<string, unknown>)[key] = meta[key];
          }
        }
        this.gitMeta.set(owner.id, { ...(prev ?? {}), ...meta });
        const merged = normalizeNote({ ...next[idx], ...delta, id: owner.id, text });
        if (merged && !sameSticker(merged, next[idx])) {
          next[idx] = merged;
          changed++;
        }
        continue;
      }
      // A file no note owns yet: adopt it as a new sticker, keeping the real
      // filename (it may contain characters noteFilename would rewrite).
      const id = meta.id || file.replace(/\.md$/i, "") || `file-${Date.now().toString(36)}`;
      if (next.some((s) => s.id === id)) continue;
      const n = next.length;
      const spot = ringSpot(n);
      const base = {
        ...createNote(NOTE_COLORS[n % NOTE_COLORS.length].id, spot.x, spot.y, nextZ(next), nextOrder(next)),
        id,
        text,
        file: file === noteFilename(id) ? undefined : file,
      };
      const note = normalizeNote({ ...base, ...meta, id, text });
      if (!note) continue;
      this.gitMeta.set(id, stickerMeta(note));
      next.push(note);
      changed++;
    }

    // A note whose file vanished from the repo keeps its text but is no longer
    // tracked here; that is the user's choice, so nothing is deleted.
    if (changed) this.commitStickers(next);
    return changed;
  }

  // ── repo watcher (auto-sync of hand-edited .md files) ─────
  /** Signature of the repo's .md files: name + mtime + size, one per line. */
  private async gitSignatureNow(): Promise<string> {
    const dir = this.gitDir();
    const res = await this.exec(
      `cd '${dir}' 2>/dev/null && for f in *.md; do [ -e "$f" ] || continue; stat -c '%n %Y %s' "$f"; done | sort`,
      { timeout: 15000 },
    );
    return res.exitCode === 0 ? res.stdout.trim() : "";
  }

  /** Start or stop the watcher to match current settings. */
  syncGitWatch(): void {
    const want = this._git.autoSync && !!this._git.repoPath.trim() && this._phase === "ready";
    if (want && !this.gitWatch) {
      this.gitWatch = setInterval(() => void this.gitAutoSyncTick(), 4000);
      this.gitSignature = "";
      void this.gitAutoSyncTick();
    } else if (!want && this.gitWatch) {
      clearInterval(this.gitWatch);
      this.gitWatch = null;
    }
    this.changed();
  }

  /** One watcher pass: if the repo changed underneath us, pull it in. */
  private async gitAutoSyncTick(): Promise<void> {
    if (this._gitBusy || !this._git.repoPath.trim()) return;
    let sig: string;
    try {
      sig = await this.gitSignatureNow();
    } catch {
      return;
    }
    // No files yet: nothing to import, and a later write will change the sig.
    if (!sig) { this.gitSignature = ""; return; }
    // First pass imports whatever the repo already holds, so a fresh desk
    // shows the notes that live on disk instead of an empty one.
    if (sig === this.gitSignature) return;
    this.gitSignature = sig;

    // Our own writes also change the signature. Pulling is idempotent — text
    // that already matches changes nothing — so this is safe either way.
    this._gitBusy = true;
    this.changed();
    try {
      const changed = await this.pullIntoDesk();
      if (changed) this.gitLogLine(`Auto-synced ${changed} note(s) from ${this.gitDir()}`);
    } catch (err) {
      this.gitLogLine(`Auto-sync error: ${(err as Error).message}`);
    } finally {
      this._gitBusy = false;
      this.changed();
    }
  }

  touchGit(id: string): void {
    // Fire-and-forget on save: the view should not wait on the guest.
    if (!this._git.repoPath.trim() || !this._git.autoCommit) return;
    const s = this._stickers.find((x) => x.id === id);
    // An emptied note should not leave a file behind: drop it from the repo.
    const write = s && s.text.trim() ? this.gitWriteNote(id) : this.gitRemoveNote(id);
    write.catch((e) => this.gitLogLine(`Error: ${(e as Error).message}`));
  }

  // ── files ─────────────────────────────────────────────────
  toggleFiles(): void {
    this._filesOpen = !this._filesOpen;
    if (this._filesOpen) this._peekSaved = null;
    if (this._filesOpen && this._filesEntries.length === 0) void this.filesRefresh();
    this.changed();
  }
  closeFiles(): void {
    if (!this._filesOpen) return;
    this._filesOpen = false;
    this.changed();
  }

  /** The entry in the current directory with this name, if any. */
  fileEntry(name: string): FileEntry | undefined {
    return this._filesEntries.find((e) => e.name === name);
  }

  filesSetSelected(name: string, on: boolean): void {
    const next = new Set(this._filesSelected);
    if (on) next.add(name); else next.delete(name);
    this._filesSelected = next;
    this.changed();
  }
  filesClearSelection(): void {
    if (!this._filesSelected.size) return;
    this._filesSelected = new Set();
    this.changed();
  }
  filesSelectAll(): void {
    this._filesSelected = new Set(this._filesEntries.map((e) => e.name));
    this.changed();
  }

  /** Flag that a drag is hovering the window, so the view can show a drop veil. */
  filesSetDropping(on: boolean): void {
    if (this._filesDropping === on) return;
    this._filesDropping = on;
    this.changed();
  }

  /** Re-read the current directory from the guest. */
  async filesRefresh(): Promise<void> {
    return this.filesLoad(this._filesPath);
  }

  /** Change directory and read it. A failed cd leaves the view where it was. */
  async filesLoad(path: string): Promise<void> {
    if (!this.worker) return;
    const req = ++this.filesReq;
    this._filesBusy = true;
    this._filesError = null;
    this.changed();
    try {
      const r = await this.exec(listCommand(path), { timeout: 15000 });
      if (req !== this.filesReq) return; // a newer load won
      if (r.exitCode !== 0) {
        const msg = (r.stderr || r.stdout).trim() || "not a directory";
        if (path !== this._filesPath) {
          // Navigation failed: just report it, do not leave a stale listing.
          this._filesError = msg;
        } else {
          this._filesEntries = [];
          this._filesError = msg;
        }
        return;
      }
      this._filesPath = path.replace(/\/+$/, "") || "/";
      this._filesEntries = parseListing(r.stdout);
      this._filesSelected = new Set();
    } catch (err) {
      if (req === this.filesReq) this._filesError = (err as Error).message;
    } finally {
      if (req === this.filesReq) {
        this._filesBusy = false;
        this.changed();
      }
    }
  }

  async filesUp(): Promise<void> {
    const up = parentPath(this._filesPath);
    if (up !== this._filesPath) await this.filesLoad(up);
  }

  /** Open a directory (by name) or report what a file is. */
  async filesOpenEntry(name: string): Promise<void> {
    const e = this.fileEntry(name);
    if (!e) return;
    if (e.dir) await this.filesLoad(joinPath(this._filesPath, name));
  }

  async filesNewFolder(): Promise<void> {
    const name = safeName(uniqueName(new Set(this._filesEntries.map((e) => e.name)), "New Folder"));
    if (!name) return;
    const r = await this.exec(`mkdir -p ${shq(joinPath(this._filesPath, name))}`, { timeout: 10000 });
    if (r.exitCode !== 0) {
      this._filesError = (r.stderr || r.stdout).trim() || "mkdir failed";
      this.changed();
      return;
    }
    await this.filesRefresh();
  }

  /** Delete files/directories by name, then re-read. */
  async filesDelete(names: string[]): Promise<void> {
    if (!names.length) return;
    const paths = names.map((n) => shq(joinPath(this._filesPath, n))).join(" ");
    const r = await this.exec(`rm -rf -- ${paths}`, { timeout: 20000 });
    if (r.exitCode !== 0) {
      this._filesError = (r.stderr || r.stdout).trim() || "delete failed";
      this.changed();
      return;
    }
    await this.filesRefresh();
  }

  /** Rename a single entry in place; refuses names with slashes or empties. */
  async filesRename(oldName: string, rawNew: string): Promise<boolean> {
    const name = safeName(rawNew);
    if (!name || name === oldName) return false;
    if (this._filesEntries.some((e) => e.name === name)) {
      this._filesError = `${name} already exists`;
      this.changed();
      return false;
    }
    const from = shq(joinPath(this._filesPath, oldName));
    const to = shq(joinPath(this._filesPath, name));
    const r = await this.exec(`mv -- ${from} ${to}`, { timeout: 10000 });
    if (r.exitCode !== 0) {
      this._filesError = (r.stderr || r.stdout).trim() || "rename failed";
      this.changed();
      return false;
    }
    await this.filesRefresh();
    return true;
  }

  /** Make a fresh directory under the current one (used by uploads for drops). */
  async filesMkdir(path: string): Promise<boolean> {
    const r = await this.exec(`mkdir -p ${shq(path)}`, { timeout: 10000 });
    return r.exitCode === 0;
  }

  /**
   * Read a file's bytes out of the guest.
   * `base64` is used because exec returns text; it round-trips any binary.
   */
  async filesReadBytes(path: string): Promise<Uint8Array> {
    const r = await this.exec(`base64 < ${shq(path)}`, { timeout: 30000 });
    if (r.exitCode !== 0) throw new Error((r.stderr || r.stdout).trim() || `cannot read ${path}`);
    return base64ToBytes(r.stdout);
  }

  /**
   * Write a file into the guest. Content is streamed on the command's stdin as
   * bytes, so nothing has to survive shell quoting — only the path does.
   */
  async filesWriteBytes(dir: string, name: string, bytes: Uint8Array): Promise<void> {
    const path = joinPath(dir, name);
    const r = await this.exec(`cat > ${shq(path)}`, { input: bytes, timeout: 60000 });
    if (r.exitCode !== 0) throw new Error((r.stderr || r.stdout).trim() || `cannot write ${path}`);
  }

  /** Open a file in the browser: read it out, then trigger a download. */
  async filesDownload(name: string): Promise<void> {
    const e = this.fileEntry(name);
    if (!e || e.dir) return;
    const path = joinPath(this._filesPath, name);
    this._filesBusy = true;
    this.changed();
    try {
      const bytes = await this.filesReadBytes(path);
      const blob = new Blob([bytes.slice().buffer]);
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = name;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 10000);
    } catch (err) {
      this._filesError = (err as Error).message;
      this.changed();
    } finally {
      this._filesBusy = false;
      this.changed();
    }
  }

  /** Run a file inside the guest: open a new terminal tab and execute it there. */
  filesRun(name: string): void {
    const e = this.fileEntry(name);
    if (!e || e.dir) return;
    const command = `cd ${shq(this._filesPath)} && ./${shq(name)}`;
    const id = this.openTab();
    // The pty is still starting; queue the command for when it reaches a prompt.
    this._pendingRun.set(id, command);
    const timer = setTimeout(() => this.sendPendingRun(id), 4000);
    this._pendingRunTimer.set(id, timer);
  }

  /** Feed one queued command to its tab, at most once. */
  private sendPendingRun(id: string): void {
    const command = this._pendingRun.get(id);
    if (!command) return;
    this._pendingRun.delete(id);
    const timer = this._pendingRunTimer.get(id);
    if (timer) clearTimeout(timer);
    this._pendingRunTimer.delete(id);
    this.worker?.postMessage({ type: "pty-input", id, data: `${command}\n` });
  }

  /** Drop a queued command (tab closed or errored before its prompt). */
  private clearPendingRun(id: string): void {
    this._pendingRun.delete(id);
    const timer = this._pendingRunTimer.get(id);
    if (timer) clearTimeout(timer);
    this._pendingRunTimer.delete(id);
  }

  /** Open a text file in the markdown viewer (also used for plain text). */
  async openViewer(path: string): Promise<void> {
    const req = ++this.viewerReq;
    const name = path.split("/").pop() || path;
    this._viewer = { path, name, text: "", loading: true, error: null };
    this.changed();
    try {
      const r = await this.exec(`cat ${shq(path)}`, { timeout: 30000 });
      if (req !== this.viewerReq) return;
      if (r.exitCode !== 0) throw new Error((r.stderr || r.stdout).trim() || `cannot read ${path}`);
      this._viewer = { path, name, text: r.stdout, loading: false, error: null };
    } catch (err) {
      if (req !== this.viewerReq) return;
      this._viewer = { path, name, text: "", loading: false, error: (err as Error).message };
    }
    this.changed();
  }

  closeViewer(): void {
    if (!this._viewer) return;
    this.viewerReq++;
    this._viewer = null;
    this.changed();
  }
  async filesUpload(files: File[], into?: string): Promise<void> {
    if (!files.length || !this.worker) return;
    const dir = into ?? this._filesPath;
    // Names already taken in the *target* directory, known and unknown.
    const taken = into && into !== this._filesPath
      ? new Set<string>()
      : new Set(this._filesEntries.map((e) => e.name));

    for (const file of files) {
      const name = uniqueName(taken, safeName(file.name) ?? "upload.bin");
      taken.add(name);
      const job: UploadJob = {
        id: `up-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
        name,
        dir,
        total: file.size,
        done: 0,
        status: "uploading",
      };
      this._filesUploads = [...this._filesUploads, job];
      this.changed();
      try {
        const bytes = new Uint8Array(await file.arrayBuffer());
        const path = joinPath(dir, name);
        const r = await this.exec(`cat > ${shq(path)}`, { input: bytes, timeout: 120000 });
        if (r.exitCode !== 0) throw new Error((r.stderr || r.stdout).trim() || "write failed");
        this.updateUpload(job.id, { done: job.total, status: "done" });
      } catch (err) {
        this.updateUpload(job.id, { status: "error", error: (err as Error).message });
      }
    }

    // Finished rows linger briefly so the user sees them complete.
    setTimeout(() => {
      this._filesUploads = this._filesUploads.filter((j) => j.status === "uploading");
      this.changed();
    }, 4000);

    if (dir === this._filesPath) await this.filesRefresh();
  }

  /** Upload a dropped directory tree, recreating its subfolders. */
  async filesUploadTree(entries: { file: File; relPath: string }[]): Promise<void> {
    for (const { file, relPath } of entries) {
      const parts = relPath.split("/").filter(Boolean);
      const name = parts.pop() ?? file.name;
      let dir = this._filesPath;
      for (const part of parts) {
        dir = joinPath(dir, safeName(part) ?? "folder");
        await this.filesMkdir(dir);
      }
      const safe = safeName(name) ?? "upload.bin";
      await this.filesUpload([new File([file], safe)], dir);
    }
  }

  filesClearUploads(): void {
    if (!this._filesUploads.length) return;
    this._filesUploads = [];
    this.changed();
  }

  private updateUpload(id: string, patch: Partial<UploadJob>): void {
    this._filesUploads = this._filesUploads.map((j) => (j.id === id ? { ...j, ...patch } : j));
    this.changed();
  }

  // ── tailscale ─────────────────────────────────────────────
  /** Turn Tailscale on and reload so the next boot starts the node. */
  enableTailscale(): void {
    setTailscaleEnabled(true);
    this.restart();
  }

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
