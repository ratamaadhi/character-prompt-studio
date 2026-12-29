// Image generation (D22, D45): client state shared by every prompt panel.
import { useEffect, useMemo, useSyncExternalStore } from "react";
import { DEFAULT_LOCALE, translate, type Locale } from "@/core/locale";
import { defaultRatio } from "@/core/prompt/composer";
import { IMAGE_RATIOS } from "@/core/prompt/ratio";
import { failedTestBlocks, IMAGE_ENGINES, unavailableReason, type ImageEngineId } from "@/core/runner/imagegen-availability";
import { getImagegenStatus } from "@/server/api";
import type { FrameRatio, Generation, ImageRatio, ImagegenStatus, Job, JobInput, Menu } from "@/server/contract";

export { ENGINE_MODELS, ENGINE_NAMES, madeWith, panelName, picksGenerateRatio } from "./imagegen-names";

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

interface Shared {
  /** The default engine (Pengaturan). */
  status: ImagegenStatus | null;
  /** The other engine, checked when someone looks for it. */
  other: ImagegenStatus | null;
  /** Jobs whose images go to the other engine, until the page is reloaded (D48). */
  picked: ReadonlySet<string>;
}
let shared: Shared = { status: null, other: null, picked: new Set() };
let loading: Promise<ImagegenStatus> | null = null;
const listeners = new Set<() => void>();

function publish(change: Partial<Shared>) {
  shared = { ...shared, ...change };
  for (const listener of listeners) listener();
}

/** Loads once per page; `refresh` asks the server to check the engine again (Pengaturan). */
export function loadImagegenStatus(refresh = false): Promise<ImagegenStatus> {
  if (!loading || refresh) {
    // A check of an unreachable ComfyUI takes seconds; a setting saved meanwhile has the newer answer.
    const check: Promise<ImagegenStatus> = getImagegenStatus({ data: { refresh } }).then((next) => { if (loading === check) publish({ status: next }); return next; });
    loading = check;
    check.catch(() => { if (loading === check) loading = null; });
  }
  return loading;
}

/** After a setting changed: another default makes earlier picks meaningless. */
export function setImagegenStatus(next: ImagegenStatus) {
  loading = Promise.resolve(next);
  publish({ status: next, other: null, ...(next.engine === shared.status?.engine ? {} : { picked: new Set() }) });
}

const otherEngine = (engine: ImageEngineId): ImageEngineId => engine === "codex" ? "comfyui" : "codex";

/** Always a fresh check: it runs when the user is about to choose. */
export async function loadOtherEngine() {
  const { status } = shared;
  if (!status) return;
  const other = await getImagegenStatus({ data: { refresh: true, engine: otherEngine(status.engine) } });
  if (shared.status?.engine === status.engine && shared.status.comfyUrl === other.comfyUrl) publish({ other });
}

/** ComfyUI is started and stopped outside the app, so a user coming back from it gets a fresh answer. */
function recheckComfy() {
  if (shared.status?.engine === "comfyui" && shared.status.state !== "ready") void loadImagegenStatus(true).catch(() => {});
  if (shared.other?.engine === "comfyui" && shared.other.state !== "ready") void loadOtherEngine().catch(() => {});
}

function subscribe(listener: () => void) {
  if (!listeners.size) window.addEventListener("focus", recheckComfy);
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
    if (!listeners.size) window.removeEventListener("focus", recheckComfy);
  };
}

const INITIAL = shared;
function useShared(): Shared {
  const value = useSyncExternalStore(subscribe, () => shared, () => INITIAL);
  useEffect(() => { void loadImagegenStatus().catch(() => {}); }, []);
  return value;
}

export const useImagegenStatus = (): ImagegenStatus | null => useShared().status;

export interface EngineChoice {
  engine: ImageEngineId;
  isDefault: boolean;
  /** Why it cannot generate, as far as known. */
  reason?: string;
}

/** The engine that makes this job's images: the default, or the other one when picked here (D48). */
export function useJobEngine(jobId: string, locale: Locale) {
  const { status, other, picked } = useShared();
  // Without an address there is no second engine to offer.
  const choices = useMemo<EngineChoice[]>(() => {
    if (!status?.comfyUrl) return [];
    const reasonOf = (s: ImagegenStatus | null) => { const state = readiness(s, "reverse", locale); return state.show && !state.ready ? { reason: state.reason } : {}; };
    return IMAGE_ENGINES.map((engine) => engine === status.engine
      ? { engine, isDefault: true, ...reasonOf(status) }
      : { engine, isDefault: false, ...reasonOf(other) });
  }, [status, other, locale]);
  const usesOther = choices.length > 0 && picked.has(jobId);
  // Until the other engine is checked, assume it works: the server checks again before it starts.
  const current = status && usesOther ? { ...(other ?? { ...status, engine: otherEngine(status.engine), state: "ready" as const, test: undefined }), enabled: status.enabled } : status;
  return {
    status: current,
    choices,
    pick(engine: ImageEngineId) {
      const next = new Set(shared.picked);
      if (engine === status?.engine) next.delete(jobId); else next.add(jobId);
      publish({ picked: next });
    },
  };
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
