// Frozen copy of reverse.ts v1.0.0 (commit 81a6ebc). Regression oracle for legacy Reverse jobs (D19); never edit.
import * as z from "zod";
import { capitalize, inline, notesInstruction, refusalField, safety, type LabeledImage, type PromptResult } from "../shared.ts";

/**
 * Reverse: one reference image → a faithful Replika prompt and a reusable Template gaya.
 * Derived from two source skills (D6, D17): image-2-reverse-prompt (style DNA vs. replaceable
 * content, recreation mode, placeholders, typography handling) and image-reverse-prompt
 * (classify first, layered metadata, verification gate). Inventory: docs/prompt-modules/reverse.md.
 */
export const id = "reverse";
export const version = "1.0.0";

/** Content the style template swaps for a placeholder. The subject is always swapped. */
export type Replaceable = "outfit" | "scene" | "text";
export const replaceableOptions = ["outfit", "scene", "text"] as const satisfies readonly Replaceable[];
export const defaultReplace: Replaceable[] = ["outfit", "text"];

export interface Input {
  /** The reference, always `@image_1`. */
  image: LabeledImage;
  /** Fills the template's subject with a frozen saved identity instead of `[SUBJECT]`. */
  savedCharacter?: { identity: string };
  /** Defaults to {@link defaultReplace}. */
  replace?: Replaceable[];
  /** The brands in the image are the user's own, so their text is kept verbatim. */
  ownBrand?: boolean;
  /** Direction for the style template, in any language. */
  notes?: string;
}

export const kinds = ["photo", "poster", "collage", "storyboard", "character-sheet"] as const;
export type Kind = typeof kinds[number];
export const textRoles = ["headline", "body", "brand", "watermark"] as const;
export type TextRole = typeof textRoles[number];

const fields = {
  kind: z.enum(kinds).describe("photo: a single photograph or render without designed text; poster: designed text or typography is a main element; collage: layered cut-outs, shapes or mixed media; storyboard: numbered shot panels; character-sheet: a reference sheet of one character in several panels."),
  format: z.string().describe("Orientation and approximate aspect ratio, e.g. 'vertical 2:3'."),
  medium: z.string().describe("Medium and genre in at most 10 words, e.g. 'cinematic urban fashion photograph'."),
  anchors: z.array(z.string().describe("One visual anchor, at most 15 words.")).describe("The 3 style anchors that make this image recognizable, most distinctive first."),
  style: z.strictObject({
    composition: z.string().describe("Framing, subject placement, symmetry, depth layers and negative space; at most 35 words."),
    camera: z.string().describe("Viewpoint, shot size, lens feel and depth of field; at most 25 words."),
    lighting: z.string().describe("Light source, direction, softness, contrast and time of day; at most 25 words."),
    color: z.string().describe("Palette, temperature, saturation and grade; at most 25 words."),
    texture: z.string().describe("Grain, sharpness, blur, motion blur, print or paper texture; at most 25 words."),
    mood: z.string().describe("Mood in at most 8 words."),
  }),
  subject: z.strictObject({
    description: z.string().describe("Main subject with visible, non-identifying traits (age range, build, hair); at most 25 words. For a product, the product."),
    pose: z.string().describe("Pose, stance, hands and orientation; at most 30 words. Empty string when not applicable."),
    expression: z.string().describe("Facial expression and gaze; at most 12 words. Empty string when not applicable."),
  }),
  outfit: z.array(z.string().describe("One garment or accessory with color, material and fit, at most 12 words.")),
  scene: z.string().describe("Setting, background and secondary figures; at most 40 words."),
  text: z.array(z.strictObject({
    content: z.string().describe("The exact readable text, letter for letter, with line breaks as ' / '."),
    role: z.enum(textRoles).describe("headline: a main title; body: dates, details, taglines; brand: a brand, product or company name or logo text; watermark: a watermark, handle, URL of the poster's publisher or creator signature."),
    placement: z.string().describe("Position, size share and layering relative to the subject; at most 20 words."),
    typography: z.string().describe("Typeface style, weight, case and color; at most 15 words."),
  })),
  graphics: z.array(z.string().describe("One graphic element, shape, overlay or cut-out with position, at most 15 words.")).describe("At most 5 elements, most prominent first; group small icons into one item."),
  layout: z.string().describe("Visual hierarchy, grid and how text and image relate; at most 35 words. Empty string for a photo."),
  avoid: z.array(z.string().describe("One unwanted result specific to this image, written as the thing to avoid (e.g. 'cropped shoes', 'a covered face'), at most 15 words.")),
  direction: z.string().describe("The user's direction translated into English, at most 35 words; empty string when there is none."),
  warnings: z.array(z.string()),
  refusal: refusalField,
};
export const analysisSchema = z.strictObject(fields);
export type Analysis = z.infer<typeof analysisSchema>;
export type Slot = Exclude<keyof Analysis, "refusal" | "kind">;

