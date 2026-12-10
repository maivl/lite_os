import { html, nothing } from "lit";
import { MachineElement } from "./machine-element";
import type { Machine } from "../machine";
import { filesGlyph, kickoffMark, networkGlyph, peekGlyph, terminalGlyph } from "./icons";
import { stickerGlyph, gitGlyph, gridGlyph } from "./sticker-icons";
import { labelOf, toneOf } from "../status";

interface MenuItem {
  label: string;
  action: () => void;
  disabled?: boolean;
  icon?: unknown;
  /** Shown in the application menu as the entry's one-line description. */
  hint?: string;
}

interface MenuState {
  x: number;
  y: number;
  items: MenuItem[];
  /** Application launcher: wider rows with icons, anchored to the launcher. */
  app?: boolean;
}

/**
 * <liteos-dock> — the bottom panel: launcher, the terminal's task button, the
 * network indicator and the clock.
 *
 * Takes the machine, renders from it, and sends every click back through it:
 * no state lives here except the clock's own tick.
 */
export class LiteOSDock extends MachineElement {
  static properties = {
    machine: { attribute: false },
  };

  declare machine: Machine;

  private now = new Date();
  private tick: ReturnType<typeof setInterval> | null = null;
  private menu: MenuState | null = null;


  connectedCallback() {
    super.connectedCallback();
    this.tick = setInterval(() => {
      this.now = new Date();
      this.requestUpdate();
    }, 1000);
    this.addEventListener("click", this.onClick);
    this.addEventListener("contextmenu", this.onContextMenu);
    window.addEventListener("pointerdown", this.onDismiss, true);
    window.addEventListener("keydown", this.onEsc, true);
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    if (this.tick) clearInterval(this.tick);
    this.removeEventListener("click", this.onClick);
    this.removeEventListener("contextmenu", this.onContextMenu);
    window.removeEventListener("pointerdown", this.onDismiss, true);
    window.removeEventListener("keydown", this.onEsc, true);
  }

  private onClick = (e: Event) => {
    const item = (e.target as HTMLElement).closest<HTMLElement>("[data-menu-index]");
    if (item && this.menu) {
      const idx = Number(item.dataset.menuIndex);
      const it = this.menu.items[idx];
      this.closeMenu();
      if (it && !it.disabled) it.action();
      return;
    }
    const btn = (e.target as HTMLElement).closest<HTMLElement>("[data-action]");
    if (!btn) return;
    const m = this.machine;
    // The launcher is a toggle: pressing it while it is open closes it, the
    // same way the task and network buttons toggle their panels.
    if (btn.dataset.action === "apps") {
      if (this.menu?.app) this.closeMenu();
      else this.openApps(btn);
    }
    else if (btn.dataset.action === "task") m.toggleTask();
    else if (btn.dataset.action === "network") m.toggleSettings();
    else if (btn.dataset.action === "stickers") m.newNote();
    else if (btn.dataset.action === "peek") m.showDesktop();
  };

  /** The application launcher: the desktop's app entries live here. */
  private openApps(btn: HTMLElement) {
    const m = this.machine;
    const r = btn.getBoundingClientRect();
    this.menu = {
      x: r.left,
      y: r.top - 8,
      app: true,
      items: [
        {
          label: m.filesOpen ? "Files — focus" : "Files",
          hint: "Browse, upload and manage the guest filesystem",
          icon: filesGlyph(),
          action: () => m.toggleFiles(),
        },
        {
          label: m.showWindow ? "Terminal — focus" : "Terminal",
          hint: "Alpine Linux shell",
          icon: terminalGlyph(),
          action: () => m.toggleTask(),
        },
        {
          label: "New note",
          hint: "Drop a sticky note on the desk",
          icon: stickerGlyph(),
          action: () => m.newNote(),
        },
        {
          label: "Arrange notes",
          hint: "Spread them in a grid",
          icon: gridGlyph(),
          action: () => m.arrangeNotesGrid(),
        },
      ],
    };
    this.requestUpdate();
  }

