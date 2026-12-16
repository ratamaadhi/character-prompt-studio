import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { ArrowLeftIcon, FolderOpenIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { FfmpegNotice } from "@/components/about/ffmpeg-notice";
import { PackageLicenses } from "@/components/about/package-licenses";
import { getDesktopApi, type DesktopInfo } from "@/lib/desktop";
import { useLocale } from "@/lib/locale";
import { getAboutInfo } from "@/server/api";

export const Route = createFileRoute("/about")({
  component: AboutPage,
});

function AboutPage() {
  const { t } = useLocale();
  const [desktop, setDesktop] = useState<DesktopInfo | null>(null);
  const [isDesktop, setIsDesktop] = useState(false);
  const [server, setServer] = useState<{ dataDir: string; nodeVersion: string } | null>(null);
  const [opened, setOpened] = useState<"idle" | "failed">("idle");

  // The bridge only exists in the browser inside Electron, so detect it after mount.
  useEffect(() => {
    const api = getDesktopApi();
    setIsDesktop(Boolean(api));
    void api?.getInfo().then(setDesktop, () => undefined);
    void getAboutInfo().then(setServer, () => undefined);
  }, []);

  const rows: [string, string, string | undefined][] = [
    ["version", t("Versi", "Version"), __APP_VERSION__],
    ["mode", t("Mode", "Mode"), isDesktop ? t("Aplikasi desktop", "Desktop app") : t("Web (lokal)", "Web (local)")],
    ["system", t("Sistem", "System"), desktop ? `${desktop.platform} ${desktop.arch}` : undefined],
    ["electron", "Electron", desktop?.electron],
    ["chromium", "Chromium", desktop?.chromium],
    ["node", "Node.js", desktop?.node ?? server?.nodeVersion],
    ["dataDir", t("Folder data", "Data folder"), desktop?.dataDir ?? server?.dataDir],
    ["logDir", t("Folder log", "Log folder"), desktop?.logDir],
  ];

  return (
    <main className="mx-auto flex w-full max-w-5xl flex-col gap-8 px-4 pt-4 pb-12 lg:px-6">
      <header className="flex flex-col items-start gap-2">
        <Button asChild variant="ghost" size="sm" className="-ml-2 text-muted-foreground">
          <Link to="/settings">
            <ArrowLeftIcon /> {t("Pengaturan", "Settings")}
          </Link>
        </Button>
        <div>
          <h1 className="text-lg font-bold tracking-tight">
            {t("Tentang Character Prompt Studio", "About Character Prompt Studio")}
          </h1>
          <p className="mt-0.5 text-sm text-muted-foreground">
            {t(
              "Versi, lokasi data, dan lisensi perangkat lunak pihak ketiga yang dibawa app ini.",
              "Version, data location, and third-party software licenses included with this app.",
            )}
          </p>
        </div>
      </header>

      <section aria-labelledby="app-heading" className="flex flex-col gap-3">
        <h2 id="app-heading" className="text-[15px] font-bold">{t("Aplikasi", "Application")}</h2>
        <div className="rounded-[18px] bg-card p-2">
          <dl className="grid gap-x-6 gap-y-3 rounded-[14px] bg-frame p-3.5 sm:grid-cols-2">
            {rows
              .filter(([, , value]) => value)
              .map(([key, label, value]) => (
                <div key={key} className="min-w-0">
                  <dt className="text-xs font-bold">{label}</dt>
                  <dd className="mt-0.5 break-all font-mono text-xs text-muted-foreground">{value}</dd>
                </div>
              ))}
          </dl>
          {isDesktop && (
            <div className="flex flex-wrap items-center gap-3 px-2.5 pt-3 pb-2">
              <Button
                variant="secondary"
                onClick={() => {
                  setOpened("idle");
                  void getDesktopApi()
                    ?.openLogFolder()
                    .then((ok) => !ok && setOpened("failed"), () => setOpened("failed"));
                }}
              >
                <FolderOpenIcon /> {t("Buka folder log", "Open log folder")}
              </Button>
              <p className="max-w-[60ch] text-xs text-muted-foreground">
                {t(
                  "Log mencatat versi, error, dan status server. Kunci API, isi prompt, dan isi file tidak pernah dicatat. Lampirkan",
                  "Logs record version, errors, and server status. API keys, prompt contents, and file contents are never logged. Attach",
                )}{" "}
                <span className="font-mono">main.log</span>{" "}
                {t("saat melaporkan bug.", "when reporting a bug.")}
              </p>
              {opened === "failed" && (
                <p role="alert" className="text-xs text-destructive">
                  {t("Folder log belum bisa dibuka.", "Could not open log folder.")}
                </p>
              )}
            </div>
          )}
        </div>
      </section>

      <FfmpegNotice />
      <YtdlpNotice />
      <ElectronNotice show={isDesktop} />
      <PackageLicenses />
    </main>
  );
}

function YtdlpNotice() {
  const { t } = useLocale();
  return (
    <section aria-labelledby="ytdlp-heading" className="flex flex-col gap-3">
      <h2 id="ytdlp-heading" className="text-[15px] font-bold">yt-dlp</h2>
      <div className="rounded-[18px] bg-card p-2">
        <p className="max-w-[72ch] rounded-[14px] bg-frame p-3.5 text-sm text-pretty text-muted-foreground">
          {t("Impor dari URL memakai", "Import from URL uses")}{" "}
          <a href="https://github.com/yt-dlp/yt-dlp" target="_blank" rel="noreferrer" className="font-semibold text-foreground underline underline-offset-4">yt-dlp</a>{" "}
          {t(
            "(Unlicense). Aplikasi tidak menyertakannya: yt-dlp diunduh langsung dari rilis resmi proyeknya atas persetujuan Anda, lalu diverifikasi dengan tanda tangan GPG dan checksum SHA-256. Mode web memakai yt-dlp dari PATH bila ada.",
            "(Unlicense). The app does not bundle it: yt-dlp is downloaded directly from the project's official releases with your consent, then verified with its GPG signature and SHA-256 checksum. Web mode uses yt-dlp from PATH if available.",
          )}
        </p>
      </div>
    </section>
  );
}

function ElectronNotice({ show }: { show: boolean }) {
  const { t } = useLocale();
  if (!show) return null;
  return (
    <section aria-labelledby="electron-heading" className="flex flex-col gap-3">
      <h2 id="electron-heading" className="text-[15px] font-bold">{t("Electron dan Chromium", "Electron and Chromium")}</h2>
      <div className="rounded-[18px] bg-card p-2">
        <p className="max-w-[72ch] rounded-[14px] bg-frame p-3.5 text-sm text-pretty text-muted-foreground">
          {t(
            "Aplikasi desktop ini dibangun di atas Electron (MIT) dan Chromium beserta banyak komponen open source lain. Teks lisensi lengkapnya ada di folder aplikasi:",
            "This desktop app is built on Electron (MIT) and Chromium along with many other open source components. Full license texts are in the application folder:",
          )}{" "}
          <span className="font-mono text-foreground">LICENSE.electron.txt</span> {t("dan", "and")}{" "}
          <span className="font-mono text-foreground">LICENSES.chromium.html</span>.
        </p>
      </div>
    </section>
  );
}