const system = `${safety}
You reverse-engineer one reference image into the visual recipe an image model needs to regenerate it.
First classify the image kind, then fill every field from visible evidence. Leave fields that do not apply empty.
Keep style and content apart. anchors and every style field describe how the image looks: composition, viewpoint,
light, color, texture, effects such as motion blur, and how type and graphics are treated. Refer to the subject only
as "the subject" there; never name its outfit, the setting or what the text says, so the style can be reused with new content.
Content fields record what is shown: subject, pose, expression, outfit, scene, text and graphics.
Describe people by visible, non-identifying traits; never name or guess who they are, even if they look famous.
Read outfits top to bottom, with color, material and fit; list each accessory separately.
Transcribe readable text exactly, letter for letter, in its original language; skip text you cannot read and say so in warnings.
Classify each text item's role. Brand, product and company names and logo text are brand. Publisher handles, URLs,
watermarks, studio marks and creator signatures are watermark. Describe logos by shape and color, never by brand name, outside the text list.
Describe lens feel and depth of field from what is visible; do not claim focal lengths, camera models or software.
Write short prose phrases an image model can follow, not keyword lists, starting in lowercase. Respect every field's
word budget strictly: the whole recipe must stay around 250 words, so keep only details that change the regenerated image.
In pose and expression, say "the subject" and "their"; never use gendered pronouns there, because the subject may be replaced. In avoid, name only drift risks this image really has,
written as the unwanted result, such as "a covered face" or "cropped shoes".
Check before answering: left and right, facing direction, counts of people and objects, which hand does what,
every accessory, and the exact text.
Report uncertainty in warnings, written in Indonesian (Bahasa Indonesia) because they are shown to the user.`;

export function buildAnalysisRequest(input: Input) {
  validateInput(input);
  const notes = input.notes?.trim() ?? "";
  const prompt = [
    "Reverse-engineer the attached reference image (@image_1).",
    "Translate the user's direction into English in direction; otherwise use an empty string.",
    notesInstruction(notes),
  ].filter(Boolean).join("\n");
  return { system, prompt, images: [input.image.image], schema: analysisSchema, schemaName: "reverse_analysis" };
}

export function buildSlotRequest(slot: Slot, input: Input, currentAnalysis: Analysis) {
  const request = buildAnalysisRequest(input);
  return {
    ...request,
    prompt: `${request.prompt}\nRegenerate only ${slot}; retain other fields as context: ${JSON.stringify(currentAnalysis)}.`,
    schema: z.strictObject({ [slot]: fields[slot], refusal: refusalField }),
    schemaName: `reverse_${slot}`,
  };
}

function validateInput(input: Input): void {
  if (input.image.label !== "@image_1") throw new Error("Reverse expects one image labeled @image_1");
  for (const item of input.replace ?? []) if (!replaceableOptions.includes(item)) throw new Error(`Unknown replaceable content: ${item}`);
}

const unsupported: Partial<Record<Kind, string>> = {
  storyboard: "Gambar ini storyboard. Reverse belum mendukung storyboard; fitur itu menyusul.",
  "character-sheet": "Gambar ini character sheet. Gunakan menu Karakter untuk membuat Base dan Sheet dari satu foto.",
};

/** Model fragments often start like sentences ("Standing…"); they sit mid-sentence here. */
function clean(text: string): string {
  return inline(text.trim().replace(/[.;,\s]+$/, ""));
}
/** Transcribed text keeps its case; only stray end punctuation and spaces go. */
function exact(text: string): string {
  return text.trim().replace(/[;,\s]+$/, "");
}
/** Caps on list fields, in case the model ignores the schema's counts. */
const limits = { anchors: 3, outfit: 8, graphics: 5, avoid: 4 } as const;
/** Word budgets from the schema descriptions; models overrun them, so the app enforces them. */
const budgets = {
  medium: 10, anchor: 15, composition: 35, camera: 25, lighting: 25, color: 25, texture: 25, mood: 8,
  description: 25, pose: 30, expression: 12, outfit: 12, scene: 40, placement: 20, typography: 15,
  graphic: 15, layout: 35, avoid: 15, direction: 35,
} as const;

