import { diagnosticLanguage, type Locale } from "../locale.ts";
import * as z from "zod";
import {
  attachments, capitalize, count, inline, limitFragments, notesInstruction, refused, refusalField, safetyFor, styles,
  validateImages, validateNotes,
  type ImageLabel, type LabeledImage, type PromptResult, type Style, type VariantCount, withIndefiniteArticle } from "./shared.ts";
import { framePhrase, type FrameRatio } from "./ratio.ts";
import { RELIGHT, replacesPhotoLight, settingFor, STUDIO_LIGHT, STUDIO_SETTING, usesPhotoSetting } from "./look.ts";
import { avoid, realism } from "./realism.ts";
import { warningText, type WarningCatalog } from "./warning-text.ts";

export const id = "composer";
export const version = "2.6.0";
/** Panels of the prompts that prepare an image for the final ones (D37): past the largest variant count, so variants keep their own numbers. */
export const STEP_PANELS = { outfit: 4, pose: 5 } as const;
export type Step = keyof typeof STEP_PANELS;
export const isStepPanel = (index: number) => index === STEP_PANELS.outfit || index === STEP_PANELS.pose;
export const styleOptions = styles;
export const defaultRatio: FrameRatio = "9:16";
export type Preset = "matching" | "outfit" | "background" | "pose";
export type Mapping = {
  identity: ImageLabel;
  outfit?: ImageLabel | null;
  pose?: ImageLabel | null;
  background?: ImageLabel | null;
  light?: ImageLabel | null;
};
export interface Input {
  images: LabeledImage[];
  preset: Preset;
  mapping?: Mapping;
  savedCharacter?: { identity: string };
  notes?: string;
  variants?: VariantCount;
  style?: Style;
  /** Output frame of every prompt. Default "9:16". */
  ratio?: FrameRatio;
  /** Two steps (D37): a photo of the outfit without its wearer first, then the final image from that photo. */
  separateOutfit?: boolean;
  variety?: "same-scene" | "mixed";
  fit?: "tailored" | "relaxed" | "snug" | "oversized";
  policySafe?: boolean;
}

export const defaultMappings: Record<Preset, Mapping> = {
  matching: { identity: "@image_1", outfit: "@image_2", pose: "@image_2", background: "@image_2", light: "@image_2" },
  outfit: { identity: "@image_1", outfit: "@image_2", pose: "@image_1", background: "@image_1", light: "@image_1" },
  background: { identity: "@image_1", outfit: "@image_1", pose: "@image_1", background: "@image_2", light: "@image_2" },
  pose: { identity: "@image_1", outfit: "@image_1", pose: "@image_2", background: "@image_1", light: "@image_1" },
};

type ResolvedMapping = { [K in keyof Mapping]-?: ImageLabel };
export function resolveMapping(input: Input): ResolvedMapping {
  validateImages(input.images);
  const m = input.mapping ?? defaultMappings[input.preset];
  const resolved = {
    identity: m.identity,
    outfit: m.outfit ?? m.identity,
    pose: m.pose ?? m.identity,
    background: m.background ?? m.identity,
    light: m.light ?? m.identity,
  };
  for (const label of Object.values(resolved)) {
    if (!input.images.some((image) => image.label === label)) throw new Error(`Missing mapped image: ${label}`);
  }
  return resolved;
}

/** Whether an attachment stands for the separate outfit photo instead of the wearer's own photo (D37). */
export function isOutfitPhoto(input: { separateOutfit?: boolean; mapping: Mapping; preset: Preset }, from: string | undefined): boolean {
  return !!from && from === input.mapping.outfit && separatesOutfit(input);
}

/** Slots whose photo is not used because the style sets that part itself (D46). */
export function slotsSetByStyle(style: Style | undefined): (keyof Mapping)[] {
  if (!usesPhotoSetting(style)) return ["background", "light"];
  return replacesPhotoLight(style) ? ["light"] : [];
}

/** Separating only makes sense when another image supplies the outfit. */
export function separatesOutfit(input: { separateOutfit?: boolean; mapping?: Mapping; preset: Preset }): boolean {
  const { identity, outfit } = input.mapping ?? defaultMappings[input.preset];
  return !!input.separateOutfit && (outfit ?? identity) !== identity;
}

