import { ChevronDownIcon } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { listJobs } from "@/server/api";
import type { Menu } from "@/server/contract";

export function GettingStarted({ children, menu, hasSaved = false }: { children: ReactNode; menu: Menu; hasSaved?: boolean }) {
  const [hasHistory, setHasHistory] = useState<boolean | null>(null);

  useEffect(() => {
    let active = true;
    void listJobs().then(
      (jobs) => { if (active) setHasHistory(jobs.some((job) => job.menu === menu)); },
      () => { if (active) setHasHistory(false); },
    );
    return () => { active = false; };
  }, [menu]);

  if (hasHistory === null) return <div aria-hidden className="h-11 rounded-[18px] bg-card motion-safe:animate-pulse" />;
  return (
    <details className="group flex flex-col" open={!hasHistory && !hasSaved}>
      <summary className="flex group-open:mb-4 cursor-pointer list-none items-center justify-between rounded-[18px] bg-card px-5 py-3 text-sm font-bold outline-none focus-visible:ring-2 focus-visible:ring-ring [&::-webkit-details-marker]:hidden">
        Petunjuk awal
        <ChevronDownIcon className="size-4 transition-transform group-open:rotate-180" aria-hidden />
      </summary>
      {children}
      {menu === "composer" && <p className="mt-4 text-xs leading-5 text-muted-foreground">
        Pintasan: <kbd>/</kbd> cari · <kbd>⌘/Ctrl+Enter</kbd> analisis · <kbd>G</kbd> hasil · <kbd>C</kbd> salin · <kbd>Alt+Enter</kbd> pratinjau karakter di daftar Identitas · <kbd>⌘/Ctrl+V</kbd> tempel gambar
      </p>}
    </details>
  );
}

/** The numbered how-it-works cards inside "Petunjuk awal": [title, description] per step. */
export function GettingStartedSteps({ steps }: { steps: readonly (readonly [string, string])[] }) {
  return (
    <div className="grid gap-4 @3xl:grid-cols-3">
      {steps.map(([title, description], i) => (
        <div key={title} className="flex min-h-56 flex-col rounded-[18px] bg-card p-2">
          <div className="flex h-24 items-start justify-end rounded-[14px] bg-frame p-3">
            <span className="font-numeral text-[44px] leading-none text-muted-foreground">
              {String(i + 1).padStart(2, "0")}
            </span>
          </div>
          <div className="px-3 pt-4 pb-2">
            <p className="font-bold">{title}</p>
            <p className="mt-1 text-sm text-pretty text-muted-foreground">{description}</p>
          </div>
        </div>
      ))}
    </div>
  );
}
