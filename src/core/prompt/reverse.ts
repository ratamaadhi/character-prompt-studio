import { diagnosticLanguage, translate, type Locale } from "../locale.ts";
import * as z from "zod";
import { capitalize, inline, notesInstruction, refusalField, safetyFor, type LabeledImage, type PromptResult } from "./shared.ts";
import { warningTemplate, warningText, type WarningCatalog } from "./warning-text.ts";

/**
 * Reverse: one reference image → a faithful Replika prompt and a reusable Template gaya.
 * Derived from two source skills (D6, D17): image-2-reverse-prompt (style DNA vs. replaceable
 * content, recreation mode, placeholders, typography handling) and image-reverse-prompt
 * (classify first, layered metadata, verification gate). Inventory: docs/prompt-modules/reverse.md.
 */
export const id = "reverse";
export const version = "2.1.0";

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
  agentNotes?: string;
  parts?: Partial<Record<PartId, PartSetting>>;
  /** Stored origin of an upgraded v1 analysis. */
  legacyOrigin?: boolean;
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
export const analysisSchemaV1 = z.strictObject(fields);
// Arrays keep the runner JSON Schema compatible with strict structured output.
const boxSchema = z.array(z.number());
const makeFields = <B extends z.ZodType, C extends z.ZodType>(box: B, boxes: C) => {
return { ...fields,
  subject: z.strictObject({ description: z.string().describe("Main subject with visible, non-identifying traits (age range, build, hair); at most 25 words. For a product, describe the product."), appearances: z.array(z.strictObject({location: z.string().describe("At most 10 words."), pose: z.string().describe("Pose, stance, hands and orientation; at most 30 words."), expression: z.string().describe("Facial expression and gaze; at most 12 words."), box})).min(1) }).nullable(),
  outfit: z.array(z.strictObject({description: z.string().describe("One garment or accessory with color, material and fit; at most 12 words."), locations: z.array(z.string()), boxes})),
  elements: z.array(z.strictObject({kind: z.enum(["panel", "prop", "figure", "scenery", "graphic"]).describe("panel: a photo panel; prop: an object; figure: a secondary person, animal or POV body part; scenery: a background feature; graphic: a shape or overlay."), description: z.string().describe("At most 15 words."), locations: z.array(z.string()), boxes})),
  text: z.array(z.strictObject({ ...fields.text.element.shape, box })),
};
};
const { graphics: _graphics, ...analysisFields } = makeFields(boxSchema.nullable().optional(), z.array(boxSchema.nullable()).optional());
const { graphics: _requestGraphics, ...overlayRequestFields } = makeFields(boxSchema.nullable(), z.array(boxSchema.nullable()));
const { graphics: _noBoxGraphics, ...withOptionalBoxes } = makeFields(boxSchema.nullable().optional(), z.array(boxSchema.nullable()).optional());
const requestFields = { ...withOptionalBoxes,
  subject: withOptionalBoxes.subject.unwrap().extend({ appearances: z.array(withOptionalBoxes.subject.unwrap().shape.appearances.element.omit({box:true})).min(1) }).nullable(),
  outfit: z.array(withOptionalBoxes.outfit.element.omit({boxes:true})),
  elements: z.array(withOptionalBoxes.elements.element.omit({boxes:true})),
  text: z.array(withOptionalBoxes.text.element.omit({box:true})),
};
// Only these runners passed the bounding-box spike: spike/bbox/results.md.
export const overlayRunners = new Set<string>(["claude-code", "codex"]);
export const analysisSchema = z.strictObject(analysisFields);
export type AnalysisV1 = z.infer<typeof analysisSchemaV1>;
const upgradedAnalyses = new WeakSet<object>();
export function upgradeAnalysis(old: AnalysisV1): Analysis {
  const { graphics, subject, outfit, ...rest } = old;
  const upgraded: Analysis = { ...rest, subject: [subject.description, subject.pose, subject.expression].some(s => s.trim()) ? {description: subject.description, appearances: [{location: "", pose: subject.pose, expression: subject.expression}]} : null, outfit: outfit.map(description => ({description, locations: []})), elements: graphics.map(description => ({kind: "graphic" as const, description, locations: []})) };
  upgradedAnalyses.add(upgraded);
  return upgraded;
}
export type PartId = "subject" | "scene" | "direction" | `pose:${number}` | `outfit:${number}` | `element:${number}` | `text:${number}`;
export type PartMode = "keep" | "placeholder" | "custom" | "remove";
export interface PartSetting { mode: PartMode; text?: string }
/** [x0, y0, x1, y1] on the reference image, normalized 0–1000, origin top-left. */
export type Box = [number, number, number, number];
export interface Region { box: Box; location: string }
export interface Part { regions?: Region[]; id: PartId; group: "subject" | "pose" | "outfit" | "element" | "text" | "scene" | "direction"; kind?: Analysis["elements"][number]["kind"]; label: string; original: string; locations: string[]; modes: PartMode[]; defaultMode: PartMode }