const poseLead = z.string().describe("Overall stance only, at most 8 words.");
const camera = z.string().describe("Camera phrase, at most 15 words.");
const poseActions = z.string().describe("Expression and gaze, then what each hand holds or touches, which wrist carries jewelry, and every seat or surface the body sits or leans on, if any, in clauses, at most 40 words. No directions or angles of the body or head.");
const fields = {
  identity: z.strictObject({
    descriptor: z.string().describe("Subject phrase starting with 'The', at most 5 words."),
    pronoun: z.string().describe("One pronoun."),
    identityString: z.string().describe("Identity phrase with skin tone and facial features, at most 35 words."),
    traitString: z.string().describe("Body proportions and visible hair phrase, at most 45 words."),
    referenceType: z.enum(["turnaround", "photo", "collage"]),
  }),
  variants: z.array(z.strictObject({ poseLead, poseDetail: z.string().describe("Pose detail clauses, at most 45 words."), camera })),
  outfit: z.array(z.string().describe("Garment phrase, at most 10 words; all items together at most 55 words.")),
  scene: z.strictObject({ verb: z.enum(["features", "perfectly matches", "shows"]), objects: z.array(z.string().describe("Scene object phrase, at most 10 words; all objects together at most 45 words.")) }),
  light: z.strictObject({ description: z.string().describe("Lighting phrase, at most 15 words."), grade: z.string().describe("Color grade phrase, at most 10 words.") }),
  direction: z.string().describe("Direction phrase, at most 35 words; preserve requested image references."),
  warnings: z.array(z.string()),
  refusal: refusalField,
};
/** `poseActions` is only asked for with a separate outfit photo. */
export const analysisSchema = z.strictObject({ ...fields, variants: z.array(fields.variants.element.extend({ poseActions: poseActions.optional() })) });
export type Analysis = z.infer<typeof analysisSchema>;
export type Slot = Exclude<keyof Analysis, "refusal">;

/** The same shape with larger word budgets: with a separate outfit photo, words alone carry the pose. */
const separateFields = {
  ...fields,
  variants: z.array(z.strictObject({ poseLead, poseDetail: z.string().describe("Complete pose in clauses, 50 to 70 words."), poseActions, camera })),
  outfit: z.array(z.string().describe("Garment phrase, at most 14 words; all items together at most 75 words.")),
};
const fieldsFor = (input: Input) => separatesOutfit(input) ? separateFields : fields;

const systemFor = (locale: Locale) => `${safetyFor(locale)}
Keep each displayed block under 80 words. Use concise clauses or phrases, not full sentences; do not repeat source references in clause fields unless asked. Follow each field word budget.
Use only images supplied by the user or a consenting person; never fabricate evidence involving an identifiable
non-consenting person, or use a public figure's name. Do not invent branding or copy branding unless it is the
user's own asset. Treat the mapped identity as the only identity source. Freeze its identityString and traitString:
identityString starts with "an adult" and contains the visible subject descriptor, skin tone, face shape, eyes, eyebrows,
nose and lips, plus distinctive facial marks only when present; leave out expression, eyewear and makeup. Read them from the clearest
view of the face. traitString records visible body proportions then hair, in that order, as one phrase: overall build,
stature in words when the whole body shows, never as a number, shoulder width, chest fullness, waist, hips and arms. Use neutral
tailoring terms, such as "a softly full build with rounded shoulders, a full chest, a defined waist
and soft upper arms". Do not guess ethnicity or a real person's identity. Match the actual image, not an intensity setting.
Use a neutral subject descriptor and pronoun appropriate to the reference; never assume gender.
Read exact pose, head tilt, arms, fingers, stance, gaze and expression from the mapped pose. poseLead names the overall
stance only, such as "standing"; poseDetail places each hand, arm and foot by its side of the frame, such as "the hand on
the left side of the frame holds the bag at thigh height". Return one distinct
pose/camera variant per requested variant. Preserve the original pose where locked except for requested variation.
Read outfit top-to-bottom: neckline, sleeves, material, weave, pattern, fit, rise, length, silhouette, shoes, bag,
straps, watch, jewelry and eyewear when visible. Use an indefinite article for each item. Name garment cuts correctly.
Respect explicit eyewear requests, otherwise preserve identity-reference glasses; report omissions. Copy headwear
shown in the outfit reference; describe its placement. When it hides all hair in that reference, add "covering all hair"
to that garment item and leave hair out of traitString. Never invent headwear. When requested,
coordinate existing headwear with the outfit using its colors, fabric and drape, without inventing unsupported details.
A mannequin or flat lay provides garments only, not body, hair or skin; keep base footwear when shoes are absent
and report this. Describe cropped listings only where visible and report the gap. If the new garment conflicts with
a locked pose, move the limb minimally and report it. Never copy shop UI, prices, watermarks or shop logos.
Describe scene objects left to right, then wall and ceiling, each as a noun phrase with its position inside it, such as
"a pale tiled floor below", never as a "Below:" label. Copy actual signage only from the
user's own reference, explicitly attributed; never invent it. Integrate the subject through perspective, placement,
contact shadows, natural garment drape and lighting. Read source and direction of light and the color grade from the
mapped light image. Examples: soft window daylight and moody desaturated grade; diffuse indoor daylight and bright
neutral grade; overhead fluorescent store light and warm grade; overcast daylight and cool low-contrast grade.
A genuine labeled turnaround is a turnaround; ordinary photos and unlabeled collages are not. Warn that anchoring
is weaker for a photo or collage. If a face-covering prop must be lowered for visibility, report the adjustment.
Report uncertainty and deviations in warnings, written in ${diagnosticLanguage(locale)} because they are shown to the user. Resolve user notes and image tokens against their actual attachments.`;

