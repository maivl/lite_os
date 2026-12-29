// SPDX-License-Identifier: MIT
/**
 * Kernel Worker — runs unkernel in a Web Worker
 *
 * One kernel, many terminals. The console (hvc0) is terminal 0; every extra
 * tab is a pty on its own (vm.spawn()), so opening a tab costs a shell, not a
 * machine. Closing a tab ends just that pty; closing the window terminates the
 * worker, and with it the kernel and every session.
 *
 * Message protocol:
 *   main → worker: { type: "boot", config }
 *                  { type: "input", data }            console (terminal 0)
 *                  { type: "attach", id, cols, rows } open a pty tab
 *                  { type: "pty-input", id, data }
 *                  { type: "pty-resize", id, cols, rows }
 *                  { type: "pty-close", id }
 *                  { type: "tailscale-status" } | { type: "tailscale-logout" }
 *   worker → main: { type: "output", text }          console output
 *                  { type: "userspace", why }
 *                  { type: "ready" } | { type: "error", message }
 *                  { type: "attached", id } | { type: "attach-error", id, message }
 *                  { type: "pty-output", id, text } | { type: "pty-closed", id }
 *                  { type: "tailscale", event } | { type: "tailscale-log" }
 */

/// <reference lib="webworker" />

import { createKernel, encodeSnapshot, decodeSnapshot, ConsoleRouter, type Pty, type NetBackend } from "unkernel";
import { withPing } from "../network";

// Worker context
const ctx = self as unknown as DedicatedWorkerGlobalScope;

interface BootConfig {
  distro: string; // Alpine erofs image URL (HTTP, read lazily with Range requests)
  /** Wisp server(s): a string or a list; the SDK takes the first handshake that wins. */
  wispUrl: string | string[];
  tailscale?: {
    authKey?: string;
    state?: unknown;
    hostname?: string;
    exitNode?: string | null;
  };
  memoryMiB?: number;
}

/** The kernel as this worker holds it (inline: it runs on this thread). */
type Vm = Awaited<ReturnType<typeof createKernel>>;

let vm: Vm | null = null;
let consoleSize: { cols: number; rows: number } | null = null;
let syncing = false;
let syncTimer: ReturnType<typeof setInterval> | null = null;
let syncSoon: ReturnType<typeof setTimeout> | null = null;

async function syncNow(): Promise<boolean> {
  if (!vm || syncing || !vm.sync) return false;
  syncing = true;
  try {
    return await vm.sync({ timeout: 1500 });
  } catch {
    return false;
  } finally {
    syncing = false;
  }
}

/** Flush guest disk writes shortly after input, so a quick refresh keeps them. */
function scheduleSync(delay = 120): void {
  if (syncSoon) clearTimeout(syncSoon);
  syncSoon = setTimeout(() => {
    syncSoon = null;
    void syncNow();
  }, delay);
}

/** Extra terminals: id -> its pty on the guest. */
const ptys = new Map<string, Pty>();

/** The kernel as an instance: spawn() lives on KernelInstance, not on the handle type. */
type Spawnable = {
  spawn(file?: string, args?: readonly string[], opts?: { cols?: number; rows?: number }): Promise<Pty>;
  exec(
    file: string,
    args?: readonly string[],
    opts?: { cwd?: string; input?: string | Uint8Array; timeout?: number; user?: string | number },
  ): Promise<{ stdout: string; stderr: string; exitCode: number | null }>;
};
const instance = (): Spawnable | null => vm as unknown as Spawnable | null;

/**
 * Defaults the guest should have without anyone configuring anything: a UTF-8
 * locale and LESSCHARSET for every shell (login shells read /etc/profile.d,
 * interactive non-login ones read kw-*.sh through /usr/lib/kw/shrc), plus a
 * system gitconfig that never escapes non-ASCII paths or commit messages.
 * Written through root once; markers keep later boots from writing again.
 */
const GUEST_DEFAULTS = [
  "set -e",
  "P=/etc/profile.d/kw-utf8.sh",
  "if ! grep -q 'liteos-utf8' \"$P\" 2>/dev/null; then",
  "mkdir -p /etc/profile.d",
  "cat > \"$P\" <<'LITEOS_UTF8'",
  "# liteos-utf8",
  'case "${LANG:-}" in ""|C|POSIX) export LANG=C.UTF-8 ;; esac',
  'case "${LC_ALL:-}" in ""|C|POSIX) export LC_ALL=C.UTF-8 ;; esac',
  'export CHARSET=${CHARSET:-UTF-8}',
  'export LESSCHARSET=${LESSCHARSET:-utf-8}',
  "LITEOS_UTF8",
  "fi",
  "if [ ! -f /etc/gitconfig ]; then",
  "cat > /etc/gitconfig <<'LITEOS_GIT'",
  "[core]",
  "\tquotepath = false",
  "[i18n]",
  "\tcommitEncoding = utf-8",
  "\tlogOutputEncoding = utf-8",
  "LITEOS_GIT",
  "fi",
].join("\n");

