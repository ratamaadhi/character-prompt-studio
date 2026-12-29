import { diagnosticLanguage, translate, type Locale } from "../locale.ts";
import * as z from "zod";
import { capitalize, refusalField, safetyFor, type LabeledImage, type PromptResult } from "./shared.ts";
import { warningTemplate, type WarningCatalog } from "./warning-text.ts";

/**
 * Reverse (D47): one reference image → its style, plus the few things a user would replace.
 * The app assembles one prompt. With nothing replaced it recreates the image; with new content
 * it applies the same style to that content. Rules inventory: docs/prompt-modules/reverse.md.
 */
export const id = "reverse";
export const version = "3.0.0";

/** Panel of the one prompt. 0–2 belong to jobs from before D47: Replika, Template gaya, Instruksi edit. */
export const PROMPT_PANEL = 3;
export const CONTENT_MAX_LENGTH = 600;

export const kinds = ["photo", "poster", "collage", "storyboard", "character-sheet"] as const;
export type Kind = typeof kinds[number];

const text = (description: string) => z.string().describe(description);
const treatment = text('One English phrase containing the token {X} exactly once, saying where and how this content appears. It must stay true for any replacement and never hint at the original. For lettering put {X} in double quotes and describe the lettering.');

export const analysisSchema = z.strictObject({
  kind: z.enum(kinds).describe("What the image is. A collage may tell about one person; character-sheet is only a neutral multi-view turnaround of one character."),
  lead: z.enum(["person", "object", "text", "scene"]).describe("What dominates the image. object = food, building, vehicle, product, animal or any other thing. text = the lettering itself is the artwork. scene = no single dominant thing."),
  format: text('Orientation and ratio, e.g. "vertical 3:4".'),
  medium: text("Technique only, never what is depicted; at most 12 words."),
  signature: z.array(text("At most 18 words.")).describe("3 to 5 things that make this image recognisable as a style and must survive any new content."),
  style: z.strictObject({
    composition: text("At most 35 words."),
    camera: text("At most 25 words; empty for flat graphics."),
    lighting: text("At most 25 words."),
    color: text("At most 25 words."),
    texture: text("At most 25 words."),
    mood: text("At most 8 words."),
  }),
  fields: z.array(z.strictObject({
    key: text("Short lowercase id, unique."),
    label: text("Short form label in the language of the warnings."),
    kind: z.enum(["person", "outfit", "object", "scene", "text", "theme"]),
    original: text("What the image shows now; exact transcription for text. At most 40 words."),
    treatment,
  })).min(1).describe("1 to 5 things a user would want to replace, most important first; the first one is the lead."),
  details: z.array(z.strictObject({
    kind: z.enum(["scene", "prop", "text", "brand"]).describe("brand = the lettering of a real brand, company or product name readable in the image. A design that only resembles a brand is not one: describe it generically, without the name."),
    original: text("At most 25 words; exact transcription for text and brand."),
    treatment,
    belongsTo: text("Key of the field this detail depends on: it would be wrong or odd once that field is replaced. Empty when it fits any content."),
  })).describe("Everything else shown; at most 30."),
  avoid: z.array(text("At most 12 words; valid for any content.")).describe("At most 3 drift risks."),
  warnings: z.array(z.string()).describe("Only real uncertainty the user should know about; usually empty."),
  refusal: refusalField,
});
export type Analysis = z.infer<typeof analysisSchema>;
type Field = Analysis["fields"][number];
type Detail = Analysis["details"][number];

const MAX = { signature: 5, fields: 5, details: 30, avoid: 3 } as const;

export type ItemId = `field:${number}` | `detail:${number}`;
/** Replaced content of one item. Empty text = left out of the prompt. */
export interface ContentEntry {
  /** What the form shows: the user's own words, or the runner's. */
  text: string;
  /** `ai`: the runner rewrote it because the user's content no longer fitted the original. */
  by: "user" | "ai";
  /** English wording for the prompt when it differs from `text`; never set for lettering. */
  prompt?: string;
}
export type Content = Partial<Record<ItemId, ContentEntry>>;
/** What the user typed, by item; an item left out follows the image or the runner. */
export type ContentEdits = Partial<Record<ItemId, string>>;

export interface Input {
  /** The reference, always `@image_1`. */
  image: LabeledImage;
  /** The brands in the image are the user's own, so their lettering is kept. */
  ownBrand?: boolean;
  /** Guides the analysis; never enters the prompt. */
  agentNotes?: string;
  content?: Content;
}

