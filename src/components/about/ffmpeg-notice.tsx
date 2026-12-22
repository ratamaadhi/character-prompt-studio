import { useEffect, useState } from "react";
import { getDesktopApi } from "@/lib/desktop";
import { useLocale } from "@/lib/locale";
import buildCommon from "../../../scripts/ffmpeg-build-common.sh?raw";
import buildMacos from "../../../scripts/build-ffmpeg-macos.sh?raw";
import buildPortable from "../../../scripts/build-ffmpeg-portable.sh?raw";
import sourceEnv from "../../../scripts/ffmpeg-source.env?raw";
import { loadLicenses, type LicenseData } from "./licenses";

// The scripts that build the bundled FFmpeg, shipped in the app so the LGPL's "scripts used to
// control compilation and installation" stay available without pointing anywhere (D30).
const BUILD_SCRIPTS = [
  { name: "ffmpeg-source.env", text: sourceEnv },
  { name: "ffmpeg-build-common.sh", text: buildCommon },
  { name: "build-ffmpeg-macos.sh", text: buildMacos },
  { name: "build-ffmpeg-portable.sh", text: buildPortable },
];

// Configure line shared by every target (scripts/ffmpeg-build-common.sh); the full per-platform
// lines are in the build scripts shown below.
const CONFIGURE_PREFIX =
  "--disable-gpl --disable-nonfree --disable-version3 --disable-autodetect --disable-doc --disable-debug " +
  "--disable-ffplay --disable-network --enable-static --disable-shared --enable-zlib --disable-everything ";

function ExternalLink({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <a href={href} target="_blank" rel="noreferrer" className="font-semibold text-foreground underline underline-offset-4">
      {children}
    </a>
  );
}

/** The attribution desktop/resources/ffmpeg/README.md requires for the bundled FFmpeg (LGPL). */
export function FfmpegNotice() {
  const { t } = useLocale();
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
  const configure = CONFIGURE_PREFIX + t("(+ daftar decoder, parser, demuxer, filter minimal)", "(+ minimal list of decoders, parsers, demuxers, filters)");

  return (
    <section aria-labelledby="ffmpeg-heading" className="flex flex-col gap-3">
      <h2 id="ffmpeg-heading" className="text-[15px] font-bold">FFmpeg</h2>
      <div className="rounded-[18px] bg-card p-2">
        <div className="flex flex-col gap-3 rounded-[14px] bg-frame p-3.5 text-sm text-pretty">
          <p>
            {t("Aplikasi ini memakai", "This app uses")}{" "}
            <ExternalLink href="https://ffmpeg.org">FFmpeg</ExternalLink>{" "}
            {t(
              "yang dilisensikan di bawah LGPL (v2.1 atau yang lebih baru). Aplikasi ini bukan produk FFmpeg dan tidak berafiliasi dengannya.",
              "licensed under the LGPL (v2.1 or later). This app is not an FFmpeg product and is not affiliated with it.",
            )}
          </p>
          {ffmpeg && (
            <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-2">
              <Row
                label={t("Versi FFmpeg", "FFmpeg version")}
                value={t(`${ffmpeg.version} (build ${ffmpeg.buildRev}, tanpa modifikasi)`, `${ffmpeg.version} (build ${ffmpeg.buildRev}, unmodified)`)}
              />
              <Row
                label={t("Pustaka tambahan", "Additional libraries")}
                value={t(`zlib ${ffmpeg.zlibVersion} (build Linux dan Windows)`, `zlib ${ffmpeg.zlibVersion} (Linux and Windows builds)`)}
              />
            </dl>
          )}
          <div>
            <p className="text-xs font-bold">{t("Kode sumber", "Source code")}</p>
            <ul className="mt-1 list-disc pl-5 text-muted-foreground">
              {ffmpeg && (
                <>
                  <li><ExternalLink href={ffmpeg.url}>FFmpeg {ffmpeg.version}</ExternalLink></li>
                  <li><ExternalLink href={ffmpeg.zlibUrl}>zlib {ffmpeg.zlibVersion}</ExternalLink></li>
                </>
              )}
              <li>
                {t("Skrip build dan baris", "Build scripts and exact")} <span className="font-mono">configure</span>{" "}
                {t("persisnya ada di bawah.", "line are below.")}
              </li>
            </ul>
          </div>
          <div>
            <p className="text-xs font-bold">{t("Konfigurasi build (ringkas)", "Build configuration (summary)")}</p>
            <code className="mt-1 block rounded-[8px] bg-card px-2.5 py-1.5 font-mono text-xs break-words text-muted-foreground">
              {configure}
            </code>
          </div>
          <p className="text-muted-foreground">
            {t("Anda boleh memakai build FFmpeg sendiri: arahkan variabel lingkungan", "You may use your own FFmpeg build: point the")}{" "}
            <span className="font-mono text-foreground">PROMPT_STUDIO_FFMPEG_DIR</span>{" "}
            {t("ke folder berisi", "environment variable to a folder containing")}{" "}
            <span className="font-mono text-foreground">ffmpeg</span> {t("dan", "and")}{" "}
            <span className="font-mono text-foreground">ffprobe</span>
            {bundled
              ? t(
                  ". Aplikasi desktop menyertakan keduanya sebagai berkas terpisah di folder resources/ffmpeg.",
                  ". The desktop app bundles both as separate files in the resources/ffmpeg folder.",
                )
              : t(". Mode web memakai ffmpeg dari PATH.", ". Web mode uses ffmpeg from PATH.")}
          </p>
          {BUILD_SCRIPTS.map((script) => (
            <CodeDetails key={script.name} summary={t(`Skrip build: ${script.name}`, `Build script: ${script.name}`)} text={script.text} />
          ))}
          {licenseText && <CodeDetails summary={t("Teks lisensi yang menyertai binary", "License text bundled with the binary")} text={licenseText} />}
        </div>
      </div>
    </section>
  );
}

function CodeDetails({ summary, text }: { summary: string; text: string }) {
  return (
    <details className="rounded-[10px] bg-card p-3">
      <summary className="cursor-pointer text-xs font-bold">{summary}</summary>
      <pre className="mt-2 max-h-80 overflow-auto font-mono text-[11px] leading-relaxed whitespace-pre-wrap text-muted-foreground">{text}</pre>
    </details>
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
