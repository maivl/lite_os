import { html } from "lit";

/**
 * Small shared UI pieces.
 *
 * These were copy-pasted between the panels: an identical close "×" button in
 * four places, the same title-bar close control in two windows, the same
 * dock-anchored popover wrapper twice, the same labelled field/checkbox twice.
 * One definition keeps them behaving and looking the same and shrinks the
 * components.
 */

/** The "×" glyph used by close buttons and dismissible chips. */
export const xGlyph = (size = "h-3.5 w-3.5") =>
  html`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" class=${size}><path d="M7 7l10 10M17 7L7 17" /></svg>`;

interface CloseButtonOptions {
  action?: string;
  label?: string;
  /** Window title-bar sizing vs. panel-header sizing. */
  variant?: "titlebar" | "panel";
}

/** A close button wired to `data-action`, styled for its context. */
export const closeButton = ({ action = "close", label = "Close", variant = "panel" }: CloseButtonOptions = {}) => {
  const cls = variant === "titlebar"
    ? "flex h-6 w-6 items-center justify-center rounded-control text-muted transition-colors duration-120 hover:bg-raised hover:text-ink [&_svg]:h-4 [&_svg]:w-4"
    : "ml-0.5 flex h-7 w-7 items-center justify-center rounded-control text-muted transition-colors duration-120 hover:bg-raised hover:text-ink";
  return html`
    <lion-button data-action=${action} aria-label=${label} title=${label} class=${cls}>
      ${xGlyph()}
    </lion-button>
  `;
};

interface PopoverOptions {
  /** aria-label for the dialog. */
  label: string;
  /** Width class, e.g. `w-[380px]`. */
  width: string;
  /** Header content, laid out between the panel edges. */
  header: unknown;
  /** Body content, placed inside the scrollable region. */
  body: unknown;
  /** z-index for the fixed wrapper. */
  z?: string;
}

/**
 * A dock-anchored popover panel: a full-screen scrim plus a panel pinned above
 * the dock at the right edge.
 *
 * Scrim and panel are NESTED in one fixed wrapper, not siblings: as siblings
 * their paint order ignored z-index and the scrim covered the panel, making
 * every control unreachable (see the note kept in liteos-settings).
 */
export const popoverPanel = ({ label, width, header, body, z = "z-[200]" }: PopoverOptions) => html`
  <div class="fixed inset-0 ${z}">
    <div class="absolute inset-0 bg-scrim" data-action="close" aria-hidden="true"></div>
    <div role="dialog" aria-modal="true" aria-label=${label}
      class="animate-popover-in absolute bottom-[calc(var(--k-dock-h)+12px)] right-4 flex ${width} max-h-[calc(100%-var(--k-dock-h)-28px)] flex-col overflow-hidden rounded-panel border border-line bg-surface shadow-popup sm:right-6">
      <div class="flex shrink-0 items-center gap-2 border-b border-line pl-4 pr-2.5 py-2.5">${header}</div>
      <div class="u-scrollbar min-h-0 flex-1 overflow-y-auto">${body}</div>
    </div>
  </div>
`;

/** A labelled text field for the settings panels. */
export const textField = (opts: {
  field: string;
  label: string;
  value: string;
  placeholder?: string;
  mono?: boolean;
}) => html`
  <label class="flex flex-col gap-1">
    <span class="text-[11px] font-medium text-muted">${opts.label}</span>
    <input type="text" .value=${opts.value} data-field=${opts.field} placeholder=${opts.placeholder ?? ""} spellcheck="false"
      class="h-8 rounded-control border border-line bg-sunken px-2 text-[12px] text-ink outline-none transition-colors duration-120 focus:border-line-strong ${opts.mono ? "font-mono text-[11px]" : ""}" />
  </label>
`;

/** A labelled checkbox row for the settings panels. */
export const checkField = (opts: { field: string; checked: boolean; label: unknown; class?: string }) => html`
  <label class="flex items-center gap-2 ${opts.class ?? ""}">
    <input type="checkbox" .checked=${opts.checked} data-field=${opts.field}
      class="h-3.5 w-3.5 rounded border-line accent-[var(--k-accent)]" />
    <span class="text-[12px] text-ink">${opts.label}</span>
  </label>
`;
