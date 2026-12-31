import { stat } from "node:fs/promises";
import * as z from "zod";
import type { ReverseContentEdits } from "./contract.ts";
import { filterAndSortGalleryItems } from "../lib/gallery.ts";
import { PREVIEW_SIDE, silentFileName, THUMBNAIL_SIDE } from "../lib/media-url.ts";
import type { MediaFile } from "./media-response.server.ts";
import { projectJob, projectUpload, runnerSelectionSchema, type McpUploadView } from "./mcp-operations.ts";
import {
  WORKSPACE_MCP_PATHS,
  type MediaVariant,
  archiveJobsInputSchema,
  duplicateJobInputSchema,
  editPanelTextInputSchema,
  getJobAnalysisInputSchema,
  getMediaItemInputSchema,
  getReverseContentInputSchema,
  getSavedCharacterInputSchema,
  getSettingsInputSchema,
  listGalleryInputSchema,
  listJobsInputSchema,
  listRunnersInputSchema,
  listSavedCharactersInputSchema,
  mcpComposerDraftOutputSchema,
  mcpComposerPreviewOutputSchema,
  mcpMediaLookupOutputSchema,
  mediaLookupInputSchema,
  previewComposerAnalysisInputSchema,
  projectGalleryItem,
  projectJobAnalysis,
  projectJobSummary,
  projectReverseContent,
  projectRunnerChoice,
  projectSavedCharacter,
  projectSettingsOverview,
  projectVisionStatus,
  redactSensitiveText,
  redactValue,
  regenerateComposerDraftInputSchema,
  regenerateJobSlotInputSchema,
  renameJobInputSchema,
  renameSavedCharacterInputSchema,
  saveCharacterInputSchema,
  setReverseContentInputSchema,
  setMediaGroupsInputSchema,
  trashMediaInputSchema,
  updateJobAnalysisInputSchema,
} from "./mcp-workspace-tools.ts";
import { checkFfmpeg, type Service } from "./service.server.ts";
import { isHosted } from "./url-import.server.ts";

export {
  registerWorkspaceTools,
  WORKSPACE_MCP_PATHS,
  type WorkspaceMcpCall,
  type WorkspaceMediaHandler,
  type WorkspaceMediaInput,
} from "./mcp-workspace-tools.ts";

function formatZodIssues(error: z.ZodError): string {
  const details = error.issues
    .slice(0, 3)
    .map((issue) => {
      const path = issue.path.length ? `${issue.path.join(".")}: ` : "";
      return `${path}${redactSensitiveText(issue.message)}`;
    })
    .join("; ");
  return details || "Data permintaan tidak valid.";
}

function parseInput<T extends z.ZodType>(schema: T, data: unknown): z.infer<T> {
  const parsed = schema.safeParse(data);
  if (!parsed.success) {
    throw new Error(formatZodIssues(parsed.error));
  }
  return parsed.data;
}

function previewFileName(originalName: string): string {
  const dot = originalName.lastIndexOf(".");
  const stem = dot > 0 ? originalName.slice(0, dot) : originalName;
  return `${stem}-preview.webp`;
}

/**
 * Mencari berkas media internal (original, preview WebP, atau video tanpa suara) untuk dilayani oleh handler biner terautentikasi.
 * Mengembalikan path internal hanya bagi pemanggil server, tidak pernah dikembalikan langsung oleh handleWorkspaceMcp.
 */
export async function resolveWorkspaceMediaFile(
  studio: Service,
  data: unknown,
): Promise<{
  file: MediaFile;
  upload: McpUploadView;
  variant: MediaVariant;
  fileName: string;
}> {
  const { uploadId, variant = "original" } = parseInput(mediaLookupInputSchema, data);
  const stored = studio.db.upload(uploadId);
  const file = variant === "preview" ? stored.view.kind === "video"
    ? await studio.media(uploadId, THUMBNAIL_SIDE)
    : await studio.preview(uploadId, PREVIEW_SIDE)
    : variant === "silent" ? await studio.silentVideo(uploadId)
    : await studio.media(uploadId);
  const { name } = stored.view;
  return {
    file,
    upload: projectUpload(stored.view),
    variant,
    fileName: variant === "preview" ? previewFileName(name) : variant === "silent" ? silentFileName(name) : name,
  };
}

/**
 * Menjalankan operasi MCP tahap 3 pada ruang kerja Prompt Studio melalui Service dan Store bersama.
 * Semua hasil telah diproyeksikan aman tanpa kredensial atau path berkas mentah.
 */
