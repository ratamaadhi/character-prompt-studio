import { translate, type Locale } from "../locale.ts";
import * as z from "zod";
import {
  attachments,
  count,
  notesInstruction,
  refusalField,
  refused,
  inline,
  limitFragments,
  safetyFor,
  validateImages,
  validateNotes,
  type LabeledImage,
  type PromptResult,
  type VariantCount,
} from "./shared.ts";
import { avoid, realism } from "./realism.ts";
import { warningTemplate, warningText, type WarningCatalog } from "./warning-text.ts";

export const id = "motion";
export const version = "2.3.0";

export const styleOptions = ["raw-mobile", "cinematic", "studio-clean"] as const;
export type MotionStyle = (typeof styleOptions)[number];

export const motionSpeedOptions = ["normal", "slow-motion", "fast-paced"] as const;
export type MotionSpeed = (typeof motionSpeedOptions)[number];

/** What happens to an object the person in the video handles: it stays in the clip, or Flow is told to remove it (D49). */
export const objectOptions = ["keep", "drop"] as const;
export type ObjectMode = (typeof objectOptions)[number];

export type SceneOverride =
  | { mode: "same-as-image" }
  | { mode: "new-scene"; description: string };

export type Pronoun = "she" | "he" | "they" | "it";

export interface Input {
  /** Character anchor photo (`@image_1`). Omit only for anchor-missing motion analysis. */
  photo?: LabeledImage;
  /** Single 3x3 grid of 9 evenly spaced frames from the <=15s reference video (analysis only). */
  frameGrid: LabeledImage;
  /** Optional filename/label of the original reference video for the Flow attachment guide. */
  videoName?: string;
  notes?: string;
  variants?: VariantCount;
  style?: MotionStyle;
  scene?: SceneOverride;
  motionSpeed?: MotionSpeed;
  /** Defaults to "keep". */
  objects?: ObjectMode;
}

const fields = {
  identity: z.string().describe("Concise identity phrase or clauses, at most 25 words; no full sentences or repeated source references."),
  pronoun: z.enum(["she", "he", "they", "it"]),
  skinTone: z.string().describe("Concise skinTone phrase or clauses, at most 8 words; no full sentences or repeated source references."),
  bodyProportions: z.string().describe("Concise bodyProportions phrase or clauses, at most 10 words; no full sentences or repeated source references."),
  motion: z.string().describe("Concise motion phrase or clauses, at most 50 words; no full sentences or repeated source references."),
  expression: z.string().describe("Concise expression phrase or clauses, at most 12 words; no full sentences or repeated source references."),
  outfit: z.string().describe("Concise outfit phrase or clauses, at most 45 words; no full sentences or repeated source references."),
  clothDynamics: z.string().describe("Noun phrase naming only what moves, e.g. 'her shirt, loose hair and bag strap', at most 10 words; no verbs."),
  environment: z.string().describe("Concise environment phrase or clauses, at most 25 words; no full sentences or repeated source references."),
  lighting: z.string().describe("Concise lighting phrase or clauses, at most 12 words; no full sentences or repeated source references."),
  camera: z.string().describe("Concise camera phrase or clauses, at most 20 words; no full sentences or repeated source references."),
  objectBoundMotion: z.boolean().describe("True when the video subject holds, plays, operates, sits on or leans on any object, such as a guitar, phone or chair."),
  photoObjects: z.array(z.string().describe("Object with its look in @image_1, e.g. 'the black electric guitar with a cream pickguard', at most 12 words.")),
  strippedReferenceItems: z.array(z.string()),
  overlays: z.array(z.string().describe("Look of a text or graphic laid over the video, e.g. 'the green caption text', at most 8 words; never quote its words.")),
  variants: z.array(z.string().describe("Variation phrase, at most 20 words.")),
  direction: z.string().describe("Concise direction phrase or clauses, at most 35 words; no full sentences or repeated source references."),
  refusal: refusalField,
};

