export interface LicensePackage {
  name: string;
  version: string;
  license: string;
  homepage?: string;
  text?: string;
}

export interface LicenseData {
  packages: LicensePackage[];
  texts: Record<string, string>;
  ffmpeg: { version: string; url: string; zlibVersion: string; zlibUrl: string; buildRev: string } | null;
}

/** public/licenses.json, written by scripts/generate-licenses.ts at build time. */
export async function loadLicenses(): Promise<LicenseData> {
  const res = await fetch("/licenses.json");
  if (!res.ok) throw new Error("Daftar lisensi belum dibuat. Jalankan `pnpm licenses:generate`.");
  return (await res.json()) as LicenseData;
}
