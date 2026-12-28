import { diagnosticLanguage, translate, type Locale } from "../locale.ts";
import { warningTemplate, type WarningTemplate } from "./warning-text.ts";
import * as z from "zod";
import type { ImageInput } from "../runner/types.ts";

export type ImageLabel = `@image_${number}`;
export interface LabeledImage { label: ImageLabel; image: ImageInput; name?: string }
export interface Attachment {
  order: number; label: string; image: ImageInput; name?: string;
  /** The job image this stands for, when the prompt numbers its images differently (Composer with a separate outfit photo). */
  from?: ImageLabel;
}
/** Composer's optional pose guide (D37): the prompt that makes it, and the final prompts that use it as image `label`. */
export interface PoseGuide { prompt: string; label: ImageLabel; prompts: string[] }
/** Change offsets address the template; removed marks an insertion point with start === end and no prompt text. */
export type PromptResult = ({ prompts: string[]; attachments: Attachment[]; refusal: null } | { prompts: []; attachments: Attachment[]; refusal: string }) & { warnings?: string[]; trimmedBlocks?: string[]; policySwaps?: string[]; /** Composer slots whose photo the prompts leave out because the style sets that part (D46). */ slotsSetByStyle?: string[]; outfitPrompt?: string; poseGuide?: PoseGuide; attachmentGuide?: string[]; changes?: Array<{panel: number; start: number; end: number; part: import("./reverse.ts").PartId; removed?: boolean}> };
export type VariantCount = 1 | 2 | 3 | 4;
export const safetyFor = (locale: Locale) => `Only adult human subjects; never name or guess the identity of a real person. Human subjects must be fully clothed. Animals must be safe and non-distressed. If these rules cannot be met, provide a refusal reason written in ${diagnosticLanguage(locale)}, because it is shown to the user; otherwise set refusal to null. Describe visible evidence only, avoid invented details, and write descriptions in English.`;
export const safety = safetyFor("id");
export const refusalField = z.string().nullable();
export const styles = ["raw-mobile", "studio-clean", "cinematic", "editorial"] as const;
export type Style = typeof styles[number];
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
 * keeping acronyms, brand casing and multi-word names ("LED", "iPhone", "Calvin Klein");
 * `dropArticle` removes a leading the/a/an where the template already supplies one
 * ("the exact …", "her exact …").
 */
export function inline(text: string, { dropArticle = false } = {}): string {
  let value = text.trim();
  if (dropArticle) value = value.replace(/^(?:the|an?)\s+/i, "");
  const [first = "", second = ""] = value.split(/\s+/);
  if (!/^[A-Z][^A-Z]*$/.test(first) || /^[A-Z]/.test(second)) return value;
  return value.charAt(0).toLowerCase() + value.slice(1);
}
/** Put "a" or "an" before a noun phrase, unless it already starts with an article. */
export function withIndefiniteArticle(phrase: string): string {
  if (/^(?:an?|the|one)\s/i.test(phrase)) return phrase.charAt(0).toLowerCase() + phrase.slice(1);
  return `${/^(?:[aeiou]|8|1[18]\b)/i.test(phrase) ? "an" : "a"} ${phrase}`;
}
/** Start a sentence with a fragment the model may have written in lowercase. */
export function capitalize(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** Shared by every menu that trims a block to the 80-word limit; the value is the block name in the active language. */
export const TRIMMED_BLOCK_WARNING = {
  id: (block: string) => `Blok ${block} dipotong ke maksimal 80 kata; detail sekunder dibuang.`,
  en: (block: string) => `Block ${block} was trimmed to 80 words; secondary details were removed.`,
} as const satisfies WarningTemplate;

/** Limit the same analysis fragments counted by the prompt panel, retaining source marks. */
export function limitFragments(fragments: string[], block: string, warnings: string[], locale: Locale = "id", trimmedBlocks?: string[]): string[] {
  const words = (s: string) => s.trim().split(/\s+/).filter(Boolean).length;
  if (fragments.reduce((n, s) => n + words(s), 0) <= 80) return fragments;
  const chunks = fragments.map((fragment) => fragment.split(/(?<=[,;.!?])\s+/).filter(Boolean));
  const protectedRef = /(?:\b(?:locked|copied)\s+from\s+)?@(?:image|video)_\d+/gi;
  const total = () => chunks.flat().reduce((n, s) => n + words(s), 0);
  for (let i = chunks.length - 1; i >= 0 && total() > 80; i--) {
    for (let j = chunks[i]!.length - 1; j >= 0 && total() > 80; j--) {
      const clause = chunks[i]![j]!;
      if (!(i === 0 && j === 0) && !protectedRef.test(clause) && chunks.flat().length > 1 && total() - words(clause) >= 20) chunks[i]!.splice(j, 1);
      protectedRef.lastIndex = 0;
    }
  }
  while (total() > 80) {
    let removed = false;
    for (let i = chunks.length - 1; i >= 0 && !removed; i--) {
      for (let j = chunks[i]!.length - 1; j >= 0 && !removed; j--) {
        const text = chunks[i]![j]!;
        const protectedRanges = [...text.matchAll(protectedRef)].map((m) => [m.index!, m.index! + m[0].length]);
        const tokens = [...text.matchAll(/\S+/g)];
        const token = tokens.findLast((m) => !protectedRanges.some(([start, end]) => m.index! < end! && m.index! + m[0].length > start!));
        if (token) {
          chunks[i]![j] = `${text.slice(0, token.index)}${text.slice(token.index! + token[0].length)}`.trim();
          removed = true;
        }
      }
    }
    if (!removed) throw new Error(translate(locale, `Blok ${block} memiliki terlalu banyak referensi untuk batas 80 kata.`, `Block ${block} has too many references for the 80-word limit.`));
  }
  const blockName = locale === "id" ? { Identity: "Identitas", Motion: "Gerak" }[block] ?? block : block;
  warnings.push(warningTemplate(locale, TRIMMED_BLOCK_WARNING, blockName));
  trimmedBlocks?.push(block);
  return chunks.map((parts) => parts.join(" ").replace(/[\s,;]+$/, ""));
}

/** Deterministic 64-bit hex digest of prompt text for stale-copy detection across browser and server. */
export function promptTextHash(text: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 0x01000193);
    h2 = Math.imul(h2 ^ (c + i), 0x85ebca6b);
  }
  return (h1 >>> 0).toString(16).padStart(8, "0") + (h2 >>> 0).toString(16).padStart(8, "0");
}
