import { translate, type Locale } from "../locale.ts";
// Fork of docs/reference/source-skills/character-prompt-generator (v1.3.0).
// Inventory of every source rule and where it lives here: docs/prompt-modules/character.md.
// The model only fills analysis fields; this module assembles the prompts.

import * as z from "zod";
import {
  attachments,
  refusalField,
  refused,
  safetyFor,
  styles,
  validateImages,
  validateNotes,
  type LabeledImage,
  type PromptResult,
  type Style,
  capitalize,
  inline,
  withIndefiniteArticle,
  TRIMMED_BLOCK_WARNING,
} from "./shared.ts";
import { framePhrase, type FrameRatio, type ImageRatio } from "./ratio.ts";
import { avoid, realism, type Surface } from "./realism.ts";
import { warningTemplate, warningText, type WarningCatalog, type WarningText } from "./warning-text.ts";

export const id = "character";
export const version = "3.0.0";

/** Camera & Style presets of the Base prompt. */
export const styleOptions = styles;
/** Ids are stored in jobs, so they keep their first names; "3-panel" also has a face panel since D41. */
export const sheetVariants = ["4-panel", "3-panel", "photo-style"] as const;
export type SheetVariant = (typeof sheetVariants)[number];
/** Jobs made before D41 may still name the removed 2-panel layout. */
export type StoredSheetVariant = SheetVariant | "2-panel";
/** The layout a stored choice is assembled with today. */
export function currentSheetVariant(stored: StoredSheetVariant = "4-panel"): SheetVariant {
  return stored === "2-panel" ? "3-panel" : stored;
}

const SHEET_RATIOS: Record<SheetVariant, FrameRatio> = { "4-panel": "3:4", "3-panel": "3:2", "photo-style": "1:1" };
/** The ratio a human Sheet states when the user picks none (D41). */
export const defaultSheetRatio = (stored?: StoredSheetVariant): FrameRatio => SHEET_RATIOS[currentSheetVariant(stored)];
export const intensityLevels = [0, 1, 2, 3] as const;
export type Intensity = (typeof intensityLevels)[number];

export interface Input {
  image: LabeledImage;
  /** The user's wishes; they outrank the photo in the analysis (D42). */
  notes?: string;
  /** Camera preset of the Base prompt. Default "raw-mobile". */
  style?: Style;
  /** Output ratio stated in the Base prompt. Default "auto" (not stated). */
  ratio?: ImageRatio;
  /** Output ratio stated in the Sheet prompt. Default "auto": the layout's own ratio, or not stated for animals. */
  sheetRatio?: ImageRatio;
  /** Human sheet layout; animals always get the 4-panel quadruped sheet. Default "4-panel". */
  sheetVariant?: StoredSheetVariant;
  /** Body shape of `she` subjects: 0 follows the photo, 1–3 set it. Default 2. */
  intensity?: Intensity;
  /** Sheet wears a neutral outfit and serves only as identity reference. Default false. */
  sheetAsIdentityAnchor?: boolean;
  /** Rewrite words that trip the Google Flow safety filter. Default false. */
  applyFilterSwaps?: boolean;
  /** At intensity 3, describe the build with tailoring terms instead. Default false. */
  tailoringWording?: boolean;
}

// ---------------------------------------------------------------------------
// Analysis schema
// ---------------------------------------------------------------------------

const text = (description: string) => z.string().describe(description);
const maybeText = (description: string) => z.string().nullable().describe(description);

const humanSchema = z.strictObject({
  age: maybeText("e.g. '22-year-old', 'mid-30s'; null unless credibly visible"),
  ethnicityLook: maybeText("e.g. 'Indonesian', 'East Asian'; null unless visually clear"),
  descriptor: text("Adult noun for the subject: 'woman', 'man' or 'person'"),
  pronoun: z.enum(["she", "he", "they"]).describe("From visible presentation; 'they' if unclear"),
  skinTone: text("Skin tone"),
  skinTexture: maybeText("Visible micro-texture: pores, freckles, moles, marks; null when fine texture is not clearly visible"),
  hair: text("Length, colour, texture, styling, or headwear/hijab wrap style"),
  face: text("Face shape, brow structure, eye colour, nose, lip fullness"),
  makeup: maybeText("Makeup level; null if not visible"),
  build: text("Silhouette and proportions as clothed"),
});

const animalSchema = z.strictObject({
  breed: text("Breed and species, e.g. 'Pedigree British Shorthair cat'"),
  coat: text("Coat ground colour and markings"),
  skull: text("Head shape, jowls, muzzle"),
  ears: text("Ear size and placement"),
  eyes: text("Eye shape, iris hue and rims"),
  build: text("Body frame and silhouette"),
  quadruped: z.boolean().describe("True for four-legged animals (cats, dogs, horses); false otherwise"),
});

const noteChangesSchema = z.strictObject({
  identity: maybeText("What the notes change about face, hair, skin, marks or body shape, e.g. 'shoulder-length copper-red hair'; null if nothing"),
  outfit: maybeText("What the notes change about garments, footwear, headwear, glasses or accessories, e.g. 'white linen shirt instead of the sweater, no glasses'; null if nothing"),
  setsBody: z.boolean().describe("True only when the notes ask for a body shape, or to keep the body shape of the photo"),
});

const fields = {
  species: z.enum(["human", "animal"]),
  human: humanSchema.nullable(),
  animal: animalSchema.nullable(),
  pose: text("Action or stance, hand/paw placement, head angle, eye gaze, expression"),
  heldItem: maybeText("Item held, e.g. a phone or bottle; null if none"),
  clothing: text("Garments top to bottom; for animals the collar/necktie/harness, or 'None'"),
  wornItems: maybeText("Worn accessories: bags, watches, jewellery, glasses; null if none"),
  environment: text("Location, backdrop, background objects, lighting context"),
  noteChanges: noteChangesSchema.nullable().describe("How the user notes differ from the photo; null without notes"),
  refusal: refusalField,
};

/** Analyses stored before D42 have no `noteChanges`. */
export const analysisSchema = z.strictObject({ ...fields, noteChanges: fields.noteChanges.optional() });
export type Analysis = z.infer<typeof analysisSchema>;
export type Slot = Exclude<keyof Analysis, "refusal" | "species" | "noteChanges">;

