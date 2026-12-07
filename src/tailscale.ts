/**
 * Tailscale integration — simplified from unkernel.dev
 *
 * OAuth flow:
 *   1. No authKey → SDK emits "authurl" event with login URL
 *   2. User opens URL in new tab → Tailscale OAuth page
 *   3. User authorizes device → SDK status → "Running"
 *   4. Node identity (keys) saved to localStorage for persistence
 *
 * With authKey: direct login, no interactive OAuth needed.
 */

// ─── Types ─────────────────────────────────────────────────
export type TailscaleState =
  | "off"          // not enabled
  | "loading"      // starting up
  | "needs-login"  // waiting for OAuth (authurl received)
  | "starting"     // authorized, connecting
  | "running"      // connected, has 100.x address
  | "stopped"      // shut down
  | "error";       // failed

export interface TailscaleStatus {
  state: TailscaleState;
  /** The 100.x.x.x address on tailnet */
  address?: string;
  /** Node hostname */
  name?: string;
  /** OAuth login URL (when state = "needs-login") */
  authUrl?: string;
  /** Number of online peers */
  onlinePeers?: number;
  /** Error message (when state = "error") */
  error?: string;
}

export interface TailscaleConfig {
  authKey?: string;
  state?: unknown;       // saved node identity
  hostname?: string;
  exitNode?: string | null;
}

// ─── localStorage persistence ─────────────────────────────
const TS_KEY = "liteos.tailscale";

interface SavedTailscale {
  /** Node identity (machine/node/disco keys + registration) */
  nodeState?: unknown;
  /** Auth key for non-interactive login */
  authKey?: string;
  /** Exit node choice */
  exitNode?: string;
}

export function loadSavedTailscale(): SavedTailscale {
  try {
    const raw = localStorage.getItem(TS_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

export function saveTailscaleState(nodeState: unknown): void {
  try {
    const saved = loadSavedTailscale();
    saved.nodeState = nodeState;
    localStorage.setItem(TS_KEY, JSON.stringify(saved));
  } catch {
    // State too large — in production use OPFS
  }
}

export function saveAuthKey(key: string): void {
  try {
    const saved = loadSavedTailscale();
    saved.authKey = key;
    localStorage.setItem(TS_KEY, JSON.stringify(saved));
  } catch {}
}

export function clearTailscaleState(): void {
  try {
    localStorage.removeItem(TS_KEY);
  } catch {}
}

// ─── Build Tailscale spec for kernel worker ───────────────
export function createTailscaleConfig(opts?: {
  authKey?: string;
  hostname?: string;
  exitNode?: string;
}): TailscaleConfig {
  const saved = loadSavedTailscale();
  return {
    authKey: opts?.authKey ?? saved.authKey,
    state: saved.nodeState,
    hostname: opts?.hostname ?? "liteos",
    exitNode: opts?.exitNode ?? saved.exitNode ?? null,
  };
}

// ─── Event handler ─────────────────────────────────────────
/**
 * Process a Tailscale event from the kernel worker.
 * Returns the updated status for the UI.
 */
export function handleTailscaleEvent(
  e: { type: string; state?: any; url?: string; status?: any },
  current: TailscaleStatus
): TailscaleStatus {
  switch (e.type) {
    case "state":
      // Node identity received — save for persistence
      if (e.state) {
        saveTailscaleState(e.state);
      }
      return current; // state event doesn't change UI status directly

    case "authurl":
      // OAuth login needed — show the URL to the user
      return {
        ...current,
        state: "needs-login",
        authUrl: e.url,
      };

    case "status": {
      const st = e.status;
      if (!st) return current;

      // Map SDK status to our states
      let newState: TailscaleState = current.state;
      if (st.status === "Running" || st.status === "running") newState = "running";
      else if (st.status === "Starting" || st.status === "starting") newState = "starting";
      else if (st.status === "NeedsLogin" || st.status === "needs-login") newState = "needs-login";
      else if (st.status === "Stopped" || st.status === "stopped") newState = "stopped";
      else if (st.status === "Failed" || st.status === "failed") newState = "error";

      return {
        state: newState,
        address: st.addresses?.[0],
        name: st.name,
        authUrl: st.authURL ?? current.authUrl,
        onlinePeers: st.peers?.filter((p: any) => p.online)?.length ?? 0,
        error: st.error,
      };
    }

    default:
      return current;
  }
}

// ─── OAuth: open login URL in new tab ─────────────────────
export function openTailscaleLogin(url: string): void {
  // Only open http(s) URLs
  try {
    const u = new URL(url);
    if (u.protocol === "http:" || u.protocol === "https:") {
      window.open(u.href, "_blank", "noopener,noreferrer");
    }
  } catch {
    // Invalid URL — ignore
  }
}

// ─── Logout: clear saved state ────────────────────────────
export function tailscaleLogout(): void {
  clearTailscaleState();
}
