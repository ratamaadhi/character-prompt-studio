import { createContext, useContext, type ReactNode } from "react";
import { deletedMediaReason } from "@/lib/job-media";
import { useLocale } from "@/lib/locale";
import type { Job } from "@/server/contract";

const RegenerateBlocked = createContext(false);

export const useRegenerateBlocked = () => useContext(RegenerateBlocked);

/**
 * Wraps a block editor's blocks. Regenerating sends the reference images again, so once one was
 * deleted for good (D32) this turns the Regenerate buttons off and says why above the blocks.
 */
export function RegenerateGate({ job, children }: { job: Job; children: ReactNode }) {
  const { locale, t } = useLocale();
  const reason = deletedMediaReason(job, locale);
  return (
    <RegenerateBlocked.Provider value={reason !== null}>
      {reason && (
        <p role="status" className="rounded-[14px] bg-card px-4 py-3 text-sm text-pretty">
          <span className="font-semibold">{reason}</span>{" "}
          <span className="text-muted-foreground">{t("Blok tetap bisa diedit, tetapi tidak bisa dibuat ulang.", "Blocks can still be edited, but not regenerated.")}</span>
        </p>
      )}
      {children}
    </RegenerateBlocked.Provider>
  );
}
