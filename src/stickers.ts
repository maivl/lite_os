/**
 * Desktop sticky notes.
 *
 * The model is the whole feature — coordinates are the note's centre as a
 * fraction of the desk, so a saved layout lands in the same relative place on
 * any window size. Persistence is localStorage; the machine owns the list and
 * the view renders from it.
 */

export type NoteColor = "paper" | "sky" | "mint" | "lilac" | "rose" | "amber";
export type NoteInk = "ink" | "slate" | "crimson" | "azure" | "forest" | "plum";

export const NOTE_COLORS: readonly { id: NoteColor; label: string }[] = Object.freeze([
  { id: "paper", label: "Paper" },
  { id: "sky", label: "Sky" },
  { id: "mint", label: "Mint" },
  { id: "lilac", label: "Lilac" },
  { id: "rose", label: "Rose" },
  { id: "amber", label: "Amber" },
]);

export const NOTE_INKS: readonly { id: NoteInk; label: string }[] = Object.freeze([
  { id: "ink", label: "Ink" },
  { id: "slate", label: "Slate" },
  { id: "crimson", label: "Crimson" },
  { id: "azure", label: "Azure" },
  { id: "forest", label: "Forest" },
  { id: "plum", label: "Plum" },
]);

export const NOTE_MIN_W = 180;
export const NOTE_MAX_W = 560;
export const NOTE_MIN_H = 110;
export const NOTE_MAX_H = 460;
export const NOTE_DEFAULT_W = 260;
export const NOTE_DEFAULT_H = 260;

export interface Sticker {
  id: string;
  /** Top-left corner, as a fraction of the desk (0..1 on each axis). */
  x: number;
  y: number;
  /** Markdown source. Inline `{c:..}..{/c}` / `{h:..}..{/h}` markers hold colour. */
  text: string;
  /** Paper (background) colour. */
  color: NoteColor;
  /** Text colour. */
  ink?: NoteInk;
  /** Pinned notes stay put: they cannot be dragged. */
  pinned?: boolean;
  /** Raised above the desktop's windows when true; behind them otherwise. */
  onTop?: boolean;
  /** Archived notes are off the desk; the .md file (if any) stays in the repo. */
  archived?: boolean;
  /** Part of a stack (see stackNotesCorner); hover or click slides it clear. */
  stacked?: boolean;
  /** Size in CSS px. */
  w?: number;
  h?: number;
  /**
   * Stacking order. Assigned from a counter when the note is created, so the
   * z-index follows creation order; raising a note (edit / bring to front)
   * bumps it above the rest.
   */
  z?: number;
  /** Immutable creation sequence, used by the arrangement actions. */
  order?: number;
  /** Real .md filename, when it cannot be derived from the id (e.g. has spaces). */
  file?: string;
  /** When the note was created, ISO 8601. */
  created?: string;
}

const STORE_KEY = "liteos.stickers";
const NOTE_IDS = new Set<string>(NOTE_COLORS.map((c) => c.id));
const INK_IDS = new Set<string>(NOTE_INKS.map((c) => c.id));

let seq = 0;
const nextId = () => `st-${Date.now().toString(36)}-${++seq}`;

const clamp01 = (n: number) => (Number.isFinite(n) ? Math.min(1, Math.max(0, n)) : 0.5);

const clampNum = (n: unknown, min: number, max: number, fallback: number) => {
  const v = Number(n);
  return Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : fallback;
};

const asNoteColor = (v: unknown): NoteColor =>
  typeof v === "string" && NOTE_IDS.has(v) ? (v as NoteColor) : "paper";

const asNoteInk = (v: unknown): NoteInk =>
  typeof v === "string" && INK_IDS.has(v) ? (v as NoteInk) : "ink";

/** Flatten a stored HTML note (an older format) to Markdown-ish text. */
function htmlToText(html: string): string {
  if (typeof DOMParser === "undefined") return html;
  const doc = new DOMParser().parseFromString(`<body>${html}</body>`, "text/html");
  const block = new Set(["DIV", "P", "H1", "H2", "H3", "H4", "H5", "H6", "LI", "BLOCKQUOTE", "PRE"]);
  const walk = (node: Node): string => {
    if (node.nodeType === Node.TEXT_NODE) return node.nodeValue ?? "";
    if (node.nodeType !== Node.ELEMENT_NODE) return "";
    const el = node as HTMLElement;
    if (el.tagName === "BR") return "\n";
    const inner = Array.from(el.childNodes).map(walk).join("");
    return block.has(el.tagName) ? `${inner}\n` : inner;
  };
  return Array.from(doc.body.childNodes).map(walk).join("").replace(/\n{3,}/g, "\n\n").trim();
}

export function normalizeNote(raw: unknown): Sticker | null {
  if (!raw || typeof raw !== "object") return null;
  const s = raw as Record<string, unknown>;
  // Decorative decals were removed; drop any left over in old storage.
  if (s.kind === "decal") return null;
  // An older build stored a styled note as HTML. Notes are Markdown now, so
  // flatten any leftover markup back to text rather than render tags literally.
  let text = typeof s.text === "string" ? s.text : "";
  if (s.rich === true) text = htmlToText(text);
  return {
    id: typeof s.id === "string" && s.id ? s.id : nextId(),
    x: clamp01(Number(s.x)),
    y: clamp01(Number(s.y)),
    text,
    color: asNoteColor(s.color),
    ink: asNoteInk(s.ink),
    pinned: s.pinned === true,
    onTop: s.onTop === true,
    archived: s.archived === true,
    stacked: s.stacked === true,
    w: clampNum(s.w, NOTE_MIN_W, NOTE_MAX_W, NOTE_DEFAULT_W),
    h: clampNum(s.h, NOTE_MIN_H, NOTE_MAX_H, NOTE_DEFAULT_H),
    z: Number.isFinite(Number(s.z)) ? Number(s.z) : undefined,
    order: Number.isFinite(Number(s.order)) ? Number(s.order) : undefined,
    file: typeof s.file === "string" && s.file ? s.file : undefined,
    created: typeof s.created === "string" && s.created ? s.created : undefined,
  };
}

