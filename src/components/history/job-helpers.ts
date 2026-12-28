import { DEFAULT_LOCALE, intlLocale, translate, type Locale } from "@/core/locale";
import * as character from "@/core/prompt/character";
import { isStepPanel, separatesOutfit, STEP_PANELS, type Analysis as ComposerAnalysis, type Mapping, type Preset } from "@/core/prompt/composer";
import type * as motion from "@/core/prompt/motion";
import type * as reverse from "@/core/prompt/reverse";
import type { Style } from "@/core/prompt/shared";
import type { PanelAttachment, PanelBlock } from "@/components/workspace/prompt-panel";
import type { Job, JobStatus, Menu } from "@/server/contract";
import { statedRatio } from "@/lib/imagegen";
import { attachmentMedia, composerPanelMedia, namesPoseGuide, stepPhoto } from "@/lib/job-media";
import { clockTime } from "@/lib/use-job";

export const MENU_LABELS: Record<Menu, string> = {
  character: "Karakter",
  composer: "Composer",
  motion: "Motion",
  reverse: "Reverse",
};

export function menuLabel(menu: Menu, locale: Locale = DEFAULT_LOCALE): string {
  if (menu === "character") return translate(locale, "Karakter", "Character");
  return MENU_LABELS[menu];
}

export const REVERSE_KIND_LABELS: Record<reverse.Kind, string> = {
  photo: "Foto",
  poster: "Poster",
  collage: "Kolase",
  storyboard: "Storyboard",
  "character-sheet": "Character sheet",
};

export function reverseKindLabel(kind: reverse.Kind, locale: Locale = DEFAULT_LOCALE): string {
  switch (kind) {
    case "photo": return translate(locale, "Foto", "Photo");
    case "poster": return "Poster";
    case "collage": return translate(locale, "Kolase", "Collage");
    case "storyboard": return "Storyboard";
    case "character-sheet": return "Character sheet";
  }
}

export const REPLACE_LABELS: Record<reverse.Replaceable, string> = {
  outfit: "Outfit",
  scene: "Latar",
  text: "Teks",
};

export function replaceLabel(key: reverse.Replaceable, locale: Locale = DEFAULT_LOCALE): string {
  switch (key) {
    case "outfit": return "Outfit";
    case "scene": return translate(locale, "Latar", "Scene");
    case "text": return translate(locale, "Teks", "Text");
  }
}

/** Replica, Style template, then Edit instructions (when parts changed). No word meters: D17 exempts Reverse from the 80-word block limit. */
export function reversePanelMeta(panelIndex: number, locale: Locale = DEFAULT_LOCALE): { title: string; subtitle?: string; blocks: PanelBlock[] } {
  if (panelIndex === 2) {
    return {
      title: translate(locale, "INSTRUKSI EDIT", "EDIT INSTRUCTIONS"),
      subtitle: translate(locale, "untuk Edit di Flow", "for Edit in Flow"),
      blocks: [],
    };
  }
  const title = panelIndex === 0
    ? translate(locale, "REPLIKA", "REPLICA")
    : translate(locale, "TEMPLATE GAYA", "STYLE TEMPLATE");
  return { title, blocks: [] };
}