type Human = z.infer<typeof humanSchema>;
type Animal = z.infer<typeof animalSchema>;

// ---------------------------------------------------------------------------
// Analysis requests
// ---------------------------------------------------------------------------

const systemFor = (locale: Locale) => [
  safetyFor(locale),
  "You perform the visual audit for a character prompt generator. The app assembles a Base hero",
  "shot and a turnaround model sheet from your fields.",
  "The user notes, when given, outrank the photo and every other rule here except safety.",
  "Otherwise describe only what is visible or directly inferable. Never invent facial features, marks, or",
  "background elements.",
  "Never name the real-world person and never guess a real-world identity. Use visual appearance",
  "only.",
  "Human subjects must be adults. Never write anything that sexualizes minors or describes",
  "intimate imagery. Human subjects remain fully clothed.",
  "Animal/pet subjects must always be portrayed in safe, natural, and non-distressed environments.",
  "Never use see-through, sheer, or exposed-skin wording. Describe tension and silhouette only.",
  "Supported subjects are one adult human or one animal/pet of any species; otherwise set refusal.",
].join("\n");

const HUMAN_AUDIT = [
  "Human subject: extract in this order into `human` (set `animal` to null):",
  "- Age (only if credibly visible).",
  "- Ethnicity / Look (only if visually clear).",
  "- Skin: tone and visible micro-texture (pores, freckles, moles, marks). When fine texture is",
  "  not clearly visible, set `skinTexture` to null; never describe skin as smooth, even or flawless.",
  "- Hair / Headwear: length, color, texture, styling, or headwear/hijab wrap style. When headwear hides",
  "  the hair, say it is `covering all hair`.",
  "- Face: shape, brow structure, eye color, nose, lip fullness, makeup level.",
  "- Build: silhouette and proportions as clothed.",
  "- Clothing: every garment from top to bottom: neckline, sleeves, how loosely or closely it fits as",
  "  worn, fabric, knit or print pattern, and drape. Name each by",
  "  its cut, not by the word the user used — fitted thigh-length athletic bottoms are",
  "  `high-waisted fitted bike shorts` / `compression shorts`, and writing `trousers` renders a",
  "  completely different silhouette.",
  "- Worn & held items: bags, watches, jewellery, glasses, phones, or bottles. Worn ones go in",
  "  `wornItems`, held ones in `heldItem`. Give each its colour and material.",
  "- Leave out garments and footwear the photo does not show; never write that something is not visible.",
  "When pronoun is 'she', keep figure curves out of `clothing`; body shape belongs in `build`.",
].join("\n");

const ANIMAL_AUDIT = [
  "Animal subject: extract into `animal` (set `human` to null); set `quadruped` to whether it has four legs:",
  "- Breed & species.",
  "- Coat color & pattern: ground color, markings, and permanent marks such as scars, notches or a broken",
  "  tooth, each with its place on the body.",
  "- Skull & facial structure: head shape, jowls, muzzle.",
  "- Ears & eyes: ear size and placement, eye shape and iris hue.",
  "- Build & silhouette: body frame.",
  "- Accessories & collars: any worn items, into `clothing`; write 'None' if there are none.",
  "- Leave out details the photo does not show; never write that something is uncertain or not visible.",
  "For `pose` give stance (sitting upright, loafing, walking), head angle, gaze direction and",
  "expression (deadpan, alert, sleepy).",
].join("\n");

const WRITING_RULES = [
  "Write descriptive fields in English as short comma-separated clauses, with no brackets, labels or",
  "markdown. Be concise: each assembled block must stay under 60–80 words.",
].join(" ");

/** Comes last, so it is read as the final word over the audit rules (D42). */
const notesPriority = (notes: string) => notes && [
  "USER NOTES. These come first: where they conflict with the photo or with the rules above, follow the notes.",
  "- Write what they ask for into the matching field as if the photo showed it: hair, face, build, clothing,",
  "  `wornItems`, `heldItem`, `pose`, `environment` and its light. This includes things the photo does not show.",
  "- Leave out of every field what they remove, and make sure what they ask to keep is written down.",
  "- Keep describing the photo for everything they do not mention.",
  "- Put changes to the person or the outfit in `noteChanges` too, in English. Pose, held item, setting and anything",
  "  they only ask to keep do not go there.",
  "- Only the safety rules outrank the notes. If the notes ask for something those rules forbid, set refusal.",
  `Notes (resolve @image_1 against the attached image): ${notes}`,
].join("\n");

function setup(input: Input) {
  const images = [input.image];
  validateImages(images, 1);
  return { images, notes: validateNotes(input.notes, images) };
}

export function buildAnalysisRequest(input: Input, locale: Locale = "id") {
  const { images, notes } = setup(input);
  const prompt = [
    "Analyze the subject in @image_1. If it combines several views of the same subject, treat them as one " +
      "photo: take `pose` from the view that shows most of the body, and never mention views, panels or layout.",
    HUMAN_AUDIT,
    ANIMAL_AUDIT,
    WRITING_RULES,
    notesPriority(notes) || "There are no user notes: set `noteChanges` to null.",
  ];
  return {
    system: systemFor(locale),
    prompt: prompt.filter(Boolean).join("\n\n"),
    images: images.map((labeled) => labeled.image),
    schema: z.strictObject(fields),
    schemaName: "character_analysis",
  };
}

export function buildSlotRequest(slot: Slot, input: Input, currentAnalysis: Analysis, locale: Locale = "id") {
  const request = buildAnalysisRequest(input, locale);
  const task =
    `Regenerate only the \`${slot}\` field and keep it consistent with the current analysis: ` +
    JSON.stringify(currentAnalysis);
  return {
    ...request,
    prompt: `${request.prompt}\n\n${task}`,
    schema: z.strictObject({ [slot]: fields[slot], refusal: refusalField }),
    schemaName: `character_${slot}`,
  };
}

// ---------------------------------------------------------------------------
// Templates (wording copied from the source skill)
// ---------------------------------------------------------------------------

const CLOSING_PHRASE = "Consistent across all panels.";

