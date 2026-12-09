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
  /** Size in CSS px. */
  w?: number;
  h?: number;
  /** Real .md filename, when it cannot be derived from the id (e.g. has spaces). */
  file?: string;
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

function normalize(raw: unknown): Sticker | null {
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
    w: clampNum(s.w, NOTE_MIN_W, NOTE_MAX_W, NOTE_DEFAULT_W),
    h: clampNum(s.h, NOTE_MIN_H, NOTE_MAX_H, NOTE_DEFAULT_H),
    file: typeof s.file === "string" && s.file ? s.file : undefined,
  };
}

export function loadStickers(): Sticker[] {
  try {
    const raw = localStorage.getItem(STORE_KEY);
    if (!raw) return [];
    const arr = JSON.parse(raw);
    if (!Array.isArray(arr)) return [];
    return arr.map(normalize).filter((s): s is Sticker => s !== null);
  } catch {
    return [];
  }
}

export function saveStickers(list: Sticker[]): void {
  try {
    if (!list.length) localStorage.removeItem(STORE_KEY);
    else localStorage.setItem(STORE_KEY, JSON.stringify(list));
  } catch {}
}

export function createNote(color: NoteColor, x: number, y: number): Sticker {
  return {
    id: nextId(),
    x: clamp01(x),
    y: clamp01(y),
    text: "",
    color,
    ink: "ink",
    pinned: false,
    // A brand-new note comes to the top so it is visible and writable even
    // over a maximized terminal; "cancel top" sends it back to the desk.
    onTop: true,
    w: NOTE_DEFAULT_W,
    h: NOTE_DEFAULT_H,
  };
}