  /**
   * Right-click on any dock target opens a small menu for that target. A dock is
   * a row of launchers, so the useful menu is per-button rather than one global
   * list: what you can do differs between the terminal button and a note.
   */
  private onContextMenu = (e: MouseEvent) => {
    const btn = (e.target as HTMLElement).closest<HTMLElement>("[data-action]");
    if (!btn) return;
    const items = this.menuFor(btn.dataset.action ?? "");
    if (!items.length) return;
    e.preventDefault();
    this.menu = { x: e.clientX, y: e.clientY, items };
    this.requestUpdate();
  };

  private menuFor(action: string): MenuItem[] {
    const m = this.machine;
    switch (action) {
      case "task":
        return [
          { label: m.showWindow ? "Focus terminal" : "Show terminal", action: () => m.toggleTask() },
          { label: "Restart session", action: () => m.restart() },
        ];
      case "stickers":
        return [
          { label: "New note", action: () => m.newNote() },
          { label: "Arrange: spread out", action: () => m.arrangeNotesGrid(), disabled: !m.deskNotes.length },
          { label: "Arrange: stack top-right", action: () => m.stackNotesCorner(), disabled: !m.deskNotes.length },
          { label: "Notes git settings…", action: () => m.toggleNoteGit() },
          { label: "Push all notes", action: () => void m.gitSyncAll(), disabled: m.gitBusy || !m.git.repoPath.trim() },
        ];
      case "network":
        return [
          { label: "Network settings…", action: () => m.toggleSettings() },
          { label: "Restart machine", action: () => m.restart() },
        ];
      default:
        return [];
    }
  }

  private closeMenu = () => {
    if (!this.menu) return;
    this.menu = null;
    this.requestUpdate();
  };

  private onDismiss = (e: PointerEvent) => {
    if (!this.menu) return;
    const target = e.target as HTMLElement;
    if (target.closest("[data-menu-root]")) return;
    // The launcher button toggles its own menu; dismissing it here would close
    // the panel on pointerdown and then the click would reopen it, so pressing
    // the button a second time could never close.
    if (this.menu.app && target.closest('[data-action="apps"]')) return;
    this.closeMenu();
  };

  private onEsc = (e: KeyboardEvent) => {
    if (e.key === "Escape" && this.menu) {
      e.preventDefault();
      this.closeMenu();
    }
  };

  private renderMenu() {
    if (!this.menu) return nothing;
    if (this.menu.app) return this.renderAppMenu();
    return html`
      <div data-menu-root role="menu"
        class="fixed z-[300] min-w-[180px] overflow-hidden rounded-panel border border-line bg-surface py-1 shadow-popup"
        style=${`left:${this.menu.x}px; top:${this.menu.y}px; transform:translateY(-100%)`}>
        ${this.menu.items.map((it, i) => html`
          <button type="button" role="menuitem" data-menu-index=${i} ?disabled=${it.disabled}
            class="flex w-full items-center gap-2 px-3 py-1.5 text-left text-[12px] transition-colors duration-120 ${it.disabled ? "cursor-default text-subtle" : "text-ink hover:bg-raised"}">
            ${it.label}
          </button>
        `)}
      </div>
    `;
  }

  /** The launcher panel: an anchored card of apps, each with icon and hint. */
  private renderAppMenu() {
    if (!this.menu) return nothing;
    return html`
      <div data-menu-root role="menu" aria-label="Applications"
        class="fixed z-[300] w-[268px] overflow-hidden rounded-panel border border-line bg-surface p-1.5 shadow-popup"
        style=${`left:${this.menu.x}px; top:${this.menu.y}px; transform:translateY(-100%)`}>
        <div class="px-2 pb-1.5 pt-1 text-[10px] font-medium uppercase tracking-wide text-subtle">Applications</div>
        ${this.menu.items.map((it, i) => html`
          <button type="button" role="menuitem" data-menu-index=${i} ?disabled=${it.disabled}
            class="flex w-full items-center gap-2.5 rounded-control px-2 py-2 text-left transition-colors duration-120 ${it.disabled ? "cursor-default opacity-50" : "hover:bg-raised"}">
            <span class="flex h-8 w-8 shrink-0 items-center justify-center rounded-control bg-accent-soft text-ink [&_svg]:h-[18px] [&_svg]:w-[18px]">${it.icon ?? nothing}</span>
            <span class="min-w-0 flex-1">
              <span class="block truncate text-[12px] font-medium text-ink">${it.label}</span>
              ${it.hint ? html`<span class="mt-0.5 block text-[11px] leading-snug text-subtle">${it.hint}</span>` : nothing}
            </span>
          </button>
        `)}
      </div>
    `;
  }