/** Lens and look of each Base preset; texture and finish come from the shared realism rules (D20). */
const CAMERA_PRESETS: Record<Style, string> = {
  "raw-mobile": "Shot on iPhone 17, wide-angle, f/2.2, lit only by the light of the setting",
  "studio-clean": "Shot on full-frame DSLR, 85mm, bright even softbox lighting, soft contact shadow on the floor",
  cinematic: "Cinematic film still, anamorphic lens look, 40mm, shallow depth of field, filmic contrast",
  editorial: "Medium-format look, 80mm, high contrast, bold colour",
};

/**
 * Light that replaces the light of the photo (D40). It needs its own sentence near the top:
 * inside the camera line, Flow keeps the light of the photo.
 */
const RELIGHT: Partial<Record<Style, string>> = {
  cinematic:
    "The scene is relit as a dramatic film still in a dim room: a warm key light from the left strikes one side of the subject, " +
    "the other side falls into cool blue shadow, and the background is dark and softly out of focus.",
  editorial:
    "The scene is relit as a fashion magazine editorial: one hard studio flash from high on the left throws crisp dark shadows " +
    "across the subject and the floor, and the background falls into deep shadow.",
};
export const replacesPhotoLight = (style: Style | undefined) => style !== undefined && RELIGHT[style] !== undefined;

/** A clause about light, but not "light grey wall" or "light wood floor". */
const LIGHT_CLAUSE =
  /\b(?:(?:day|sun|moon|candle|lamp)light|lighting|illumination|sunshine|glow|(?:\w+-)?lit)\b|\blight(?=$|\s+(?:from|through|coming|streaming|filtering|entering|falling|on|in|at)\b)/i;

/** The clean studio preset replaces the setting of the photo (D40). */
const STUDIO_SETTING = "plain seamless light grey studio backdrop and floor, no room or scenery behind the subject";
export const usesPhotoSetting = (style: Style | undefined) => style !== "studio-clean";

const LAYOUTS = {
  "4-panel": [
    "4-panel photographic character reference sheet labeled A B C D on seamless neutral light grey",
    "studio cyclorama. Panel A top 4-view full-body turnaround in neutral A-pose, from left to right:",
    "facing the camera, side profile facing the right edge of the image, back to the camera, side",
    "profile facing the left edge of the image. Panel B middle multi-angle head busts on left with dynamic",
    "walking pose on right showing cloth drapery. Panel C bottom-left 2x2 neutral facial angle",
    "grid. Panel D bottom-right vertical extreme macro close-up of face and fabric weave.",
  ].join(" "),
  "3-panel": [
    "4-panel photographic character reference sheet labeled A B C D in one row on seamless neutral",
    "light grey studio cyclorama. Panels A, B and C show the full body from head to feet at the same",
    "scale in neutral A-pose. Panel A facing the camera. Panel B side profile facing the right edge",
    "of the image, showing silhouette. Panel C back to the camera, showing garment drape and hair",
    "length. Panel D large front close-up of the face, from the top of the head to the shoulders.",
  ].join(" "),
};

const PRONOUNS = {
  she: { subject: "she", object: "her", possessive: "her", be: "is", wear: "wears" },
  he: { subject: "he", object: "him", possessive: "his", be: "is", wear: "wears" },
  they: { subject: "they", object: "them", possessive: "their", be: "are", wear: "wear" },
  it: { subject: "it", object: "it", possessive: "its", be: "is", wear: "wears" },
} as const;

function photoStyleLayout(pronoun: Human["pronoun"]): string {
  return [
    "Two vertical panels side by side separated by a thin dividing line on a seamless light grey",
    "studio backdrop. Left panel: full-body front view from head to feet, standing straight",
    `facing the camera with arms relaxed at ${PRONOUNS[pronoun].possessive} sides. Right panel: cropped`,
    "view of the same figure from the top of the head to just below the hips, showing face, upper",
    "torso and garment detail. No text, no labels, no borders.",
  ].join(" ");
}

// The source skill's "3D photogrammetry … 8k" camera pushed sheets toward a CG render look;
// sheets are now photographed references under flat studio light (D20).
const SHEET_LENS = "full-frame DSLR, 85mm, f/8, flat diffuse studio lighting, soft natural contact shadows";

function turnaroundCamera(surface: Surface, hairCovered = false): string {
  return "Photographic reference sheet, bold uppercase black labels A B C D in panel corners, " +
    `${SHEET_LENS}, ${realism(surface, { photo: "studio-clean" }, { hairCovered })}.`;
}

const photoStyleCamera = (hairCovered: boolean) =>
  "Studio reference photography, full-frame DSLR, 85mm, f/2.8, soft even softbox lighting, minimal shadows, " +
  `${realism("skin", { photo: "studio-clean" }, { hairCovered })}.`;

/**
 * Level 0 has no wording: the body follows the photo (D38). The others are absolute rather than
 * "curvier than the photo", because saved characters reuse them without that photo.
 */
const BUILD_BY_LEVEL: Record<Exclude<Intensity, 0>, string> = {
  1: "slightly curvy build with a softly defined waist in natural realistic proportions",
  2: "clearly curvy hourglass build with a fuller bust and hips and a defined waist in natural realistic proportions",
  3: "very curvy full-figured hourglass build with a full bust, wide hips and a sharply defined waist in natural realistic proportions",
};
const TAILORING_LEVEL_3 = "full upper body, sharply defined waist, curved hip line";

const UNISEX_NEUTRAL_OUTFIT =
  "plain heather grey ribbed tank top, plain heather grey smooth cotton jersey mid-thigh shorts";
/** Same colour and fabric for everyone; only the cut differs. */
const NEUTRAL_OUTFIT: Record<Human["pronoun"], string> = {
  she:
    "plain heather grey ribbed scoop-neck cropped tank top, " +
    "plain heather grey high-waisted smooth cotton-spandex jersey bike shorts",
  he: UNISEX_NEUTRAL_OUTFIT,
  they: UNISEX_NEUTRAL_OUTFIT,
};
/** Prescription glasses are part of the face, so they stay on; sunglasses do not. */
const GLASSES = /\b(?:eye)?glasses\b|\bspectacles\b/i;
/** For subjects whose hair is covered (D39): same colour and close fit, but the hair, arms and legs stay covered. */
const COVERED_NEUTRAL_OUTFIT =
  "plain heather grey skin-tight long-sleeve athletic compression top with a crew neck, in stretchy ribless spandex knit " +
  "that follows the shape of the shoulders, bust, ribs, waist and arms with no gap between fabric and body, tucked flat under the waistband, " +
  "plain heather grey ankle-length skin-tight leggings in the same fabric, " +
  "their high waistband sitting at the natural waist over the top so the midriff is fully covered";
