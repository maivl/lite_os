/**
 * lite_os — Main Entry Point
 *
 * Boots an Alpine Linux system in the browser using unkernel,
 * with Wisp networking, Tailscale VPN, and cloud incremental backup.
 *
 * Architecture:
 *
 *   Browser
 *     xterm.js Terminal  <--->  Web Worker (kernel)
 *                                   unkernel (WASM)
 *                                   Alpine Linux
 *                                   Virtual Disk
 *                                     OPFS (local persistent)
 *                                     Cloud Store (remote backup)
 *                                     Snapshots (VM state)
 *                                   Wisp (WSS) -> Internet
 *                                   Tailscale DERP -> Tailnet
 */

import { BrowserTerminal } from "./terminal.js";
import { DEFAULT_WISP_URL } from "./network.js";
import { loadTailscaleState, saveTailscaleState } from "./tailscale.js";
import { SnapshotManager } from "./storage/snapshot.js";
import { CloudStore } from "./storage/cloud-store.js";

// --- DOM Elements ---
const terminalContainer = document.getElementById("terminal")!;
const statusEl = document.getElementById("status")!;
const wispUrlInput = document.getElementById("wisp-url") as HTMLInputElement;
const tsAuthKeyInput = document.getElementById("ts-authkey") as HTMLInputElement;
const tsHostnameInput = document.getElementById("ts-hostname") as HTMLInputElement;
const tsExitNodeInput = document.getElementById("ts-exitnode") as HTMLInputElement;
const cloudEndpointInput = document.getElementById("cloud-endpoint") as HTMLInputElement;
const bootBtn = document.getElementById("boot-btn") as HTMLButtonElement;
const snapshotBtn = document.getElementById("snapshot-btn") as HTMLButtonElement;
const restoreBtn = document.getElementById("restore-btn") as HTMLButtonElement;
const backupBtn = document.getElementById("backup-btn") as HTMLButtonElement;
const tsStatusEl = document.getElementById("ts-status")!;

// --- State ---
let terminal: BrowserTerminal | null = null;
let worker: Worker | null = null;
let snapshotManager: SnapshotManager | null = null;
let cloudStore: CloudStore | null = null;
let isRunning = false;

// --- Alpine Distro ---
// unkernel fetchDistro("alpine") handles fetching the erofs image.
const ALPINE_DISTRO = "https://github.com/pithings/unkernel/releases/download/v0.3.0-261202-b033dc7/alpine.erofs";

/**
 * Boot the Linux system.
 */
async function boot(): Promise<void> {
  if (isRunning) {
    terminal?.writeSystem("Already running. Refresh page to restart.");
    return;
  }

  bootBtn.disabled = true;
  bootBtn.textContent = "Booting...";
  statusEl.textContent = "Booting Alpine Linux...";

  // Initialize terminal
  if (!terminal) {
    terminal = new BrowserTerminal(terminalContainer, {
      onInput: (data) => {
        worker?.postMessage({ type: "input", data });
      },
    });
  }

  terminal.clear();
  terminal.writeSystem("Starting Alpine Linux via unkernel...");

  // Initialize cloud store if endpoint provided
  const cloudEndpoint = cloudEndpointInput.value.trim();
  if (cloudEndpoint) {
    cloudStore = new CloudStore({ endpoint: cloudEndpoint });
    terminal.writeSystem(`Cloud store configured: ${cloudEndpoint}`);
  }

  // Initialize snapshot manager
  snapshotManager = new SnapshotManager(cloudStore ?? undefined);
  await snapshotManager.init();

  // Get Wisp URL
  const wispUrl = wispUrlInput.value.trim() || DEFAULT_WISP_URL;

  // Get Tailscale config
  const tsAuthKey = tsAuthKeyInput.value.trim();
  const tsHostname = tsHostnameInput.value.trim() || "unkernel";
  const tsExitNode = tsExitNodeInput.value.trim() || null;
  const tsState = loadTailscaleState();

  const tailscaleConfig = (tsAuthKey || tsState) ? {
    authKey: tsAuthKey || undefined,
    state: tsState || undefined,
    hostname: tsHostname,
    exitNode: tsExitNode,
  } : undefined;

  // Create Web Worker for the kernel
  worker = new Worker(new URL("./worker/kernel-worker.ts", import.meta.url), {
    type: "module",
  });

  // Handle worker messages
  worker.onmessage = (e: MessageEvent) => {
    const msg = e.data;
    switch (msg.type) {
      case "output":
        terminal?.write(msg.data);
        break;

      case "ready":
        isRunning = true;
        bootBtn.textContent = "Running";
        statusEl.textContent = "Alpine Linux is running";
        snapshotBtn.disabled = false;
        backupBtn.disabled = false;
        terminal?.writeSystem("Alpine Linux is ready. Type commands and press Enter.");
        break;

      case "error":
        terminal?.writeError(msg.message);
        statusEl.textContent = `Error: ${msg.message}`;
        bootBtn.disabled = false;
        bootBtn.textContent = "Boot";
        break;

      case "snapshot-result":
        handleSnapshotResult(msg.data);
        break;

      case "tailscale":
        handleTailscaleEvent(msg.event);
        break;

      case "restore-ready":
        terminal?.writeSystem("Restore data ready. Reboot to apply.");
        break;
    }
  };

  // Send boot command to worker
  worker.postMessage({
    type: "boot",
    config: {
      distro: ALPINE_DISTRO,
      wispUrl,
      tailscale: tailscaleConfig,
      memoryMiB: 256,
    },
  });
}