export interface Item {
  id: ItemId;
  kind: Field["kind"] | Detail["kind"];
  /** Set for fields only. */
  label?: string;
  original: string;
  treatment: string;
  belongsTo: string;
  /** Current content; empty when left out. */
  value: string;
  state: "original" | "ai" | "user" | "removed";
}

const isLettering = (kind: Item["kind"]) => kind === "text" || kind === "brand";

/** Whether a stored analysis can be edited here; jobs from before D47 only keep their prompts. */
export function isCurrentAnalysis(analysis: unknown): analysis is Analysis {
  return analysisSchema.safeParse(analysis).success;
}

/** Every replaceable thing in prompt order, with what the prompt says about it now. */
export function items(analysis: Analysis, input: Pick<Input, "content" | "ownBrand">): Item[] {
  const item = (id: ItemId, source: Field | Detail): Item => {
    const entry = input.content?.[id];
    const hidden = source.kind === "brand" && !input.ownBrand;
    const value = entry ? entry.text : hidden ? "" : source.original;
    return {
      id, kind: source.kind, original: source.original, treatment: source.treatment,
      ...("label" in source ? { label: source.label } : {}),
      belongsTo: "belongsTo" in source ? source.belongsTo : "",
      value,
      state: !value.trim() ? "removed" : entry ? entry.by : "original",
    };
  };
  return [
    ...analysis.fields.slice(0, MAX.fields).map((field, i) => item(`field:${i}`, field)),
    ...analysis.details.slice(0, MAX.details).map((detail, i) => item(`detail:${i}`, detail)),
  ];
}

/** Lettering the prompt will print that the user did not type: worth a check before publishing. */
export function unreviewedLettering(list: readonly Item[]): Item[] {
  if (!list.some((item) => item.state === "user")) return [];
  return list.filter((item) => isLettering(item.kind) && (item.state === "ai" || item.state === "original"));
}

const systemFor = (locale: Locale) => `${safetyFor(locale)}
You separate the style of one reference image from its content, so the same look can be applied to something else entirely.
Style = medium, signature, style and avoid. They must stay true after every field is replaced. Say "the main element" for the lead; never name what is depicted (no building, dish, garment, person, street, mountain), nor what the text says.
Effects that make the image recognisable are signature even when made of things: a motion-blurred crowd around a sharp figure, a big disk behind the main element, handwritten margin notes, a ring of small vignettes.
Content = fields and details. Decide what leads: the dominant thing is always the first field, whether person, food, building, vehicle or lettering. A dominant building is an object, not a scene.
Use at most 5 fields: only what a user would first want to change. When many small scenes or notes share one idea, as in a collage about one person, do not make a field for each: add one field of kind theme that sums up the idea in original, with a treatment such as "small vignettes and notes tell about {X}", and list every vignette and note as details that belong to it. A person repeated in many scenes is one person field.
Every other thing shown goes in details, with belongsTo set honestly: toppings belong to the dish, a bag or a slogan on a shirt belongs to the outfit, copy that names the product belongs to the product.
Do not repeat in details what signature already covers. Leave out watermarks, handles, phone numbers, contact lines and creator signatures.
Describe people by visible, non-identifying traits; never name or guess who they are, even if they look famous. Include pose, facing direction and which hand does what.
Transcribe readable text exactly, letter for letter, in its original language. Never add a text item for lettering you cannot read; mention it in warnings instead.
Describe lens feel and depth of field from what is visible; do not claim focal lengths, camera models or software.
Phrases start in lowercase without a final period.
Write labels and warnings in ${diagnosticLanguage(locale)} because they are shown to the user.`;

export function buildAnalysisRequest(input: Input, locale: Locale = "id") {
  if (input.image.label !== "@image_1") throw new Error("Reverse expects one image labeled @image_1");
  const notes = input.agentNotes?.trim();
  return {
    system: systemFor(locale),
    prompt: [
      "Separate the style and the content of the attached reference image (@image_1).",
      notes ? `Instructions for the analyst only (guide the analysis; never copy them into any field): ${notes}` : "",
    ].filter(Boolean).join("\n"),
    images: [input.image.image],
    schema: analysisSchema,
    schemaName: "reverse_analysis",
  };
}

const adaptationSchema = z.strictObject({
  replaced: z.array(z.strictObject({ id: z.string(), value: text("The user's words as a short English phrase, nothing added.") })).describe("One entry per replaced item that is not lettering."),
  items: z.array(z.strictObject({
    id: z.string(),
    action: z.enum(["keep", "rewrite", "drop"]),
    value: text("New value for {X}; empty unless rewrite."),
  })).describe("One entry per remaining item."),
  refusal: refusalField,
});
export type Adaptation = z.infer<typeof adaptationSchema>;