/** Replaces the described headwear in that Sheet; wrapped at the neck so it does not hide the outfit's shape. */
const NEUTRAL_HEAD_COVERING =
  "plain heather grey jersey hijab covering all hair, wrapped closely around the head and neck, ends tucked in above the shoulders";
const COVERED_HAIR = /\b(?:hijab|jilbab|kerudung|headscarf|khimar|chador|niqab|burqa)\b|\bcover(?:ing|s) all (?:the )?hair\b/i;

// Base and Sheet show the whole body, so they need the garments a cropped photo leaves out; without
// them generators may render none.
const LOWER_GARMENT =
  /\b(?:\w*(?:trousers|pants|jeans|shorts|skirts?)|chinos|slacks|joggers|leggings|tights|breeches|culottes|skort|hakama|sarong|jarik|(?!headdress)\w*dress(?! shirt)|gown|kaftan|abaya|gamis|robe|kimono|jumpsuit|playsuit|overalls|dungarees|coveralls|(?:track)?suit(?! (?:jacket|top))|scrubs)\b/i;
const FOOTWEAR =
  /\b(?:\w*shoes?|sneakers|trainers|boots|sandals|heels|pumps|loafers|flats|slippers|mules|clogs|oxfords|brogues|mary janes|wedges|stilettos|espadrilles|flip-flops|barefoot|(?:low|high)-tops)\b/i;
const NEUTRAL_BOTTOMS = "plain dark straight-leg trousers";
const NEUTRAL_FOOTWEAR = "plain white low-top sneakers";

const QUADRUPED_ANATOMY = "natural quadruped anatomy on four legs";
const SPECIES_ANATOMY = "natural species-appropriate anatomy";
const ANIMAL_NEGATIVE = ["human hands", "extra limbs", "cartoon 3d render", "anime style"];

const FILTER_SWAPS = [
  ["amateur", "candid"],
  ["full bust", "defined bust"],
  ["voluptuous", "curvy"],
] as const;

// ---------------------------------------------------------------------------
// Warnings shown in the UI
// ---------------------------------------------------------------------------

type Swap = readonly [from: string, to: string];
const describeSwap = ([from, to]: Swap) => `"${from}" → "${to}"`;
const listSwaps = (swaps: readonly Swap[]) => swaps.map(describeSwap).join(", ");

/** Prompt field → the block name the Indonesian UI shows. */
const BLOCK_NAMES: Record<string, string> = { Subject: "Subjek", Clothing: "Pakaian", Environment: "Latar" };

const LEVEL_THREE_ID = [
  'Intensitas 3 rawan ditolak filter: pilih Gaya Base "Editorial" atau "Studio bersih", atau render di Intensitas 2',
  "lalu pakai gambarnya sebagai referensi. Bila satu blok masih gagal, mulai dari teks Intensitas 1",
  "dan tambah satu klausa per percobaan render; klausa terakhir adalah pemicunya.",
].join(" ");
const LEVEL_THREE_EN =
  'Intensity 3 may trigger the Flow filter. Choose the "Editorial" or "Clean studio" Base style, or render at Intensity 2 and use that image as a reference. If a block still fails, start with Intensity 1 and add one clause per attempt to find the trigger.';

/** Every app-authored Character warning; the single source for assembly and legacy recognition. */
export const CHARACTER_WARNINGS = {
  identityAnchor: {
    id:
      "Sheet memakai outfit netral sebagai anchor identitas. Pasangan Base–Sheet ini tidak lagi " +
      "membuktikan konsistensi outfit; pakai Sheet hanya sebagai sumber identitas.",
    en: "Sheet uses a neutral outfit as an identity anchor. Use it as an identity reference only.",
  },
  identityAnchorAnimal: {
    id: "Sheet tidak memuat kalung dan aksesori. Pakai Sheet hanya sebagai sumber identitas.",
    en: "Sheet leaves out the collar and accessories. Use it as an identity reference only.",
  },
  photoStyle: {
    id:
      'Layout "Depan + close-up" bukan turnaround: hanya satu tampak depan, jadi jangan dipakai untuk ' +
      'Motion (pilih "Turnaround + wajah"). Pose santainya juga membuat ganti outfit kurang rapi.',
    en: 'The "Front + close-up" layout shows one front view. Choose "Turnaround + face" for Motion. The relaxed pose can also make outfit changes less precise.',
  },
  animalLayout: {
    id: 'Hewan selalu memakai sheet khusus hewan (4 panel, A–D); pilihan Layout Sheet diabaikan.',
    en: "Animals always use their own sheet with 4 panels (A–D). The selected sheet layout was skipped.",
  },
  intensityUnused: {
    id: "Intensitas hanya berlaku untuk subjek manusia perempuan; diabaikan.",
    en: "Intensity applies to female human subjects only. The selected intensity was skipped.",
  },
  notesSetBody: {
    id: "Catatan mengatur bentuk tubuh, jadi Intensitas tidak dipakai.",
    en: "The notes set the body shape, so Intensity is not used.",
  },
  revealingRemoved: {
    id: "Kata bernuansa transparan atau kulit terbuka dihapus dari prompt.",
    en: "Wording about transparent clothing or exposed skin was removed from the prompt.",
  },
  suggestedSwaps: {
    id: (swaps: string) =>
      `Filter Google Flow bisa menolak prompt ini. Ganti: ${swaps}, ` +
      'atau aktifkan "Ganti kata yang rawan ditolak filter Flow" di Opsi lanjutan.',
    en: (swaps: string) =>
      `Google Flow may reject this prompt. Replace ${swaps}, or enable "Replace terms that may trigger the Flow filter" in Advanced options.`,
  },
  appliedSwaps: {
    id: (swaps: string) => `Kata diganti untuk filter Google Flow: ${swaps}.`,
    en: (swaps: string) => `Terms replaced for the Google Flow filter: ${swaps}.`,
  },
  outfitCompleted: {
    id: (garments: string) =>
      `Foto tidak memperlihatkan seluruh outfit, jadi app menambahkan ${garments}. Untuk menggantinya, tulis di blok Pakaian.`,
    en: (garments: string) =>
      `The photo does not show the whole outfit, so the app added ${garments}. To change this, add your own to the Clothing block.`,
  },
  flowKeepsBody: {
    id: "Google Flow cenderung mempertahankan bentuk tubuh di foto. Bila hasilnya belum sesuai Intensitas, buat Base di Codex dulu, lalu pakai gambarnya sebagai referensi di Flow.",
    en: "Google Flow tends to keep the body shape in the photo. If the result does not match the Intensity, make the Base in Codex first and use that image as the reference in Flow.",
  },
  levelThree: { id: LEVEL_THREE_ID, en: LEVEL_THREE_EN },
  levelThreeTailoringHint: {
    id: `${LEVEL_THREE_ID} Untuk filter ketat, aktifkan "Pakai istilah jahit untuk level 3".`,
    en: `${LEVEL_THREE_EN} For a stricter filter, enable "Use tailoring terms for level 3".`,
  },
} as const satisfies WarningCatalog;