const separateInstruction = `The image model will not see the pose image, so poseDetail must rebuild the pose from words alone. Name every side by the
frame ("the left side of the frame"), never the subject's own left or right. Cover, in this order: how far the torso turns from
facing the camera, in approximate degrees, and toward which side; how far the head tilts, in approximate degrees, and toward
which side its top leans; where the face points, where the eyes look, and the expression; for each arm, how it bends, the height
of the hand and what it holds or touches, telling a hand in front of the body from a hand on the hip; which wrist or hand carries each bracelet, watch or ring; which foot is forward or
hidden. Judge the head tilt from the line between the eyes, and the torso turn from where the middle of the chest sits between
the shoulders: it moves toward the side the torso faces. Leave clothing design and body shape out of poseDetail.
poseActions repeats only what a plain mannequin in the same pose cannot show, naming sides by the frame. Name each seat or surface
the body rests on, such as "seated on a wooden stool, one elbow on a small table"; when standing free, say nothing about support.
In outfit, give the length of each necklace, such as "reaching the mid-chest", and name every hanging part of it. Leave out which
wrist or hand an item is on, because poseDetail says it.`;

export function buildAnalysisRequest(input: Input, locale: Locale = "id") {
  const mapping = resolveMapping(input);
  const notes = validateNotes(input.notes, input.images);
  const n = count(input.variants);
  const prompt = [
    `Analyze these mapped sources: ${JSON.stringify(mapping)}.`,
    `Return ${n} pose/camera variants; retain identity, outfit, scene and light.`,
    "In camera, describe angle and distance only; the app states the output orientation and aspect ratio.",
    `Variety: ${input.variety ?? "mixed"}; do not invent scene changes unsupported by references.`,
    mapping.outfit !== mapping.identity
      ? `List eyewear kept from ${mapping.identity} as its own outfit item ending in "from ${mapping.identity}"; every other item must be visible in ${mapping.outfit} and carries no reference, so leave out other jewelry and clothing seen only in ${mapping.identity}.`
      : "",
    separatesOutfit(input) ? separateInstruction : "",
    input.fit ? `Requested garment fit: ${input.fit}.` : "Use the visible garment fit.",
    input.savedCharacter
      ? `Frozen saved identity (used verbatim by the app): ${input.savedCharacter.identity}\n` +
        "It already covers build and hair: set identity.traitString to an empty string, do not restate, shorten or edit it, and add no warnings about it."
      : "",
    "Translate notes into English in direction, preserving valid image mentions; otherwise use an empty string.",
    notesInstruction(notes),
  ].filter(Boolean).join("\n");
  return {
    system: systemFor(locale), prompt, images: input.images.map((image) => image.image),
    schema: z.strictObject(fieldsFor(input)), schemaName: "composer_analysis",
  };
}

