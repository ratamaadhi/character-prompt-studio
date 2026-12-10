// Builds the preload script into dist-desktop/preload.cjs. A sandboxed preload must be a single
// CommonJS file that only requires "electron". Run after the main-process build (which empties the folder).
import { defineConfig } from "vite";

export default defineConfig({
  build: {
    ssr: true,
    outDir: "dist-desktop",
    emptyOutDir: false,
    target: "node24",
    rollupOptions: {
      input: { preload: "desktop/preload.ts" },
      output: { format: "cjs", entryFileNames: "[name].cjs" },
      external: ["electron"],
    },
  },
});
