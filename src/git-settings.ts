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
  /** Absolute path inside the guest, e.g. /root/notes. Empty = disabled. */
  repoPath: string;
  /** Branch to commit on. */
  branch: string;
  /** Path inside the repo where notes are written, relative to repoPath. */
  subdir: string;
  /** Commit each time a note is saved. */
  autoCommit: boolean;
  /** git user.name / user.email used for commits. */
  userName: string;
  userEmail: string;
}

const KEY = "liteos.git";

export const DEFAULT_GIT: GitSettings = {
  repoPath: "/home/user/notes",
  branch: "main",
  subdir: "",
  autoCommit: true,
  userName: "liteos-notes",
  userEmail: "notes@liteos.local",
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
      userName: typeof o.userName === "string" && o.userName ? o.userName : DEFAULT_GIT.userName,
      userEmail: typeof o.userEmail === "string" && o.userEmail ? o.userEmail : DEFAULT_GIT.userEmail,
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

/** A note's Markdown source, written to the repo as-is. */
export function noteToMarkdown(note: { text: string }): string {
  return note.text;
}
