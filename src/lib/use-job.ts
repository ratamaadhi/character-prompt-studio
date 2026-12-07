// Polls a job while it runs. Jobs run in the background on the server; the page
// only asks for the latest state.

import { useCallback, useEffect, useRef, useState } from "react";
import type { Job } from "@/server/contract";
import { getJob } from "@/server/api";

export function useJob(jobId: string | undefined) {
  const [job, setJob] = useState<Job | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  const load = useCallback(async () => {
    if (!jobId) return null;
    const j = await getJob({ data: { id: jobId } });
    setJob(j);
    return j;
  }, [jobId]);

  useEffect(() => {
    if (!jobId) {
      setJob(null);
      return;
    }
    let alive = true;
    const tick = async () => {
      const j = await load().catch(() => null);
      if (alive && j?.status === "running") timer.current = setTimeout(tick, 900);
    };
    void tick();
    return () => {
      alive = false;
      clearTimeout(timer.current);
    };
  }, [jobId, load]);

  return { job, setJob, reload: load };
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
