# Better Auth Google login spike

**Result: PASS on macOS.** The packaged Electron app signs in with Google through Better Auth 1.7.31 and its Electron plugin. It works over both entry paths, keeps the session across restarts, and signs out. The app does **not** call the plugin's `setupMain()`: it keeps its own single-instance lock and deep-link handling and calls `requestAuth` and `authenticate` directly, which is how `desktop/main.ts` would integrate it. This is stage 0b of [MONETIZATION-PLAN.md](../../docs/MONETIZATION-PLAN.md) (D29). Stage 0a, the OS callback, is in [deeplink.md](deeplink.md).

- Run 2026-12-22 on the owner's Mac (arm64), with the owner signing in to Google by hand.
- Server: `spike/auth/server.mjs` on `http://localhost:3000`, using `node:sqlite` with Better Auth's own migrations, the Google provider and `electron()`. It uses the owner's `prompt-studio-dev` OAuth client (Web application, redirect `http://localhost:3000/api/auth/callback/google`), and the app is in Testing with the owner as test user.
- App: `spike/auth/app/`, bundled with esbuild into a 768 KB `app.asar` with no `node_modules`, then packaged with electron-builder as a macOS zip.
- Windows and Linux were not signed in to by hand. CI covers what differs per OS: the callback, with the token in the fragment (see deeplink.md).

## Results

| Step | Result |
|---|---|
| App → browser via `requestAuth({ provider: "google" })` → `/electron/init-oauth-proxy` → Google | PASS |
| App → browser via `requestAuth()` → server page `/sign-in` → Google | PASS |
| Google → `/api/auth/callback/google` → `/` → `ensureElectronRedirect()` → `promptstudio-spike://auth/callback#token=…` | PASS |
| App receives the callback through its own `open-url` handler and calls `authenticate` → `POST /electron/token` | PASS |
| Session cookie stored, encrypted with `safeStorage`, in `auth.json` in userData | PASS |
| Session still valid after quitting and reopening the app | PASS |
| Sign out, then sign in again | PASS |
| Manual code entry (code shown on the page, pasted into the app) | Not exercised: the deep link always worked |

## Findings for the real implementation

1. **Skip `setupMain()`.** It calls `requestSingleInstanceLock()` itself and quits when that fails, which would kill the confirmation, credential and media helper processes in `desktop/main.ts`. It also rewrites CSP for every response in `session.defaultSession` and registers the protocol and a `user-image:` scheme. `requestAuth`, `authenticate`, `getSession` and `signOut` all work without it.
2. **Handle the callback ourselves.** The plugin's `handleDeepLink` requires the path to be exactly `/auth/callback` and the token to be in `#token=`. Our handler parses the URL, ignores the path (Windows may add `/`), and passes the fragment to `authenticate`.
3. **Auth calls run in the main process.** The client throws outside it. The renderer reaches them over IPC, which fits the existing desktop bridge.
4. **Storage is ours to choose.** The plugin encrypts the cookie with `safeStorage` before calling `setItem`, so a plain JSON file in the data folder is enough. The `conf` package is not needed. On Linux without a keyring, `safeStorage` falls back to a fixed key; check what that means before relying on it.
5. **Trusted origin.** The client sends `origin: <scheme>:/` from the main process. The server lists it in `trustedOrigins`.
6. **Each sign-in leaves a browser session too.** The website keeps its own session on the server's domain (three `session` rows after two sign-ins). That is harmless for us, but the website could sign that session out after handing the code to the app.
7. **No entitlement yet.** The session is Better Auth's cookie. The Ed25519 entitlement token (D29) is issued in stage 2 by an endpoint that reads this session.

## Reproduce

```sh
# from a copy of spike/auth outside the workspace (electron-builder would bundle the root node_modules)
npm install && node build.mjs
GOOGLE_CLIENT_ID=… GOOGLE_CLIENT_SECRET=… BETTER_AUTH_SECRET=$(openssl rand -hex 32) node server.mjs
electron-builder --projectDir . --mac --arm64   # then unzip dist/*.zip into ~/Applications and open it
```

The app and the deeplink spike share the `promptstudio-spike` scheme. Keep only one of them installed.
