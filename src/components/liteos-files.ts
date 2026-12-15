import { html, nothing } from "lit";
import { WindowElement } from "./window-element";
import { xGlyph } from "./ui";
import type { Machine, UploadJob } from "../machine";
import { crumbs, formatSize, formatTime, joinPath, type FileEntry } from "../files";
import { filesGlyph } from "./icons";

/**
 * <liteos-files> — a small file manager over the guest's filesystem.
 *
 * Window geometry and dragging come from {@link WindowElement}. All disk work
 * goes through the machine, which runs shell commands in the guest; this
 * element only draws a listing and turns gestures (click, drag-drop, file
 * picker, context menu) into calls.
 */
export class LiteOSFiles extends WindowElement {
  static properties = {
    machine: { attribute: false },
  };

  declare machine: Machine;

  private menu: { x: number; y: number; name: string } | null = null;
  private renaming: string | null = null;
  private confirmingDelete = false;
  private dragDepth = 0;

  /** Offset from the terminal's centre, so both windows are readable at once. */
  protected override get centerOffset() {
    return { x: 40, y: -20 };
  }

  connectedCallback() {
    super.connectedCallback();
    this.addEventListener("click", this.onClick);
    this.addEventListener("contextmenu", this.onContextMenu);
    this.addEventListener("dblclick", this.onDoubleClick);
    this.addEventListener("focusout", this.onRenameBlur);
    this.addEventListener("keydown", this.onKeyDown);
    this.addEventListener("dragenter", this.onDragEnter);
    this.addEventListener("dragover", this.onDragOver);
    this.addEventListener("dragleave", this.onDragLeave);
    this.addEventListener("drop", this.onDrop);
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    this.removeEventListener("click", this.onClick);
    this.removeEventListener("contextmenu", this.onContextMenu);
    this.removeEventListener("dblclick", this.onDoubleClick);
    this.removeEventListener("focusout", this.onRenameBlur);
    this.removeEventListener("keydown", this.onKeyDown);
    this.removeEventListener("dragenter", this.onDragEnter);
    this.removeEventListener("dragover", this.onDragOver);
    this.removeEventListener("dragleave", this.onDragLeave);
    this.removeEventListener("drop", this.onDrop);
  }

  updated(changed: Map<string, unknown>) {
    super.updated(changed);
    this.syncGeometry();
  }

  // ── interaction ──────────────────────────────────────────
  private onDoubleClick = (e: MouseEvent) => {
    const row = (e.target as HTMLElement).closest<HTMLElement>("[data-row]");
    if (!row) return;
    const name = row.dataset.row;
    if (!name) return;
    e.stopPropagation();
    void this.openEntry(name);
  };

  /**
   * What a double click does. Never a download: a folder opens, an executable
   * runs in a new terminal, and anything else opens in the viewer.
   */
  private async openEntry(name: string) {
    const m = this.machine;
    const entry = m.fileEntry(name);
    if (!entry) return;
    if (entry.dir) {
      await m.filesLoad(joinPath(m.filesPath, name));
    } else if (entry.exec) {
      m.filesRun(name);
    } else {
      await m.openViewer(joinPath(m.filesPath, name));
    }
  }

  private onClick = (e: MouseEvent) => {
    const m = this.machine;
    if (!m) return;
    const el = e.target as HTMLElement;

    const menuItem = el.closest<HTMLElement>("[data-menu-item]");
    if (menuItem) {
      const action = menuItem.dataset.menuItem;
      const name = this.menu?.name ?? "";
      this.closeMenu();
      this.runMenu(action ?? "", name);
      return;
    }

    const act = el.closest<HTMLElement>("[data-act]")?.dataset.act;
    if (act) {
      e.stopPropagation();
      switch (act) {
        case "close": m.closeFiles(); break;
        case "up": void m.filesUp(); break;
        case "refresh": void m.filesRefresh(); break;
        case "new-folder": void m.filesNewFolder(); break;
        case "pick": this.pickFiles(); break;
        case "crumb": {
          const path = el.closest<HTMLElement>("[data-path]")?.dataset.path;
          if (path) void m.filesLoad(path);
          break;
        }
        case "select-all": m.filesSelectAll(); break;
        case "delete": void this.deleteSelected(); break;
        case "clear-uploads": m.filesClearUploads(); break;
      }
      return;
    }

    // Clicking a row selects it; clicking empty area clears the selection.
    const row = el.closest<HTMLElement>("[data-row]");
    if (row) {
      const name = row.dataset.row ?? "";
      const additive = e.metaKey || e.ctrlKey || e.shiftKey;
      if (additive) m.filesSetSelected(name, !m.filesSelected.has(name));
      else {
        const only = m.filesSelected.size === 1 && m.filesSelected.has(name);
        m.filesClearSelection();
        if (!only) m.filesSetSelected(name, true);
      }
      this.confirmingDelete = false;
      return;
    }
    if (!el.closest("[data-keep-selection]")) {
      m.filesClearSelection();
      this.confirmingDelete = false;
    }
  };

