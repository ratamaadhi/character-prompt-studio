import { createFileRoute } from "@tanstack/react-router";
import { Loader2Icon, LogOutIcon, MessageCircleIcon, RefreshCwIcon } from "lucide-react";
import { useEffect } from "react";
import { DeviceListView } from "@/components/account/device-list";
import { CardSkeleton, SectionHeader, StatusPill } from "@/components/settings/shared";
import { Button } from "@/components/ui/button";
import { accountErrorText, describeGate } from "@/lib/account-status";
import { useAccount } from "@/lib/use-account";
import { useLocale } from "@/lib/locale";

export const Route = createFileRoute("/account")({
  component: AccountPage,
});

/** Akun (D29): status, "Check status", "Buy via WhatsApp", devices and sign-out. Desktop app only. */
function AccountPage() {
  const { t, locale } = useLocale();
  const { api, state } = useAccount();
  const signedIn = state?.user != null;
  useEffect(() => {
    if (signedIn) void api?.loadDevices();
  }, [api, signedIn]);

  if (!api || !state) {
    return (
      <main className="mx-auto flex w-full max-w-5xl flex-col gap-8 px-4 pt-4 pb-12 lg:px-6">
        <p className="text-sm text-muted-foreground">{t("Akun hanya ada di app desktop.", "Accounts exist only in the desktop app.")}</p>
      </main>
    );
  }

  const summary = describeGate(state.gate, locale);
  const devices = state.deviceLimit ?? state.devices;

  return (
    <main className="mx-auto flex w-full max-w-5xl flex-col gap-8 px-4 pt-4 pb-12 lg:px-6">
      <header>
        <h1 className="text-lg font-bold tracking-tight">{t("Akun", "Account")}</h1>
        <p className="mt-0.5 text-sm text-muted-foreground">
          {t("Status pembelian dan perangkat yang memakai akun ini.", "Purchase status and the devices that use this account.")}
        </p>
      </header>

      {state.error && <p role="alert" className="rounded-[14px] bg-destructive/10 px-3.5 py-2.5 text-sm text-destructive">{accountErrorText(state.error, locale)}</p>}

      <section aria-labelledby="status-heading" className="flex flex-col gap-3">
        <SectionHeader
          id="status-heading"
          title={t("Status", "Status")}
          description={t(
            "Status diperbarui otomatis saat online. Setelah membayar lewat WhatsApp, tekan Periksa status begitu pembelian diaktifkan.",
            "The status updates on its own while online. After paying via WhatsApp, press Check status once the purchase is activated.",
          )}
          action={
            state.user ? (
              <Button variant="secondary" onClick={() => void api.refreshAccount()} disabled={state.checking}>
                {state.checking ? <Loader2Icon className="animate-spin" /> : <RefreshCwIcon />}
                {t("Periksa status", "Check status")}
              </Button>
            ) : (
              <Button onClick={() => void api.signIn()}>{t("Masuk lagi", "Sign in again")}</Button>
            )
          }
        />
        <div className="rounded-[18px] bg-card p-2">
          <div className="rounded-[14px] bg-frame p-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-[15px] font-bold">{state.user?.email ?? t("Sesi berakhir", "Session ended")}</h3>
              <StatusPill tone={summary.tone} busy={state.checking}>{summary.label}</StatusPill>
            </div>
            <p className="mt-1.5 text-sm text-pretty text-muted-foreground" role="status">{summary.detail}</p>
            {state.gate.state !== "purchased" && state.purchaseUrl && (
              <Button className="mt-3" asChild>
                <a href={state.purchaseUrl} target="_blank" rel="noreferrer">
                  <MessageCircleIcon />
                  {t("Beli via WhatsApp", "Buy via WhatsApp")}
                </a>
              </Button>
            )}
          </div>
        </div>
      </section>

      {state.user && (
        <section aria-labelledby="devices-heading" className="flex flex-col gap-3">
          <SectionHeader
            id="devices-heading"
            title={t("Perangkat", "Devices")}
            description={t(
              "Satu akun bisa dipakai di 3 perangkat. Perangkat yang tidak aktif 60 hari dilepas otomatis.",
              "One account works on 3 devices. A device inactive for 60 days is released automatically.",
            )}
          />
          {devices ? (
            <div className="rounded-[18px] bg-card p-2">
              <DeviceListView list={devices} currentDeviceId={state.deviceId} onRelease={(id) => api.releaseDevice(id)} />
            </div>
          ) : (
            <CardSkeleton label={t("Memuat perangkat…", "Loading devices…")} />
          )}
        </section>
      )}

      {state.user && (
        <Button variant="ghost" className="self-start" onClick={() => void api.signOut()}>
          <LogOutIcon />
          {t("Keluar dari perangkat ini", "Sign out on this device")}
        </Button>
      )}
    </main>
  );
}
