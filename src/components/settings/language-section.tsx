import { LanguagesIcon } from "lucide-react";
import { useId, useRef, useState } from "react";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useLocale } from "@/lib/locale";
import { SectionHeader } from "./shared";

type LocaleOption = "id" | "en";

/** Pengaturan › Bahasa: interface language switcher (autonyms, immediate optimistic update). */
export function LanguageSection() {
  const { locale, t, setLocale } = useLocale();
  const headingId = useId();
  const selectId = useId();
  const errorId = useId();
  const [error, setError] = useState<{ raw?: string } | null>(null);
  const requestIdRef = useRef(0);

  async function handleChange(next: string) {
    if (next !== "id" && next !== "en") return;
    if (next === locale) return;
    const reqId = ++requestIdRef.current;
    setError(null);
    try {
      await setLocale(next satisfies LocaleOption);
    } catch (err) {
      if (requestIdRef.current !== reqId) return;
      setError({ raw: err instanceof Error && err.message ? err.message : undefined });
    }
  }

  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-3">
      <SectionHeader
        id={headingId}
        title={t("Bahasa", "Language")}
        description={t(
          "Bahasa antarmuka aplikasi. Prompt yang dihasilkan tetap berbahasa Inggris.",
          "Application interface language. Generated prompts remain in English.",
        )}
      />

      <div className="rounded-[18px] bg-card p-2">
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-[14px] bg-frame p-3.5">
          <div className="flex items-center gap-2">
            <LanguagesIcon className="size-4 shrink-0 text-muted-foreground" aria-hidden />
            <Label htmlFor={selectId} className="text-[15px] font-bold">
              {t("Bahasa tampilan", "Display language")}
            </Label>
          </div>
          <Select value={locale} onValueChange={(next) => void handleChange(next)}>
            <SelectTrigger
              id={selectId}
              aria-describedby={error ? errorId : undefined}
              aria-invalid={error ? true : undefined}
              className="h-9 min-w-48 rounded-full border-0 bg-card px-3.5 text-sm font-semibold shadow-none dark:bg-card dark:hover:bg-card"
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent position="popper" align="end">
              <SelectItem value="id">Bahasa Indonesia</SelectItem>
              <SelectItem value="en">English</SelectItem>
            </SelectContent>
          </Select>
        </div>

        {error && (
          <p id={errorId} role="alert" className="px-2.5 pt-2.5 pb-1 text-sm text-destructive">
            {error.raw ?? t("Gagal menyimpan pilihan bahasa.", "Failed to save language preference.")}
          </p>
        )}
      </div>
    </section>
  );
}
