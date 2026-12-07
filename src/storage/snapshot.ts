/**
 * Snapshot Manager — VM state checkpoint and restore
 *
 * unkernel's snapshot API captures the entire guest state:
 * memory + CPU registers + devices + disk write generations.
 *
 *   encodeSnapshot(snap) → Uint8Array (compact, free pages omitted)
 *   decodeSnapshot(data) → restore spec for createKernel({ restore })
 *
 * This module wraps the snapshot API with:
 * - Local persistence in OPFS (fast restore)
 * - Cloud backup via CloudStore (incremental, off-device)
 * - Snapshot chain management (list, prune, restore by ID)
 *
 * Combined with the Virtual Disk (OPFS) and Cloud Store,
 * this completes the backup chain:
 *
 *   Linux FS → Virtual Disk → OPFS (local) + Cloud Store (remote) + Snapshot (VM state)
 */

import { encodeSnapshot, decodeSnapshot } from "unkernel";
import type { CloudStore, BlockManifest } from "./cloud-store.js";
import {
  getOPFSRoot,
  ensureOPFSDir,
  writeOPFSFile,
  readOPFSFile,
  listOPFSFiles,
  deleteOPFSFile,
} from "./virtual-disk.js";

export interface SnapshotMeta {
  id: string;
  timestamp: number;
  /** Encoded snapshot size in bytes */
  size: number;
  /** Cloud backup manifest ID (if backed up to cloud) */
  cloudManifestId?: string;
  /** Parent snapshot ID (for incremental chain) */
  parentId?: string;
  /** Label / description */
  label?: string;
}

export interface SnapshotResult {
  meta: SnapshotMeta;
  /** The encoded snapshot data (for immediate use) */
  data: Uint8Array;
}

/**
 * Snapshot Manager — handles VM state save/restore with local + cloud backup.
 */
export class SnapshotManager {
  private cloudStore?: CloudStore;
  private opfsDir: FileSystemDirectoryHandle | null = null;
  private metaMap: Map<string, SnapshotMeta> = new Map();
  private lastSnapshotId: string | null = null;

  constructor(cloudStore?: CloudStore) {
    this.cloudStore = cloudStore;
  }

  /**
   * Initialize: get OPFS directory for snapshots, load existing metadata.
   */
  async init(): Promise<void> {
    try {
      const root = await getOPFSRoot();
      this.opfsDir = await ensureOPFSDir(root, "snapshots");
      await this.loadMetadata();
    } catch {
      // OPFS not available — snapshots will only work in-memory + cloud
      console.warn("OPFS not available; snapshots will use cloud only (if configured).");
    }
  }

  /**
   * Save a snapshot from an unkernel VM.
   *
   * @param vm The unkernel VM instance (has .snapshot() method)
   * @param label Optional human-readable label
   * @param backupToCloud If true, also upload to cloud store
   * @returns Snapshot metadata + encoded data
   */
  async save(
    vm: { snapshot: (opts: { commit: (snap: unknown) => Promise<void>; stop?: boolean }) => Promise<void> },
    label?: string,
    backupToCloud?: boolean
  ): Promise<SnapshotResult> {
    const id = `snap-${Date.now()}`;
    let encodedData: Uint8Array | null = null;

    // Take the snapshot — commit is called with the raw snapshot object
    await vm.snapshot({
      commit: async (snap) => {
        encodedData = encodeSnapshot(snap);
      },
    });

    if (!encodedData) {
      throw new Error("Snapshot commit did not produce data.");
    }

    const data = encodedData;
    const meta: SnapshotMeta = {
      id,
      timestamp: Date.now(),
      size: data.length,
      parentId: this.lastSnapshotId ?? undefined,
      label,
    };

    // Save to OPFS (local, fast restore)
    if (this.opfsDir) {
      await writeOPFSFile(this.opfsDir, `${id}.snap`, data);
    }

    // Save metadata
    this.metaMap.set(id, meta);
    this.lastSnapshotId = id;
    await this.saveMetadata();

    // Backup to cloud (incremental)
    if (backupToCloud && this.cloudStore) {
      const manifest = await this.cloudStore.backup(data, meta.parentId);
      meta.cloudManifestId = manifest.id;
      await this.saveMetadata();
    }

    return { meta, data };
  }

  /**
   * Restore a snapshot by ID.
   *
   * Tries OPFS first (fast), falls back to cloud.
   * Returns the decodeSnapshot() result for createKernel({ restore }).
   */
  async restore(id: string): Promise<unknown> {
    let data: Uint8Array | null = null;

    // Try OPFS first (local, fast)
    if (this.opfsDir) {
      data = await readOPFSFile(this.opfsDir, `${id}.snap`);
    }

    // Fall back to cloud
    if (!data) {
      const meta = this.metaMap.get(id);
      if (meta?.cloudManifestId && this.cloudStore) {
        data = await this.cloudStore.restore(meta.cloudManifestId);
      }
    }

    if (!data) {
      throw new Error(`Snapshot ${id} not found in OPFS or cloud.`);
    }

    return decodeSnapshot(data);
  }

  /**
   * List all local snapshots (newest first).
   */
  list(): SnapshotMeta[] {
    return Array.from(this.metaMap.values()).sort((a, b) => b.timestamp - a.timestamp);
  }

  /**
   * Delete a snapshot from OPFS and optionally from cloud.
   */
  async delete(id: string, deleteFromCloud?: boolean): Promise<void> {
    if (this.opfsDir) {
      await deleteOPFSFile(this.opfsDir, `${id}.snap`);
    }

    if (deleteFromCloud) {
      const meta = this.metaMap.get(id);
      // Cloud block deletion would be handled by the cloud store's GC
      // For now, just remove the manifest reference
      console.log(`Cloud cleanup for snapshot ${id} (manifest: ${meta?.cloudManifestId})`);
    }

    this.metaMap.delete(id);
    if (this.lastSnapshotId === id) {
      const remaining = this.list();
      this.lastSnapshotId = remaining[0]?.id ?? null;
    }
    await this.saveMetadata();
  }

  /**
   * Get the snapshot chain (newest → oldest) for a given snapshot.
   */
  getChain(id: string): SnapshotMeta[] {
    const chain: SnapshotMeta[] = [];
    let current: SnapshotMeta | undefined = this.metaMap.get(id);

    while (current) {
      chain.push(current);
      current = current.parentId ? this.metaMap.get(current.parentId) : undefined;
    }

    return chain;
  }

  /**
   * Prune old snapshots, keeping only the N most recent.
   */
  async prune(keepCount: number): Promise<void> {
    const all = this.list();
    const toDelete = all.slice(keepCount);

    for (const meta of toDelete) {
      await this.delete(meta.id);
    }
  }

  // --- Metadata persistence ---

  private async loadMetadata(): Promise<void> {
    if (!this.opfsDir) return;

    const data = await readOPFSFile(this.opfsDir, "metadata.json");
    if (!data) return;

    try {
      const arr: SnapshotMeta[] = JSON.parse(new TextDecoder().decode(data));
      for (const m of arr) {
        this.metaMap.set(m.id, m);
      }
      // Find the most recent snapshot as lastSnapshotId
      const sorted = this.list();
      this.lastSnapshotId = sorted[0]?.id ?? null;
    } catch {
      console.warn("Failed to parse snapshot metadata.");
    }
  }

  private async saveMetadata(): Promise<void> {
    if (!this.opfsDir) return;

    const arr = this.list();
    const json = new TextEncoder().encode(JSON.stringify(arr));
    await writeOPFSFile(this.opfsDir, "metadata.json", json);
  }
}
