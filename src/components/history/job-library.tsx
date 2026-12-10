import { Link } from "@tanstack/react-router";
import { ArchiveIcon, ArrowLeftIcon, HistoryIcon, Loader2Icon, RefreshCwIcon, XIcon } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import type { Job, JobSummary, Menu } from "@/server/contract";
import { cancelJob, duplicateJob, getJob, listJobs, markCopied } from "@/server/api";
import { GooSegments, useCopyDrip } from "@/components/goo";
import { Button } from "@/components/ui/button";
import { JobDetail } from "@/components/history/job-detail";
import { MENU_LABELS } from "@/components/history/job-helpers";
import { JobListItem } from "@/components/history/job-list-item";
import { SelectionTray } from "@/components/history/selection-tray";
import { archiveJobs, useArchiveChanged } from "@/lib/job-archive";
import { useJobSelection } from "@/lib/use-job-selection";
import { cn } from "@/lib/utils";

type MenuFilter = "all" | Menu;

const FILTERS: { id: MenuFilter; label: string }[] = [
  { id: "all", label: "Semua" },
  { id: "character", label: "Karakter" },
  { id: "composer", label: "Composer" },
  { id: "motion", label: "Motion" },
  { id: "reverse", label: "Reverse" },
];

const FILTER_ROUTES: Record<Menu, "/character" | "/composer" | "/motion" | "/reverse"> = {
  character: "/character",
  composer: "/composer",
  motion: "/motion",
  reverse: "/reverse",
};

/** The header search matches the job number, runner and prompt text. Until a job's
 *  full record loads, only the excerpt in its summary is searched. */
function matches(job: JobSummary, query: string, detail: Job | undefined) {
  const text = detail?.panels.map((p) => p.text).join(" ") ?? job.firstPromptExcerpt ?? "";
  return `job ${String(job.number).padStart(3, "0")} ${job.number} ${job.runnerLabel} ${text}`.toLowerCase().includes(query);
}

export type LibrarySearch = { job?: string | undefined; q?: string | undefined };

