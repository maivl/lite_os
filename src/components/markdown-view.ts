import { html } from "lit";
import { renderMarkdown } from "../markdown";

/**
 * Markdown as a thicket-free view: one container carrying the `.md-body` styling
 * that both the sticky notes and the file viewer share.
 *
 * The renderer returns an HTML string (it escapes its own input), so the body
 * is injected once per distinct source and cached on the node — re-rendering
 * the surrounding Lit template must not blow away a text selection or scroll
 * position inside it.
 */
export const markdownView = (source: string, opts: { class?: string } = {}) =>
  html`<div
    data-md-view
    data-source=${source}
    class="md-body min-h-0 flex-1 overflow-auto break-words text-[13px] leading-relaxed outline-none ${opts.class ?? ""}"
    .innerHTML=${renderMarkdown(source)}
  ></div>`;

/**
 * Render Markdown into an existing node, skipping the write when the source has
 * not changed. Used by the sticky notes, whose body is managed imperatively so
 * a re-render keeps their scroll position and caret.
 */
export const applyMarkdown = (el: HTMLElement, source: string): void => {
  if (el.dataset.source === source) return;
  el.innerHTML = renderMarkdown(source);
  el.dataset.source = source;
};

/** Placeholder for a viewer or note with nothing to show yet. */
export const markdownEmpty = (text = "Nothing here yet.") =>
  html`<p class="px-1 py-2 text-[12px] text-subtle">${text}</p>`;

export const markdownSkeleton = () => html`
  <div class="flex flex-col gap-2 py-2" aria-hidden="true">
    ${[92, 78, 85, 60].map((w) => html`
      <div class="h-2.5 rounded-full bg-line" style=${`width:${w}%`}></div>
    `)}
  </div>
`;