/** Derives Flow guide lines for Reverse from the assembled guide and active panels. */
export function reverseGuideItems(
  items: string[] | undefined,
  panels: ReadonlyArray<{ index: number; text: string }>,
  locale: Locale = DEFAULT_LOCALE,
): string[] | undefined {
  if (!items?.length) return items;
  const hasEditPanel = panels.some((p) => p.index === 2);
  if (!hasEditPanel) return items;

  const hasPlaceholderIn02 = panels.some((p) => p.index === 1 && /\[[A-Z][A-Z0-9 ]*\]/.test(p.text));
  const hasPlaceholderIn03 = panels.some((p) => p.index === 2 && /\[[A-Z][A-Z0-9 ]*\]/.test(p.text));
  const placeholderTarget = hasPlaceholderIn02
    ? translate(locale, "di Template gaya dan Instruksi edit", "in the Style template and Edit instructions")
    : translate(locale, "di Instruksi edit", "in Edit instructions");

  const out: string[] = [];
  for (const item of items) {
    if (item.startsWith("Setiap prompt berdiri sendiri") || item.startsWith("Each prompt stands on its own")) {
      out.push(
        translate(
          locale,
          "Replika dan Template gaya berdiri sendiri; tidak perlu melampirkan gambar.",
          "Replica and Style template stand on their own; no image attachment is needed.",
        ),
        translate(
          locale,
          "Instruksi edit: buka gambar asli di Flow, tekan Edit, lalu tempel.",
          "Edit instructions: open the original image in Flow, click Edit, then paste.",
        ),
      );
    } else if (hasPlaceholderIn03 && item.includes("di Template gaya")) {
      out.push(item.replace("di Template gaya", placeholderTarget));
    } else if (hasPlaceholderIn03 && item.includes("in the Style template")) {
      out.push(item.replace("in the Style template", placeholderTarget));
    } else {
      out.push(item);
    }
  }
  return out;
}

export const PRESET_LABELS: Record<Preset, string> = {
  matching: "Matching",
  outfit: "Ganti Outfit",
  background: "Ganti Background",
  pose: "Ganti Pose",
};

export function presetLabel(preset: Preset, locale: Locale = DEFAULT_LOCALE): string {
  switch (preset) {
    case "matching": return "Matching";
    case "outfit": return translate(locale, "Ganti Outfit", "Swap Outfit");
    case "background": return translate(locale, "Ganti Background", "Swap Background");
    case "pose": return translate(locale, "Ganti Pose", "Swap Pose");
  }
}

export const STYLE_LABELS: Record<Style, string> = {
  "raw-mobile": "Raw mobile",
  "studio-clean": "Studio bersih",
  cinematic: "Sinematik",
  editorial: "Editorial",
};

export function styleLabel(style: Style, locale: Locale = DEFAULT_LOCALE): string {
  switch (style) {
    case "raw-mobile": return "Raw mobile";
    case "studio-clean": return translate(locale, "Studio bersih", "Clean studio");
    case "cinematic": return translate(locale, "Sinematik", "Cinematic");
    case "editorial": return "Editorial";
  }
}

export function sheetLabel(variant: character.StoredSheetVariant, locale: Locale = DEFAULT_LOCALE): string {
  switch (variant) {
    case "4-panel": return translate(locale, "Lengkap", "Full sheet");
    case "3-panel": return translate(locale, "Turnaround + wajah", "Turnaround + face");
    case "2-panel": return translate(locale, "2 panel", "2-panel");
    case "photo-style": return translate(locale, "Depan + close-up", "Front + close-up");
  }
}

export const MOTION_SPEED_LABELS: Record<motion.MotionSpeed, string> = {
  normal: "Normal",
  "slow-motion": "Slow motion",
  "fast-paced": "Cepat",
};

export function motionSpeedLabel(speed: motion.MotionSpeed, locale: Locale = DEFAULT_LOCALE): string {
  switch (speed) {
    case "normal": return "Normal";
    case "slow-motion": return "Slow motion";
    case "fast-paced": return translate(locale, "Cepat", "Fast-paced");
  }
}

export const COMPOSER_SLOT_LABELS: { key: keyof Mapping; label: string }[] = [
  { key: "identity", label: "Identitas" },
  { key: "outfit", label: "Outfit" },
  { key: "pose", label: "Pose" },
  { key: "background", label: "Background" },
  { key: "light", label: "Cahaya & grade" },
];

export function composerSlotLabels(locale: Locale = DEFAULT_LOCALE): { key: keyof Mapping; label: string }[] {
  return [
    { key: "identity", label: translate(locale, "Identitas", "Identity") },
    { key: "outfit", label: "Outfit" },
    { key: "pose", label: "Pose" },
    { key: "background", label: "Background" },
    { key: "light", label: translate(locale, "Cahaya & grade", "Light & grade") },
  ];
}

