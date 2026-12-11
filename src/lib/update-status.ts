import type { UpdateStatus } from "../../desktop/ipc.ts";

export type { UpdateState, UpdateStatus } from "../../desktop/ipc.ts";
export { RELEASES_PAGE } from "../../desktop/ipc.ts";

export interface UpdateSummary {
  /** Short label for the status pill. */
  label: string;
  tone: "neutral" | "muted" | "error";
  busy: boolean;
  /** One sentence under the pill. */
  detail: string;
}

const checkedFormat = new Intl.DateTimeFormat("id-ID", { dateStyle: "medium", timeStyle: "short" });

export function formatChecked(iso: string | null): string {
  if (!iso) return "Belum pernah dicek.";
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? "Belum pernah dicek." : `Terakhir dicek ${checkedFormat.format(date)}.`;
}

/** Indonesian label and sentence for each updater state (Pengaturan › Pembaruan). */
export function describeUpdate(status: UpdateStatus): UpdateSummary {
  switch (status.state) {
    case "unsupported":
      return { label: "Tidak tersedia", tone: "muted", busy: false, detail: status.reason };
    case "idle":
      return { label: "Versi terbaru", tone: "neutral", busy: false, detail: formatChecked(status.lastChecked) };
    case "checking":
      return { label: "Memeriksa", tone: "muted", busy: true, detail: "Mencari versi baru di GitHub…" };
    case "downloading":
      return {
        label: `Mengunduh ${status.percent}%`,
        tone: "muted",
        busy: true,
        detail: `Versi ${status.version} sedang diunduh dan diverifikasi.`,
      };
    case "ready":
      return {
        label: "Siap dipasang",
        tone: "neutral",
        busy: false,
        detail: `Versi ${status.version} sudah diunduh dan tanda tangannya cocok. App akan dimulai ulang saat dipasang.`,
      };
    case "manual":
      return { label: "Unduh manual", tone: "muted", busy: false, detail: status.reason };
    case "error":
      return { label: "Gagal", tone: "error", busy: false, detail: `${status.message} ${formatChecked(status.lastChecked)}` };
  }
}

/** A check can start only when nothing is in progress or waiting to be installed. */
export function canCheck(status: UpdateStatus): boolean {
  return status.state === "idle" || status.state === "error" || status.state === "manual";
}