export async function handleWorkspaceMcp(studio: Service, path: string, data: unknown): Promise<unknown> {
  try {
    switch (path) {
      case WORKSPACE_MCP_PATHS.jobAnalysis: {
        const { jobId } = parseInput(getJobAnalysisInputSchema, data);
        const job = studio.db.job(jobId);
        return projectJobAnalysis(job);
      }

      case WORKSPACE_MCP_PATHS.jobPanel: {
        const { jobId, index, text } = parseInput(editPanelTextInputSchema, data);
        return projectJob(studio.panel(jobId, index, text), studio.db.appLocale());
      }

      case WORKSPACE_MCP_PATHS.jobUpdateAnalysis: {
        const { jobId, analysis, ratios } = parseInput(updateJobAnalysisInputSchema, data);
        return projectJob(await studio.update(jobId, analysis, undefined, ratios), studio.db.appLocale());
      }

      case WORKSPACE_MCP_PATHS.jobRegenerateSlot: {
        const { jobId, slot } = parseInput(regenerateJobSlotInputSchema, data);
        return projectJob(await studio.regenerate(jobId, slot), studio.db.appLocale());
      }

      case WORKSPACE_MCP_PATHS.composerPreview: {
        const { jobId, analysis, ratio } = parseInput(previewComposerAnalysisInputSchema, data);
        const preview = await studio.composerPreview(jobId, analysis, ratio);
        return mcpComposerPreviewOutputSchema.parse(redactValue(preview));
      }

      case WORKSPACE_MCP_PATHS.composerRegenerateDraft: {
        const { jobId, slot, analysis } = parseInput(regenerateComposerDraftInputSchema, data);
        const merged = await studio.composerDraftRegenerate(jobId, slot, analysis);
        return mcpComposerDraftOutputSchema.parse({ analysis: redactValue(merged) });
      }

      case WORKSPACE_MCP_PATHS.reverseContent: {
        const { jobId } = parseInput(getReverseContentInputSchema, data);
        return projectReverseContent(await studio.reverseContent(jobId));
      }

      case WORKSPACE_MCP_PATHS.setReverseContent: {
        const { jobId, content } = parseInput(setReverseContentInputSchema, data);
        return projectJob(await studio.setReverseContent(jobId, content as ReverseContentEdits), studio.db.appLocale());
      }

      case WORKSPACE_MCP_PATHS.jobsList: {
        const { archived, menu, status, query, limit = 50 } = parseInput(listJobsInputSchema, data);
        const term = query?.trim().toLowerCase() ?? "";
        const filtered = studio.list().filter((job) => {
          if (archived !== undefined && Boolean(job.archived) !== archived) return false;
          if (menu !== undefined && job.menu !== menu) return false;
          if (status !== undefined && job.status !== status) return false;
          if (term) {
            const haystack = `${job.name ?? ""} job ${String(job.number).padStart(3, "0")} ${job.number} ${job.runnerLabel} ${job.firstPromptExcerpt ?? ""}`.toLowerCase();
            if (!haystack.includes(term)) return false;
          }
          return true;
        });
        return {
          total: filtered.length,
          items: filtered.slice(0, limit).map(projectJobSummary),
        };
      }

      case WORKSPACE_MCP_PATHS.jobRename: {
        const { jobId, name } = parseInput(renameJobInputSchema, data);
        const saved = studio.renameJob(jobId, name);
        return { jobId, name: saved === null ? null : redactSensitiveText(saved) };
      }

      case WORKSPACE_MCP_PATHS.jobsArchive: {
        const { jobIds, archived } = parseInput(archiveJobsInputSchema, data);
        const changedIds = studio.setArchived(jobIds, archived);
        return { changedIds, archived };
      }

      case WORKSPACE_MCP_PATHS.jobDuplicate: {
        const { jobId, requestId } = parseInput(duplicateJobInputSchema, data);
        const source = studio.db.job(jobId);
        const runner = {
          runnerId: source.runner.runnerId,
          ...(source.runner.connectionId !== undefined ? { connectionId: source.runner.connectionId } : {}),
          ...(source.runner.accountId !== undefined ? { accountId: source.runner.accountId } : {}),
          ...(source.runner.model !== undefined ? { model: source.runner.model } : {}),
        };
        return studio.launch({ runner, input: source.input }, requestId);
      }

      case WORKSPACE_MCP_PATHS.galleryList: {
        const { trashed = false, query = "", kind = "all", group = "all", sort = "lastUsed" } = parseInput(
          listGalleryInputSchema,
          data,
        );
        const items = filterAndSortGalleryItems(studio.listGallery(trashed), { query, kind, group, sort });
        return {
          trashed,
          total: items.length,
          items: items.map(projectGalleryItem),
        };
      }

      case WORKSPACE_MCP_PATHS.galleryItem: {
        const { uploadId } = parseInput(getMediaItemInputSchema, data);
        const stored = studio.db.upload(uploadId);
        const usedBy = studio.uploadReferences().get(uploadId) ?? { jobs: [], characters: [] };
        let originJob: { id: string; number: number; menu: "character" | "composer" | "motion" | "reverse" } | undefined;
        if (stored.view.origin?.kind === "generated") {
          try {
            const job = studio.db.job(stored.view.origin.jobId);
            originJob = { id: job.id, number: job.number, menu: job.menu };
          } catch {
            originJob = undefined;
          }
        }
        let fileAvailable = false;
        try {
          await stat(stored.original);
          if (stored.prepared) await stat(stored.prepared.path);
          fileAvailable = true;
        } catch {
          fileAvailable = false;
        }
        const inTrash = Boolean(stored.view.trashedAt);
        return {
          item: projectGalleryItem({
            ...stored.view,
            ...studio.grouping()(stored),
            usedBy,
            ...(originJob ? { originJob } : {}),
          }),
          inTrash,
          availableForUse: !inTrash && fileAvailable,
        };
      }

      case WORKSPACE_MCP_PATHS.galleryTrash: {
        const { uploadIds, trashed } = parseInput(trashMediaInputSchema, data);
        const changedIds = studio.setUploadsTrashed(uploadIds, trashed);
        return { changedIds, trashed };
      }

      case WORKSPACE_MCP_PATHS.galleryGroups: {
        const { uploadIds, groups } = parseInput(setMediaGroupsInputSchema, data);
        return { changedIds: studio.setUploadGroups(uploadIds, { set: groups }) };
      }

      case WORKSPACE_MCP_PATHS.charactersList: {
        const { query } = parseInput(listSavedCharactersInputSchema, data);
        const term = query?.trim().toLowerCase() ?? "";
        const characters = studio.db.characters().filter((character) => {
          if (!term) return true;
          return `${character.name} ${character.identity}`.toLowerCase().includes(term);
        });
        return {
          items: characters.map(projectSavedCharacter),
        };
      }

      case WORKSPACE_MCP_PATHS.characterGet: {
        const { characterId } = parseInput(getSavedCharacterInputSchema, data);
        return projectSavedCharacter(studio.db.character(characterId));
      }

      case WORKSPACE_MCP_PATHS.characterSave: {
        const { jobId, name } = parseInput(saveCharacterInputSchema, data);
        return projectSavedCharacter(await studio.saveCharacter(jobId, name));
      }

      case WORKSPACE_MCP_PATHS.characterRename: {
        const { characterId, name } = parseInput(renameSavedCharacterInputSchema, data);
        const character = studio.db.character(characterId);
        const clean = name.trim();
        if (!clean) throw new Error("Nama wajib diisi.");
        character.name = clean;
        studio.db.saveCharacter(character);
        return projectSavedCharacter(character);
      }

      case WORKSPACE_MCP_PATHS.runnersList: {
        const { refresh = false } = parseInput(listRunnersInputSchema, data);
        const choices = await studio.choices(refresh);
        return { runners: choices.map(projectRunnerChoice) };
      }

      case WORKSPACE_MCP_PATHS.settingsOverview: {
        const { refresh = false } = parseInput(getSettingsInputSchema, data);
        const hosted = isHosted();
        const [ffmpeg, imagegen, ytdlpRaw] = await Promise.all([
          checkFfmpeg(),
          studio.imagegen.getStatus(refresh),
          hosted ? Promise.resolve(null) : studio.urlImport.status(),
        ]);
        return projectSettingsOverview({
          connections: studio.db.views(),
          ffmpeg,
          imagegen,
          ytdlp: ytdlpRaw ? { hosted: false, ...ytdlpRaw } : { hosted: true, installed: false },
        });
      }

      case WORKSPACE_MCP_PATHS.visionTest: {
        const selection = parseInput(runnerSelectionSchema, data);
        return projectVisionStatus(await studio.vision(selection));
      }

      case WORKSPACE_MCP_PATHS.mediaLookup: {
        const resolved = await resolveWorkspaceMediaFile(studio, data);
        return mcpMediaLookupOutputSchema.parse({
          upload: resolved.upload,
          uploadId: resolved.upload.id,
          variant: resolved.variant,
          fileName: resolved.fileName,
          mimeType: resolved.file.mime,
          size: resolved.file.size,
          ...(resolved.upload.width !== undefined ? { width: resolved.upload.width } : {}),
          ...(resolved.upload.height !== undefined ? { height: resolved.upload.height } : {}),
        });
      }

      default:
        throw new Error(`Operasi workspace MCP tidak dikenal: ${path}`);
    }
  } catch (error) {
    if (error instanceof z.ZodError) {
      throw new Error(`Data tidak valid: ${formatZodIssues(error)}`);
    }
    throw error;
  }
}
