import { translate, type Locale } from "../locale.ts";
// Fork of docs/reference/source-skills/character-prompt-generator (v1.3.0).
// Inventory of every source rule and where it lives here: docs/prompt-modules/character.md.
// The model only fills analysis fields; this module assembles the prompts.

import * as z from "zod";
import {
  attachments,
  notesInstruction,
  refusalField,
  refused,
  safetyFor,
  styles,
  validateImages,
  validateNotes,
  type LabeledImage,
  type PromptResult,
  type Style,
  inline,
  TRIMMED_BLOCK_WARNING,
} from "./shared.ts";
import { framePhrase, type ImageRatio } from "./ratio.ts";
import { avoid, realism, type Surface } from "./realism.ts";
import { warningTemplate, warningText, type WarningCatalog, type WarningText } from "./warning-text.ts";

export const id = "character";
export const version = "2.2.0";

/** Camera & Style presets of the Base prompt. */
export const styleOptions = styles;
export const sheetVariants = ["4-panel", "3-panel", "2-panel", "photo-style"] as const;
export type SheetVariant = (typeof sheetVariants)[number];
export const intensityLevels = [0, 1, 2, 3] as const;
export type Intensity = (typeof intensityLevels)[number];

export interface Input {
  image: LabeledImage;
  notes?: string;
  /** Camera preset of the Base prompt. Default "raw-mobile". */
  style?: Style;
  /** Output ratio stated in the Base prompt. Default "auto" (not stated). */
  ratio?: ImageRatio;
  /** Output ratio stated in the Sheet prompt. Default "auto" (not stated). */
  sheetRatio?: ImageRatio;
  /** Human sheet layout; animals always get the 4-panel quadruped sheet. Default "4-panel". */
  sheetVariant?: SheetVariant;
  /** Build and fabric tension, humans only. Default 2. */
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

const fields = {
  species: z.enum(["human", "animal"]),
  human: humanSchema.nullable(),
  animal: animalSchema.nullable(),
  pose: text("Action or stance, hand/paw placement, head angle, eye gaze, expression"),
  heldItem: maybeText("Item held, e.g. a phone or bottle; null if none"),
  clothing: text("Garments top to bottom; for animals the collar/necktie/harness, or 'None'"),
  wornItems: maybeText("Worn accessories: bags, watches, jewellery, glasses; null if none"),
  environment: text("Location, backdrop, background objects, lighting context"),
  refusal: refusalField,
};

export const analysisSchema = z.strictObject(fields);
export type Analysis = z.infer<typeof analysisSchema>;
export type Slot = Exclude<keyof Analysis, "refusal" | "species">;

type Human = z.infer<typeof humanSchema>;
type Animal = z.infer<typeof animalSchema>;

// ---------------------------------------------------------------------------
// Analysis requests
// ---------------------------------------------------------------------------

const systemFor = (locale: Locale) => [
  safetyFor(locale),
  "You perform the visual audit for a character prompt generator. The app assembles a Base hero",
  "shot and a turnaround model sheet from your fields.",
  "Describe only what is visible or directly inferable. Never invent facial features, marks, or",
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
  "- Hair / Headwear: length, color, texture, styling, or headwear/hijab wrap style.",
  "- Face: shape, brow structure, eye color, nose, lip fullness, makeup level.",
  "- Build: silhouette and proportions as clothed.",
  "- Clothing: every garment from top to bottom, fit, fabric drape, and accessories. Name each by",
  "  its cut, not by the word the user used — fitted thigh-length athletic bottoms are",
  "  `high-waisted fitted bike shorts` / `compression shorts`, and writing `trousers` renders a",
  "  completely different silhouette.",
  "- Worn & held items: bags, watches, jewellery, glasses, phones, or bottles. Worn ones go in",
  "  `wornItems`, held ones in `heldItem`.",
  "When pronoun is 'she', keep figure curves and top tightness out of `clothing`; the app adds them",
  "from the user's intensity setting.",
].join("\n");

const ANIMAL_AUDIT = [
  "Animal subject: extract into `animal` (set `human` to null); set `quadruped` to whether it has four legs:",
  "- Breed & species.",
  "- Coat color & pattern: ground color and markings.",
  "- Skull & facial structure: head shape, jowls, muzzle.",
  "- Ears & eyes: ear size and placement, eye shape and iris hue.",
  "- Build & silhouette: body frame.",
  "- Accessories & collars: any worn items, into `clothing`; write 'None' if there are none.",
  "For `pose` give stance (sitting upright, loafing, walking), head angle, gaze direction and",
  "expression (deadpan, alert, sleepy).",
].join("\n");

const WRITING_RULES = [
  "Write descriptive fields in English as short comma-separated clauses, with no brackets, labels or",
  "markdown. Be concise: each assembled block must stay under 60–80 words.",
].join(" ");

function setup(input: Input) {
  const images = [input.image];
  validateImages(images, 1);
  return { images, notes: validateNotes(input.notes, images) };
}

export function buildAnalysisRequest(input: Input, locale: Locale = "id") {
  const { images, notes } = setup(input);
  const prompt = [
    "Analyze the subject in @image_1.",
    HUMAN_AUDIT,
    ANIMAL_AUDIT,
    WRITING_RULES,
    notesInstruction(notes),
  ];
  return {
    system: systemFor(locale),
    prompt: prompt.filter(Boolean).join("\n\n"),
    images: images.map((labeled) => labeled.image),
    schema: analysisSchema,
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

/** Lens and light of each Base preset; texture and finish come from the shared realism rules (D20). */
const CAMERA_PRESETS: Record<Style, string> = {
  "raw-mobile": "Shot on iPhone 17, wide-angle, direct flash, soft shadows, f/2.2",
  "studio-clean": "Shot on full-frame DSLR, 85mm, bright softbox lighting",
  cinematic: "Anamorphic 2.39:1 framing, 40mm, motivated practical lighting, shallow depth of field, filmic contrast",
  editorial: "Medium-format look, 80mm, single beauty dish, clean shadows",
};

/** The cinematic lens without its own 2.39:1 frame, for when the user picks an output ratio. */
const CINEMATIC_WITH_RATIO = CAMERA_PRESETS.cinematic.replace("2.39:1 framing", "lens look");

const LAYOUTS = {
  "4-panel": [
    "4-panel photographic character reference sheet labeled A B C D on seamless neutral light grey",
    "studio cyclorama. Panel A top 4-view full-body turnaround in neutral A-pose (front, right",
    "profile, back, left profile). Panel B middle multi-angle head busts on left with dynamic",
    "walking pose on right showing cloth drapery. Panel C bottom-left 2x2 neutral facial angle",
    "grid. Panel D bottom-right vertical extreme macro close-up of face and fabric weave.",
  ].join(" "),
  "3-panel": [
    "3-panel photographic character reference sheet labeled A B C on seamless neutral light grey",
    "studio cyclorama. Panel A left full-body front view in neutral A-pose. Panel B middle",
    "full-body right profile view showing silhouette. Panel C right full-body back view showing",
    "garment drape and hair length.",
  ].join(" "),
  "2-panel": [
    "2-panel photographic character reference sheet labeled A B on seamless neutral light grey studio",
    "cyclorama. Panel A left full-body front view in neutral A-pose. Panel B right full-body",
    "profile view showing silhouette and cloth drapery.",
  ].join(" "),
  animal: [
    "4-panel photographic animal reference sheet labeled A B C D on seamless neutral light grey",
    "background. Panel A top 3-view body turnaround (front seated, full side standing profile,",
    "back view). Panel B middle multi-angle head busts showing ear positioning and cheek jowls.",
    "Panel C bottom-left facial expression grid (sleepy, alert, yawning, deadpan). Panel D",
    "bottom-right extreme macro close-up of fur texture, nose leather, and whisker pads.",
  ].join(" "),
};

const POSSESSIVE: Record<Human["pronoun"], string> = { she: "her", he: "his", they: "their" };

function photoStyleLayout(pronoun: Human["pronoun"]): string {
  return [
    "Two vertical panels side by side separated by a thin dividing line on a seamless light grey",
    "studio backdrop. Left panel: full-body front view from head to feet, standing straight",
    `facing the camera with arms relaxed at ${POSSESSIVE[pronoun]} sides. Right panel: cropped`,
    "view of the same figure from the top of the head to just below the hips, showing face, upper",
    "torso and garment detail. No text, no labels, no borders.",
  ].join(" ");
}

// The source skill's "3D photogrammetry … 8k" camera pushed sheets toward a CG render look;
// sheets are now photographed references under flat studio light (D20).
const SHEET_LENS = "full-frame DSLR, 85mm, f/8, flat diffuse studio lighting, soft natural contact shadows";

function turnaroundCamera(labels: "A B C D" | "A B C" | "A B", surface: Surface): string {
  return `Photographic reference sheet, bold uppercase black labels ${labels} in panel corners, ` +
    `${SHEET_LENS}, ${realism(surface, { photo: "studio-clean" })}.`;
}

const PHOTO_STYLE_CAMERA =
  "Studio reference photography, full-frame DSLR, 85mm, f/2.8, soft even softbox lighting, minimal shadows, " +
  `${realism("skin", { photo: "studio-clean" })}.`;

const INTENSITY_KNOB: Record<Intensity, { build: string; fit: string }> = {
  0: { build: "slim build, average proportions", fit: "fitted top" },
  1: { build: "curvy figure, defined waist", fit: "snug top" },
  2: {
    build: "pronounced hourglass figure, full bust, narrow waist, wide hips",
    fit: "tight top clinging to the frame",
  },
  3: {
    build: "extreme voluptuous hourglass figure, very large bust, narrow waist, wide hips",
    fit: "tight top stretching heavily over the bust, intense fabric tension",
  },
};

const TAILORING_LEVEL_3 = {
  build: "full upper body, sharply defined waist, curved hip line",
  fit: "princess seams tailored to the torso, fabric drawn taut across the front",
};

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
const NEUTRAL_OUTFIT_EXTRAS = "barefoot, no glasses, no accessories";

const QUADRUPED_ANATOMY = "natural quadruped anatomy on four paws";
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
  photoStyle: {
    id:
      'Layout "Gaya foto, tanpa label" bukan turnaround: hanya satu tampak depan, jadi jangan dipakai untuk ' +
      'Motion (pilih "3 panel (A–C)"). Pose santainya juga membuat ganti outfit kurang rapi.',
    en: 'The "Photo style, no labels" layout shows one front view. Choose "3 panels (A–C)" for Motion. The relaxed pose can also make outfit changes less precise.',
  },
  animalLayout: {
    id: 'Hewan selalu memakai sheet quadruped "4 panel (A–D)"; pilihan Layout Sheet diabaikan.',
    en: "Animals always use the quadruped sheet with 4 panels (A–D). The selected sheet layout was skipped.",
  },
  intensityUnused: {
    id: "Intensitas hanya berlaku untuk subjek manusia perempuan; diabaikan.",
    en: "Intensity applies to female human subjects only. The selected intensity was skipped.",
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
}

function clean(value: string): string {
  return value
    .replace(/[[\]]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/[\s.,;:]+$/, "");
}

/** Split a field into clauses, lowercasing sentence-style capitals mid-block unless `keepCase`. */
function part(value: string | null, priority: Priority, { keepCase = false } = {}): Clause[] {
  return clean(value ?? "")
    .split(/,\s+/)
    .filter(Boolean)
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
const line = (field: string, body: string) => `[${field}: ${body}]`;
const contentLine = (field: string, content: string) =>
  content ? line(field, sentence(content)) : "";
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

function knobForHuman(
  human: Human,
  options: Pick<Input, "intensity" | "tailoringWording">,
) {
  if (human.pronoun !== "she") return null;
  const level = options.intensity ?? 2;
  const tailoring = level === 3 && options.tailoringWording === true;
  return { level, tailoring, ...(tailoring ? TAILORING_LEVEL_3 : INTENSITY_KNOB[level]) };
}

/** The intensity knob wording is female-specific, so it only applies to `she` subjects. */
export function intensityKnob(
  analysis: Analysis,
  options: Pick<Input, "intensity" | "tailoringWording"> = {},
) {
  return analysis.species === "human" && analysis.human
    ? knobForHuman(analysis.human, options)
    : null;
}

function knobFor(subject: Subject, input: Pick<Input, "intensity" | "tailoringWording">) {
  return subject.species === "human" ? knobForHuman(subject.human, input) : null;
}
type Knob = ReturnType<typeof knobFor>;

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

function clothingClauses(analysis: Analysis, knob: Knob, report: Report): Clause[] {
  return [
    ...part(analysis.clothing, 1),
    ...part(knob?.fit ?? null, 0),
    ...part(analysis.wornItems, 2),
  ].map((clause) => removeRevealing(clause, report));
}

function poseClauses(analysis: Analysis, report: Report): Clause[] {
  return [...part(analysis.pose, 1), ...part(analysis.heldItem, 1)].map((clause) =>
    removeRevealing(clause, report),
  );
}

function environmentClauses(analysis: Analysis): Clause[] {
  return part(analysis.environment, 1);
}

function subjectContent(subject: Subject, knob: Knob, report: Report): string {
  return fitToLimit("Subject", subjectClauses(subject, knob, report), report);
}

/** The [Clothing] sentence, leaving room for the sheet's closing phrase within the limit. */
function clothingText(analysis: Analysis, knob: Knob, report: Report): string {
  const clauses = clothingClauses(analysis, knob, report);
  return sentence(fitToLimit("Clothing", clauses, report, CLOTHING_WORD_LIMIT) || "None");
}

/** Pre-truncation word counts per block matching the Base prompt (without Sheet's closing phrase on Clothing). */
export function blockWordCounts(
  analysis: Analysis,
  options: Pick<Input, "intensity" | "tailoringWording"> = {},
): { subject: number; clothing: number; pose: number; environment: number } {
  const subject = subjectOf(analysis);
  const knob = knobFor(subject, options);
  const report: Report = { truncated: [], revealingRemoved: false };
  const clothingBody =
    joinClauses(clothingClauses(analysis, knob, report)) ||
    (subject.species === "animal" ? "None" : "");
  return {
    subject: countWords(joinClauses(subjectClauses(subject, knob, report))),
    clothing: countWords(clothingBody),
    pose: countWords(joinClauses(poseClauses(analysis, report))),
    environment: countWords(joinClauses(environmentClauses(analysis))),
  };
}

function surfaceOf(subject: Subject): Surface {
  return subject.species === "human" ? "skin" : "animal";
}

function ratioLine(ratio: ImageRatio | undefined): string {
  return contentLine("Aspect Ratio", framePhrase(ratio) ?? "");
}

function baseCamera(subject: Subject, style: Style, ratio: ImageRatio | undefined): string {
  const angle = subject.species === "human" ? "" : ", eye-level camera angle";
  const lens = style === "cinematic" && framePhrase(ratio) ? CINEMATIC_WITH_RATIO : CAMERA_PRESETS[style];
  return `${lens}${angle}, ${realism(surfaceOf(subject), { photo: style })}.`;
}

/** Flow has no negative field, so both prompts end with a Negative block. */
function negativeLine(subject: Subject): string {
  const animal = subject.species === "animal" ? ANIMAL_NEGATIVE : [];
  return line("Negative", `${[...animal, ...avoid(surfaceOf(subject), "photo")].join(", ")}.`);
}

function sheetFrame(subject: Subject, variant: SheetVariant) {
  if (subject.species === "animal") {
    return { layout: LAYOUTS.animal, camera: turnaroundCamera("A B C D", "animal") };
  }
  switch (variant) {
    case "4-panel":
      return { layout: LAYOUTS[variant], camera: turnaroundCamera("A B C D", "skin") };
    case "3-panel":
      return { layout: LAYOUTS[variant], camera: turnaroundCamera("A B C", "skin") };
    case "2-panel":
      return { layout: LAYOUTS[variant], camera: turnaroundCamera("A B", "skin") };
    case "photo-style":
      return { layout: photoStyleLayout(subject.human.pronoun), camera: PHOTO_STYLE_CAMERA };
  }
}

/** Identity-anchor exception: only the sheet swaps to a neutral outfit. */
function sheetClothing(subject: Subject, baseClothing: string, input: Input): string {
  if (!input.sheetAsIdentityAnchor) return baseClothing;
  if (subject.species !== "human") return sentence("None");
  return sentence(`${NEUTRAL_OUTFIT[subject.human.pronoun]}, ${NEUTRAL_OUTFIT_EXTRAS}`);
}

function buildPrompts(analysis: Analysis, input: Input, report: Report): string[] {
  const subject = subjectOf(analysis);
  const knob = knobFor(subject, input);
  // Built once and reused, so Base and Sheet cannot drift apart.
  const subjectLine = contentLine("Subject", subjectContent(subject, knob, report));
  const clothing = clothingText(analysis, knob, report);
  const negative = negativeLine(subject);

  const pose = poseClauses(analysis, report);
  const environment = environmentClauses(analysis);
  const base = joinLines([
    ratioLine(input.ratio),
    subjectLine,
    contentLine("Pose", fitToLimit("Pose", pose, report)),
    line("Clothing", clothing),
    contentLine("Environment", fitToLimit("Environment", environment, report)),
    line("Camera & Style", baseCamera(subject, input.style ?? "raw-mobile", input.ratio)),
    negative,
  ]);

  const frame = sheetFrame(subject, input.sheetVariant ?? "4-panel");
  const sheet = joinLines([
    ratioLine(input.sheetRatio),
    line("Layout", frame.layout),
    subjectLine,
    line("Clothing", `${sheetClothing(subject, clothing, input)} ${CLOSING_PHRASE}`),
    line("Camera & Style", frame.camera),
    negative,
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
  const variant = input.sheetVariant ?? "4-panel";
  if (variant === "4-panel") return [];
  if (subject.species === "animal") return [CHARACTER_WARNINGS.animalLayout];
  return variant === "photo-style" ? [CHARACTER_WARNINGS.photoStyle] : [];
}

function intensityWarnings(subject: Subject, input: Input): WarningText[] {
  const knob = knobFor(subject, input);
  if (!knob) return input.intensity === undefined ? [] : [CHARACTER_WARNINGS.intensityUnused];
  if (knob.level !== 3) return [];
  return [knob.tailoring ? CHARACTER_WARNINGS.levelThree : CHARACTER_WARNINGS.levelThreeTailoringHint];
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
      ...(input.sheetAsIdentityAnchor ? [CHARACTER_WARNINGS.identityAnchor] : []),
      ...layoutWarnings(subject, input),
      ...intensityWarnings(subject, input),
    ].map((warning) => warningText(locale, warning)),
    ...(swaps.length ? [warningTemplate(locale, swapNotice, listSwaps(swaps))] : []),
    ...(report.truncated.length ? [warningTemplate(locale, TRIMMED_BLOCK_WARNING, truncatedBlocks.join(", "))] : []),
    ...(report.revealingRemoved ? [warningText(locale, CHARACTER_WARNINGS.revealingRemoved)] : []),
  ];
}

/** Every wording change made for the Flow filter, for `PromptResult.policySwaps`. */
function appliedSwaps(analysis: Analysis, input: Input, swaps: readonly Swap[]): string[] {
  const tailoring = knobFor(subjectOf(analysis), input)?.tailoring;
  return [
    ...(tailoring ? [describeSwap(["level 3 build and fit clauses", "tailoring terms"])] : []),
    ...(input.applyFilterSwaps ? swaps.map(describeSwap) : []),
  ];
}

/** `prompts` is [Base, Sheet]. */
export function assemble(analysis: Analysis, input: Input, locale: Locale = "id"): PromptResult {
  const { images } = setup(input);
  const refusal = refused(analysis.refusal ?? safetyRefusal(analysis, locale), images);
  if (refusal) return refusal;

  const report: Report = { truncated: [], revealingRemoved: false };
  const prompts = buildPrompts(analysis, input, report);
  const swaps = triggeredSwaps(prompts);
  return {
    prompts: input.applyFilterSwaps ? prompts.map(applySwaps) : prompts,
    attachments: attachments(images),
    refusal: null,
    warnings: collectWarnings(analysis, input, report, swaps, locale),
    ...(report.truncated.length ? { trimmedBlocks: report.truncated } : {}),
    policySwaps: appliedSwaps(analysis, input, swaps),
  };
}

/** Frozen identity string for saved characters: the [Subject] content as emitted. */
export function identityString(analysis: Analysis, input: Input): string | null {
  const base = assemble(analysis, input).prompts[0];
  return base?.match(/^\[Subject: (.*)\.\]$/m)?.[1] ?? null;
}