// ---------------------------------------------------------------------------
// Block text: cleaning, the word limit and formatting
// ---------------------------------------------------------------------------

const WORD_LIMIT = 80;
const REVEALING_WORDS = /\b(see[- ]through|sheer|bare[- ]skin|exposed([- ]skin)?)\b/gi;

/** 0 is never dropped; 2 is dropped before 1 when a block is too long. */
type Priority = 0 | 1 | 2;
interface Clause {
  text: string;
  priority: Priority;
}

interface Report {
  truncated: string[];
  revealingRemoved: boolean;
  /** Garments added because the described outfit has none. */
  completed: string[];
}
const newReport = (): Report => ({ truncated: [], revealingRemoved: false, completed: [] });

function clean(value: string): string {
  return value
    .replace(/[[\]]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/[\s.,;:]+$/, "");
}

/** Models sometimes report what the photo hides; a generator would try to draw that remark. */
const UNSEEN = /\b(?:not (?:clearly |fully )?(?:visible|shown|seen)|out of (?:frame|view)|unseen)\b/i;

/** Split a field into clauses, dropping unseen details and lowercasing sentence-style capitals mid-block unless `keepCase`. */
function part(value: string | null, priority: Priority, { keepCase = false } = {}): Clause[] {
  return clean(value ?? "")
    .split(/,\s+/)
    .filter((clause) => clause && !UNSEEN.test(clause))
    .map((clause) => ({ text: keepCase ? clause : inline(clause), priority }));
}

// Models that cannot resolve fine texture say so ("even appearance, texture not resolved"),
// which asks the generator for smooth skin and fights the realism tail (D20).
const SMOOTH_SKIN = /\b(?:not (?:clearly )?(?:visible|resolved|discernible)|unclear|unresolved|smooth|even|flawless|airbrushed|poreless|porcelain)\b/i;

function skinTextureClauses(value: string | null): Clause[] {
  return part(value, 2).filter((clause) => !SMOOTH_SKIN.test(clause.text));
}

function removeRevealing(clause: Clause, report: Report): Clause {
  const stripped = clean(clause.text.replace(REVEALING_WORDS, ""));
  if (stripped === clause.text) return clause;
  report.revealingRemoved = true;
  return { ...clause, text: stripped };
}

const countWords = (value: string) => value.split(/\s+/).filter(Boolean).length;
export const CLOTHING_WORD_LIMIT = WORD_LIMIT - countWords(CLOSING_PHRASE);
const joinClauses = (clauses: Clause[]) => clauses.map((clause) => clause.text).join(", ");

function dropOneDetail(clauses: Clause[]): boolean {
  for (const priority of [2, 1] as const) {
    const index = clauses.findLastIndex((clause) => clause.priority === priority);
    if (index >= 0) {
      clauses.splice(index, 1);
      return true;
    }
  }
  return false;
}

function shortenLongest(clauses: Clause[]): void {
  const longest = clauses.reduce((a, b) => (countWords(b.text) > countWords(a.text) ? b : a));
  longest.text = longest.text.split(" ").slice(0, -1).join(" ");
}

/** Joins the clauses of one block, dropping secondary details until it fits the word limit. */
function fitToLimit(block: string, clauses: Clause[], report: Report, limit = WORD_LIMIT) {
  const kept = clauses.map((clause) => ({ ...clause })).filter((clause) => clause.text);
  if (countWords(joinClauses(kept)) <= limit) return joinClauses(kept);
  report.truncated.push(block);
  while (countWords(joinClauses(kept)) > limit) {
    if (!dropOneDetail(kept)) shortenLongest(kept);
  }
  return joinClauses(kept);
}

const sentence = (content: string) => `${content}.`;
const joinLines = (lines: string[]) => lines.filter(Boolean).join("\n");

// ---------------------------------------------------------------------------
// Assembly
// ---------------------------------------------------------------------------

type Subject =
  | { species: "human"; human: Human }
  | { species: "animal"; animal: Animal };

function subjectOf(analysis: Analysis): Subject {
  if (analysis.species === "human" && analysis.human) {
    return { species: "human", human: analysis.human };
  }
  if (analysis.species === "animal" && analysis.animal) {
    return { species: "animal", animal: analysis.animal };
  }
  throw new Error(`Analysis is missing the \`${analysis.species}\` fields`);
}

/** Safety rules re-checked in code, because the user can edit analysis fields. */
function safetyRefusal(analysis: Analysis, locale: Locale): string | null {
  if (analysis.species !== "human" || !analysis.human) return null;
  const { age, descriptor } = analysis.human;
  const minorWords = /\b(child|kid|toddler|teen|teens|teenage|teenager|minor|girl|boy)\b/i;
  const underAge = (age?.match(/\d+/g) ?? []).some((years) => Number(years) < 18);
  if (underAge || minorWords.test(`${age ?? ""} ${descriptor}`)) {
    return translate(locale, "Subjek manusia harus dewasa.", "Human subjects must be adults.");
  }
  if (!clean(analysis.clothing)) return translate(locale, "Subjek manusia harus berpakaian lengkap.", "Human subjects must be fully clothed.");
  return null;
}

