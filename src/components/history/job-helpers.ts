import type * as character from "@/core/prompt/character";
import type * as composer from "@/core/prompt/composer";
import type * as motion from "@/core/prompt/motion";
import type * as reverse from "@/core/prompt/reverse";
import type { Style } from "@/core/prompt/shared";
import type { PanelAttachment, PanelBlock } from "@/components/workspace/prompt-panel";
import type { Job, JobStatus, Menu } from "@/server/contract";
import { clockTime } from "@/lib/use-job";

export const MENU_LABELS: Record<Menu, string> = {
  character: "Karakter",
  composer: "Composer",
  motion: "Motion",
  reverse: "Reverse",
};

export const REVERSE_KIND_LABELS: Record<reverse.Kind, string> = {
  photo: "Foto",
  poster: "Poster",
  collage: "Kolase",
  storyboard: "Storyboard",
  "character-sheet": "Character sheet",
};

export const REPLACE_LABELS: Record<reverse.Replaceable, string> = {
  outfit: "Outfit",
  scene: "Latar",
  text: "Teks",
};

/** Replika, Template gaya, then Instruksi edit (when parts changed). No word meters: D17 exempts Reverse from the 80-word block limit. */
export function reversePanelMeta(panelIndex: number): { title: string; subtitle?: string; blocks: PanelBlock[] } {
  if (panelIndex === 2) return { title: "INSTRUKSI EDIT", subtitle: "untuk Edit di Flow", blocks: [] };
  const title = panelIndex === 0 ? "REPLIKA" : "TEMPLATE GAYA";
  return { title, blocks: [] };
}

/** Derives Flow guide lines for Reverse from the assembled guide and active panels. */
export function reverseGuideItems(
  items: string[] | undefined,
  panels: ReadonlyArray<{ index: number; text: string }>,
): string[] | undefined {
  if (!items?.length) return items;
  const hasEditPanel = panels.some((p) => p.index === 2);
  if (!hasEditPanel) return items;

  const hasPlaceholderIn02 = panels.some((p) => p.index === 1 && /\[[A-Z][A-Z0-9 ]*\]/.test(p.text));
  const hasPlaceholderIn03 = panels.some((p) => p.index === 2 && /\[[A-Z][A-Z0-9 ]*\]/.test(p.text));
  const placeholderTarget = hasPlaceholderIn02 ? "di Template gaya dan Instruksi edit" : "di Instruksi edit";

  const out: string[] = [];
  for (const item of items) {
    if (item.startsWith("Setiap prompt berdiri sendiri")) {
      out.push(
        "Replika dan Template gaya berdiri sendiri; tidak perlu melampirkan gambar.",
        "Instruksi edit: buka gambar asli di Flow, tekan Edit, lalu tempel.",
      );
    } else if (hasPlaceholderIn03 && item.includes("di Template gaya")) {
      out.push(item.replace("di Template gaya", placeholderTarget));
    } else {
      out.push(item);
    }
  }
  return out;
}

export const PRESET_LABELS: Record<composer.Preset, string> = {
  matching: "Matching",
  outfit: "Ganti Outfit",
  background: "Ganti Background",
  pose: "Ganti Pose",
};

export const STYLE_LABELS: Record<Style, string> = {
  "raw-mobile": "Raw mobile",
  "studio-clean": "Studio bersih",
  cinematic: "Sinematik",
  editorial: "Editorial",
};

export const SHEET_LABELS: Record<character.SheetVariant, string> = {
  "4-panel": "4 panel",
  "3-panel": "3 panel",
  "2-panel": "2 panel",
  "photo-style": "Gaya foto",
};

export const MOTION_SPEED_LABELS: Record<motion.MotionSpeed, string> = {
  normal: "Normal",
  "slow-motion": "Slow motion",
  "fast-paced": "Cepat",
};

export const COMPOSER_SLOT_LABELS: { key: keyof composer.Mapping; label: string }[] = [
  { key: "identity", label: "Identitas" },
  { key: "outfit", label: "Outfit" },
  { key: "pose", label: "Pose" },
  { key: "background", label: "Background" },
  { key: "light", label: "Cahaya & grade" },
];