  private time = () => this.now.toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit", hour12: false });
  private date = () => this.now.toLocaleDateString("en-US", { weekday: "short", day: "numeric", month: "short" });

  render() {
    const m = this.machine;
    if (!m) return nothing;
    const active = m.taskActive;
    const ts = m.tsStatus.state;
    const alert = ts === "needs-login" || ts === "needs-approval" || !!m.netDown;

    return html`
      <div class="dock-bar relative z-[100] shrink-0 border-t border-line bg-surface">
        <div class="mx-auto flex h-dock max-w-[1180px] items-center gap-1 px-3">
          <lion-button data-action="apps" aria-label="Applications" title="Applications"
            aria-expanded=${this.menu?.app ? "true" : "false"}
            class="flex h-9 w-9 items-center justify-center rounded-control transition-colors duration-120 ${this.menu?.app ? "bg-raised text-ink" : "text-ink hover:bg-raised"}">
            ${kickoffMark()}
          </lion-button>

          <span class="mx-1.5 h-5 w-px shrink-0 bg-line" aria-hidden="true"></span>

          <div class="flex min-w-0 flex-1 items-center gap-1">
            <lion-button data-action="task" aria-label="Terminal" title="Terminal" aria-pressed=${active ? "true" : "false"}
              class="group relative flex h-9 items-center rounded-control px-2.5 transition-colors duration-120 ${active ? "bg-accent-soft text-ink" : "text-muted hover:bg-raised hover:text-ink"}">
              <span class="flex items-center gap-2">
                <span class="[&_svg]:h-[18px] [&_svg]:w-[18px]">${terminalGlyph()}</span>
                <span class="hidden max-w-[140px] truncate text-[12px] font-medium sm:inline">Alpine Linux</span>
              </span>
              ${active ? html`<span class="absolute bottom-0 left-2.5 right-2.5 h-[2px] rounded-full bg-accent" aria-hidden="true"></span>` : nothing}
            </lion-button>
          </div>

          <span class="mx-1.5 h-5 w-px shrink-0 bg-line" aria-hidden="true"></span>

          <lion-button data-action="stickers" aria-label="New note" title="New note"
            class="relative flex h-9 w-9 items-center justify-center rounded-control text-ink transition-colors duration-120 hover:bg-raised">
            ${stickerGlyph()}
          </lion-button>

          <lion-button data-action="network" aria-label=${`Network, Tailscale ${labelOf[ts]}`}
            aria-expanded=${m.settingsOpen ? "true" : "false"} title=${`Network — Tailscale ${labelOf[ts]}`}
            class="relative flex h-9 w-9 items-center justify-center rounded-control text-ink transition-colors duration-120 hover:bg-raised">
            ${networkGlyph(toneOf(ts))}
            ${alert ? html`<span class="absolute right-1.5 top-1.5 h-1.5 w-1.5 rounded-full bg-warning" aria-hidden="true"></span>` : nothing}
          </lion-button>

          <lion-button class="u-focus group flex h-9 items-center rounded-control px-3 text-ink transition-colors duration-120 hover:bg-raised"
            title=${this.now.toString()} aria-label=${`${this.time()}, ${this.date()}`}>
            <span class="flex items-baseline gap-2">
              <span class="font-mono text-[13px] font-medium tabular-nums tracking-tight">${this.time()}</span>
              <span class="hidden text-[11px] text-subtle sm:inline">${this.date()}</span>
            </span>
          </lion-button>

          <lion-button data-action="peek" aria-label="Show desktop" title="Show desktop"
            aria-pressed=${this.machine.desktopPeeked ? "true" : "false"}
            class="hidden h-9 w-9 items-center justify-center rounded-control transition-colors duration-120 md:flex ${this.machine.desktopPeeked ? "bg-raised text-ink" : "text-muted hover:bg-raised hover:text-ink"}">
            ${peekGlyph()}
          </lion-button>
        </div>
      </div>
      ${this.renderMenu()}
    `;
  }
}

if (!customElements.get("liteos-dock")) customElements.define("liteos-dock", LiteOSDock);

declare global {
  interface HTMLElementTagNameMap {
    "liteos-dock": LiteOSDock;
  }
}