const requestSchema = z.strictObject(fields);
/** Analyses saved before these fields existed lack them. */
export const analysisSchema = z.strictObject({
  ...fields,
  photoObjects: fields.photoObjects.optional(),
  overlays: fields.overlays.optional(),
});
export type Analysis = z.infer<typeof analysisSchema>;
export type Slot = Exclude<keyof Analysis, "refusal">;

const SLOT_1_FRAME = "A continuous vertical 9:16 photorealistic video clip, 24fps.";

/** Slot 6 opener; texture, capture and avoid list come from the shared realism rules (D20). */
const SLOT_6_PREFIX = "Seamless temporal consistency across all frames, natural fluid kinematics with real weight";

const SPEED_CLAUSES: Record<MotionSpeed, string> = {
  normal: "",
  "slow-motion": " at a slow-motion pace",
  "fast-paced": " at a fast-paced tempo",
};

const PRONOUN_FORMS: Record<
  Pronoun,
  { subject: string; possessive: string; execute: string; be: string }
> = {
  she: { subject: "She", possessive: "her", execute: "executes", be: "is" },
  he: { subject: "He", possessive: "his", execute: "executes", be: "is" },
  they: { subject: "They", possessive: "their", execute: "execute", be: "are" },
  it: { subject: "It", possessive: "its", execute: "executes", be: "is" },
};

/** Replaces the photo's setting and light in the request schema when the user describes a new scene. */
const NEW_SCENE_FIELDS = {
  environment: z.string().describe("The requested new scene in English with every detail the user gave, starting with an article ('a quiet city park with...'), at most 40 words; never the setting of either image."),
  lighting: z.string().describe("Light that fits the new scene, at most 12 words; never the light of either image."),
};

const SLOT_GUIDANCE: Record<Slot, string> = {
  identity: "Describe only the subject's visible traits from @image_1 without guessing real identity.",
  pronoun: "Choose 'she', 'he', 'they', or 'it' solely from visible evidence in @image_1.",
  skinTone: "Describe visible skin tone (or coat/surface coloring for animals) from @image_1.",
  bodyProportions: "Describe visible body build and proportions from @image_1.",
  motion: "Give a chronological beat-by-beat breakdown across all 9 frames, following the object rule.",
  expression: "Describe gaze shifts, blinking, smiles, or head tilts from the grid; '' if already in motion.",
  outfit: "Describe ONLY clothing, accessories, and headwear/hair visible in @image_1.",
  clothDynamics: "Name what moves with inertia in @image_1 as nouns only (e.g. 'the fabric and loose hair strands').",
  environment: "Describe the background setting locked from @image_1, or the requested new scene in English.",
  lighting: "Describe ambient lighting from @image_1, or the light of the requested new scene; '' if already captured in environment.",
  camera: "Describe camera motion/angle/distance from the grid; include 'no zoom, no pan' if static.",
  objectBoundMotion: "True if the reference subject handles any object, following the object rule.",
  photoObjects: "List handled objects that @image_1 shows too, following the object rule.",
  strippedReferenceItems: "List handled objects to remove, following the object rule.",
  overlays: "List text and graphics laid over the video frames; [] when none.",
  variants: "Provide distinct motion/framing focus notes matching the requested variant count.",
  direction: "Translate user notes into English preserving @image_k mentions; '' when none.",
};

const OBJECT_RULE: Record<ObjectMode, string> = {
  keep:
    "Handled objects stay in the video: name each one plainly in motion together with the grip or " +
    "contact, without its color or other looks. When @image_1 shows an object of the same kind, list " +
    "it in photoObjects as it looks in @image_1; otherwise leave it out. Set strippedReferenceItems to [].",
  drop:
    "Handled objects are removed: describe pure body and hand mechanics in motion without naming " +
    "them, and list each one in strippedReferenceItems. A seat or support that carries the body " +
    "stays, so do not list it. Never list clothing, body features or background either. Set " +
    "photoObjects to [].",
};

