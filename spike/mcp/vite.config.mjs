import { defineConfig } from 'vite';

// Build after desktop:build to exercise an opt-in bundle without adding it to production builds.
export default defineConfig({
  ssr: { noExternal: [/^@modelcontextprotocol\//, 'zod'] },
  build: {
    ssr: true,
    target: 'node24',
    outDir: 'dist-desktop/mcp-spike',
    emptyOutDir: true,
    rollupOptions: {
      input: { server: 'spike/mcp/server.mjs', worker: 'spike/mcp/worker.mjs' },
      output: { format: 'es', entryFileNames: '[name].mjs', chunkFileNames: '[name]-[hash].mjs' },
    },
  },
});
