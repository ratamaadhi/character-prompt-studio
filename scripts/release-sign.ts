#!/usr/bin/env node
// Signs a draft release's update-manifest.json with the owner's key (D18, AUTO-UPDATE-PLAN stage 3).
//   pnpm release:sign v0.2.0 [--key <id>] [--repo owner/name] [--allow-published] [--resign]
// Steps: find the release, read its manifest, check every listed file against the release assets
// (size + GitHub's SHA-256 digest, which is the hash the app enforces; downloads and hashes any asset
// without a digest), refuse assets the manifest does not account for, sign the exact manifest bytes
// with the private key from the macOS Keychain, verify the signature with the committed public keys,
// upload update-manifest.json.sig, then re-read the release and fail if anything changed meanwhile.
// The private key is never printed or written to disk.
import { createHash, createPrivateKey, sign } from "node:crypto";
import { spawn, spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { KEYCHAIN_SERVICE, TRUSTED_KEYS, verifyDetached, type TrustedKey } from "../desktop/updater/keys.ts";
import {
  MANIFEST_FILE,
  SIGNATURE_FILE,
  compareWithRelease,
  parseManifest,
  type ManifestFile,
  type ReleaseAsset,
} from "../desktop/updater/manifest.ts";

/** Detached Ed25519 signature (base64) over `data` with a PKCS#8 DER base64 private key. */
export function signDetached(data: Uint8Array, privateKeyB64: string): string {
  const key = createPrivateKey({ key: Buffer.from(privateKeyB64, "base64"), format: "der", type: "pkcs8" });
  return sign(null, data, key).toString("base64");
}

function run(cmd: string, args: string[]): string {
  const r = spawnSync(cmd, args, { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  if (r.status !== 0) throw new Error(`${cmd} ${args[0]} gagal: ${(r.stderr || r.stdout).trim()}`);
  return r.stdout;
}

function runBytes(cmd: string, args: string[]): Buffer {
  const r = spawnSync(cmd, args, { maxBuffer: 64 * 1024 * 1024 });
  if (r.status !== 0) throw new Error(`${cmd} ${args[0]} gagal: ${r.stderr.toString().trim()}`);
  return r.stdout;
}

/** Streams an asset through `gh api` and hashes it without keeping it on disk. */
function hashAsset(repo: string, assetId: number): Promise<{ size: number; sha256: string }> {
  return new Promise((resolve, reject) => {
    const h256 = createHash("sha256");
    let size = 0;
    const child = spawn("gh", ["api", "-H", "Accept: application/octet-stream", `repos/${repo}/releases/assets/${assetId}`]);
    child.stdout.on("data", (chunk: Buffer) => {
      size += chunk.length;
      h256.update(chunk);
    });
    let err = "";
    child.stderr.on("data", (c: Buffer) => (err += c.toString()));
    child.on("error", reject);
    child.on("close", (code) =>
      code === 0
        ? resolve({ size, sha256: h256.digest("hex") })
        : reject(new Error(`unduhan aset gagal: ${err.trim()}`)),
    );
  });
}

function signingKey(requested: string | undefined): { key: TrustedKey; secret: string } {
  const candidates = requested ? TRUSTED_KEYS.filter((k) => k.id === requested) : [...TRUSTED_KEYS].reverse();
  if (!candidates.length) throw new Error(requested ? `Kunci ${requested} tidak ada di trusted-keys.json` : "trusted-keys.json kosong");
  for (const key of candidates) {
    const r = spawnSync("/usr/bin/security", ["find-generic-password", "-s", KEYCHAIN_SERVICE, "-a", key.id, "-w"], { encoding: "utf8" });
    if (r.status === 0 && r.stdout.trim()) return { key, secret: r.stdout.trim() };
  }
  throw new Error("Tidak ada kunci privat di Keychain yang cocok dengan trusted-keys.json. Jalankan di Mac pemilik.");
}

/** Identity of every asset except the signature, to detect changes between checking and uploading. */
export function assetSnapshot(assets: GhRelease["assets"]): string {
  return assets
    .filter((a) => a.name !== SIGNATURE_FILE)
    .map((a) => `${a.name}|${a.id}|${a.size}|${a.digest ?? ""}`)
    .sort()
    .join("\n");
}

function fetchRelease(repo: string, tag: string): GhRelease | undefined {
  // Drafts are not served by /releases/tags/<tag>, so look through the list.
  const releases = JSON.parse(run("gh", ["api", `repos/${repo}/releases?per_page=100`])) as GhRelease[];
  return releases.find((r) => r.tag_name === tag);
}

export interface GhRelease {
  id: number;
  tag_name: string;
  draft: boolean;
  html_url: string;
  assets: Array<{ id: number; name: string; size: number; digest?: string | null }>;
}

async function main(argv: string[]) {
  let tag = "";
  let keyId: string | undefined;
  let repo = "";
  let allowPublished = false;
  let resign = false;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!;
    if (a === "--key") keyId = argv[++i];
    else if (a === "--repo") repo = argv[++i] ?? "";
    else if (a === "--allow-published") allowPublished = true;
    else if (a === "--resign") resign = true;
    else if (!a.startsWith("-") && !tag) tag = a;
    else throw new Error(`Argumen tidak dikenal: ${a}`);
  }
  if (!/^v\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(tag)) throw new Error("usage: pnpm release:sign vX.Y.Z");
  if (process.platform !== "darwin") throw new Error("release:sign hanya jalan di macOS (kunci ada di Keychain).");
  repo ||= run("gh", ["repo", "view", "--json", "nameWithOwner", "-q", ".nameWithOwner"]).trim();

  const release = fetchRelease(repo, tag);
  if (!release) throw new Error(`Rilis ${tag} tidak ditemukan di ${repo}.`);
  if (!release.draft && !allowPublished) {
    throw new Error(`Rilis ${tag} sudah dipublikasikan. Tanda tangani saat masih draft, atau pakai --allow-published.`);
  }
  if (release.assets.some((a) => a.name === SIGNATURE_FILE) && !resign) {
    throw new Error(`${SIGNATURE_FILE} sudah ada di rilis ${tag}. Pakai --resign untuk menggantinya.`);
  }
  const manifestAsset = release.assets.find((a) => a.name === MANIFEST_FILE);
  if (!manifestAsset) throw new Error(`${MANIFEST_FILE} tidak ada di rilis ${tag}.`);

  const manifestBytes = runBytes("gh", ["api", "-H", "Accept: application/octet-stream", `repos/${repo}/releases/assets/${manifestAsset.id}`]);
  const manifest = parseManifest(manifestBytes.toString("utf8"));
  if (`v${manifest.version}` !== tag) throw new Error(`Manifest berisi versi ${manifest.version}, bukan ${tag}.`);

  const assets: ReleaseAsset[] = release.assets.map((a) => ({ name: a.name, size: a.size, digest: a.digest ?? null }));
  const { problems, needHashing } = compareWithRelease(manifest, assets);
  for (const f of needHashing as ManifestFile[]) {
    const asset = release.assets.find((a) => a.name === f.name)!;
    console.log(`GitHub tidak melaporkan digest untuk ${f.name}; mengunduh untuk menghitung hash...`);
    const h = await hashAsset(repo, asset.id);
    if (h.size !== f.size || h.sha256 !== f.sha256) problems.push(`${f.name}: hash hasil unduhan berbeda dengan manifest`);
  }
  if (problems.length) throw new Error(`Rilis tidak cocok dengan manifest; tidak ditandatangani:\n${problems.join("\n")}`);

  const { key, secret } = signingKey(keyId);
  const signature = signDetached(manifestBytes, secret);
  if (verifyDetached(manifestBytes, signature)?.id !== key.id) throw new Error("Tanda tangan tidak lolos verifikasi dengan kunci publik bawaan.");

  const dir = mkdtempSync(join(tmpdir(), "release-sign-"));
  try {
    const sigPath = join(dir, SIGNATURE_FILE);
    writeFileSync(sigPath, `${signature}\n`, "utf8");
    // Last look before uploading: nothing may have changed since the check above.
    const before = fetchRelease(repo, tag);
    if (!before || assetSnapshot(before.assets) !== assetSnapshot(release.assets)) {
      throw new Error("Rilis berubah selama pengecekan; tidak diunggah. Jalankan ulang.");
    }
    run("gh", ["release", "upload", tag, sigPath, "--clobber", "-R", repo]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  const after = fetchRelease(repo, tag);
  const uploaded = after?.assets.find((a) => a.name === SIGNATURE_FILE);
  if (!after || assetSnapshot(after.assets) !== assetSnapshot(release.assets) || !uploaded) {
    throw new Error(
      `Rilis ${tag} berubah saat ${SIGNATURE_FILE} diunggah. Jangan publish; periksa aset rilis lalu jalankan ulang dengan --resign.`,
    );
  }
  console.log(`${tag}: ${manifest.files.length} file cocok dengan rilis; ${SIGNATURE_FILE} diunggah (kunci ${key.id}).`);
  console.log(`Periksa lalu Publish: ${release.html_url}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2)).catch((err) => {
    console.error(err instanceof Error ? err.message : String(err));
    process.exit(1);
  });
}
