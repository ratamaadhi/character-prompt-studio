import { describe, expect, it } from "vitest";
import { composerDraftKey, characterDraftKeysAfterSave, COMPOSER_DRAFT_KEY, COMPOSER_CHARACTER_DRAFT_PREFIX, jobDraftKeysAfterSave, COMPOSER_JOB_DRAFT_PREFIX, parseComposerDraft, reconcileComposerUploads, serializeComposerDraft } from "./composer-draft";

const image = { id: "one", kind: "image" as const, name: "one.jpg", url: "/api/media/one" };
const draft = { version: 1 as const, uploads: [image, null, null, null], mapping: { identity: "@image_1" as const }, preset: "matching" as const, notes: "hello", variants: 2 as const, style: "cinematic" as const, ratio: "3:2" as const, savedCharacterId: "c", separateOutfit: true };
describe("Composer draft", () => {
  it("round trips all inputs and replaces stored metadata with verified media", () => {
    const parsed = parseComposerDraft(serializeComposerDraft(draft))!;
    expect(parsed).toEqual(draft);
    expect(reconcileComposerUploads(parsed, [{ ...image, name: "server.jpg" }]).uploads[0]?.name).toBe("server.jpg");
    expect(reconcileComposerUploads(parsed, []).uploads).toEqual([null, null, null, null]);
  });
  it("reads drafts saved before the ratio and outfit photo options", () => {
    const { ratio: _, separateOutfit: __, ...old } = draft;
    expect(parseComposerDraft(JSON.stringify(old))).toMatchObject({ ratio: "9:16", separateOutfit: false });
  });
  it("rejects malformed, incompatible, and invalid drafts", () => {
    expect(parseComposerDraft("{" )).toBeUndefined();
    expect(parseComposerDraft(JSON.stringify({ ...draft, version: 2 }))).toBeUndefined();
    expect(parseComposerDraft(JSON.stringify({ ...draft, mapping: { identity: "@image_5" } }))).toBeUndefined();
  });
});

it("retains the 20 most recent job drafts and moves the current job first", () => {
  const keys = Array.from({ length: 20 }, (_, i) => `${COMPOSER_JOB_DRAFT_PREFIX}${i}`);
  expect(jobDraftKeysAfterSave(keys, "new")).toEqual({ key: `${COMPOSER_JOB_DRAFT_PREFIX}new`, evict: [keys[19]] });
  expect(jobDraftKeysAfterSave(keys, "3").evict).toEqual([]);
});

it("isolates plain and character drafts and bounds character history", () => {
  expect(composerDraftKey()).toBe(COMPOSER_DRAFT_KEY);
  expect(composerDraftKey("a")).not.toBe(composerDraftKey());
  expect(composerDraftKey("a")).not.toBe(composerDraftKey("b"));
  const keys = Array.from({ length: 20 }, (_, i) => `${COMPOSER_CHARACTER_DRAFT_PREFIX}${i}`);
  expect(characterDraftKeysAfterSave(keys, "new").evict).toEqual([keys[19]]);
  expect(characterDraftKeysAfterSave(keys, "3").evict).toEqual([]);
});
