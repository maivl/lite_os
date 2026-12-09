import { html, nothing } from "lit";
import { LiteElement } from "./lite-element";
import type { Machine } from "../machine";
import { gitGlyph } from "./sticker-icons";

/**
 * <liteos-note-git> — settings for mirroring notes into a git repo inside the
 * guest, plus a small sync log.
 *
 * The page never touches the filesystem: `repoPath` is a path in the guest, and
 * every read/write runs through Machine.exec, which spawns a subprocess there.
 * This panel only edits the few fields and triggers the two manual actions.
 */
export class LiteOSNoteGit extends LiteElement {
  static properties = {
    machine: { attribute: false },
  };

  declare machine: Machine;

  private bound?: Machine;
  private re = () => this.requestUpdate();

  connectedCallback() {
    super.connectedCallback();
    this.addEventListener("click", this.onClick);
    this.addEventListener("change", this.onChange);
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    this.removeEventListener("click", this.onClick);
    this.removeEventListener("change", this.onChange);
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
    const m = this.machine;
    if (!m) return;
    const el = e.target as HTMLElement;
    if (el.closest("[data-action]")?.getAttribute("data-action") === "close") { m.closeNoteGit(); return; }
    const btn = el.closest<HTMLElement>("[data-action]");
    if (!btn) return;
    if (btn.dataset.action === "close") m.closeNoteGit();
    else if (btn.dataset.action === "sync") void m.gitSyncAll();
    else if (btn.dataset.action === "pull") void m.gitPullNotes();
  };

  /** Commit a field on change (blur/Enter), so typing does not reset the caret. */
  private onChange = (e: Event) => {
    const el = e.target as HTMLInputElement;
    const key = el.dataset.field;
    if (!key) return;
    if (key === "autoCommit" || key === "autoSync") {
      this.machine.updateGit({ [key]: el.checked } as never);
      return;
    }
    this.machine.updateGit({ [key]: el.value } as never);
  };

  render() {
    const m = this.machine;
    if (!m || !m.noteGitOpen) return nothing;
    const g = m.git;
    const field = (key: keyof typeof g, label: string, placeholder: string, mono = false) => html`
      <label class="flex flex-col gap-1">
        <span class="text-[11px] font-medium text-muted">${label}</span>
        <input type="text" .value=${String(g[key] ?? "")} data-field=${key} placeholder=${placeholder} spellcheck="false"
          class="h-8 rounded-control border border-line bg-sunken px-2 text-[12px] text-ink outline-none transition-colors duration-120 focus:border-line-strong ${mono ? "font-mono text-[11px]" : ""}" />
      </label>
    `;

    return html`
      <div class="fixed inset-0 z-[210]">
        <div class="absolute inset-0 bg-scrim" data-action="close" aria-hidden="true"></div>

        <div role="dialog" aria-modal="true" aria-label="Notes git"
          class="animate-popover-in absolute bottom-[calc(var(--k-dock-h)+12px)] right-4 flex w-[380px] max-h-[calc(100%-var(--k-dock-h)-28px)] flex-col overflow-hidden rounded-panel border border-line bg-surface shadow-popup sm:right-6">

          <div class="flex shrink-0 items-center gap-2 border-b border-line pl-4 pr-2.5 py-2.5">
            <span class="text-muted [&_svg]:h-4 [&_svg]:w-4">${gitGlyph()}</span>
            <span class="flex-1 text-[13px] font-medium text-ink">Notes git</span>
            <lion-button data-action="close" aria-label="Close" title="Close"
              class="ml-0.5 flex h-7 w-7 items-center justify-center rounded-control text-muted transition-colors duration-120 hover:bg-raised hover:text-ink">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" class="h-3.5 w-3.5"><path d="M7 7l10 10M17 7L7 17" /></svg>
            </lion-button>
          </div>

          <div class="u-scrollbar min-h-0 flex-1 overflow-y-auto px-4 py-3.5">
            <div class="flex flex-col gap-2.5">
              ${field("repoPath", "Storage location", "/home/user/notes", true)}
              ${field("subdir", "Subfolder", "notes", true)}
              ${field("branch", "Branch", "main", true)}

              <label class="mt-1 flex items-center gap-2">
                <input type="checkbox" .checked=${g.autoCommit} data-field="autoCommit"
                  class="h-3.5 w-3.5 rounded border-line accent-[var(--k-accent)]" />
                <span class="text-[12px] text-ink">Commit each save automatically</span>
              </label>

              <label class="flex items-center gap-2">
                <input type="checkbox" .checked=${g.autoSync} data-field="autoSync"
                  class="h-3.5 w-3.5 rounded border-line accent-[var(--k-accent)]" />
                <span class="text-[12px] text-ink">Auto-sync edits to <span class="font-mono">.md</span> files</span>
              </label>

              <div class="rounded-control border border-line bg-sunken px-2.5 py-2">
                <div class="flex items-center gap-1.5">
                  <span class="h-1.5 w-1.5 shrink-0 rounded-full" style=${`background:${m.gitWatching ? "oklch(0.62 0.16 150)" : "oklch(0.7 0 0)"}`}></span>
                  <span class="text-[11px] font-medium text-ink">${m.gitWatching ? "Watching for changes" : "Not watching"}</span>
                </div>
                <div class="mt-1 truncate font-mono text-[10px] text-subtle">${m.git.repoPath.trim() || "no repo configured"}${m.git.subdir ? `/${m.git.subdir}` : ""}</div>
                <div class="mt-0.5 text-[10px] leading-relaxed text-subtle">
                  Edits made to <span class="font-mono">.md</span> files in the guest appear on the desk within a few seconds. New files become new notes.
                </div>
              </div>

              <div class="mt-1 flex items-center gap-2">
                <lion-button data-action="sync" ?disabled=${m.gitBusy}
                  class="h-8 rounded-control bg-accent px-3 text-[12px] font-medium text-accent-ink transition-[filter] duration-120 hover:brightness-105 disabled:opacity-50">
                  Push all notes
                </lion-button>
                <lion-button data-action="pull" ?disabled=${m.gitBusy}
                  class="h-8 rounded-control border border-line px-3 text-[12px] font-medium text-muted transition-colors duration-120 hover:border-line-strong hover:bg-raised hover:text-ink disabled:opacity-50">
                  Pull
                </lion-button>
              </div>

              <p class="text-[11px] leading-relaxed text-subtle">
                Notes are written as <span class="font-mono">.md</span> into the storage location inside the guest.
                The repo is created on first push if it does not exist.
              </p>

              ${m.gitLog.length ? html`
                <div class="mt-1 rounded-control bg-sunken px-2.5 py-2">
                  <pre class="u-scrollbar max-h-32 overflow-y-auto whitespace-pre-wrap break-words font-mono text-[10px] leading-relaxed text-muted">${m.gitLog.join("\n")}</pre>
                </div>
              ` : nothing}
            </div>
          </div>
        </div>
      </div>
    `;
  }
}

if (!customElements.get("liteos-note-git")) customElements.define("liteos-note-git", LiteOSNoteGit);

declare global {
  interface HTMLElementTagNameMap {
    "liteos-note-git": LiteOSNoteGit;
  }
}
