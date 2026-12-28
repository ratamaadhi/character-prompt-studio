// Image generation (D22, D45): client state shared by every prompt panel.
import { useEffect, useSyncExternalStore } from "react";
import { DEFAULT_LOCALE, translate, type Locale } from "@/core/locale";
import { defaultRatio } from "@/core/prompt/composer";
import { IMAGE_RATIOS } from "@/core/prompt/ratio";
import { failedTestBlocks, unavailableReason } from "@/core/runner/imagegen-availability";
import { getImagegenStatus } from "@/server/api";
import type { FrameRatio, Generation, ImageRatio, ImagegenStatus, Job, JobInput, Menu } from "@/server/contract";

export { ENGINE_NAMES, madeWith, panelName, picksGenerateRatio } from "./imagegen-names";

export function ratioLabel(id: ImageRatio, locale: Locale = DEFAULT_LOCALE): string {
  return id === "auto" ? translate(locale, "Otomatis", "Auto") : id;
}

/** The output ratio the job's assembled prompt already states, if any. */
export function statedRatio(input: JobInput, panelIndex: number): FrameRatio | undefined {
  if (input.menu === "composer") return input.ratio ?? defaultRatio;
  if (input.menu !== "character") return undefined;
  const ratio = panelIndex === 1 ? input.options.sheetRatio : input.options.ratio;
  return ratio === "auto" ? undefined : ratio;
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

/** Loads once per page; `refresh` asks the server to check the engine again (Pengaturan). */
export function loadImagegenStatus(refresh = false): Promise<ImagegenStatus> {
  if (!loading || refresh) {
    // A check of an unreachable ComfyUI takes seconds; a setting saved meanwhile has the newer answer.
    const check: Promise<ImagegenStatus> = getImagegenStatus({ data: { refresh } }).then((next) => { if (loading === check) publish(next); return next; });
    loading = check;
    check.catch(() => { if (loading === check) loading = null; });
  }
  return loading;
}

export function setImagegenStatus(next: ImagegenStatus) {
  loading = Promise.resolve(next);
  publish(next);
}

/** ComfyUI is started and stopped outside the app, so a user coming back from it gets a fresh answer. */
function recheckComfy() {
  if (status?.engine === "comfyui" && status.state !== "ready") void loadImagegenStatus(true).catch(() => {});
}

export function useImagegenStatus(): ImagegenStatus | null {
  const value = useSyncExternalStore(
    (listener) => {
      if (!listeners.size) window.addEventListener("focus", recheckComfy);
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
        if (!listeners.size) window.removeEventListener("focus", recheckComfy);
      };
    },
    () => status,
    () => null,
  );
  useEffect(() => { void loadImagegenStatus().catch(() => {}); }, []);
  return value;
}

export type Readiness = { show: false } | { show: true; ready: true } | { show: true; ready: false; reason: string };

/** Hidden when switched off or for Motion; disabled with a reason when the engine cannot generate. */
export function readiness(s: ImagegenStatus | null, menu: Menu, locale: Locale = DEFAULT_LOCALE): Readiness {
  if (menu === "motion" || !s?.enabled) return { show: false };
  const reason = unavailableReason(s, locale);
  if (reason) return { show: true, ready: false, reason };
  if (failedTestBlocks(s)) return { show: true, ready: false, reason: s.test?.reason ?? translate(locale, "Akun ini tidak mendapat generate gambar.", "This account does not have image generation.") };
  return { show: true, ready: true };
}

// ---------- Last ratio, per menu, in this browser ----------

const ratioKey = (menu: Menu) => `prompt-studio:imagegen-ratio:v1:${menu}`;

export function readRatio(menu: Menu): ImageRatio {
  try {
    const stored = localStorage.getItem(ratioKey(menu));
    return IMAGE_RATIOS.some((ratio) => ratio === stored) ? (stored as ImageRatio) : "auto";
  } catch {
    return "auto";
  }
}

export function writeRatio(menu: Menu, ratio: ImageRatio) {
  try { localStorage.setItem(ratioKey(menu), ratio); } catch { /* storage unavailable: keep the choice for this page only */ }
}
