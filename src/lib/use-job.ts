// Polls a job while it runs or while one of its images is generating. Both run in the
// background on the server; the page only asks for the latest state.

import { useCallback, useEffect, useRef, useState } from "react";
import { DEFAULT_LOCALE, intlLocale, translate, type Locale } from "@/core/locale";
import type { Job } from "@/server/contract";
import { getJob } from "@/server/api";
import { jobIsBusy } from "@/lib/imagegen";
import { useJobRenamed, withJobName } from "@/lib/job-rename";

export function useJob(jobId: string | undefined) {
  const [job, setJob] = useState<Job | null>(null);
  const [failedId, setFailedId] = useState<string>();
  // Bumped to start polling again, e.g. after asking for an image on a finished job.
  const [watchCount, setWatchCount] = useState(0);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  const load = useCallback(async () => {
    if (!jobId) return null;
    setFailedId(undefined);
    try {
      const j = await getJob({ data: { id: jobId } });
      setJob(j);
      return j;
    } catch (e) {
      setFailedId(jobId);
      throw e;
    }
  }, [jobId]);

  useEffect(() => {
    if (!jobId) {
      setJob(null);
      return;
    }
    let alive = true;
    let running = false;
    const tick = async () => {
      const j = await load().catch(() => null);
      if (j) running = jobIsBusy(j);
      // One failed fetch must not end polling of a running job; back off and ask again.
      if (alive && running) timer.current = setTimeout(tick, j ? 900 : 3000);
    };
    void tick();
    return () => {
      alive = false;
      clearTimeout(timer.current);
    };
  }, [jobId, load, watchCount]);

  useJobRenamed((renamed) => setJob((prev) => prev && withJobName(prev, renamed)));

  // The previous job stays in state while the next one loads; never show it under a new address.
  const current = job && job.id === jobId ? job : null;
  const watch = useCallback(() => setWatchCount((n) => n + 1), []);
  return { job: current, setJob, reload: load, watch, loadFailed: !current && !!jobId && failedId === jobId };
}

/** "41 dtk" / "41s", "1 mnt 05 dtk" / "1m 05s" */
export function formatDuration(ms: number | undefined, locale: Locale = DEFAULT_LOCALE) {
  if (ms === undefined) return "";
  const s = Math.round(ms / 1000);
  if (locale === "id") {
    return s < 60 ? `${s} dtk` : `${Math.floor(s / 60)} mnt ${String(s % 60).padStart(2, "0")} dtk`;
  }
  return s < 60 ? `${s}s` : `${Math.floor(s / 60)}m ${String(s % 60).padStart(2, "0")}s`;
}

export function formatTokens(n: number | undefined, locale: Locale = DEFAULT_LOCALE) {
  return n === undefined ? undefined : n.toLocaleString(intlLocale(locale));
}

export function jobNumber(n: number | undefined) {
  return n === undefined ? "—" : String(n).padStart(3, "0");
}

export function clockTime(iso: string, locale: Locale = DEFAULT_LOCALE) {
  const formatted = new Date(iso).toLocaleTimeString(intlLocale(locale), { hour: "2-digit", minute: "2-digit" });
  return translate(locale, formatted.replace(".", ":"), formatted);
}
