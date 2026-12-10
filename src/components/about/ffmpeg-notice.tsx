import { useEffect, useState } from "react";
import { getDesktopApi } from "@/lib/desktop";
import { loadLicenses, type LicenseData } from "./licenses";

const REPO_SCRIPTS = "https://github.com/ratamaadhi/character-prompt-studio/tree/main/scripts";

// Configure line shared by every target (scripts/ffmpeg-build-common.sh); the full per-platform
// lines are in the repository scripts linked below.
const CONFIGURE =
  "--disable-gpl --disable-nonfree --disable-version3 --disable-autodetect --disable-doc --disable-debug " +
  "--disable-ffplay --disable-network --enable-static --disable-shared --enable-zlib --disable-everything " +
  "(+ daftar decoder, parser, demuxer, filter minimal)";

function ExternalLink({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <a href={href} target="_blank" rel="noreferrer" className="font-semibold text-foreground underline underline-offset-4">
      {children}
    </a>
  );
}

/** The attribution desktop/resources/ffmpeg/README.md requires for the bundled FFmpeg (LGPL). */
export function FfmpegNotice() {
  const [data, setData] = useState<LicenseData | null>(null);
  const [licenseText, setLicenseText] = useState<string | null>(null);
  const [bundled, setBundled] = useState(false);

  useEffect(() => {
    void loadLicenses().then(setData, () => undefined);
    const api = getDesktopApi();
    setBundled(Boolean(api));
    void api?.getFfmpegLicense().then(setLicenseText, () => undefined);
  }, []);

  const ffmpeg = data?.ffmpeg;
  return (
    <section aria-labelledby="ffmpeg-heading" className="flex flex-col gap-3">
      <h2 id="ffmpeg-heading" className="text-[15px] font-bold">FFmpeg</h2>
      <div className="rounded-[18px] bg-card p-2">
        <div className="flex flex-col gap-3 rounded-[14px] bg-frame p-3.5 text-sm text-pretty">
          <p>
            Aplikasi ini memakai <ExternalLink href="https://ffmpeg.org">FFmpeg</ExternalLink> yang dilisensikan di
            bawah LGPL (v2.1 atau yang lebih baru). Aplikasi ini bukan produk FFmpeg dan tidak berafiliasi dengannya.
          </p>
          {ffmpeg && (
            <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-2">
              <Row label="Versi FFmpeg" value={`${ffmpeg.version} (build ${ffmpeg.buildRev}, tanpa modifikasi)`} />
              <Row label="Pustaka tambahan" value={`zlib ${ffmpeg.zlibVersion} (build Linux dan Windows)`} />
            </dl>
          )}
          <div>
            <p className="text-xs font-bold">Kode sumber</p>
            <ul className="mt-1 list-disc pl-5 text-muted-foreground">
              {ffmpeg && (
                <>
                  <li><ExternalLink href={ffmpeg.url}>FFmpeg {ffmpeg.version}</ExternalLink></li>
                  <li><ExternalLink href={ffmpeg.zlibUrl}>zlib {ffmpeg.zlibVersion}</ExternalLink></li>
                </>
              )}
              <li>
                Skrip build dan baris <span className="font-mono">configure</span> persisnya:{" "}
                <ExternalLink href={REPO_SCRIPTS}>folder scripts/ di repositori</ExternalLink>
              </li>
            </ul>
          </div>
          <div>
            <p className="text-xs font-bold">Konfigurasi build (ringkas)</p>
            <code className="mt-1 block rounded-[8px] bg-card px-2.5 py-1.5 font-mono text-xs break-words text-muted-foreground">
              {CONFIGURE}
            </code>
          </div>
          <p className="text-muted-foreground">
            Anda boleh memakai build FFmpeg sendiri: arahkan variabel lingkungan{" "}
            <span className="font-mono text-foreground">PROMPT_STUDIO_FFMPEG_DIR</span> ke folder berisi{" "}
            <span className="font-mono text-foreground">ffmpeg</span> dan{" "}
            <span className="font-mono text-foreground">ffprobe</span>
            {bundled ? ". Aplikasi desktop menyertakan keduanya sebagai berkas terpisah di folder resources/ffmpeg." : ". Mode web memakai ffmpeg dari PATH."}
          </p>
          {licenseText && (
            <details className="rounded-[10px] bg-card p-3">
              <summary className="cursor-pointer text-xs font-bold">Teks lisensi yang menyertai binary</summary>
              <pre className="mt-2 max-h-80 overflow-auto font-mono text-[11px] leading-relaxed whitespace-pre-wrap text-muted-foreground">
                {licenseText}
              </pre>
            </details>
          )}
        </div>
      </div>
    </section>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs font-bold">{label}</dt>
      <dd className="mt-0.5 text-xs text-muted-foreground">{value}</dd>
    </div>
  );
}
