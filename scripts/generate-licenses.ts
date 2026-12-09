#!/usr/bin/env node
// Writes public/licenses.json: licence data for the npm packages that ship inside the app, shown on
// the About page. Runs before `vite build` (see package.json) so the file is copied into dist/client.
//   node scripts/generate-licenses.ts [--root <project dir>] [--out <file>]
// Only reads node_modules (package.json "license" field + LICENSE file); no extra dependencies.
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, readdirSync, realpathSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

/**
 * devDependencies whose code is bundled into dist/ by Vite (so it ships even though it is not a
 * runtime dependency). Their own runtime dependencies are followed too. Build tooling is not listed.
 */
export const BUNDLED_DEV_ROOTS = [
  "@fontsource-variable/archivo",
  "@fontsource-variable/host-grotesk",
  "next-themes",
  "@tanstack/react-start",
];

/** Build-time-only dependencies of the bundled roots (Vite plugin, code transforms): not in dist/. */
export const NOT_SHIPPED = new Set([
  "@tanstack/start-plugin-core",
  "@tanstack/router-utils",
  "@tanstack/react-start-rsc",
  "@tanstack/router-plugin",
  "@tanstack/router-generator",
  "@tanstack/virtual-file-routes",
  "vite",
]);

export interface LicensePackage {
  name: string;
  version: string;
  license: string;
  homepage?: string;
  /** Key into LicenseFile.texts; absent when the package has no licence file. */
  text?: string;
}

export interface FfmpegSource {
  version: string;
  url: string;
  zlibVersion: string;
  zlibUrl: string;
  buildRev: string;
}

export interface LicenseFile {
  packages: LicensePackage[];
  texts: Record<string, string>;
  ffmpeg: FfmpegSource | null;
}

interface PackageJson {
  name?: string;
  version?: string;
  license?: unknown;
  licenses?: unknown;
  homepage?: unknown;
  repository?: unknown;
  dependencies?: Record<string, string>;
  optionalDependencies?: Record<string, string>;
}

const LICENSE_FILE = /^(licen[cs]e|copying|notice)(\.|-|_|$)/i;

function readJson(file: string): PackageJson | undefined {
  try {
    return JSON.parse(readFileSync(file, "utf8")) as PackageJson;
  } catch {
    return undefined;
  }
}

/** Find `name` the way Node would from `fromDir` (works with pnpm's symlinked layout via realpath). */
export function findPackageDir(name: string, fromDir: string): string | undefined {
  let dir = realpathSync(fromDir);
  for (;;) {
    const candidate = join(dir, "node_modules", name);
    if (existsSync(join(candidate, "package.json"))) return realpathSync(candidate);
    const parent = dirname(dir);
    if (parent === dir) return undefined;
    dir = parent;
  }
}

export function normalizeLicense(pkg: PackageJson): string {
  const l = pkg.license;
  if (typeof l === "string" && l.trim()) return l.trim();
  if (l && typeof l === "object" && typeof (l as { type?: unknown }).type === "string") return (l as { type: string }).type;
  if (Array.isArray(pkg.licenses)) {
    const types = pkg.licenses
      .map((x) => (typeof x === "string" ? x : (x as { type?: unknown } | null)?.type))
      .filter((x): x is string => typeof x === "string");
    if (types.length) return `(${types.join(" OR ")})`;
  }
  return "UNKNOWN";
}

