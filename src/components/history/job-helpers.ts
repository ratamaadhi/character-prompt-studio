import type * as character from "@/core/prompt/character";
import type * as composer from "@/core/prompt/composer";
import type * as motion from "@/core/prompt/motion";
import type { Style } from "@/core/prompt/shared";
import type { PanelAttachment, PanelBlock } from "@/components/workspace/prompt-panel";
import type { Job, JobStatus, Menu } from "@/server/contract";
import { clockTime } from "@/lib/use-job";

export const MENU_LABELS: Record<Menu, string> = {
  character: "Karakter",
  composer: "Composer",
  motion: "Motion",
};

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
      } else {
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

export function jobPanelMeta(
  job: Job,
  panelIndex: number,
): { title?: string; camera?: string; blocks: PanelBlock[] } {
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

  if (job.input.menu === "character") {
    const analysis = job.analysis as character.Analysis | undefined;
    const panelText = job.panels[panelIndex]?.text ?? "";
    const extractBracket = (field: string) =>
      panelText.match(new RegExp(`^\\[${field}: ([^\\n]*)\\]`, "m"))?.[1];

    const fallbackSubject =
      analysis?.species === "human" && analysis.human
        ? [
            analysis.human.age,
            analysis.human.ethnicityLook,
            analysis.human.descriptor,
            analysis.human.skinTone,
            analysis.human.build,
            analysis.human.hair,
            analysis.human.face,
            analysis.human.makeup,
            analysis.human.skinTexture,
          ]
            .filter(Boolean)
            .join(", ")
        : analysis?.species === "animal" && analysis.animal
          ? [
              analysis.animal.breed,
              analysis.animal.coat,
              analysis.animal.skull,
              analysis.animal.ears,
              analysis.animal.eyes,
              analysis.animal.build,
            ]
              .filter(Boolean)
              .join(", ")
          : undefined;
    const fallbackClothing = analysis ? [analysis.clothing, analysis.wornItems].filter(Boolean).join(", ") : undefined;
    const fallbackPose = analysis ? [analysis.pose, analysis.heldItem].filter(Boolean).join(", ") : undefined;

    const subjectText = extractBracket("Subject") ?? fallbackSubject;
    const clothingText = extractBracket("Clothing") ?? fallbackClothing;
    const poseText = extractBracket("Pose") ?? fallbackPose;
    const environmentText = extractBracket("Environment") ?? analysis?.environment;
    const layoutText = extractBracket("Layout");

    const isBase = panelIndex === 0;
    return {
      title: isBase ? "BASE" : "SHEET",
      blocks: isBase
        ? [
            { name: "Subjek", text: subjectText },
            { name: "Pose", text: poseText },
            { name: "Pakaian", text: clothingText },
            { name: "Latar", text: environmentText },
          ]
        : [
            ...(layoutText ? [{ name: "Layout", text: layoutText }] : []),
            { name: "Subjek", text: subjectText },
            { name: "Pakaian", text: clothingText },
          ],
    };
  }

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

  const opts = job.input.options;
  const chips = [
    `Kecepatan: ${MOTION_SPEED_LABELS[opts.motionSpeed ?? "normal"]}`,
    `Gaya: ${STYLE_LABELS[opts.style ?? "raw-mobile"]}`,
    `${opts.variants ?? 1} varian`,
  ];
  if (opts.scene?.mode === "new-scene") chips.push(`Latar baru: ${opts.scene.description}`);
  return chips;
}
