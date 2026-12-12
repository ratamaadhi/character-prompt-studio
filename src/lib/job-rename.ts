import { useEffect, useRef } from "react";
import { renameJob } from "@/server/api";

/** Fired after a job is renamed, so every list and header on screen shows the new name without a reload. */
const EVENT = "prompt-studio:job-rename";

export type JobRenamed = { id: string; name: string | null };

export function useJobRenamed(onRenamed: (renamed: JobRenamed) => void) {
  const handler = useRef(onRenamed);
  handler.current = onRenamed;
  useEffect(() => {
    const listener = (event: Event) => handler.current((event as CustomEvent<JobRenamed>).detail);
    window.addEventListener(EVENT, listener);
    return () => window.removeEventListener(EVENT, listener);
  }, []);
}

/** Copies the renamed job's name onto a job or summary; an empty name removes the field. */
export function withJobName<T extends { id: string; name?: string }>(job: T, renamed: JobRenamed): T {
  if (job.id !== renamed.id) return job;
  const { name: _, ...rest } = job;
  return (renamed.name ? { ...rest, name: renamed.name } : rest) as T;
}

/** Saves the name (empty clears it) and tells the rest of the page. */
export async function saveJobName(id: string, name: string) {
  const saved = await renameJob({ data: { id, name } });
  window.dispatchEvent(new CustomEvent<JobRenamed>(EVENT, { detail: { id, name: saved } }));
  return saved;
}