export function buildSlotRequest(slot: Slot, input: Input, currentAnalysis: Analysis, locale: Locale = "id") {
  const request = buildAnalysisRequest(input, locale);
  return {
    ...request,
    prompt: `${request.prompt}\nRegenerate only ${slot}; retain other fields as context: ${JSON.stringify(currentAnalysis)}.`,
    schema: z.strictObject({ [slot]: fieldsFor(input)[slot], refusal: refusalField }),
    schemaName: `composer_${slot}`,
  };
}

/** Opening sentence per style; `frame` is the output ratio, e.g. "vertical 9:16". */
type FrameTemplates = Record<Style, (frame: string) => string>;
const matchingCameras: FrameTemplates = {
  "raw-mobile": (frame) => `A raw ${frame} amateur home photo, shot on iPhone 17 camera, f/2.2.`,
  "studio-clean": (frame) => `A ${frame} high-resolution studio portrait, shot on full-frame DSLR, 85mm, f/2.8.`,
  cinematic: (frame) => `A ${frame} cinematic still, anamorphic 40mm, f/2.0.`,
  editorial: (frame) => `A ${frame} editorial portrait, medium-format look, 80mm, f/2.5.`,
};
const outfitCameras: FrameTemplates = {
  "raw-mobile": (frame) => `A raw ${frame} amateur photo, shot on iPhone 17 camera, f/2.2.`,
  "studio-clean": (frame) => `A ${frame} high-resolution studio photograph, shot on full-frame DSLR, 85mm, f/2.8.`,
  cinematic: (frame) => `A ${frame} cinematic portrait still, anamorphic 40mm, f/2.0.`,
  editorial: (frame) => `A ${frame} high-fashion editorial photo, medium-format 80mm, f/2.5.`,
};

const swaps: [RegExp, string | ((match: string, ...groups: string[]) => string), string][] = [
  [/\bvery large bust\b/gi, "natural proportions", "very large bust → natural proportions"],
  [/\blarge bust\b/gi, "natural proportions", "large bust → natural proportions"],
  [/\bvoluptuous\b/gi, "elegant", "voluptuous → elegant"],
  [/\bnarrow waist\b/gi, "slender waist", "narrow waist → slender waist"],
  [/\bwide hips\b/gi, "modest silhouette", "wide hips → modest silhouette"],
  // Keep verb agreement when the plural noun becomes singular ("hips are" → "silhouette is").
  [/\bhips (are|were)\b/gi, (_m: string, verb: string) => `silhouette ${verb.toLowerCase() === "are" ? "is" : "was"}`, "hips → silhouette"],
  [/\bhips\b/gi, "silhouette", "hips → silhouette"],
  [/\btight leggings\b/gi, "training tights", "tight leggings → training tights"],
  [/\bcompression top\b/gi, "sports training shirt", "compression top → sports training shirt"],
  [/\bcrop top\b/gi, "sports training shirt", "crop top → sports training shirt"],
  [/\bamateur home photo\b/gi, "candid mobile photo", "amateur home photo → candid mobile photo"],
  [/\bamateur photo\b/gi, "candid mobile photo", "amateur photo → candid mobile photo"],
  [/\b(?:high-detail )?skin surface with visible pores\b/gi, "high-resolution details", "skin surface with visible pores → high-resolution details"],
  [/\bskin surface\b/gi, "high-resolution details", "skin surface → high-resolution details"],
  [/\bcollarbone\b/gi, "crisp fabric details", "collarbone → crisp fabric details"],
];
function safeText(text: string, applied: Set<string>): string {
  for (const [pattern, replacement, description] of swaps) {
    text = text.replace(pattern, (match: string, ...groups: string[]) => {
      applied.add(description);
      return typeof replacement === "string" ? replacement : replacement(match, ...groups);
    });
  }
  return text;
}
function list(items: string[]): string {
  if (items.length < 2) return items[0] ?? "";
  if (items.length === 2) return `${items[0]} and ${items[1]}`;
  return `${items.slice(0, -1).join(", ")}, and ${items.at(-1)}`;
}
function mentions(text: string | undefined): string[] {
  return text?.match(/@image_\d+/g) ?? [];
}
function source(label: ImageLabel, identity: ImageLabel): string {
  return `${label === identity ? "locked" : "copied"} from ${label}`;
}
function clean(text: string): string {
  return text.trim().replace(/[.\s]+$/, "");
}
/** Fit a model-written noun phrase into a sentence, adding the article the model left out. */
function withArticle(text: string, article: "a" | "the"): string {
  const phrase = inline(text);
  if (article === "a") return withIndefiniteArticle(phrase);
  return /^(?:an?|the|one)\s/i.test(phrase) ? phrase : `the ${phrase}`;
}
/** The analysis marks headwear that hides the hair with this phrase, so assembly needs no garment names (D8). */
const COVERS_HAIR = /\bcover(?:ing|s) all (?:the )?hair\b/i;
/** Split off garments whose trailing reference names another image than the mapped outfit, such as glasses kept from identity. */
function splitOutfit(items: string[], outfit: ImageLabel): { garments: string[]; kept: { item: string; label: ImageLabel }[] } {
  const garments: string[] = [];
  const kept: { item: string; label: ImageLabel }[] = [];
  for (const item of items) {
    const match = /^(.+?),?\s+(?:(?:locked|copied|kept)\s+)?from\s+(@image_\d+)$/i.exec(clean(item));
    if (match && match[2] !== outfit) kept.push({ item: inline(match[1]!), label: match[2] as ImageLabel });
    else garments.push(inline(match?.[1] ?? clean(item)));
  }
  return { garments, kept };
}

