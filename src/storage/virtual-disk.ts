/**
 * Virtual Disk Layer — OPFS-backed persistent data disk
 *
 * Architecture (requirement 5):
 *
 *   Linux Filesystem (Alpine rootfs changes)
 *         |
 *         v
 *    Virtual Disk (kwdata — labelled persistent data disk)
 *         |
 *         +---- OPFS (Origin Private File System — local, fast, persistent)
 *         |
 *         +---- Cloud Store (remote incremental backup)
 *         |
 *         +---- Snapshot (VM state checkpoint for full restore)
 *
 * In unkernel, a disk labelled `kwdata` is the guest's persistent
 * data disk: the root filesystem is an overlay of the read-only
 * distro image under the guest's changes, and with a data disk
 * attached, each distro keeps changes in /data/distros/<name>/.
 *
 * OPFS (Origin Private File System) is a browser API for persistent
 * storage. It's several times faster than IndexedDB and runs in a
 * dedicated worker. We use it as the primary local storage backend.
 */

export interface VirtualDiskConfig {
  /** Disk backend: "opfs" (recommended) or "indexeddb" */
  backend?: "opfs" | "indexeddb";
  /** Disk template: "bundled" uses unkernel's built-in data disk template */
  template?: "bundled";
  /** Disk size in bytes (optional, grows dynamically) */
  size?: number;
}

/**
 * Create the disk specification for unkernel's createKernel().
 *
 * In browser with worker mode, the disk spec is passed as part of
 * the kernel options. OPFS runs in a dedicated worker automatically.
 *
 * Usage:
 *   const vm = await createKernel({
 *     distro,
 *     disks: [createVirtualDisk({ backend: "opfs" })],
 *     worker: true,
 *   });
 */
export function createVirtualDisk(config: VirtualDiskConfig = {}) {
  const { backend = "opfs", template = "bundled" } = config;

  return {
    kind: "data" as const,
    template,
    backend,
  };
}

/**
 * Check if OPFS is available in the current browser context.
 * OPFS requires a secure context (HTTPS or localhost).
 */
export function isOPFSAvailable(): boolean {
  return (
    typeof self !== "undefined" &&
    "storage" in self &&
    "getDirectory" in self.storage
  );
}

/**
 * Get the OPFS root directory handle.
 * This can be used to directly read/write files in OPFS
 * outside of unkernel's disk abstraction (e.g. for backups).
 */
export async function getOPFSRoot(): Promise<FileSystemDirectoryHandle> {
  if (!isOPFSAvailable()) {
    throw new Error("OPFS is not available in this browser context. Need HTTPS or localhost.");
  }
  return await self.storage.getDirectory();
}

/**
 * Ensure a subdirectory exists in OPFS, creating it if needed.
 */
export async function ensureOPFSDir(
  root: FileSystemDirectoryHandle,
  name: string
): Promise<FileSystemDirectoryHandle> {
  return await root.getDirectoryHandle(name, { create: true });
}

/**
 * Write data to a file in OPFS.
 */
export async function writeOPFSFile(
  dir: FileSystemDirectoryHandle,
  name: string,
  data: Uint8Array
): Promise<void> {
  const fileHandle = await dir.getFileHandle(name, { create: true });
  const writable = await fileHandle.createWritable();
  await writable.write(data);
  await writable.close();
}

/**
 * Read a file from OPFS as Uint8Array.
 */
export async function readOPFSFile(
  dir: FileSystemDirectoryHandle,
  name: string
): Promise<Uint8Array | null> {
  try {
    const fileHandle = await dir.getFileHandle(name);
    const file = await fileHandle.getFile();
    const buffer = await file.arrayBuffer();
    return new Uint8Array(buffer);
  } catch {
    return null;
  }
}

/**
 * List files in an OPFS directory.
 */
export async function listOPFSFiles(
  dir: FileSystemDirectoryHandle
): Promise<string[]> {
  const files: string[] = [];
  for await (const [name, handle] of dir.entries()) {
    if (handle.kind === "file") {
      files.push(name);
    }
  }
  return files;
}

/**
 * Delete a file in OPFS.
 */
export async function deleteOPFSFile(
  dir: FileSystemDirectoryHandle,
  name: string
): Promise<void> {
  await dir.removeEntry(name);
}
