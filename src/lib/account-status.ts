import { intlLocale, translate, type Locale } from "../core/locale.ts";
import type { AccountError, Gate, PaidPlan, Subscription } from "../../desktop/ipc.ts";

export type { AccountError, AccountState, DeviceList, DeviceView, Gate, Offer, PaidPlan } from "../../desktop/ipc.ts";

export function formatDay(iso: string, locale: Locale): string {
  return new Intl.DateTimeFormat(intlLocale(locale), { dateStyle: "medium", timeStyle: "short" }).format(new Date(iso));
}

const PLAN_NAMES: Record<PaidPlan, [id: string, en: string]> = {
  monthly: ["Bulanan", "Monthly"], yearly: ["Tahunan", "Yearly"], lifetime: ["Permanen", "Lifetime"],
};

export const planName = (plan: PaidPlan, locale: Locale) => translate(locale, ...PLAN_NAMES[plan]);

export const formatRupiah = (amount: number) => `Rp${new Intl.NumberFormat("id-ID").format(amount)}`;

/** The line under a plan's price. The yearly saving is worked out from the two prices the server sent. */
export function planNote(plan: PaidPlan, price: number, monthly: number | null, locale: Locale): string {
  const t = (id: string, en: string) => translate(locale, id, en);
  if (plan === "monthly") return t("Coba tanpa komitmen", "Try it without commitment");
  if (plan === "lifetime") return t("Sekali bayar, update sampai sebelum versi 2.0", "Pay once, updates until before version 2.0");
  const saving = monthly === null ? 0 : monthly * 12 - price;
  const perMonth = formatRupiah(Math.round(price / 12));
  return saving > 0
    ? t(`Hemat ${formatRupiah(saving)}, setara ${perMonth} per bulan`, `Save ${formatRupiah(saving)}, ${perMonth} a month`)
    : t(`Setara ${perMonth} per bulan`, `${perMonth} a month`);
}

/** "Langganan sampai 3 Jan 2027 (paket Bulanan)." */
function subscribedUntil({ term, endsAt }: Subscription, locale: Locale): string {
  const end = formatDay(endsAt, locale);
  const plan = term ? planName(term, locale) : null;
  return translate(
    locale,
    `Langganan sampai ${end}${plan ? ` (paket ${plan})` : ""}.`,
    `Subscribed until ${end}${plan ? ` (${plan} plan)` : ""}.`,
  );
}

/** Pill label and one sentence for the Account page (D29, D51). */
export function describeGate(gate: Gate, locale: Locale): { label: string; tone: "neutral" | "muted" | "error"; detail: string } {
  const t = (id: string, en: string) => translate(locale, id, en);
  switch (gate.state) {
    case "purchased": {
      const lifetime = t("Semua fitur aktif, dengan update sampai sebelum versi 2.0.", "Every feature is on, with updates until before version 2.0.");
      return { label: t("Dibeli", "Purchased"), tone: "neutral", detail: gate.subscription ? `${lifetime} ${subscribedUntil(gate.subscription, locale)}` : lifetime };
    }
    case "not_started":
      return {
        label: t("Trial belum dimulai", "Trial not started"),
        tone: "neutral",
        detail: gate.pending
          ? t(
              "Hasil pertama sudah jadi, tetapi trial belum tercatat. Sambungkan internet; job baru dan Generate menunggu sampai tercatat.",
              "Your first result is ready, but the trial is not recorded yet. Connect to the internet; new jobs and Generate wait until it is.",
            )
          : t(
              "Trial 30 hari dengan fitur penuh dihitung sejak job analisis atau Generate gambar pertama yang berhasil.",
              "The 30-day full-feature trial counts from your first successful analysis job or image generation.",
            ),
      };
    case "trial": {
      const end = formatDay(gate.trialEndsAt, locale);
      return { label: t("Trial", "Trial"), tone: "neutral", detail: t(`Trial dengan fitur penuh sampai ${end}.`, `Full-feature trial until ${end}.`) };
    }
    case "subscribed":
      return { label: t("Berlangganan", "Subscribed"), tone: "neutral", detail: subscribedUntil(gate, locale) };
    case "grace": {
      const end = formatDay(gate.endsAt, locale);
      const grace = formatDay(gate.graceEndsAt, locale);
      return {
        label: t("Masa tenggang", "Grace period"),
        tone: "error",
        detail: t(
          `Langganan habis ${end}. Semua fitur masih aktif sampai ${grace}; perpanjang sebelum itu.`,
          `Your subscription ended ${end}. Every feature stays on until ${grace}; renew before then.`,
        ),
      };
    }
    case "read_only": {
      const end = formatDay(gate.endedAt, locale);
      const locked = t(
        "Riwayat dan Galeri tetap bisa dibuka dan disalin; job baru dan Generate dikunci.",
        "History and Gallery stay open for viewing and copying; new jobs and Generate are locked.",
      );
      return {
        label: t("Baca saja", "Read only"),
        tone: "error",
        detail: gate.lapsed === "subscription"
          ? `${t(`Langganan habis ${end}. Perpanjang lewat WhatsApp untuk lanjut.`, `Your subscription ended ${end}. Renew via WhatsApp to continue.`)} ${locked}`
          : `${t(`Trial berakhir ${end}.`, `The trial ended ${end}.`)} ${locked}`,
      };
    }
    case "signed_out":
      return { label: t("Belum masuk", "Signed out"), tone: "muted", detail: t("Masuk dengan akun Google untuk memakai app.", "Sign in with Google to use the app.") };
  }
}

/** The strip under the header: what needs attention, or null. */
export function gateNotice(gate: Gate, locale: Locale): { title: string; body: string } | null {
  const t = (id: string, en: string) => translate(locale, id, en);
  const locked = () => t(
    "Riwayat dan Galeri tetap bisa dibuka dan disalin; job baru dan Generate dikunci.",
    "History and Gallery stay open for viewing and copying; new jobs and Generate are locked.",
  );
  switch (gate.state) {
    case "not_started":
      return gate.pending
        ? {
            title: t("Trial belum tercatat.", "Your trial is not recorded yet."),
            body: t("Sambungkan internet; job baru dan Generate menunggu sampai tercatat.", "Connect to the internet; new jobs and Generate wait until it is."),
          }
        : {
            title: t("Trial belum dimulai.", "Your trial has not started."),
            body: t("30 hari fitur penuh dihitung sejak hasil pertama yang berhasil.", "30 days of every feature count from your first successful result."),
          };
    case "subscribed":
      return gate.remind
        ? { title: subscribedUntil(gate, locale), body: t("Perpanjang sebelum habis agar tidak terputus.", "Renew before it ends to keep going.") }
        : null;
    case "grace": {
      const grace = formatDay(gate.graceEndsAt, locale);
      return {
        title: t("Langganan sudah habis.", "Your subscription has ended."),
        body: t(`Fitur masih penuh sampai ${grace}. Perpanjang sekarang.`, `Every feature stays on until ${grace}. Renew now.`),
      };
    }
    case "read_only":
      return gate.lapsed === "subscription"
        ? { title: t("Langganan sudah habis.", "Your subscription has ended."), body: `${t("Perpanjang untuk lanjut.", "Renew to continue.")} ${locked()}` }
        : { title: t("Trial sudah berakhir.", "Your trial has ended."), body: locked() };
    default:
      return null;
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
