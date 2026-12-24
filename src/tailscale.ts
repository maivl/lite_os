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
import type { TailscaleControlState as ControlState } from "unkernel";

export type TailscaleState =
  | "off"            // not enabled
  | "loading"        // starting up
  | "needs-login"    // waiting for OAuth (authurl received)
  | "needs-approval" // registered, waiting on an admin to approve the machine
  | "starting"       // authorized, connecting
  | "running"        // connected, has 100.x address
  | "stopped"        // shut down
  | "error";         // failed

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
  state?: ControlState;   // saved node identity
  hostname?: string;
  exitNode?: string | null;
}

// ─── localStorage persistence ─────────────────────────────
// The node's keys are the device's identity on the tailnet: secrets, kept in
// this browser only and never logged. They are stored as the SDK's ControlState
// (machineKey/nodeKey/discoKey, plus the registration). A key that does not
// parse is dropped rather than handed to the SDK, which throws on bad ones and
// would take the whole boot down with it.
const TS_KEY = "liteos.tailscale";

interface SavedTailscale {
  /** SDK ControlState: the node's private keys and its registration. */
  nodeState?: ControlState;
  /** Pre-auth key for the next login (cleared once the node is authorized). */
  authKey?: string;
  /** Exit node choice, applied at boot and on the running node. */
  exitNode?: string;
}

const PRIVKEY = /^privkey:[0-9a-f]{64}$/i;

/** The SDK's ControlState, or null when any key is malformed. */
function validNodeState(x: unknown): ControlState | null {
  if (!x || typeof x !== "object") return null;
  const s = x as Record<string, unknown>;
  const keys = [s.machineKey, s.nodeKey, s.discoKey];
  if (!keys.every((k) => typeof k === "string" && PRIVKEY.test(k))) return null;
  if (s.oldNodeKey !== undefined && !(typeof s.oldNodeKey === "string" && PRIVKEY.test(s.oldNodeKey))) return null;
  return x as ControlState;
}

const TS_ENABLED_KEY = "liteos.tailscale.on";

/** Whether the node was switched on from the panel (kept across boots). */
export function tailscaleEnabled(): boolean {
  try { return localStorage.getItem(TS_ENABLED_KEY) === "1"; } catch { return false; }
}

export function setTailscaleEnabled(on: boolean): void {
  try {
    if (on) localStorage.setItem(TS_ENABLED_KEY, "1");
    else localStorage.removeItem(TS_ENABLED_KEY);
  } catch {}
}

/**
 * Tailscale boots only when asked for: enabled from the panel, or a saved node
 * identity / auth key exists. Starting it unconditionally made every boot
 * await loading the Tailscale client for a tunnel most users never use.
 */
export function wantsTailscale(): boolean {
  if (tailscaleEnabled()) return true;
  const saved = loadSavedTailscale();
  return !!saved.nodeState || !!saved.authKey;
}

export function loadSavedTailscale(): SavedTailscale {
  try {
    const raw = localStorage.getItem(TS_KEY);
    if (!raw) return {};
    const o = JSON.parse(raw) as Record<string, unknown>;
    if (!o || typeof o !== "object") return {};
    const node = validNodeState(o.nodeState);
    const authKey = typeof o.authKey === "string" && o.authKey ? o.authKey : undefined;
    const exitNode = typeof o.exitNode === "string" && o.exitNode.trim() ? o.exitNode.trim() : undefined;
    return { ...(node ? { nodeState: node } : {}), ...(authKey ? { authKey } : {}), ...(exitNode ? { exitNode } : {}) };
  } catch {
    return {};
  }
}

function writeSaved(s: SavedTailscale): void {
  try {
    const out = {
      ...(s.nodeState ? { nodeState: s.nodeState } : {}),
      ...(s.authKey ? { authKey: s.authKey } : {}),
      ...(s.exitNode ? { exitNode: s.exitNode } : {}),
    };
    if (Object.keys(out).length) localStorage.setItem(TS_KEY, JSON.stringify(out));
    else localStorage.removeItem(TS_KEY);
  } catch {
    // Quota or blocked storage: the node runs, it just will not be remembered.
  }
}

export function saveTailscaleState(nodeState: ControlState): void {
  const s = loadSavedTailscale();
  s.nodeState = nodeState;
  // Authorized: the auth key has done its job and should not linger.
  if (nodeState.authorized) delete s.authKey;
  writeSaved(s);
}

