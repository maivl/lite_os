import { wispBackend, policyBackend, type NetBackend } from "unkernel";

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
