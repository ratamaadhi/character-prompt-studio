#!/usr/bin/env node
// Writes update-manifest.json for a release (D18, docs/AUTO-UPDATE-PLAN.md stage 3). Run by the CI
// release job on the collected installers; the owner signs it later with `pnpm release:sign`.
//   node scripts/update-manifest.ts --dir installers --version 0.2.0
import { createHash } from "node:crypto";
import { createReadStream, readdirSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import {
  MANIFEST_FILE,
  buildManifest,
  classify,
  serializeManifest,
  type ManifestFile,
} from "../desktop/updater/manifest.ts";

export async function hashFile(path: string): Promise<{ sha256: string; sha512: string }> {
  const h256 = createHash("sha256");
  const h512 = createHash("sha512");
  for await (const chunk of createReadStream(path)) {
    h256.update(chunk);
    h512.update(chunk);
  }
  return { sha256: h256.digest("hex"), sha512: h512.digest("base64") };
}

export async function manifestForDir(dir: string, version: string) {
  const files: ManifestFile[] = [];
  for (const name of readdirSync(dir).sort()) {
    const kind = classify(name, version);
    if (!kind) continue;
    const path = join(dir, name);
    files.push({ name, ...kind, size: statSync(path).size, ...(await hashFile(path)) });
  }
  return buildManifest(version, files);
}

async function main(argv: string[]) {
  let dir = "";
  let version = "";
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--dir") dir = argv[++i] ?? "";
    else if (argv[i] === "--version") version = argv[++i] ?? "";
    else throw new Error(`Unknown argument: ${argv[i]}`);
  }
  if (!dir || !version) throw new Error("usage: update-manifest.ts --dir <installers> --version <x.y.z>");
  const manifest = await manifestForDir(dir, version);
  writeFileSync(join(dir, MANIFEST_FILE), serializeManifest(manifest), "utf8");
  console.log(`${MANIFEST_FILE}: ${manifest.files.length} files for ${version}`);
  for (const f of manifest.files) console.log(`  ${f.name}  ${f.size}  sha256:${f.sha256}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2)).catch((err) => {
    console.error(err instanceof Error ? err.message : String(err));
    process.exit(1);
  });
}