const systemFor = (locale: Locale, objects: ObjectMode, scene: SceneOverride) => [
  safetyFor(locale),
  "Keep each displayed block under 80 words; follow the field budgets. Use concise clauses or phrases, not full sentences, and do not repeat source references in clause fields.",
  "You analyze inputs for a Motion Control video prompt following the Skenario B Lock Rule:",
  "1. LOCKED FROM @image_1 (when attached): face structure, eyes, skin tone, identity, body build",
  "and proportions, exact clothing, accessories, visible hair or headwear.",
  scene.mode === "new-scene"
    ? "The background and lighting come from the new scene the user describes instead."
    : "The background environment and ambient lighting are locked from it too.",
  "2. TRANSFERRED FROM THE 3x3 FRAME GRID: read the 9 evenly spaced frames strictly in reading",
  "order (left to right, top to bottom). Never summarize from a single frame; preserve the",
  "chronological beat sequence of body movement, weight shifts, steps, hand/arm gestures,",
  "head turns, facial expression changes, and camera motion.",
  "3. CLOTH & ACCESSORY DYNAMICS: clothing, loose hair, and any head accessories visibly present",
  "in @image_1 must flow, ripple, and drape naturally with momentum without clipping. Never",
  "assume or invent a hijab or headwear unless it is actually visible in @image_1.",
  "4. NO REFERENCE LEAKS: never import the grid subject's identity, outfit, background,",
  "burned-in captions, scoreboards, or subtitles into the output. List each text or graphic laid over",
  "the frames in overlays, and nothing that belongs to the filmed scene, such as a poster or a sign.",
  "5. OBJECTS: an object is handled when the reference subject holds, plays, operates, sits on or",
  "leans on it (e.g., guitar, phone, steering wheel, chair); clothing and hair are not objects. Set",
  "objectBoundMotion=true whenever the video shows a handled object, whatever @image_1 shows.",
  OBJECT_RULE[objects],
  "6. CAMERA NEGATIVES & FRAMING: output stays vertical 9:16; carry reference camera angle and",
  "distance into camera, and explicitly state negatives ('no zoom, no pan') when static.",
  "7. PRONOUNS: determine pronoun ('she', 'he', 'they', 'it') from visible evidence; never hardcode.",
].join(" ");

function setup(input: Input) {
  if (input.scene?.mode === "new-scene" && !input.scene.description.trim()) {
    throw new Error("Scene override description cannot be empty");
  }
  const images = input.photo ? [input.photo, input.frameGrid] : [input.frameGrid];
  validateImages(images, 2);
  return {
    images,
    hasPhoto: Boolean(input.photo),
    notes: validateNotes(input.notes, images),
    n: count(input.variants),
    style: input.style ?? "raw-mobile",
    scene: input.scene ?? ({ mode: "same-as-image" } as const),
    motionSpeed: input.motionSpeed ?? "normal",
    objects: input.objects ?? "keep",
  };
}

function buildAnalysisPrompt(input: Input): string {
  const { hasPhoto, notes, n, scene, motionSpeed } = setup(input);
  const lines: string[] = [];

  if (hasPhoto) {
    lines.push(
      "Analyze @image_1 as the character anchor photo and @image_2 as a 3x3 grid of nine",
      "chronological frames (left-to-right, top-to-bottom) from the <=15s reference video.",
      `Lock identity, body, ${scene.mode === "new-scene" ? "and outfit" : "outfit, environment, and lighting"} solely from @image_1.`,
      "Extract motion, expression, and camera movement solely from @image_2.",
    );
  } else {
    lines.push(
      "Analyze @image_1 as a 3x3 grid of nine chronological frames (left-to-right, top-to-bottom)",
      "from the <=15s reference video. NO character anchor photo is attached yet.",
      "Do NOT copy the grid subject's identity, outfit, or background. Use neutral anchor",
      "placeholders: identity='subject', pronoun='they', skinTone='skin tone',",
      "bodyProportions='body proportions', outfit='clothing and accessories',",
      "clothDynamics='the fabric', environment='original environment', lighting='', photoObjects=[].",
    );
  }

  lines.push(
    "In the 3x3 grid, inspect in order: body actions frame by frame, hand/arm gestures,",
    "head turns, expression changes, and camera angle/tracking. Follow the object rule for",
    "anything the subject handles.",
  );

  if (scene.mode === "new-scene") {
    lines.push(
      `New scene requested by the user: "${scene.description.trim()}".`,
      "Write environment as that scene in English, translating it when needed and keeping every detail.",
      "Write lighting that fits that scene. Do not describe the setting or light of the photo or the video.",
    );
  }

  if (motionSpeed !== "normal") {
    lines.push(`Requested motion tempo: ${motionSpeed}. Phrase motion pacing accordingly.`);
  }

  if (n > 1) {
    lines.push(
      `Provide exactly ${n} distinct motion/camera variation focus notes in variants`,
      "(consistent with the reference).",
    );
  } else {
    lines.push("Set variants to [] because only 1 primary prompt is requested.");
  }

  lines.push(
    "Translate user notes into English in direction, preserving @image_k mentions; use '' if none.",
  );

  const notesLine = notesInstruction(notes);
  if (notesLine) lines.push(notesLine);

  return lines.join(" ");
}

