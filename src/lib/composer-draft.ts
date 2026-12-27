import { z } from "zod";
import { defaultRatio } from "@/core/prompt/composer";
import { frameRatios } from "@/core/prompt/ratio";
import { styles } from "@/core/prompt/shared";
import type { Upload } from "@/server/contract";

export const COMPOSER_DRAFT_KEY = "prompt-studio:composer-draft:v1";
export const COMPOSER_JOB_DRAFT_PREFIX = "prompt-studio:composer-job-draft:v1:";
export const COMPOSER_CHARACTER_DRAFT_PREFIX = "prompt-studio:composer-character-draft:v1:";
export const COMPOSER_CHARACTER_DRAFT_INDEX = "prompt-studio:composer-character-draft-index:v1";
export function composerDraftKey(characterId?: string): string {
  return characterId ? COMPOSER_CHARACTER_DRAFT_PREFIX + characterId : COMPOSER_DRAFT_KEY;
}
export function characterDraftKeysAfterSave(keys: string[], characterId: string, limit = 20): { key: string; evict: string[] } {
  const key = composerDraftKey(characterId);
  const ordered = [key, ...keys.filter((item) => item.startsWith(COMPOSER_CHARACTER_DRAFT_PREFIX) && item !== key)];
  return { key, evict: ordered.slice(limit) };
}
/** Most recently saved job drafts first, bounded independently of storage order. */
export function jobDraftKeysAfterSave(keys: string[], jobId: string, limit = 20): { key: string; evict: string[] } {
  const key = COMPOSER_JOB_DRAFT_PREFIX + jobId;
  const ordered = [key, ...keys.filter((item) => item.startsWith(COMPOSER_JOB_DRAFT_PREFIX) && item !== key)];
  return { key, evict: ordered.slice(limit) };
}
const label = z.enum(["@image_1", "@image_2", "@image_3", "@image_4"]);
const upload = z.object({ id: z.string().min(1), kind: z.literal("image"), name: z.string(), url: z.string(), width: z.number().optional(), height: z.number().optional() });
const schema = z.object({
  version: z.literal(1),
  uploads: z.array(upload.nullable()).length(4),
  mapping: z.object({ identity: label, outfit: label.nullish(), pose: label.nullish(), background: label.nullish(), light: label.nullish() }),
  preset: z.enum(["matching", "outfit", "background", "pose"]),
  notes: z.string(), variants: z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4)]),
  style: z.enum(styles),
  ratio: z.enum(frameRatios).default(defaultRatio),
  savedCharacterId: z.string().optional(),
  separateOutfit: z.boolean().default(false),
});
export type ComposerDraft = z.infer<typeof schema>;
export function serializeComposerDraft(draft: unknown): string { return JSON.stringify(schema.parse(draft)); }
export function parseComposerDraft(value: string | null): ComposerDraft | undefined {
  try { const parsed = schema.safeParse(JSON.parse(value ?? "null")); return parsed.success ? parsed.data : undefined; } catch { return undefined; }
}
export function reconcileComposerUploads(draft: ComposerDraft, available: Upload[]): ComposerDraft {
  const byId = new Map(available.filter((u) => u.kind === "image").map((u) => [u.id, { ...u, kind: "image" as const }]));
  return { ...draft, uploads: draft.uploads.map((u) => u ? byId.get(u.id) ?? null : null) };
}
