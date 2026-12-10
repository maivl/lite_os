import { html, nothing } from "lit";
import "@lion/radio-group/define";
import { MachineElement } from "./machine-element";
import type { Machine } from "../machine";
import { WISP_CHOICES, wispUrlOf } from "../network";
import { noteFilename } from "../git-settings";
import { labelOf, toneOf } from "../status";
import { checkGlyph } from "./icons";
import { gridGlyph, stackGlyph } from "./sticker-icons";
import { closeButton, popoverPanel } from "./ui";

/**
 * <liteos-settings> — the network panel: which Wisp server carries the guest's
 * internet, and the state of the tailnet.
 *
 * Renders nothing while closed; the machine's `settingsOpen` decides.
 *
 * The scrim and the panel live in ONE fixed, z-indexed wrapper instead of being
 * two `fixed` siblings under a `display: contents` host. As siblings their
 * paint order did not follow their z-index, and the full-screen scrim landed on
 * top of the panel — every control in it, the close button included, was
 * unclickable. Nesting them makes the panel paint above the scrim by order.
 */
export class LiteOSSettings extends MachineElement {
  static properties = {
    machine: { attribute: false },
  };

  declare machine: Machine;

  private opened = false;
  /** Whether the archived-note list is expanded. */
  private showArchived = false;

  connectedCallback() {
    super.connectedCallback();
    this.addEventListener("click", this.onClick);
    this.addEventListener("model-value-changed", this.onWispChange as EventListener);
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    this.removeEventListener("click", this.onClick);
    this.removeEventListener("model-value-changed", this.onWispChange as EventListener);
  }

  updated(changed: Map<string, unknown>) {
    super.updated(changed);
    const group = this.querySelector<HTMLElement & { modelValue?: string }>("lion-radio-group");
    if (group && group.modelValue !== this.machine?.wispChoice) {
      group.modelValue = this.machine?.wispChoice ?? "";
    }
  }

  private onClick = (e: Event) => {
    const m = this.machine;
    if (!m) return;

    // A Wisp row is one click target. Lion only selects when its own native
    // input is clicked, and its label slot does not forward clicks to it, so
    // the row drives the input and lets Lion handle the rest.
    const row = (e.target as HTMLElement).closest<HTMLElement>("[data-wisp]");
    if (row) {
      const input = row.querySelector<HTMLInputElement>("input[type=radio]");
      if (input && !input.checked) input.click();
      return;
    }

    const btn = (e.target as HTMLElement).closest<HTMLElement>("[data-action]");
    if (!btn) return;
    switch (btn.dataset.action) {
      case "close": m.closeSettings(); break;
      case "login": m.openTsLogin(); this.opened = true; this.requestUpdate(); break;
      case "logout": void m.logoutTailscale(); break;
      case "restart": m.restart(); break;
      case "arrange-grid": m.arrangeNotesGrid(); break;
      case "arrange-stack": m.stackNotesCorner(); break;
      case "restore-note": {
        const id = btn.dataset.id;
        if (id) m.restoreSticker(id);
        break;
      }
      case "show-archived": this.showArchived = !this.showArchived; this.requestUpdate(); break;
    }
  };

  /** Lion reports a new pick through model-value-changed on the group. */
  private onWispChange = (e: Event) => {
    const value = (e.target as HTMLElement & { modelValue?: string }).modelValue;
    if (value) this.machine.selectWisp(value);
  };