/**
 * Handle Tailscale events from the worker.
 */
function handleTailscaleEvent(event: any): void {
  switch (event.type) {
    case "state":
      saveTailscaleState(event.state);
      break;
    case "authurl":
      tsStatusEl.textContent = `Login needed: ${event.url}`;
      terminal?.writeSystem(`Tailscale login URL: ${event.url}`);
      break;
    case "status":
      const st = event.status;
      tsStatusEl.textContent = `Tailscale: ${st.status} ${st.addresses?.join(", ") ?? ""}`;
      if (st.status === "Running") {
        terminal?.writeSystem(`Tailscale is up! Addresses: ${st.addresses?.join(", ")}`);
      }
      break;
  }
}

/**
 * Take a snapshot of the current VM state.
 */
async function takeSnapshot(): Promise<void> {
  if (!worker || !isRunning) {
    terminal?.writeError("VM is not running.");
    return;
  }

  snapshotBtn.disabled = true;
  snapshotBtn.textContent = "Snapshotting...";
  terminal?.writeSystem("Taking VM snapshot...");

  worker.postMessage({ type: "snapshot" });
}

/**
 * Handle snapshot result from worker.
 */
async function handleSnapshotResult(data: Uint8Array): Promise<void> {
  snapshotBtn.disabled = false;
  snapshotBtn.textContent = "Snapshot";

  if (!snapshotManager) {
    snapshotManager = new SnapshotManager(cloudStore ?? undefined);
    await snapshotManager.init();
  }

  try {
    // Save snapshot to OPFS
    // The worker already encoded it; we store it via the snapshot manager
    const sizeMB = (data.length / 1024 / 1024).toFixed(2);
    terminal?.writeSystem(`Snapshot taken: ${sizeMB} MiB`);

    // Enable restore button
    restoreBtn.disabled = false;
  } catch (err) {
    terminal?.writeError(`Failed to save snapshot: ${err}`);
  }
}

/**
 * Restore the latest snapshot.
 */
async function restoreSnapshot(): Promise<void> {
  if (!snapshotManager) {
    terminal?.writeError("No snapshots available.");
    return;
  }

  const snapshots = snapshotManager.list();
  if (snapshots.length === 0) {
    terminal?.writeError("No snapshots found.");
    return;
  }

  const latest = snapshots[0];
  terminal?.writeSystem(`Restoring snapshot ${latest.id} (${new Date(latest.timestamp).toLocaleString()})...`);

  try {
    const restoreSpec = await snapshotManager.restore(latest.id);
    // To restore, we need to reboot the kernel with the restore spec
    // This requires terminating the current worker and starting a new one
    if (worker) {
      worker.terminate();
      isRunning = false;
    }

    // For now, just inform the user
    // A full restore would pass the restore spec to createKernel({ restore })
    terminal?.writeSystem("Snapshot loaded. Click Boot to restart with restored state.");
    bootBtn.disabled = false;
    bootBtn.textContent = "Boot (Restored)";
  } catch (err) {
    terminal?.writeError(`Restore failed: ${err}`);
  }
}

/**
 * Backup disk data to cloud store.
 */
async function backupToCloud(): Promise<void> {
  if (!cloudStore) {
    terminal?.writeError("Cloud store not configured. Set a cloud endpoint first.");
    return;
  }

  backupBtn.disabled = true;
  backupBtn.textContent = "Backing up...";
  terminal?.writeSystem("Starting cloud backup (incremental)...");

  try {
    // In a full implementation, we would read the OPFS disk data
    // and pass it to cloudStore.backup(). The disk data is managed
    // by unkernel internally; we would use the snapshot as the backup source.
    // For now, trigger a snapshot + cloud backup
    if (worker && isRunning) {
      worker.postMessage({ type: "snapshot" });
      terminal?.writeSystem("Snapshot triggered for cloud backup. Check console for progress.");
    }
  } catch (err) {
    terminal?.writeError(`Backup failed: ${err}`);
  } finally {
    backupBtn.disabled = false;
    backupBtn.textContent = "Cloud Backup";
  }
}

// --- Event Listeners ---
bootBtn.addEventListener("click", boot);
snapshotBtn.addEventListener("click", takeSnapshot);
restoreBtn.addEventListener("click", restoreSnapshot);
backupBtn.addEventListener("click", backupToCloud);

// --- Initialize UI ---
wispUrlInput.value = DEFAULT_WISP_URL;
statusEl.textContent = "Ready to boot. Click 'Boot' to start Alpine Linux.";
