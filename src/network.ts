/**
 * Network module — Wisp backend configuration
 *
 * Browsers cannot open raw TCP sockets, so the guest reaches the internet
 * through a Wisp server: a WebSocket proxy that carries TCP (and UDP, where
 * the server supports it). See https://github.com/MercuryWorkshop/wisp-protocol
 *
 * Servers are not interchangeable. Some serve only an allow-list of origins:
 * the unkernel.dev server accepts its own page and http://localhost only, so
 * it refuses a deployment domain outright. The two below were measured from a
 * deployed origin (both proxy TCP and UDP/DNS, both accept any origin):
 *
 *   wss://wisp.mercurywork.shop/   20/20 connects, p50 ~1.3 s
 *   wss://wisp.breakmine.com/      20/20 connects, p50 ~1.7 s
 *
 * mercurywork.shop is the default for its lower latency; either can be chosen
 * in the panel, and both stay available so a server going down is one click
 * away from being worked around. VITE_WISP_URL / ?wisp= override the list.
 */

import { wispBackend, policyBackend, type NetBackend } from "unkernel";

/** A Wisp server the app offers. */
export interface WispChoice {
  id: string;
  url: string;
  label: string;
  /** What it is, said plainly: for the picker. */
  note: string;
}

/** The servers the app ships with, best first (measured: see the top of this file). */
export const WISP_CHOICES: readonly WispChoice[] = Object.freeze([
  { id: "mercurywork", url: "wss://wisp.mercurywork.shop/", label: "Mercury Workshop", note: "Default, fastest (about 1.3 s)." },
  { id: "breakmine", url: "wss://wisp.breakmine.com/", label: "Breakmine", note: "Backup, slower (about 1.7 s)." },
]);

/** The default server's URL. */
export const DEFAULT_WISP_URL = WISP_CHOICES[0].url;

/** localStorage: the server the user picked (an id from WISP_CHOICES, or a custom URL). */
const WISP_KEY = "liteos.wisp";

/** The saved pick: an id, or a URL for a server the app does not ship with. */
export function loadWispChoice(): string | null {
  try {
    const v = localStorage.getItem(WISP_KEY);
    return v && v.trim() ? v.trim() : null;
  } catch {
    return null;
  }
}

export function saveWispChoice(idOrUrl: string): void {
  try {
    const v = idOrUrl.trim();
    if (!v || v === WISP_CHOICES[0].id) localStorage.removeItem(WISP_KEY);
    else localStorage.setItem(WISP_KEY, v);
  } catch {}
}

