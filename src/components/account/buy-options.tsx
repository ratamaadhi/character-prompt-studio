import { MessageCircleIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { formatRupiah, planName, planNote, type AccountState } from "@/lib/account-status";
import { useLocale } from "@/lib/locale";

/** True when the plans need their own list; with at most the lifetime price one button is enough. */
export const hasPlanChoice = (state: AccountState) => state.offers.some((offer) => offer.plan !== "lifetime");

/** One "Buy via WhatsApp" button, or the plans the server has priced (D51). */
export function BuyOptions({ state }: { state: AccountState }) {
  const { t, locale } = useLocale();
  if (!hasPlanChoice(state)) {
    return state.purchaseUrl ? (
      <Button className="mt-3" asChild>
        <a href={state.purchaseUrl} target="_blank" rel="noreferrer">
          <MessageCircleIcon />
          {t("Beli via WhatsApp", "Buy via WhatsApp")}
        </a>
      </Button>
    ) : null;
  }

  const monthly = state.offers.find((offer) => offer.plan === "monthly")?.price ?? null;
  return (
    <div className="mt-5">
      <h4 className="text-sm font-bold">{t("Bayar sesuai kebutuhan.", "Pay for what you need.")}</h4>
      <p className="mt-0.5 text-sm text-pretty text-muted-foreground">
        {t("Semua paket membuka semua fitur. Tidak ada tagihan otomatis.", "Every plan unlocks every feature. There is no automatic billing.")}
      </p>
      <ul className="mt-3 grid gap-3 sm:grid-cols-[repeat(auto-fit,minmax(13rem,1fr))]">
        {state.offers.map(({ plan, price, url }) => (
          <li key={plan} className="flex flex-col gap-3 rounded-[14px] bg-card p-4">
            <div>
              <p className="text-sm font-semibold">{planName(plan, locale)}</p>
              <p className="mt-1 text-lg font-extrabold tabular-nums">{formatRupiah(price)}</p>
              <p className="mt-1 text-xs text-pretty text-muted-foreground">{planNote(plan, price, monthly, locale)}</p>
            </div>
            <Button className="mt-auto" variant={plan === "yearly" ? "default" : "secondary"} asChild>
              <a href={url} target="_blank" rel="noreferrer">
                <MessageCircleIcon />
                {t(`Pilih ${planName(plan, locale)}`, `Choose ${planName(plan, locale)}`)}
              </a>
            </Button>
          </li>
        ))}
      </ul>
    </div>
  );
}