/** Where a slot's part of the prompt comes from: the identity image, another image, or the style (D46). */
export type SlotRole = "locked" | "copied" | "style";

export function slotRole(mapping: Mapping, key: keyof Mapping, setByStyle: readonly string[] = []): SlotRole {
  if (setByStyle.includes(key)) return "style";
  return key === "identity" || (mapping[key] ?? mapping.identity) === mapping.identity ? "locked" : "copied";
}

export function slotRoleLabel(role: SlotRole, locale: Locale = DEFAULT_LOCALE): string {
  switch (role) {
    case "locked": return translate(locale, "KUNCI", "LOCK");
    case "copied": return translate(locale, "SALIN", "COPY");
    case "style": return translate(locale, "GAYA", "STYLE");
  }
}

export function slotRoleHint(role: SlotRole, locale: Locale = DEFAULT_LOCALE): string {
  switch (role) {
    case "locked": return translate(locale, "KUNCI: identitas dibuat sama persis dengan gambar ini", "LOCK: identity matches this image closely");
    case "copied": return translate(locale, "SALIN: bagian ini disalin dari gambar sumber", "COPY: this part is copied from the source image");
    case "style": return translate(locale, "GAYA: bagian ini diatur oleh gaya, bukan dari gambar ini", "STYLE: the style sets this part, not this image");
  }
}

export function statusLabel(status: JobStatus, refused?: boolean, locale: Locale = DEFAULT_LOCALE): string {
  if (status === "running") return translate(locale, "Berjalan", "Running");
  if (status === "cancelled") return translate(locale, "Dibatalkan", "Cancelled");
  if (refused) return translate(locale, "Ditolak", "Refused");
  if (status === "done") return translate(locale, "Selesai", "Done");
  return translate(locale, "Gagal", "Failed");
}

const isAnimalJob = (job: Job) => (job.analysis as character.Analysis | undefined)?.species === "animal";

/** Animals always get their own Sheet, whatever layout was picked. */
function jobSheetLabel(job: Job, options: { sheetVariant?: character.StoredSheetVariant }, locale: Locale): string {
  return isAnimalJob(job) ? translate(locale, "4 panel hewan", "4-panel animal") : sheetLabel(options.sheetVariant ?? "4-panel", locale);
}

export function jobMenuSubtitle(job: Job, locale: Locale = DEFAULT_LOCALE): string {
  if (job.input.menu === "composer") return presetLabel(job.input.preset, locale);
  if (job.input.menu === "character") return jobSheetLabel(job, job.input.options, locale);
  if (job.input.menu === "reverse") {
    const kind = (job.analysis as reverse.Analysis | undefined)?.kind;
    return kind ? reverseKindLabel(kind, locale) : translate(locale, "Gaya", "Style");
  }
  return motionSpeedLabel(job.input.options.motionSpeed ?? "normal", locale);
}

export function formatJobTime(iso: string, locale: Locale = DEFAULT_LOCALE): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const startOfDate = new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
  const dayDiff = Math.round((startOfToday - startOfDate) / 86_400_000);
  const time = clockTime(iso, locale);

  if (dayDiff === 0) return translate(locale, `Hari ini, ${time}`, `Today, ${time}`);
  if (dayDiff === 1) return translate(locale, `Kemarin, ${time}`, `Yesterday, ${time}`);
  const dayMonth = date.toLocaleDateString(intlLocale(locale), {
    day: "numeric",
    month: "short",
    ...(date.getFullYear() !== now.getFullYear() ? { year: "numeric" } : {}),
  });
  return `${dayMonth}, ${time}`;
}

/** Outfit photo and pose guide come first: the other prompts use them (D37). */
export function orderedPanels(job: Job): Job["panels"] {
  return job.panels.toSorted((a, b) => Number(isStepPanel(b.index)) - Number(isStepPanel(a.index)) || a.index - b.index);
}

