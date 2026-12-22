import { intlLocale, translate, type Locale } from "../core/locale.ts";
import type { AccountError, Gate } from "../../desktop/ipc.ts";

export type { AccountError, AccountState, DeviceList, DeviceView, Gate } from "../../desktop/ipc.ts";

export function formatDay(iso: string, locale: Locale): string {
  return new Intl.DateTimeFormat(intlLocale(locale), { dateStyle: "medium", timeStyle: "short" }).format(new Date(iso));
}

/** Pill label and one sentence for the Account page (D29). */
export function describeGate(gate: Gate, locale: Locale): { label: string; tone: "neutral" | "muted" | "error"; detail: string } {
  const t = (id: string, en: string) => translate(locale, id, en);
  switch (gate.state) {
    case "purchased":
      return { label: t("Dibeli", "Purchased"), tone: "neutral", detail: t("Semua fitur aktif, dengan update sampai sebelum versi 2.0.", "Every feature is on, with updates until before version 2.0.") };
    case "trial": {
      const end = formatDay(gate.trialEndsAt, locale);
      return { label: t("Trial", "Trial"), tone: "neutral", detail: t(`Trial dengan fitur penuh sampai ${end}.`, `Full-feature trial until ${end}.`) };
    }
    case "read_only": {
      const end = formatDay(gate.trialEndsAt, locale);
      return {
        label: t("Baca saja", "Read only"),
        tone: "error",
        detail: t(
          `Trial berakhir ${end}. Riwayat dan Galeri tetap bisa dibuka dan disalin; job baru dan Generate dikunci.`,
          `The trial ended ${end}. History and Gallery stay open for viewing and copying; new jobs and Generate are locked.`,
        ),
      };
    }
    case "signed_out":
      return { label: t("Belum masuk", "Signed out"), tone: "muted", detail: t("Masuk dengan akun Google untuk memakai app.", "Sign in with Google to use the app.") };
  }
}

export function accountErrorText(error: AccountError, locale: Locale): string {
  const t = (id: string, en: string) => translate(locale, id, en);
  switch (error) {
    case "offline":
      return t("Server akun tidak terjangkau. Status di perangkat ini tetap dipakai sampai bisa dicek lagi.", "The account server cannot be reached. This device keeps its current status until it can check again.");
    case "server":
      return t("Server akun sedang bermasalah. Coba lagi nanti.", "The account server has a problem. Try again later.");
    case "session_expired":
      return t("Sesi masuk sudah berakhir. Masuk lagi untuk memperbarui status.", "Your sign-in has ended. Sign in again to update your status.");
    case "sign_in_failed":
      return t("Gagal masuk. Mulai lagi dari tombol masuk, atau periksa kode yang ditempel.", "Sign-in failed. Start again from the sign-in button, or check the pasted code.");
    case "release_limit":
      return t("Batas lepas perangkat (3 kali per 30 hari) sudah tercapai.", "You have reached the device release limit (3 per 30 days).");
  }
}
