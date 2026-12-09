import { html, nothing } from "lit";
import { Terminal } from "@xterm/xterm";
import { FitAddon } from "@xterm/addon-fit";
import "@xterm/xterm/css/xterm.css";
import { LiteElement } from "./lite-element";
import { CONSOLE_ID, terminalTheme, type Machine, type Tab } from "../machine";
import { closeGlyph, leaderGlyph, maxGlyph, minGlyph, plusGlyph, restoreGlyph, warningGlyph } from "./icons";

const MOBILE_MAX = 768;

/**
 * <liteos-terminal> — the terminal window: title bar, tab strip, and one
 * persistent xterm per tab.
 *
 * The window is never unmounted while minimized: the host takes a `hidden`
 * attribute and the stylesheet hides it with `visibility`, because unmounting
 * would tear down every xterm's DOM and lose its scrollback. Panes hide the
 * same way — never `display` — so a hidden xterm keeps a measurable size and
 * FitAddon can refit it when it comes back.
 *
 * Terminals are mounted in `updated()`, keyed by tab id, not through a `ref`
 * directive: a ref recreated on every render would remount every xterm on
 * every state change.
 *
 * Dragging lives here too: the window owns its position, and nothing else
 * needs to know it.
 */
export class LiteOSTerminal extends LiteElement {
  static properties = {
    machine: { attribute: false },
    /** Set by the stylesheet/consumer; the machine's window state also hides it. */
    hidden: { type: Boolean, reflect: true },
  };
  declare machine: Machine;
  declare hidden: boolean;

  /** Hidden when the consumer says so, or when the machine's window is away. */
  private get isHidden() {
    return this.hidden || !(this.machine?.showWindow ?? true);
  }

  private terms = new Map<string, { term: Terminal; fit: FitAddon }>();
  private off: Array<() => void> = [];
  private bound?: Machine;
  private isMobile = false;
  private pos = { x: 0, y: 0 };
  private moved = false;
  private drag: { active: boolean; dx: number; dy: number } = { active: false, dx: 0, dy: 0 };
  private fitTimer: ReturnType<typeof setTimeout> | null = null;


  connectedCallback() {
    super.connectedCallback();
    this.isMobile = window.innerWidth <= MOBILE_MAX;
    this.addEventListener("mousedown", this.onMouseDown);
    this.addEventListener("click", this.onClick);
    window.addEventListener("resize", this.onResize);
    window.addEventListener("mousemove", this.onMouseMove);
    window.addEventListener("mouseup", this.onMouseUp);
    window.addEventListener("keydown", this.onKey, true);
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    this.removeEventListener("mousedown", this.onMouseDown);
    this.removeEventListener("click", this.onClick);
    window.removeEventListener("resize", this.onResize);
    window.removeEventListener("mousemove", this.onMouseMove);
    window.removeEventListener("mouseup", this.onMouseUp);
    window.removeEventListener("keydown", this.onKey, true);
    this.off.forEach((f) => f());
    this.off = [];
    for (const { term } of this.terms.values()) term.dispose();
    this.terms.clear();
  }

  updated() {
    if (this.machine && this.machine !== this.bound) this.bind(this.machine);
    this.syncPanes();
    this.syncTheme();
    this.syncGeometry();
  }

  private bind(machine: Machine) {
    this.off.forEach((f) => f());
    this.off = [];
    this.bound = machine;
    const re = () => this.requestUpdate();
    machine.addEventListener("change", re);
    this.off.push(() => machine.removeEventListener("change", re));

    const on = <T>(type: string, fn: (d: T) => void) => {
      const h = (e: Event) => fn((e as CustomEvent<T>).detail);
      machine.addEventListener(type, h);
      this.off.push(() => machine.removeEventListener(type, h));
    };

    on<{ text: string }>("console-output", ({ text }) => this.terms.get(CONSOLE_ID)?.term.write(text));
    on<{ id: string; text: string }>("pty-output", ({ id, text }) => this.terms.get(id)?.term.write(text));
    on<{ id: string }>("pty-closed", ({ id }) => this.terms.get(id)?.term.write("\r\n\x1b[2m[session ended]\x1b[0m\r\n"));
    on<{ id: string }>("tab-attached", ({ id }) => {
      const entry = this.terms.get(id);
      if (!entry) return;
      try { entry.fit.fit(); } catch {}
    });
    on<{ id: string; message: string }>("tab-error", ({ id, message }) =>
      this.terms.get(id)?.term.write(`\x1b[31mCould not open a shell here: ${message}\x1b[0m\r\n`),
    );
  }

