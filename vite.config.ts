import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { mkdirSync, copyFileSync, existsSync } from "node:fs";
import { dirname, resolve } from "node:path";

function copyXatlasWasmPlugin() {
  return {
    name: "copy-xatlas-wasm",
    configResolved(config: any) {
      const root = config.root;
      const candidates = [
        resolve(root, "node_modules/xatlasjs/dist/xatlas_web.wasm"),
        resolve(root, "node_modules/xatlasjs/dist/xatlas.wasm")
      ];
      const src = candidates.find((p) => existsSync(p));
      if (!src) {
        console.warn("[copy-xatlas-wasm] Could not find xatlas wasm in node_modules/xatlasjs/dist");
        return;
      }
      const dest = resolve(root, "public/xatlas_web.wasm");
      mkdirSync(dirname(dest), { recursive: true });
      copyFileSync(src, dest);
      console.log(`[copy-xatlas-wasm] Copied ${src} -> ${dest}`);
    }
  };
}

export default defineConfig({
  plugins: [react(), copyXatlasWasmPlugin()]
});
