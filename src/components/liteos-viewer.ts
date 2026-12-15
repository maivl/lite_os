import { html, nothing } from "lit";
import { WindowElement } from "./window-element";
import { closeButton } from "./ui";
import { markdownSkeleton, markdownView } from "./markdown-view";
import { docGlyph } from "./icons";
import type { Machine } from "../machine";

/**
 * <liteos-viewer> — a window that renders one guest file as Markdown.
 *
 * It shares the `.md-body` renderer with the sticky notes, so a `.md` file in
 * the file manager looks exactly like the same text on a note. Read-only: the
 * viewer never writes back to the guest.
 */
export class LiteOSViewer extends WindowElement {
  static properties = {
    machine: { attribute: false },
  };

  declare machine: Machine;

  protected override get centerOffset() {
    return { x: -20, y: 10 };
  }

  connectedCallback() {
    super.connectedCallback();
    this.addEventListener("click", this.onClick);
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    this.removeEventListener("click", this.onClick);
  }

  updated(changed: Map<string, unknown>) {
    super.updated(changed);
    this.syncGeometry();
  }

  private onClick = (e: Event) => {
    const btn = (e.target as HTMLElement).closest<HTMLElement>("[data-action]");
    if (!btn) return;
    if (btn.dataset.action === "close") this.machine.closeViewer();
  };

  render() {
    const m = this.machine;
    const v = m?.viewer;
    if (!m || !v) return nothing;

    return html`
      <div data-window role="dialog" aria-label=${`Viewer, ${v.name}`}
        class="pointer-events-auto absolute z-[78] flex flex-col overflow-hidden bg-surface animate-window-in ${this.isMobile ? "inset-x-2 top-8 bottom-[calc(var(--k-dock-h)+8px)] rounded-none border-0 shadow-none" : "h-[min(560px,calc(100%-48px))] w-[min(600px,calc(100%-48px))] rounded-win border border-line shadow-window-focus"}">

        <div data-drag-handle class="flex h-9 shrink-0 select-none items-center gap-2 border-b border-line pl-2.5 pr-1.5"
          style=${`cursor:${this.isMobile ? "default" : "move"}`}>
          <span class="flex h-4 w-4 items-center justify-center rounded-chip bg-accent-soft text-ink [&_svg]:h-3 [&_svg]:w-3">${docGlyph()}</span>
          <span class="min-w-0 flex-1 truncate text-center text-[12px] font-medium text-muted">${v.name}</span>
          ${closeButton({ action: "close", label: "Close viewer" })}
        </div>

        <div class="min-w-0 shrink-0 truncate border-b border-line px-3 py-1.5 font-mono text-[10px] text-subtle" title=${v.path}>${v.path}</div>

        <div class="u-scrollbar min-h-0 flex-1 overflow-y-auto bg-surface px-4 py-3">
          ${v.loading
            ? markdownSkeleton()
            : v.error
              ? html`<p class="text-[12px] leading-relaxed text-[var(--k-negative)]">${v.error}</p>`
              : v.text.trim()
                ? markdownView(v.text)
                : html`<p class="text-[12px] text-subtle">This file is empty.</p>`}
        </div>
      </div>
    `;
  }
}

if (!customElements.get("liteos-viewer")) customElements.define("liteos-viewer", LiteOSViewer);

declare global {
  interface HTMLElementTagNameMap {
    "liteos-viewer": LiteOSViewer;
  }
}
