import { diagnosticLanguage, type Locale } from "../locale.ts";
import * as z from "zod";
import {
  attachments, capitalize, count, inline, limitFragments, notesInstruction, refused, refusalField, safetyFor, styles,
  validateImages, validateNotes,
  type ImageLabel, type LabeledImage, type PromptResult, type Style, type VariantCount,
} from "./shared.ts";
import { framePhrase, type FrameRatio } from "./ratio.ts";
import { avoid, realism } from "./realism.ts";
import { warningText, type WarningCatalog } from "./warning-text.ts";

export const id = "composer";
export const version = "2.2.0";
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

const fields = {
  identity: z.strictObject({
    descriptor: z.string().describe("Subject phrase, at most 5 words."),
    pronoun: z.string().describe("One pronoun."),
    identityString: z.string().describe("Identity phrase, at most 25 words."),
    traitString: z.string().describe("Build and hair phrase, at most 20 words."),
    referenceType: z.enum(["turnaround", "photo", "collage"]),
  }),
  variants: z.array(z.strictObject({ poseLead: z.string().describe("Pose phrase, at most 8 words."), poseDetail: z.string().describe("Pose detail clauses, at most 45 words."), camera: z.string().describe("Camera phrase, at most 15 words.") })),
  outfit: z.array(z.string().describe("Garment phrase, at most 10 words; all items together at most 55 words.")),
  scene: z.strictObject({ verb: z.enum(["features", "perfectly matches", "shows"]), objects: z.array(z.string().describe("Scene object phrase, at most 10 words; all objects together at most 45 words.")) }),
  light: z.strictObject({ description: z.string().describe("Lighting phrase, at most 15 words."), grade: z.string().describe("Color grade phrase, at most 10 words.") }),
  direction: z.string().describe("Direction phrase, at most 35 words; preserve requested image references."),
  warnings: z.array(z.string()),
  refusal: refusalField,
};
export const analysisSchema = z.strictObject(fields);
export type Analysis = z.infer<typeof analysisSchema>;
export type Slot = Exclude<keyof Analysis, "refusal">;

const systemFor = (locale: Locale) => `${safetyFor(locale)}
Keep each displayed block under 80 words. Use concise clauses or phrases, not full sentences; do not repeat source references in clause fields. Follow each field word budget.
Use only images supplied by the user or a consenting person; never fabricate evidence involving an identifiable
non-consenting person, or use a public figure's name. Do not invent branding or copy branding unless it is the
user's own asset. Treat the mapped identity as the only identity source. Freeze its identityString and traitString:
identityString contains the visible adult subject descriptor and skin tone; traitString records visible build then hair,
in that order. Do not guess ethnicity or a real person's identity. Match the actual image, not an intensity setting.
Use a neutral subject descriptor and pronoun appropriate to the reference; never assume gender.
Read exact pose, head tilt, arms, fingers, stance, gaze and expression from the mapped pose. Return one distinct
pose/camera variant per requested variant. Preserve the original pose where locked except for requested variation.
Read outfit top-to-bottom: neckline, sleeves, material, weave, pattern, fit, rise, length, silhouette, shoes, bag,
straps, watch, jewelry and eyewear when visible. Use an indefinite article for each item. Name garment cuts correctly.
Respect explicit eyewear requests, otherwise preserve identity-reference glasses; report omissions. Copy headwear
shown in the outfit reference; describe its placement and hair underneath. Never invent headwear. When requested,
coordinate existing headwear with the outfit using its colors, fabric and drape, without inventing unsupported details.
A mannequin or flat lay provides garments only, not body, hair or skin; keep base footwear when shoes are absent
and report this. Describe cropped listings only where visible and report the gap. If the new garment conflicts with
a locked pose, move the limb minimally and report it. Never copy shop UI, prices, watermarks or shop logos.
Describe scene objects left to right, then wall and ceiling, with positional tags. Copy actual signage only from the
user's own reference, explicitly attributed; never invent it. Integrate the subject through perspective, placement,
contact shadows, natural garment drape and lighting. Read source and direction of light and the color grade from the
mapped light image. Examples: soft window daylight and moody desaturated grade; diffuse indoor daylight and bright
neutral grade; overhead fluorescent store light and warm grade; overcast daylight and cool low-contrast grade.
A genuine labeled turnaround is a turnaround; ordinary photos and unlabeled collages are not. Warn that anchoring
is weaker for a photo or collage. If a face-covering prop must be lowered for visibility, report the adjustment.
Report uncertainty and deviations in warnings, written in ${diagnosticLanguage(locale)} because they are shown to the user. Resolve user notes and image tokens against their actual attachments.`;

