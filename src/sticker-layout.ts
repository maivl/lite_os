/**
 * Pure layout math for stickers — no DOM, no side effects, fully testable.
 * Machine.ts calls these functions and commits the results.
 */
import {
  NOTE_MIN_W,
  NOTE_MIN_H,
  NOTE_DEFAULT_W,
  NOTE_DEFAULT_H,
  type Sticker,
} from "./stickers";

// ── constants ──────────────────────────────────────────────
export const STACK_STEP = 12;
export const STACK_MAX_OFFSET = 72;
export const STACK_RIGHT_INSET = 16;
export const STACK_TOP_INSET = 16;
const UNSTACK_LEFT_INSET = 18;
const GRID_GAP = 14;
const GRID_MARGIN = 16;

// ── placement helpers ─────────────────────────────────────

/** Golden-angle ring placement so successive new notes spread out. */
export function ringSpot(n: number): { x: number; y: number } {
  const ring = 0.09 + (n % 6) * 0.055;
  const angle = n * 2.399963; // golden angle: spreads successive drops
  return {
    x: Math.min(0.82, Math.max(0.18, 0.5 + Math.cos(angle) * ring)),
    y: Math.min(0.78, Math.max(0.2, 0.46 + Math.sin(angle) * ring)),
  };
}

/**
 * Lay non-stacked notes out in a grid, in creation order. Columns fit the desk
 * width and, if rows overflow, the grid scales down so every note stays visible.
 * Stacked notes are returned untouched. z follows creation order.
 */
export function gridLayout(stickers: Sticker[], dw: number, dh: number): Sticker[] {
  const free = stickers.filter((s) => !s.archived && !s.stacked);
  if (!free.length) return stickers;

  const availW = Math.max(1, dw - GRID_MARGIN * 2);
  const availH = Math.max(1, dh - GRID_MARGIN * 2);
  const ordered = [...free].sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
  const n = ordered.length;

  const colsFor = (w: number) => Math.max(1, Math.min(n, Math.floor((availW + GRID_GAP) / (w + GRID_GAP))));
  const rowsFor = (cols: number) => Math.ceil(n / cols);
  let scale = 1;
  while (scale > 0.55) {
    const w = Math.max(NOTE_MIN_W, NOTE_DEFAULT_W * scale);
    const h = Math.max(NOTE_MIN_H, NOTE_DEFAULT_H * scale);
    const cols = colsFor(w);
    if (rowsFor(cols) * h + (rowsFor(cols) - 1) * GRID_GAP <= availH) break;
    scale -= 0.05;
  }

  const w = Math.max(NOTE_MIN_W, Math.round(NOTE_DEFAULT_W * scale));
  const h = Math.max(NOTE_MIN_H, Math.round(NOTE_DEFAULT_H * scale));
  const cols = colsFor(w);
  const rows = rowsFor(cols);
  const usedW = cols * w + (cols - 1) * GRID_GAP;
  const startX = GRID_MARGIN + Math.max(0, (availW - usedW) / 2);
  const usedH = rows * h + (rows - 1) * GRID_GAP;
  const startY = GRID_MARGIN + Math.max(0, (availH - usedH) / 2);

  const laid = ordered.map((s, i) => {
    const col = i % cols;
    const row = Math.floor(i / cols);
    const left = Math.min(startX + col * (w + GRID_GAP), Math.max(0, dw - w));
    const top = Math.min(startY + row * (h + GRID_GAP), Math.max(0, dh - h));
    return { ...s, w, h, x: left / dw, y: top / dh, z: i + 1 };
  });

  const laidIds = new Set(laid.map((s) => s.id));
  return [...laid, ...stickers.filter((s) => !laidIds.has(s.id))];
}

/**
 * Stack notes in the top-right corner as a pile: newest flush, older ones fan
 * out down-left. z follows creation order. All notes in the input are flagged
 * `stacked: true`.
 */
export function stackLayout(stickers: Sticker[], dw: number, dh: number): Sticker[] {
  const notes = stickers.filter((s) => !s.archived);
  if (!notes.length) return stickers;

  const ordered = [...notes].sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
  const count = ordered.length;
  const stacked = ordered.map((s, i) => {
    const w = s.w ?? NOTE_DEFAULT_W;
    const h = s.h ?? NOTE_DEFAULT_H;
    const back = Math.min(STACK_MAX_OFFSET, (count - 1 - i) * STACK_STEP);
    const left = Math.max(0, Math.min(dw - w - STACK_RIGHT_INSET, dw - w - STACK_RIGHT_INSET - back));
    const top = Math.max(0, Math.min(dh - h, STACK_TOP_INSET + back));
    return { ...s, x: left / dw, y: top / dh, z: i + 1, stacked: true };
  });

  const stackedIds = new Set(stacked.map((s) => s.id));
  return [...stacked, ...stickers.filter((s) => !stackedIds.has(s.id))];
}

/**
 * Re-arrange only the already-stacked notes with the offset pattern.
 * Non-stacked notes are left untouched.
 */
export function relayoutStacked(stickers: Sticker[], dw: number, dh: number): Sticker[] {
  const stackedNotes = stickers.filter((s) => !s.archived && s.stacked);
  if (!stackedNotes.length) return stickers;

  const ordered = [...stackedNotes].sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
  const count = ordered.length;
  const repositioned = ordered.map((s, i) => {
    const w = s.w ?? NOTE_DEFAULT_W;
    const h = s.h ?? NOTE_DEFAULT_H;
    const back = Math.min(STACK_MAX_OFFSET, (count - 1 - i) * STACK_STEP);
    const left = Math.max(0, Math.min(dw - w - STACK_RIGHT_INSET, dw - w - STACK_RIGHT_INSET - back));
    const top = Math.max(0, Math.min(dh - h, STACK_TOP_INSET + back));
    return { ...s, x: left / dw, y: top / dh, z: i + 1 };
  });

  const ids = new Set(repositioned.map((s) => s.id));
  return [...repositioned, ...stickers.filter((s) => !ids.has(s.id))];
}

/** Position for a note unstacked to the left side, clear of the corner. */
export function unstackPosition(dw: number, dh: number, h: number): { x: number; y: number } {
  return {
    x: UNSTACK_LEFT_INSET / dw,
    y: Math.max(0, Math.min(1 - h / dh, 0.3)),
  };
}
