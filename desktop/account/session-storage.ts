// File storage for the Better Auth Electron plugin (D29, D34). The plugin normally encrypts the session
// cookie with safeStorage. On macOS that key lives in the Keychain, and an ad-hoc signed app gets a new
// identity with every build, so each update would ask the user for their Mac password. With `plain` the
// session values skip safeStorage (via patches/@better-auth__electron) and rest in this owner-only file.
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export function fileStorage(file: string, { plain }: { plain: boolean }) {
  const read = (): Record<string, unknown> => {
    try {
      return JSON.parse(readFileSync(file, "utf8"));
    } catch {
      return {};
    }
  };
  const getItem = (key: string) => read()[key] ?? null;
  const setItem = (key: string, value: unknown) => {
    mkdirSync(join(file, ".."), { recursive: true, mode: 0o700 });
    writeFileSync(`${file}.tmp`, JSON.stringify({ ...read(), [key]: value }), { mode: 0o600 });
    renameSync(`${file}.tmp`, file);
  };
  if (!plain) return { getItem, setItem };
  // Plain values are wrapped so a value encrypted by an older build reads as missing (sign in again once)
  // instead of being parsed as a cookie, and is never decrypted, which would prompt for the Keychain.
  return {
    getItem,
    setItem,
    getDecrypted: (key: string) => {
      const item = getItem(key);
      return item && typeof item === "object" && "plain" in item && typeof item.plain === "string" ? item.plain : null;
    },
    setEncrypted: (key: string, value: string) => setItem(key, { plain: value }),
  };
}
