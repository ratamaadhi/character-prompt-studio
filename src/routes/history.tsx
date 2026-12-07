import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { HistoryIcon, Loader2Icon, RefreshCwIcon } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { z } from "zod";
import type { Job, JobSummary, Menu } from "@/server/contract";
import { cancelJob, duplicateJob, getJob, listJobs, markCopied } from "@/server/api";
import { useCopyDrip } from "@/components/goo";
import { Button } from "@/components/ui/button";
import { JobDetail } from "@/components/history/job-detail";
import { MENU_LABELS } from "@/components/history/job-helpers";
import { JobListItem } from "@/components/history/job-list-item";
import { cn } from "@/lib/utils";
import { handleSelectionKeys } from "@/lib/selection-keyboard";

export const Route = createFileRoute("/history")({
  validateSearch: z.object({ job: z.string().optional() }),
  head: () => ({ meta: [{ title: "Riwayat · Prompt Studio" }] }),
  component: HistoryPage,
});

type MenuFilter = "all" | Menu;

const FILTERS: { id: MenuFilter; label: string }[] = [
  { id: "all", label: "Semua" },
  { id: "character", label: "Karakter" },
  { id: "composer", label: "Composer" },
  { id: "motion", label: "Motion" },
];

function HistoryPage() {
  const { job: searchJobId } = Route.useSearch();
  const navigate = useNavigate({ from: "/history" });

  const [summaries, setSummaries] = useState<JobSummary[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [details, setDetails] = useState<Record<string, Job>>({});
  const [filter, setFilter] = useState<MenuFilter>("all");
  const [cancellingId, setCancellingId] = useState<string | null>(null);
  const [duplicatingId, setDuplicatingId] = useState<string | null>(null);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [pulse, setPulse] = useState(false);

  const inFlight = useRef(new Set<string>());
  const listRef = useRef<HTMLDivElement>(null);

  const refreshList = useCallback(async () => {
    try {
      const rows = await listJobs();
      setSummaries(rows);
      setLoadError(null);
      return rows;
    } catch (e) {
      const message = e instanceof Error ? e.message : "Riwayat job gagal dimuat.";
      setLoadError(message);
      return null;
    }
  }, []);

  const fetchJobDetail = useCallback(async (id: string, force = false) => {
    if (!force && inFlight.current.has(id)) return null;
    inFlight.current.add(id);
    try {
      const job = await getJob({ data: { id } });
      setDetails((prev) => ({ ...prev, [id]: job }));
      return job;
    } finally {
      inFlight.current.delete(id);
    }
  }, []);

  useEffect(() => {
    void refreshList();
  }, [refreshList]);

  const ordered = useMemo(
    () => [...(summaries ?? [])].sort((a, b) => b.number - a.number),
    [summaries],
  );

  const counts = useMemo(() => {
    const map: Record<MenuFilter, number> = { all: ordered.length, character: 0, composer: 0, motion: 0 };
    for (const j of ordered) map[j.menu] += 1;
    return map;
  }, [ordered]);

  const filtered = useMemo(
    () => (filter === "all" ? ordered : ordered.filter((j) => j.menu === filter)),
    [ordered, filter],
  );

  const displayedId = useMemo(() => {
    if (searchJobId && filtered.some((j) => j.id === searchJobId)) return searchJobId;
    if (searchJobId && ordered.some((j) => j.id === searchJobId)) return searchJobId;
    return filtered[0]?.id;
  }, [searchJobId, filtered, ordered]);

  // Load the opened job's full record immediately when selected.
  useEffect(() => {
    if (!displayedId) {
      setDetailError(null);
      return;
    }
    setDetailError(null);
    if (details[displayedId]) return;
    let alive = true;
    fetchJobDetail(displayedId, true).catch((e) => {
      if (alive) setDetailError(e instanceof Error ? e.message : "Detail job gagal dimuat.");
    });
    return () => {
      alive = false;
    };
  }, [displayedId, details, fetchJobDetail]);

  // Hydrate visible jobs so preset labels and per-panel DISALIN marks appear in the list.
  useEffect(() => {
    const missing = filtered
      .slice(0, 30)
      .map((j) => j.id)
      .filter((id) => !details[id] && !inFlight.current.has(id));
    if (missing.length === 0) return;

    let cancelled = false;
    const hydrate = async () => {
      for (let i = 0; i < missing.length; i += 6) {
        if (cancelled) return;
        const batch = missing.slice(i, i + 6);
        await Promise.all(batch.map((id) => fetchJobDetail(id).catch(() => null)));
      }
    };
    void hydrate();
    return () => {
      cancelled = true;
    };
  }, [filtered, details, fetchJobDetail]);

  // Load older cards as they approach the visible list, including after changing filters.
  useEffect(() => {
    const list = listRef.current;
    if (!list || filtered.length <= 30) return;
    const cards = Array.from(list.querySelectorAll<HTMLElement>("[data-history-job-id]")).slice(30);

    if (typeof IntersectionObserver === "undefined") {
      let cancelled = false;
      const hydrate = async () => {
        for (let i = 0; i < cards.length && !cancelled; i += 6) {
          await Promise.all(cards.slice(i, i + 6).map((card) => {
            const id = card.dataset.historyJobId;
            return id && card.dataset.historyDetailLoaded !== "true"
              ? fetchJobDetail(id).catch(() => null)
              : null;
          }));
        }
      };
      void hydrate();
      return () => { cancelled = true; };
    }

    const observer = new IntersectionObserver((entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        const card = entry.target as HTMLElement;
        const id = card.dataset.historyJobId;
        if (!id || card.dataset.historyDetailLoaded === "true") {
          observer.unobserve(card);
          continue;
        }
        void fetchJobDetail(id).then((job) => {
          if (job) observer.unobserve(card);
        }).catch(() => null);
      }
    }, { rootMargin: "400px" });
    cards.forEach((card) => observer.observe(card));
    return () => observer.disconnect();
  }, [filtered, fetchJobDetail, searchJobId]);

  // Poll while any job in the list is running.
  const runningIds = useMemo(
    () =>
      ordered
        .filter((j) => (details[j.id]?.status ?? j.status) === "running")
        .map((j) => j.id),
    [ordered, details],
  );

  useEffect(() => {
    if (runningIds.length === 0) return;
    const timer = setInterval(() => {
      void refreshList();
      for (const id of runningIds) {
        void fetchJobDetail(id, true).catch(() => null);
      }
    }, 1000);
    return () => clearInterval(timer);
  }, [runningIds, refreshList, fetchJobDetail]);

  const onLand = useCallback(() => {
    setPulse(true);
    setTimeout(() => setPulse(false), 450);
  }, []);
  const { drip, overlay } = useCopyDrip(onLand);

  async function handleCancel(id: string) {
    setCancellingId(id);
    try {
      const updated = await cancelJob({ data: { id } });
      setDetails((prev) => ({ ...prev, [id]: updated }));
      await refreshList();
      toast.success("Analisis dibatalkan.");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Job gagal dibatalkan.");
    } finally {
      setCancellingId(null);
    }
  }

  async function handleDuplicate(id: string) {
    setDuplicatingId(id);
    try {
      const { jobId } = await duplicateJob({ data: { id } });
      await refreshList();
      await fetchJobDetail(jobId, true).catch(() => null);
      await navigate({ search: { job: jobId } });
      toast.success("Job diduplikasi dan mulai dianalisis.");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Job gagal diduplikasi.");
    } finally {
      setDuplicatingId(null);
    }
  }

  async function handleCopy(jobId: string, index: number, text: string, button: HTMLElement) {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      toast.error("Clipboard tidak bisa diakses browser.");
      return;
    }
    drip(button);
    try {
      const updated = await markCopied({ data: { jobId, index } });
      setDetails((prev) => ({ ...prev, [jobId]: updated }));
      setSummaries((prev) => prev?.map((s) => (s.id === jobId ? { ...s, copied: true } : s)) ?? prev);
    } catch {
      /* clipboard copy already succeeded; keep the UI quiet */
    }
  }

  function changeFilter(next: MenuFilter) {
    setFilter(next);
    if (searchJobId) {
      const selected = ordered.find((j) => j.id === searchJobId);
      if (selected && next !== "all" && selected.menu !== next) {
        void navigate({ search: {} });
      }
    }
  }

  const displayedDetail = displayedId ? details[displayedId] : undefined;
  const mobileShowingDetail = !!searchJobId;

  if (summaries === null && !loadError) {
    return (
      <main className="flex min-h-[calc(100dvh-4rem)] items-center justify-center px-4 pb-6 lg:px-6">
        <div className="flex items-center gap-2 rounded-full bg-card px-4 py-2 text-sm text-muted-foreground">
          <Loader2Icon className="size-4 animate-spin" />
          Memuat riwayat…
        </div>
      </main>
    );
  }

  if (loadError && ordered.length === 0) {
    return (
      <main className="px-4 pb-6 lg:px-6">
        <div className="mx-auto mt-6 flex max-w-md flex-col items-start gap-3 rounded-[18px] bg-card p-6">
          <p className="font-bold">Riwayat tidak bisa dimuat</p>
          <p className="text-sm text-muted-foreground">{loadError}</p>
          <Button variant="secondary" onClick={() => void refreshList()}>
            <RefreshCwIcon /> Coba lagi
          </Button>
        </div>
      </main>
    );
  }

  if (ordered.length === 0) {
    return (
      <main className="px-4 pb-6 lg:px-6">
        <EmptyHistory />
      </main>
    );
  }

  return (
    <div className="grid min-h-[calc(100dvh-4rem)] grid-cols-1 gap-4 px-4 pb-6 lg:grid-cols-[380px_1fr] lg:px-6">
      {overlay}
      <aside
        aria-label="Daftar riwayat job"
        className={cn(
          "flex-col gap-3 self-start lg:sticky lg:top-20 lg:flex lg:max-h-[calc(100dvh-6rem)]",
          mobileShowingDetail ? "hidden" : "flex",
        )}
      >
        <div className="flex flex-col gap-3 rounded-[18px] bg-card p-4">
          <div className="flex items-baseline justify-between gap-3">
            <h1 className="text-sm font-bold">Riwayat</h1>
            <span className="text-xs font-semibold text-muted-foreground tabular-nums">
              {filtered.length} {filter === "all" ? "job" : `job ${MENU_LABELS[filter]}`}
            </span>
          </div>

          <div role="tablist" aria-label="Filter menu" onKeyDown={(event) => handleSelectionKeys(event, "tab")} className="grid grid-cols-4 gap-1 rounded-[16px] bg-chip p-1">
            {FILTERS.map((item) => {
              const active = filter === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  role="tab"
                  id={`history-filter-${item.id}`}
                  aria-selected={active}
                  aria-controls="history-filtered-list"
                  tabIndex={active ? 0 : -1}
                  onClick={() => changeFilter(item.id)}
                  className={cn(
                    "rounded-full px-2 py-1.5 text-xs font-semibold whitespace-nowrap transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring",
                    active ? "bg-card text-foreground" : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  {item.label}
                  {counts[item.id] > 0 && (
                    <span className="ml-1 text-[11px] text-muted-foreground tabular-nums">{counts[item.id]}</span>
                  )}
                </button>
              );
            })}
          </div>
        </div>

        <div ref={listRef} id="history-filtered-list" role="tabpanel" aria-labelledby={`history-filter-${filter}`} className="flex flex-col gap-3 overflow-y-auto pr-0.5 lg:pb-2">
          {filtered.length === 0 ? (
            <div className="flex flex-col items-start gap-3 rounded-[18px] bg-card p-5">
              <p className="text-sm font-semibold">Belum ada riwayat untuk menu {MENU_LABELS[filter as Menu]}.</p>
              <p className="text-xs text-muted-foreground">Coba pilih filter lain atau buat analisis baru di menu {MENU_LABELS[filter as Menu]}.</p>
              <Button variant="secondary" size="sm" onClick={() => changeFilter("all")}>
                Tampilkan semua
              </Button>
            </div>
          ) : (
            filtered.map((summary) => (
              <JobListItem
                key={summary.id}
                summary={summary}
                {...(details[summary.id] ? { detail: details[summary.id] } : {})}
                selected={displayedId === summary.id}
                cancelling={cancellingId === summary.id}
                duplicating={duplicatingId === summary.id}
                onSelect={() => void navigate({ search: { job: summary.id } })}
                onCancel={() => void handleCancel(summary.id)}
                onDuplicate={() => void handleDuplicate(summary.id)}
              />
            ))
          )}
        </div>
      </aside>

      <main
        aria-label="Detail job"
        className={cn(
          "min-w-0 flex-col gap-4",
          mobileShowingDetail ? "flex" : "hidden lg:flex",
        )}
      >
        {!displayedId ? (
          <div className="flex flex-col items-start gap-2 rounded-[18px] bg-card p-6">
            <p className="font-bold">Tidak ada job terpilih</p>
            <p className="text-sm text-muted-foreground">Pilih salah satu job dari daftar untuk melihat panel prompt-nya.</p>
          </div>
        ) : displayedDetail ? (
          <JobDetail
            job={displayedDetail}
            duplicating={duplicatingId === displayedDetail.id}
            pulse={pulse}
            onBack={() => void navigate({ search: {} })}
            onCancel={() => handleCancel(displayedDetail.id)}
            onDuplicate={() => handleDuplicate(displayedDetail.id)}
            onCopy={(index, text, btn) => handleCopy(displayedDetail.id, index, text, btn)}
          />
        ) : detailError ? (
          <div className="flex flex-col items-start gap-3 rounded-[18px] bg-card p-6">
            <p className="font-bold">Detail job gagal dimuat</p>
            <p className="text-sm text-muted-foreground">{detailError}</p>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => void fetchJobDetail(displayedId, true).catch(() => null)}
            >
              <RefreshCwIcon /> Coba lagi
            </Button>
          </div>
        ) : (
          <div className="flex min-h-64 items-center justify-center rounded-[18px] bg-card p-6 text-sm text-muted-foreground">
            <Loader2Icon className="mr-2 size-4 animate-spin" />
            Memuat detail job…
          </div>
        )}
      </main>
    </div>
  );
}

