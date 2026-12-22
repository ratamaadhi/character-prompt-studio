# Login callback (custom protocol) spike

**Result: PASS on macOS, Windows NSIS and Linux AppImage, both while the app runs and from a cold start.** On Linux AppImage this holds only when the app writes and registers its own `.desktop` file. `app.setAsDefaultProtocolClient` alone fails there, and `xdg-open` then sends the URL to the browser instead. This is stage 0 of [MONETIZATION-PLAN.md](../../docs/MONETIZATION-PLAN.md) (D29).

- Run 2026-12-22. macOS arm64 on the owner's Mac and on CI. Windows and Linux only on CI: `windows-2025`, and `ubuntu-22.04` under Xvfb with no desktop environment.
- Electron 45.6.1 and electron-builder 26.18.1, the same versions as the app. The test app is `spike/deeplink/main.cjs` with the scheme `promptstudio-spike://`.
- CI: `.github/workflows/spike-deeplink.yml`. The passing run is `51028648154` (commit "spike: unquoted Exec path for xdg-open and any-name mac zip"), with `callback?code=` URLs. Run `51054356521` repeats it with the Better Auth form `auth/callback#token=`: Windows and AppImage B pass, and the fragment arrives intact. On macOS the real sign-in in [auth.md](auth.md) covered the fragment form.
- Better Auth and Google login are covered in [auth.md](auth.md).

## Results

| OS | App running | Cold start | How the URL arrives |
|---|---|---|---|
| macOS (zip, ad-hoc signed) | PASS | PASS | `open-url` event, also on cold start (the listener must be attached before `ready`) |
| Windows (NSIS one-click, per user) | PASS | PASS | Running: `second-instance` argv. Cold: `process.argv` |
| Linux AppImage A: `setAsDefaultProtocolClient` only | FAIL | FAIL | No handler: the call returns `false` and `xdg-mime` has no default |
| Linux AppImage B: the app writes its own `.desktop` file | PASS | PASS | Running: `second-instance` argv. Cold: `process.argv` |

## Findings for the real implementation

1. **Parse the callback as a URL.** Windows rewrites `promptstudio-spike://callback?code=x` to `promptstudio-spike://callback/?code=x` (the fragment form `auth/callback#token=x` arrived unchanged), and Chromium adds flags such as `--allow-file-access-from-files` to the forwarded argv. Find the argument that starts with the scheme, parse it with `new URL`, and read `searchParams`.
2. **macOS needs the scheme in Info.plist.** electron-builder `protocols` writes it, and `setAsDefaultProtocolClient` then returns `true`. Windows registers fine either way.
3. **Linux AppImage needs a self-written handler.** On first run, the app writes `~/.local/share/applications/<app>.desktop` with `Exec=<$APPIMAGE> %u` and `MimeType=x-scheme-handler/<scheme>;`, then runs `xdg-mime default` and `update-desktop-database`. The Exec path must change when the AppImage file moves or is renamed (each update renames it), so the app rewrites the file at every start.
4. **Do not quote the Exec path unless it must be quoted.** `xdg-open` from xdg-utils 1.1.3 (Ubuntu 22.04), in generic mode, turns `Exec="/path/App.AppImage" %u` into an empty command (`xdg-open: 811: : Permission denied`). An unquoted path works. Paths with spaces still need quotes and remain untested in generic mode. Desktop environments that use `gio` or `kde-open` follow the spec and should cope, but that was not tested here.
5. **`.deb` is untested.** Its installed `.desktop` file carries the `MimeType` from electron-builder `protocols`, so it is expected to work without step 3.
6. **The existing single-instance lock fits.** `desktop/main.ts` already takes the lock and handles `second-instance`. The callback is one more case beside the `promptStudioRequest` payload.
7. **Manual code entry stays as the fallback** for setups where none of this works, such as a sandboxed browser or an unknown desktop environment.

## CI notes

- electron-builder must build from a copy outside the workspace. Otherwise it bundles the root `node_modules` (8,900 files) into the spike app.
- Without a desktop environment, `xdg-open` runs the handler in the foreground and blocks. The test script detaches it and caps it at 30 s.
- Killing the AppImage's FUSE runtime makes bash report "Bus error (core dumped)" for it. That comes from the test's shutdown, not from the app.
- `macos-15` runners sometimes waited more than 15 minutes for a machine. Two runs cancelled before macOS started.
