import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";
import { fileURLToPath, URL } from "node:url";

// Tauri drives this dev server; the fixed port matches tauri.conf.json devUrl.
export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
    },
  },
  clearScreen: false,
  server: {
    port: 1420,
    strictPort: true,
    host: "127.0.0.1",
    watch: {
      // Rust sources are rebuilt by cargo, not Vite.
      ignored: ["**/src-tauri/**"],
    },
  },
  envPrefix: ["VITE_", "TAURI_"],
  test: {
    // Includes component tests (*.tsx, happy-dom) alongside lib tests (node).
    include: ["src/**/*.test.ts", "src/**/*.test.tsx"],
    environment: "node",
    // Threads pool: forks pool is incompatible with the Bun developer runtime
    // (child_process.channel.unref missing), and works under Node CI too.
    pool: "threads",
  },
  build: {
    target: "es2021",
    minify: "esbuild",
    sourcemap: false,
    // Vendor splits + lazy panels keep every chunk under the warning limit.
    chunkSizeWarningLimit: 500,
    rollupOptions: {
      output: {
        // Prefix-based so adding or removing a grammar needs no config change.
        // Grammars import the runtime core, never the reverse, so no cycle.
        manualChunks(id) {
          if (id.includes("/node_modules/@codemirror/lang-")) return "vendor-codemirror-langs";
          if (id.includes("/node_modules/@codemirror/legacy-modes/")) return "vendor-codemirror-legacy";
          if (id.includes("/node_modules/@replit/codemirror-vim/")) return "vendor-codemirror-vim";
          if (id.includes("/node_modules/@codemirror/")) return "vendor-codemirror";
          if (
            id.includes("/node_modules/react/") ||
            id.includes("/node_modules/react-dom/")
          ) {
            return "vendor-react";
          }
          if (id.includes("/node_modules/@tauri-apps/")) return "vendor-tauri";
        },
      },
    },
  },
});
