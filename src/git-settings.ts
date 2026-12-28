import { NOTE_DEFAULT_H, NOTE_DEFAULT_W, type Sticker } from "./stickers";

/**
 * Git settings for notes.
 *
 * Notes can be mirrored into a git work tree inside the guest. This module only
 * holds the small amount of configuration the UI edits — where the repo lives,
 * which branch, and whether saving a note commits it. The actual git calls run
 * through the terminal's pty (see Machine.gitRun), because the guest, not the
 * page, owns the filesystem.
 */

export interface GitSettings {
  /** Absolute path inside the guest, e.g. /home/user/notes. Empty = disabled. */
  repoPath: string;
  /** Branch to commit on. */
  branch: string;
  /** Path inside the repo where notes are written, relative to repoPath. */
  subdir: string;
  /** Commit each time a note is saved. */
  autoCommit: boolean;
  /** Watch the repo and pull manual .md edits back onto the desk. */
  autoSync: boolean;
}

const KEY = "liteos.git";

export const DEFAULT_GIT: GitSettings = {
  repoPath: "/home/user/notes",
  branch: "main",
  subdir: "",
  autoCommit: true,
  autoSync: true,
};

export function loadGitSettings(): GitSettings {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return { ...DEFAULT_GIT };
    const o = JSON.parse(raw) as Partial<GitSettings>;
    return {
      repoPath: typeof o.repoPath === "string" ? o.repoPath : DEFAULT_GIT.repoPath,
      branch: typeof o.branch === "string" && o.branch ? o.branch : DEFAULT_GIT.branch,
      subdir: typeof o.subdir === "string" ? o.subdir : DEFAULT_GIT.subdir,
      autoCommit: o.autoCommit === true,
      autoSync: o.autoSync !== false,
    };
  } catch {
    return { ...DEFAULT_GIT };
  }
}

export function saveGitSettings(g: GitSettings): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(g));
  } catch {}
}

/** A stable, filesystem-safe filename for a note. */
export function noteFilename(id: string): string {
  return `${id.replace(/[^a-zA-Z0-9._-]/g, "_")}.md`;
}

/** Metadata carried in a note's YAML front-matter. */
export interface NoteMeta {
  id?: string;
  color?: string;
  ink?: string;
  x?: number;
  y?: number;
  w?: number;
  h?: number;
  pinned?: boolean;
  onTop?: boolean;
  stacked?: boolean;
  archived?: boolean;
  z?: number;
  order?: number;
  created?: string;
}

const FRONT_MATTER = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/;

const scalar = (v: string): string => (/^[A-Za-z0-9._-]+$/.test(v) ? v : JSON.stringify(v));

const unquote = (v: string): string => {
  if (v.length >= 2 && v.startsWith('"') && v.endsWith('"')) {
    try { return JSON.parse(v) as string; } catch { return v.slice(1, -1); }
  }
  if (v.length >= 2 && v.startsWith("'") && v.endsWith("'")) return v.slice(1, -1);
  return v;
};

/** The metadata a note's front-matter holds. */
export function stickerMeta(note: Sticker): NoteMeta {
  return {
    id: note.id,
    created: note.created ?? "",
    color: note.color ?? "paper",
    ink: note.ink ?? "ink",
    x: note.x,
    y: note.y,
    w: note.w ?? NOTE_DEFAULT_W,
    h: note.h ?? NOTE_DEFAULT_H,
    pinned: !!note.pinned,
    onTop: !!note.onTop,
    stacked: !!note.stacked,
    archived: !!note.archived,
    z: note.z ?? 0,
    order: note.order ?? 0,
  };
}

/** A note's Markdown source: YAML front-matter with its desk state, then the text. */
export function noteToMarkdown(note: Sticker): string {
  const m = stickerMeta(note);
  const lines = [
    "---",
    `id: ${scalar(m.id ?? "")}`,
    `created: ${scalar(m.created ?? "")}`,
    `color: ${m.color}`,
    `ink: ${m.ink}`,
    `x: ${m.x}`,
    `y: ${m.y}`,
    `w: ${m.w}`,
    `h: ${m.h}`,
    `pinned: ${m.pinned}`,
    `onTop: ${m.onTop}`,
    `stacked: ${m.stacked}`,
    `archived: ${m.archived}`,
    `z: ${m.z}`,
    `order: ${m.order}`,
    "---",
  ];
  return `${lines.join("\n")}\n${note.text}`;
}

const STRING_KEYS = new Set(["id", "color", "ink", "created"]);
const BOOL_KEYS = new Set(["pinned", "onTop", "stacked", "archived"]);
const NUM_KEYS = new Set(["x", "y", "w", "h", "z", "order"]);

/** Split a note file into its front-matter metadata and body text. */
export function parseNoteMarkdown(raw: string): { meta: NoteMeta; text: string } {
  const m = FRONT_MATTER.exec(raw);
  if (!m) return { meta: {}, text: raw };
  const meta: NoteMeta = {};
  for (const line of m[1].split(/\r?\n/)) {
    const i = line.indexOf(":");
    if (i <= 0) continue;
    const key = line.slice(0, i).trim();
    const val = unquote(line.slice(i + 1).trim());
    if (STRING_KEYS.has(key)) (meta as Record<string, unknown>)[key] = val;
    else if (BOOL_KEYS.has(key)) (meta as Record<string, unknown>)[key] = val === "true";
    else if (NUM_KEYS.has(key)) {
      const n = Number(val);
      if (Number.isFinite(n)) (meta as Record<string, unknown>)[key] = n;
    }
  }
  // A body that opens with a `---` rule but carries no known keys is just text.
  if (!Object.keys(meta).length) return { meta: {}, text: raw };
  return { meta, text: raw.slice(m[0].length) };
}