  private async deleteSelected() {
    const m = this.machine;
    const names = [...m.filesSelected];
    if (!names.length) {
      const one = this.menu?.name;
      if (one) await m.filesDelete([one]);
      return;
    }
    if (!this.confirmingDelete) {
      this.confirmingDelete = true;
      this.requestUpdate();
      setTimeout(() => {
        if (this.confirmingDelete) { this.confirmingDelete = false; this.requestUpdate(); }
      }, 4000);
      return;
    }
    this.confirmingDelete = false;
    await m.filesDelete(names);
  }

  private runMenu(action: string, name: string) {
    const m = this.machine;
    switch (action) {
      case "open": void this.openEntry(name); break;
      case "view": void m.openViewer(joinPath(m.filesPath, name)); break;
      case "run": m.filesRun(name); break;
      case "download": void m.filesDownload(name); break;
      case "rename": this.startRename(name); break;
      case "delete": void m.filesDelete([name]); break;
    }
  }

  private startRename(name: string) {
    this.renaming = name;
    this.requestUpdate();
    requestAnimationFrame(() => {
      const input = this.querySelector<HTMLInputElement>("[data-rename-input]");
      input?.focus();
      input?.select();
    });
  }

  /**
   * Leaving the field commits the rename. `change` alone was not enough: it only
   * fires when the value differs, so clicking elsewhere without editing left the
   * input on screen forever. Escape cancels first, and its null state makes this
   * a no-op. focusout bubbles, unlike blur.
   */
  private onRenameBlur = async (e: FocusEvent) => {
    const input = e.target as HTMLInputElement;
    if (!input.matches?.("[data-rename-input]")) return;
    const name = this.renaming;
    if (!name) return;
    this.renaming = null;
    await this.machine.filesRename(name, input.value);
    this.requestUpdate();
  };

  private onKeyDown = (e: KeyboardEvent) => {
    const input = e.target as HTMLElement;
    if (input.matches("[data-rename-input]")) {
      if (e.key === "Escape") {
        this.renaming = null;
        this.requestUpdate();
      } else if (e.key === "Enter") {
        (input as HTMLInputElement).blur();
      }
      return;
    }
    if (e.key === "Escape") {
      if (this.menu) { this.closeMenu(); e.stopPropagation(); }
      else this.machine.filesClearSelection();
    } else if ((e.key === "Delete" || e.key === "Backspace") && this.machine.filesSelected.size) {
      e.preventDefault();
      void this.deleteSelected();
    }
  };

  private onContextMenu = (e: MouseEvent) => {
    const row = (e.target as HTMLElement).closest<HTMLElement>("[data-row]");
    if (!row) return;
    e.preventDefault();
    e.stopPropagation();
    const name = row.dataset.row ?? "";
    const m = this.machine;
    if (!m.filesSelected.has(name)) {
      m.filesClearSelection();
      m.filesSetSelected(name, true);
    }
    this.menu = { x: e.clientX, y: e.clientY, name };
    this.requestUpdate();
  };

  private closeMenu() {
    if (!this.menu) return;
    this.menu = null;
    this.requestUpdate();
  }