export type Analysis = z.infer<typeof analysisSchema>;
export type Slot = Exclude<keyof Analysis, "refusal" | "kind">;

const systemFor = (locale: Locale) => `${safetyFor(locale)}
You reverse-engineer one reference image into the visual recipe an image model needs to regenerate it.
First classify the image kind, then fill every field from visible evidence. Leave fields that do not apply empty.
Keep style and content apart. anchors and every style field describe how the image looks: composition, viewpoint,
light, color, texture, effects such as motion blur, and how type and graphics are treated. Refer to the subject only
as "the subject" there; never name its outfit, the setting or what the text says, so the style can be reused with new content. When subject is null, do not refer to a subject in anchors or any style field.
Content fields record what is shown: subject, appearances, outfit, scene, text and elements. Set subject to null when there is no main person, animal or product. Tiny silhouettes and POV hands or feet are figure elements, never the main subject. Each collage photo panel is a panel element. Lighting, texture and line style are never elements. Record shared outfit and element locations together; group similar small icons.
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
Report uncertainty in warnings, written in ${diagnosticLanguage(locale)} because they are shown to the user.`;

const boxGuidance = 'For each appearance and text item give a box, and for outfit and elements give one box per location in the same order. Use [x0,y0,x1,y1] normalized to 0–1000, origin top-left, bottom-right (1000,1000); make each box tight around the visible element. Use null for an individual box that cannot be determined, including an entry in boxes for each such location.';

export function buildAnalysisRequest(input: Input, includeBoxes = false, locale: Locale = "id") {
  validateInput(input);
  const notes = input.notes?.trim() ?? "";
  const prompt = [
    "Reverse-engineer the attached reference image (@image_1).",
    notes ? "Translate the user's notes into English in direction." : "There are no user notes: direction must be an empty string.",
    notesInstruction(notes),
    input.agentNotes?.trim() ? `Instructions for the analyst only (guide the analysis; never copy them into direction or any other field): ${input.agentNotes.trim()}` : "",
  ].filter(Boolean).join("\n");
  const system = systemFor(locale);
  return { system: includeBoxes ? `${system}\n${boxGuidance}` : system, prompt, images: [input.image.image], schema: z.strictObject(includeBoxes ? overlayRequestFields : requestFields), schemaName: "reverse_analysis" };
}

export function buildSlotRequest(slot: Slot, input: Input, currentAnalysis: Analysis, includeBoxes = false, locale: Locale = "id") {
  const request = buildAnalysisRequest(input, includeBoxes, locale);
  return {
    ...request,
    prompt: `${request.prompt}\nRegenerate only ${slot}; retain other fields as context: ${JSON.stringify(withoutGeometry(currentAnalysis))}.`,
    schema: z.strictObject({ [slot]: (includeBoxes ? overlayRequestFields : requestFields)[slot], refusal: refusalField }),
    schemaName: `reverse_${slot}`,
  };
}

function validateInput(input: Input): void {
  if (input.image.label !== "@image_1") throw new Error("Reverse expects one image labeled @image_1");
  for (const item of input.replace ?? []) if (!replaceableOptions.includes(item)) throw new Error(`Unknown replaceable content: ${item}`);
}