/** Build the structured analysis request for all slots from a photo and 3x3 video frame grid. */
export function buildAnalysisRequest(input: Input, locale: Locale = "id") {
  const { images, objects, scene } = setup(input);
  return {
    system: systemFor(locale, objects, scene),
    prompt: buildAnalysisPrompt(input),
    images: images.map((item) => item.image),
    schema: scene.mode === "new-scene" ? requestSchema.extend(NEW_SCENE_FIELDS) : requestSchema,
    schemaName: "motion_analysis",
  };
}

/** Build a structured request to regenerate a single analysis slot while keeping others fixed. */
export function buildSlotRequest(slot: Slot, input: Input, currentAnalysis: Analysis, locale: Locale = "id") {
  const base = buildAnalysisRequest(input, locale);
  return {
    ...base,
    prompt: [
      base.prompt,
      `Regenerate ONLY "${slot}". Guidance: ${SLOT_GUIDANCE[slot]}`,
      `Existing analysis context: ${JSON.stringify(currentAnalysis)}`,
    ].join("\n"),
    schema: z.strictObject({ [slot]: base.schema.shape[slot], refusal: refusalField }),
    schemaName: `motion_${slot}`,
  };
}

function normalizeClause(text: string): string {
  return text
    .replace(/[\r\n]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/[.]+$/, "");
}

function normalizeTokens(text: string): string {
  return text
    .replace(/@image_(\d+)/gi, "@image_$1")
    .replace(/@video_(\d+)/gi, "@video_$1");
}

function stripTrailingSourceRef(text: string, token: "@image_1" | "@video_1"): string {
  const escaped = token.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return text.replace(new RegExp(`\\s*from\\s+${escaped}$`, "i"), "").trim();
}

function formatSubjectSlot(analysis: Analysis, hasPhoto: boolean): string {
  if (!hasPhoto) {
    return (
      "The subject is the exact subject from @image_1, maintaining their identical facial " +
      "features, skin tone, and body proportions across all frames."
    );
  }
  const p = PRONOUN_FORMS[analysis.pronoun];
  const identity = inline(normalizeClause(analysis.identity), { dropArticle: true });
  const skinTone = inline(normalizeClause(analysis.skinTone));
  const proportions = inline(normalizeClause(analysis.bodyProportions));
  return (
    `The subject is the exact ${identity} from @image_1, maintaining ${p.possessive} ` +
    `identical facial features, ${skinTone}, and ${proportions} across all frames.`
  );
}

function formatMotionSlot(analysis: Analysis, speed: MotionSpeed, hasPhoto: boolean): string {
  const p = hasPhoto ? PRONOUN_FORMS[analysis.pronoun] : PRONOUN_FORMS.they;
  const motion = normalizeClause(analysis.motion);
  const expression = inline(normalizeClause(analysis.expression));
  const details = expression ? `${motion}, ${expression}` : motion;
  const speedClause = SPEED_CLAUSES[speed];
  return (
    `${p.subject} ${p.execute} the exact body motion, rhythm, and gestures ` +
    `shown in @video_1${speedClause}: ${details}.`
  );
}