  // ── drag & drop upload ───────────────────────────────────
  private onDragEnter = (e: DragEvent) => {
    if (!this.hasFiles(e)) return;
    e.preventDefault();
    this.dragDepth++;
    this.machine.filesSetDropping(true);
  };

  private onDragOver = (e: DragEvent) => {
    if (!this.hasFiles(e)) return;
    // Without this the browser navigates to the dropped file.
    e.preventDefault();
    if (e.dataTransfer) e.dataTransfer.dropEffect = "copy";
  };

  private onDragLeave = (e: DragEvent) => {
    if (!this.hasFiles(e)) return;
    this.dragDepth = Math.max(0, this.dragDepth - 1);
    if (this.dragDepth === 0) {
      this.machine.filesSetDropping(false);
      this.dropTarget = null;
      this.requestUpdate();
    }
  };

  private hasFiles(e: DragEvent): boolean {
    return !!e.dataTransfer && Array.from(e.dataTransfer.types).includes("Files");
  }

  private dropTarget: string | null = null;

  private onDrop = async (e: DragEvent) => {
    if (!this.hasFiles(e)) return;
    e.preventDefault();
    this.dragDepth = 0;
    this.machine.filesSetDropping(false);
    const target = this.dropTarget;
    this.dropTarget = null;
    this.requestUpdate();
    if (!e.dataTransfer) return;

    // A folder drag carries entries with a relative path; a plain file drag
    // only has files. Browsers expose directory contents through webkitGetAsEntry.
    const items = Array.from(e.dataTransfer.items);
    const tree: { file: File; relPath: string }[] = [];
    const plain: File[] = [];

    for (const item of items) {
      const entry = (item as DataTransferItem & { webkitGetAsEntry?: () => FileSystemEntry | null }).webkitGetAsEntry?.();
      if (entry && entry.isDirectory) {
        await this.collectDirectory(entry as FileSystemDirectoryEntry, entry.name, tree);
      }
    }

    if (!tree.length) {
      plain.push(...Array.from(e.dataTransfer.files));
    }

    if (tree.length) {
      // Dropping a folder onto a file row drops it *into* that folder.
      if (target) {
        const t = this.machine.fileEntry(target);
        if (t?.dir) {
          const into = this.machine.filesPath + "/" + target;
          for (const it of tree) {
            const parts = it.relPath.split("/").filter(Boolean);
            const name = parts.pop()!;
            let dir = into;
            for (const part of parts) { dir = dir + "/" + part; await this.machine.filesMkdir(dir); }
            await this.machine.filesUpload([new File([it.file], name)], dir);
          }
          return;
        }
      }
      await this.machine.filesUploadTree(tree);
      return;
    }

    if (!plain.length) return;
    if (target) {
      const t = this.machine.fileEntry(target);
      if (t?.dir) {
        await this.machine.filesUpload(plain, this.machine.filesPath + "/" + target);
        return;
      }
    }
    await this.machine.filesUpload(plain);
  };

  private collectDirectory(dir: FileSystemDirectoryEntry, prefix: string, out: { file: File; relPath: string }[]) {
    return new Promise<void>((resolve) => {
      const reader = dir.createReader();
      const readBatch = () => {
        reader.readEntries(async (entries) => {
          if (!entries.length) { resolve(); return; }
          for (const entry of entries) {
            if (entry.isFile) {
              const file = await new Promise<File | null>((res) => (entry as FileSystemFileEntry).file(res, () => res(null)));
              if (file) out.push({ file, relPath: `${prefix}/${entry.name}` });
            } else if (entry.isDirectory) {
              await this.collectDirectory(entry as FileSystemDirectoryEntry, `${prefix}/${entry.name}`, out);
            }
          }
          readBatch();
        }, () => resolve());
      };
      readBatch();
    });
  }

  // Keeps a drop on a directory row routed into it.
  private onRowDragOver = (e: DragEvent, name: string) => {
    const entry = this.machine.fileEntry(name);
    if (!entry?.dir) return;
    e.preventDefault();
    e.stopPropagation();
    this.dropTarget = name;
    this.requestUpdate();
  };

