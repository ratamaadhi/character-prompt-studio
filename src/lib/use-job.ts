// Polls a job while it runs. Jobs run in the background on the server; the page
// only asks for the latest state.

import { useCallback, useEffect, useRef, useState } from "react";
import type { Job } from "@/server/contract";
import { getJob } from "@/server/api";
import { useJobRenamed, withJobName } from "@/lib/job-rename";

export function useJob(jobId: string | undefined) {
  const [job, setJob] = useState<Job | null>(null);
  const [failedId, setFailedId] = useState<string>();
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
      if (j) running = j.status === "running";
      // One failed fetch must not end polling of a running job; back off and ask again.
      if (alive && running) timer.current = setTimeout(tick, j ? 900 : 3000);
    };
    void tick();
    return () => {
      alive = false;
      clearTimeout(timer.current);
    };
  }, [jobId, load]);

  useJobRenamed((renamed) => setJob((prev) => prev && withJobName(prev, renamed)));

  // The previous job stays in state while the next one loads; never show it under a new address.
  const current = job && job.id === jobId ? job : null;
  return { job: current, setJob, reload: load, loadFailed: !current && !!jobId && failedId === jobId };
}

/** "41 dtk", "1 mnt 05 dtk" */
export function formatDuration(ms: number | undefined) {
  if (ms === undefined) return "";
  const s = Math.round(ms / 1000);
  return s < 60 ? `${s} dtk` : `${Math.floor(s / 60)} mnt ${String(s % 60).padStart(2, "0")} dtk`;
}

export function formatTokens(n: number | undefined) {
  return n === undefined ? undefined : n.toLocaleString("id-ID");
}

export function jobNumber(n: number | undefined) {
  return n === undefined ? "—" : String(n).padStart(3, "0");
}

export function clockTime(iso: string) {
  return new Date(iso).toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit" }).replace(".", ":");
}