/** What one prompt panel attaches in Flow; Composer's prompts can differ from each other. */
export function jobAttachments(job: Job, panelIndex = 0, locale: Locale = DEFAULT_LOCALE): PanelAttachment[] {
  if (job.input.menu === "composer" && job.result) {
    return composerPanelMedia(job, panelIndex).map(({ label, upload, name }, i) => ({
      order: i + 1,
      label,
      ...attachmentMedia(upload),
      name: name ?? translate(locale, "Belum ada gambar", "No image yet"),
    }));
  }
  const list = baseAttachments(job);
  // Motion's result only lists image attachments; the reference video is always
  // attached second in Flow, so show it in the panel and strip too.
  if (job.input.menu === "motion" && !list.some((a) => a.label === "@video_1")) {
    const video = job.uploads.find((u) => u.id === (job.input as { videoUploadId: string }).videoUploadId);
    list.push({ order: list.length + 1, label: "@video_1", kind: "video", ...attachmentMedia(video) });
  }
  return list;
}

function baseAttachments(job: Job): PanelAttachment[] {
  // Reverse prompts stand alone: nothing is attached in Flow.
  if (job.input.menu === "reverse") return [];
  const uploadById = new Map(job.uploads.map((u) => [u.id, u]));
  const resultAttachments = job.result?.attachments ?? [];

  if (resultAttachments.length > 0) {
    return resultAttachments.map((a) => {
      let upload = undefined;
      if (job.input.menu === "character") {
        upload = uploadById.get(job.input.uploadId);
      } else if (job.input.menu === "motion") {
        upload = uploadById.get(job.input.photoUploadId);
      }
      const name = a.name ?? upload?.name;
      return {
        order: a.order,
        label: a.label,
        ...attachmentMedia(upload),
        ...(name ? { name } : {}),
      };
    });
  }

  if (job.input.menu === "composer") {
    return job.input.images.map((img, i) => {
      const upload = uploadById.get(img.uploadId);
      return {
        order: i + 1,
        label: img.label,
        ...attachmentMedia(upload),
      };
    });
  }

  if (job.input.menu === "character") {
    const upload = uploadById.get(job.input.uploadId);
    return upload
      ? [{ order: 1, label: "@image_1", ...attachmentMedia(upload) }]
      : [];
  }

  const photo = uploadById.get(job.input.photoUploadId);
  const video = uploadById.get(job.input.videoUploadId);
  return [
    { order: 1, label: "@image_1", ...attachmentMedia(photo) },
    { order: 2, label: "@video_1", kind: "video" as const, ...attachmentMedia(video) },
  ];
}

const CHARACTER_PANELS = [
  { title: "BASE", blocks: [["Subjek", "Subject"], ["Pose", "Pose"], ["Pakaian", "Clothing"], ["Latar", "Environment"]] },
  { title: "SHEET", blocks: [["Layout", "Layout"], ["Subjek", "Subject"], ["Pakaian", "Clothing"]] },
] as const;

/** Base and Sheet blocks: found in the panel text, or read from the `[Field: …]` lines of prompts made before D38. */
export function characterPanelMeta(job: Job, panelIndex: number, locale: Locale = DEFAULT_LOCALE): { title?: string; blocks: PanelBlock[] } {
  const layout = CHARACTER_PANELS[panelIndex];
  const panel = job.panels[panelIndex];
  if (!layout || !panel) return { blocks: [] };
  const options = job.input.menu === "character" ? job.input.options : {};
  const neutralSheet = panelIndex === 1 && !!options.sheetAsIdentityAnchor;
  const current: Partial<Record<string, string>> = job.analysis ? character.promptBlocks(job.analysis as character.Analysis, options) : {};
  const textOf = (field: string) =>
    panel.text.match(new RegExp(`^\\[${field}: (.*)\\]$`, "m"))?.[1] ??
    (current[field] && panel.text.includes(current[field]) ? current[field] : undefined);
  return {
    title: layout.title,
    blocks: layout.blocks.flatMap(([idName, field]) => {
      const text = textOf(field);
      return text === undefined ? [] : [{
        name: translate(locale, idName, field),
        text,
        // The neutral anchor outfit is fixed text, and a hand edit is not the trimmed line.
        assembled: !panel.edited && !(neutralSheet && field === "Clothing"),
      }];
    }),
  };
}