function EmptyHistory() {
  return (
    <div className="mx-auto mt-2 flex max-w-3xl flex-col gap-4">
      <div className="flex flex-col items-start gap-3 rounded-[18px] bg-card p-6">
        <div className="flex items-center gap-2.5">
          <span className="grid size-9 place-items-center rounded-full bg-chip text-foreground">
            <HistoryIcon className="size-4" />
          </span>
          <h1 className="text-base font-bold">Belum ada riwayat analisis</h1>
        </div>
        <p className="max-w-prose text-sm text-pretty text-muted-foreground">
          Semua job yang kamu jalankan di Karakter, Composer, atau Motion akan tersimpan di sini—lengkap dengan
          panel prompt, status salin, runner, dan opsi duplikat.
        </p>
        <div className="flex flex-wrap gap-2 pt-1">
          <Button asChild>
            <Link to="/composer">Mulai di Composer</Link>
          </Button>
          <Button asChild variant="secondary">
            <Link to="/character">Buka Karakter</Link>
          </Button>
          <Button asChild variant="secondary">
            <Link to="/motion">Buka Motion</Link>
          </Button>
        </div>
      </div>

      <div className="grid gap-4 md:grid-cols-3">
        {[
          ["Buka lagi", "Periksa input, pemetaan slot, dan semua panel prompt dalam mode baca saja."],
          ["Tanda disalin", "Setiap panel yang sudah disalin menyimpan cap waktu DISALIN agar tidak tertukar."],
          ["Duplikat cepat", "Jalankan ulang job lama dengan satu klik untuk membuat analisis baru."],
        ].map(([title, desc], i) => (
          <div key={title} className="flex min-h-44 flex-col rounded-[18px] bg-card p-2">
            <div className="flex h-20 items-start justify-end rounded-[14px] bg-frame p-3">
              <span className="font-numeral text-[36px] leading-none text-muted-foreground">
                {String(i + 1).padStart(2, "0")}
              </span>
            </div>
            <div className="px-3 pt-3 pb-2">
              <p className="font-bold">{title}</p>
              <p className="mt-1 text-sm text-pretty text-muted-foreground">{desc}</p>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
