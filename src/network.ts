/**
 * Network module — Wisp Backend configuration
 *
 * Wisp is a WebSocket-based proxy protocol that allows browser-based
 * systems to make TCP/UDP connections. Browsers can't open raw TCP
 * sockets, so Wisp is THE networking backend for in-browser Linux.
 *
 * See: https://github.com/MercuryWorkshop/wisp-protocol
 */

import { wispBackend, policyBackend } from "unkernel";

export interface NetworkConfig {
  /** Wisp server URL, e.g. "wss://wisp.example/" */
  wispUrl: string;
  /** Optional: allow-list of hostnames the guest can connect to */
  allowedHosts?: Set<string>;
  /** Optional: custom DNS resolver (name → IPv4) */
  dnsResolver?: (name: string) => Promise<string[]>;
}

/**
 * Create a Wisp network backend for the unkernel guest.
 *
 * Architecture:
 *   Guest TCP/UDP → Wisp protocol over WebSocket → Wisp Server → Internet
 *
 * The Wisp server sees host names and ports the guest connects to,
 * and carries plain-HTTP content; TLS from the guest is end-to-end.
 *
 * In a browser, this is the only way to give the guest real networking.
 * In Node, you could use directBackend() instead, but we standardize on
 * Wisp for portability.
 */
export function createNetwork(config: NetworkConfig) {
  const { wispUrl, allowedHosts, dnsResolver } = config;

  // Base Wisp backend — connects to the Wisp proxy server
  let backend = wispBackend(wispUrl, {
    // Custom DNS resolver if provided (e.g. DNS-over-HTTPS)
    ...(dnsResolver ? { lookup: dnsResolver } : {}),
  });

  // If an allow-list is provided, wrap with policyBackend
  // to filter which hosts the guest can reach
  if (allowedHosts && allowedHosts.size > 0) {
    backend = policyBackend(
      backend,
      ({ transport, name }) =>
        transport === "tcp" && !!name && allowedHosts.has(name),
      { connectByName: true }
    );
  }

  return {
    kind: "net" as const,
    backend,
  };
}

/**
 * Default Wisp URL — the official public Wisp demo server.
 * For production, you should run your own Wisp server.
 * See: https://github.com/MercuryWorkshop/wisp-protocol
 */
export const DEFAULT_WISP_URL = "wss://wisp.mercurywork.shop/";
