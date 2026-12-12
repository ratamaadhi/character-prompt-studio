// Contract between the UI (src/routes, src/components) and the server layer (src/server).
// Types only. The UI imports these types and the server functions in src/server/api.ts;
// it never imports src/core runtime code or anything that touches the filesystem.
//
// Secrets rule (D10): no type in this file may carry an API key back to the browser.
// Connections come back masked (`sk-…abcd`).

import type { RunnerErrorKind, RunnerId, Usage } from "../core/runner/types.ts";
import type { PromptResult, Style, VariantCount, ImageLabel } from "../core/prompt/shared.ts";
import type * as composer from "../core/prompt/composer.ts";
import type * as character from "../core/prompt/character.ts";
import type * as motion from "../core/prompt/motion.ts";
import type * as reverse from "../core/prompt/reverse.ts";

// ---------- Media ----------

/** A file the user dropped in. The original is kept; a ≤2048 px copy is what runners get. */
export interface Upload {
  id: string;
  /** Missing only for legacy uploads whose original file is unavailable. */
  sha256?: string;
  createdAt?: string;
  lastUsedAt?: string;
  trashedAt?: string;
  kind: "image" | "video";
  /** Original file name, for display. */
  name: string;
  /** Same-origin URL the browser can show: /api/media/<id> (thumbnail-friendly). */
  url: string;
  width?: number;
  height?: number;
  /** Video only. */
  durationSeconds?: number;
}

export type GalleryItem = Upload & { usedBy: { jobs: {id:string;number:number}[]; characters: {id:string;name:string}[] } };

// ---------- Runners & connections ----------

/** A runner + model the user can pick in the top-bar select. */
export interface RunnerChoice {
  /** Stable key for the select: `${runnerId}` or `${runnerId}:${connectionId}`. */
  key: string;
  runnerId: RunnerId;
  /** Only for "openai-compatible". */
  connectionId?: string;
  /** Display, e.g. "Claude Code" or the connection name. */
  label: string;
  installed: boolean;
  version?: string;
  path?: string;
  manualPath?: string;
  error?: string;
  /** Default first, then what the runner lists, plus ids already used by a job. */
  models: RunnerModel[];
}

export interface RunnerModel {
  /** Model id in the runner's own naming; "" = runner default. */
  id: string;
  label: string;
  /** null = not tested yet. Pairs with vision === false cannot run a menu (PRD). */
  vision: VisionStatus | null;
}

export interface VisionStatus {
  passed: boolean;
  /** Indonesian, shown in Pengaturan when it failed. */
  reason?: string;
  testedAt: string; // ISO
}

export interface RunnerSelection {
  runnerId: RunnerId;
  connectionId?: string;
  /** "" or undefined = runner default. */
  model?: string;
}

export interface ConnectionView {
  id: string;
  name: string;
  baseUrl: string;
  defaultModel: string;
  /** e.g. "sk-…abcd", or "dari env PROMPT_STUDIO_API_KEY". Never the key. */
  maskedKey: string;
  /** Structured-output mode detected on the last successful call. */
  structuredMode?: "json_schema" | "json_object" | "prompt";
}

export interface ConnectionInput {
  /** Omit to create. */
  id?: string;
  name: string;
  baseUrl: string;
  defaultModel: string;
  /** Omit or "" when editing to keep the stored key. */
  apiKey?: string;
}

// ---------- Jobs ----------

export type Menu = "character" | "composer" | "motion" | "reverse";

export interface LabeledUpload {
  label: ImageLabel;
  uploadId: string;
}

export interface ComposerJobInput {
  menu: "composer";
  images: LabeledUpload[];
  preset: composer.Preset;
  mapping: composer.Mapping;
  /** Id of a Karakter Tersimpan; its frozen identity string replaces image analysis of the identity. */
  savedCharacterId?: string;
  /** Server-filled at start: the saved identity as it was, so the job outlives edits to the character. */
  savedIdentity?: string;
  notes?: string;
  variants?: VariantCount;
  style?: Style;
}

export interface CharacterJobInput {
  menu: "character";
  uploadId: string;
  /** Remaining character.Input options except `image`. */
  options: Omit<character.Input, "image">;
}

export interface MotionJobInput {
  menu: "motion";
  photoUploadId: string;
  videoUploadId: string;
  options: Omit<motion.Input, "photo" | "frameGrid" | "videoName">;
}

export type ReversePart = reverse.Part;
export type ReversePartId = reverse.PartId;
export type ReversePartSetting = reverse.PartSetting;
export type ReverseBox = reverse.Box;
export type ReverseRegion = reverse.Region;
/** `overlay`: the job's runner passed the bounding-box spike (spike/bbox/results.md) and at least one part has regions, so the UI may show click-on-image regions. */
export type ReversePartsResult = { parts: Array<ReversePart & { setting: ReversePartSetting; placeholder?: string }>; upgraded: boolean; overlay: boolean };

export interface ReverseJobInput {
  menu: "reverse";
  uploadId: string;
  /** Id of a Karakter Tersimpan; its frozen identity fills the template's subject. */
  savedCharacterId?: string;
  /** Server-filled at start, as for Composer. */
  savedIdentity?: string;
  options: Omit<reverse.Input, "image" | "savedCharacter">;
}

export type JobInput = ComposerJobInput | CharacterJobInput | MotionJobInput | ReverseJobInput;

export interface StartJobRequest {
  runner: RunnerSelection;
  input: JobInput;
}

export type JobStatus = "running" | "done" | "failed" | "cancelled";

export interface JobError {
  kind: RunnerErrorKind | "media" | "input";
  /** Indonesian, user-facing. */
  message: string;
  /** Redacted diagnostic, optional. */
  detail?: string;
}

/** One prompt panel as the UI shows it. */
export interface PromptPanel {
  index: number; // 0-based; UI shows 01, 02…
  /** Current text: the edited text if the user edited, else the assembled prompt. */
  text: string;
  edited: boolean;
  /** ISO time of the last copy, for the "DISALIN 22:41" mark. */
  copiedAt?: string;
  /** Hash of `text` when it was last copied, to detect edits made after copying across reloads. */
  copiedHash?: string;
}

export interface Job {
  id: string;
  /** Sequential, human-facing: JOB 014. */
  number: number;
  /** Optional user-given name, shown beside the number. */
  name?: string;
  menu: Menu;
  status: JobStatus;
  createdAt: string;
  finishedAt?: string;
  runner: RunnerSelection & { label: string };
  input: JobInput;
  /** Uploads referenced by input, resolved for display. */
  uploads: Upload[];
  /** Latest analysis JSON (after slot regenerations / block edits). */
  analysis?: unknown;
  result?: PromptResult;
  panels: PromptPanel[];
  /** Raw-edit mode: whole-prompt text edits detach block sync (PRD). */
  rawEdited: boolean;
  usage?: Usage;
  durationMs?: number;
  attempts?: number;
  error?: JobError;
}

export const JOB_NAME_MAX = 60;

export interface JobSummary {
  id: string;
  number: number;
  name?: string;
  menu: Menu;
  status: JobStatus;
  createdAt: string;
  runnerLabel: string;
  thumbnailUrls: string[];
  firstPromptExcerpt?: string;
  /** The model or runner declined the request. */
  refused?: boolean;
  /** Hidden from Riwayat and the menu grids; listed under Arsip. */
  archived?: boolean;
}

// ---------- Saved characters ----------

export interface SavedCharacter {
  id: string;
  name: string;
  /** Frozen identity string from the character analysis. */
  identity: string;
  sourceUpload: Upload;
  basePrompt: string;
  sheetPrompt: string;
  createdAt: string;
}
