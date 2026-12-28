import { ConfirmDialog } from "@/components/confirm-dialog";
import { DeleteRejectionsNotice } from "@/components/delete-rejections";
import { FilterTabs, filterTabId } from "@/components/filter-tabs";
import { useDesktop } from "@/lib/use-desktop";
import { Link, useNavigate } from "@tanstack/react-router";
import { ArchiveIcon, ArrowLeftIcon, HistoryIcon, Loader2Icon, RefreshCwIcon, Trash2Icon, XIcon } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import type { Job, JobSummary, Menu } from "@/server/contract";
import { cancelJob, duplicateJob, getJob, listJobs, markCopied } from "@/server/api";
import { useCopyDrip } from "@/components/goo";
import { Button } from "@/components/ui/button";
import { JobDetail } from "@/components/history/job-detail";
import { PreviewGroup } from "@/components/workspace/image-preview";
import { menuLabel } from "@/components/history/job-helpers";
import { JobListItem } from "@/components/history/job-list-item";
import { RenameJobDialog } from "@/components/history/rename-job-dialog";
import { canPickJob, JobSelectionTray } from "@/components/history/job-selection-tray";
import { useDeleteJobs } from "@/components/history/use-delete-jobs";
import { archiveJobs, useArchiveChanged } from "@/lib/job-archive";
import { jobIsBusy } from "@/lib/imagegen";
import { useJobRenamed, withJobName } from "@/lib/job-rename";
import { useLocale } from "@/lib/locale";
import { useRunner } from "@/lib/runner-context";
import { useSelection } from "@/lib/use-selection";
import { cn } from "@/lib/utils";

type MenuFilter = "all" | Menu;

const FILTER_ROUTES: Record<Menu, "/character" | "/composer" | "/motion" | "/reverse"> = {
  character: "/character",
  composer: "/composer",
  motion: "/motion",
  reverse: "/reverse",
};

/** The header search matches the job name, number, runner and prompt text. Until a job's
 *  full record loads, only the excerpt in its summary is searched. */
function matches(job: JobSummary, query: string, detail: Job | undefined) {
  const text = detail?.panels.map((p) => p.text).join(" ") ?? job.firstPromptExcerpt ?? "";
  return `${job.name ?? ""} job ${String(job.number).padStart(3, "0")} ${job.number} ${job.runnerLabel} ${text}`.toLowerCase().includes(query);
}

export type LibrarySearch = { job?: string | undefined; q?: string | undefined };

