// Builds the Electron main process (desktop/main.ts) into dist-desktop/main.mjs.
import { defineConfig } from "vite";

export default defineConfig({
  build: {
    ssr: true,
    outDir: "dist-desktop",
    emptyOutDir: true,
    target: "node24",
    rollupOptions: {
      input: { main: "desktop/main.ts" },
      output: { format: "es", entryFileNames: "[name].mjs" },
      external: ["electron"],
    },
  },
});