/** Composer's outfit photo and pose guide prompts (D37). */
export function stepPanelMeta(panelIndex: number, analysis: ComposerAnalysis | undefined, locale: Locale): { title: string; blocks: PanelBlock[] } {
  if (panelIndex === STEP_PANELS.pose) return { title: translate(locale, "PANDUAN POSE", "POSE GUIDE"), blocks: [] };
  return { title: translate(locale, "FOTO OUTFIT", "OUTFIT PHOTO"), blocks: [{ name: "Outfit", text: analysis?.outfit?.join(", ") }] };
}

/** The pose words a final Composer prompt carries: fewer when a pose guide shows the rest. */
export function poseBlockText(job: Job, panelIndex: number): string | undefined {
  const variant = (job.analysis as ComposerAnalysis | undefined)?.variants?.[panelIndex];
  if (!variant) return undefined;
  return namesPoseGuide(job, panelIndex) ? variant.poseActions : `${variant.poseLead} ${variant.poseDetail}`;
}

/** An edited prompt is never rewritten, so say when it leaves the pose guide out. */
export function unusedPoseGuideNote(job: Job, panel: Job["panels"][number], locale: Locale): string | undefined {
  const guide = job.result?.poseGuide;
  if (!guide || !panel.edited || isStepPanel(panel.index) || namesPoseGuide(job, panel.index) || !stepPhoto(job, "pose")) return undefined;
  return translate(locale, `Teks ini hasil edit Anda, jadi panduan pose tidak ikut dikirim. Untuk memakainya, simpan lagi lewat Edit blok atau sebut ${guide.label} di teks.`, `You edited this text, so the pose guide is not sent with it. To use the guide, save again with Edit blocks or name ${guide.label} in the text.`);
}

export function jobPanelMeta(
  job: Job,
  panelIndex: number,
  locale: Locale = DEFAULT_LOCALE,
): { title?: string; subtitle?: string; camera?: string; blocks: PanelBlock[] } {
  if (job.input.menu === "composer") {
    const analysis = job.analysis as ComposerAnalysis | undefined;
    if (isStepPanel(panelIndex)) return stepPanelMeta(panelIndex, analysis, locale);
    const variant = analysis?.variants?.[panelIndex];
    return {
      ...(variant?.camera ? { camera: variant.camera } : {}),
      blocks: [
        { name: translate(locale, "Identitas", "Identity"), text: job.input.savedIdentity ?? analysis?.identity?.identityString },
        { name: "Pose", text: poseBlockText(job, panelIndex) },
        { name: "Outfit", text: analysis?.outfit?.join(", ") },
      ],
    };
  }

  if (job.input.menu === "character") return characterPanelMeta(job, panelIndex, locale);
  if (job.input.menu === "reverse") return reversePanelMeta(panelIndex, locale);

  const analysis = job.analysis as motion.Analysis | undefined;
  return {
    title: job.panels.length > 1 ? `MOTION ${panelIndex + 1}` : "MOTION",
    ...(analysis?.camera ? { camera: analysis.camera } : {}),
    blocks: [
      { name: translate(locale, "Identitas", "Identity"), text: analysis?.identity },
      { name: translate(locale, "Gerak", "Motion"), text: analysis?.motion },
      { name: "Outfit", text: analysis?.outfit },
    ],
  };
}