function listItems(items: string[] = []): string[] {
  return items.map((item) => inline(normalizeClause(item))).filter(Boolean);
}

function withThe(item: string): string {
  return `the ${inline(item, { dropArticle: true })}`;
}

/** Says what happens to handled objects; empty when there are none. Runners list objects more reliably than they set the flag. */
function formatObjectSlot(analysis: Analysis, objects: ObjectMode, hasPhoto: boolean): string {
  if (objects === "keep") {
    const fromPhoto = listItems(analysis.photoObjects).map(withThe);
    if (hasPhoto && fromPhoto.length) {
      return (
        `Use ${joinList(fromPhoto)} from @image_1 in place of the same kind of object in @video_1, with the ` +
        "same position, angle, grip and contact points in every frame. Any other object handled in " +
        "@video_1 stays exactly as filmed."
      );
    }
    if (!analysis.objectBoundMotion) return "";
    return "Every object handled in @video_1 stays exactly as filmed, with the same grip and contact points.";
  }
  const p = hasPhoto ? PRONOUN_FORMS[analysis.pronoun] : PRONOUN_FORMS.they;
  const items = listItems(analysis.strippedReferenceItems);
  if (!items.length && !analysis.objectBoundMotion) return "";
  return (
    `Remove ${items.length ? joinList(items) : "every handled object"} seen in @video_1, so ` +
    `${p.subject.toLowerCase()} ${p.execute} the same body motion without them.`
  );
}

/** Flow edits the video, so text and graphics on it stay unless the prompt asks to remove them (D49). */
function formatOverlaySlot(analysis: Analysis): string {
  const items = listItems(analysis.overlays).map(withThe);
  return items.length ? `Remove ${joinList(items)} from every frame of @video_1 and show the clean scene behind.` : "";
}

function joinList(items: string[]): string {
  // The comma keeps "a guitar with a strap and scarf, and the stool" readable.
  const last = items.some((item) => item.includes(" and ")) ? ", and " : " and ";
  return items.length > 1 ? `${items.slice(0, -1).join(", ")}${last}${items.at(-1)}` : (items[0] ?? "");
}

/** Clauses about things that hold still ("cap stays") or restrictions ("no clipping") name nothing that moves. */
const STILL_CLAUSE = /^(?:no|not|none|without|with)\b|\b(?:stays?|keeps?|remains?)\b/i;
/** From the verb on. Words that are also garment nouns ("sweatshirt creases and sleeves") only count when no noun follows. */
const VERB_TAIL =
  /(?:\s+\w+ly)?(?:^|\s+)(?:(?:moves?|sways?|swings?|flows?|shifts?|bobs?|bounces?|flutters?|settles?|stretch(?:es)?|is|are)\b|(?:creases?|ripples?|ruffles?|drapes?)\b(?=\s*$|\s+(?:\w+ly|with|as|at|over|in)\b)|(?:moving|swaying|swinging|flowing|bouncing|rippling|draping)\b(?=\s*$|\s+(?:\w+ly|with|as)\b)).*$/i;

/** The template supplies the verbs, so only the moving things are kept: "Hair sways; bag moves" becomes "hair and bag". */
function movingParts(clothDynamics: string): string {
  const parts = normalizeClause(clothDynamics)
    .split(/[;,.]\s+/)
    .map((clause) => clause.replace(/^and\s+/i, ""))
    .filter((clause) => !STILL_CLAUSE.test(clause))
    .map((clause) => inline(clause.replace(VERB_TAIL, "").trim()))
    .filter(Boolean);
  // A last part such as "hair and bag" already closes the list.
  return (parts.at(-1)?.includes(" and ") ? parts.join(", ") : joinList(parts)) || "the fabric";
}