/** The body shape the user chose instead of the one in the photo; its wording only fits `she` subjects, and notes outrank it. */
export function intensityKnob(
  analysis: Analysis,
  options: Pick<Input, "intensity" | "tailoringWording"> = {},
) {
  const level = options.intensity ?? 2;
  if (level === 0 || analysis.noteChanges?.setsBody || analysis.species !== "human" || analysis.human?.pronoun !== "she") return null;
  const tailoring = level === 3 && options.tailoringWording === true;
  return { level, tailoring, build: tailoring ? TAILORING_LEVEL_3 : BUILD_BY_LEVEL[level] };
}
type Knob = ReturnType<typeof intensityKnob>;

function humanSubject(human: Human, knob: Knob): Clause[] {
  const lead = [human.age ?? "adult", human.ethnicityLook, human.descriptor];
  return [
    ...part(lead.filter(Boolean).join(" "), 0, { keepCase: true }),
    ...part(human.skinTone, 1),
    ...(knob ? part(knob.build, 0) : part(human.build, 1)),
    ...part(human.hair, 1),
    ...part(human.face, 1),
    ...part(human.makeup, 2),
    ...skinTextureClauses(human.skinTexture),
  ];
}

function animalSubject(animal: Animal): Clause[] {
  return [
    ...part(animal.breed, 0, { keepCase: true }),
    ...part(animal.coat, 1),
    ...part(animal.skull, 1),
    ...part(animal.ears, 1),
    ...part(animal.eyes, 1),
    ...part(animal.build, 1),
    ...part(animal.quadruped ? QUADRUPED_ANATOMY : SPECIES_ANATOMY, 0),
  ];
}

function subjectClauses(subject: Subject, knob: Knob, report: Report): Clause[] {
  const clauses =
    subject.species === "human"
      ? humanSubject(subject.human, knob)
      : animalSubject(subject.animal);
  return clauses.map((clause) => removeRevealing(clause, report));
}

function clothingClauses(analysis: Analysis, report: Report): Clause[] {
  return [
    ...part(analysis.clothing, 1),
    ...part(analysis.wornItems, 2),
  ].map((clause) => removeRevealing(clause, report));
}

function poseClauses(analysis: Analysis, report: Report): Clause[] {
  return [...part(analysis.pose, 1), ...part(analysis.heldItem, 1)].map((clause) =>
    removeRevealing(clause, report),
  );
}

/** Relit styles leave out light the setting describes, unless nothing else is left. */
function environmentClauses(analysis: Analysis, style: Style | undefined): Clause[] {
  const clauses = part(analysis.environment, 1);
  if (!replacesPhotoLight(style)) return clauses;
  const kept = clauses.filter(({ text }) => !LIGHT_CLAUSE.test(text));
  return kept.length ? kept : clauses;
}

/** The garments, leaving room for the sheet's closing phrase within the limit. */
function clothingContent(analysis: Analysis, report: Report): string {
  return fitToLimit("Clothing", clothingClauses(analysis, report), report, CLOTHING_WORD_LIMIT) || "None";
}

/** Pre-truncation word counts per block matching the Base prompt (without Sheet's closing phrase on Clothing). */
export function blockWordCounts(
  analysis: Analysis,
  options: Pick<Input, "style" | "intensity" | "tailoringWording"> = {},
): { subject: number; clothing: number; pose: number; environment: number } {
  const subject = subjectOf(analysis);
  const knob = intensityKnob(analysis, options);
  const report = newReport();
  const clothingBody =
    joinClauses(clothingClauses(analysis, report)) ||
    (subject.species === "animal" ? "None" : "");
  return {
    subject: countWords(joinClauses(subjectClauses(subject, knob, report))),
    clothing: countWords(clothingBody),
    pose: countWords(joinClauses(poseClauses(analysis, report))),
    environment: countWords(joinClauses(environmentClauses(analysis, options.style))),
  };
}

const hairCovered = (subject: Subject) => subject.species === "human" && COVERED_HAIR.test(subject.human.hair);

function surfaceOf(subject: Subject): Surface {
  return subject.species === "human" ? "skin" : "animal";
}

function ratioLine(ratio: ImageRatio | undefined): string {
  const phrase = framePhrase(ratio);
  return phrase ? sentence(`${capitalize(phrase)} frame`) : "";
}

function baseCamera(subject: Subject, style: Style): string {
  const angle = subject.species === "human" ? "" : ", eye-level camera angle";
  return `${CAMERA_PRESETS[style]}${angle}, ${realism(surfaceOf(subject), { photo: style }, { hairCovered: hairCovered(subject) })}.`;
}

/** Flow has no negative field, so both prompts end with what to avoid. */
function negativeLine(subject: Subject): string {
  const animal = subject.species === "animal" ? ANIMAL_NEGATIVE : [];
  return sentence(`Avoid ${[...animal, ...avoid(surfaceOf(subject), "photo")].join(", ")}`);
}

/** Works for any species: the stance never asks a horse to sit or a dolphin to stand. */
function animalLayout({ quadruped }: Animal): string {
  const stance = quadruped
    ? "standing naturally on all four legs"
    : "in the natural posture of its species, swimming animals floating clear of the floor";
  return [
    "4-panel photographic animal reference sheet labeled A B C D on seamless neutral light grey",
    `background. Panel A top 3-view full-body turnaround, ${stance}: facing the camera, full side`,
    "profile, back to the camera. Panel B middle multi-angle head views. Panel C bottom-left expression",
    "grid (eyes half closed, alert, mouth open, calm) without captions. Panel D bottom-right extreme",
    "macro close-ups of the body surface, eye and muzzle.",
  ].join(" ");
}

