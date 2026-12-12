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
