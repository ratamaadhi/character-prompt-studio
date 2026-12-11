#!/usr/bin/env node
// Creates the Ed25519 key that signs update manifests (D18, docs/AUTO-UPDATE-PLAN.md stage 2).
//   pnpm release:keygen            first key; refuses if one already exists
//   pnpm release:keygen --rotate   adds a new key next to the existing ones (see keys.ts for rotation)
// The private key goes straight into the macOS Keychain and is never printed or written to disk.
// The public key is appended to desktop/updater/trusted-keys.json, which is committed.
// Testing only: --keychain <file> uses another keychain, --keys-file <file> another key list.
import { generateKeyPairSync } from "node:crypto";
import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { KEYCHAIN_SERVICE, keyIdOf, validateTrustedKeys, type TrustedKey } from "../desktop/updater/keys.ts";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

export interface NewKey {
  entry: TrustedKey;
  /** PKCS#8 DER, base64. Goes only to the Keychain. */
  privateKey: string;
}

export function createKey(today = new Date()): NewKey {
  const { publicKey, privateKey } = generateKeyPairSync("ed25519");
  const spki = publicKey.export({ format: "der", type: "spki" });
  return {
    entry: { id: keyIdOf(spki), publicKey: spki.toString("base64"), added: today.toISOString().slice(0, 10) },
    privateKey: privateKey.export({ format: "der", type: "pkcs8" }).toString("base64"),
  };
}

/** The `security -i` command that stores the key; sent on stdin so the secret never shows in `ps`. */
export function keychainAddCommand(key: NewKey, keychain?: string): string {
  const label = `"Character Prompt Studio update signing key ${key.entry.id}"`;
  const args = ["add-generic-password", "-s", KEYCHAIN_SERVICE, "-a", key.entry.id, "-l", label, "-w", key.privateKey];
  if (keychain) args.push(`"${keychain}"`);
  return `${args.join(" ")}\n`;
}

function security(args: string[], input?: string) {
  return spawnSync("/usr/bin/security", args, { input, encoding: "utf8" });
}

function existingKeychainItem(keychain?: string): boolean {
  return security(["find-generic-password", "-s", KEYCHAIN_SERVICE, ...(keychain ? [keychain] : [])]).status === 0;
}

function main(argv: string[]) {
  let rotate = false;
  let keychain: string | undefined;
  let keysFile = join(root, "desktop", "updater", "trusted-keys.json");
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--rotate") rotate = true;
    else if (argv[i] === "--keychain") keychain = argv[++i];
    else if (argv[i] === "--keys-file") keysFile = argv[++i]!;
    else throw new Error(`Argumen tidak dikenal: ${argv[i]}`);
  }
  if (process.platform !== "darwin") throw new Error("release:keygen hanya jalan di macOS (kunci disimpan di Keychain).");

  const keys = JSON.parse(readFileSync(keysFile, "utf8")) as TrustedKey[];
  const problems = validateTrustedKeys(keys);
  if (problems.length) throw new Error(`trusted-keys.json tidak valid:\n${problems.join("\n")}`);
  const hasKey = keys.length > 0 || existingKeychainItem(keychain);
  if (hasKey && !rotate) {
    throw new Error(
      "Kunci pembaruan sudah ada (di trusted-keys.json atau Keychain). Membuat kunci baru tanpa rotasi akan memutus pembaruan " +
        "untuk app yang sudah terpasang. Pakai --rotate bila memang ingin menambah kunci baru.",
    );
  }

  const key = createKey();
  const added = security(["-i"], keychainAddCommand(key, keychain));
  if (added.status !== 0 || /error|fail/i.test(added.stdout + added.stderr)) {
    throw new Error(`Gagal menyimpan ke Keychain: ${(added.stderr || added.stdout).trim()}`);
  }
  const readBack = security(["find-generic-password", "-s", KEYCHAIN_SERVICE, "-a", key.entry.id, "-w", ...(keychain ? [keychain] : [])]);
  if (readBack.status !== 0 || readBack.stdout.trim() !== key.privateKey) {
    throw new Error("Kunci tersimpan di Keychain tetapi tidak terbaca ulang dengan benar; trusted-keys.json tidak diubah.");
  }

  writeFileSync(keysFile, `${JSON.stringify([...keys, key.entry], null, 2)}\n`, "utf8");
  console.log(`Kunci ${key.entry.id} dibuat.`);
  console.log(`- Kunci privat: Keychain, service "${KEYCHAIN_SERVICE}", akun "${key.entry.id}".`);
  console.log(`- Kunci publik: ditambahkan ke ${keysFile}. Commit file ini.`);
  console.log("");
  console.log("Cadangkan kunci privat ke password manager SEKARANG (kalau hilang, app terpasang tidak bisa diperbarui lagi):");
  console.log(`  security find-generic-password -s ${KEYCHAIN_SERVICE} -a ${key.entry.id} -w | pbcopy`);
  console.log("Tempel ke catatan aman di password manager, lalu kosongkan clipboard:  pbcopy < /dev/null");
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    main(process.argv.slice(2));
  } catch (err) {
    console.error(err instanceof Error ? err.message : String(err));
    process.exit(1);
  }
}