function sheetFrame(subject: Subject, variant: SheetVariant) {
  if (subject.species === "animal") {
    return { layout: animalLayout(subject.animal), camera: turnaroundCamera("animal") };
  }
  const covered = hairCovered(subject);
  switch (variant) {
    case "4-panel":
      return { layout: LAYOUTS[variant], camera: turnaroundCamera("skin", covered) };
    case "3-panel":
      return {
        layout: covered ? LAYOUTS[variant].replace(" and hair length", "") : LAYOUTS[variant],
        camera: turnaroundCamera("skin", covered),
      };
    case "photo-style":
      return { layout: photoStyleLayout(subject.human.pronoun), camera: photoStyleCamera(covered) };
  }
}

const pronounsOf = (subject: Subject) => PRONOUNS[subject.species === "human" ? subject.human.pronoun : "it"];

/** What to take from the photo, and what not to (D38): generators otherwise copy all of it. */
function referenceLine(subject: Subject, knob: Knob, { outfit, relit = false }: { outfit: boolean; relit?: boolean }): string {
  const { possessive } = pronounsOf(subject);
  const noun = subject.species === "human" ? clean(subject.human.descriptor) : "animal";
  const covered = hairCovered(subject);
  const head = !covered ? ["hair"] : outfit ? ["head covering"] : [];
  const looks = subject.species === "human" ? ["face", ...head, "skin tone", "visible marks"] : ["head", "coat", "markings", "eyes"];
  const list = (items: string[]) => `${items.slice(0, -1).join(", ")} and ${items.at(-1)}`;
  const worn = subject.species === "human" ? "outfit" : "accessories";
  const take = list([...looks, ...(knob ? [] : ["body shape"]), ...(outfit ? [worn] : [])]);
  const skip = [...(knob ? ["body shape"] : []), ...(outfit ? [] : [...(covered ? ["head covering"] : []), worn]), "pose", "framing", ...(relit ? ["background"] : [])];
  return `The attached photo @image_1 is the identity reference for this ${noun}. Take only ${possessive} ${take} from it. ` +
    `Do not copy ${possessive} ${skip.join(", ")} or ${relit ? "lighting" : "background"} from it.`;
}

function wearsLine(subject: Subject, content: string): string {
  const { subject: who, wear } = pronounsOf(subject);
  return `${capitalize(who)} ${wear} ${/^none$/i.test(content) ? "no accessories" : content}.`;
}

/** Names what the notes change, right after the line that says what to take from the photo (D42). */
function changesLine(changes: (string | null)[]): string {
  const given = changes.filter((change) => change !== null);
  return given.length ? sentence(`These changes win over the photo: ${given.join(", ")}`) : "";
}

/** The described outfit, completed with plain garments where a cropped photo shows none. */
function clothingLine(subject: Subject, content: string, changed: boolean, report: Report): string {
  const outfit = wearsLine(subject, content);
  if (subject.species !== "human") return outfit;
  if (!LOWER_GARMENT.test(content)) report.completed.push(NEUTRAL_BOTTOMS);
  if (!FOOTWEAR.test(content)) report.completed.push(NEUTRAL_FOOTWEAR);
  const { subject: who, wear } = pronounsOf(subject);
  const added = report.completed.length ? ` ${capitalize(who)} also ${wear} ${sentence(report.completed.join(" and "))}` : "";
  return `${outfit} Every ${changed ? "other " : ""}garment keeps the cut and looseness seen in @image_1.${added}`;
}

/** Identity-anchor exception: only the sheet swaps to a neutral outfit. */
function neutralClothingLine(subject: Subject, wornItems: string | null): string {
  if (subject.species !== "human") return wearsLine(subject, "None");
  const outfit = hairCovered(subject) ? COVERED_NEUTRAL_OUTFIT : NEUTRAL_OUTFIT[subject.human.pronoun];
  const glasses = (wornItems ?? "").split(/,\s+|\s+and\s+/).find((item) => GLASSES.test(item));
  const extras = glasses ? `the same ${inline(clean(glasses), { dropArticle: true })} as in @image_1, no other accessories` : "no glasses, no accessories";
  return wearsLine(subject, `${outfit}, barefoot, ${extras}`);
}

/** The text of each block, shared by Base and Sheet so they cannot drift apart. */
function blockTexts(analysis: Analysis, input: Pick<Input, "style" | "intensity" | "tailoringWording">, report: Report) {
  const subject = subjectOf(analysis);
  return {
    subject: fitToLimit("Subject", subjectClauses(subject, intensityKnob(analysis, input), report), report),
    clothing: clothingContent(analysis, report),
    pose: fitToLimit("Pose", poseClauses(analysis, report), report),
    environment: usesPhotoSetting(input.style) ? fitToLimit("Environment", environmentClauses(analysis, input.style), report) : STUDIO_SETTING,
  };
}

function buildPrompts(analysis: Analysis, input: Input, report: Report): string[] {
  const subject = subjectOf(analysis);
  const change = (value: string | null | undefined) =>
    joinClauses(part(value ?? null, 0).map((clause) => removeRevealing(clause, report))) || null;
  const changes = { identity: change(analysis.noteChanges?.identity), outfit: change(analysis.noteChanges?.outfit) };
  const knob = intensityKnob(analysis, input);
  const text = blockTexts(analysis, input, report);
  const { subject: who, object, possessive, be } = pronounsOf(subject);
  const subjectLine = (content: string) => sentence(`${capitalize(who)} ${be} ${withIndefiniteArticle(content)}`);
  const clothing = clothingLine(subject, text.clothing, !!changes.outfit, report);
  const avoidLine = negativeLine(subject);
  const style = input.style ?? "raw-mobile";
  const framing = subject.species === "human" ? ", framed from head to feet" : "";

  const base = joinLines([
    ratioLine(input.ratio),
    referenceLine(subject, knob, { outfit: true, relit: replacesPhotoLight(style) }),
    changesLine([changes.identity, changes.outfit]),
    `Take a new photorealistic full-body photograph of ${object}${framing}.`,
    RELIGHT[style] ?? "",
    subjectLine(text.subject),
    text.pose && sentence(`${capitalize(possessive)} pose: ${text.pose}`),
    clothing,
    text.environment && sentence(`The setting: ${text.environment}`),
    baseCamera(subject, style),
    avoidLine,
  ]);

  const sheetSubject = input.sheetAsIdentityAnchor && analysis.human && hairCovered(subject)
    ? blockTexts({ ...analysis, human: { ...analysis.human, hair: NEUTRAL_HEAD_COVERING } }, input, newReport()).subject
    : text.subject;
  const frame = sheetFrame(subject, currentSheetVariant(input.sheetVariant));
  const picksRatio = input.sheetRatio !== undefined && input.sheetRatio !== "auto";
  const sheetRatio = picksRatio || subject.species === "animal" ? input.sheetRatio : defaultSheetRatio(input.sheetVariant);
  const sheet = joinLines([
    ratioLine(sheetRatio),
    referenceLine(subject, knob, { outfit: !input.sheetAsIdentityAnchor }),
    changesLine([changes.identity, input.sheetAsIdentityAnchor ? null : changes.outfit]),
    `Create one image of ${object}. ${frame.layout}`,
    subjectLine(sheetSubject),
    `${input.sheetAsIdentityAnchor ? neutralClothingLine(subject, analysis.wornItems) : clothing} ${CLOSING_PHRASE}`,
    frame.camera,
    avoidLine,
  ]);
  return [base, sheet];
}