/** Riwayat and Arsip: the same list and detail over the two halves of the job history. */
export function JobLibrary({ archived, search, setSearch }: {
  archived: boolean;
  search: LibrarySearch;
  setSearch: (patch: LibrarySearch) => Promise<void>;
}) {
  const { job: searchJobId, q } = search;
  const query = q?.trim().toLowerCase() ?? "";
  const place = archived ? "arsip" : "riwayat";

  const [summaries, setSummaries] = useState<JobSummary[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [retryingList, setRetryingList] = useState(false);
  const [details, setDetails] = useState<Record<string, Job>>({});
  const [filter, setFilter] = useState<MenuFilter>("all");
  const [cancellingId, setCancellingId] = useState<string | null>(null);
  const [duplicatingId, setDuplicatingId] = useState<string | null>(null);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [retryingDetail, setRetryingDetail] = useState(false);
  const [pulse, setPulse] = useState(false);

  const inFlight = useRef(new Set<string>());
  const listRef = useRef<HTMLDivElement>(null);
  const backButtonRef = useRef<HTMLButtonElement>(null);
  const lastViewedIdRef = useRef<string | undefined>(undefined);
  const prevMobileShowingDetailRef = useRef(false);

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

  const retryLoadList = useCallback(async () => {
    setRetryingList(true);
    try {
      await refreshList();
    } finally {
      setRetryingList(false);
    }
  }, [refreshList]);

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

  const retryLoadDetail = useCallback(async (id: string) => {
    setDetailError(null);
    setRetryingDetail(true);
    try {
      await fetchJobDetail(id, true);
    } catch (e) {
      setDetailError(e instanceof Error ? e.message : "Detail job gagal dimuat.");
    } finally {
      setRetryingDetail(false);
    }
  }, [fetchJobDetail]);

  useEffect(() => {
    void refreshList();
  }, [refreshList]);

  useArchiveChanged(refreshList);

  const ordered = useMemo(
    () => (summaries ?? []).filter((j) => !!j.archived === archived).sort((a, b) => b.number - a.number),
    [summaries, archived],
  );

  const counts = useMemo(() => {
    const map: Record<MenuFilter, number> = { all: ordered.length, character: 0, composer: 0, motion: 0, reverse: 0 };
    for (const j of ordered) map[j.menu] += 1;
    return map;
  }, [ordered]);

  const filtered = useMemo(() => {
    const byMenu = filter === "all" ? ordered : ordered.filter((j) => j.menu === filter);
    return query ? byMenu.filter((j) => matches(j, query, details[j.id])) : byMenu;
  }, [ordered, filter, query, details]);

  // A search that finds nothing in Riwayat says how many matches sit in Arsip.
  const searchArchive = !archived && !!query && filtered.length === 0;
  const archivedJobs = useMemo(() => (summaries ?? []).filter((j) => j.archived), [summaries]);
  const archivedMatches = searchArchive ? archivedJobs.filter((j) => matches(j, query, details[j.id])).length : 0;

  const selection = useJobSelection(filtered, `${filter}|${query}`);

  function archive(jobs: JobSummary[]) {
    selection.clear();
    // The open job is leaving this list; drop it from the URL so it isn't reported missing.
    if (jobs.some((j) => j.id === searchJobId)) void setSearch({ job: undefined });
    void archiveJobs(jobs, !archived);
  }

  const missingRequestedJob = useMemo(
    () => summaries !== null && !!searchJobId && !ordered.some((j) => j.id === searchJobId),
    [summaries, searchJobId, ordered],
  );

  const displayedId = useMemo(() => {
    if (missingRequestedJob) return undefined;
    if (searchJobId && filtered.some((j) => j.id === searchJobId)) return searchJobId;
    if (searchJobId && ordered.some((j) => j.id === searchJobId)) return searchJobId;
    return filtered[0]?.id;
  }, [missingRequestedJob, searchJobId, filtered, ordered]);

  const [isDesktop, setIsDesktop] = useState(false);

  useEffect(() => {
    const mq = window.matchMedia("(min-width: 1024px)");
    const sync = () => setIsDesktop(mq.matches);
    sync();
    mq.addEventListener("change", sync);
    return () => mq.removeEventListener("change", sync);
  }, []);

  const hasDisplayedDetail = !!(displayedId && details[displayedId]);

  // Load the opened job's full record immediately when selected.
  useEffect(() => {
    if (!displayedId) {
      setDetailError(null);
      return;
    }
    if (hasDisplayedDetail) {
      setDetailError(null);
      return;
    }
    setDetailError(null);
    let alive = true;
    fetchJobDetail(displayedId, true).catch((e) => {
      if (alive) setDetailError(e instanceof Error ? e.message : "Detail job gagal dimuat.");
    });
    return () => {
      alive = false;
    };
  }, [displayedId, hasDisplayedDetail, fetchJobDetail]);

  // Hydrate visible jobs so preset labels and durations appear in the list.
  useEffect(() => {
    const missing = (searchArchive ? archivedJobs : filtered)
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
  }, [filtered, searchArchive, archivedJobs, details, fetchJobDetail]);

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
    if (cancellingId === id) return;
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
    if (duplicatingId) return;
    setDuplicatingId(id);
    try {
      const { jobId } = await duplicateJob({ data: { id } });
      await refreshList();
      await fetchJobDetail(jobId, true).catch(() => null);
            // A duplicate is a new, active job, so from Arsip there is nothing to open here.
      if (!archived) await setSearch({ job: jobId });
      toast.success(archived ? "Job diduplikasi. Hasilnya ada di Riwayat." : "Job diduplikasi dan mulai dianalisis.");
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
    } catch {
      /* clipboard copy already succeeded; keep the UI quiet */
    }
  }

  function changeFilter(next: MenuFilter) {
    setFilter(next);
    if (searchJobId) {
      const selected = ordered.find((j) => j.id === searchJobId);
      if (!selected || (next !== "all" && selected.menu !== next)) {
        void setSearch({ job: undefined });
      }
    }
  }

  const displayedDetail = displayedId ? details[displayedId] : undefined;
  const mobileShowingDetail = !!searchJobId && (summaries === null || missingRequestedJob || !!displayedId);

  useEffect(() => {
    if (searchJobId) lastViewedIdRef.current = searchJobId;
  }, [searchJobId]);

  useEffect(() => {
    const prev = prevMobileShowingDetailRef.current;
    prevMobileShowingDetailRef.current = mobileShowingDetail;
    if (typeof window === "undefined" || window.matchMedia("(min-width: 1024px)").matches) return;
    if (!prev && mobileShowingDetail) {
      window.scrollTo({ top: 0 });
      requestAnimationFrame(() => backButtonRef.current?.focus());
    } else if (prev && !mobileShowingDetail) {
      const id = lastViewedIdRef.current;
      requestAnimationFrame(() => {
        if (!id) return;
        const btn = listRef.current?.querySelector<HTMLButtonElement>(`[data-history-job-id="${CSS.escape(id)}"] [data-history-select]`);
        btn?.scrollIntoView({ block: "nearest" });
        btn?.focus();
      });
    }
  }, [mobileShowingDetail]);

  if (summaries === null && !loadError) {
    return <HistorySkeleton />;
  }

  if (loadError && ordered.length === 0) {
    return (
      <main className="px-4 pb-6 lg:px-6">
        <div role="alert" className="mx-auto mt-6 flex max-w-md flex-col items-start gap-3 rounded-[18px] bg-card p-6">
          <p className="font-bold">Riwayat tidak bisa dimuat</p>
          <p className="text-sm text-muted-foreground">{loadError}</p>
          <Button variant="secondary" disabled={retryingList} onClick={() => void retryLoadList()}>
            {retryingList ? <Loader2Icon className="animate-spin" /> : <RefreshCwIcon />}
            {retryingList ? "Memuat ulang…" : "Coba lagi"}
          </Button>
        </div>
      </main>
    );
  }

  if (ordered.length === 0 && !query) {
    return (
      <main className="px-4 pb-6 lg:px-6">
        {archived ? <EmptyArchive /> : <EmptyHistory allArchived={archivedJobs.length > 0} />}
      </main>
    );
  }

  return (
    <div className="grid min-h-[calc(100dvh-4rem)] grid-cols-1 gap-4 px-4 pb-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,30rem)] lg:pt-4 lg:pr-6 lg:pl-0">
      {overlay}
      <section
        aria-label={`Daftar ${place} job`}
        className={cn("min-w-0 flex-col gap-4 lg:flex", mobileShowingDetail ? "hidden" : "flex")}
      >
        <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
          <h1 className="text-sm font-bold">{archived ? "Arsip" : "Riwayat"}</h1>
          <GooSegments
            kind="tab"
            label="Filter menu"
            value={filter}
            className="flex max-w-full min-w-0 items-center gap-0.5 overflow-x-auto rounded-full bg-chip p-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
          >
            {FILTERS.map((item) => {
              const active = filter === item.id;
              const count = counts[item.id];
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
                    "inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full px-3 text-xs font-semibold whitespace-nowrap transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset",
                    active ? "bg-card text-foreground shadow-sm" : "text-muted-foreground hover:bg-card/50 hover:text-foreground",
                  )}
                >
                  {item.label}
                  <span
                    className={cn(
                      "min-w-5 rounded-full px-1.5 py-px text-center text-[10px] leading-4 tabular-nums transition-colors",
                      active ? "bg-primary text-primary-foreground" : "bg-card/60 text-muted-foreground",
                      count === 0 && !active && "opacity-50",
                    )}
                  >
                    {count}
                  </span>
                </button>
              );
            })}
          </GooSegments>
          {q && (
            <span className="inline-flex items-center gap-1 rounded-full bg-card py-1 pr-1 pl-3 text-xs font-semibold">
              Cari: “{q}”
              <button
                type="button"
                aria-label="Hapus pencarian"
                onClick={() => void setSearch({ q: undefined })}
                className="grid size-6 place-items-center rounded-full text-muted-foreground outline-none hover:bg-chip hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
              >
                <XIcon className="size-3.5" />
              </button>
            </span>
          )}
          <span className="ml-auto text-xs font-semibold text-muted-foreground tabular-nums">
            {filtered.length} {filter === "all" ? "job" : `job ${MENU_LABELS[filter]}`}
          </span>
        </div>

        <div ref={listRef} id="history-filtered-list" role="tabpanel" aria-labelledby={`history-filter-${filter}`} className="grid grid-cols-[repeat(auto-fill,minmax(16rem,1fr))] content-start gap-3">
          {filtered.length === 0 ? (
            query ? (
              <div className="col-span-full flex flex-col items-start gap-3 rounded-[18px] bg-card p-5">
                <p className="text-sm font-semibold">Tidak ada job yang cocok dengan “{q}”.</p>
                <p className="text-xs text-muted-foreground">Pencarian membaca nomor job, runner, dan teks prompt.</p>
                {archivedMatches > 0 && (
                  <Link to="/archive" search={{ q }} className="text-sm font-semibold underline underline-offset-4">
                    Ada {archivedMatches} hasil di Arsip
                  </Link>
                )}
                <Button variant="secondary" size="sm" onClick={() => void setSearch({ q: undefined })}>
                  Hapus pencarian
                </Button>
              </div>
            ) : (
              <div className="col-span-full flex flex-col items-start gap-3 rounded-[18px] bg-card p-5">
                <p className="text-sm font-semibold">Belum ada {place} untuk menu {MENU_LABELS[filter as Menu]}.</p>
                <p className="text-xs text-muted-foreground">Coba pilih filter lain.</p>
                <Button variant="secondary" size="sm" onClick={() => changeFilter("all")}>
                  Tampilkan semua
                </Button>
              </div>
            )
          ) : (
            filtered.map((summary) => (
              <JobListItem
                key={summary.id}
                summary={summary}
                {...(details[summary.id] ? { detail: details[summary.id] } : {})}
                selected={displayedId === summary.id}
                mobileSelected={(!!searchJobId || isDesktop) && displayedId === summary.id}
                cancelling={cancellingId === summary.id}
                duplicating={duplicatingId === summary.id}
                onSelect={() => void setSearch({ job: summary.id })}
                onCancel={() => void handleCancel(summary.id)}
                onDuplicate={() => void handleDuplicate(summary.id)}
                selection={selection}
                onArchive={() => archive([summary])}
              />
            ))
          )}
        </div>
        <SelectionTray
          jobs={selection.selected}
          archived={archived}
          onRemove={selection.toggle}
          onClear={selection.clear}
          onConfirm={() => archive(selection.selected)}
        />
      </section>

      <main
        aria-label="Detail job"
        className={cn(
          "@container min-w-0 flex-col gap-4 self-start lg:sticky lg:top-20 lg:max-h-[calc(100dvh-6rem)] lg:overflow-y-auto lg:rounded-[18px]",
          mobileShowingDetail ? "flex" : "hidden lg:flex",
        )}
      >
        {mobileShowingDetail && (
          <div className="lg:hidden">
            <Button ref={backButtonRef} variant="secondary" size="sm" onClick={() => void setSearch({ job: undefined })}>
              <ArrowLeftIcon /> Semua {place}
            </Button>
          </div>
        )}

        {missingRequestedJob ? (
          <div className="flex flex-col items-start gap-3 rounded-[18px] bg-card p-6">
            <p className="font-bold">Job tidak ditemukan</p>
            <p className="text-sm text-muted-foreground">
              {archived ? "Job ini tidak ada di Arsip." : "Job ini tidak tersedia, sudah dihapus, atau diarsipkan."}
            </p>
            {filtered[0] && (
              <Button variant="secondary" size="sm" onClick={() => void setSearch({ job: filtered[0]!.id })}>
                Buka job terbaru
              </Button>
            )}
          </div>
        ) : !displayedId ? (
          filtered.length === 0 && filter !== "all" ? (
            <div className="flex flex-col items-start gap-3 rounded-[18px] bg-card p-6">
              <p className="font-bold">Belum ada {place} untuk menu {MENU_LABELS[filter]}</p>
              <p className="text-sm text-muted-foreground">
                Pilih filter Semua untuk melihat seluruh {place}.
              </p>
              <div className="flex flex-wrap gap-2">
                <Button asChild size="sm">
                  <Link to={FILTER_ROUTES[filter]}>Buka {MENU_LABELS[filter]}</Link>
                </Button>
                <Button variant="secondary" size="sm" onClick={() => changeFilter("all")}>
                  Tampilkan semua
                </Button>
              </div>
            </div>
          ) : (
            <div className="flex flex-col items-start gap-2 rounded-[18px] bg-card p-6">
              <p className="font-bold">Tidak ada job terpilih</p>
              <p className="text-sm text-muted-foreground">Pilih salah satu job dari daftar untuk melihat panel prompt-nya.</p>
            </div>
          )
        ) : displayedDetail ? (
          <JobDetail
            key={displayedDetail.id}
            job={displayedDetail}
            duplicating={duplicatingId === displayedDetail.id}
            archived={archived}
            pulse={pulse}
            onCancel={() => handleCancel(displayedDetail.id)}
            onDuplicate={() => handleDuplicate(displayedDetail.id)}
            onCopy={(index, text, btn) => handleCopy(displayedDetail.id, index, text, btn)}
          />
        ) : detailError ? (
          <div role="alert" className="flex flex-col items-start gap-3 rounded-[18px] bg-card p-6">
            <p className="font-bold">Detail job gagal dimuat</p>
            <p className="text-sm text-muted-foreground">{detailError}</p>
            <Button
              variant="secondary"
              size="sm"
              disabled={retryingDetail}
              onClick={() => void retryLoadDetail(displayedId)}
            >
              {retryingDetail ? <Loader2Icon className="animate-spin" /> : <RefreshCwIcon />}
              {retryingDetail ? "Memuat ulang…" : "Coba lagi"}
            </Button>
          </div>
        ) : (
          <DetailSkeleton />
        )}
      </main>
    </div>
  );
}

