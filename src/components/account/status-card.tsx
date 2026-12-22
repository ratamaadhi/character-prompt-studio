import { MessageCircleIcon } from "lucide-react";
import type { ReactNode } from "react";
import { StatusPill } from "@/components/settings/shared";
import { Button } from "@/components/ui/button";
import { describeGate, type AccountState } from "@/lib/account-status";
import { useLocale } from "@/lib/locale";

/** Email, plan pill and one sentence, with "Buy via WhatsApp" until purchased. Shared by Akun and Pengaturan. */
export function AccountStatusCard({ state, children }: { state: AccountState; children?: ReactNode }) {
  const { t, locale } = useLocale();
  const summary = describeGate(state.gate, locale);
  return (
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
      {children && <div className="flex flex-wrap items-center gap-2 px-2.5 pt-3 pb-2">{children}</div>}
    </div>
  );
}
