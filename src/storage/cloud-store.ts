/**
 * Cloud Store — Remote incremental backup for the Virtual Disk
 *
 * This module handles uploading OPFS disk data and VM snapshots
 * to a cloud storage endpoint, with incremental deduplication.
 *
 * Incremental backup strategy:
 * 1. Chunk the disk data into fixed-size blocks (default 1 MiB)
 * 2. Hash each block (SHA-256)
 * 3. Only upload blocks whose hash is not already in the cloud
 * 4. Maintain a manifest mapping block hashes → positions
 * 5. On restore, fetch all blocks and reassemble
 *
 * The cloud endpoint is a simple HTTP API:
 *   PUT  /blocks/{hash}     — upload a block
 *   GET  /blocks/{hash}     — download a block
 *   HEAD /blocks/{hash}     — check if block exists
 *   PUT  /manifests/{id}    — upload a manifest
 *   GET  /manifests/{id}    — download a manifest
 *   GET  /manifests         — list manifests
 */

const BLOCK_SIZE = 1024 * 1024; // 1 MiB blocks

export interface CloudStoreConfig {
  /** Cloud storage API base URL */
  endpoint: string;
  /** Authentication token (Bearer) */
  authToken?: string;
  /** Block size for chunking (default: 1 MiB) */
  blockSize?: number;
  /** Backup ID prefix (e.g. "alpine-") */
  backupPrefix?: string;
}

export interface BlockManifest {
  /** Unique backup ID */
  id: string;
  /** Timestamp */
  timestamp: number;
  /** Total size of the original data */
  totalSize: number;
  /** Block size used */
  blockSize: number;
  /** Ordered list of block hashes */
  blocks: string[];
  /** Hashes of blocks that were newly uploaded (for this backup) */
  newBlocks: string[];
  /** Parent backup ID (for incremental chain) */
  parent?: string;
}

export class CloudStore {
  private endpoint: string;
  private authToken?: string;
  private blockSize: number;
  private backupPrefix: string;

  constructor(config: CloudStoreConfig) {
    this.endpoint = config.endpoint.replace(/\/$/, "");
    this.authToken = config.authToken;
    this.blockSize = config.blockSize ?? BLOCK_SIZE;
    this.backupPrefix = config.backupPrefix ?? "backup-";
  }

  private headers(): HeadersInit {
    return {
      ...(this.authToken ? { Authorization: `Bearer ${this.authToken}` } : {}),
    };
  }

  /**
   * Check if a block exists in the cloud store.
   */
  async hasBlock(hash: string): Promise<boolean> {
    const res = await fetch(`${this.endpoint}/blocks/${hash}`, {
      method: "HEAD",
      headers: this.headers(),
    });
    return res.ok;
  }

  /**
   * Upload a single block to the cloud store.
   */
  async putBlock(hash: string, data: Uint8Array): Promise<void> {
    const res = await fetch(`${this.endpoint}/blocks/${hash}`, {
      method: "PUT",
      headers: { ...this.headers(), "Content-Type": "application/octet-stream" },
      body: data,
    });
    if (!res.ok) throw new Error(`Failed to upload block ${hash}: ${res.status}`);
  }

  /**
   * Download a block from the cloud store.
   */
  async getBlock(hash: string): Promise<Uint8Array> {
    const res = await fetch(`${this.endpoint}/blocks/${hash}`, {
      headers: this.headers(),
    });
    if (!res.ok) throw new Error(`Failed to download block ${hash}: ${res.status}`);
    return new Uint8Array(await res.arrayBuffer());
  }

  /**
   * Upload a manifest.
   */
  async putManifest(manifest: BlockManifest): Promise<void> {
    const res = await fetch(`${this.endpoint}/manifests/${manifest.id}`, {
      method: "PUT",
      headers: { ...this.headers(), "Content-Type": "application/json" },
      body: JSON.stringify(manifest),
    });
    if (!res.ok) throw new Error(`Failed to upload manifest: ${res.status}`);
  }

  /**
   * Download a manifest.
   */
  async getManifest(id: string): Promise<BlockManifest> {
    const res = await fetch(`${this.endpoint}/manifests/${id}`, {
      headers: this.headers(),
    });
    if (!res.ok) throw new Error(`Failed to download manifest ${id}: ${res.status}`);
    return res.json();
  }

  /**
   * List all manifests (backups).
   */
  async listManifests(): Promise<BlockManifest[]> {
    const res = await fetch(`${this.endpoint}/manifests`, {
      headers: this.headers(),
    });
    if (!res.ok) throw new Error(`Failed to list manifests: ${res.status}`);
    return res.json();
  }

  /**
   * Perform an incremental backup of data to the cloud store.
   *
   * Only blocks not already present in the cloud are uploaded.
   * A manifest is created linking all blocks for restore.
   *
   * @param data The full data to back up (e.g. OPFS disk or snapshot)
   * @param parentId Optional parent backup ID for incremental chain
   * @returns The manifest for this backup
   */
  async backup(data: Uint8Array, parentId?: string): Promise<BlockManifest> {
    const id = `${this.backupPrefix}${Date.now()}`;
    const blocks: string[] = [];
    const newBlocks: string[] = [];

    // Chunk and hash
    for (let offset = 0; offset < data.length; offset += this.blockSize) {
      const chunk = data.subarray(offset, Math.min(offset + this.blockSize, data.length));
      const hash = await sha256(chunk);
      blocks.push(hash);

      // Check if block already exists in cloud
      const exists = await this.hasBlock(hash);
      if (!exists) {
        await this.putBlock(hash, chunk);
        newBlocks.push(hash);
      }
    }

    const manifest: BlockManifest = {
      id,
      timestamp: Date.now(),
      totalSize: data.length,
      blockSize: this.blockSize,
      blocks,
      newBlocks,
      parent: parentId,
    };

    await this.putManifest(manifest);
    return manifest;
  }

  /**
   * Restore data from a backup manifest.
   *
   * Downloads all blocks and reassembles them in order.
   */
  async restore(manifestId: string): Promise<Uint8Array> {
    const manifest = await this.getManifest(manifestId);
    const data = new Uint8Array(manifest.totalSize);
    let offset = 0;

    for (const hash of manifest.blocks) {
      const block = await this.getBlock(hash);
      data.set(block, offset);
      offset += block.length;
    }

    return data;
  }

  /**
   * Get the incremental backup chain (newest → oldest).
   */
  async getBackupChain(latestId: string): Promise<BlockManifest[]> {
    const chain: BlockManifest[] = [];
    let current: BlockManifest | null = await this.getManifest(latestId);

    while (current) {
      chain.push(current);
      current = current.parent ? await this.getManifest(current.parent) : null;
    }

    return chain;
  }
}

/**
 * Compute SHA-256 hash of data, return hex string.
 */
async function sha256(data: Uint8Array): Promise<string> {
  const hashBuffer = await crypto.subtle.digest("SHA-256", data);
  const hashArray = Array.from(new Uint8Array(hashBuffer));
  return hashArray.map((b) => b.toString(16).padStart(2, "0")).join("");
}
