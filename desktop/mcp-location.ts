// Where an agent can start the MCP server of this installation. Pure Node, no Electron.
import { posix, win32 } from "node:path";
import { resolveLocale, translate, type Locale } from "../src/core/locale.ts";
import type { McpLocation } from "./ipc.ts";

export function mcpLocation(opts: {
  platform: string;
  execPath: string;
  appPath: string;
  env: { APPIMAGE?: string | undefined };
  isWritable: (dir: string) => boolean;
  locale?: Locale;
}): McpLocation {
  const { platform, execPath, appPath, env, isWritable } = opts;
  const locale = resolveLocale(opts.locale);
  const t = (indonesian: string, english: string) => translate(locale, indonesian, english);
  if (platform === "linux" && env.APPIMAGE) {
    return {
      ok: false,
      reason: t(
        "AppImage berjalan dari folder sementara yang berubah setiap dibuka. Pakai paket .deb, atau ekstrak AppImage ke folder tetap seperti di panduan.",
        "AppImage runs from a temporary folder that changes on every launch. Use the .deb package, or extract the AppImage to a permanent folder as shown in the guide.",
      ),
    };
  }
  // A mounted disk image is read-only and goes away on eject; an external drive is writable and stays.
  const diskImage = execPath.startsWith("/Volumes/") && !isWritable(posix.dirname(appPath));
  if (platform === "darwin" && (diskImage || execPath.includes("/AppTranslocation/"))) {
    return {
      ok: false,
      reason: t(
        "Pindahkan aplikasi ke folder Applications, lalu buka lagi. Lokasi sekarang hanya sementara.",
        "Move the app to the Applications folder, then reopen it. The current location is temporary.",
      ),
    };
  }
  const path = platform === "win32" ? win32 : posix;
  return { ok: true, platform, command: execPath, entry: path.join(appPath, "dist-desktop", "mcp.mjs") };
}
