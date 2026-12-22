// Better Auth client in the Electron main process (D29). Not setupMain(): it takes its own single-instance
// lock, rewrites CSP and matches the callback path exactly (spike/results/auth.md). main.ts handles the
// callback and calls authenticate. The plugin encrypts the session cookie with safeStorage before it
// reaches this file storage; without a keyring it keeps the session in memory only.
import { electronClient } from "@better-auth/electron/client";
import { createAuthClient } from "better-auth/client";
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { AuthPort } from "./controller.ts";

function fileStorage(file: string) {
  const read = (): Record<string, unknown> => {
    try {
      return JSON.parse(readFileSync(file, "utf8"));
    } catch {
      return {};
    }
  };
  return {
    getItem: (key: string) => read()[key] ?? null,
    setItem: (key: string, value: unknown) => {
      mkdirSync(join(file, ".."), { recursive: true, mode: 0o700 });
      writeFileSync(`${file}.tmp`, JSON.stringify({ ...read(), [key]: value }), { mode: 0o600 });
      renameSync(`${file}.tmp`, file);
    },
  };
}

export function createAuthPort(baseUrl: string, scheme: string, dataDir: string): AuthPort {
  const client = createAuthClient({
    baseURL: baseUrl,
    plugins: [
      electronClient({
        signInURL: `${baseUrl}/sign-in`,
        protocol: { scheme },
        storage: fileStorage(join(dataDir, "account", "session.json")),
      }),
    ],
  });
  return {
    requestAuth: () => client.requestAuth(),
    async authenticate(code) {
      await client.authenticate({ token: code, fetchOptions: { throw: true } });
    },
    async getUser() {
      const { data, error } = await client.getSession();
      if (error) throw new Error(error.message ?? `HTTP ${error.status}`);
      return data?.user ? { email: data.user.email, name: data.user.name } : null;
    },
    async signOut() {
      await client.signOut();
    },
    cookie: () => client.getCookie(),
  };
}
