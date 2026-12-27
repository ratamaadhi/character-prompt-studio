import { z } from "zod";
import { DEFAULT_LOCALE, translate, type Locale } from "@/core/locale";
import { defaultMappings, defaultRatio } from "@/core/prompt/composer";
import { COMPOSER_DRAFT_KEY, parseComposerDraft, serializeComposerDraft, type ComposerDraft } from "@/lib/composer-draft";
import type { Upload } from "@/server/contract";

export const CHARACTER_DRAFT_KEY = "prompt-studio:character-draft:v1";
export const MOTION_DRAFT_KEY = "prompt-studio:motion-draft:v1";
export const REVERSE_DRAFT_KEY = "prompt-studio:reverse-draft:v1";

const imageUploadSchema = z.object({
  id: z.string().min(1),
  kind: z.literal("image"),
  name: z.string(),
  url: z.string(),
  width: z.number().optional(),
  height: z.number().optional(),
});

const videoUploadSchema = z.object({
  id: z.string().min(1),
  kind: z.literal("video"),
  name: z.string(),
  url: z.string(),
  width: z.number().optional(),
  height: z.number().optional(),
  durationSeconds: z.number().optional(),
});

const singleImageDraftSchema = z.object({
  version: z.literal(1),
  upload: imageUploadSchema.nullable(),
});

const motionDraftSchema = z.object({
  version: z.literal(1),
  photo: imageUploadSchema.nullable(),
  video: videoUploadSchema.nullable(),
});

export type MenuSlotTarget =
  | { menu: "character"; slot: "upload" }
  | { menu: "composer"; slot: 0 | 1 | 2 | 3 }
  | { menu: "motion"; slot: "photo" | "video" }
  | { menu: "reverse"; slot: "image" };

function defaultStorage(): Storage | undefined {
  return typeof window !== "undefined" ? window.localStorage : undefined;
}

export function toCleanUpload(item: Upload): Upload {
  return {
    id: item.id,
    kind: item.kind,
    name: item.name,
    url: item.url,
    ...(item.width !== undefined ? { width: item.width } : {}),
    ...(item.height !== undefined ? { height: item.height } : {}),
    ...(item.kind === "video" && item.durationSeconds !== undefined ? { durationSeconds: item.durationSeconds } : {}),
  };
}