  /**
   * Archived notes: off the desk, kept in the repo. The list stays collapsed
   * until it holds something, so the panel does not grow an empty section.
   */
  private renderArchive() {
    const m = this.machine;
    const archived = m.archivedNotes;
    if (!archived.length) return nothing;
    const open = this.showArchived;

    return html`
      <div class="flex items-baseline justify-between border-t border-line px-4 pb-1 pt-3.5">
        <span class="text-[12px] font-medium text-ink">Archived</span>
        <button type="button" data-action="show-archived"
          class="font-mono text-[10px] text-subtle transition-colors duration-120 hover:text-ink">
          ${archived.length} note${archived.length === 1 ? "" : "s"} · ${open ? "hide" : "show"}
        </button>
      </div>

      ${open ? html`
        <section class="flex flex-col gap-1 px-4 pb-4 pt-1.5">
          ${archived.map((s) => html`
            <div class="flex items-center gap-2 rounded-control border border-line px-2.5 py-1.5">
              <span class="min-w-0 flex-1 truncate text-[11px] text-muted">${s.text.split("\n")[0].replace(/^#+\s*/, "") || noteFilename(s.id)}</span>
              <lion-button data-action="restore-note" data-id=${s.id} title="Put this note back on the desk"
                class="shrink-0 rounded-chip bg-raised px-2 py-0.5 text-[11px] font-medium text-muted transition-colors duration-120 hover:bg-accent-soft hover:text-ink">
                Restore
              </lion-button>
            </div>
          `)}
        </section>
      ` : nothing}
    `;
  }

