import { defineConfig } from "vite";
import type { UserConfig } from "vite";

export default defineConfig({
  server: {
    port: 8080,
    host: true,
    // unkernel.wasm needs proper MIME type and COEP/COOP headers for SharedArrayBuffer
    headers: {
      "Cross-Origin-Embedder-Policy": "require-corp",
      "Cross-Origin-Opener-Policy": "same-origin",
    },
  },
  optimizeDeps: {
    // unkernel ships pre-built WASM, don't try to transform it
    exclude: ["unkernel"],
  },
  build: {
    target: "esnext",
    // Keep WASM assets intact
    assetsInclude: ["**/*.wasm"],
  },
  worker: {
    format: "es",
  },
} satisfies UserConfig);
