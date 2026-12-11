// Check whether a desktop installation can update itself. Pure Node, no Electron.
import path from "node:path/posix";

export type LocationCheck = { ok: true; bundlePath: string } | { ok: false; reason: string };
export function checkMacBundleLocation(exePath: string, opts: { isWritable: (dir: string) => boolean }): LocationCheck {
  const normalizedPath = path.normalize(exePath);
  const bundlePath = path.dirname(path.dirname(path.dirname(normalizedPath)));
  if (!path.isAbsolute(exePath) || !bundlePath.endsWith(".app") || path.basename(path.dirname(normalizedPath)) !== "MacOS" || path.basename(path.dirname(path.dirname(normalizedPath))) !== "Contents") return { ok: false, reason: "Bundle aplikasi tidak ditemukan. Perbarui secara manual dari halaman rilis." };
  if (bundlePath.startsWith("/Volumes/")) return { ok: false, reason: "Pindahkan aplikasi dari disk image ke folder Applications untuk memperbarui." };
  if (`${bundlePath}/`.includes("/AppTranslocation/")) return { ok: false, reason: "Pindahkan aplikasi ke folder Applications dan buka kembali untuk memperbarui." };
  if (!opts.isWritable(path.dirname(bundlePath))) return { ok: false, reason: "Folder aplikasi tidak dapat ditulis. Perbarui secara manual dari halaman rilis." };
  return { ok: true, bundlePath };
}
export function linuxUpdateKind(env: { APPIMAGE?: string | undefined }): "appimage" | "manual" {
  return typeof env.APPIMAGE === "string" && env.APPIMAGE.length > 0 ? "appimage" : "manual";
}