  private pickFiles() {
    const input = document.createElement("input");
    input.type = "file";
    input.multiple = true;
    input.addEventListener("change", () => {
      const files = Array.from(input.files ?? []);
      if (files.length) void this.machine.filesUpload(files);
    });
    input.click();
  }

  // ── render ───────────────────────────────────────────────
  private renderRow(e: FileEntry) {
    const m = this.machine;
    const selected = m.filesSelected.has(e.name);
    const isTarget = this.dropTarget === e.name;
    return html`
      <div data-row=${e.name} role="option" aria-selected=${selected ? "true" : "false"}
        @dragover=${(ev: DragEvent) => this.onRowDragOver(ev, e.name)}
        class="group relative flex cursor-default items-center gap-2.5 rounded-control px-2.5 py-1.5 text-[12px] transition-colors duration-120 ${selected ? "bg-accent-soft text-ink" : "text-ink hover:bg-raised"} ${isTarget ? "ring-1 ring-inset ring-[var(--k-accent)]" : ""}">
        <span class="flex h-4 w-4 shrink-0 items-center justify-center ${e.dir ? "text-[var(--k-accent)]" : "text-subtle"}">
          ${e.dir ? folderGlyph() : fileGlyph()}
        </span>
        <span class="min-w-0 flex-1 truncate ${this.renaming === e.name ? "opacity-0" : ""}">${e.name}</span>
        ${this.renaming === e.name ? html`
          <input data-rename-input type="text" .value=${e.name} spellcheck="false"
            class="absolute left-8 right-2 h-6 rounded-chip border border-line-strong bg-surface px-1.5 text-[12px] text-ink outline-none" />
        ` : nothing}
        <span class="shrink-0 text-[10px] tabular-nums text-subtle">${e.dir ? "" : formatSize(e.size)}</span>
        <span class="hidden shrink-0 text-[10px] text-subtle sm:block">${formatTime(e.mtime)}</span>
      </div>
    `;
  }

  private renderUploads(job: UploadJob) {
    const pct = job.total ? Math.min(100, Math.round((job.done / job.total) * 100)) : 100;
    return html`
      <div class="flex items-center gap-2 rounded-control border border-line bg-sunken px-2.5 py-1.5 text-[11px]">
        <span class="min-w-0 flex-1 truncate text-ink">${job.name}</span>
        ${job.status === "uploading"
          ? html`<span class="shrink-0 tabular-nums text-subtle">${pct}%</span>`
          : job.status === "done"
            ? html`<span class="shrink-0 text-[var(--k-positive)]">done</span>`
            : html`<span class="shrink-0 text-[var(--k-negative)]" title=${job.error ?? ""}>failed</span>`}
      </div>
    `;
  }