export function jobInputChips(job: Job, locale: Locale = DEFAULT_LOCALE): string[] {
  if (job.input.menu === "composer") {
    const variants = job.input.variants ?? 1;
    const chips = [
      `Preset: ${presetLabel(job.input.preset, locale)}`,
      translate(locale, `${variants} varian`, `${variants} ${variants === 1 ? "variant" : "variants"}`),
      `${translate(locale, "Gaya:", "Style:")} ${styleLabel(job.input.style ?? "raw-mobile", locale)}`,
    ];
    chips.push(`${translate(locale, "Rasio:", "Ratio:")} ${statedRatio(job.input, 0)}`);
    if (job.input.savedCharacterId) chips.push(translate(locale, "Identitas: Karakter tersimpan", "Identity: Saved character"));
    if (separatesOutfit(job.input)) chips.push(translate(locale, "Foto outfit terpisah", "Separate outfit photo"));
    return chips;
  }

  if (job.input.menu === "character") {
    const opts = job.input.options;
    const animal = isAnimalJob(job);
    const chips = [
      `Sheet: ${jobSheetLabel(job, opts, locale)}`,
      `${translate(locale, "Gaya:", "Style:")} ${styleLabel(opts.style ?? "raw-mobile", locale)}`,
      ...(animal ? [] : [`${translate(locale, "Intensitas:", "Intensity:")} ${opts.intensity ?? 2}`]),
    ];
    for (const [index, name] of ["Base", "Sheet"].entries()) {
      const ratio = statedRatio(job.input, index);
      if (ratio) chips.push(`${translate(locale, `Rasio ${name}:`, `${name} ratio:`)} ${ratio}`);
    }
    if (opts.sheetAsIdentityAnchor) chips.push(animal
      ? translate(locale, "Anchor identitas (tanpa aksesori)", "Identity anchor (no accessories)")
      : translate(locale, "Anchor identitas (outfit netral)", "Identity anchor (neutral outfit)"));
    if (opts.applyFilterSwaps) chips.push(translate(locale, "Filter kata Flow", "Flow word filter"));
    return chips;
  }

  if (job.input.menu === "reverse") {
    const opts = job.input.options;
    const customCount = Object.keys(opts.parts ?? {}).length;
    const chips: string[] = [];
    if (customCount > 0) {
      chips.push(translate(locale, `${customCount} bagian diubah`, `${customCount} ${customCount === 1 ? "part" : "parts"} modified`));
    } else if (opts.replace) {
      chips.push(translate(
        locale,
        `Diganti: subjek${opts.replace.map((r) => `, ${replaceLabel(r, locale).toLowerCase()}`).join("")}`,
        `Replaced: subject${opts.replace.map((r) => `, ${replaceLabel(r, locale).toLowerCase()}`).join("")}`,
      ));
    } else {
      chips.push(translate(locale, "Bagian: default", "Parts: default"));
    }
    if (job.input.savedCharacterId) chips.push(translate(locale, "Subjek: Karakter tersimpan", "Subject: Saved character"));
    if (opts.ownBrand) chips.push(translate(locale, "Merek milik saya", "Own brand"));
    if (opts.agentNotes?.trim()) chips.push(`${translate(locale, "Arahan agent:", "Agent instructions:")} ${opts.agentNotes.trim()}`);
    return chips;
  }

  const opts = job.input.options;
  const variants = opts.variants ?? 1;
  const chips = [
    `${translate(locale, "Kecepatan:", "Speed:")} ${motionSpeedLabel(opts.motionSpeed ?? "normal", locale)}`,
    `${translate(locale, "Gaya:", "Style:")} ${styleLabel(opts.style ?? "raw-mobile", locale)}`,
    translate(locale, `${variants} varian`, `${variants} ${variants === 1 ? "variant" : "variants"}`),
  ];
  if (opts.scene?.mode === "new-scene") chips.push(`${translate(locale, "Latar baru:", "New scene:")} ${opts.scene.description}`);
  return chips;
}
