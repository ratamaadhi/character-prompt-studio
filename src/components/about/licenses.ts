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

export class LicensesUnavailableError extends Error {
  constructor() {
    super("Daftar lisensi belum dibuat. Jalankan `pnpm licenses:generate`.");
    this.name = "LicensesUnavailableError";
  }
}

/** public/licenses.json, written by scripts/generate-licenses.ts at build time. */
export async function loadLicenses(): Promise<LicenseData> {
  const res = await fetch("/licenses.json");
  if (!res.ok) throw new LicensesUnavailableError();
  return (await res.json()) as LicenseData;
}