export function statusLabel(status: JobStatus, refused?: boolean): string {
  if (status === "running") return "Berjalan";
  if (status === "cancelled") return "Dibatalkan";
  if (refused) return "Ditolak";
  if (status === "done") return "Selesai";
  return "Gagal";
}

export function jobMenuSubtitle(job: Job): string {
  if (job.input.menu === "composer") return PRESET_LABELS[job.input.preset];
  if (job.input.menu === "character") return SHEET_LABELS[job.input.options.sheetVariant ?? "4-panel"];
  if (job.input.menu === "reverse") {
    const kind = (job.analysis as reverse.Analysis | undefined)?.kind;
    return kind ? REVERSE_KIND_LABELS[kind] : "Gaya";
  }
  return MOTION_SPEED_LABELS[job.input.options.motionSpeed ?? "normal"];
}

export function formatJobTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const startOfDate = new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
  const dayDiff = Math.round((startOfToday - startOfDate) / 86_400_000);
  const time = clockTime(iso);

  if (dayDiff === 0) return `Hari ini, ${time}`;
  if (dayDiff === 1) return `Kemarin, ${time}`;
  const dayMonth = date.toLocaleDateString("id-ID", {
    day: "numeric",
    month: "short",
    ...(date.getFullYear() !== now.getFullYear() ? { year: "numeric" } : {}),
  });
  return `${dayMonth}, ${time}`;
}

export function jobAttachments(job: Job): PanelAttachment[] {
  const list = baseAttachments(job);
  // Motion's result only lists image attachments; the reference video is always
  // attached second in Flow, so show it in the panel and strip too.
  if (job.input.menu === "motion" && !list.some((a) => a.label === "@video_1")) {
    const video = job.uploads.find((u) => u.id === (job.input as { videoUploadId: string }).videoUploadId);
    list.push({ order: list.length + 1, label: "@video_1", kind: "video", ...(video ? { url: video.url, name: video.name } : {}) });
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
      if (job.input.menu === "composer") {
        const id = job.input.images.find((i) => i.label === a.label)?.uploadId;
        if (id) upload = uploadById.get(id);
      } else if (job.input.menu === "character") {
        upload = uploadById.get(job.input.uploadId);
      } else if (job.input.menu === "motion") {
        upload = uploadById.get(job.input.photoUploadId);
      }
      const name = a.name ?? upload?.name;
      return {
        order: a.order,
        label: a.label,
        ...(upload?.url ? { url: upload.url } : {}),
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
        ...(upload?.url ? { url: upload.url } : {}),
        ...(upload?.name ? { name: upload.name } : {}),
      };
    });
  }

  if (job.input.menu === "character") {
    const upload = uploadById.get(job.input.uploadId);
    return upload
      ? [{ order: 1, label: "@image_1", url: upload.url, name: upload.name }]
      : [];
  }

  const photo = uploadById.get(job.input.photoUploadId);
  const video = uploadById.get(job.input.videoUploadId);
  return [
    { order: 1, label: "@image_1", ...(photo ? { url: photo.url, name: photo.name } : {}) },
    { order: 2, label: "@video_1", kind: "video" as const, ...(video ? { url: video.url, name: video.name } : {}) },
  ];
}

const CHARACTER_PANELS = [
  { title: "BASE", blocks: [["Subjek", "Subject"], ["Pose", "Pose"], ["Pakaian", "Clothing"], ["Latar", "Environment"]] },
  { title: "SHEET", blocks: [["Layout", "Layout"], ["Subjek", "Subject"], ["Pakaian", "Clothing"]] },
] as const;

