import { html, nothing } from "lit";
import { MachineElement } from "./machine-element";
import type { Machine } from "../machine";
import { gitGlyph } from "./sticker-icons";
import { closeButton, popoverPanel, textField, checkField } from "./ui";

/**
 * <liteos-note-git> — settings for mirroring notes into a git repo inside the
 * guest, plus a small sync log.
 *
 * The page never touches the filesystem: `repoPath` is a path in the guest, and
 * every read/write runs through Machine.exec, which spawns a subprocess there.
 * This panel only edits the few fields and triggers the two manual actions.
 */
export class LiteOSNoteGit extends MachineElement {
  static properties = {
    machine: { attribute: false },
  };

  declare machine: Machine;

  connectedCallback() {
    super.connectedCallback();
    this.addEventListener("click", this.onClick);
    this.addEventListener("change", this.onChange);
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    this.removeEventListener("click", this.onClick);
    this.removeEventListener("change", this.onChange);
  }

  private onClick = (e: Event) => {
    const m = this.machine;
    if (!m) return;
    const btn = (e.target as HTMLElement).closest<HTMLElement>("[data-action]");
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

    const header = html`
      <span class="text-muted [&_svg]:h-4 [&_svg]:w-4">${gitGlyph()}</span>
      <span class="flex-1 text-[13px] font-medium text-ink">Notes git</span>
      ${closeButton({ label: "Close" })}
    `;

    const body = html`
      <div class="flex flex-col gap-2.5 px-4 py-3.5">
        ${textField({ field: "repoPath", label: "Storage location", value: String(g.repoPath ?? ""), placeholder: "/home/user/notes", mono: true })}
        ${textField({ field: "subdir", label: "Subfolder", value: String(g.subdir ?? ""), placeholder: "notes", mono: true })}
        ${textField({ field: "branch", label: "Branch", value: String(g.branch ?? ""), placeholder: "main", mono: true })}

        ${checkField({ field: "autoCommit", checked: g.autoCommit, label: "Commit each save automatically", class: "mt-1" })}
        ${checkField({ field: "autoSync", checked: g.autoSync, label: html`Auto-sync edits to <span class="font-mono">.md</span> files` })}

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
    `;

    return popoverPanel({ label: "Notes git", width: "w-[380px]", z: "z-[210]", header, body });
  }
}

if (!customElements.get("liteos-note-git")) customElements.define("liteos-note-git", LiteOSNoteGit);

declare global {
  interface HTMLElementTagNameMap {
    "liteos-note-git": LiteOSNoteGit;
  }
}
