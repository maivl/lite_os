import { svg } from "lit";

/** A note with a curled corner and a pencil: "new note", not "stickers gallery". */
export const stickerGlyph = () =>
  svg`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round" stroke-linecap="round" class="h-5 w-5" aria-hidden="true">
    <path d="M5 4.5h9.5L19 9v10.5a1 1 0 01-1 1H6a1 1 0 01-1-1v-14a1 1 0 011-1z" />
    <path d="M14 4.5V9h4.5" />
    <path d="M8 13h5M8 16.5h3.5" />
    <path d="M16.2 13.4l2.2 2.2-2.6 2.6-2.6.4.4-2.6 2.6-2.6z" stroke-width="1.3" />
  </svg>`;

export const noteMiniGlyph = () =>
  svg`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round" class="h-4 w-4" aria-hidden="true">
    <rect x="4" y="4" width="16" height="16" rx="2" />
    <path d="M8 9h8M8 13h6" stroke-linecap="round" />
  </svg>`;

export const pinGlyph = (style: "solid" | "line") =>
  style === "solid"
    ? svg`<svg viewBox="0 0 24 24" fill="currentColor" stroke="none" class="h-3 w-3" aria-hidden="true">
        <path d="M14.5 2.5l7 7-2.2 1.1-4.3 4.3.4 4.2-1.4 1.4-4.5-4.5-5 5-.7-.7 5-5-4.5-4.5 1.4-1.4 4.2.4 4.3-4.3L14.5 2.5z" />
      </svg>`
    : svg`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round" class="h-3 w-3" aria-hidden="true">
        <path d="M14.5 2.5l7 7-2.2 1.1-4.3 4.3.4 4.2-1.4 1.4-4.5-4.5-5 5-.7-.7 5-5-4.5-4.5 1.4-1.4 4.2.4 4.3-4.3L14.5 2.5z" />
      </svg>`;

/** Raise / lower a note above the windows: an up-arrow-to-line, filled when raised. */
export const gitGlyph = () =>
  svg`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" class="h-3 w-3" aria-hidden="true">
    <circle cx="6" cy="6" r="2.4" /><circle cx="6" cy="18" r="2.4" /><circle cx="18" cy="8" r="2.4" />
    <path d="M6 8.4v7.2M6 12h6a6 6 0 006-6" />
  </svg>`;

export const topGlyph = (active: boolean, size = "h-3 w-3") =>
  active
    ? svg`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" class=${size} aria-hidden="true">
        <path d="M12 19V6" /><path d="M6 11l6-6 6 6" /><path d="M5 4h14" stroke-width="2.2" />
      </svg>`
    : svg`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" class=${size} aria-hidden="true">
        <path d="M12 19V6" /><path d="M6 11l6-6 6 6" />
      </svg>`;

/** Stacking order controls: bring to front / forward / backward / to back. */
export const orderGlyph = (kind: "front" | "forward" | "backward" | "back") => {
  const inner = {
    front: svg`<path d="M12 19V6" /><path d="M7 11l5-5 5 5" /><path d="M5 4h14" stroke-width="2.2" />`,
    forward: svg`<path d="M12 19V6" /><path d="M7 11l5-5 5 5" />`,
    backward: svg`<path d="M12 5v13" /><path d="M7 13l5 5 5-5" />`,
    back: svg`<path d="M12 5v13" /><path d="M7 13l5 5 5-5" /><path d="M5 20h14" stroke-width="2.2" />`,
  }[kind];
  return svg`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" class="h-4 w-4" aria-hidden="true">${inner}</svg>`;
};

/** Delete: a trash can, sized to match the other note controls. */
export const trashGlyph = () =>
  svg`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" class="h-3 w-3" aria-hidden="true">
    <path d="M4 7h16" /><path d="M9.5 7V5.2A1.2 1.2 0 0 1 10.7 4h2.6a1.2 1.2 0 0 1 1.2 1.2V7" />
    <path d="M6.5 7l.8 12.1A1.5 1.5 0 0 0 8.8 20.5h6.4a1.5 1.5 0 0 0 1.5-1.4L17.5 7" />
    <path d="M10 11v5.5M14 11v5.5" />
  </svg>`;

/** Archive: take a note off the desk without deleting its .md file. */
export const archiveGlyph = () =>
  svg`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" class="h-3 w-3" aria-hidden="true">
    <rect x="3.5" y="4.5" width="17" height="4" rx="1" />
    <path d="M5 8.5V18a1.5 1.5 0 0 0 1.5 1.5h11A1.5 1.5 0 0 0 19 18V8.5" />
    <path d="M10 12.5h4" />
  </svg>`;

/** A plain sheet: "new text file" on the desktop menu. */
export const docGlyph = () =>
  svg`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round" stroke-linecap="round" class="h-3.5 w-3.5" aria-hidden="true">
    <path d="M6 3.5h7.5L18 8v12.5H6z" />
    <path d="M13 3.5V8h5" />
    <path d="M9 12h6M9 15.5h4" />
  </svg>`;

/** A 2×2 grid of tiles: "spread out" in the settings panel. */
export const gridGlyph = () =>
  svg`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round" class="h-4 w-4" aria-hidden="true">
    <rect x="3.5" y="3.5" width="7" height="7" rx="1.2" />
    <rect x="13.5" y="3.5" width="7" height="7" rx="1.2" />
    <rect x="3.5" y="13.5" width="7" height="7" rx="1.2" />
    <rect x="13.5" y="13.5" width="7" height="7" rx="1.2" />
  </svg>`;

/** Overlapping sheets: "stack in the corner" in the settings panel. */
export const stackGlyph = () =>
  svg`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round" class="h-4 w-4" aria-hidden="true">
    <rect x="8" y="8" width="11" height="11" rx="1.5" />
    <path d="M5.5 15.5V6.5A1.5 1.5 0 0 1 7 5h9" opacity="0.6" />
  </svg>`;