const swapPattern = (word: string) => new RegExp(`\\b${word}\\b`, "gi");

function triggeredSwaps(prompts: string[]) {
  const all = prompts.join("\n");
  return FILTER_SWAPS.filter(([from]) => swapPattern(from).test(all));
}

function applySwaps(prompt: string): string {
  return FILTER_SWAPS.reduce((result, [from, to]) => result.replace(swapPattern(from), to), prompt);
}

function layoutWarnings(subject: Subject, input: Input): WarningText[] {
  const variant = currentSheetVariant(input.sheetVariant);
  if (variant === "4-panel") return [];
  if (subject.species === "animal") return [CHARACTER_WARNINGS.animalLayout];
  return variant === "photo-style" ? [CHARACTER_WARNINGS.photoStyle] : [];
}

function intensityWarnings(analysis: Analysis, subject: Subject, knob: Knob, input: Input): WarningText[] {
  if (subject.species !== "human" || subject.human.pronoun !== "she") {
    return input.intensity === undefined ? [] : [CHARACTER_WARNINGS.intensityUnused];
  }
  if (!knob) return analysis.noteChanges?.setsBody && input.intensity !== 0 ? [CHARACTER_WARNINGS.notesSetBody] : [];
  if (knob.level !== 3) return [CHARACTER_WARNINGS.flowKeepsBody];
  return [CHARACTER_WARNINGS.flowKeepsBody, knob.tailoring ? CHARACTER_WARNINGS.levelThree : CHARACTER_WARNINGS.levelThreeTailoringHint];
}

function collectWarnings(
  analysis: Analysis,
  input: Input,
  report: Report,
  swaps: ReturnType<typeof triggeredSwaps>,
  locale: Locale,
): string[] {
  const subject = subjectOf(analysis);
  const swapNotice = input.applyFilterSwaps ? CHARACTER_WARNINGS.appliedSwaps : CHARACTER_WARNINGS.suggestedSwaps;
  const truncatedBlocks = locale === "id"
    ? report.truncated.map((block) => BLOCK_NAMES[block] ?? block)
    : report.truncated;
  return [
    ...[
      ...(input.sheetAsIdentityAnchor ? [subject.species === "animal" ? CHARACTER_WARNINGS.identityAnchorAnimal : CHARACTER_WARNINGS.identityAnchor] : []),
      ...layoutWarnings(subject, input),
      ...intensityWarnings(analysis, subject, intensityKnob(analysis, input), input),
    ].map((warning) => warningText(locale, warning)),
    ...(report.completed.length ? [warningTemplate(locale, CHARACTER_WARNINGS.outfitCompleted, report.completed.join(", "))] : []),
    ...(swaps.length ? [warningTemplate(locale, swapNotice, listSwaps(swaps))] : []),
    ...(report.truncated.length ? [warningTemplate(locale, TRIMMED_BLOCK_WARNING, truncatedBlocks.join(", "))] : []),
    ...(report.revealingRemoved ? [warningText(locale, CHARACTER_WARNINGS.revealingRemoved)] : []),
  ];
}

/** Every wording change made for the Flow filter, for `PromptResult.policySwaps`. */
function appliedSwaps(analysis: Analysis, input: Input, swaps: readonly Swap[]): string[] {
  const tailoring = intensityKnob(analysis, input)?.tailoring;
  return [
    ...(tailoring ? [describeSwap(["level 3 build clause", "tailoring terms"])] : []),
    ...(input.applyFilterSwaps ? swaps.map(describeSwap) : []),
  ];
}

/** `prompts` is [Base, Sheet]. */
export function assemble(analysis: Analysis, input: Input, locale: Locale = "id"): PromptResult {
  const { images } = setup(input);
  const refusal = refused(analysis.refusal ?? safetyRefusal(analysis, locale), images);
  if (refusal) return refusal;

  const report = newReport();
  const prompts = buildPrompts(analysis, input, report);
  const swaps = triggeredSwaps(prompts);
  return {
    prompts: prompts.map((prompt) => swapped(prompt, input)),
    attachments: attachments(images),
    refusal: null,
    warnings: collectWarnings(analysis, input, report, swaps, locale),
    ...(report.truncated.length ? { trimmedBlocks: report.truncated } : {}),
    policySwaps: appliedSwaps(analysis, input, swaps),
  };
}

const swapped = (text: string, input: Pick<Input, "applyFilterSwaps">) => (input.applyFilterSwaps ? applySwaps(text) : text);

/** The block texts exactly as the prompts carry them, by the names `trimmedBlocks` uses. */
export function promptBlocks(
  analysis: Analysis,
  options: Pick<Input, "style" | "intensity" | "tailoringWording" | "applyFilterSwaps"> = {},
): Record<"Subject" | "Clothing" | "Pose" | "Environment", string> {
  const text = blockTexts(analysis, options, newReport());
  return {
    Subject: swapped(text.subject, options),
    Clothing: swapped(text.clothing, options),
    Pose: swapped(text.pose, options),
    Environment: swapped(text.environment, options),
  };
}

/** Frozen identity string for saved characters: the Subject block as emitted. */
export function identityString(analysis: Analysis, input: Input): string | null {
  return assemble(analysis, input).refusal === null ? promptBlocks(analysis, input).Subject : null;
}