  /** Mount a pane that has no terminal yet; dispose terminals whose tab is gone. */
  private syncPanes() {
    const m = this.machine;
    if (!m) return;
    const live = new Set(m.tabs.map((t) => t.id));

    for (const [id, entry] of this.terms) {
      if (live.has(id)) continue;
      entry.term.dispose();
      this.terms.delete(id);
    }

    for (const tab of m.tabs) {
      if (this.terms.has(tab.id)) continue;
      const host = this.querySelector<HTMLDivElement>(`#term-host-${tab.id}`);
      if (!host) continue;
      this.mount(tab, host);
    }
  }

  private mount(tab: Tab, host: HTMLDivElement) {
    const term = new Terminal({
      fontFamily: "'JetBrains Mono', 'Cascadia Code', ui-monospace, monospace",
      fontSize: 13,
      cursorBlink: true,
      theme: terminalTheme(this.machine.theme === "dark"),
    });
    const fit = new FitAddon();
    term.loadAddon(fit);
    term.open(host);
    try { fit.fit(); } catch {}

    term.onData((data) => {
      if (tab.kind === "console") this.machine.consoleInput(data);
      else this.machine.ptyInput(tab.id, data);
    });
    this.terms.set(tab.id, { term, fit });
    if (tab.kind === "pty") this.machine.ensurePty(tab.id, term.cols, term.rows);
    if (tab.id === this.machine.activeId) term.focus();
  }

  private syncTheme() {
    const dark = this.machine?.theme === "dark";
    for (const { term } of this.terms.values()) term.options.theme = terminalTheme(dark);
  }

  /** Center the window once, then keep it inside the desk. */
  private syncGeometry() {
    const m = this.machine;
    if (!m) return;
    const win = this.firstElementChild as HTMLElement | null;
    if (!win) return;

    // A maximized window is placed by its inset classes. The inline left/top
    // from an earlier drag would beat those and push it off the desk, so they
    // are cleared — the remembered position comes back when it is restored.
    if (m.winState === "maximized" || this.isMobile) {
      win.style.left = "";
      win.style.top = "";
      return;
    }

    const desk = this.parentElement;
    if (!desk) return;
    const d = desk.getBoundingClientRect();
    const w = win.getBoundingClientRect();
    const maxX = Math.max(0, d.width - w.width);
    const maxY = Math.max(0, d.height - w.height);
    if (!this.moved) {
      this.pos = { x: (d.width - w.width) / 2, y: (d.height - w.height) / 2 };
    }
    const x = Math.min(Math.max(0, this.pos.x), maxX);
    const y = Math.min(Math.max(0, this.pos.y), maxY);
    this.pos = { x, y };
    win.style.left = `${x}px`;
    win.style.top = `${y}px`;
  }

  private refitActive() {
    if (this.fitTimer) clearTimeout(this.fitTimer);
    this.fitTimer = setTimeout(() => {
      const id = this.machine?.activeId;
      if (!id || !this.machine.showWindow) return;
      const entry = this.terms.get(id);
      if (!entry) return;
      try { entry.fit.fit(); } catch {}
      entry.term.focus();
      const tab = this.machine.tabs.find((t) => t.id === id);
      if (tab?.kind === "pty") this.machine.ptyResize(id, entry.term.cols, entry.term.rows);
    }, 60);
  }

  private onResize = () => {
    this.isMobile = window.innerWidth <= MOBILE_MAX;
    this.syncGeometry();
    this.refitActive();
  };

