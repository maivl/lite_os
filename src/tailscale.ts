/**
 * Tailscale integration module
 *
 * Tailscale is a mesh VPN based on WireGuard. In unkernel, the
 * Tailscale client runs as JavaScript inside the SDK — it talks to
 * the Tailscale coordination server over WebSocket and carries
 * WireGuard over Tailscale's DERP relays.
 *
 * The guest gets a 100.x.x.x address on a `tailscale0` interface
 * and can reach tailnet devices by address or MagicDNS name.
 *
 * No UDP, no helper on the host needed — every packet is relayed.
 */

export interface TailscaleConfig {
  /** Pre-auth key from Tailscale admin console. Without it, login is interactive. */
  authKey?: string;
  /** Saved state from a previous run (keeps the same node identity). */
  state?: unknown;
  /** Hostname for this node in the tailnet (default: "unkernel"). */
  hostname?: string;
  /** Exit node: a device's name or 100.x address. Takes all IPv4 traffic + DNS. */
  exitNode?: string | null;
  /** Accept routes advertised by peers. */
  acceptRoutes?: boolean;
  /** Headscale server URL (self-hosted Tailscale control plane). */
  controlURL?: string;
  /** Control plane public key (required for Headscale). */
  controlPublicKey?: string;
}

export interface TailscaleEvent {
  type: "state" | "authurl" | "status";
  /** For "state": the node's keys — save this to persist identity. */
  state?: unknown;
  /** For "authurl": URL for interactive login (no authKey). */
  url?: string;
  /** For "status": current Tailscale status. */
  status?: {
    status: string;
    addresses?: string[];
    exitNode?: string;
    exitNodes?: string[];
  };
}

/**
 * Build the Tailscale network spec for unkernel's createKernel().
 *
 * This is merged into the `net` option:
 *   net: { kind: "net", backend: wispBackend(...), tailscale: {...} }
 *
 * The Tailscale client loads only when the option is used.
 */
export function createTailscaleSpec(config: TailscaleConfig) {
  return {
    authKey: config.authKey,
    state: config.state,
    hostname: config.hostname ?? "unkernel",
    exitNode: config.exitNode,
    acceptRoutes: config.acceptRoutes,
    ...(config.controlURL ? { controlURL: config.controlURL } : {}),
    ...(config.controlPublicKey ? { controlPublicKey: config.controlPublicKey } : {}),
  };
}

/**
 * Create a Tailscale event handler that:
 * - Saves state (node identity) when received
 * - Logs auth URL for interactive login
 * - Reports status changes
 */
export function createTailscaleHandler(
  callbacks: {
    onState?: (state: unknown) => void;
    onAuthUrl?: (url: string) => void;
    onStatus?: (status: TailscaleEvent["status"]) => void;
  }
) {
  return (e: TailscaleEvent) => {
    switch (e.type) {
      case "state":
        // Save this — it's the node's identity (keys).
        // Pass it back as `state` in the next run to keep the same node.
        callbacks.onState?.(e.state);
        break;
      case "authurl":
        // No authKey was provided — user needs to visit this URL to log in.
        callbacks.onAuthUrl?.(e.url!);
        break;
      case "status":
        // Status update: "NeedsLogin", "NeedsMachineAuth", "Starting", "Running"...
        callbacks.onStatus?.(e.status);
        break;
    }
  };
}

/**
 * Load saved Tailscale state from localStorage.
 * This persists the node's identity across browser sessions.
 */
export function loadTailscaleState(): unknown | null {
  try {
    const saved = localStorage.getItem("unkernel-tailscale-state");
    return saved ? JSON.parse(saved) : null;
  } catch {
    return null;
  }
}

/**
 * Save Tailscale state to localStorage.
 */
export function saveTailscaleState(state: unknown): void {
  try {
    localStorage.setItem("unkernel-tailscale-state", JSON.stringify(state));
  } catch {
    // State may be too large for localStorage; in production use OPFS or IndexedDB.
  }
}
