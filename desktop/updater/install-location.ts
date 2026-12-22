// Check whether a desktop installation can update itself. Pure Node, no Electron.
import path from "node:path/posix";
import type { Locale } from "../../src/core/locale.ts";
import { bilingual, formatBilingual, type BilingualText } from "./messages.ts";

export type LocationCheck = { ok: true; bundlePath: string } | { ok: false; reason: string };
export type LocationCheckDetail = { ok: true; bundlePath: string } | { ok: false; text: BilingualText };

const BUNDLE_NOT_FOUND = bilingual(
  "Bundle aplikasi tidak ditemukan. Perbarui secara manual dari situs Character Prompt Studio.",
  "App bundle not found. Update manually from the Character Prompt Studio website.",
);
const MOVE_FROM_DMG = bilingual(
  "Pindahkan aplikasi dari disk image ke folder Applications untuk memperbarui.",
  "Move the app from the disk image to the Applications folder to update.",
);
const MOVE_TRANSLOCATED = bilingual(
  "Pindahkan aplikasi ke folder Applications dan buka kembali untuk memperbarui.",
  "Move the app to the Applications folder and reopen it to update.",
);
const FOLDER_NOT_WRITABLE = bilingual(
  "Folder aplikasi tidak dapat ditulis. Perbarui secara manual dari situs Character Prompt Studio.",
  "App folder is not writable. Update manually from the Character Prompt Studio website.",
);

export function checkMacBundleLocationDetail(
  exePath: string,
  opts: { isWritable: (dir: string) => boolean },
): LocationCheckDetail {
  const normalizedPath = path.normalize(exePath);
  const bundlePath = path.dirname(path.dirname(path.dirname(normalizedPath)));
  if (
    !path.isAbsolute(exePath) ||
    !bundlePath.endsWith(".app") ||
    path.basename(path.dirname(normalizedPath)) !== "MacOS" ||
    path.basename(path.dirname(path.dirname(normalizedPath))) !== "Contents"
  ) {
    return { ok: false, text: BUNDLE_NOT_FOUND };
  }
  if (bundlePath.startsWith("/Volumes/")) return { ok: false, text: MOVE_FROM_DMG };
  if (`${bundlePath}/`.includes("/AppTranslocation/")) return { ok: false, text: MOVE_TRANSLOCATED };
  if (!opts.isWritable(path.dirname(bundlePath))) return { ok: false, text: FOLDER_NOT_WRITABLE };
  return { ok: true, bundlePath };
}

export function checkMacBundleLocation(
  exePath: string,
  opts: { isWritable: (dir: string) => boolean; locale?: Locale },
): LocationCheck {
  const result = checkMacBundleLocationDetail(exePath, opts);
  return result.ok ? result : { ok: false, reason: formatBilingual(result.text, opts.locale) };
}

export function linuxUpdateKind(env: { APPIMAGE?: string | undefined }): "appimage" | "manual" {
  return typeof env.APPIMAGE === "string" && env.APPIMAGE.length > 0 ? "appimage" : "manual";
}
