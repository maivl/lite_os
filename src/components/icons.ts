import { svg } from "lit";

const wrap = (inner: ReturnType<typeof svg>) =>
  svg`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" class="h-5 w-5" aria-hidden="true">${inner}</svg>`;

export const terminalGlyph = () => wrap(svg`<rect x="3" y="4" width="18" height="16" rx="2" /><path d="M7 9l3.5 3-3.5 3" /><path d="M13.5 16h4" />`);
export const plusGlyph = () => wrap(svg`<path d="M12 6v12M6 12h12" />`);
export const closeGlyph = () => wrap(svg`<path d="M7 7l10 10M17 7L7 17" />`);
export const minGlyph = () => wrap(svg`<path d="M7 12h10" />`);
export const maxGlyph = () => wrap(svg`<rect x="7" y="7" width="10" height="10" rx="1.5" />`);
export const restoreGlyph = () => wrap(svg`<rect x="5.5" y="9.5" width="9" height="9" rx="1.5" /><path d="M9.5 5.5h9v9" />`);
export const peekGlyph = () => wrap(svg`<rect x="3.5" y="5.5" width="17" height="13" rx="1.5" /><path d="M3.5 9.5h17" />`);
export const filesGlyph = () => wrap(svg`<path d="M3 6.5A1.5 1.5 0 0 1 4.5 5H9l2 2h8.5A1.5 1.5 0 0 1 21 8.5v9A1.5 1.5 0 0 1 19.5 19h-15A1.5 1.5 0 0 1 3 17.5z" />`);
export const docGlyph = () => wrap(svg`<path d="M6 3h8l4 4v14H6z" /><path d="M14 3v4h4" /><path d="M9 12h6M9 15.5h6M9 8.5h2" />`);
export const archiveGlyph = () => wrap(svg`<rect x="3.5" y="4.5" width="17" height="4" rx="1" /><path d="M5 8.5V18a1.5 1.5 0 0 0 1.5 1.5h11A1.5 1.5 0 0 0 19 18V8.5" /><path d="M10 12.5h4" />`);

export const kickoffMark = () => svg`<svg viewBox="0 0 24 24" fill="none" aria-hidden="true" class="h-[22px] w-[22px]">
  <rect x="2.5" y="2.5" width="8" height="8" rx="1.5" stroke="currentColor" stroke-width="1.5" />
  <rect x="13.5" y="2.5" width="8" height="8" rx="1.5" stroke="currentColor" stroke-width="1.5" class="opacity-45" />
  <rect x="2.5" y="13.5" width="8" height="8" rx="1.5" stroke="currentColor" stroke-width="1.5" class="opacity-45" />
  <rect x="13.5" y="13.5" width="8" height="8" rx="1.5" stroke="var(--k-accent)" stroke-width="1.5" />
</svg>`;

/** A globe with a status-coloured dot: the network / tailnet indicator. */
export const networkGlyph = (tone: string) => svg`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" class="h-5 w-5" aria-hidden="true">
  <circle cx="12" cy="12" r="8.5" class="opacity-55" />
  <path d="M3.5 12h17" class="opacity-55" />
  <path d="M12 3.5c2.4 2.3 3.6 5.2 3.6 8.5s-1.2 6.2-3.6 8.5c-2.4-2.3-3.6-5.2-3.6-8.5S9.6 5.8 12 3.5z" class="opacity-55" />
  <circle cx="18.5" cy="18.5" r="3" fill=${tone} stroke="var(--k-surface)" stroke-width="1.2" />
</svg>`;

export const leaderGlyph = () => svg`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" class="h-2.5 w-2.5"><path d="M8 8l3 3-3 3" /><path d="M12.5 14h3.5" /></svg>`;
export const checkGlyph = () => svg`<svg viewBox="0 0 24 24" fill="none" stroke="var(--k-positive)" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" class="h-4 w-4"><path d="M4 12.5l4.5 4.5L20 5.5" /></svg>`;
export const warningGlyph = () => svg`<svg viewBox="0 0 24 24" fill="none" stroke="var(--k-warning)" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" class="mt-0.5 h-4 w-4 shrink-0"><path d="M12 3.5L21.5 20h-19L12 3.5z" /><path d="M12 9.5v5" /><path d="M12 17.2v.3" /></svg>`;
