import { Link } from "@tanstack/react-router";
import { MessageCircleIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useAccount } from "@/lib/use-account";
import { useLocale } from "@/lib/locale";

/**
 * A strip under the header after the trial (D29 read-only mode), or when the server no longer lists
 * this device. Not dismissable: it explains why new work is refused.
 */
export function AccountBanner() {
  const { t } = useLocale();
  const { state } = useAccount();
  if (!state) return null;
  const readOnly = state.gate.state === "read_only";
  const released = !readOnly && state.gate.state !== "signed_out" && state.deviceLimit !== null;
  if (!readOnly && !released) return null;

  return (
    <div role="status" className="mx-4 mb-2 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-[14px] bg-card px-3.5 py-2.5 lg:mx-6">
      <p className="min-w-0 flex-1 text-sm">
        {readOnly ? (
          <>
            <span className="font-semibold">{t("Trial sudah berakhir.", "Your trial has ended.")}</span>{" "}
            <span className="text-muted-foreground">
              {t("Riwayat dan Galeri tetap bisa dibuka dan disalin; job baru dan Generate dikunci.", "History and Gallery stay open for viewing and copying; new jobs and Generate are locked.")}
            </span>
          </>
        ) : (
          <>
            <span className="font-semibold">{t("Perangkat ini tidak lagi terdaftar di akun.", "This device is no longer registered on the account.")}</span>{" "}
            <span className="text-muted-foreground">{t("Lepas perangkat lain sebelum token di perangkat ini habis.", "Release another device before this device's token runs out.")}</span>
          </>
        )}
      </p>
      {readOnly && state.purchaseUrl && (
        <Button size="sm" asChild>
          <a href={state.purchaseUrl} target="_blank" rel="noreferrer">
            <MessageCircleIcon />
            {t("Beli via WhatsApp", "Buy via WhatsApp")}
          </a>
        </Button>
      )}
      <Button size="sm" variant="secondary" asChild>
        <Link to="/account">{t("Buka Akun", "Open Account")}</Link>
      </Button>
    </div>
  );
}