function formatOutfitSlot(analysis: Analysis, hasPhoto: boolean): string {
  if (!hasPhoto) {
    return (
      "They are dressed in their exact clothing and accessories from @image_1, with the fabric " +
      "naturally flowing, rippling, and draping with realistic cloth dynamics matching the " +
      "momentum of their movement without clipping."
    );
  }
  const p = PRONOUN_FORMS[analysis.pronoun];
  const outfit = inline(stripTrailingSourceRef(normalizeClause(analysis.outfit), "@image_1"), { dropArticle: true });
  const dynamics = movingParts(analysis.clothDynamics);

  if (analysis.pronoun === "it") {
    return (
      `It wears its exact ${outfit} from @image_1, with ${dynamics} naturally flowing, ` +
      "rippling, and draping with realistic dynamics matching the momentum of its movement " +
      "without clipping."
    );
  }

  return (
    `${p.subject} ${p.be} dressed in ${p.possessive} exact ${outfit} from @image_1, ` +
    `with ${dynamics} naturally flowing, rippling, and draping with realistic cloth dynamics ` +
    `matching the momentum of ${p.possessive} movement without clipping.`
  );
}

function formatSceneCameraSlot(
  analysis: Analysis,
  scene: SceneOverride,
  hasPhoto: boolean,
): string {
  const camera = inline(stripTrailingSourceRef(normalizeClause(analysis.camera), "@video_1"), { dropArticle: true });
  const lighting = inline(normalizeClause(analysis.lighting));

  let locationPhrase: string;
  if (scene.mode === "new-scene") {
    // The runner's English version; the user's own words only when an edit left it empty.
    const targetScene = inline(normalizeClause(analysis.environment) || normalizeClause(scene.description));
    locationPhrase = lighting ? `${targetScene} under ${lighting}` : targetScene;
  } else if (!hasPhoto) {
    locationPhrase =
      "the exact environment from @image_1 with its original background, ambient lighting, and framing";
  } else {
    const env = inline(stripTrailingSourceRef(normalizeClause(analysis.environment), "@image_1"), { dropArticle: true });
    const combined = lighting ? `${env} under ${lighting}` : env;
    locationPhrase = `the exact ${combined} from @image_1`;
  }

  return (
    `The scene is set in ${locationPhrase}, ` +
    `while the camera matches the ${camera} from @video_1.`
  );
}

const STATIC_CAMERA = /\b(static|tripod|locked-off|stationary|fixed)\b/i;
const CAMERA_NEGATIVE = /\bno\s+(zoom|pan|tilt|drift|camera movement)\b/i;
const MOVING_CAMERA = /\b(hand-?held|shak\w+|track\w*|follow\w*|dolly|push-?in|pull-?back|orbit\w*|pan|pans|panning|zoom\w*)\b/i;

/** A camera that neither moves nor shakes; "no zoom, no handheld shake" does not count as movement. */
function isStillCamera(camera: string): boolean {
  if (MOVING_CAMERA.test(camera.replace(/\b(?:no|without)\s+[^,;.]+/gi, ""))) return false;
  return STATIC_CAMERA.test(camera) || CAMERA_NEGATIVE.test(camera);
}

function formatRealismTail(style: MotionStyle, pronoun: Pronoun, camera: string): string {
  const surface = pronoun === "it" ? "animal" : "skin";
  return `${SLOT_6_PREFIX}, ${realism(surface, { video: style, stillCamera: isStillCamera(camera) })}. Avoid ${avoid(surface, "video").join(", ")}.`;
}