/** A relative URL ("/wisp/") follows the page's own origin, ws: or wss: as the page is. */
function normalize(u: string): string {
  if (/^wss?:\/\//i.test(u) || typeof location === "undefined") return u;
  try {
    const url = new URL(u, location.href);
    if (url.protocol === "https:" || url.protocol === "http:") {
      url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
    }
    return url.href;
  } catch {
    return u;
  }
}

/** The URL a saved value names: a known id's URL, or the value as a URL. */
export function wispUrlOf(idOrUrl: string): string {
  return WISP_CHOICES.find((c) => c.id === idOrUrl)?.url ?? idOrUrl;
}

/** The URL this load uses for a saved pick (falls back to the default). */
export function selectedWispUrl(): string {
  const saved = loadWispChoice();
  return saved ? normalize(wispUrlOf(saved)) : DEFAULT_WISP_URL;
}

/**
 * The Wisp servers this load may use:
 *   1. ?wisp=<url>[,<url>...] — a per-load override
 *   2. VITE_WISP_URL — what this deployment was built with
 *   3. the server the user picked (or the default)
 *
 * An explicit choice replaces the default rather than joining it: falling back
 * to another server would paper over a misconfigured deployment and report the
 * wrong URL as the one that failed.
 */
export function wispServers(): string[] {
  const fromQuery =
    typeof location !== "undefined"
      ? new URLSearchParams(location.search).get("wisp")?.split(",").map((s) => s.trim()).filter(Boolean) ?? []
      : [];
  const fromBuild = (import.meta.env.VITE_WISP_URL ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  const chosen = [...fromQuery, ...fromBuild];
  const list = chosen.length ? chosen : [selectedWispUrl()];
  return [...new Set(list)].map(normalize);
}

/** Whether this deployment was given a Wisp server of its own (so the picker is moot). */
export const hasOwnWispServer = (): boolean =>
  Boolean(import.meta.env.VITE_WISP_URL) ||
  (typeof location !== "undefined" && new URLSearchParams(location.search).has("wisp"));

/**
 * A `ping` for a Wisp backend.
 *
 * The Wisp protocol carries TCP and UDP only: there is no ICMP tunnel, so a
 * guest `ping` of a host beyond the gateway has nowhere to go and the SDK
 * answers "administratively prohibited". Browsers cannot send ICMP either.
 *
 * What a browser can do is open a TCP connection to the host's HTTP port and
 * ask for one byte back. That is the same question `ping` asks, one layer up,
 * and it is the only honest signal available: a Wisp backend reports
 * `onConnect` the moment it *sends* its CONNECT frame, before the remote has
 * answered, so that event says nothing about reachability. Only a real reply,
 * or a real refusal, does.
 *
 * The probe therefore succeeds when the host:
 *   - answers with bytes (an HTTP status line), or
 *   - resets the connection (ECONNREFUSED: it is up, just not on that port).
 * It fails when nothing arrives within the budget, or the attempt errors.
 */
const PROBE_PORTS = [80, 443];

/** A minimal HTTP request: enough for a server to answer something. */
const request = (host: string) =>
  new TextEncoder().encode(
    `GET / HTTP/1.1\r\nHost: ${host}\r\nUser-Agent: liteos-ping\r\nAccept: */*\r\nConnection: close\r\n\r\n`,
  );

function probePort(backend: NetBackend, host: string, port: number, timeoutMs: number): Promise<boolean> {
  return new Promise((resolve) => {
    let settled = false;
    let conn: ReturnType<NetBackend["connect"]> | null = null;
    const finish = (ok: boolean) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try { conn?.destroy(); } catch {}
      resolve(ok);
    };
    const timer = setTimeout(() => finish(false), Math.max(1200, timeoutMs));
    try {
      conn = backend.connect({ host, port }, {
        // Not a signal (see above): the frame is merely queued.
        onConnect: () => {
          // Ask for something. A TLS port answers with handshake bytes; a
          // plain HTTP port answers the request; both prove the host is there.
          try { conn?.write(request(host)); } catch {}
        },
        // Any byte from the remote proves it is up.
        onData: () => finish(true),
        onEnd: () => finish(true),
        onDrain: () => {},
        onClose: (error: Error | null) => {
          // A reset is an answer: the host exists, nothing listens there.
          finish(!!error && (error as { code?: string }).code === "ECONNREFUSED");
        },
      });
    } catch {
      finish(false);
    }
  });
}

/**
 * The backend of a `net.backend.kind: "wisp"` spec, with a `ping` hook: the
 * SDK's NetStack calls `backend.ping(host, timeoutMs)` for a guest's ICMP echo
 * and replies only when it resolves true.
 */
export function withPing(backend: NetBackend): NetBackend {
  return {
    connect: backend.connect.bind(backend),
    lookup: backend.lookup.bind(backend),
    ...(backend.udp ? { udp: backend.udp.bind(backend) } : {}),
    ...(backend.close ? { close: backend.close.bind(backend) } : {}),
    ping: async (host: string, timeoutMs: number) => {
      for (const port of PROBE_PORTS) {
        if (await probePort(backend, host, port, timeoutMs)) return true;
      }
      return false;
    },
  };
}

/** Create a Wisp backend over `servers` (see wispServers()). */
export function createWispBackend(servers: string[], log?: (msg: string) => void): NetBackend {
  return wispBackend(servers, log ? { log } : {});
}

/** Wrap a backend with a host allow-list (unused by default; kept for callers that want one). */
export function restrictToHosts(backend: NetBackend, hosts: Set<string>): NetBackend {
  if (!hosts.size) return backend;
  return policyBackend(backend, ({ transport, name }: { transport: string; name?: string }) =>
    transport === "tcp" && !!name && hosts.has(name), { connectByName: true }) as unknown as NetBackend;
}