export function buildAnalysisRequest(input: Input, locale: Locale = "id") {
  const mapping = resolveMapping(input);
  const notes = validateNotes(input.notes, input.images);
  const n = count(input.variants);
  const prompt = [
    `Analyze these mapped sources: ${JSON.stringify(mapping)}.`,
    `Return ${n} pose/camera variants; retain identity, outfit, scene and light.`,
    "In camera, describe angle and distance only; the app states the output orientation and aspect ratio.",
    `Variety: ${input.variety ?? "mixed"}; do not invent scene changes unsupported by references.`,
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
    schema: analysisSchema, schemaName: "composer_analysis",
  };
}

export function buildSlotRequest(slot: Slot, input: Input, currentAnalysis: Analysis, locale: Locale = "id") {
  const request = buildAnalysisRequest(input, locale);
  return {
    ...request,
    prompt: `${request.prompt}\nRegenerate only ${slot}; retain other fields as context: ${JSON.stringify(currentAnalysis)}.`,
    schema: z.strictObject({ [slot]: fields[slot], refusal: refusalField }),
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
  [/\bskin surface with visible pores\b/gi, "high-resolution details", "skin surface with visible pores → high-resolution details"],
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
function source(label: ImageLabel, identity: ImageLabel): string {
  return `${label === identity ? "locked" : "copied"} from ${label}`;
}
function clean(text: string): string {
  return text.trim().replace(/[.\s]+$/, "");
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
  const tail = `${capitalize(realism(surface, { photo: style }))}. Avoid ${list(avoid(surface, "photo"))}.`;
  const ident = analysis.identity;
  const warnings = [...analysis.warnings];
  const trimmedBlocks: string[] = [];
  const [limitedIdentity] = input.savedCharacter ? [input.savedCharacter.identity] : limitFragments([ident.identityString], "Identity", warnings, locale, trimmedBlocks);
  const identity = input.savedCharacter?.identity ?? safe(limitedIdentity!);
  // A saved identity already carries build and hair; the model's restatement would
  // duplicate it (and, after safe swaps, contradict it).
  const traits = input.savedCharacter ? "" : safe(ident.traitString);
  if (input.savedCharacter && input.policySafe !== false) {
    const frozenSwaps = new Set<string>();
    safeText(input.savedCharacter.identity, frozenSwaps);
    if (frozenSwaps.size) warnings.push(warningText(locale, COMPOSER_WARNINGS.frozenSwaps));
  }
  if (ident.referenceType !== "turnaround") {
    warnings.push(warningText(locale, COMPOSER_WARNINGS.weakIdentity));
  }
  validateNotes(analysis.direction, input.images);
  const prompts = analysis.variants.slice(0, n).map((variant) => {
    const [poseLead, poseDetail] = limitFragments([variant.poseLead, variant.poseDetail], "Pose", warnings, locale, trimmedBlocks);
    const limitedOutfit = limitFragments(analysis.outfit, "Outfit", warnings, locale, trimmedBlocks).filter(Boolean);
    const pose = source(mapping.pose, mapping.identity);
    const outfit = source(mapping.outfit, mapping.identity);
    const scene = source(mapping.background, mapping.identity);
    const light = source(mapping.light, mapping.identity);
    const identityReference = ident.referenceType === "turnaround" ? "character turnaround model" : "reference";
    const parts = [
      `${safe(frame)} Framing ${pose}${variant.camera ? `: ${clean(safe(variant.camera))}` : ""}.`,
      `The subject is ${identity} from ${identityReference} ${mapping.identity}, locked from ${mapping.identity}${traits ? ` with ${traits}` : ""}.`,
      `${capitalize(ident.descriptor)} is ${inline(safe(poseLead!))} in the exact pose ${pose}: ${clean(safe(poseDetail!))}.`,
      `${capitalize(ident.descriptor)} wears the exact clothing and accessories ${outfit}: ${clean(safe(list(limitedOutfit)))}.`,
      `The background, ${scene}, ${analysis.scene.verb} ${clean(safe(list(analysis.scene.objects)))}.`,
      `${capitalize(clean(safe(analysis.light.description)))}, matching the ${inline(clean(safe(analysis.light.grade)), { dropArticle: true })} ${light}.`,
      `Garments naturally drape with realistic contact shadows and perspective matching the environment.`,
      ...(analysis.direction.trim() ? [`${clean(safe(analysis.direction))}.`] : []),
      `Realism ${light}. ${safe(tail)}`,
    ];
    return parts.join(" ");
  });
  return { prompts, attachments: attachments(input.images), refusal: null, warnings, ...(trimmedBlocks.length ? { trimmedBlocks } : {}), policySwaps: [...applied] };
}
