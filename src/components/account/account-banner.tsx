import { Link } from "@tanstack/react-router";
import { MessageCircleIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { gateNotice } from "@/lib/account-status";
import { useAccount } from "@/lib/use-account";
import { useLocale } from "@/lib/locale";
import { hasPlanChoice } from "./buy-options";

/**
 * A strip under the header for what needs attention: read-only mode, a subscription ending or in grace, a
 * trial that has not started (D51), or a device the server no longer lists. Not dismissable: it explains
 * why new work is refused, or will be.
 */
export function AccountBanner() {
  const { t, locale } = useLocale();
  const { state } = useAccount();
  if (!state || state.gate.state === "signed_out") return null;
  const released = state.gate.state !== "read_only" && state.deviceLimit !== null;
  const notice = released
    ? {
        title: t("Perangkat ini tidak lagi terdaftar di akun.", "This device is no longer registered on the account."),
        body: t("Lepas perangkat lain sebelum token di perangkat ini habis.", "Release another device before this device's token runs out."),
      }
    : gateNotice(state.gate, locale);
  if (!notice) return null;
  const canBuy = !released && state.gate.state !== "not_started";

  return (
    <div role="status" className="mx-4 mb-2 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-[14px] bg-card px-3.5 py-2.5 lg:mx-6">
      <p className="min-w-0 flex-1 text-sm">
        <span className="font-semibold">{notice.title}</span> <span className="text-muted-foreground">{notice.body}</span>
      </p>
      {canBuy && !hasPlanChoice(state) && state.purchaseUrl && (
        <Button size="sm" asChild>
          <a href={state.purchaseUrl} target="_blank" rel="noreferrer">
            <MessageCircleIcon />
            {t("Beli via WhatsApp", "Buy via WhatsApp")}
          </a>
        </Button>
      )}
      <Button size="sm" variant={canBuy && hasPlanChoice(state) ? "default" : "secondary"} asChild>
        <Link to="/account">{canBuy && hasPlanChoice(state) ? t("Lihat paket", "See plans") : t("Buka Akun", "Open Account")}</Link>
      </Button>
    </div>
  );
}
