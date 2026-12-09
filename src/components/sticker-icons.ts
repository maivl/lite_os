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

export const topGlyph = (active: boolean) =>
  active
    ? svg`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" class="h-3 w-3" aria-hidden="true">
        <path d="M12 19V6" /><path d="M6 11l6-6 6 6" /><path d="M5 4h14" stroke-width="2.2" />
      </svg>`
    : svg`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" class="h-3 w-3" aria-hidden="true">
        <path d="M12 19V6" /><path d="M6 11l6-6 6 6" />
      </svg>`;
