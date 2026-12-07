import * as z from "zod";
import type { ImageInput } from "../runner/types.ts";

export type ImageLabel = `@image_${number}`;
export interface LabeledImage { label: ImageLabel; image: ImageInput; name?: string }
export interface Attachment { order: number; label: string; image: ImageInput; name?: string }
export type PromptResult = ({ prompts: string[]; attachments: Attachment[]; refusal: null } | { prompts: []; attachments: Attachment[]; refusal: string }) & { warnings?: string[]; policySwaps?: string[]; attachmentGuide?: string[] };
export type VariantCount = 1 | 2 | 3 | 4;
export const safety = "Only adult human subjects; never name or guess the identity of a real person. Human subjects must be fully clothed. Animals must be safe and non-distressed. If these rules cannot be met, provide a refusal reason written in Indonesian (Bahasa Indonesia), because it is shown to the user; otherwise set refusal to null. Describe visible evidence only, avoid invented details, and write in English.";
export const refusalField = z.string().nullable();
export const styles = ["raw-mobile", "studio-clean", "cinematic", "editorial"] as const;
export type Style = typeof styles[number];
export const styleText: Record<Style, string> = {
  "raw-mobile": "candid vertical mobile photography, natural imperfect texture, realistic light, no airbrushing",
  "studio-clean": "clean studio photography, softbox lighting, crisp natural texture, no retouching",
  cinematic: "cinematic portrait, motivated lighting, subtle film grain and natural texture",
  editorial: "editorial photography, controlled light, crisp unretouched texture",
};
export function attachments(images: LabeledImage[]): Attachment[] {
  return images.map(({label, image, name}, i) => ({order: i + 1, label, image, ...(name === undefined ? {} : {name})}));
}
export function validateImages(images: LabeledImage[], max = 4): void {
  if (!images.length || images.length > max) throw new Error(`Expected 1–${max} images`);
  images.forEach((image, i) => { if (image.label !== `@image_${i + 1}`) throw new Error("Images must be ordered and consecutively labeled"); });
}
export function validateNotes(notes: string | undefined, images: LabeledImage[]): string {
  const value = notes?.trim() ?? "";
  for (const match of value.matchAll(/@image_\d+/g)) if (!images.some(image => image.label === match[0])) throw new Error(`Unknown image mention: ${match[0]}`);
  return value;
}
export function count(value: VariantCount | undefined): number {
  const n = value ?? 1;
  if (!Number.isInteger(n) || n < 1 || n > 4) throw new Error("Variant count must be between 1 and 4");
  return n;
}
export function notesInstruction(notes: string): string { return notes ? `User notes (resolve each @image_k against the matching attached image): ${notes}` : ""; }
export function refused(reason: string | null, images: LabeledImage[]): PromptResult | undefined {
  return reason === null ? undefined : {prompts: [], attachments: attachments(images), refusal: reason};
}

/**
 * Fit a model-written fragment into the middle of a template sentence. Models often
 * start fragments as if they were sentences ("The adult woman…", "Standing…"), which
 * reads as "the exact The adult woman". Lowercases a capitalised first word while
 * keeping acronyms and brand casing ("LED", "iPhone"); `dropArticle` removes a leading
 * the/a/an where the template already supplies one ("the exact …", "her exact …").
 */
export function inline(text: string, { dropArticle = false } = {}): string {
  let value = text.trim();
  if (dropArticle) value = value.replace(/^(?:the|an?)\s+/i, "");
  return value.replace(/^[A-Z](?=[a-z]|[\s,])/, (c) => c.toLowerCase());
}
/** Start a sentence with a fragment the model may have written in lowercase. */
export function capitalize(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}