  render() {
    const m = this.machine;
    if (!m || !m.filesOpen) return nothing;

    const cs = crumbs(m.filesPath);
    const sel = m.filesSelected.size;
    const delLabel = sel ? (this.confirmingDelete ? `Delete ${sel}?` : "Delete") : "Delete";

    return html`
      <div data-window class="pointer-events-auto absolute z-[75] flex flex-col overflow-hidden bg-surface animate-window-in ${this.isMobile ? "inset-x-2 top-8 bottom-[calc(var(--k-dock-h)+8px)] rounded-none border-0 shadow-none" : "h-[min(460px,calc(100%-48px))] w-[min(560px,calc(100%-48px))] rounded-win border border-line shadow-window-focus"}">

        <div data-drag-handle class="flex h-9 shrink-0 select-none items-center gap-2 border-b border-line pl-2.5 pr-1.5"
          style=${`cursor:${this.isMobile ? "default" : "move"}`}>
          <span class="flex h-4 w-4 items-center justify-center rounded-chip bg-accent-soft text-ink [&_svg]:h-3 [&_svg]:w-3">${filesGlyph()}</span>
          <span class="flex-1 truncate text-center text-[12px] font-medium text-muted">Files</span>
          <div class="flex items-center gap-0.5">
            <lion-button data-act="close" aria-label="Close" title="Close"
              class="flex h-6 w-6 items-center justify-center rounded-control text-muted transition-colors duration-120 hover:bg-raised hover:text-ink [&_svg]:h-4 [&_svg]:w-4">
              ${xGlyph()}
            </lion-button>
          </div>
        </div>

        <div class="flex h-9 shrink-0 items-center gap-1 border-b border-line px-1.5">
          <lion-button data-act="up" aria-label="Up one level" title="Up"
            class="flex h-7 w-7 items-center justify-center rounded-control text-muted transition-colors duration-120 hover:bg-raised hover:text-ink [&_svg]:h-4 [&_svg]:w-4">
            ${upGlyph()}
          </lion-button>
          <lion-button data-act="refresh" aria-label="Refresh" title="Refresh"
            class="flex h-7 w-7 items-center justify-center rounded-control text-muted transition-colors duration-120 hover:bg-raised hover:text-ink [&_svg]:h-4 [&_svg]:w-4">
            ${refreshGlyph()}
          </lion-button>
          <div class="min-w-0 flex-1 overflow-hidden px-1">
            <div class="u-scrollbar flex items-center gap-0.5 overflow-x-auto whitespace-nowrap">
              ${cs.map((c, i) => html`
                <span class="flex items-center gap-0.5">
                  ${i > 0 ? html`<span class="text-faint">/</span>` : nothing}
                  <button type="button" data-act="crumb" data-path=${c.path}
                    class="rounded-chip px-1 py-0.5 font-mono text-[11px] text-muted transition-colors duration-120 hover:bg-raised hover:text-ink">${c.label}</button>
                </span>
              `)}
            </div>
          </div>
          <lion-button data-act="pick" title="Upload files"
            class="flex h-7 items-center gap-1 rounded-control bg-accent px-2 text-[11px] font-medium text-accent-ink transition-[filter] duration-120 hover:brightness-105 [&_svg]:h-3.5 [&_svg]:w-3.5">
            ${uploadGlyph()}<span class="hidden sm:inline">Upload</span>
          </lion-button>
        </div>

        <div class="relative min-h-0 flex-1" data-keep-selection>
          <div class="u-scrollbar h-full overflow-y-auto px-1.5 py-1.5" role="listbox" aria-multiselectable="true">
            ${m.filesError ? html`
              <div class="m-2 rounded-control border border-line bg-sunken px-2.5 py-2 text-[11px] text-[var(--k-negative)]">${m.filesError}</div>
            ` : nothing}
            ${!m.filesEntries.length && !m.filesBusy && !m.filesError ? html`
              <div class="flex h-full flex-col items-center justify-center gap-1 py-10 text-center">
                <span class="text-subtle [&_svg]:h-6 [&_svg]:w-6">${folderGlyph()}</span>
                <span class="text-[12px] text-muted">This folder is empty</span>
                <span class="text-[11px] text-subtle">Drop files here, or use Upload</span>
              </div>
            ` : nothing}
            ${m.filesEntries.map((e) => this.renderRow(e))}
          </div>

          ${m.filesDropping ? html`
            <div class="pointer-events-none absolute inset-0 flex items-center justify-center rounded-control bg-[color-mix(in_oklab,var(--k-accent)_8%,transparent)] ring-2 ring-inset ring-[var(--k-accent)]">
              <span class="rounded-panel border border-line bg-surface px-3 py-2 text-[12px] font-medium text-ink shadow-popup">Drop to upload</span>
            </div>
          ` : nothing}
        </div>

        ${m.filesUploads.length ? html`
          <div class="flex max-h-24 shrink-0 flex-col gap-1 overflow-y-auto u-scrollbar border-t border-line px-2 py-1.5">
            ${m.filesUploads.map((j) => this.renderUploads(j))}
          </div>
        ` : nothing}

        <div class="flex h-8 shrink-0 items-center gap-1 border-t border-line px-1.5 text-[11px] text-subtle">
          <lion-button data-act="new-folder"
            class="flex h-6 items-center gap-1 rounded-control px-2 text-[11px] text-muted transition-colors duration-120 hover:bg-raised hover:text-ink [&_svg]:h-3.5 [&_svg]:w-3.5">
            ${newFolderGlyph()}<span class="hidden sm:inline">New folder</span>
          </lion-button>
          <lion-button data-act="delete" ?disabled=${!sel}
            class="flex h-6 items-center rounded-control px-2 text-[11px] transition-colors duration-120 ${sel ? (this.confirmingDelete ? "bg-[var(--k-negative)] text-white" : "text-muted hover:bg-raised hover:text-ink") : "cursor-default text-faint"}">
            ${delLabel}
          </lion-button>
          <span class="ml-auto pr-1 tabular-nums">${m.filesEntries.length} item${m.filesEntries.length === 1 ? "" : "s"}${sel ? ` · ${sel} selected` : ""}</span>
        </div>
      </div>

      ${this.renderMenu()}
    `;
  }