const unsupported: Partial<Record<Kind, [string, string]>> = {
  storyboard: ["Gambar ini storyboard. Reverse belum mendukung storyboard; fitur itu menyusul.", "Reverse does not support storyboards yet."],
  "character-sheet": ["Gambar ini character sheet. Gunakan menu Karakter untuk membuat Base dan Sheet dari satu foto.", "This image is a character sheet. Use Character to create a Base and Sheet from one photo."],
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
const limits = { anchors: 3, outfit: 12, elements: 40, avoid: 4 } as const;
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
function fitted(analysis: Analysis, onTrim: () => void, legacy = false): Analysis {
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
    subject: subject && { description: f(subject.description, budgets.description), appearances: subject.appearances.map(a => ({location: f(a.location, 10), pose: f(a.pose, budgets.pose), expression: f(a.expression, budgets.expression)})) },
    outfit: analysis.outfit.slice(0, legacy ? 8 : limits.outfit).map((o) => ({...o, description: f(o.description, budgets.outfit), locations: o.locations.map(x => f(x, 10))})),
    scene: f(analysis.scene, budgets.scene),
    text: analysis.text.map((t) => ({ ...t, placement: f(t.placement, budgets.placement), typography: f(t.typography, budgets.typography) })),
    elements: analysis.elements.slice(0, legacy ? 5 : limits.elements).map((g) => ({...g, description: f(g.description, budgets.graphic), locations: g.locations.map(x => f(x, 10))})),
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


function validRegions(boxes: Array<number[] | null | undefined>, locations: string[]): Region[] {
  return boxes.flatMap((box, i) => {
    if (!box || box.length !== 4 || !box.every(Number.isFinite)) return [];
    const [x0,y0,x1,y1] = box.map(n => Math.max(0, Math.min(1000, n))) as Box;
    return x0 < x1 && y0 < y1 ? [{box: [x0,y0,x1,y1] as Box, location: locations[i] ?? ""}] : [];
  });
}

export function parts(analysis: Analysis, input: Input): Part[] {
  const replace = new Set(input.replace ?? defaultReplace);
  const all: PartMode[] = ["keep", "placeholder", "custom", "remove"];
  const result: Part[] = [];
  const add = (p: Part) => { if (p.regions?.length === 0) delete p.regions; result.push(p); };
  if (analysis.subject) {
    add({regions:validRegions(analysis.subject.appearances.map(a=>a.box), analysis.subject.appearances.map(a=>a.location)),id:"subject",group:"subject",label:"Subjek",original:analysis.subject.description,locations:analysis.subject.appearances.map(a=>a.location).filter(Boolean),modes:["keep","placeholder","custom"],defaultMode:"placeholder"});
    // Pose has no image region of its own: its box is the appearance's, which the subject already covers. Clicking the subject opens the "Subjek & pose" group.
    analysis.subject.appearances.forEach((a,i)=>add({id:`pose:${i}`,group:"pose",label:`Pose ${i+1}`,original:[a.pose,a.expression].map(clean).filter(Boolean).join(", "),locations:[a.location].filter(Boolean),modes:["keep","placeholder","custom"],defaultMode:"keep"}));
  }
  analysis.outfit.slice(0,input.legacyOrigin || upgradedAnalyses.has(analysis) ? 8 : limits.outfit).forEach((o,i)=>add({regions:validRegions(o.boxes ?? [], o.locations),id:`outfit:${i}`,group:"outfit",label:`Outfit ${i+1}`,original:o.description,locations:o.locations,modes:all,defaultMode:replace.has("outfit")?"placeholder":"keep"}));
  const kindCounts: Record<string, number> = {};
  analysis.elements.slice(0,input.legacyOrigin || upgradedAnalyses.has(analysis) ? 5 : limits.elements).forEach((e,i)=>{ const n = kindCounts[e.kind] = (kindCounts[e.kind] ?? 0) + 1; add({regions:validRegions(e.boxes ?? [], e.locations),id:`element:${i}`,group:"element",kind:e.kind,label:`${({panel:"Panel",prop:"Properti",figure:"Figur",scenery:"Elemen latar",graphic:"Grafis"})[e.kind]} ${n}`,original:e.description,locations:e.locations,modes:e.kind==="graphic"?["keep","remove"]:e.kind==="figure"||e.kind==="scenery"?["keep","custom","remove"]:all,defaultMode:"keep"}); });
  analysis.text.forEach((t,i)=>{ if(t.role!=="watermark" && t.content.trim()) add({regions:validRegions([t.box], [t.placement]),id:`text:${i}`,group:"text",label:({headline:"Judul",body:"Teks",brand:"Merek"})[t.role],original:t.content,locations:[t.placement].filter(Boolean),modes:t.role==="brand"&&!input.ownBrand?["placeholder","custom","remove"]:all,defaultMode:t.role==="brand"&&input.ownBrand?"keep":replace.has("text")||t.role==="brand"?"placeholder":"keep"}); });
  if(analysis.scene.trim()) add({id:"scene",group:"scene",label:"Latar",original:analysis.scene,locations:[],modes:all,defaultMode:replace.has("scene")?"placeholder":"keep"});
  add({id:"direction",group:"direction",label:"Arahan global",// Direction only ever comes from "Arahan untuk template"; a model that copies "Arahan untuk agent" into it is ignored.
  original:input.notes?.trim() ? analysis.direction : "",locations:[],modes:["keep","custom","remove"],defaultMode:"keep"});
  return result;
}
/** Part labels are Indonesian, so English errors name the part by its id. */
export function validateParts(analysis: Analysis, input: Input, settings: Partial<Record<PartId, PartSetting>> = input.parts ?? {}, locale: Locale = "id"): void {
  const known = new Map(parts(analysis,input).map(p=>[p.id,p]));
  for(const [id, setting] of Object.entries(settings)) {
    const part=known.get(id as PartId);
    if(!part) throw new Error(translate(locale, `Bagian tidak dikenal: ${id}.`, `Unknown part: ${id}.`));
    if(!setting || !part.modes.includes(setting.mode)) throw new Error(translate(locale, `Mode tidak diizinkan untuk ${part.label}.`, `This mode is not allowed for part ${id}.`));
    if(setting.mode==="custom" && (typeof setting.text!=="string" || !setting.text.trim())) throw new Error(translate(locale, `Teks untuk ${part.label} wajib diisi.`, `Enter text for part ${id}.`));
  }
}
export const stalePartsWarning = "Beberapa pengaturan bagian tidak cocok lagi dengan analisis dan diabaikan.";
export const stalePartsWarningFor = (locale: Locale) =>
  translate(locale, stalePartsWarning, "Some part settings no longer match the analysis and were skipped.");
export function pruneParts(analysis: Analysis, input: Input): { settings: Partial<Record<PartId, PartSetting>>; removed: boolean } {
  const known = new Map(parts(analysis, input).map(p => [p.id, p]));
  const settings: Partial<Record<PartId, PartSetting>> = {};
  let removed = false;
  for (const [id, setting] of Object.entries(input.parts ?? {})) {
    const part = known.get(id as PartId);
    if (!part || !setting || !part.modes.includes(setting.mode) || (setting.mode === "custom" && (typeof setting.text !== "string" || !setting.text.trim()))) { removed = true; continue; }
    settings[id as PartId] = setting;
  }
  return {settings, removed};
}
const effective = (p: Part, input: Input): PartSetting => input.parts?.[p.id] ?? (p.group === "subject" && input.savedCharacter ? {mode:"custom", text:input.savedCharacter.identity} : {mode:p.defaultMode});
const changed = (p: Part, input: Input) => {const s=effective(p,input); return !(p.group === "subject" && input.savedCharacter && !input.parts?.subject) && (s.mode==="custom" || s.mode!==p.defaultMode);};
const located = (description:string, locations:string[]) => [description,...locations.filter(Boolean)].join(", ");
const sharedLocation = (description:string, locations:string[], outfit = false) => { const all = locations.filter(Boolean); const visible = all.filter(x => !(outfit && x.toLowerCase() === "worn by the subject")); return description + (visible.length ? `${outfit && all.length > 1 ? ", also shown as " : ", "}${visible[0]}${visible.slice(1).map(x => `, also shown as ${x}`).join("")}` : ""); };
const end = (s:string) => `${s.trim().replace(/[.\s]+$/,"")}.`;
export function editInstruction(analysis: Analysis, rawInput: Input): string {
  const input = {...rawInput, parts:pruneParts(analysis,rawInput).settings};
  const all = parts(analysis,input);
  const edits=all.filter(p=>effective(p,input).mode !== "keep");
  const outfit = all.filter(p=>p.group === "outfit" && p.defaultMode === "placeholder" && !["keep", "remove"].includes(effective(p,input).mode));
  const combineOutfit = outfit.length > 1;
  let emittedOutfit = false;
  const lines=edits.map(p=>{
    const setting=effective(p,input);
    const raw=setting.mode==="placeholder" ? placeholderFor(p, analysis, input) : setting.mode==="keep" ? p.original : setting.text ?? "";
    // Text is quoted verbatim; descriptions sit mid-sentence, so their own end punctuation goes.
    const replacement=p.group==="text" ? raw : raw.trim().replace(/[.;,\s]+$/,"");
    const textRole = p.group === "text" ? analysis.text[Number(p.id.split(":")[1])]!.role : "";
    const role=p.group==="subject"?"the subject":p.group==="outfit"?(analysis.subject ? "the subject's outfit" : "the outfit"):p.group==="scene"?"the setting":p.group==="text"?(textRole === "body" ? "the body text" : `the ${textRole}`):p.original;
    const original=p.defaultMode==="placeholder" || p.group==="scene" ? role : `${p.original.trim().replace(/[.;,\s]+$/,"")}${p.locations.length ? ` (${p.locations.join(", ")})` : ""}`;
    if(p.group==="direction") return setting.mode==="remove" ? "" : end(capitalize(replacement));
    if(setting.mode==="remove") return `Remove ${original}.`;
    if(p.group==="outfit" && combineOutfit && p.defaultMode === "placeholder") { if(emittedOutfit) return ""; emittedOutfit=true; return `Change ${analysis.subject ? "the subject's outfit" : "the outfit"} to: ${outfit.map(x => {const s=effective(x,input); return s.mode === "placeholder" ? placeholderFor(x,analysis,input) : s.mode === "keep" ? x.original : s.text!.trim();}).join(", ")}.`; }
    if(p.group==="pose") return `Change the pose of the subject${p.locations[0]?` in ${p.locations[0]}`:""} to ${replacement}.`;
    if(p.group==="text") return p.defaultMode==="placeholder" ? `Change ${role} to "${replacement}", keeping its lettering and position.` : `Change the text "${p.original}" to "${replacement}", keeping its lettering and position.`;
    return `Replace ${original} with ${replacement}.`;
  }).filter(Boolean);
  return lines.length ? [...lines,"Keep everything else unchanged: composition, lighting, colors, style and all other elements."].join(" ") : "";
}
export function placeholderFor(p:Part, analysis:Analysis, input:Input):string {
  if(p.group==="subject") return "[SUBJECT]";
  if(p.group==="scene") return "[SCENE]";
  if(p.group==="pose") return `[POSE ${Number(p.id.split(":")[1])+1}]`;
  if(p.group==="outfit") return analysis.outfit.length === 1 && !input.legacyOrigin ? "[OUTFIT]" : `[OUTFIT ${Number(p.id.split(":")[1])+1}]`;
  if(p.group==="element") {const index=Number(p.id.split(":")[1]); const n=analysis.elements.slice(0,index+1).filter(e=>e.kind===p.kind).length; return `[${p.kind!.toUpperCase()} ${n}]`;}
  if(p.group==="text") {const index=Number(p.id.split(":")[1]); if (analysis.text[index]?.role === "brand" && !input.ownBrand && !(input.legacyOrigin && (input.replace ?? defaultReplace).includes("text"))) return "[BRAND]"; const items=analysis.text.filter(t=>t.role!=="watermark" && t.content.trim()); return placeholders(items,!!input.ownBrand)[items.indexOf(analysis.text[index]!)]!;}
  return "";
}
function withoutGeometry<T>(value: T): T {
  return JSON.parse(JSON.stringify(value, (key, item) => key === "box" || key === "boxes" || key === "regions" ? undefined : item)) as T;
}
export const refineSchema = z.strictObject({text:z.string(),warnings:z.array(z.string())});
export function buildRefineRequest(part: Part, userText: string, analysis: Analysis, agentNotes?: string, locale: Locale = "id") {
  const wordBudget: Record<Part["group"],number> = {subject:25,pose:30,outfit:12,element:15,text:35,scene:40,direction:35};
  return {system:`${safetyFor(locale)}\nRewrite the user's wording as a concise English phrase in at most ${wordBudget[part.group]} words, matching the analysis style without changing its meaning. Write warnings in ${diagnosticLanguage(locale)}.`,prompt:`Part: ${JSON.stringify(withoutGeometry(part))}\nAnalysis: ${JSON.stringify(withoutGeometry(analysis))}\nUser text: ${userText}\n${agentNotes?.trim()?`Analyst instructions: ${agentNotes.trim()}`:""}`,images:[],schema:refineSchema,schemaName:"reverse_refine"};
}
/** Every app-authored Reverse assembly warning except part-setting lifecycle notices; the single source for assembly and legacy recognition. */
export const REVERSE_WARNINGS = {
  elementsCapped: { id: "Elemen dibatasi 40; sisanya diabaikan.", en: "Only the first 40 elements were used." },
  outfitCapped: { id: "Outfit dibatasi 12; sisanya diabaikan.", en: "Only the first 12 outfit items were used." },
  descriptionsTrimmed: {
    id: "Beberapa deskripsi melebihi anggaran kata dan dipangkas; detail sekunder dibuang.",
    en: "Some descriptions exceeded their word limits and were trimmed to remove secondary details.",
  },
  watermarksDropped: {
    id: (items: string) => `Watermark dan handle dibuang dari prompt: ${items}.`,
    en: (items: string) => `Watermarks and handles removed from the prompt: ${items}.`,
  },
  brandsReplaced: {
    id: (brands: string) => `Merek diganti [BRAND]: ${brands}. Aktifkan "Merek milik saya" bila aset ini milikmu.`,
    en: (brands: string) => `Brand names replaced with [BRAND]: ${brands}. Enable "I own the brand in this image" if the asset is yours.`,
  },
  partsSummarized: {
    id: "Beberapa bagian diringkas agar prompt tidak terlalu panjang.",
    en: "Some parts were summarized to keep the prompt concise.",
  },
} as const satisfies WarningCatalog;

export function assemble(raw: Analysis, input: Input, locale: Locale = "id"): PromptResult {
  validateInput(input);
  let trimmed=false;
  const legacyOrigin = input.legacyOrigin || upgradedAnalyses.has(raw);
  input={...input,legacyOrigin};
  const analysis=fitted(raw,()=>{trimmed=true;}, legacyOrigin);
  if(analysis.refusal!==null) return {prompts:[],attachments:[],refusal:analysis.refusal};
  const blocked=unsupported[analysis.kind]; if(blocked) return {prompts:[],attachments:[],refusal:translate(locale, ...blocked)};
  const pruned=pruneParts(analysis,input);
  input={...input,parts:pruned.settings};
  const ps=parts(analysis,input), byId=new Map(ps.map(p=>[p.id,p]));
  const warnings=[...analysis.warnings];
  if (!legacyOrigin && raw.elements.length > limits.elements) warnings.push(warningText(locale, REVERSE_WARNINGS.elementsCapped));
  if (!legacyOrigin && raw.outfit.length > limits.outfit) warnings.push(warningText(locale, REVERSE_WARNINGS.outfitCapped));
  if(pruned.removed) warnings.push(stalePartsWarningFor(locale));
  if(trimmed) warnings.push(warningText(locale, REVERSE_WARNINGS.descriptionsTrimmed));
  const dropped=analysis.text.filter(t=>t.role==="watermark").map(t=>exact(t.content)).filter(Boolean);
  if(dropped.length) warnings.push(warningTemplate(locale, REVERSE_WARNINGS.watermarksDropped, dropped.join(", ")));
  const brands=analysis.text.filter(t=>t.role==="brand").map(t=>exact(t.content));
  if(brands.length&&!input.ownBrand) warnings.push(warningTemplate(locale, REVERSE_WARNINGS.brandsReplaced, brands.join(", ")));
  type Chunk={text:string; part?:PartId; spans?: Array<{part: PartId; start: number; end: number}>; removed?: boolean; summarize?:boolean};
  const value=(p:Part, replica:boolean) => {if(replica) return p.original; const s=effective(p,input); return s.mode==="remove"?"":s.mode==="custom"?s.text!.trim():s.mode==="placeholder"?placeholderFor(p,analysis,input):p.original;};
  const render=(replica:boolean, summarize=false):Chunk[]=>{
    const chunks:Chunk[]=[];
    const add=(text:string,p?:Part,summarizable=false)=>{if(text) chunks.push({text:capitalize(text),...(p&&!replica&&changed(p,input)?{part:p.id}:{}),...(summarizable?{summarize:true}:{})});};
    const markRemoved=(p:Part)=>{if(!replica && changed(p,input) && effective(p,input).mode === "remove") chunks.push({text:"",part:p.id,removed:true});};
    add(`Create a ${clean(analysis.format)} ${clean(analysis.medium)}.`);
    const anchors=analysis.anchors.map(clean).filter(Boolean).slice(0,limits.anchors); if(anchors.length) add(`Key features: ${anchors.join("; ")}.`);
    const subject=byId.get("subject");
    if(subject && analysis.subject) {
      const name=value(subject,replica);
      const appearances=analysis.subject.appearances;
      if(appearances.length===1) {const pose=byId.get("pose:0")!; const subjectValue=!replica && input.savedCharacter && !input.parts?.subject ? name.trim() : clean(name); const poseValue=clean(value(pose,replica)); const text=`Subject: ${[subjectValue,poseValue].filter(Boolean).join(", ")}.`; const spans: NonNullable<Chunk["spans"]>=[]; if(!replica && changed(subject,input) && subjectValue) spans.push({part:subject.id,start:9,end:9+subjectValue.length}); if(!replica && changed(pose,input) && poseValue) {const start=9+subjectValue.length+(subjectValue ? 2 : 0); spans.push({part:pose.id,start,end:start+poseValue.length});} chunks.push({text,spans});}
      else {add(`Subject: ${!replica && input.savedCharacter && !input.parts?.subject ? name.trim() : clean(name)}.`,subject); add(`Shown ${appearances.length} times:`); appearances.forEach((a,i)=>{const p=byId.get(`pose:${i}`)!; chunks.push({text:`${a.location?`${clean(a.location)}, `:""}${clean(value(p,replica))}${i===appearances.length-1?".":";"}`,...(!replica && changed(p,input)?{part:p.id}:{})});});}
    }
    const outfits=ps.filter(p=>p.group==="outfit");
    if(!replica && legacyOrigin && outfits.length && outfits.every(p=>effective(p,input).mode==="placeholder")) add("Wearing [OUTFIT].",outfits.find(p=>changed(p,input)));
    else if(replica || outfits.every(p=>!changed(p,input)) && outfits.every(p=>effective(p,input).mode==="keep")) {const values=outfits.map(p=>sharedLocation(value(p,replica),p.locations,true)); if(values.length) add(`Wearing ${list(values)}.`);}
    else outfits.forEach(p=>{const v=value(p,replica); if(v) add(`Wearing ${sharedLocation(clean(v),p.locations,true)}.`,p); else markRemoved(p);});
    const scene=byId.get("scene"); if(scene) {const v=value(scene,replica); if(v) add(sentence("Setting",v),scene); else markRemoved(scene);}
    const summarizeItems: Partial<Record<"panel"|"prop"|"scenery", string[]>>={};
    for(const kind of ["panel","prop","figure","scenery"] as const) {
      let group: string[] = [];
      const flush=()=>{if(group.length) add(`${capitalize(kind)}: ${group.join("; ")}.`); group=[];};
      for(const p of ps.filter(x=>x.kind===kind)) {const v=value(p,replica); if(!v) {flush(); markRemoved(p); continue;} if(summarize&&!replica&&!changed(p,input)&&kind!=="figure") {flush(); (summarizeItems[kind as "panel"|"prop"|"scenery"] ??= []).push(clean(v).split(/[,;—]/)[0]!);} else if(legacyOrigin || (!replica && changed(p,input))) {flush(); add(`${capitalize(kind)}: ${sharedLocation(clean(v),p.locations)}.`,p);} else group.push(sharedLocation(clean(v),p.locations)); }
      flush();
    }
    const summary = (["panel","prop","scenery"] as const).flatMap(kind => {const items=summarizeItems[kind]; if(!items?.length) return []; const noun=kind === "panel" ? "photo panel" : kind === "prop" ? "prop" : "scenery element"; return [`${items.length} ${noun}${items.length === 1 ? "" : "s"} — ${items.join(", ")}`];}); if(summary.length) add(`Also shown: ${summary.join("; ")}.`);
    for(const [label,fragment] of Object.entries({Composition:analysis.style.composition,Camera:analysis.style.camera,Lighting:analysis.style.lighting,Color:analysis.style.color,Texture:analysis.style.texture,Mood:analysis.style.mood,Layout:analysis.layout})) add(sentence(label,fragment));
    const graphics=ps.filter(p=>p.kind==="graphic" && value(p,replica)); if(graphics.length) {const changedGraphics=graphics.some(p=>changed(p,input)); if(changedGraphics&&!replica) graphics.forEach(p=>add(sentence("Graphic elements",sharedLocation(value(p,replica),p.locations)),p)); else add(sentence("Graphic elements",list(graphics.map(p=>sharedLocation(value(p,replica),p.locations)))));}
    ps.filter(p=>p.kind==="graphic" && !value(p,replica)).forEach(markRemoved);
    analysis.text.forEach((t,i)=>{const p=byId.get(`text:${i}`); if(!p) return; const content=replica?replicaText(t,input.ownBrand??false):t.role==="brand"&&!input.ownBrand&&effective(p,input).mode==="keep"?"[BRAND]":effective(p,input).mode === "keep" ? exact(p.original) : value(p,false); if(content) add(textSentences([t],()=>content)[0]!,p); else markRemoved(p);});
    const direction=byId.get("direction")!; if(!replica) {const v=value(direction,false); if(v) add(sentence("Direction",v),direction); else markRemoved(direction);}
    const avoid=analysis.avoid.map(clean).filter(Boolean).slice(0,limits.avoid); if(avoid.length) add(`Avoid: ${avoid.join("; ")}.`);
    return chunks;
  };
  const replica=render(true).map(c=>c.text).join(" "); let templateChunks=render(false);
  if(templateChunks.map(c=>c.text).join(" ").split(/\s+/).length>320 && ps.some(p=>["panel","prop","scenery"].includes(p.kind??"")&&!changed(p,input))) {templateChunks=render(false,true); warnings.push(warningText(locale, REVERSE_WARNINGS.partsSummarized));}
  let template=""; const changes:NonNullable<PromptResult["changes"]>=[]; for(const c of templateChunks) {if(c.removed && c.part) {changes.push({panel:1,start:template.length,end:template.length,part:c.part,removed:true}); continue;} if(template) template+=" "; const start=template.length; template+=c.text; if(c.part) changes.push({panel:1,start,end:template.length,part:c.part}); for(const span of c.spans ?? []) changes.push({panel:1,start:start+span.start,end:start+span.end,part:span.part});}
  // Instruksi edit appears only once the user changes a part (owner decision); its lines are still measured against the original image.
  const instruction=ps.some(p=>changed(p,input)) ? editInstruction(analysis,input) : ""; const prompts=[replica,template,...(instruction?[instruction]:[])];
  return { prompts, attachments: [], refusal: null, warnings, changes, attachmentGuide: attachmentGuideFor(prompts, locale) };
}

export function attachmentGuideFor(prompts: readonly string[], locale: Locale = "id"): string[] {
  const guide = [
    translate(locale, "Setiap prompt berdiri sendiri; tidak perlu melampirkan gambar di Flow.", "Each prompt stands on its own. No image attachment is needed in Flow."),
  ];
  if (/\[[A-Z][A-Z0-9 ]*\]/.test(prompts.slice(1).join(" "))) {
    guide.push(translate(locale, "Isi setiap [PLACEHOLDER] di Template gaya sebelum menyalin ke Flow.", "Fill in each [PLACEHOLDER] in the Style template before copying it to Flow."));
  }
  return guide;
}
