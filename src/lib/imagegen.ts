// Image generation through the user's Codex (D22): client state shared by every prompt panel.
import { useEffect, useSyncExternalStore } from "react";
import { DEFAULT_LOCALE, translate, type Locale } from "@/core/locale";
import { availabilityReason } from "@/core/runner/imagegen-availability";
import { getImagegenStatus } from "@/server/api";
import type { Generation, ImageRatio, ImagegenStatus, Job, Menu } from "@/server/contract";

export { panelName } from "./imagegen-names";

export const RATIO_OPTIONS: { id: ImageRatio; label: string }[] = [
  { id: "auto", label: "Otomatis" },
  { id: "1:1", label: "1:1" },
  { id: "2:3", label: "2:3" },
  { id: "3:2", label: "3:2" },
  { id: "9:16", label: "9:16" },
  { id: "16:9", label: "16:9" },
];

export function ratioLabel(id: ImageRatio, locale: Locale = DEFAULT_LOCALE): string {
  if (id === "auto") return translate(locale, "Otomatis", "Auto");
  return RATIO_OPTIONS.find((r) => r.id === id)?.label ?? id;
}

export function isActiveGeneration(g: Generation) {
  return g.status === "queued" || g.status === "running";
}

/** A job is worth polling while it runs or while one of its images is queued or generating. */
export function jobIsBusy(job: Pick<Job, "status" | "generations">) {
  return job.status === "running" || (job.generations ?? []).some(isActiveGeneration);
}

// ---------- Status, shared by every panel on the page ----------

let status: ImagegenStatus | null = null;
let loading: Promise<ImagegenStatus> | null = null;
const listeners = new Set<() => void>();

function publish(next: ImagegenStatus) {
  status = next;
  for (const listener of listeners) listener();
}

/** Loads once per page; `refresh` asks the server to check Codex again (Pengaturan). */
export function loadImagegenStatus(refresh = false): Promise<ImagegenStatus> {
  if (!loading || refresh) {
    loading = getImagegenStatus({ data: { refresh } }).then((next) => { publish(next); return next; });
    loading.catch(() => { loading = null; });
  }
  return loading;
}

export function setImagegenStatus(next: ImagegenStatus) {
  loading = Promise.resolve(next);
  publish(next);
}

export function useImagegenStatus(): ImagegenStatus | null {
  const value = useSyncExternalStore(
    (listener) => { listeners.add(listener); return () => listeners.delete(listener); },
    () => status,
    () => null,
  );
  useEffect(() => { void loadImagegenStatus().catch(() => {}); }, []);
  return value;
}

export type Readiness = { show: false } | { show: true; ready: true } | { show: true; ready: false; reason: string };

/** Hidden when switched off or for Motion; disabled with a reason when Codex or the account cannot generate. */
export function readiness(s: ImagegenStatus | null, menu: Menu, locale: Locale = DEFAULT_LOCALE): Readiness {
  if (menu === "motion" || !s?.enabled) return { show: false };
  if (s.state !== "ready") return { show: true, ready: false, reason: availabilityReason(s.state, locale) };
  if (s.test && !s.test.passed) return { show: true, ready: false, reason: s.test.reason ?? translate(locale, "Akun ini tidak mendapat generate gambar.", "This account does not have image generation.") };
  return { show: true, ready: true };
}

// ---------- Last ratio, per menu, in this browser ----------

const ratioKey = (menu: Menu) => `prompt-studio:imagegen-ratio:v1:${menu}`;

export function readRatio(menu: Menu): ImageRatio {
  try {
    const stored = localStorage.getItem(ratioKey(menu));
    return RATIO_OPTIONS.some((r) => r.id === stored) ? (stored as ImageRatio) : "auto";
  } catch {
    return "auto";
  }
}

export function writeRatio(menu: Menu, ratio: ImageRatio) {
  try { localStorage.setItem(ratioKey(menu), ratio); } catch { /* storage unavailable: keep the choice for this page only */ }
}
