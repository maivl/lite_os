declare module "node:crypto" {
  interface Hash {
    update(data: string | Uint8Array): Hash;
    digest(encoding: "hex"): string;
  }
  export function createHash(algorithm: string): Hash;
}

declare module "node:fs" {
  export function readFileSync(path: string): Uint8Array;
  export function statSync(path: string): { size: number; mtimeMs: number };
}

declare module "node:url" {
  export function fileURLToPath(url: URL | string): string;
}