const adaptSystemFor = (locale: Locale) => `${safetyFor(locale)}
A user reuses the style of an image with new content. They replaced some items. Translate each replaced item that is not lettering into a short English phrase with its article ("a steam locomotive"), then decide for every remaining item:
keep: its current value still fits the new content, or has nothing to do with it.
rewrite: its current value contradicts the new content or leaks the old one; give a value that fits, of the same type and similar length, that reads correctly in place of {X} in its treatment.
drop: it makes no sense any more.
Keep as much as possible: replacing a person does not change the place. Replaced clothing drops old accessories and any slogan on it unless they suit the new clothing.
Lettering must be short and correctly spelled, in the language of the original unless the user's values say otherwise. Never invent brands, prices, discounts, dates, contacts or claims. Descriptions are in English.`;

/** Whether the user's content needs the runner: to translate it, or to fit the rest of the image around it. */
export function needsAdaptation(analysis: Analysis, input: Input, edits: ContentEdits): boolean {
  const owned = items(analysis, input).filter((item) => edits[item.id] !== undefined);
  const current = (id: ItemId) => input.content?.[id]?.by === "user" ? input.content[id].text : undefined;
  // Leaving out a field nothing depends on changes nothing else.
  const fieldsChanged = analysis.fields.some(({ key }, i) => edits[`field:${i}`] !== current(`field:${i}`)
    && (edits[`field:${i}`] !== "" || analysis.details.some((detail) => detail.belongsTo === key)));
  return (fieldsChanged && owned.some((item) => item.id.startsWith("field:")))
    || owned.some((item) => !isLettering(item.kind) && edits[item.id] !== "" && edits[item.id] !== current(item.id));
}

export function buildAdaptationRequest(analysis: Analysis, input: Input, edits: ContentEdits, locale: Locale = "id") {
  const list = items(analysis, input);
  const describe = ({ id, kind, original, treatment }: Item) => ({ id, kind, original, treatment });
  return {
    system: adaptSystemFor(locale),
    prompt: JSON.stringify({
      replaced: list.filter((item) => edits[item.id]).map((item) => ({ ...describe(item), new: edits[item.id] })),
      removed: list.filter((item) => edits[item.id] === "").map(describe),
      items: list.filter((item) => edits[item.id] === undefined && item.kind !== "brand").map((item) => ({
        ...describe(item),
        ...(item.belongsTo ? { belongsTo: fieldId(analysis, item.belongsTo) } : {}),
        ...(item.state === "ai" ? { current: item.value } : {}),
      })),
    }),
    images: [],
    schema: adaptationSchema,
    schemaName: "reverse_adaptation",
  };
}

const fieldId = (analysis: Analysis, key: string): ItemId | undefined => {
  const index = analysis.fields.findIndex((field) => field.key === key);
  return index < 0 ? undefined : `field:${index}`;
};

/** Merges the user's content with the runner's; without `adaptation` the runner's earlier answers stay. */
export function mergeContent(analysis: Analysis, input: Input, edits: ContentEdits, adaptation?: Adaptation): Content {
  const translated = new Map(adaptation?.replaced.map((entry) => [entry.id, entry.value.trim()]));
  const adapted = new Map(adaptation?.items.map((entry) => [entry.id, entry]));
  const fieldsReplaced = analysis.fields.some((_, i) => edits[`field:${i}`] !== undefined);
  const content: Content = {};
  for (const { id, kind } of items(analysis, input)) {
    const previous = input.content?.[id];
    const edit = edits[id]?.trim();
    if (edit !== undefined) {
      const prompt = translated.get(id) || (previous?.by === "user" && previous.text === edit ? previous.prompt : undefined);
      content[id] = { text: edit, by: "user", ...(prompt && prompt !== edit && !isLettering(kind) ? { prompt } : {}) };
      continue;
    }
    if (!fieldsReplaced || kind === "brand") continue;
    const answer = adapted.get(id);
    if (answer?.action === "drop") content[id] = { text: "", by: "ai" };
    else if (answer?.action === "rewrite" && answer.value.trim()) content[id] = { text: answer.value.trim(), by: "ai" };
    else if (previous?.by === "ai") content[id] = previous;
  }
  return content;
}