/**
 * Fit a fragment into its word budget with 25% slack, so a slightly long but whole phrase
 * survives: drop trailing clauses first, then trailing words. Calls `onTrim` when anything
 * was cut. Transcribed text never goes through this.
 */
function fit(text: string, schemaBudget: number, onTrim: () => void): string {
  const budget = Math.ceil(schemaBudget * 1.25);
  const words = (s: string) => s.split(/\s+/).filter(Boolean).length;
  if (words(text) <= budget) return text;
  onTrim();
  const clauses = text.split(/(?<=[,;])\s+/);
  while (clauses.length > 1 && words(clauses.join(" ")) > budget) clauses.pop();
  const kept = clauses.join(" ");
  return words(kept) <= budget ? kept : kept.split(/\s+/).slice(0, budget).join(" ");
}

/** A copy of the analysis with every descriptive fragment fitted to its budget. */
function fitted(analysis: Analysis, onTrim: () => void): Analysis {
  const f = (text: string, budget: number) => fit(text, budget, onTrim);
  const { style, subject } = analysis;
  return {
    ...analysis,
    medium: f(analysis.medium, budgets.medium),
    anchors: analysis.anchors.map((a) => f(a, budgets.anchor)),
    style: {
      composition: f(style.composition, budgets.composition), camera: f(style.camera, budgets.camera),
      lighting: f(style.lighting, budgets.lighting), color: f(style.color, budgets.color),
      texture: f(style.texture, budgets.texture), mood: f(style.mood, budgets.mood),
    },
    subject: { description: f(subject.description, budgets.description), pose: f(subject.pose, budgets.pose), expression: f(subject.expression, budgets.expression) },
    outfit: analysis.outfit.map((o) => f(o, budgets.outfit)),
    scene: f(analysis.scene, budgets.scene),
    text: analysis.text.map((t) => ({ ...t, placement: f(t.placement, budgets.placement), typography: f(t.typography, budgets.typography) })),
    graphics: analysis.graphics.map((g) => f(g, budgets.graphic)),
    layout: f(analysis.layout, budgets.layout),
    avoid: analysis.avoid.map((a) => f(a, budgets.avoid)),
    direction: f(analysis.direction, budgets.direction),
  };
}
function sentence(label: string, text: string): string {
  const value = clean(text);
  return value ? `${label}: ${value}.` : "";
}
function list(items: string[], max = Infinity): string {
  const values = items.map(clean).filter(Boolean).slice(0, max);
  if (values.length < 2) return values[0] ?? "";
  if (values.length === 2) return `${values[0]} and ${values[1]}`;
  return `${values.slice(0, -1).join(", ")}, and ${values.at(-1)}`;
}

type TextItem = Analysis["text"][number];
const placeholderNames: Record<Exclude<TextRole, "watermark">, string> = { headline: "HEADLINE", body: "BODY TEXT", brand: "BRAND" };

/** Exact text for the replica; brands become [BRAND] unless they are the user's own. */
function replicaText(item: TextItem, ownBrand: boolean): string {
  return item.role === "brand" && !ownBrand ? "[BRAND]" : exact(item.content);
}

function textSentences(items: TextItem[], content: (item: TextItem, index: number) => string): string[] {
  return items.map((item, i) => {
    const how = [clean(item.typography), clean(item.placement)].filter(Boolean).join(", ");
    return `Render the text "${content(item, i)}"${how ? ` in ${how}` : ""}.`;
  });
}

/** Numbered per role so a poster with two headlines gets [HEADLINE] and [HEADLINE 2]. */
function placeholders(items: TextItem[], ownBrand: boolean): string[] {
  const seen: Record<string, number> = {};
  return items.map((item) => {
    if (item.role === "brand" && ownBrand) return exact(item.content);
    const name = placeholderNames[item.role as Exclude<TextRole, "watermark">];
    seen[name] = (seen[name] ?? 0) + 1;
    return seen[name] === 1 ? `[${name}]` : `[${name} ${seen[name]}]`;
  });
}

