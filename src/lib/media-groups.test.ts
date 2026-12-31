import { describe, expect, it } from "vitest";
import { STEP_PANELS } from "../core/prompt/composer";
import type { Generation, Job } from "../server/contract";
import { automaticGroups } from "./media-groups";

type Roles = Parameters<typeof automaticGroups>[0][number];
const composer = (mapping: Extract<Job["input"], { menu: "composer" }>["mapping"], stepPhotos?: Job["stepPhotos"]): Roles => ({
  id: "job",
  menu: "composer",
  stepPhotos,
  input: { menu: "composer", preset: "matching", mapping, images: [{ label: "@image_1", uploadId: "a" }, { label: "@image_2", uploadId: "b" }] },
});
const groupsOf = (jobs: Roles[], generations: Pick<Generation, "jobId" | "panelIndex" | "uploadId">[] = []) =>
  Object.fromEntries([...automaticGroups(jobs, generations as Generation[], [])].map(([id, groups]) => [id, [...groups]]));

describe("automaticGroups", () => {
  it("gives an image every role it plays, but an identity only its identity", () => {
    expect(groupsOf([composer({ identity: "@image_1", outfit: "@image_2", pose: "@image_2" })])).toEqual({ a: ["identity"], b: ["outfit", "pose"] });
    expect(groupsOf([composer({ identity: "@image_1", outfit: "@image_2", pose: "@image_1" })])).toEqual({ a: ["identity"], b: ["outfit"] });
  });

  it("groups step photos, picked or generated, and leaves final composites out", () => {
    const job = composer({ identity: "@image_1" }, { pose: { uploadId: "picked", chosenAt: "2026-12-31" } });
    const made = (panelIndex: number, uploadId: string) => ({ jobId: "job", panelIndex, uploadId });
    expect(groupsOf([job], [made(STEP_PANELS.outfit, "outfit"), made(0, "final")])).toEqual({ a: ["identity"], outfit: ["outfit"], picked: ["pose"] });
  });

  it("treats a Character job's input and results as identity", () => {
    const job: Roles = { id: "job", menu: "character", input: { menu: "character", uploadId: "photo", options: {} as never } };
    expect(groupsOf([job], [{ jobId: "job", panelIndex: 1, uploadId: "sheet" }])).toEqual({ photo: ["identity"], sheet: ["identity"] });
  });
});
