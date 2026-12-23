// Better Auth client in the Electron main process (D29). Not setupMain(): it takes its own single-instance
// lock, rewrites CSP and matches the callback path exactly (spike/results/auth.md). main.ts handles the
// callback and calls authenticate. On Windows and Linux the plugin encrypts the session cookie with
// safeStorage (without a keyring it keeps the session in memory only); on macOS it is stored plain (D34).
import { electronClient } from "@better-auth/electron/client";
import { createAuthClient } from "better-auth/client";
import { join } from "node:path";
import type { AuthPort } from "./controller.ts";
import { fileStorage } from "./session-storage.ts";

export function createAuthPort(baseUrl: string, scheme: string, dataDir: string): AuthPort {
  const client = createAuthClient({
    baseURL: baseUrl,
    plugins: [
      electronClient({
        signInURL: `${baseUrl}/sign-in`,
        protocol: { scheme },
        storage: fileStorage(join(dataDir, "account", "session.json"), { plain: process.platform === "darwin" }),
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
