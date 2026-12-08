import { html, nothing } from "lit";
import { LiteElement } from "./lite-element";
import type { Machine } from "../machine";
import { kickoffMark, networkGlyph, peekGlyph, terminalGlyph } from "./icons";
import { labelOf, toneOf } from "../status";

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


  connectedCallback() {
    super.connectedCallback();
    this.tick = setInterval(() => {
      this.now = new Date();
      this.requestUpdate();
    }, 1000);
    this.addEventListener("click", this.onClick);
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    if (this.tick) clearInterval(this.tick);
    this.removeEventListener("click", this.onClick);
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
    const btn = (e.target as HTMLElement).closest<HTMLElement>("[data-action]");
    if (!btn) return;
    const m = this.machine;
    if (btn.dataset.action === "task") m.toggleTask();
    else if (btn.dataset.action === "network") m.toggleSettings();
  };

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
    `;
  }
}

if (!customElements.get("liteos-dock")) customElements.define("liteos-dock", LiteOSDock);

declare global {
  interface HTMLElementTagNameMap {
    "liteos-dock": LiteOSDock;
  }
}