export function validateEdits(analysis: Analysis, input: Input, edits: ContentEdits, locale: Locale): void {
  const known = new Set<string>(items(analysis, input).map((item) => item.id));
  for (const [id, value = ""] of Object.entries(edits)) {
    if (!known.has(id)) throw new Error(translate(locale, `Isi tidak dikenal: ${id}.`, `Unknown content: ${id}.`));
    if (value.length > CONTENT_MAX_LENGTH) throw new Error(translate(locale, `Isi maksimal ${CONTENT_MAX_LENGTH} karakter.`, `Content can use up to ${CONTENT_MAX_LENGTH} characters.`));
  }
}

export const REVERSE_WARNINGS = {
  brandsLeftOut: {
    id: (names) => `Merek dibuang dari prompt: ${names}. Aktifkan "Merek di gambar milik saya" bila itu merek Anda.`,
    en: (names) => `Brands were left out of the prompt: ${names}. Turn on "Brands in image belong to me" if they are yours.`,
  },
} as const satisfies WarningCatalog;

const unsupported: Partial<Record<Kind, [string, string]>> = {
  storyboard: ["Gambar ini storyboard. Reverse belum mendukung storyboard; fitur itu menyusul.", "Reverse does not support storyboards yet."],
  "character-sheet": ["Gambar ini character sheet. Gunakan menu Karakter untuk membuat Base dan Sheet dari satu foto.", "This image is a character sheet. Use Character to create a Base and Sheet from one photo."],
};

/** A phrase as a sentence: capitalized, with one full stop. */
const sentence = (phrase: string) => `${capitalize(phrase.trim().replace(/[.;,\s]+$/, ""))}.`;

/** `treatment` with its content filled in, and where that content sits. */
function place(item: Item, value: string): { text: string; start: number; end: number } {
  const lettering = isLettering(item.kind);
  const content = value.trim().replace(/\s*\n\s*/g, " / ").replace(/[;,\s]+$/, "");
  const shown = lettering ? content.replace(/["“”]/g, "'") : content.replace(/\.+$/, "");
  const pattern = item.treatment.includes("{X}") ? item.treatment : `${item.treatment}: ${lettering ? '"{X}"' : "{X}"}`;
  const start = pattern.trimStart().indexOf("{X}");
  const filled = sentence(pattern.trimStart().replace("{X}", () => start === 0 ? capitalize(shown) : shown));
  return { text: filled, start, end: start + shown.length };
}

export function assemble(analysis: Analysis, input: Input, locale: Locale = "id"): PromptResult {
  const refusal = analysis.refusal ?? (unsupported[analysis.kind] ? translate(locale, ...unsupported[analysis.kind]!) : null);
  if (refusal !== null) return { prompts: [], attachments: [], refusal };

  const { style } = analysis;
  const list = items(analysis, input);
  const changes: NonNullable<PromptResult["changes"]> = [];
  let prompt = `Create a ${analysis.format} image: ${analysis.medium}.`;
  const add = (part: string) => { if (part) prompt += ` ${part}`; };

  const phrases = (values: string[], max: number) => values.slice(0, max).map((value) => value.trim().replace(/[.;\s]+$/, "")).filter(Boolean).join("; ");
  const signature = phrases(analysis.signature, MAX.signature);
  if (signature) add(`Signature look: ${signature}.`);
  for (const item of list) {
    if (item.state === "removed") {
      if (input.content?.[item.id]) changes.push({ panel: PROMPT_PANEL, start: prompt.length, end: prompt.length, part: item.id, removed: true });
      continue;
    }
    const placed = place(item, input.content?.[item.id]?.prompt ?? item.value);
    const offset = prompt.length + 1;
    add(placed.text);
    if (item.state !== "original") changes.push({ panel: PROMPT_PANEL, start: offset + placed.start, end: offset + placed.end, part: item.id });
  }
  for (const key of ["composition", "camera", "lighting", "color", "texture", "mood"] as const) {
    if (style[key].trim()) add(sentence(`${key}: ${style[key]}`));
  }
  const avoid = phrases(analysis.avoid, MAX.avoid);
  if (avoid) add(`Avoid: ${avoid}.`);

  const brands = list.filter((item) => item.kind === "brand" && !input.ownBrand && !input.content?.[item.id]).map((item) => item.original.replace(/\s*\n\s*/g, " "));
  const warnings = [...analysis.warnings, ...(brands.length ? [warningTemplate(locale, REVERSE_WARNINGS.brandsLeftOut, [...new Set(brands)].join(", "))] : [])];
  return { prompts: [prompt], attachments: [], refusal: null, warnings, changes };
}