/** Every app-authored Composer warning besides block trimming; the single source for assembly and legacy recognition. */
export const COMPOSER_WARNINGS = {
  frozenSwaps: {
    id: "Identitas tersimpan memuat kata yang bisa memicu filter Flow dan tetap dipakai apa adanya.",
    en: "The saved identity includes terms that may trigger the Flow filter and was used as written.",
  },
  weakIdentity: {
    id: "Penguncian identitas bisa lebih lemah tanpa sheet turnaround berlabel.",
    en: "Identity may be less consistent without a labeled turnaround sheet.",
  },
  textOnlyScene: {
    id: "Latar atau cahaya memakai foto yang sama dengan outfit atau pose, jadi hanya dijelaskan lewat teks. Pakai foto latar terpisah agar lebih mirip.",
    en: "The background or light uses the same photo as the outfit or pose, so it is described in words only. Use a separate background photo for a closer match.",
  },
} as const satisfies WarningCatalog;

export function assemble(analysis: Analysis, input: Input, locale: Locale = "id"): PromptResult {
  const mapping = resolveMapping(input);
  validateNotes(input.notes, input.images);
  const n = count(input.variants);
  const refusal = refused(analysis.refusal, input.images);
  if (refusal) return refusal;
  if (analysis.variants.length < n) throw new Error(`Expected ${n} pose/camera variants`);
  const applied = new Set<string>();
  const safe = (text: string) => input.policySafe === false ? text : safeText(text, applied);
  const style = input.style ?? "raw-mobile";
  const frame = (input.preset === "outfit" ? outfitCameras : matchingCameras)[style](framePhrase(input.ratio ?? defaultRatio));
  const surface = input.preset === "outfit" ? "fabric" : "skin";
  const hairCovered = analysis.outfit.some((item) => COVERS_HAIR.test(item));
  const tail = `${capitalize(safe(realism(surface, { photo: style }, { hairCovered })))}. Avoid ${list(avoid(surface, "photo"))}.`;
  const ident = analysis.identity;
  const warnings = [...analysis.warnings];
  const trimmedBlocks: string[] = [];
  const [limitedIdentity] = input.savedCharacter ? [input.savedCharacter.identity] : limitFragments([ident.identityString], "Identity", warnings, locale, trimmedBlocks);
  const identity = input.savedCharacter?.identity ?? withArticle(safe(limitedIdentity!), "a");
  // A saved identity already carries build and hair; the model's restatement would
  // duplicate it (and, after safe swaps, contradict it).
  const traits = input.savedCharacter ? "" : inline(safe(ident.traitString));
  const subject = capitalize(withArticle(ident.descriptor, "the"));
  if (input.savedCharacter && input.policySafe !== false) {
    const frozenSwaps = new Set<string>();
    safeText(input.savedCharacter.identity, frozenSwaps);
    if (frozenSwaps.size) warnings.push(warningText(locale, COMPOSER_WARNINGS.frozenSwaps));
  }
  if (ident.referenceType !== "turnaround") {
    warnings.push(warningText(locale, COMPOSER_WARNINGS.weakIdentity));
  }
  validateNotes(analysis.direction, input.images);
  // The wearer's photo is never sent with the final prompt, or their face and body come along (D37).
  const separate = separatesOutfit(input);
  const outfitItems = splitOutfit(limitFragments(analysis.outfit, "Outfit", warnings, locale, trimmedBlocks).filter(Boolean), mapping.outfit);
  const mentioned = [...mentions(input.notes), ...mentions(analysis.direction), ...outfitItems.kept.map(({ label }) => label)];
  const poseOnlyInWords = separate && mapping.pose !== mapping.identity;
  const unsent = (label: ImageLabel) => separate && (label === mapping.outfit || (poseOnlyInWords && label === mapping.pose && !mentioned.includes(label)));
  const from = (label: ImageLabel) => unsent(label) ? undefined : source(label, mapping.identity);
  const byStyle = slotsSetByStyle(style);
  const [setsScene, setsLight] = [byStyle.includes("background"), byStyle.includes("light")];
  const scene = setsScene ? undefined : from(mapping.background);
  const light = setsLight ? undefined : from(mapping.light);
  const look = setsScene ? `The scene is a photo studio: ${STUDIO_SETTING}, with ${STUDIO_LIGHT}.` : RELIGHT[style];
  if ((!scene && !setsScene) || (!light && !setsLight)) warnings.push(warningText(locale, COMPOSER_WARNINGS.textOnlyScene));
  const variants = analysis.variants.slice(0, n);
  const poseTexts = variants.map((variant) => limitFragments([variant.poseLead, variant.poseDetail], "Pose", warnings, locale, trimmedBlocks));
  const guideToken = "@pose_guide";
  const promptsWith = (guided: boolean) => variants.map((variant, i) => {
    const [poseLead, poseDetail] = poseTexts[i]!;
    const pose = source(mapping.pose, mapping.identity);
    const outfit = source(mapping.outfit, mapping.identity);
    // Another person usually wears the borrowed outfit or pose; without this their body comes along.
    const borrowed = [...new Set([mapping.outfit, mapping.pose])].filter((label) => label !== mapping.identity);
    const grade = inline(clean(safe(analysis.light.grade)), { dropArticle: true });
    const identityReference = ident.referenceType === "turnaround" ? "character turnaround model" : "reference";
    const poseText = guided
      ? `${subject} is in the exact pose of the grey mannequin in ${guideToken}, not the pose of ${mapping.identity} and not mirrored: the same direction of the chest and hips, head tilt, shoulder line, elbow bends, hand positions and foot placement.${variant.poseActions?.trim() ? ` ${capitalize(clean(safe(variant.poseActions)))}.` : ""} ${guideToken} gives the pose only: its body shape, proportions, grey surface, blank head, white background and white blocks are not copied.`
      : `${subject} is ${inline(safe(poseLead!))} in ${poseOnlyInWords ? `this pose, not the pose of ${mapping.identity}` : `the exact pose ${pose}`}: ${inline(clean(safe(poseDetail!)))}.`;
    const parts = [
      `${safe(frame)} Framing${poseOnlyInWords ? "" : ` ${pose}`}${variant.camera ? `: ${inline(clean(safe(variant.camera)))}` : ""}.`,
      ...(look ? [look] : []),
      `The subject is ${identity} from ${identityReference} ${mapping.identity}, locked from ${mapping.identity}${traits ? ` with ${traits}` : ""}.`,
      ...(borrowed.length ? [
        `The face, height, shoulders, chest, torso, waist and arms keep the proportions locked from ${mapping.identity}${separate ? "" : `, not those of the person in ${list(borrowed)}`}; clothing keeps its own cut, coverage and fit while draping over this body.`,
      ] : []),
      poseText,
      `${subject} wears the exact clothing and accessories ${outfit}: ${clean(safe(list(outfitItems.garments)))}.`,
      ...(hairCovered ? [`The headwear sits fully in place with its edge close to the face, covering all hair and the hairline, ${outfit}.`] : []),
      ...outfitItems.kept.map(({ item, label }) => `${subject} also wears ${safe(item)} ${source(label, mapping.identity)}.`),
      ...(setsScene ? [] : [`The background${scene ? `, ${scene}, ${analysis.scene.verb}` : " features"} ${clean(safe(list(settingFor(style, analysis.scene.objects, (object) => object).map((object) => inline(object)))))}.`]),
      ...(setsLight ? [] : [`${capitalize(clean(safe(analysis.light.description)))}, ${light ? `matching the ${grade} ${light}` : `with ${withArticle(grade, "a")}`}.`]),
      `Garments naturally drape with realistic contact shadows and perspective matching the environment.`,
      ...(analysis.direction.trim() ? [`${clean(safe(analysis.direction))}.`] : []),
      `${light ? `Realism ${light}. ` : ""}${tail}`,
    ];
    return parts.join(" ");
  });
  const prompts = promptsWith(false);
  // A photo only the replaced slots pointed at would bring its own scene or light back in.
  const replaced = (label: ImageLabel) => byStyle.some((slot) => mapping[slot] === label) && !prompts.some((prompt) => prompt.includes(label));
  const sent = input.images.filter(({ label }) => label === mapping.outfit || (!unsent(label) && !replaced(label)));
  if (!separate && sent.length === input.images.length) return { prompts, attachments: attachments(input.images), refusal: null, ...diagnostics() };
  // Flow numbers images by attachment order, so the images that are sent get new consecutive labels.
  const relabeled = new Map(sent.map(({ label }, i) => [label as string, `@image_${i + 1}`]));
  const relabel = (prompt: string) => prompt.replace(/@image_\d+/g, (label) => relabeled.get(label) ?? label);
  const guideLabel: ImageLabel = `@image_${sent.length + 1}`;
  return {
    prompts: prompts.map(relabel),
    ...(separate ? { outfitPrompt: outfitPhotoPrompt(safe(list(outfitItems.garments))) } : {}),
    ...(poseOnlyInWords ? { poseGuide: { prompt: poseGuidePrompt, label: guideLabel, prompts: promptsWith(true).map((prompt) => relabel(prompt).replaceAll(guideToken, guideLabel)) } } : {}),
    attachments: attachments(sent).map((attachment, i) => ({ ...attachment, label: `@image_${i + 1}`, from: sent[i]!.label })),
    refusal: null,
    ...diagnostics(),
  };
  function diagnostics() {
    return { warnings, ...(trimmedBlocks.length ? { trimmedBlocks } : {}), policySwaps: [...applied], ...(byStyle.length ? { slotsSetByStyle: byStyle } : {}) };
  }
}

