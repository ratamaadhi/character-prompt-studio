// Bundles the spike so the packaged app needs no node_modules: Electron main + preload (CJS) and the
// browser script for the server's sign-in pages.
import { build } from "esbuild";

const common = { bundle: true, logLevel: "info", target: "es2023" };
await build({ ...common, entryPoints: ["app/main.mjs"], outfile: "build/main.cjs", platform: "node", format: "cjs", external: ["electron"] });
await build({ ...common, entryPoints: ["app/preload.cjs"], outfile: "build/preload.cjs", platform: "node", format: "cjs", external: ["electron"] });
await build({ ...common, entryPoints: ["web.mjs"], outfile: "public/web.js", platform: "browser", format: "esm" });