function styleSentences(analysis: Analysis): string[] {
  const { style } = analysis;
  return [
    sentence("Composition", style.composition),
    sentence("Camera", style.camera),
    sentence("Lighting", style.lighting),
    sentence("Color", style.color),
    sentence("Texture", style.texture),
    sentence("Mood", style.mood),
    sentence("Layout", analysis.layout),
    sentence("Graphic elements", list(analysis.graphics, limits.graphics)),
  ];
}

function subjectSentence(subject: string, analysis: Analysis): string {
  const parts = [subject.trim(), clean(analysis.subject.pose), clean(analysis.subject.expression)].filter(Boolean);
  return parts.length ? `Subject: ${parts.join(", ")}.` : "";
}

export function assemble(raw: Analysis, input: Input): PromptResult {
  validateInput(input);
  let trimmed = false;
  const analysis = fitted(raw, () => { trimmed = true; });
  if (analysis.refusal !== null) return { prompts: [], attachments: [], refusal: analysis.refusal };
  const blocked = unsupported[analysis.kind];
  if (blocked) return { prompts: [], attachments: [], refusal: blocked };

  const replace = new Set(input.replace ?? defaultReplace);
  const ownBrand = input.ownBrand ?? false;
  const warnings = [...analysis.warnings];
  if (trimmed) warnings.push("Beberapa deskripsi melebihi anggaran kata dan dipangkas; detail sekunder dibuang.");
  const texts = analysis.text.filter((item) => item.role !== "watermark" && exact(item.content));
  const dropped = analysis.text.filter((item) => item.role === "watermark").map((item) => exact(item.content)).filter(Boolean);
  if (dropped.length) warnings.push(`Watermark dan handle dibuang dari prompt: ${dropped.join(", ")}.`);
  const brands = texts.filter((item) => item.role === "brand").map((item) => exact(item.content));
  if (brands.length && !ownBrand) warnings.push(`Merek diganti [BRAND]: ${brands.join(", ")}. Aktifkan "Merek milik saya" bila aset ini milikmu.`);

  const opening = `Create a ${clean(analysis.format)} ${clean(analysis.medium)}.`;
  const anchors = analysis.anchors.map(clean).filter(Boolean).slice(0, limits.anchors);
  const keyFeatures = anchors.length ? `Key features: ${anchors.join("; ")}.` : "";
  const avoid = analysis.avoid.map(clean).filter(Boolean).slice(0, limits.avoid);
  const closing = avoid.length ? `Avoid: ${avoid.join("; ")}.` : "";
  const outfit = list(analysis.outfit, limits.outfit);

  const replica = [
    opening, keyFeatures,
    subjectSentence(clean(analysis.subject.description), analysis),
    outfit ? `Wearing ${outfit}.` : "",
    sentence("Setting", analysis.scene),
    ...styleSentences(analysis),
    ...textSentences(texts, (item) => replicaText(item, ownBrand)),
    closing,
  ];

  const names = placeholders(texts, ownBrand);
  const template = [
    opening, keyFeatures,
    subjectSentence(input.savedCharacter?.identity ?? "[SUBJECT]", analysis),
    outfit ? (replace.has("outfit") ? "Wearing [OUTFIT]." : `Wearing ${outfit}.`) : "",
    analysis.scene.trim() ? (replace.has("scene") ? "Setting: [SCENE]." : sentence("Setting", analysis.scene)) : "",
    ...styleSentences(analysis),
    ...textSentences(texts, (item, i) => replace.has("text") ? names[i]! : replicaText(item, ownBrand)),
    sentence("Direction", analysis.direction),
    closing,
  ];

  const prompts = [replica, template].map((parts) => parts.filter(Boolean).map(capitalize).join(" "));
  const attachmentGuide = [
    "Kedua prompt berdiri sendiri; tidak perlu melampirkan gambar di Flow.",
    ...(/\[[A-Z][A-Z0-9 ]*\]/.test(prompts[1]!) ? ["Isi setiap [PLACEHOLDER] di Template gaya sebelum menyalin ke Flow."] : []),
  ];
  return { prompts, attachments: [], refusal: null, warnings, attachmentGuide };
}