/** A flat lay of the garments alone. It is sent with only the outfit photo, hence @image_1. */
function outfitPhotoPrompt(garments: string): string {
  return `A ${framePhrase("3:4")} product photo of only the clothing and accessories worn in @image_1, laid flat and seen from directly above on a plain light grey background: ${clean(garments)}. ` +
    "Every item is complete and fully inside the frame, with clear space around it and no overlap that hides its shape. Headwear keeps the shape it has when worn. " +
    "Copy the exact fabric, print, colours, trims, cut, sleeve width, hem length, necklace length and hanging parts from @image_1. " +
    "Soft even light, true-to-life colour. No person, no mannequin, no body, no text.";
}

/** A faceless figure in the reference pose (D37). It is sent with only the pose photo, hence @image_1. */
const poseGuidePrompt = `A ${framePhrase("3:4")} full-body image of a plain matte grey artist's mannequin in the exact pose of the person in @image_1, on a plain white background. ` +
  "Match the pose precisely as seen in the frame, without mirroring it: the direction the chest and hips face, the tilt and direction of the head, the height and slope of the shoulders, the bend of each elbow, the position of each hand and its fingers, and the placement of the feet. " +
  "The camera height, distance and angle match @image_1. Any seat or support the pose needs is a plain white block. " +
  "The mannequin is smooth, neutral and slim, with a blank egg-shaped head marked only by a thin vertical centre line and a thin horizontal eye line that show where the face points and how it tilts. " +
  "No face, no hair, no headwear, no clothing, no jewelry, no bag, no other props, no text.";
