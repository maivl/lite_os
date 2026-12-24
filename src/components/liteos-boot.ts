import { html, nothing } from "lit";
import { MachineElement } from "./machine-element";
import { appIcon } from "./logo";
import type { Machine } from "../machine";

/**
 * <liteos-boot> — the boot overlay: a spinner that doubles as a progress ring,
 * the phase's one-line status, and the last few lines the kernel printed.
 *
 * Renders nothing once the machine is ready; the element stays in the tree so
 * it can show again on a reload without the shell having to manage it.
 */
export class LiteOSBoot extends MachineElement {
  static properties = {
    machine: { attribute: false },
  };

  declare machine: Machine;

  render() {
    const m = this.machine;
    if (!m || m.phase === "ready") return nothing;

    const progress = m.phase === "error" ? 100 : m.bootProgress;
    const logs = m.bootLogs.slice(-4);

    return html`
      <div class="fixed inset-0 z-[999] flex flex-col items-center justify-center bg-white">
        <div class="absolute inset-0 bg-[radial-gradient(80%_55%_at_50%_32%,rgba(74,123,242,0.1),transparent_70%)]" aria-hidden="true"></div>

        <div class="relative flex flex-col items-center">
          <div class="relative mb-6 flex h-24 w-24 items-center justify-center">
            <span class="absolute inset-0 rounded-full border border-black/10"></span>
            <span class="animate-mark-spin absolute inset-0 rounded-full border-2 border-transparent [border-top-color:#4a7bf2]"></span>
            <span class="h-14 w-14 [filter:drop-shadow(0_6px_16px_rgba(74,123,242,0.3))]">${appIcon("boot")}</span>
          </div>

          <p class="mb-1 text-[18px] font-semibold tracking-tight text-[#14161b]">lite_os</p>
          <p class="mb-7 font-mono text-[10px] uppercase tracking-[0.18em] text-black/45">Alpine Linux · aarch64</p>

          <p class="mb-2 text-[12px] font-medium text-black/70">${m.bootStatus}</p>
          <div class="flex w-60 items-center gap-3">
            <div class="h-[3px] flex-1 overflow-hidden rounded-full bg-black/10"
              role="progressbar" aria-valuenow=${Math.round(progress)} aria-valuemin="0" aria-valuemax="100" aria-label="Boot progress">
              <div class="h-full rounded-full bg-[#4a7bf2] transition-[width] duration-120 ease-sharp"
                style=${`width:${Math.max(progress, 4)}%`}></div>
            </div>
            <span class="w-8 shrink-0 text-right font-mono text-[10px] tabular-nums text-black/50">${Math.round(progress)}%</span>
          </div>
        </div>

        <div class="absolute inset-x-0 bottom-0 max-h-48 overflow-hidden px-7 pb-6 font-mono text-[11px] leading-relaxed text-black/35">
          ${logs.map((l) => html`
            <div class="truncate border-t border-black/10 pt-1 first:border-t-0">
              <span class="mr-2 select-none text-black/20">›</span>${l}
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