function homepageOf(pkg: PackageJson): string | undefined {
  if (typeof pkg.homepage === "string" && /^https?:\/\//.test(pkg.homepage)) return pkg.homepage;
  const repo = typeof pkg.repository === "string" ? pkg.repository : (pkg.repository as { url?: unknown } | undefined)?.url;
  if (typeof repo !== "string") return undefined;
  const url = repo.replace(/^git\+/, "").replace(/\.git$/, "").replace(/^git:\/\//, "https://").replace(/^github:/, "https://github.com/");
  if (/^https?:\/\//.test(url)) return url;
  return /^[\w.-]+\/[\w.-]+$/.test(url) ? `https://github.com/${url}` : undefined;
}

function readLicenseText(dir: string): string | undefined {
  let entries: string[];
  try {
    entries = readdirSync(dir);
  } catch {
    return undefined;
  }
  const files = entries.filter((f) => LICENSE_FILE.test(f)).sort((a, b) => a.localeCompare(b));
  const parts: string[] = [];
  for (const f of files) {
    try {
      const text = readFileSync(join(dir, f), "utf8").replace(/\r\n/g, "\n").trim();
      if (text) parts.push(text);
    } catch {
      /* directory named LICENSE etc. */
    }
  }
  return parts.length ? parts.join("\n\n---\n\n") : undefined;
}

/** Parse KEY=VALUE lines (scripts/ffmpeg-source.env). */
export function parseEnvFile(text: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const line of text.split(/\r?\n/)) {
    const m = /^\s*([A-Z0-9_]+)=(.*)$/.exec(line);
    if (m?.[1] && !line.trimStart().startsWith("#")) out[m[1]] = (m[2] ?? "").trim();
  }
  return out;
}

function readFfmpegSource(root: string): FfmpegSource | null {
  try {
    const env = parseEnvFile(readFileSync(join(root, "scripts", "ffmpeg-source.env"), "utf8"));
    const { FFMPEG_VERSION: version, FFMPEG_URL: url, ZLIB_VERSION: zlibVersion, ZLIB_URL: zlibUrl, FFMPEG_BUILD_REV: buildRev } = env;
    if (!version || !url || !zlibVersion || !zlibUrl) return null;
    return { version, url, zlibVersion, zlibUrl, buildRev: buildRev ?? "" };
  } catch {
    return null;
  }
}

/** Walk `roots` and their (optional) dependencies; every package found is part of the result. */
function walk(rootDir: string, rootNames: string[], seen: Map<string, string>) {
  const queue: { name: string; from: string; required: boolean }[] = rootNames.map((name) => ({ name, from: rootDir, required: true }));
  while (queue.length) {
    const { name, from, required } = queue.shift()!;
    if (NOT_SHIPPED.has(name)) continue;
    const dir = findPackageDir(name, from);
    if (!dir) {
      // Optional deps (e.g. sharp's other-platform binaries) are legitimately absent.
      if (required) throw new Error(`Package "${name}" is not installed (looked from ${from}). Run pnpm install.`);
      continue;
    }
    const pkg = readJson(join(dir, "package.json"));
    if (!pkg?.name || !pkg.version) continue;
    const key = `${pkg.name}@${pkg.version}`;
    if (seen.has(key)) continue;
    seen.set(key, dir);
    for (const dep of Object.keys(pkg.dependencies ?? {})) queue.push({ name: dep, from: dir, required: true });
    for (const dep of Object.keys(pkg.optionalDependencies ?? {})) queue.push({ name: dep, from: dir, required: false });
  }
}

export function collectLicenses(root: string): LicenseFile {
  const rootPkg = readJson(join(root, "package.json"));
  if (!rootPkg) throw new Error(`No package.json in ${root}`);

  const seen = new Map<string, string>();
  walk(root, Object.keys(rootPkg.dependencies ?? {}), seen);
  walk(root, BUNDLED_DEV_ROOTS.filter((n) => findPackageDir(n, root)), seen);

  const texts: Record<string, string> = {};
  const packages: LicensePackage[] = [];
  for (const dir of seen.values()) {
    const pkg = readJson(join(dir, "package.json"))!;
    const entry: LicensePackage = { name: pkg.name!, version: pkg.version!, license: normalizeLicense(pkg) };
    const homepage = homepageOf(pkg);
    if (homepage) entry.homepage = homepage;
    const text = readLicenseText(dir);
    if (text) {
      const id = createHash("sha256").update(text).digest("hex").slice(0, 12);
      texts[id] = text;
      entry.text = id;
    }
    packages.push(entry);
  }
  packages.sort((a, b) => a.name.localeCompare(b.name) || a.version.localeCompare(b.version));
  return { packages, texts, ffmpeg: readFfmpegSource(root) };
}

function main(argv: string[]) {
  const here = dirname(fileURLToPath(import.meta.url));
  let root = resolve(here, "..");
  let out = "";
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--root") root = resolve(argv[++i] ?? "");
    else if (argv[i] === "--out") out = resolve(argv[++i] ?? "");
    else throw new Error(`Unknown argument: ${argv[i]}`);
  }
  out ||= join(root, "public", "licenses.json");
  const data = collectLicenses(root);
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, JSON.stringify(data), "utf8");
  const unknown = data.packages.filter((p) => p.license === "UNKNOWN" || !p.text);
  console.log(`licenses: ${data.packages.length} packages -> ${out}`);
  if (unknown.length) console.log(`licenses: no licence field or file for ${unknown.map((p) => p.name).join(", ")}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main(process.argv.slice(2));