async function seedGuestDefaults(inst: Spawnable | null): Promise<void> {
  if (!inst) return;
  try {
    await inst.exec("/bin/sh", ["-c", GUEST_DEFAULTS], { user: "root", timeout: 20000 });
  } catch {
    // Best effort: the image's own profile still gives login shells LANG.
  }
}

/** Read a pty's output stream until it ends, forwarding every chunk. */
async function pumpPty(id: string, pty: Pty): Promise<void> {
  const reader = pty.output.getReader();
  const decoder = new TextDecoder();
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      const text = decoder.decode(value, { stream: true });
      if (text) {
        ctx.postMessage({ type: "pty-output", id, text });
        scheduleSync(200);
      }
    }
  } catch {
    // The stream errors once the session is gone (closed, reset, exited).
  } finally {
    ptys.delete(id);
    ctx.postMessage({ type: "pty-closed", id });
  }
}

ctx.addEventListener("message", async (event: MessageEvent) => {
  const msg = event.data;

  switch (msg.type) {
    case "boot": {
      try {
        const config: BootConfig = msg.config;
        const bootStart = performance.now();

        // Build network spec with Wisp backend
        const servers = Array.isArray(config.wispUrl) ? config.wispUrl : [config.wispUrl];
        const netSpec: Record<string, unknown> = {
          kind: "net",
          backend: { kind: "wisp", servers },
        };

        // Add Tailscale if configured
        if (config.tailscale) {
          netSpec.tailscale = {
            authKey: config.tailscale.authKey,
            state: config.tailscale.state,
            hostname: config.tailscale.hostname ?? "unkernel",
            exitNode: config.tailscale.exitNode,
          };
        }

        // ConsoleRouter splits the console: dmesg noise goes to onKernelLine,
        // the guest's own output to onUserOutput. Only the latter reaches the
        // terminal, so a boot does not open with a hundred kernel lines; a
        // panic or oops still shows, dimmed, so a real failure is never silent.
        const router = new ConsoleRouter({
          onUserspace: (why) => ctx.postMessage({ type: "userspace", why }),
          onUserOutput: (text) => {
            ctx.postMessage({ type: "output", text });
            scheduleSync(200);
          },
          onKernelLine: (line, info) => {
            if (info.important) ctx.postMessage({ type: "output", text: `\x1b[2m${line}\x1b[0m\r\n` });
          },
        });
        vm = await createKernel({
          distro: config.distro,
          net: netSpec as any,
          disks: [{ kind: "data", template: "bundled", backend: "opfs" }],
          memoryMiB: config.memoryMiB ?? 256,
          // This code already runs in a Web Worker, so the kernel is inline
          // here. `worker: true` would ask the SDK to start a second worker
          // from inside this one, nesting a worker for nothing.
          vsock: true, // the pty sessions of the extra terminal tabs

          // Raw console bytes: routed here, never forwarded as they are.
          onOutput: (bytes: Uint8Array) => {
            router.write(bytes);
          },

          // Forward the SDK's real boot stages (download → compile → memory →
          // instantiate → start) so the page can drive an honest progress bar.
          onProgress: (p: unknown) => {
            ctx.postMessage({ type: "boot-progress", progress: p, at: Math.round(performance.now() - bootStart) });
          },

          // Forward Tailscale events to main thread
          onTailscale: (e: any) => {
            ctx.postMessage({ type: "tailscale", event: e });
          },

          // SDK logs: Tailscale's control/DERP errors and the network's own
          // ("wisp server ... unavailable") live here. Without them the page
          // only sees a bare, silent failure when the network is down.
          log: (msg: string) => {
            if (/\[tailscale\]|tailscale|derp|control/i.test(msg)) ctx.postMessage({ type: "tailscale-log", message: msg });
            else if (/\[net\]|wisp/i.test(msg)) ctx.postMessage({ type: "net-log", message: msg });
          },
        });

        // The Wisp protocol carries TCP and UDP only, so the SDK has no ICMP
        // and answers a guest `ping` of a remote host with "administratively
        // prohibited". NetStack reads `backend.ping` on every echo request, so
        // replacing the backend adds reachability probing through TCP.
        const stack = (vm as unknown as { net?: { backend?: NetBackend } }).net;
        if (stack?.backend) stack.backend = withPing(stack.backend);

        // A size from the terminal that mounted during boot lands here.
        if (consoleSize) vm.resize(consoleSize.cols, consoleSize.rows);

        // Seed UTF-8/git defaults off the boot path, once the guest is up.
        void seedGuestDefaults(instance());

        if (!syncTimer) syncTimer = setInterval(() => void syncNow(), 1000);
        ctx.postMessage({ type: "ready" });
      } catch (err) {
        ctx.postMessage({ type: "error", message: String(err) });
      }
      break;
    }
    case "input": {
      if (vm) vm.write(msg.data);
      const data = msg.data as Uint8Array | undefined;
      if (data && (data.includes(10) || data.includes(13))) scheduleSync();
      break;
    }

    case "resize": {
      consoleSize = { cols: msg.cols, rows: msg.rows };
      if (vm) vm.resize(msg.cols, msg.rows);
      break;
    }

    case "attach": {
      // A new terminal tab: a login shell on its own pty in the same guest.
      const id: string = msg.id;
      try {
        const inst = instance();
        if (!inst) throw new Error("this kernel cannot open a second terminal");
        const pty = await inst.spawn(undefined, undefined, { cols: msg.cols ?? 80, rows: msg.rows ?? 24 });
        ptys.set(id, pty);
        ctx.postMessage({ type: "attached", id });
        void pumpPty(id, pty);
      } catch (err) {
        ctx.postMessage({ type: "attach-error", id, message: String((err as Error)?.message ?? err) });
      }
      break;
    }

    case "pty-input": {
      const pty = ptys.get(msg.id);
      if (pty) pty.write(msg.data);
      if (msg.data?.includes("\n") || msg.data?.includes("\r")) scheduleSync();
      break;
    }

    case "sync": {
      const ok = await syncNow();
      ctx.postMessage({ type: "sync-done", ok });
      break;
    }

    case "exec": {
      // Run a shell command in the guest and return what it printed. Used by the
      // notes' git integration: the guest owns the filesystem, so git must run
      // there. A request id ties the reply to its promise on the page side.
      const id: string = msg.id;
      try {
        const inst = instance();
        if (!inst) throw new Error("VM not running");
        const res = await inst.exec("/bin/sh", ["-c", String(msg.command)], {
          cwd: msg.cwd,
          input: msg.input,
          timeout: msg.timeout,
        });
        await syncNow();
        ctx.postMessage({ type: "exec-result", id, ok: true, result: res });
      } catch (err) {
        ctx.postMessage({ type: "exec-result", id, ok: false, message: String((err as Error)?.message ?? err) });
      }
      break;
    }

    case "pty-resize": {
      const pty = ptys.get(msg.id);
      if (pty) pty.resize(msg.cols, msg.rows);
      break;
    }

    case "pty-close": {
      const pty = ptys.get(msg.id);
      ptys.delete(msg.id);
      if (pty) {
        try { await pty.close(); } catch {}
      }
      ctx.postMessage({ type: "pty-closed", id: msg.id });
      break;
    }

    case "snapshot": {
      if (!vm) {
        ctx.postMessage({ type: "error", message: "VM not running" });
        break;
      }
      try {
        let snapshotData: Uint8Array | null = null;
        await vm.snapshot({
          commit: async (snap: unknown) => {
            snapshotData = encodeSnapshot(snap);
          },
        });
        if (snapshotData) {
          ctx.postMessage({ type: "snapshot-result", data: snapshotData }, [snapshotData.buffer]);
        }
      } catch (err) {
        ctx.postMessage({ type: "error", message: `Snapshot failed: ${err}` });
      }
      break;
    }

    case "restore": {
      try {
        const restoreSpec = decodeSnapshot(msg.data);
        ctx.postMessage({ type: "restore-ready", restore: restoreSpec });
      } catch (err) {
        ctx.postMessage({ type: "error", message: `Restore failed: ${err}` });
      }
      break;
    }

    case "tailscale-set-exit": {
      if (vm?.tailscale) vm.tailscale.setExitNode(msg.exitNode ?? null);
      break;
    }

    case "tailscale-status": {
      // Polled by the page: events alone can miss a transition (a tab that was
      // backgrounded while the user approved the machine in another tab).
      const ts = vm?.tailscale;
      if (ts) ctx.postMessage({ type: "tailscale", event: { type: "status", status: ts.status() } });
      break;
    }

    case "tailscale-logout": {
      // Expiring the key needs the live node; the page forgets the secrets either way.
      try {
        if (vm?.tailscale) await vm.tailscale.logout();
        ctx.postMessage({ type: "tailscale-logout-done", ok: true });
      } catch (err) {
        ctx.postMessage({ type: "tailscale-logout-done", ok: false, message: String(err) });
      }
      break;
    }
  }
});