export function loadStickers(): Sticker[] {
  try {
    const raw = localStorage.getItem(STORE_KEY);
    if (!raw) return [];
    const arr = JSON.parse(raw);
    if (!Array.isArray(arr)) return [];
    const list = arr.map(normalizeNote).filter((s): s is Sticker => s !== null);
    // Older notes predate stacking; backfill in array order so their creation
    // order is preserved and later notes keep landing on top.
    let z = list.reduce((m, s) => Math.max(m, s.z ?? 0), 0);
    let order = list.reduce((m, s) => Math.max(m, s.order ?? 0), 0);
    let backfilled = false;
    const now = new Date().toISOString();
    for (const s of list) {
      if (s.z == null) s.z = ++z;
      if (s.order == null) s.order = ++order;
      if (s.created == null) { s.created = now; backfilled = true; }
    }
    if (backfilled) saveStickers(list);
    return list;
  } catch {
    return [];
  }
}

/** A stacking value above every note in the list (used for new / raised notes). */
export function nextZ(list: { z?: number }[]): number {
  return list.reduce((m, s) => Math.max(m, s.z ?? 0), 0) + 1;
}

/** The next creation sequence number. */
export function nextOrder(list: { order?: number }[]): number {
  return list.reduce((m, s) => Math.max(m, s.order ?? 0), 0) + 1;
}

export type NoteOrderOp = "front" | "forward" | "backward" | "back";

function moveInList<T extends { id: string }>(list: T[], idx: number, id: string, op: NoteOrderOp): T[] | null {
  if (op === "front") {
    return [...list.filter((s) => s.id !== id), list[idx]];
  }
  if (op === "back") {
    return [list[idx], ...list.filter((s) => s.id !== id)];
  }
  if (op === "forward") {
    if (idx >= list.length - 1) return null;
    const next = [...list];
    [next[idx], next[idx + 1]] = [next[idx + 1], next[idx]];
    return next;
  }
  if (idx <= 0) return null;
  const next = [...list];
  [next[idx - 1], next[idx]] = [next[idx], next[idx - 1]];
  return next;
}

/** Reorder a note's stacking within its current layer, or within the corner stack. */
export function reorderStickers(list: Sticker[], id: string, op: NoteOrderOp): Sticker[] {
  const target = list.find((s) => s.id === id && !s.archived);
  if (!target) return list;

  if (target.stacked) {
    const stack = list
      .filter((s) => !s.archived && s.stacked)
      .sort((a, b) => (a.order ?? 0) - (b.order ?? 0) || (a.z ?? 0) - (b.z ?? 0));
    const idx = stack.findIndex((s) => s.id === id);
    if (idx < 0) return list;
    const nextStack = moveInList(stack, idx, id, op);
    if (!nextStack || nextStack.every((s, i) => s.id === stack[i].id)) return list;
    const orders = stack.map((s) => s.order ?? 0).sort((a, b) => a - b);
    const orderById = new Map(nextStack.map((s, i) => [s.id, orders[i]]));
    return list.map((s) => (orderById.has(s.id) ? { ...s, order: orderById.get(s.id)! } : s));
  }

  const desk = list.filter((s) => !s.archived);
  const peers = desk
    .filter((s) => !s.stacked && s.onTop === target.onTop)
    .sort((a, b) => (a.z ?? 0) - (b.z ?? 0));
  const idx = peers.findIndex((s) => s.id === id);
  if (idx < 0) return list;
  const nextPeers = moveInList(peers, idx, id, op);
  if (!nextPeers || nextPeers.every((s, i) => s.id === peers[i].id)) return list;

  const sorted = desk
    .map((s, i) => ({ s, i }))
    .sort((a, b) => (a.s.z ?? 0) - (b.s.z ?? 0) || a.i - b.i)
    .map((x) => x.s);
  const peerIds = new Set(peers.map((s) => s.id));
  let p = 0;
  const merged = sorted.map((s) => (peerIds.has(s.id) ? nextPeers[p++] : s));
  const zById = new Map(merged.map((s, i) => [s.id, i + 1]));
  return list.map((s) => (zById.has(s.id) ? { ...s, z: zById.get(s.id)! } : s));
}

export function saveStickers(list: Sticker[]): void {
  try {
    if (!list.length) localStorage.removeItem(STORE_KEY);
    else localStorage.setItem(STORE_KEY, JSON.stringify(list));
  } catch {}
}

export function createNote(color: NoteColor, x: number, y: number, z?: number, order?: number): Sticker {
  return {
    id: nextId(),
    x: clamp01(x),
    y: clamp01(y),
    text: "",
    color,
    ink: "ink",
    pinned: false,
    // A new note lands on the desk like any other; "bring to top" lifts it
    // over the windows when the user wants it there.
    onTop: false,
    w: NOTE_DEFAULT_W,
    h: NOTE_DEFAULT_H,
    z,
    order,
    created: new Date().toISOString(),
  };
}