/** History and Archive: the same list and detail over the two halves of the job history. */
export function JobLibrary({ archived, search, setSearch }: {
  archived: boolean;
  search: LibrarySearch;
  setSearch: (patch: LibrarySearch) => Promise<void>;
}) {
  const { locale, t } = useLocale();
  const { selection: runner } = useRunner();
  const navigate = useNavigate();
  const tRef = useRef(t);
  tRef.current = t;
  const filters: { id: MenuFilter; label: string }[] = [
    { id: "all", label: t("Semua", "All") },
    { id: "character", label: t("Karakter", "Character") },
    { id: "composer", label: "Composer" },
    { id: "motion", label: "Motion" },
    { id: "reverse", label: "Reverse" },
  ];
  const { job: searchJobId, q } = search;
  const query = q?.trim().toLowerCase() ?? "";
  const place = archived ? t("arsip", "archive") : t("riwayat", "history");

  const [summaries, setSummaries] = useState<JobSummary[] | null>(null);
  const [rawLoadError, setRawLoadError] = useState<{ message?: string } | null>(null);
  const [retryingList, setRetryingList] = useState(false);
  const [details, setDetails] = useState<Record<string, Job>>({});
  const [filter, setFilter] = useState<MenuFilter>("all");
  const [cancellingId, setCancellingId] = useState<string | null>(null);
  const [duplicatingId, setDuplicatingId] = useState<string | null>(null);
  const [renaming, setRenaming] = useState<JobSummary | null>(null);
  const [rawDetailError, setRawDetailError] = useState<{ message?: string } | null>(null);
  const [retryingDetail, setRetryingDetail] = useState(false);
  const [pulse, setPulse] = useState(false);

  const inFlight = useRef(new Set<string>());
  const listRef = useRef<HTMLDivElement>(null);
  const detailRef = useRef<HTMLElement>(null);
  const backButtonRef = useRef<HTMLButtonElement>(null);
  const lastViewedIdRef = useRef<string | undefined>(undefined);
  const prevMobileShowingDetailRef = useRef(false);

  const refreshList = useCallback(async () => {
    try {
      const rows = await listJobs();
      setSummaries(rows);
      setRawLoadError(null);
      return rows;
    } catch (e) {
      setRawLoadError(e instanceof Error && e.message ? { message: e.message } : {});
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
    setRawDetailError(null);
    setRetryingDetail(true);
    try {
      await fetchJobDetail(id, true);
    } catch (e) {
      setRawDetailError(e instanceof Error && e.message ? { message: e.message } : {});
    } finally {
      setRetryingDetail(false);
    }
  }, [fetchJobDetail]);

  const loadError = rawLoadError ? (rawLoadError.message ?? t("Riwayat job gagal dimuat.", "Could not load job history.")) : null;
  const detailError = rawDetailError ? (rawDetailError.message ?? t("Detail job gagal dimuat.", "Could not load job details.")) : null;

  useEffect(() => {
    void refreshList();
  }, [refreshList]);

  useArchiveChanged(refreshList);
  useJobRenamed((renamed) => setSummaries((rows) => rows && rows.map((row) => withJobName(row, renamed))));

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

  const selection = useSelection(filtered, { resetKey: `${filter}|${query}`, canPick: canPickJob });

  function archive(jobs: JobSummary[]) {
    selection.clear();
    // The open job is leaving this list; drop it from the URL so it isn't reported missing.
    if (jobs.some((j) => j.id === searchJobId)) void setSearch({ job: undefined });
    void archiveJobs(jobs, !archived, locale);
  }

  const deletion = useDeleteJobs((ids) => {
    selection.clear();
    if (searchJobId && ids.includes(searchJobId)) void setSearch({ job: undefined });
  });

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

  const isDesktop = useDesktop();

  const hasDisplayedDetail = !!(displayedId && details[displayedId]);

  // Load the opened job's full record immediately when selected.
  useEffect(() => {
    if (!displayedId) {
      setRawDetailError(null);
      return;
    }
    if (hasDisplayedDetail) {
      setRawDetailError(null);
      return;
    }
    setRawDetailError(null);
    let alive = true;
    fetchJobDetail(displayedId, true).catch((e) => {
      if (alive) setRawDetailError(e instanceof Error && e.message ? { message: e.message } : {});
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

  // Poll while any job in the list is running or generating an image.
  const runningIds = useMemo(
    () =>
      ordered
        .filter((j) => (details[j.id] ? jobIsBusy(details[j.id]!) : j.status === "running"))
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
      toast.success(t("Analisis dibatalkan.", "Analysis cancelled."));
    } catch (e) {
      toast.error(e instanceof Error ? e.message : t("Job gagal dibatalkan.", "Could not cancel job."));
    } finally {
      setCancellingId(null);
    }
  }

  async function handleDuplicate(id: string) {
    if (duplicatingId) return;
    const source = summaries?.find((j) => j.id === id);
    // Deleted media cannot be analysed again: open the menu with the job's settings and an empty slot to fill.
    if (source?.thumbnails.some((media) => media.deleted)) {
      await navigate({ to: FILTER_ROUTES[source.menu], search: { job: id } });
      toast.info(t("Sebagian media job ini sudah dihapus. Isi slot yang kosong, lalu analisis ulang untuk membuat job baru.", "Some of this job's media was deleted. Fill the empty slot, then re-analyze to create a new job."));
      return;
    }
    if (!runner) {
      toast.error(t("Belum ada agent. Siapkan di Pengaturan.", "No agent yet. Set one up in Settings."));
      return;
    }
    setDuplicatingId(id);
    try {
      const { jobId } = await duplicateJob({ data: { id, runner } });
      await refreshList();
      await fetchJobDetail(jobId, true).catch(() => null);
      // A duplicate is a new, active job, so from Archive there is nothing to open here.
      if (!archived) await setSearch({ job: jobId });
      toast.success(archived ? t("Job diduplikasi. Hasilnya ada di Riwayat.", "Job duplicated. Find the result in History.") : t("Job diduplikasi dan mulai dianalisis.", "Job duplicated and analysis started."));
    } catch (e) {
      toast.error(e instanceof Error ? e.message : t("Job gagal diduplikasi.", "Could not duplicate job."));
    } finally {
      setDuplicatingId(null);
    }
  }

  async function handleCopy(jobId: string, index: number, text: string, button: HTMLElement) {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      toast.error(t("Clipboard tidak bisa diakses browser.", "Browser cannot access clipboard."));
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
        const card = listRef.current?.querySelector<HTMLElement>(`[data-history-job-id="${CSS.escape(id)}"]`);
        card?.scrollIntoView({ block: "center" });
        card?.querySelector<HTMLButtonElement>("[data-history-select]")?.focus({ preventScroll: true });
      });
    }
  }, [mobileShowingDetail]);

  // On desktop the list and detail sit side by side: a newly opened job starts its detail at
  // the top and keeps its card in view (a duplicate lands at the top of the list).
  useEffect(() => {
    if (!displayedId || !isDesktop) return;
    detailRef.current?.scrollTo({ top: 0 });
    listRef.current
      ?.querySelector<HTMLElement>(`[data-history-job-id="${CSS.escape(displayedId)}"]`)
      ?.scrollIntoView({ block: "nearest" });
  }, [displayedId, isDesktop]);

  if (summaries === null && !loadError) {
    return <HistorySkeleton />;
  }

  if (loadError && ordered.length === 0) {
    return (
      <main className="px-4 pb-6 lg:px-6">
        <div role="alert" className="mx-auto mt-6 flex max-w-md flex-col items-start gap-3 rounded-[18px] bg-card p-6">
          <p className="font-bold">{t("Riwayat tidak bisa dimuat", "Could not load history")}</p>
          <p className="text-sm text-muted-foreground">{loadError}</p>
          <Button variant="secondary" disabled={retryingList} onClick={() => void retryLoadList()}>
            {retryingList ? <Loader2Icon className="animate-spin" /> : <RefreshCwIcon />}
            {retryingList ? t("Memuat ulang…", "Reloading…") : t("Coba lagi", "Try again")}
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
        aria-label={t(`Daftar ${place} job`, `Job ${place} list`)}
        className={cn("min-w-0 flex-col gap-4 lg:flex", mobileShowingDetail ? "hidden" : "flex")}
      >
        <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
          <h1 className="text-sm font-bold">{archived ? t("Arsip", "Archive") : t("Riwayat", "History")}</h1>
          <FilterTabs label={t("Filter menu", "Filter by menu")} value={filter} filters={filters} counts={counts} onChange={changeFilter} panelId="history-filtered-list" history />
          {q && (
            <span className="inline-flex items-center gap-1 rounded-full bg-card py-1 pr-1 pl-3 text-xs font-semibold">
              {t("Cari:", "Search:")} “{q}”
              <button
                type="button"
                aria-label={t("Hapus pencarian", "Clear search")}
                onClick={() => void setSearch({ q: undefined })}
                className="grid size-6 place-items-center rounded-full text-muted-foreground outline-none hover:bg-chip hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
              >
                <XIcon className="size-3.5" />
              </button>
            </span>
          )}
          <div className="ml-auto flex items-center gap-4">
            <span className="text-xs font-semibold text-muted-foreground tabular-nums">
              {filtered.length}{" "}
              {filter === "all"
                ? t("job", filtered.length === 1 ? "job" : "jobs")
                : t(`job ${menuLabel(filter, locale)}`, `${menuLabel(filter, locale)} ${filtered.length === 1 ? "job" : "jobs"}`)}
            </span>
            {archived && (
              <Button variant="secondary" size="sm" disabled={deletion.busy} onClick={() => deletion.requestDelete(ordered, true)}>
                <Trash2Icon /> {t("Kosongkan Arsip", "Empty Archive")}
              </Button>
            )}
          </div>
        </div>
        {deletion.rejections && <DeleteRejectionsNotice rejections={deletion.rejections} onDismiss={deletion.dismissRejections} />}

        <div ref={listRef} id="history-filtered-list" role="tabpanel" aria-labelledby={filterTabId("history-filtered-list", filter)} className="grid grid-cols-[repeat(auto-fill,minmax(16rem,1fr))] content-start gap-3">
          {filtered.length === 0 ? (
            query ? (
              <div className="col-span-full flex flex-col items-start gap-3 rounded-[18px] bg-card p-5">
                <p className="text-sm font-semibold">{t(`Tidak ada job yang cocok dengan “${q}”.`, `No jobs match “${q}”.`)}</p>
                <p className="text-xs text-muted-foreground">{t("Pencarian membaca nomor job, runner, dan teks prompt.", "Search checks job number, runner, and prompt text.")}</p>
                {archivedMatches > 0 && (
                  <Link to="/archive" search={{ q }} className="text-sm font-semibold underline underline-offset-4">
                    {t(`Ada ${archivedMatches} hasil di Arsip`, `${archivedMatches} ${archivedMatches === 1 ? "result" : "results"} in Archive`)}
                  </Link>
                )}
                <Button variant="secondary" size="sm" onClick={() => void setSearch({ q: undefined })}>
                  {t("Hapus pencarian", "Clear search")}
                </Button>
              </div>
            ) : (
              <div className="col-span-full flex flex-col items-start gap-3 rounded-[18px] bg-card p-5">
                <p className="text-sm font-semibold">{t(`Belum ada ${place} untuk menu ${menuLabel(filter as Menu, locale)}.`, `No ${place} entries for ${menuLabel(filter as Menu, locale)} yet.`)}</p>
                <p className="text-xs text-muted-foreground">{t("Coba pilih filter lain.", "Try another filter.")}</p>
                <Button variant="secondary" size="sm" onClick={() => changeFilter("all")}>
                  {t("Tampilkan semua", "Show all")}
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
                onRename={() => setRenaming(summary)}
                onArchive={() => archive([summary])}
                onDelete={archived ? () => deletion.requestDelete([summary]) : undefined}
              />
            ))
          )}
        </div>
        <JobSelectionTray selection={selection} archived={archived} onArchive={archive} onDelete={archived ? deletion.requestDelete : undefined} />
        <RenameJobDialog job={renaming} onClose={() => setRenaming(null)} />
        <ConfirmDialog request={deletion.confirm} onCancel={deletion.closeConfirm} />
      </section>

      <main
        ref={detailRef}
        aria-label={t("Detail job", "Job details")}
        className={cn(
          "@container min-w-0 flex-col gap-4 self-start lg:sticky-panel lg:rounded-[18px]",
          mobileShowingDetail ? "flex" : "hidden lg:flex",
        )}
      >
        {mobileShowingDetail && (
          <div className="lg:hidden">
            <Button ref={backButtonRef} variant="secondary" size="sm" onClick={() => void setSearch({ job: undefined })}>
              <ArrowLeftIcon /> {archived ? t("Semua arsip", "All archive") : t("Semua riwayat", "All history")}
            </Button>
          </div>
        )}

        {missingRequestedJob ? (
          <div className="flex flex-col items-start gap-3 rounded-[18px] bg-card p-6">
            <p className="font-bold">{t("Job tidak ditemukan", "Job not found")}</p>
            <p className="text-sm text-muted-foreground">
              {archived ? t("Job ini tidak ada di Arsip.", "This job is not in Archive.") : t("Job ini tidak tersedia, sudah dihapus, atau diarsipkan.", "This job is unavailable, deleted, or archived.")}
            </p>
            {filtered[0] && (
              <Button variant="secondary" size="sm" onClick={() => void setSearch({ job: filtered[0]!.id })}>
                {t("Buka job terbaru", "Open latest job")}
              </Button>
            )}
          </div>
        ) : !displayedId ? (
          filtered.length === 0 && filter !== "all" ? (
            <div className="flex flex-col items-start gap-3 rounded-[18px] bg-card p-6">
              <p className="font-bold">{t(`Belum ada ${place} untuk menu ${menuLabel(filter, locale)}`, `No ${place} entries for ${menuLabel(filter, locale)} yet`)}</p>
              <p className="text-sm text-muted-foreground">
                {t(`Pilih filter Semua untuk melihat seluruh ${place}.`, `Select the All filter to view all ${place} items.`)}
              </p>
              <div className="flex flex-wrap gap-2">
                <Button asChild size="sm">
                  <Link to={FILTER_ROUTES[filter]}>{t(`Buka ${menuLabel(filter, locale)}`, `Open ${menuLabel(filter, locale)}`)}</Link>
                </Button>
                <Button variant="secondary" size="sm" onClick={() => changeFilter("all")}>
                  {t("Tampilkan semua", "Show all")}
                </Button>
              </div>
            </div>
          ) : (
            <div className="flex flex-col items-start gap-2 rounded-[18px] bg-card p-6">
              <p className="font-bold">{t("Tidak ada job terpilih", "No job selected")}</p>
              <p className="text-sm text-muted-foreground">{t("Pilih salah satu job dari daftar untuk melihat panel prompt-nya.", "Select a job from the list to view its prompt panels.")}</p>
            </div>
          )
        ) : displayedDetail ? (
          <PreviewGroup>
            <JobDetail
              key={displayedDetail.id}
              job={displayedDetail}
              duplicating={duplicatingId === displayedDetail.id}
              archived={archived}
              pulse={pulse}
              onCancel={() => handleCancel(displayedDetail.id)}
              onDuplicate={() => handleDuplicate(displayedDetail.id)}
              onCopy={(index, text, btn) => handleCopy(displayedDetail.id, index, text, btn)}
              onRefresh={() => void fetchJobDetail(displayedDetail.id, true).catch(() => null)}
            />
          </PreviewGroup>
        ) : detailError ? (
          <div role="alert" className="flex flex-col items-start gap-3 rounded-[18px] bg-card p-6">
            <p className="font-bold">{t("Detail job gagal dimuat", "Could not load job details")}</p>
            <p className="text-sm text-muted-foreground">{detailError}</p>
            <Button
              variant="secondary"
              size="sm"
              disabled={retryingDetail}
              onClick={() => void retryLoadDetail(displayedId)}
            >
              {retryingDetail ? <Loader2Icon className="animate-spin" /> : <RefreshCwIcon />}
              {retryingDetail ? t("Memuat ulang…", "Reloading…") : t("Coba lagi", "Try again")}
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
  const { t } = useLocale();
  return (
    <div className="mx-auto mt-2 flex max-w-3xl flex-col items-start gap-3 rounded-[18px] bg-card p-6">
      <div className="flex items-center gap-2.5">
        <span className="grid size-9 place-items-center rounded-full bg-chip text-foreground">
          <ArchiveIcon className="size-4" />
        </span>
        <h1 className="text-base font-bold">{t("Arsip masih kosong", "Archive is empty")}</h1>
      </div>
      <p className="max-w-prose text-sm text-pretty text-muted-foreground">
        {t("Job yang kamu arsipkan disembunyikan dari Riwayat dan disimpan di sini sampai dikembalikan atau dihapus permanen.", "Archived jobs are hidden from History and kept here until restored or permanently deleted.")}
      </p>
      <Button asChild variant="secondary">
        <Link to="/history">{t("Buka Riwayat", "Open History")}</Link>
      </Button>
    </div>
  );
}

function EmptyHistory({ allArchived }: { allArchived: boolean }) {
  const { t } = useLocale();
  return (
    <div className="mx-auto mt-2 flex max-w-3xl flex-col gap-4">
      <div className="flex flex-col items-start gap-3 rounded-[18px] bg-card p-6">
        <div className="flex items-center gap-2.5">
          <span className="grid size-9 place-items-center rounded-full bg-chip text-foreground">
            <HistoryIcon className="size-4" />
          </span>
          <h1 className="text-base font-bold">{allArchived ? t("Semua job sudah diarsipkan", "All jobs are archived") : t("Belum ada riwayat analisis", "No analysis history yet")}</h1>
        </div>
        <p className="max-w-prose text-sm text-pretty text-muted-foreground">
          {t(
            "Semua job yang kamu jalankan di Karakter, Composer, Motion, atau Reverse akan tersimpan di sini—lengkap dengan panel prompt, status salin, runner, dan opsi duplikat.",
            "Every job you run in Character, Composer, Motion, or Reverse is saved here—with prompt panels, copy status, runner info, and duplicate actions.",
          )}
        </p>
        <div className="flex flex-wrap gap-2 pt-1">
          {allArchived && (
            <Button asChild variant="secondary">
              <Link to="/archive">{t("Buka Arsip", "Open Archive")}</Link>
            </Button>
          )}
          <Button asChild>
            <Link to="/composer">{t("Mulai di Composer", "Start in Composer")}</Link>
          </Button>
          <Button asChild variant="secondary">
            <Link to="/character">{t("Buka Karakter", "Open Character")}</Link>
          </Button>
          <Button asChild variant="secondary">
            <Link to="/motion">{t("Buka Motion", "Open Motion")}</Link>
          </Button>
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        {[
          [t("Buka lagi", "Reopen"), t("Periksa input, pemetaan slot, dan semua panel prompt dalam mode baca saja.", "Inspect inputs, slot mapping, and all prompt panels in read-only mode.")],
          [t("Tanda disalin", "Copy stamp"), t("Setiap panel yang sudah disalin menyimpan cap waktu DISALIN agar tidak tertukar.", "Each copied panel records a COPIED timestamp so you never lose track.")],
          [t("Duplikat cepat", "Quick duplicate"), t("Jalankan ulang job lama dengan satu klik untuk membuat analisis baru.", "Re-run an older job in one click to create a fresh analysis.")],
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
  const { t } = useLocale();
  return (
    <div role="status" className="grid min-h-[calc(100dvh-4rem)] grid-cols-1 gap-4 px-4 pb-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,30rem)] lg:pt-4 lg:pr-6 lg:pl-0">
      <span className="sr-only">{t("Memuat riwayat…", "Loading history…")}</span>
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
  const { t } = useLocale();
  return (
    <div role="status" className="flex flex-col gap-4">
      <span className="sr-only">{t("Memuat detail job…", "Loading job details…")}</span>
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
