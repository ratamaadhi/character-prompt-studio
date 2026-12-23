/// <reference types="vitest/config" />
import { defineConfig } from "vite";
import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import viteReact from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { readFileSync } from "node:fs";

const { version } = JSON.parse(readFileSync(new URL("./package.json", import.meta.url), "utf8")) as { version: string };

export default defineConfig({
  server: { port: 3000, host: "127.0.0.1" },
  // Shown on the About page; injected at build time so the client bundle needs no package.json.
  define: { __APP_VERSION__: JSON.stringify(version) },
  resolve: { tsconfigPaths: true },
  plugins: [tanstackStart(), viteReact(), tailwindcss()],
  // A developer's .env must not add the env API connection to tests that expect only their own.
  test: {
    env: { PROMPT_STUDIO_API_BASE_URL: "", PROMPT_STUDIO_API_MODEL: "", PROMPT_STUDIO_API_KEY: "" },
    // Inlined so session-storage.test.ts can mock the electron module the patched plugin imports.
    server: { deps: { inline: ["@better-auth/electron"] } },
  },
});
