import { intlLocale, translate, type Locale } from "../core/locale.ts";
import type { UpdateStatus } from "../../desktop/ipc.ts";

export type { UpdateState, UpdateStatus } from "../../desktop/ipc.ts";

export interface UpdateSummary {
  /** Short label for the status pill. */
  label: string;
  tone: "neutral" | "muted" | "error";
  busy: boolean;
  /** One sentence under the pill. */
  detail: string;
}

export function formatChecked(iso: string | null, locale: Locale = "id"): string {
  const date = iso ? new Date(iso) : undefined;
  if (!date || Number.isNaN(date.getTime())) {
    return translate(locale, "Belum pernah dicek.", "No update check yet.");
  }
  const formatted = new Intl.DateTimeFormat(intlLocale(locale), { dateStyle: "medium", timeStyle: "short" }).format(date);
  return translate(locale, `Terakhir dicek ${formatted}.`, `Last checked ${formatted}.`);
}

export function describeUpdate(status: UpdateStatus, locale: Locale = "id"): UpdateSummary {
  const t = (id: string, en: string) => translate(locale, id, en);
  switch (status.state) {
    case "unsupported":
      return { label: t("Tidak tersedia", "Unavailable"), tone: "muted", busy: false, detail: status.reason };
    case "idle":
      return { label: t("Versi terbaru", "Up to date"), tone: "neutral", busy: false, detail: formatChecked(status.lastChecked, locale) };
    case "checking":
      return { label: t("Memeriksa", "Checking"), tone: "muted", busy: true, detail: t("Mencari versi baru…", "Looking for a new version…") };
    case "downloading": {
      const percent = new Intl.NumberFormat(intlLocale(locale), { style: "percent" }).format(status.percent / 100);
      return {
        label: t(`Mengunduh ${percent}`, `Downloading ${percent}`),
        tone: "muted",
        busy: true,
        detail: t(`Versi ${status.version} sedang diunduh dan diverifikasi.`, `Downloading and verifying version ${status.version}.`),
      };
    }
    case "ready":
      return {
        label: t("Siap dipasang", "Ready to install"),
        tone: "neutral",
        busy: false,
        detail: t(`Versi ${status.version} sudah diunduh dan tanda tangannya cocok. App akan dimulai ulang saat dipasang.`, `Version ${status.version} was downloaded and verified. The app will restart to install it.`),
      };
    case "manual":
      return { label: t("Unduh manual", "Manual download"), tone: "muted", busy: false, detail: status.reason };
    case "error":
      return { label: t("Gagal", "Failed"), tone: "error", busy: false, detail: `${status.message} ${formatChecked(status.lastChecked, locale)}` };
  }
}

/** A check can start only when nothing is in progress or waiting to be installed. */
export function canCheck(status: UpdateStatus): boolean {
  return status.state === "idle" || status.state === "error" || status.state === "manual";
}

/**
 * Release notes as plain text for the app: Markdown links keep only their text, bare URLs and
 * lines left empty by them (such as "Full Changelog: <url>") are dropped, so nothing in the app
 * points at where releases are hosted.
 */
export function releaseNotesText(markdown: string): string {
  return markdown
    .replace(/!\[[^\]]*\]\([^)]*\)/g, "")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/<?https?:\/\/[^\s>)]+>?/g, "")
    .split("\n")
    .filter((line) => !/^\s*(\*\*)?full changelog(\*\*)?\s*:?\s*$/i.test(line))
    .map((line) => line.trimEnd())
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}
