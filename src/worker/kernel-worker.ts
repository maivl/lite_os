/**
 * Kernel Worker — runs unkernel in a Web Worker
 *
 * unkernel's OPFS disk and snapshots run in a dedicated worker.
 * This worker handles:
 * - Kernel boot with Alpine distro
 * - Terminal I/O (output → main thread, input ← main thread)
 * - Snapshot save/restore
 * - Tailscale state persistence
 *
 * Message protocol:
 *   main → worker: { type: "boot", config } | { type: "input", data } | { type: "snapshot" } | { type: "restore", data }
 *   worker → main: { type: "output", data } | { type: "ready" } | { type: "error", message } | { type: "snapshot-result", data } | { type: "tailscale", event }
 */

/// <reference lib="webworker" />

import { createKernel, encodeSnapshot, decodeSnapshot } from "unkernel";

// Worker context
const ctx = self as unknown as DedicatedWorkerGlobalScope;

interface BootConfig {
  distro: string; // Alpine erofs image URL (HTTP, read lazily with Range requests)
  wispUrl: string;
  tailscale?: {
    authKey?: string;
    state?: unknown;
    hostname?: string;
    exitNode?: string | null;
  };
  memoryMiB?: number;
}

let vm: Awaited<ReturnType<typeof createKernel>> | null = null;

ctx.addEventListener("message", async (event: MessageEvent) => {
  const msg = event.data;

  switch (msg.type) {
    case "boot": {
      try {
        const config: BootConfig = msg.config;

        // Build network spec with Wisp backend
        const netSpec: Record<string, unknown> = {
          kind: "net",
          backend: { kind: "wisp", servers: config.wispUrl },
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

        // Create kernel with Alpine distro URL, OPFS data disk, Wisp network
        // distro: URL string — unkernel reads it lazily with HTTP Range requests
        vm = await createKernel({
          distro: config.distro,
          net: netSpec as any,
          disks: [{ kind: "data", template: "bundled", backend: "opfs" }],
          memoryMiB: config.memoryMiB ?? 256,
          worker: true, // Already in a worker

          // Forward output to main thread
          onOutput: (bytes: Uint8Array) => {
            ctx.postMessage({ type: "output", data: bytes });
          },

          // Forward Tailscale events to main thread
          onTailscale: (e: any) => {
            ctx.postMessage({ type: "tailscale", event: e });
          },
        });

        ctx.postMessage({ type: "ready" });
      } catch (err) {
        ctx.postMessage({ type: "error", message: String(err) });
      }
      break;
    }

    case "input": {
      if (vm) {
        vm.write(msg.data);
      }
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
          // Transfer the buffer to avoid copy
          ctx.postMessage(
            { type: "snapshot-result", data: snapshotData },
            [snapshotData.buffer]
          );
        }
      } catch (err) {
        ctx.postMessage({ type: "error", message: `Snapshot failed: ${err}` });
      }
      break;
    }

    case "restore": {
      try {
        const restoreSpec = decodeSnapshot(msg.data);
        // Restore is done at createKernel time, so we store it
        // and signal that the main thread should reboot with this restore
        ctx.postMessage({ type: "restore-ready", restore: restoreSpec });
      } catch (err) {
        ctx.postMessage({ type: "error", message: `Restore failed: ${err}` });
      }
      break;
    }

    case "tailscale-set-exit": {
      if (vm?.tailscale) {
        vm.tailscale.setExitNode(msg.exitNode ?? null);
      }
      break;
    }

    case "tailscale-logout": {
      if (vm?.tailscale) {
        await vm.tailscale.logout();
      }
      break;
    }
  }
});