/** Flow steps for display, using the original filenames: the video is edited, the photo is its reference (D49). */
export function attachmentGuideFor(
  photo: { photoName?: string | undefined } | null,
  videoName?: string,
  locale: Locale = "id",
): string[] {
  const photoSuffix = photo?.photoName?.trim() ? ` (${photo.photoName.trim()})` : "";
  const videoSuffix = videoName?.trim() ? ` (${videoName.trim()})` : "";
  return [
    translate(locale,
      `@video_1: Buka video referensi${videoSuffix} di Google Flow sebagai video yang diedit. Pakai salinan tanpa suara karena Flow bisa menolak video yang berisi suara.`,
      `@video_1: Open the reference video${videoSuffix} in Google Flow as the video to edit. Use the silent copy, because Flow may reject a video with sound.`),
    photo
      ? translate(locale,
        `@image_1: Tambahkan foto karakter${photoSuffix} sebagai referensi, lalu tempel prompt.`,
        `@image_1: Add the character photo${photoSuffix} as a reference, then paste the prompt.`)
      : translate(locale,
        "@image_1: Tambahkan foto karakter sebagai referensi, lalu tempel prompt. Sheet turnaround mengunci identitas lebih baik daripada satu foto.",
        "@image_1: Add a character reference, then paste the prompt. A turnaround sheet preserves identity better than a single photo."),
    translate(locale,
      "Flow mengedit video sampai 10 detik, atau 15 detik di paket berbayar.",
      "Flow edits videos of up to 10 seconds, or 15 seconds on paid plans."),
  ];
}

/** Every app-authored Motion audit warning; the single source for assembly and legacy recognition. */
export const MOTION_WARNINGS = {
  noAnchor: {
    id:
      "Tidak ada foto anchor; outfit dan latar akan mengikuti foto apa pun yang kamu lampirkan " +
      "sebagai @image_1 di Flow. Sheet turnaround mengunci identitas lebih baik daripada satu foto.",
    en: "No identity reference was provided. In Flow, clothing and background will follow the image you attach as @image_1. A turnaround sheet preserves identity better than a single photo.",
  },
  objectDropped: {
    id: "Prompt meminta Flow membuang objek yang dipegang di video, tetapi objeknya bisa tetap muncul. Periksa hasilnya.",
    en: "The prompt asks Flow to remove the object handled in the video, but it may still appear. Check the result.",
  },
  staticCamera: {
    id: "Deskripsi kamera statis sebaiknya menyebut larangan secara eksplisit (mis. 'no zoom, no pan').",
    en: "For a static camera, state movement restrictions explicitly, for example, 'no zoom, no pan'.",
  },
  unmatchedFabric: {
    id: (word: string) => `Gerak kain menyebut '${word}', tetapi outfit tidak mendeskripsikannya.`,
    en: (word: string) => `Fabric motion mentions "${word}", but the outfit description omits it.`,
  },
  strippedItemPresent: {
    id: (item: string) => `Objek referensi yang seharusnya dibuang, "${item}", masih muncul di prompt.`,
    en: (item: string) => `The prompt still contains "${item}", a reference object marked for removal.`,
  },
  placeholders: {
    id: "Masih ada placeholder template yang belum terisi di prompt.",
    en: "The prompt contains unfilled template placeholders.",
  },
} as const satisfies WarningCatalog;

/** No longer written, but still stored in jobs made before D49. */
export const RETIRED_MOTION_WARNINGS = {
  objectBound: {
    id:
      "Gerakan di video referensi bergantung pada objek; objeknya dibuang dan hanya gerak tubuh " +
      "yang dipakai. Minta varian dengan properti itu hanya bila foto anchor punya adegan yang sama.",
    en: "The reference motion depends on an object. Only body movement is transferred. Request a variation with the prop only if the character reference shares that setting.",
  },
} as const satisfies WarningCatalog;

/** Run mechanical QA checks derived from the skill checklist on an assembled prompt. */
export function auditPrompt(prompt: string, analysis: Analysis, input: Input, locale: Locale = "id"): string[] {
  const warnings: string[] = [];

  if (!input.photo) {
    warnings.push(warningText(locale, MOTION_WARNINGS.noAnchor));
  }

  if (isStillCamera(analysis.camera) && !CAMERA_NEGATIVE.test(analysis.camera)) {
    warnings.push(warningText(locale, MOTION_WARNINGS.staticCamera));
  }

  const headwear = /\b(hijab|headscarf|scarf|veil|turban|hood|hat|cap|beanie|bandana)s?\b/gi;
  for (const [word] of analysis.clothDynamics.matchAll(headwear)) {
    if (!new RegExp(`\\b${word}`, "i").test(analysis.outfit)) {
      warnings.push(warningTemplate(locale, MOTION_WARNINGS.unmatchedFabric, word));
      break;
    }
  }

  for (const item of [...analysis.strippedReferenceItems, ...(analysis.overlays ?? [])]) {
    const cleanItem = item.trim();
    if (cleanItem.length >= 3) {
      const escaped = cleanItem.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      if (new RegExp(`\\b${escaped}\\b`, "i").test(prompt)) {
        warnings.push(warningTemplate(locale, MOTION_WARNINGS.strippedItemPresent, cleanItem));
      }
    }
  }

  if (/<[A-Z][A-Z0-9_ ]*>/.test(prompt)) {
    warnings.push(warningText(locale, MOTION_WARNINGS.placeholders));
  }

  return warnings;
}

