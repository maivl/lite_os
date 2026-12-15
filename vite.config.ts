import { createHash } from "node:crypto";
import { readFileSync, statSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { defineConfig, type Plugin } from "vite";
import solid from "vite-plugin-solid";
import { SW_TEMPLATE } from "./build/sw-template";

/** Public files copied verbatim into dist; not in the bundle, so listed here. */
const PUBLIC_FILES = ["/alpine.erofs"];
const root = fileURLToPath(new URL(".", import.meta.url));

/**
 * Emit /sw.js with the full precache list filled in. Every hashed asset and the
 * distro image are cached at install, so one online visit is enough to run the
 * whole site offline afterwards.
 *
 * The cache name hashes the *contents* of everything precached, not just their
 * names: index.html and the distro image keep fixed names, and a plain name
 * hash would let an edit to either go unnoticed and stay stale forever. Hashing
 * content means a real change to any file re-installs the worker, while a no-op
 * rebuild stays identical and is not re-downloaded.
 */
function offlineWorker(): Plugin {
  return {
    name: "liteos-offline",
    apply: "build",
    // Run after Vite's own plugins so index.html is already in the bundle when
    // the precache list and the content hash are computed.
    enforce: "post",
    generateBundle(_options, bundle) {
      const files = Object.keys(bundle).filter((f) => !f.endsWith(".map"));
      const precache = Array.from(
        new Set(["/", "/index.html", ...PUBLIC_FILES, ...files.map((f) => `/${f}`)]),
      );

      const hash = createHash("sha256");
      for (const name of files.sort()) {
        const item = bundle[name];
        hash.update(name);
        if (item.type === "asset") {
          hash.update(item.source);
        } else {
          hash.update(item.code);
        }
      }
      for (const url of PUBLIC_FILES) {
        const path = `${root}public${url}`;
        const st = statSync(path);
        hash.update(`${url}:${st.size}:${st.mtimeMs}`);
        hash.update(readFileSync(path));
      }
      const version = hash.digest("hex").slice(0, 12);

      const source = SW_TEMPLATE.replace("__VERSION__", version).replace(
        "__PRECACHE__",
        JSON.stringify(precache),
      );
      this.emitFile({ type: "asset", fileName: "sw.js", source });
    },
  };
}

function fullReloadForCustomElements(): Plugin {
  return {
    name: "liteos-full-reload",
    apply: "serve",
    configureServer(server) {
      // 自定义元素只在模块首次加载时注册，HMR 重新执行 App.tsx 不会替换已注册的类，
      // 改动组件/纯模块后旧代码会一直留在页面里，所以源码变更直接整页刷新。
      server.watcher.on("change", (file) => {
        if (!/[\\/]src[\\/]/.test(file) || /\.(css|json)$/.test(file)) return;
        server.ws.send({ type: "full-reload" });
      });
    },
  };
}

export default defineConfig({
  plugins: [solid(), offlineWorker(), fullReloadForCustomElements()],
  // Lion re-declares lit-html and @lit/reactive-element at older versions; both
  // trees must resolve to one copy or Lit's dev build warns and instanceof
  // checks across the two runtimes misbehave.
  resolve: {
    dedupe: ["lit", "lit-html", "lit-element", "@lit/reactive-element"],
  },
  server: {
    headers: {
      "Cross-Origin-Opener-Policy": "same-origin",
      "Cross-Origin-Embedder-Policy": "require-corp",
      "Cross-Origin-Resource-Policy": "same-origin",
    },
  },
  preview: {
    headers: {
      "Cross-Origin-Opener-Policy": "same-origin",
      "Cross-Origin-Embedder-Policy": "require-corp",
      "Cross-Origin-Resource-Policy": "same-origin",
    },
  },
  worker: {
    format: "es",
  },
  optimizeDeps: {
    exclude: ["unkernel"],
  },
});
