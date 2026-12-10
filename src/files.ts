/**
 * Files: the small amount of path and listing logic the file manager needs.
 *
 * The desktop page has no filesystem of its own — the guest VM owns the files.
 * Everything here either builds a shell command string or parses what one
 * printed; the actual I/O lives in Machine (see files* methods).
 */

/** Where the file manager opens first: the guest user's home. */
export const FILES_ROOT = "/home/user";

export interface FileEntry {
  name: string;
  dir: boolean;
  /** Bytes, or 0 for directories. */
  size: number;
  /** Seconds since the epoch, 0 when stat failed (e.g. a broken symlink). */
  mtime: number;
  /** True when the guest reports the file as executable. */
  exec: boolean;
}

/** Quote a path for /bin/sh: single quotes, with embedded ones spliced back in. */
export function shq(value: string): string {
  return `'${value.replace(/'/g, `'\\''`)}'`;
}

/** Join a directory and a child name, avoiding a doubled slash. */
export function joinPath(dir: string, name: string): string {
  return dir.replace(/\/+$/, "") + "/" + name.replace(/^\/+/, "");
}

/** The directory above `path`, stopping at the guest's root. */
export function parentPath(path: string): string {
  const trimmed = path.replace(/\/+$/, "");
  if (!trimmed || trimmed === "/") return "/";
  const idx = trimmed.lastIndexOf("/");
  return idx <= 0 ? "/" : trimmed.slice(0, idx);
}

/** A path split into crumbs, each with the absolute path it points at. */
export function crumbs(path: string): { label: string; path: string }[] {
  const parts = path.split("/").filter(Boolean);
  const out: { label: string; path: string }[] = [{ label: "/", path: "/" }];
  let acc = "";
  for (const p of parts) {
    acc += `/${p}`;
    out.push({ label: p, path: acc });
  }
  return out;
}

/**
 * Reject names that would escape the directory or break the shell.
 * Uploads and "new folder" both go through this.
 */
export function safeName(raw: string): string | null {
  const name = raw.trim();
  if (!name) return null;
  if (name === "." || name === "..") return null;
  if (/[/\\\0]/.test(name)) return null;
  return name;
}

/** "1.4 MB", "12 KB", "834 B" — enough precision for a file row. */
export function formatSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "—";
  const units = ["B", "KB", "MB", "GB", "TB"];
  let n = bytes;
  let u = 0;
  while (n >= 1024 && u < units.length - 1) {
    n /= 1024;
    u++;
  }
  const digits = n >= 100 || u === 0 ? 0 : 1;
  return `${n.toFixed(digits)} ${units[u]}`;
}

/** mtime as a short local date, or a dash when unknown. */
export function formatTime(secs: number): string {
  if (!secs) return "—";
  const d = new Date(secs * 1000);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric" }) +
    " " + d.toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit", hour12: false });
}

/**
 * The shell command that dumps one directory.
 *
 * Records are NUL-separated (`type`, `size`, `mtime`, `name`) because filenames
 * may legally contain tabs and newlines. `.` and `..` are skipped, and a path
 * that is not a directory exits 1 rather than printing an empty listing.
 */
export function listCommand(dir: string): string {
  return [
    `cd ${shq(dir)} || exit 1`,
    `for f in .* *; do`,
    `  case "$f" in .|..) continue ;; esac`,
    `  if [ -e "$f" ] || [ -L "$f" ]; then`,
    `    if [ -d "$f" ]; then t=d; else t=f; fi`,
    `    s=$(stat -c %s "$f" 2>/dev/null || echo 0)`,
    `    m=$(stat -c %Y "$f" 2>/dev/null || echo 0)`,
    `    x=0; [ -x "$f" ] && x=1`,
    `    printf '%s\\0%s\\0%s\\0%s\\0%s\\0' "$t" "$s" "$m" "$x" "$f"`,
    `  fi`,
    `done`,
  ].join("\n");
}

/** Turn that NUL-separated dump into entries, directories first. */
export function parseListing(stdout: string): FileEntry[] {
  const fields = stdout.split("\0");
  const out: FileEntry[] = [];
  // A trailing record leaves an empty last field; step in groups of five.
  for (let i = 0; i + 4 < fields.length; i += 5) {
    const name = fields[i + 4];
    if (!name) continue;
    out.push({
      dir: fields[i] === "d",
      size: Number(fields[i + 1]) || 0,
      mtime: Number(fields[i + 2]) || 0,
      exec: fields[i + 3] === "1",
      name,
    });
  }
  out.sort((a, b) => (a.dir !== b.dir ? (a.dir ? -1 : 1) : a.name.localeCompare(b.name)));
  return out;
}

/** Pick a name that is not already taken, appending " (n)" before the suffix. */
export function uniqueName(taken: Set<string>, name: string): string {
  if (!taken.has(name)) return name;
  const dot = name.lastIndexOf(".");
  const stem = dot > 0 ? name.slice(0, dot) : name;
  const ext = dot > 0 ? name.slice(dot) : "";
  for (let n = 1; n < 10000; n++) {
    const candidate = `${stem} (${n})${ext}`;
    if (!taken.has(candidate)) return candidate;
  }
  return `${stem}-${Date.now()}${ext}`;
}

/** base64 → bytes, tolerant of the line wrapping busybox's base64 emits. */
export function base64ToBytes(b64: string): Uint8Array {
  const clean = b64.replace(/\s+/g, "");
  const bin = atob(clean);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