export function saveAuthKey(key: string): void {
  const s = loadSavedTailscale();
  s.authKey = key;
  writeSaved(s);
}

export function saveExitNode(choice: string | null): void {
  const s = loadSavedTailscale();
  const c = choice?.trim();
  if (c) s.exitNode = c;
  else delete s.exitNode;
  writeSaved(s);
}

export function clearTailscaleState(): void {
  try {
    localStorage.removeItem(TS_KEY);
  } catch {}
}

/**
 * Log out ran: the node still emits its identity as it shuts down, and saving
 * that would write the keys back after they were deleted. The guard clears on
 * the next boot (the module reloads).
 */
let forgotten = false;
export const markTailscaleForgotten = (): void => {
  forgotten = true;
};

// ─── Build Tailscale spec for kernel worker ───────────────
export function createTailscaleConfig(opts?: {
  authKey?: string;
  hostname?: string;
  exitNode?: string;
}): TailscaleConfig {
  const saved = loadSavedTailscale();
  // A logged-in node needs no auth key (and keeping one after login is a leak).
  const loggedIn = !!saved.nodeState?.authorized;
  return {
    authKey: opts?.authKey ?? (loggedIn ? undefined : saved.authKey),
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
    case "state": {
      // The node's identity (keys + registration): persist it so the next boot
      // resumes as the same device instead of asking for a new login.
      if (forgotten) return current;
      const s = validNodeState(e.state);
      if (s) saveTailscaleState(s);
      return current; // the UI follows the status events, not this one
    }

    case "authurl":
      // OAuth login needed — show the URL to the user
      return {
        ...current,
        state: "needs-login",
        authUrl: e.url,
      };

    case "status": {
      // The SDK reports its state as `status`, where createKernel's callback is
      // TailscaleEvent ("status" -> TailscaleStatus). Our message type names the
      // event "status", so the payload arrives as `msg.status`; its own field is
      // `status.state`, not `status.status` (TailscaleStatus, not ControlStatus).
      const st = e.status;
      if (!st) return current;

      const newState = mapState(st.state ?? st.control);

      // A node that is not running has no address, name or peers to show:
      // carrying the last ones over would report a dead tunnel as live.
      if (newState !== "running" && newState !== "starting") {
        return { ...current, state: newState, address: undefined, onlinePeers: 0, error: st.error ?? undefined };
      }

      return {
        ...current,
        state: newState,
        address: st.addresses?.[0] ?? current.address,
        name: st.name || current.name,
        // The pending login is spent once the node is running: keeping the URL
        // would offer a stale link on the next open.
        authUrl: newState === "running" ? undefined : st.authURL ?? current.authUrl,
        onlinePeers: st.peers?.filter((p: any) => p.online)?.length ?? 0,
        error: st.error ?? undefined,
      };
    }

    case "logged-out":
      return { state: "off" };

    default:
      return current;
  }
}

/** The SDK's TailscaleState (and the control loop's own states) to the UI's. */
function mapState(s: string | undefined): TailscaleState {
  switch (s) {
    case "running":
      return "running";
    case "connecting":
    case "starting":
      return "starting";
    case "needs-login":
      return "needs-login";
    case "needs-machine-auth":
      // Registered, but an admin has to approve the machine in the tailnet.
      return "needs-approval";
    case "logged-out":
    case "stopped":
      return "stopped";
    case "idle":
      return "loading";
    case "polling":
    case "backoff":
    case "registering":
      return "starting";
    default:
      return "loading";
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

// ─── Logout: expire the key, clear what this browser saved ─
/**
 * Log out. `expire` expires the node key at the login server (the SDK's
 * logout(), which needs the node still running): the device leaves the
 * tailnet instead of lingering as an offline machine. Either way the keys
 * this browser saved are gone, so the next boot joins as a new device.
 * `forgotten` first, or the node's shutdown would save its identity again.
 */
export async function tailscaleLogout(expire: (() => Promise<void>) | null): Promise<void> {
  markTailscaleForgotten();
  try {
    if (expire) await Promise.race([expire(), new Promise((_, no) => setTimeout(() => no(new Error("no answer in 10 s")), 10000))]);
  } catch {
    // The keys are forgotten here regardless; the device may stay listed
    // as offline in the admin console for the user to remove.
  }
  clearTailscaleState();
}
