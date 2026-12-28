import { html, nothing } from "lit";
import { WTerm } from "@wterm/dom";
import "@wterm/dom/css";
import { WindowElement } from "./window-element";
import { closeButton } from "./ui";
import { CONSOLE_ID, terminalTheme, type Machine, type Tab } from "../machine";
import { leaderGlyph, maxGlyph, minGlyph, plusGlyph, restoreGlyph, warningGlyph } from "./icons";

/**
 * <liteos-terminal> — the terminal window: title bar, tab strip, and one
 * persistent wterm per tab.
 *
 * The window is never unmounted while minimized: the host takes a `hidden`
 * attribute and the stylesheet hides it with `visibility`, because unmounting
 * would tear down every wterm's DOM and lose its scrollback. Panes hide the
 * same way — never `display` — so a hidden wterm keeps a measurable size and
 * fit() can refit it when it comes back.
 *
 * Terminals are mounted in `updated()`, keyed by tab id, not through a `ref`
 * directive: a ref recreated on every render would remount every wterm on
 * every state change.
 *
 * wterm uses a WASM core (Zig-compiled) for VT parsing and a WebGL2 renderer
 * for GPU-accelerated drawing. init() is async (loads the WASM binary), so
 * mount() adds the WTerm to the map immediately and completes init in the
 * background — this prevents duplicate mounts if updated() fires again before
 * the WASM is ready.
 *
 * Window geometry and dragging come from {@link WindowElement}.
 */
export class LiteOSTerminal extends WindowElement {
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

  private terms = new Map<string, WTerm>();
  private off: Array<() => void> = [];
  private fitTimer: ReturnType<typeof setTimeout> | null = null;

  /** A maximized terminal is placed by its inset classes, not a drag position. */
  protected override get canDrag(): boolean {
    return super.canDrag && this.machine?.winState === "normal";
  }

  connectedCallback() {
    super.connectedCallback();
    this.addEventListener("click", this.onClick);
    window.addEventListener("keydown", this.onKey, true);
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    this.removeEventListener("click", this.onClick);
    window.removeEventListener("keydown", this.onKey, true);
    this.off.forEach((f) => f());
    this.off = [];
    for (const term of this.terms.values()) term.destroy();
    this.terms.clear();
  }

  updated(changed: Map<string, unknown>) {
    super.updated(changed);
    this.syncPanes();
    this.syncTheme();
    this.syncGeometry();
  }

  protected onMachineBound = (machine: Machine) => {
    console.log("[wterm] onMachineBound called, machine has consoleInput:", typeof machine.consoleInput);
    this.off.forEach((f) => f());
    this.off = [];
    const on = <T>(type: string, fn: (d: T) => void) => {
      const h = (e: Event) => fn((e as CustomEvent<T>).detail);
      machine.addEventListener(type, h);
      this.off.push(() => machine.removeEventListener(type, h));
    };

    on<{ text: string }>("console-output", ({ text }) => {
      console.log("[wterm] console-output", JSON.stringify(text).slice(0, 80));
      this.terms.get(CONSOLE_ID)?.write(text);
    });
    on<{ id: string; text: string }>("pty-output", ({ id, text }) => this.terms.get(id)?.write(text));
    on<{ id: string }>("pty-closed", ({ id }) => this.terms.get(id)?.write("\r\n\x1b[2m[session ended]\x1b[0m\r\n"));
    on<{ id: string }>("tab-attached", ({ id }) => {
      const term = this.terms.get(id);
      if (!term) return;
      try { term.fit(); } catch {}
    });
    on<{ id: string; message: string }>("tab-error", ({ id, message }) =>
      this.terms.get(id)?.write(`\x1b[31mCould not open a shell here: ${message}\x1b[0m\r\n`),
    );
  }

  /** Mount a pane that has no terminal yet; destroy terminals whose tab is gone. */
  private syncPanes() {
    const m = this.machine;
    if (!m) return;
    const live = new Set(m.tabs.map((t) => t.id));

    for (const [id, term] of this.terms) {
      if (live.has(id)) continue;
      term.destroy();
      this.terms.delete(id);
    }

    for (const tab of m.tabs) {
      if (this.terms.has(tab.id)) continue;
      const host = this.querySelector<HTMLDivElement>(`#term-host-${tab.id}`);
      if (!host) continue;
      this.mount(tab, host);
    }
  }

