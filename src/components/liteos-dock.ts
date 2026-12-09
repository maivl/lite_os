import { html, nothing } from "lit";
import { LiteElement } from "./lite-element";
import type { Machine } from "../machine";
import { kickoffMark, networkGlyph, peekGlyph, terminalGlyph } from "./icons";
import { stickerGlyph, gitGlyph } from "./sticker-icons";
import { labelOf, toneOf } from "../status";

interface MenuItem {
  label: string;
  action: () => void;
  disabled?: boolean;
}

interface MenuState {
  x: number;
  y: number;
  items: MenuItem[];
}

/**
 * <liteos-dock> — the bottom panel: launcher, the terminal's task button, the
 * network indicator and the clock.
 *
 * Takes the machine, renders from it, and sends every click back through it:
 * no state lives here except the clock's own tick.
 */
export class LiteOSDock extends LiteElement {
  static properties = {
    machine: { attribute: false },
  };

  declare machine: Machine;

  private now = new Date();
  private tick: ReturnType<typeof setInterval> | null = null;
  private bound?: Machine;
  private re = () => this.requestUpdate();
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
    this.bound?.removeEventListener("change", this.re);
  }

  updated(changed: Map<string, unknown>) {
    if (changed.has("machine") && this.machine && this.machine !== this.bound) {
      this.bound?.removeEventListener("change", this.re);
      this.bound = this.machine;
      this.machine.addEventListener("change", this.re);
    }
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
    if (btn.dataset.action === "task") m.toggleTask();
    else if (btn.dataset.action === "network") m.toggleSettings();
    else if (btn.dataset.action === "stickers") m.newNote();
  };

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
    if ((e.target as HTMLElement).closest("[data-menu-root]")) return;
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

  private time = () => this.now.toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit", hour12: false });
  private date = () => this.now.toLocaleDateString("en-US", { weekday: "short", day: "numeric", month: "short" });

  render() {
    const m = this.machine;
    if (!m) return nothing;
    const active = m.taskActive;
    const ts = m.tsStatus.state;
    const alert = ts === "needs-login" || ts === "needs-approval" || !!m.netDown;

    return html`
      <div class="relative z-[100] shrink-0 border-t border-line bg-surface">
        <div class="mx-auto flex h-dock max-w-[1180px] items-center gap-1 px-3">
          <lion-button aria-label="Applications" title="Applications"
            class="flex h-9 w-9 items-center justify-center rounded-control text-ink transition-colors duration-120 hover:bg-raised">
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

          <lion-button aria-label="Show desktop" title="Show desktop"
            class="hidden h-9 w-9 items-center justify-center rounded-control text-muted transition-colors duration-120 hover:bg-raised hover:text-ink md:flex">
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
