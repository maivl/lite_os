import { html, nothing } from "lit";
import { LiteElement } from "./lite-element";

/**
 * <liteos-boot> — the boot overlay: a spinner that doubles as a progress ring,
 * the phase's one-line status, and the last few lines the kernel printed.
 *
 * Renders nothing once the machine is ready; the element stays in the tree so
 * it can show again on a reload without the shell having to manage it.
 */
export class LiteOSBoot extends LiteElement {
  static properties = {
    machine: { attribute: false },
  };

  declare machine: import("../machine").Machine;

  private re = () => this.requestUpdate();
  private bound?: import("../machine").Machine;


  disconnectedCallback() {
    super.disconnectedCallback();
    this.bound?.removeEventListener("change", this.re);
  }

  updated(changed: Map<string, unknown>) {
    if (changed.has("machine") && this.machine && this.machine !== this.bound) {
      this.bound?.removeEventListener("change", this.re);
      this.bound = this.machine;
      this.machine.addEventListener("change", this.re);
    }
  }

  render() {
    const m = this.machine;
    if (!m || m.phase === "ready") return nothing;

    const progress = m.phase === "error" ? 100 : m.bootProgress;
    const logs = m.bootLogs.slice(-4);

    return html`
      <div class="animate-boot-in fixed inset-0 z-[999] flex flex-col items-center justify-center bg-canvas">
        <div class="absolute inset-0 bg-[radial-gradient(120%_80%_at_50%_0%,var(--k-accent-wash),transparent_60%)]" aria-hidden="true"></div>

        <div class="relative flex flex-col items-center">
          <div class="relative mb-9 flex h-16 w-16 items-center justify-center">
            <span class="absolute inset-0 rounded-full border border-line"></span>
            <span class="animate-mark-spin absolute inset-0 rounded-full border-2 border-transparent [border-top-color:var(--k-accent)]"></span>
            <span class="font-mono text-[10px] tabular-nums tracking-tight text-muted">${Math.round(progress)}%</span>
          </div>

          <p class="mb-1.5 text-[13px] font-medium tracking-tight text-ink">${m.bootStatus}</p>
          <p class="mb-7 font-mono text-[10px] uppercase tracking-[0.18em] text-subtle">Alpine Linux · aarch64</p>

          <div class="h-[3px] w-60 overflow-hidden rounded-full bg-line"
            role="progressbar" aria-valuenow=${Math.round(progress)} aria-valuemin="0" aria-valuemax="100" aria-label="Boot progress">
            <div class="h-full rounded-full bg-accent transition-[width] duration-240 ease-sharp"
              style=${`width:${Math.max(progress, 4)}%`}></div>
          </div>
        </div>

        <div class="absolute inset-x-0 bottom-0 max-h-48 overflow-hidden px-7 pb-6 font-mono text-[11px] leading-relaxed text-subtle">
          ${logs.map((l) => html`
            <div class="truncate border-t border-line pt-1 first:border-t-0">
              <span class="mr-2 select-none text-faint">›</span>${l}
            </div>
          `)}
        </div>
      </div>
    `;
  }
}

if (!customElements.get("liteos-boot")) customElements.define("liteos-boot", LiteOSBoot);

declare global {
  interface HTMLElementTagNameMap {
    "liteos-boot": LiteOSBoot;
  }
}
