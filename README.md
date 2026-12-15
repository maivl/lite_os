# lite_os

A lightweight browser-based Linux system built on [unkernel](https://unkernel.dev/) — runs a real Linux kernel (compiled to WASM) entirely in your browser.

## Features

- **Alpine Linux only** — streamlined, minimal, fast boot
- **Works offline** — a service worker precaches the app, kernel WASM and root filesystem on first visit
- **Wisp Networking** — official WebSocket-based proxy backend for real TCP/UDP in the browser
- **Tailscale VPN** — mesh VPN with WireGuard, runs as JavaScript inside the SDK
- **Cloud Incremental Backup** — layered storage architecture:

```
Linux Filesystem (Alpine rootfs)
      │
      ▼
  Virtual Disk (kwdata — persistent data disk)
      │
      ├── OPFS (Origin Private File System — local, fast, persistent)
      ├── Cloud Store (remote incremental backup with block dedup)
      └── Snapshot (VM state checkpoint via encodeSnapshot/decodeSnapshot)
```

## Architecture

```
  ┌─────────────────────────────────────────────────────┐
  │                     Browser                          │
  │  ┌──────────┐    ┌────────────────────────────────┐  │
  │  │ xterm.js │    │     Web Worker (kernel)        │  │
  │  │ Terminal │◄──►│  ┌──────────────────────────┐  │  │
  │  └──────────┘    │  │   unkernel (WASM)        │  │  │
  │                  │  │   Alpine Linux           │  │  │
  │  ┌──────────┐    │  │   ┌────────────────────┐ │  │  │
  │  │ UI Panel │    │  │   │  Virtual Disk      │ │  │  │
  │  │ • Wisp   │    │  │   │  ┌────┐┌────────┐ │ │  │  │
  │  │ • TS     │    │  │   │  │OPFS││Cloud   │ │ │  │  │
  │  │ • Backup │    │  │   │  └────┘└────────┘ │ │  │  │
  │  └──────────┘    │  │   │  ┌──────────────┐ │ │  │  │
  │                  │  │   │  │  Snapshots   │ │ │  │  │
  │                  │  │   │  └──────────────┘ │ │  │  │
  │                  │  └───┴──────────────────┴─┘  │  │
  │                  │         │ Wisp (WSS)          │  │
  │                  └─────────┼─────────────────────┘  │
  └────────────────────────────┼────────────────────────┘
                               ▼
                         Wisp Proxy Server → Internet
                               │
                         Tailscale DERP → Tailnet
```

## Project Structure

```
lite_os/
├── package.json              # Dependencies: unkernel, xterm.js, vite
├── vite.config.ts            # Vite bundler config (COEP/COOP headers for WASM)
├── tsconfig.json             # TypeScript config
├── index.html                # Main HTML page with UI
├── src/
│   ├── main.ts               # Entry point — boot, UI wiring
│   ├── terminal.ts           # xterm.js terminal UI
│   ├── network.ts            # Wisp backend configuration
│   ├── tailscale.ts          # Tailscale VPN integration
│   ├── storage/
│   │   ├── virtual-disk.ts   # OPFS-backed persistent data disk
│   │   ├── cloud-store.ts    # Remote incremental backup (block dedup)
│   │   └── snapshot.ts       # VM state snapshots (encode/decode)
│   └── worker/
│       └── kernel-worker.ts  # Web Worker running unkernel
└── README.md
```

## Development Guidelines

UI tokens, window/drag architecture, styling and coding conventions are documented in [docs/GUIDELINES.md](docs/GUIDELINES.md). All desktop windows and sticky notes share the pointer/drag module in `src/components/drag.ts`.

## Quick Start

```bash
npm install
npm run dev
# Open http://localhost:8080
```

## Usage

1. **Boot** — Click the "Boot" button to start Alpine Linux
2. **Network** — The Wisp URL is pre-filled with the public demo server. For production, run your own [Wisp server](https://github.com/MercuryWorkshop/wisp-protocol).
3. **Tailscale** — Enter your Tailscale auth key (optional). Without it, interactive login via URL is used.
4. **Snapshot** — Click "Snapshot" to save the current VM state to OPFS
5. **Restore** — Click "Restore" to load the latest snapshot
6. **Cloud Backup** — Set a cloud store endpoint, then click "Cloud Backup" for incremental remote backup

## Modules

### Network (Wisp)

Browsers can't open raw TCP sockets. Wisp is a WebSocket-based proxy protocol that gives the guest real networking:

```
Guest TCP/UDP → Wisp over WebSocket → Wisp Server → Internet
```

- `wispBackend(url)` — connect to a Wisp proxy server
- `policyBackend(inner, policy)` — filter which hosts the guest can reach
- TLS from the guest is end-to-end; the Wisp server only sees host names and ports

### Tailscale

The Tailscale client runs as JavaScript inside unkernel. It talks to the coordination server over WebSocket and carries WireGuard over DERP relays. The guest gets a `100.x.x.x` address on `tailscale0`.

- Auth key for unattended login, or interactive URL login
- State persistence (node identity) in localStorage
- Exit node support
- Works with Headscale (self-hosted control plane)

### Virtual Disk (OPFS)

A disk labelled `kwdata` is the guest's persistent data disk. The root filesystem is an overlay of the read-only distro image under the guest's changes.

- **OPFS** (Origin Private File System) — several times faster than IndexedDB
- Runs in a dedicated worker automatically
- Persists across browser sessions

### Cloud Store

Incremental backup with block-level deduplication:

1. Chunk data into 1 MiB blocks
2. SHA-256 hash each block
3. Only upload blocks not already in the cloud
4. Maintain a manifest mapping block hashes → positions
5. On restore, fetch all blocks and reassemble

### Snapshots

unkernel's snapshot API captures the entire guest state (memory + CPU + devices + disk generations):

- `encodeSnapshot(snap)` → compact `Uint8Array` (free pages omitted)
- `decodeSnapshot(data)` → restore spec for `createKernel({ restore })`
- Stored in OPFS locally, optionally backed up to cloud

### Offline

`npm run build` emits `/sw.js` with every file of that build listed for
precaching: the HTML shell, hashed JS/CSS, the kernel and GPU WASM, and
`alpine.erofs`. One online visit installs them all, after which the app and the
guest boot with no network.

The root filesystem is read with HTTP Range requests and the SDK requires a real
`206` with `Content-Range` and a stable `ETag`. The worker keeps the full image
and answers each range from it, instead of caching the partial responses.

Networking (Wisp and Tailscale) still needs a live connection; offline means the
local machine runs, not that its traffic does.

## Requirements

- Modern browser with WASM support
- HTTPS or localhost (for SharedArrayBuffer / OPFS)
- A Wisp server (public demo available, or self-host)

## License

MIT