function EmptyArchive() {
  return (
    <div className="mx-auto mt-2 flex max-w-3xl flex-col items-start gap-3 rounded-[18px] bg-card p-6">
      <div className="flex items-center gap-2.5">
        <span className="grid size-9 place-items-center rounded-full bg-chip text-foreground">
          <ArchiveIcon className="size-4" />
        </span>
        <h1 className="text-base font-bold">Arsip masih kosong</h1>
      </div>
      <p className="max-w-prose text-sm text-pretty text-muted-foreground">
        Job yang kamu arsipkan disembunyikan dari Riwayat dan disimpan di sini sampai dikembalikan.
      </p>
      <Button asChild variant="secondary">
        <Link to="/history">Buka Riwayat</Link>
      </Button>
    </div>
  );
}

function EmptyHistory({ allArchived }: { allArchived: boolean }) {
  return (
    <div className="mx-auto mt-2 flex max-w-3xl flex-col gap-4">
      <div className="flex flex-col items-start gap-3 rounded-[18px] bg-card p-6">
        <div className="flex items-center gap-2.5">
          <span className="grid size-9 place-items-center rounded-full bg-chip text-foreground">
            <HistoryIcon className="size-4" />
          </span>
          <h1 className="text-base font-bold">{allArchived ? "Semua job sudah diarsipkan" : "Belum ada riwayat analisis"}</h1>
        </div>
        <p className="max-w-prose text-sm text-pretty text-muted-foreground">
          Semua job yang kamu jalankan di Karakter, Composer, Motion, atau Reverse akan tersimpan di sini—lengkap dengan
          panel prompt, status salin, runner, dan opsi duplikat.
        </p>
        <div className="flex flex-wrap gap-2 pt-1">
          {allArchived && (
            <Button asChild variant="secondary">
              <Link to="/archive">Buka Arsip</Link>
            </Button>
          )}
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

      <div className="grid gap-4 lg:grid-cols-3">
        {[
          ["Buka lagi", "Periksa input, pemetaan slot, dan semua panel prompt dalam mode baca saja."],
          ["Tanda disalin", "Setiap panel yang sudah disalin menyimpan cap waktu DISALIN agar tidak tertukar."],
          ["Duplikat cepat", "Jalankan ulang job lama dengan satu klik untuk membuat analisis baru."],
        ].map(([title, desc], i) => (
          <div key={title} className="flex min-h-56 flex-col rounded-[18px] bg-card p-2">
            <div className="flex h-24 items-start justify-end rounded-[14px] bg-frame p-3">
              <span className="font-numeral text-[44px] leading-none text-muted-foreground">
                {String(i + 1).padStart(2, "0")}
              </span>
            </div>
            <div className="px-3 pt-4 pb-2">
              <p className="font-bold">{title}</p>
              <p className="mt-1 text-sm text-pretty text-muted-foreground">{desc}</p>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

function HistorySkeleton() {
  return (
    <div role="status" className="grid min-h-[calc(100dvh-4rem)] grid-cols-1 gap-4 px-4 pb-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,30rem)] lg:pt-4 lg:pr-6 lg:pl-0">
      <span className="sr-only">Memuat riwayat…</span>
      <div aria-hidden className="grid grid-cols-[repeat(auto-fill,minmax(16rem,1fr))] content-start gap-3">
        <div className="flex animate-pulse flex-col gap-3 rounded-[18px] bg-card p-4">
          <div className="flex items-center justify-between">
            <div className="h-4 w-16 rounded-full bg-chip" />
            <div className="h-3 w-12 rounded-full bg-chip" />
          </div>
          <div className="h-9 rounded-[16px] bg-chip" />
        </div>
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="flex animate-pulse flex-col gap-3 rounded-[18px] bg-card p-3.5">
            <div className="flex items-center justify-between gap-2">
              <div className="h-5 w-36 rounded-full bg-chip" />
              <div className="h-5 w-16 rounded-full bg-chip" />
            </div>
            <div className="flex items-start gap-2.5">
              <div className="h-12 w-9 shrink-0 rounded-[8px] bg-frame" />
              <div className="flex-1 space-y-2 pt-0.5">
                <div className="h-3 w-11/12 rounded-full bg-chip" />
                <div className="h-3 w-3/4 rounded-full bg-chip" />
              </div>
            </div>
            <div className="flex items-center justify-between pt-1">
              <div className="h-3 w-28 rounded-full bg-chip" />
              <div className="h-7 w-20 rounded-full bg-chip" />
            </div>
          </div>
        ))}
      </div>
      <div aria-hidden className="hidden flex-col gap-4 lg:flex">
        <DetailSkeletonBody />
      </div>
    </div>
  );
}

function DetailSkeleton() {
  return (
    <div role="status" className="flex flex-col gap-4">
      <span className="sr-only">Memuat detail job…</span>
      <div aria-hidden className="flex flex-col gap-4">
        <DetailSkeletonBody />
      </div>
    </div>
  );
}

function DetailSkeletonBody() {
  return (
    <>
      <div className="flex animate-pulse flex-col gap-4 rounded-[18px] bg-card p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-2">
            <div className="h-6 w-56 rounded-full bg-chip" />
            <div className="h-4 w-40 rounded-full bg-chip" />
          </div>
          <div className="flex gap-2">
            <div className="h-7 w-24 rounded-full bg-chip" />
            <div className="h-7 w-32 rounded-full bg-chip" />
          </div>
        </div>
        <div className="flex items-start gap-3 rounded-[14px] bg-frame p-3.5">
          <div className="aspect-[3/4] w-[72px] shrink-0 rounded-[10px] bg-chip" />
          <div className="flex-1 space-y-2">
            <div className="h-5 w-48 rounded-full bg-chip" />
            <div className="h-5 w-64 rounded-full bg-chip" />
          </div>
        </div>
      </div>
      <div className="grid gap-4 @3xl:grid-cols-2">
        {[0, 1].map((i) => (
          <div key={i} className="flex min-h-72 animate-pulse flex-col overflow-hidden rounded-[18px] bg-card">
            <div className="m-2 mb-0 h-36 rounded-[14px] bg-frame" />
            <div className="space-y-2.5 p-5">
              <div className="h-3 w-11/12 rounded-full bg-chip" />
              <div className="h-3 w-full rounded-full bg-chip" />
              <div className="h-3 w-4/5 rounded-full bg-chip" />
              <div className="h-3 w-2/3 rounded-full bg-chip" />
            </div>
          </div>
        ))}
      </div>
    </>
  );
}