/** Assemble the validated per-slot analysis into final single-paragraph Motion prompts. */
export function assemble(analysis: Analysis, input: Input, locale: Locale = "id"): PromptResult {
  const { hasPhoto, n, style, scene, motionSpeed, objects } = setup(input);
  const flowImages = input.photo ? [input.photo] : [];
  const attachmentGuide = attachmentGuideFor(input.photo ? { photoName: input.photo.name } : null, input.videoName, locale);

  const refusalResult = refused(analysis.refusal, flowImages);
  if (refusalResult) {
    return { ...refusalResult, attachmentGuide };
  }

  if (n > 1) {
    if (analysis.variants.length < n) {
      throw new Error(`Expected ${n} motion variants`);
    }
    for (let i = 0; i < n; i++) {
      if (!analysis.variants[i]?.trim()) {
        throw new Error(`Motion variant ${i + 1} cannot be empty`);
      }
    }
  }

  const trimWarnings: string[] = [];
  const trimmedBlocks: string[] = [];
  const limited = { ...analysis,
    identity: limitFragments([analysis.identity], "Identity", trimWarnings, locale, trimmedBlocks)[0]!,
    motion: limitFragments([analysis.motion], "Motion", trimWarnings, locale, trimmedBlocks)[0]!,
    outfit: limitFragments([analysis.outfit], "Outfit", trimWarnings, locale, trimmedBlocks)[0]!,
  };
  const direction = normalizeClause(analysis.direction);
  const objectSentence = formatObjectSlot(analysis, objects, hasPhoto);
  const videoChanges = [objectSentence, formatOverlaySlot(analysis)].filter(Boolean).join(" ");
  const tail = formatRealismTail(style, hasPhoto ? analysis.pronoun : "they", analysis.camera);
  const render = (variant: string, changes: string) => {
    const parts = [
      SLOT_1_FRAME,
      formatSubjectSlot(limited, hasPhoto),
      formatMotionSlot(limited, motionSpeed, hasPhoto),
      changes,
      formatOutfitSlot(limited, hasPhoto),
      formatSceneCameraSlot(analysis, scene, hasPhoto),
      ...(direction ? [`Additional direction: ${direction}.`] : []),
      ...(variant ? [`Motion variation: ${variant}.`] : []),
      tail,
    ];
    return normalizeTokens(parts.join(" ").replace(/\s+/g, " ").trim());
  };

  const variants = Array.from({ length: n }, (_, i) => (n > 1 ? normalizeClause(analysis.variants[i] ?? "") : ""));
  const prompts = variants.map((variant) => render(variant, videoChanges));
  // These sentences name what to remove on purpose, so the leak check reads the prompt without them.
  const audits = variants.flatMap((variant) => auditPrompt(render(variant, ""), analysis, input, locale));
  const objectWarning = objects === "drop" && objectSentence ? [warningText(locale, MOTION_WARNINGS.objectDropped)] : [];
  const warnings = [...trimWarnings, ...objectWarning, ...new Set(audits)];

  return {
    prompts,
    attachments: attachments(flowImages),
    refusal: null,
    attachmentGuide,
    ...(trimmedBlocks.length ? { trimmedBlocks } : {}),
    ...(warnings.length ? { warnings } : {}),
  };
}
