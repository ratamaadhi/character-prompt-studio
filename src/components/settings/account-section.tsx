import { Link } from "@tanstack/react-router";
import { LogOutIcon } from "lucide-react";
import { AccountStatusCard } from "@/components/account/status-card";
import { Button } from "@/components/ui/button";
import { useAccount } from "@/lib/use-account";
import { useLocale } from "@/lib/locale";
import { SectionHeader } from "./shared";

/** Pengaturan › Akun (D29): status and sign-out, with the device list on the Akun page. Desktop only. */
export function AccountSection() {
  const { t } = useLocale();
  const { api, state } = useAccount();
  if (!api || !state) return null;

  return (
    <section aria-labelledby="account-heading" className="flex flex-col gap-3">
      <SectionHeader
        id="account-heading"
        title={t("Akun", "Account")}
        description={t("Akun Google yang dipakai app ini, status pembelian, dan perangkat.", "The Google account this app uses, purchase status and devices.")}
      />
      <AccountStatusCard state={state}>
        <Button variant="secondary" asChild>
          <Link to="/account">{t("Kelola perangkat", "Manage devices")}</Link>
        </Button>
        {state.user ? (
          <Button variant="ghost" onClick={() => void api.signOut()}>
            <LogOutIcon />
            {t("Keluar dari perangkat ini", "Sign out on this device")}
          </Button>
        ) : (
          <Button onClick={() => void api.signIn()}>{t("Masuk lagi", "Sign in again")}</Button>
        )}
      </AccountStatusCard>
    </section>
  );
}