  render() {
    const m = this.machine;
    if (!m || !m.settingsOpen) return nothing;
    const ts = m.tsStatus;
    const current = wispUrlOf(m.wispChoice);
    const known = WISP_CHOICES.some((c) => c.url === current);
    const pending = current !== m.bootedWisp;

    const header = html`
      <span class="h-1.5 w-1.5 shrink-0 rounded-full" style=${`background:${toneOf(ts.state)}`}></span>
      <span class="flex-1 text-[13px] font-medium text-ink">Network</span>
      <span class="rounded-chip bg-raised px-1.5 py-0.5 font-mono text-[10px] uppercase tracking-wide text-muted">${labelOf[ts.state]}</span>
      ${closeButton({ label: "Close network panel" })}
    `;

    const body = html`
      <section class="flex flex-col gap-2.5 px-4 py-3.5">
        <div class="flex items-baseline justify-between">
          <span class="text-[12px] font-medium text-ink">Wisp server</span>
          <span class="font-mono text-[10px] text-subtle">guest network</span>
        </div>

        <lion-radio-group name="wisp" role="radiogroup" aria-label="Wisp server">
          ${WISP_CHOICES.map((c) => html`
            <lion-radio .choiceValue=${c.id} data-wisp>
              <span slot="label" class="block min-w-0">
                <span class="block text-[12px] font-medium text-ink">${c.label}</span>
                <span class="mt-0.5 block text-[11px] leading-snug text-subtle">${c.note}</span>
              </span>
            </lion-radio>
          `)}
        </lion-radio-group>

        ${known ? nothing : html`
          <div class="rounded-control border border-line px-2.5 py-2">
            <span class="block text-[12px] font-medium text-ink">Custom server</span>
            <span class="mt-0.5 block truncate font-mono text-[10px] text-subtle">${current}</span>
          </div>
        `}

        ${pending ? html`
          <div class="flex items-center gap-2 rounded-control bg-raised px-2.5 py-2">
            <span class="flex-1 text-[11px] leading-snug text-muted">Applies on the next boot.</span>
            <lion-button data-action="restart"
              class="shrink-0 rounded-chip bg-accent px-2.5 py-1 text-[11px] font-medium text-accent-ink transition-[filter] duration-120 hover:brightness-105">
              Restart
            </lion-button>
          </div>
        ` : nothing}
      </section>

      <div class="flex items-baseline justify-between border-t border-line px-4 pb-1 pt-3.5">
        <span class="text-[12px] font-medium text-ink">Notes on the desk</span>
        <span class="font-mono text-[10px] text-subtle">${m.deskNotes.length} note${m.deskNotes.length === 1 ? "" : "s"}</span>
      </div>

      <section class="flex flex-col gap-2 px-4 pb-4 pt-1.5">
        <div class="flex items-center gap-2">
          <lion-button data-action="arrange-grid" ?disabled=${!m.deskNotes.length}
            class="flex h-8 flex-1 items-center justify-center gap-1.5 rounded-control border border-line px-2.5 text-[12px] font-medium text-muted transition-colors duration-120 hover:border-line-strong hover:bg-raised hover:text-ink disabled:cursor-default disabled:opacity-40">
            ${gridGlyph()}<span>Spread out</span>
          </lion-button>
          <lion-button data-action="arrange-stack" ?disabled=${!m.deskNotes.length}
            class="flex h-8 flex-1 items-center justify-center gap-1.5 rounded-control border border-line px-2.5 text-[12px] font-medium text-muted transition-colors duration-120 hover:border-line-strong hover:bg-raised hover:text-ink disabled:cursor-default disabled:opacity-40">
            ${stackGlyph()}<span>Stack top-right</span>
          </lion-button>
        </div>
        <p class="text-[11px] leading-relaxed text-subtle">
          Spread out lays notes in a grid; Stack piles them in the top-right corner. Both keep creation order as the stacking order.
        </p>
      </section>

      ${this.renderArchive()}

      <div class="flex items-baseline justify-between border-t border-line px-4 pb-1 pt-3.5">
        <span class="text-[12px] font-medium text-ink">Tailscale</span>
      </div>

      <section class="flex flex-col gap-3 px-4 pb-4 pt-1.5">
        ${ts.state === "off" ? html`<p class="text-[13px] leading-relaxed text-muted">Tailscale is not enabled.</p>` : nothing}
        ${ts.state === "loading" ? html`<p class="text-[13px] leading-relaxed text-muted">Starting the node.</p>` : nothing}

        ${ts.state === "needs-login" ? html`
          <p class="text-[13px] leading-relaxed text-ink">Log in to add this device to your tailnet.</p>
          <lion-button data-action="login"
            class="h-9 rounded-control bg-accent px-3 text-[13px] font-medium text-accent-ink transition-[filter,transform] duration-120 hover:brightness-105 active:scale-[0.99]">
            ${this.opened ? "Open the login page again" : "Log in"}
          </lion-button>
          <p class="text-[11px] leading-relaxed text-subtle">
            ${this.opened
              ? "Authorize the device in the tab that opened. This panel turns green on its own once the node connects."
              : "Opens the OAuth page in a new tab. The device connects by itself once you approve it there."}
          </p>
        ` : nothing}

        ${ts.state === "starting" ? html`<p class="text-[13px] leading-relaxed text-muted">Connecting to the tailnet.</p>` : nothing}

        ${ts.state === "needs-approval" ? html`
          <p class="text-[13px] leading-relaxed text-ink">This machine is registered and waits for an admin to approve it in the tailnet.</p>
          <p class="text-[11px] leading-relaxed text-subtle">
            Open the Tailscale admin console, find <span class="font-mono text-muted">${ts.name || "this machine"}</span>, and approve it. The node connects on its own once it is.
          </p>
        ` : nothing}

        ${ts.state === "running" ? html`
          <div class="flex items-center gap-2">
            ${checkGlyph()}
            <span class="text-[13px] font-medium text-ink">Connected${ts.name ? ` as ${ts.name}` : ""}</span>
          </div>
          ${ts.address ? html`<p class="rounded-control bg-sunken px-2.5 py-1.5 font-mono text-[12px] text-ink">${ts.address}</p>` : nothing}
          ${ts.onlinePeers && ts.onlinePeers > 0 ? html`<p class="text-[12px] text-muted">${ts.onlinePeers} peer${ts.onlinePeers === 1 ? "" : "s"} online</p>` : nothing}
          <lion-button data-action="logout"
            class="mt-0.5 h-8 self-start rounded-control border border-line px-3 text-[12px] font-medium text-muted transition-colors duration-120 hover:border-line-strong hover:bg-raised hover:text-ink">
            Log out
          </lion-button>
        ` : nothing}

        ${ts.state === "error" ? html`<p class="text-[13px] leading-relaxed text-negative">${ts.error || "Something went wrong."}</p>` : nothing}
        ${ts.state === "stopped" ? html`<p class="text-[13px] leading-relaxed text-muted">The node is stopped.</p>` : nothing}
      </section>
    `;

    return popoverPanel({ label: "Network", width: "w-[336px]", header, body });
  }
}

if (!customElements.get("liteos-settings")) customElements.define("liteos-settings", LiteOSSettings);

declare global {
  interface HTMLElementTagNameMap {
    "liteos-settings": LiteOSSettings;
  }
}