/** Base and Sheet blocks, read from the `[Field: …]` lines of the panel text. */
export function characterPanelMeta(job: Job, panelIndex: number): { title?: string; blocks: PanelBlock[] } {
  const layout = CHARACTER_PANELS[panelIndex];
  const panel = job.panels[panelIndex];
  if (!layout || !panel) return { blocks: [] };
  const neutralSheet = panelIndex === 1 && job.input.menu === "character" && !!job.input.options.sheetAsIdentityAnchor;
  return {
    title: layout.title,
    blocks: layout.blocks.map(([name, field]) => ({
      name,
      text: panel.text.match(new RegExp(`^\\[${field}: (.*)\\]$`, "m"))?.[1],
      // The neutral anchor outfit is fixed text, and a hand edit is not the trimmed line.
      assembled: !panel.edited && !(neutralSheet && field === "Clothing"),
    })),
  };
}

export function jobPanelMeta(
  job: Job,
  panelIndex: number,
): { title?: string; subtitle?: string; camera?: string; blocks: PanelBlock[] } {
  if (job.input.menu === "composer") {
    const analysis = job.analysis as composer.Analysis | undefined;
    const variant = analysis?.variants?.[panelIndex];
    return {
      ...(variant?.camera ? { camera: variant.camera } : {}),
      blocks: [
        { name: "Identitas", text: job.input.savedIdentity ?? analysis?.identity?.identityString },
        { name: "Pose", text: variant ? `${variant.poseLead} ${variant.poseDetail}` : undefined },
        { name: "Outfit", text: analysis?.outfit?.join(", ") },
      ],
    };
  }

  if (job.input.menu === "character") return characterPanelMeta(job, panelIndex);
  if (job.input.menu === "reverse") return reversePanelMeta(panelIndex);

  const analysis = job.analysis as motion.Analysis | undefined;
  return {
    title: job.panels.length > 1 ? `MOTION ${panelIndex + 1}` : "MOTION",
    ...(analysis?.camera ? { camera: analysis.camera } : {}),
    blocks: [
      { name: "Identitas", text: analysis?.identity },
      { name: "Gerak", text: analysis?.motion },
      { name: "Outfit", text: analysis?.outfit },
    ],
  };
}

export function jobInputChips(job: Job): string[] {
  if (job.input.menu === "composer") {
    const chips = [
      `Preset: ${PRESET_LABELS[job.input.preset]}`,
      `${job.input.variants ?? 1} varian`,
      `Gaya: ${STYLE_LABELS[job.input.style ?? "raw-mobile"]}`,
    ];
    if (job.input.savedCharacterId) chips.push("Identitas: Karakter tersimpan");
    return chips;
  }

  if (job.input.menu === "character") {
    const opts = job.input.options;
    const chips = [
      `Sheet: ${SHEET_LABELS[opts.sheetVariant ?? "4-panel"]}`,
      `Gaya: ${STYLE_LABELS[opts.style ?? "raw-mobile"]}`,
      `Intensitas: ${opts.intensity ?? 2}`,
    ];
    if (opts.sheetAsIdentityAnchor) chips.push("Anchor identitas (outfit netral)");
    if (opts.applyFilterSwaps) chips.push("Filter kata Flow");
    return chips;
  }

  if (job.input.menu === "reverse") {
    const opts = job.input.options;
    const customCount = Object.keys(opts.parts ?? {}).length;
    const chips: string[] = [];
    if (customCount > 0) {
      chips.push(`${customCount} bagian diubah`);
    } else if (opts.replace) {
      chips.push(`Diganti: subjek${opts.replace.map((r) => `, ${REPLACE_LABELS[r].toLowerCase()}`).join("")}`);
    } else {
      chips.push("Bagian: default");
    }
    if (job.input.savedCharacterId) chips.push("Subjek: Karakter tersimpan");
    if (opts.ownBrand) chips.push("Merek milik saya");
    if (opts.agentNotes?.trim()) chips.push(`Arahan agent: ${opts.agentNotes.trim()}`);
    return chips;
  }

  const opts = job.input.options;
  const chips = [
    `Kecepatan: ${MOTION_SPEED_LABELS[opts.motionSpeed ?? "normal"]}`,
    `Gaya: ${STYLE_LABELS[opts.style ?? "raw-mobile"]}`,
    `${opts.variants ?? 1} varian`,
  ];
  if (opts.scene?.mode === "new-scene") chips.push(`Latar baru: ${opts.scene.description}`);
  return chips;
}
