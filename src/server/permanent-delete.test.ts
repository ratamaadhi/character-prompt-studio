import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import sharp from "sharp";
import type { Generation, Upload } from "./contract.ts";
import { Service } from "./service.server.ts";
import { Store } from "./store.server.ts";

let dir: string;
let db: Store;
let studio: Service;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "permanent-delete-"));
  db = new Store(dir);
  studio = new Service(db);
});
afterEach(() => {
  db.db.close();
  rmSync(dir, { recursive: true, force: true });
});

const image = async (color: string) => studio.ingest(await sharp({ create: { width: 16, height: 16, channels: 3, background: color } }).png().toBuffer(), `${color}.png`);

function job(id: string, input: Upload) {
  return db.createJob({
    id, menu: "character", status: "done", createdAt: "2026-12-23T00:00:00.000Z", runner: { runnerId: "codex", label: "Codex" },
    input: { menu: "character", uploadId: input.id, options: {} }, uploads: [input], panels: [{ index: 0, text: "prompt", edited: false }], rawEdited: false,
  });
}

function generation(jobId: string, id: string, status: Generation["status"], uploadId?: string) {
  db.saveGeneration({ id, jobId, panelIndex: 0, status, ratio: "auto", createdAt: "2026-12-23T00:00:00.000Z", sent: { prompt: "p", attachments: [] }, ...(uploadId ? { uploadId } : {}) });
}

async function deleteMedia(upload: Upload) {
  studio.setUploadsTrashed([upload.id], true);
  return await studio.deleteUploads([upload.id]);
}

describe("deleting media for good (D32)", () => {
  it("leaves a marker while a job still uses the media, hidden from Galeri and Sampah", async () => {
    const photo = await image("red");
    job("a", photo);
    expect(await deleteMedia(photo)).toEqual({ deleted: [photo.id], rejected: [] });

    expect(existsSync(join(dir, "media", photo.id))).toBe(false);
    expect(studio.listGallery(false)).toEqual([]);
    expect(studio.listGallery(true)).toEqual([]);
    expect(db.job("a").uploads[0]?.deletedAt).toBeTruthy();
    expect(db.job("a").input).toMatchObject({ uploadId: photo.id });
    expect(studio.list()[0]?.thumbnails).toEqual([{ url: photo.url, deleted: true }]);
  });

  it("refuses to start or save a character from deleted media, but still edits text", async () => {
    const photo = await image("red");
    const { runner, input } = job("a", photo);
    await deleteMedia(photo);
    expect(() => studio.start({ runner, input })).toThrow("Media @image_1 was deleted.");
    await expect(studio.saveCharacter("a", "Nala")).rejects.toThrow("Media @image_1 was deleted.");
    expect(studio.panel("a", 0, "edited").panels[0]?.text).toBe("edited");
    expect(db.jobs()).toHaveLength(1);
  });

  it("brings the media back under the same id when the same file is uploaded again", async () => {
    const photo = await image("red");
    job("a", photo);
    await deleteMedia(photo);
    const again = await image("red");
    expect(again.id).toBe(photo.id);
    expect(again.deletedAt).toBeUndefined();
    expect(existsSync(join(dir, "media", photo.id))).toBe(true);
    expect(db.job("a").uploads[0]?.deletedAt).toBeUndefined();
    expect(studio.listGallery(false).map((item) => item.id)).toEqual([photo.id]);
  });

  it("drops the marker with the last job that used the media", async () => {
    const photo = await image("red");
    job("a", photo);
    job("b", photo);
    await deleteMedia(photo);
    studio.setArchived(["a", "b"], true);
    studio.deleteJobs(["a"]);
    expect(db.upload(photo.id).view.deletedAt).toBeTruthy();
    studio.deleteJobs(["b"]);
    expect(db.uploads()).toEqual([]);
  });

  it("keeps media that a job is generating with", async () => {
    const photo = await image("red");
    job("a", photo);
    generation("a", "g", "running");
    expect(await deleteMedia(photo)).toEqual({ deleted: [], rejected: [{ id: photo.id, reason: "In use by JOB 001" }] });
    expect(existsSync(join(dir, "media", photo.id))).toBe(true);
  });
});

describe("deleting archived jobs for good (D32)", () => {
  it("removes the job, moves its generated images to Sampah, and keeps the media it used", async () => {
    const photo = await image("red");
    const result = await image("blue");
    job("a", photo);
    generation("a", "g", "done", result.id);
    studio.setArchived(["a"], true);
    expect(studio.list()[0]).toMatchObject({ generationCount: 1, galleryGenerationCount: 1 });

    expect(studio.deleteJobs(["a"])).toEqual({ deleted: ["a"], rejected: [], trashedUploadIds: [result.id] });
    expect(studio.list()).toEqual([]);
    expect(db.generations()).toEqual([]);
    expect(studio.listGallery(false).map((item) => item.id)).toEqual([photo.id]);
    expect(studio.listGallery(true).map((item) => item.id)).toEqual([result.id]);
  });

  it("rejects jobs outside Arsip or still generating, and deletes the others", async () => {
    const photo = await image("red");
    for (const id of ["active", "busy", "idle"]) job(id, photo);
    generation("busy", "g", "queued");
    db.db.prepare("INSERT INTO archived VALUES ('busy','2026-12-23')").run();
    studio.setArchived(["idle"], true);
    const { deleted, rejected } = studio.deleteJobs(["active", "busy", "idle"]);
    expect(deleted).toEqual(["idle"]);
    expect(rejected).toEqual([
      { id: "active", reason: "Move this job to Archive before deleting it." },
      { id: "busy", reason: "This job is still processing or generating an image." },
    ]);
  });

  it("never reuses a deleted job's number", async () => {
    const photo = await image("red");
    job("a", photo);
    studio.setArchived(["a"], true);
    studio.deleteJobs(["a"]);
    expect(job("b", photo).number).toBe(2);
  });
});