  private onMouseDown = (e: MouseEvent) => {
    const target = e.target as HTMLElement;
    if (!target.closest("[data-drag-handle]")) return;
    if (target.closest("lion-button")) return;
    if (this.machine.winState !== "normal" || this.isMobile) return;
    this.moved = true;
    const desk = this.parentElement?.getBoundingClientRect();
    this.drag = {
      active: true,
      dx: e.clientX - (desk?.left ?? 0) - this.pos.x,
      dy: e.clientY - (desk?.top ?? 0) - this.pos.y,
    };
    e.preventDefault();
  };

  private onMouseMove = (e: MouseEvent) => {
    if (!this.drag.active) return;
    const desk = this.parentElement?.getBoundingClientRect();
    this.pos = { x: e.clientX - (desk?.left ?? 0) - this.drag.dx, y: e.clientY - (desk?.top ?? 0) - this.drag.dy };
    this.syncGeometry();
  };

  private onMouseUp = () => { this.drag.active = false; };

  private onKey = (e: KeyboardEvent) => {
    if (!(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey) return;
    if (e.key === "t") { e.preventDefault(); e.stopPropagation(); this.machine.openTab(); }
    else if (e.key === "w") {
      const id = this.machine.activeId;
      if (id !== CONSOLE_ID) { e.preventDefault(); e.stopPropagation(); this.machine.closeTab(id); }
    }
  };

  private onClick = (e: Event) => {
    const btn = (e.target as HTMLElement).closest<HTMLElement>("[data-action]");
    if (!btn) return;
    const m = this.machine;
    switch (btn.dataset.action) {
      case "minimize": m.minimize(); break;
      case "maximize": m.toggleMaximize(); break;
      case "close-machine": m.closeMachine(); break;
      case "new-tab": m.openTab(); break;
      case "dismiss-net": m.dismissNetDown(); break;
      case "select-tab": if (btn.dataset.id) m.selectTab(btn.dataset.id); break;
      case "close-tab":
        e.stopPropagation();
        if (btn.dataset.id) m.closeTab(btn.dataset.id);
        break;
    }
  };

  render() {
    const m = this.machine;
    if (!m) return nothing;
    const maximized = m.winState === "maximized" || this.isMobile;
    const frame = maximized
      ? "inset-0 h-full w-full rounded-none shadow-none"
      : "h-[min(520px,calc(100%-48px))] w-[min(820px,calc(100%-48px))] rounded-win shadow-window-focus";

    return html`
      <div
        data-window
        class="animate-window-in absolute flex flex-col overflow-hidden bg-surface ${frame} ${this.isHidden ? "pointer-events-none invisible" : "pointer-events-auto"}"
        role="dialog"
        aria-label="Terminal, Alpine Linux"
        aria-hidden=${this.isHidden ? "true" : "false"}
      >
        <div class="flex h-9 shrink-0 select-none items-center gap-2 border-b border-line pl-2.5 pr-1.5" data-drag-handle
          style=${`cursor:${!maximized ? "move" : "default"}`}>
          <span class="flex h-4 w-4 items-center justify-center rounded-chip bg-accent-soft text-ink">${leaderGlyph()}</span>
          <span class="flex-1 truncate text-center text-[12px] font-medium text-muted">Terminal — Alpine Linux</span>
          <div class="flex items-center gap-0.5">
            ${this.isMobile ? nothing : html`
              <lion-button data-action="minimize" aria-label="Minimize" title="Minimize"
                class="flex h-6 w-6 items-center justify-center rounded-control text-muted transition-colors duration-120 hover:bg-raised hover:text-ink [&_svg]:h-4 [&_svg]:w-4">
                ${minGlyph()}
              </lion-button>
              <lion-button data-action="maximize" aria-label=${maximized ? "Restore" : "Maximize"} title=${maximized ? "Restore" : "Maximize"}
                class="flex h-6 w-6 items-center justify-center rounded-control text-muted transition-colors duration-120 hover:bg-raised hover:text-ink [&_svg]:h-4 [&_svg]:w-4">
                ${maximized ? restoreGlyph() : maxGlyph()}
              </lion-button>
            `}
            <lion-button data-action="close-machine" aria-label="Close, end the machine" title="Close and end the machine"
              class="flex h-6 w-6 items-center justify-center rounded-control text-muted transition-colors duration-120 hover:bg-raised hover:text-ink [&_svg]:h-4 [&_svg]:w-4">
              ${closeGlyph()}
            </lion-button>
          </div>
        </div>

        <div class="u-scrollbar flex h-9 shrink-0 items-stretch gap-0.5 overflow-x-auto border-b border-line bg-raised px-1.5" role="tablist" aria-label="Terminals">
          ${m.tabs.map((tab) => {
            const active = tab.id === m.activeId;
            return html`
              <div role="tab" aria-selected=${active ? "true" : "false"} tabindex=${active ? 0 : -1}
                data-action="select-tab" data-id=${tab.id}
                class="group relative flex min-w-0 max-w-[180px] cursor-pointer items-center gap-1.5 self-center rounded-control border px-2.5 py-1 text-[12px] transition-colors duration-120 ${active
                  ? "border-line bg-surface text-ink"
                  : "border-transparent text-muted hover:bg-surface hover:text-ink"}">
                <span class="truncate">${tab.title}</span>
                ${tab.pending ? html`<span class="h-1.5 w-1.5 shrink-0 animate-breathe rounded-full bg-accent" aria-label="starting"></span>` : nothing}
                ${tab.error ? html`<span class="h-1.5 w-1.5 shrink-0 rounded-full bg-negative" aria-label="failed"></span>` : nothing}
                ${tab.kind === "pty" ? html`
                  <lion-button data-action="close-tab" data-id=${tab.id} aria-label="Close ${tab.title}" title="Close tab"
                    class="-mr-1 flex h-4 w-4 shrink-0 items-center justify-center rounded-chip text-subtle opacity-0 transition-colors duration-120 hover:bg-raised hover:text-ink focus-visible:opacity-100 group-hover:opacity-100">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" class="h-2.5 w-2.5"><path d="M7 7l10 10M17 7L7 17" /></svg>
                  </lion-button>
                ` : nothing}
              </div>
            `;
          })}
          <lion-button data-action="new-tab" aria-label="New terminal tab" title="New terminal tab (Ctrl+T)"
            class="flex h-6 w-6 shrink-0 items-center justify-center self-center rounded-control text-muted transition-colors duration-120 hover:bg-surface hover:text-ink [&_svg]:h-3.5 [&_svg]:w-3.5">
            ${plusGlyph()}
          </lion-button>
        </div>

        ${m.netDown ? html`
          <div role="status" class="flex shrink-0 items-start gap-2 border-b border-line bg-warning-soft px-3 py-2 text-[12px] leading-relaxed text-ink">
            ${warningGlyph()}
            <div class="min-w-0 flex-1">
              <span class="font-medium">No guest network.</span>
              <span class="text-muted">${m.netDown}</span>
            </div>
            <lion-button data-action="dismiss-net" aria-label="Dismiss network warning"
              class="-mr-1 flex h-5 w-5 shrink-0 items-center justify-center rounded-chip text-subtle transition-colors duration-120 hover:bg-raised hover:text-ink">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" class="h-3 w-3"><path d="M7 7l10 10M17 7L7 17" /></svg>
            </lion-button>
          </div>
        ` : nothing}

        <div class="relative min-h-0 flex-1 overflow-hidden bg-sunken">
          ${m.tabs.map((tab) => html`
            <div id=${`term-host-${tab.id}`} data-term-host
              data-active=${tab.id === m.activeId ? "true" : "false"}></div>
          `)}
        </div>
      </div>
    `;
  }
}

if (!customElements.get("liteos-terminal")) customElements.define("liteos-terminal", LiteOSTerminal);

declare global {
  interface HTMLElementTagNameMap {
    "liteos-terminal": LiteOSTerminal;
  }
}
