import { defineConfig } from "vite";
import { readFileSync } from "node:fs";

const { version } = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")) as { version: string };

export default defineConfig({
  define: { __APP_VERSION__: JSON.stringify(version) },
  build: {
    ssr: true,
    outDir: "dist-desktop",
    emptyOutDir: true,
    target: "node24",
    rollupOptions: {
      input: { main: "desktop/main.ts", "backend-worker": "desktop/backend-worker.ts", mcp: "desktop/mcp.ts" },
      output: { format: "es", entryFileNames: "[name].mjs", chunkFileNames: "[name]-[hash].mjs" },
      external: ["electron"],
    },
  },
});