function parseJson(raw: string | null): unknown {
  if (!raw) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

function readImageDraft(key: string, storage: Storage | undefined): Upload | undefined {
  try {
    const parsed = singleImageDraftSchema.safeParse(parseJson(storage?.getItem(key) ?? null));
    return parsed.success ? parsed.data.upload ?? undefined : undefined;
  } catch { return undefined; }
}

function writeImageDraft(key: string, upload: Upload | undefined, storage: Storage | undefined): void {
  try {
    if (!storage) return;
    if (!upload || upload.kind !== "image") storage.removeItem(key);
    else storage.setItem(key, JSON.stringify(singleImageDraftSchema.parse({ version: 1, upload: toCleanUpload(upload) })));
  } catch { /* Storage may be unavailable. */ }
}

export const readCharacterDraft = (storage: Storage | undefined = defaultStorage()) => readImageDraft(CHARACTER_DRAFT_KEY, storage);
export const writeCharacterDraft = (upload: Upload | undefined, storage: Storage | undefined = defaultStorage()) => writeImageDraft(CHARACTER_DRAFT_KEY, upload, storage);
export const readReverseDraft = (storage: Storage | undefined = defaultStorage()) => readImageDraft(REVERSE_DRAFT_KEY, storage);
export const writeReverseDraft = (upload: Upload | undefined, storage: Storage | undefined = defaultStorage()) => writeImageDraft(REVERSE_DRAFT_KEY, upload, storage);

export function readMotionDraft(storage: Storage | undefined = defaultStorage()): { photo?: Upload; video?: Upload } {
  try {
    const parsed = motionDraftSchema.safeParse(parseJson(storage?.getItem(MOTION_DRAFT_KEY) ?? null));
    if (!parsed.success) return {};
    return {
      ...(parsed.data.photo ? { photo: parsed.data.photo } : {}),
      ...(parsed.data.video ? { video: parsed.data.video } : {}),
    };
  } catch {
    return {};
  }
}

export function reconcileMotionDraft(draft: { photo?: Upload; video?: Upload }, available: Upload[]): { photo?: Upload | undefined; video?: Upload | undefined } {
  return {
    photo: available.find((u) => u.id === draft.photo?.id && u.kind === "image"),
    video: available.find((u) => u.id === draft.video?.id && u.kind === "video"),
  };
}

export function writeMotionDraft(
  draft: { photo?: Upload | undefined; video?: Upload | undefined },
  storage: Storage | undefined = defaultStorage(),
): void {
  try {
    if (!storage) return;
    const photo = draft.photo?.kind === "image" ? toCleanUpload(draft.photo) : null;
    const video = draft.video?.kind === "video" ? toCleanUpload(draft.video) : null;
    if (!photo && !video) {
      storage.removeItem(MOTION_DRAFT_KEY);
      return;
    }
    storage.setItem(MOTION_DRAFT_KEY, JSON.stringify(motionDraftSchema.parse({ version: 1, photo, video })));
  } catch {
    /* Storage may be unavailable. */
  }
}

export function readSlotOccupant(target: MenuSlotTarget, storage: Storage | undefined = defaultStorage()): Upload | undefined {
  if (!storage) return undefined;
  if (target.menu === "character") return readCharacterDraft(storage);
  if (target.menu === "reverse") return readReverseDraft(storage);
  if (target.menu === "motion") {
    const draft = readMotionDraft(storage);
    return target.slot === "photo" ? draft.photo : draft.video;
  }
  try {
    const draft = parseComposerDraft(storage.getItem(COMPOSER_DRAFT_KEY));
    return draft?.uploads[target.slot] ?? undefined;
  } catch {
    return undefined;
  }
}

export function writeSlotToDraft(
  target: MenuSlotTarget,
  upload: Upload,
  storage: Storage | undefined = defaultStorage(),
  locale: Locale = DEFAULT_LOCALE,
): void {
  if (!storage) return;
  if (target.menu === "character") {
    if (upload.kind !== "image") throw new Error(translate(locale, "Karakter hanya menerima gambar.", "Character only accepts images."));
    writeCharacterDraft(upload, storage);
    return;
  }
  if (target.menu === "reverse") {
    if (upload.kind !== "image") throw new Error(translate(locale, "Reverse hanya menerima gambar.", "Reverse only accepts images."));
    writeReverseDraft(upload, storage);
    return;
  }
  if (target.menu === "motion") {
    const current = readMotionDraft(storage);
    if (target.slot === "photo") {
      if (upload.kind !== "image") throw new Error(translate(locale, "Foto karakter Motion harus gambar.", "Motion character photo must be an image."));
      writeMotionDraft({ ...current, photo: upload }, storage);
    } else {
      if (upload.kind !== "video") throw new Error(translate(locale, "Video referensi Motion harus video.", "Motion reference video must be a video."));
      writeMotionDraft({ ...current, video: upload }, storage);
    }
    return;
  }
  if (upload.kind !== "image") throw new Error(translate(locale, "Composer hanya menerima gambar.", "Composer only accepts images."));
  const existing = parseComposerDraft(storage.getItem(COMPOSER_DRAFT_KEY));
  const base: ComposerDraft = existing ?? {
    version: 1,
    uploads: [null, null, null, null],
    mapping: defaultMappings.matching as ComposerDraft["mapping"],
    preset: "matching",
    notes: "",
    variants: 1,
    style: "raw-mobile",
    ratio: defaultRatio,
    separateOutfit: false,
  };
  const clean = { ...toCleanUpload(upload), kind: "image" as const };
  const next: ComposerDraft = {
    ...base,
    uploads: base.uploads.map((item, idx) => (idx === target.slot ? clean : item)),
  };
  storage.setItem(COMPOSER_DRAFT_KEY, serializeComposerDraft(next));
}

export function menuTargetRoute(target: MenuSlotTarget): "/character" | "/composer" | "/motion" | "/reverse" {
  switch (target.menu) {
    case "character":
      return "/character";
    case "composer":
      return "/composer";
    case "motion":
      return "/motion";
    case "reverse":
      return "/reverse";
  }
}

export function menuTargetDescription(target: MenuSlotTarget, locale: Locale = DEFAULT_LOCALE): string {
  switch (target.menu) {
    case "character":
      return translate(locale, "Karakter (@image_1)", "Character (@image_1)");
    case "composer":
      return `Composer (@image_${target.slot + 1})`;
    case "motion":
      return target.slot === "photo"
        ? translate(locale, "Motion (Foto karakter)", "Motion (Character photo)")
        : translate(locale, "Motion (Video referensi)", "Motion (Reference video)");
    case "reverse":
      return "Reverse (@image_1)";
  }
}

/** Removes trashed/deleted upload ids from local menu drafts so slots don't retain gone media. */
export function evictUploadFromDrafts(ids: readonly string[], storage: Storage | undefined = defaultStorage()): void {
  if (!storage || ids.length === 0) return;
  const gone = new Set(ids);

  const char = readCharacterDraft(storage);
  if (char && gone.has(char.id)) writeCharacterDraft(undefined, storage);

  const rev = readReverseDraft(storage);
  if (rev && gone.has(rev.id)) writeReverseDraft(undefined, storage);

  const motion = readMotionDraft(storage);
  const nextPhoto = motion.photo && !gone.has(motion.photo.id) ? motion.photo : undefined;
  const nextVideo = motion.video && !gone.has(motion.video.id) ? motion.video : undefined;
  if ((motion.photo && !nextPhoto) || (motion.video && !nextVideo)) {
    writeMotionDraft({ photo: nextPhoto, video: nextVideo }, storage);
  }

  try {
    const composer = parseComposerDraft(storage.getItem(COMPOSER_DRAFT_KEY));
    if (composer && composer.uploads.some((u) => u && gone.has(u.id))) {
      storage.setItem(
        COMPOSER_DRAFT_KEY,
        serializeComposerDraft({
          ...composer,
          uploads: composer.uploads.map((u) => (u && gone.has(u.id) ? null : u)),
        }),
      );
    }
  } catch {
    /* Storage may be unavailable. */
  }
}
