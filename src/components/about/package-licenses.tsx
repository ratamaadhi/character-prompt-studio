import { useEffect, useMemo, useState } from "react";
import { loadLicenses, type LicenseData } from "./licenses";

/** Packages whose licence asks for more than attribution; point at where the source lives. */
const COPYLEFT = /\bL?GPL\b|LGPL|MPL|EPL/i;

export function PackageLicenses() {
  const [data, setData] = useState<LicenseData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState("");

  useEffect(() => {
    void loadLicenses().then(setData, (e: unknown) => setError(e instanceof Error ? e.message : "Gagal memuat daftar lisensi."));
  }, []);

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (data?.packages ?? []).filter((p) => !q || p.name.toLowerCase().includes(q) || p.license.toLowerCase().includes(q));
  }, [data, query]);

  return (
    <section aria-labelledby="packages-heading" className="flex flex-col gap-3">
      <div className="flex flex-col items-start gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h2 id="packages-heading" className="text-[15px] font-bold">Paket npm</h2>
          <p className="mt-0.5 max-w-[68ch] text-sm text-pretty text-muted-foreground">
            Paket open source yang ikut dikemas di dalam app{data ? ` (${data.packages.length})` : ""}. Daftar dibuat otomatis saat build.
          </p>
        </div>
        {data && (
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            aria-label="Cari paket atau lisensi"
            placeholder="Cari paket atau lisensi…"
            className="h-9 w-full rounded-full bg-chip px-4 text-sm outline-none placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring sm:w-64"
          />
        )}
      </div>

      <div className="rounded-[18px] bg-card p-2">
        {error && <p role="alert" className="p-3 text-sm text-destructive">{error}</p>}
        {!data && !error && <p role="status" className="p-3 text-sm text-muted-foreground">Memuat daftar lisensi…</p>}
        {data && (
          <ul className="flex flex-col">
            {shown.map((p) => (
              <li key={`${p.name}@${p.version}`} className="rounded-[12px] px-3 py-1.5 hover:bg-frame">
                <details>
                  <summary className="flex cursor-pointer flex-wrap items-baseline gap-x-3 gap-y-0.5 text-sm">
                    <span className="font-semibold">{p.name}</span>
                    <span className="text-xs text-muted-foreground tabular-nums">{p.version}</span>
                    <span className="ml-auto rounded-full bg-chip px-2.5 py-0.5 text-[11px] font-bold">{p.license}</span>
                  </summary>
                  <div className="mt-2 flex flex-col gap-2 pb-2">
                    {p.homepage && (
                      <a href={p.homepage} target="_blank" rel="noreferrer" className="w-fit text-xs underline underline-offset-4">
                        {p.homepage}
                      </a>
                    )}
                    {COPYLEFT.test(p.license) && (
                      <p className="text-xs text-muted-foreground">
                        Berlisensi {p.license}: kode sumbernya tersedia di tautan proyek di atas atau di registri npm.
                      </p>
                    )}
                    {p.text ? (
                      <pre className="max-h-64 overflow-auto rounded-[8px] bg-frame p-3 font-mono text-[11px] leading-relaxed whitespace-pre-wrap text-muted-foreground">
                        {data.texts[p.text]}
                      </pre>
                    ) : (
                      <p className="text-xs text-muted-foreground">Paket ini tidak menyertakan berkas lisensi; lihat tautan proyek.</p>
                    )}
                  </div>
                </details>
              </li>
            ))}
            {shown.length === 0 && <li className="p-3 text-sm text-muted-foreground">Tidak ada paket yang cocok.</li>}
          </ul>
        )}
      </div>
    </section>
  );
}