  private renderMenu() {
    if (!this.menu) return nothing;
    const name = this.menu.name;
    const entry = this.machine.fileEntry(name);
    const sel = this.machine.filesSelected.size;
    const items: { label: string; action: string; danger?: boolean }[] = [];
    if (sel <= 1) {
      if (entry?.dir) {
        items.push({ label: "Open", action: "open" });
      } else {
        items.push({ label: "View", action: "view" });
        if (entry?.exec) items.push({ label: "Run", action: "run" });
        items.push({ label: "Download", action: "download" });
      }
      items.push({ label: "Rename", action: "rename" });
    }
    items.push({ label: sel > 1 ? `Delete ${sel} items` : "Delete", action: "delete", danger: true });

    return html`
      <!-- The desk (#desktop) is pointer-events:none; this layer re-enables them
           so the menu actually receives clicks instead of passing them through. -->
      <div role="menu" class="pointer-events-auto fixed z-[300] min-w-[160px] overflow-hidden rounded-panel border border-line bg-surface py-1 shadow-popup"
        style=${`left:${this.menu.x}px; top:${this.menu.y}px; transform:translateY(-100%)`}>
        ${items.map((it) => html`
          <button type="button" role="menuitem" data-menu-item=${it.action}
            class="flex w-full items-center gap-2 px-3 py-1.5 text-left text-[12px] transition-colors duration-120 hover:bg-raised ${it.danger ? "text-[var(--k-negative)]" : "text-ink"}">${it.label}</button>
        `)}
      </div>
    `;
  }
}

if (!customElements.get("liteos-files")) customElements.define("liteos-files", LiteOSFiles);

// ── glyphs (inline; small enough not to live in icons.ts) ──
const fileGlyph = () => html`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round" class="h-4 w-4"><path d="M6 3h8l4 4v14H6z" /><path d="M14 3v4h4" /></svg>`;
const folderGlyph = () => html`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round" class="h-4 w-4"><path d="M3 6.5A1.5 1.5 0 0 1 4.5 5H9l2 2h8.5A1.5 1.5 0 0 1 21 8.5v9A1.5 1.5 0 0 1 19.5 19h-15A1.5 1.5 0 0 1 3 17.5z" /></svg>`;
const upGlyph = () => html`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" class="h-4 w-4"><path d="M12 19V6" /><path d="M6.5 11.5L12 6l5.5 5.5" /></svg>`;
const refreshGlyph = () => html`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" class="h-4 w-4"><path d="M4 12a8 8 0 0 1 13.7-5.6L20 8" /><path d="M20 4v4h-4" /><path d="M20 12a8 8 0 0 1-13.7 5.6L4 15" /><path d="M4 20v-4h4" /></svg>`;
const uploadGlyph = () => html`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" class="h-4 w-4"><path d="M12 16V4" /><path d="M7 9l5-5 5 5" /><path d="M5 20h14" /></svg>`;
const newFolderGlyph = () => html`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round" class="h-4 w-4"><path d="M3 6.5A1.5 1.5 0 0 1 4.5 5H9l2 2h8.5A1.5 1.5 0 0 1 21 8.5v9A1.5 1.5 0 0 1 19.5 19h-15A1.5 1.5 0 0 1 3 17.5z" /><path d="M12 11v4M10 13h4" stroke-linecap="round" /></svg>`;

declare global {
  interface HTMLElementTagNameMap {
    "liteos-files": LiteOSFiles;
  }
}