  private async mount(tab: Tab, host: HTMLDivElement) {
    // Debug: raw listener on machine to see if it emits console-output at all
    if (!(this as any)._rawListenerAdded) {
      (this as any)._rawListenerAdded = true;
      this.machine.addEventListener("console-output", (e: Event) => {
        const text = (e as CustomEvent).detail?.text;
        console.log("[wterm] RAW machine output:", typeof text === "string" ? JSON.stringify(text.slice(0, 60)) : text);
      });
      console.log("[wterm] raw listener added, machine phase:", (this.machine as any)._phase);
    }
    console.log("[wterm] mount start", tab.id, "host size:", host.offsetWidth, host.offsetHeight);
    const term = new WTerm(host, {
      renderer: "dom",
      autoResize: true,
      scrollbackLines: 10000,
      cursorBlink: true,
    });
    this.terms.set(tab.id, term);

    try {
      await term.init();
      console.log("[wterm] init OK", tab.id, "cols:", term.cols, "rows:", term.rows);
    } catch (err) {
      console.error("[wterm] init FAILED", tab.id, err);
      return;
    }

    try {
      term.setThemeColors(terminalTheme(this.machine.theme === "dark"));
      term.fit();
      console.log("[wterm] fit OK", tab.id, "host size:", host.offsetWidth, host.offsetHeight);
    } catch (err) {
      console.error("[wterm] fit/theme FAILED", tab.id, err);
    }

    term.onData = (data) => {
      console.log("[wterm] onData", tab.id, JSON.stringify(data));
      if (tab.kind === "console") this.machine.consoleInput(data);
      else this.machine.ptyInput(tab.id, data);
    };
    console.log("[wterm] onData connected", tab.id);

    let stickToBottom = true;
    let settling = false;
    const el = term.element;
    el.addEventListener("scroll", () => {
      if (settling) return;
      stickToBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 5;
    }, { passive: true });

    term.onResize = (cols, rows) => {
      const wasAtBottom = stickToBottom;
      settling = true;
      requestAnimationFrame(() => {
        settling = false;
        if (!wasAtBottom) return;
        if (el.scrollHeight - el.scrollTop - el.clientHeight >= 5) {
          el.scrollTop = el.scrollHeight;
        }
        stickToBottom = true;
      });
      if (tab.kind === "console") this.machine.consoleResize(cols, rows);
      else this.machine.ptyResize(tab.id, cols, rows);
    };

    if (tab.kind === "console") this.machine.consoleResize(term.cols, term.rows);
    else this.machine.ensurePty(tab.id, term.cols, term.rows);
    if (tab.id === this.machine.activeId) {
      term.focus();
      console.log("[wterm] focused", tab.id);
    }
  }

  private syncTheme() {
    const dark = this.machine?.theme === "dark";
    const theme = terminalTheme(dark);
    for (const term of this.terms.values()) term.setThemeColors(theme);
  }

  private refitActive() {
    if (this.fitTimer) clearTimeout(this.fitTimer);
    this.fitTimer = setTimeout(() => {
      const id = this.machine?.activeId;
      if (!id || !this.machine.showWindow) return;
      const term = this.terms.get(id);
      if (!term) return;
      try { term.fit(); } catch {}
      term.focus();
      const tab = this.machine.tabs.find((t) => t.id === id);
      if (tab?.kind === "console") this.machine.consoleResize(term.cols, term.rows);
      else if (tab?.kind === "pty") this.machine.ptyResize(id, term.cols, term.rows);
    }, 60);
  }

  private onResize = () => {
    this.syncGeometry();
    this.refitActive();
  };

  protected onDeskResized = () => this.refitActive();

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
      ? "inset-0 h-full w-full rounded-none border-0 shadow-none"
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
            ${closeButton({ action: "close-machine", label: "Close window, machine keeps running", variant: "titlebar" })}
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
