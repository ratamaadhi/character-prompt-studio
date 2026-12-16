import { describe, expect, it } from "vitest";
import { COMPOSER_DRAFT_KEY, parseComposerDraft } from "./composer-draft";
import {
  evictUploadFromDrafts,
  menuTargetDescription,
  menuTargetRoute,
  readCharacterDraft,
  readMotionDraft,
  reconcileMotionDraft,
  readReverseDraft,
  readSlotOccupant,
  writeSlotToDraft,
} from "./menu-draft";
import type { Upload } from "@/server/contract";

function memoryStorage(): Storage {
  const map = new Map<string, string>();
  return {
    get length() { return map.size; },
    clear: () => map.clear(),
    getItem: (k) => map.get(k) ?? null,
    key: (i) => Array.from(map.keys())[i] ?? null,
    removeItem: (k) => { map.delete(k); },
    setItem: (k, v) => { map.set(k, v); },
  };
}

const img1: Upload = { id: "img-1", kind: "image", name: "a.png", url: "/api/media/img-1", width: 800, height: 1000 };
const img2: Upload = { id: "img-2", kind: "image", name: "b.png", url: "/api/media/img-2" };
const vid1: Upload = { id: "vid-1", kind: "video", name: "clip.mp4", url: "/api/media/vid-1", durationSeconds: 6.2 };

describe("menu-draft", () => {
  it("fills and reads character and reverse drafts", () => {
    const storage = memoryStorage();
    expect(readSlotOccupant({ menu: "character", slot: "upload" }, storage)).toBeUndefined();
    writeSlotToDraft({ menu: "character", slot: "upload" }, img1, storage);
    expect(readCharacterDraft(storage)?.id).toBe("img-1");
    expect(readSlotOccupant({ menu: "character", slot: "upload" }, storage)?.name).toBe("a.png");

    writeSlotToDraft({ menu: "reverse", slot: "image" }, img2, storage);
    expect(readReverseDraft(storage)?.id).toBe("img-2");
    expect(readSlotOccupant({ menu: "reverse", slot: "image" }, storage)?.id).toBe("img-2");
  });

  it("preserves the other slot in motion drafts", () => {
    const storage = memoryStorage();
    writeSlotToDraft({ menu: "motion", slot: "photo" }, img1, storage);
    writeSlotToDraft({ menu: "motion", slot: "video" }, vid1, storage);
    expect(readMotionDraft(storage)).toEqual({ photo: img1, video: vid1 });
    expect(readSlotOccupant({ menu: "motion", slot: "photo" }, storage)?.id).toBe("img-1");
    expect(readSlotOccupant({ menu: "motion", slot: "video" }, storage)?.id).toBe("vid-1");
  });

  it("retains only validated motion slots and rejects mismatched kinds", () => {
    const draft = { photo: img1, video: vid1 };
    expect(reconcileMotionDraft(draft, [vid1])).toEqual({ photo: undefined, video: vid1 });
    expect(reconcileMotionDraft(draft, [{ ...vid1, kind: "image" }])).toEqual({ photo: undefined, video: undefined });
  });

  it("updates a single composer slot while keeping existing composer draft settings", () => {
    const storage = memoryStorage();
    writeSlotToDraft({ menu: "composer", slot: 1 }, img1, storage);
    writeSlotToDraft({ menu: "composer", slot: 0 }, img2, storage);
    const parsed = parseComposerDraft(storage.getItem(COMPOSER_DRAFT_KEY));
    expect(parsed?.uploads.map((u) => u?.id ?? null)).toEqual(["img-2", "img-1", null, null]);
    expect(readSlotOccupant({ menu: "composer", slot: 1 }, storage)?.id).toBe("img-1");
  });

  it("rejects incompatible media kinds and exposes routes and descriptions", () => {
    const storage = memoryStorage();
    expect(() => writeSlotToDraft({ menu: "character", slot: "upload" }, vid1, storage)).toThrow();
    expect(() => writeSlotToDraft({ menu: "composer", slot: 0 }, vid1, storage)).toThrow();
    expect(() => writeSlotToDraft({ menu: "motion", slot: "video" }, img1, storage)).toThrow();
    expect(menuTargetRoute({ menu: "composer", slot: 2 })).toBe("/composer");
    expect(menuTargetDescription({ menu: "motion", slot: "video" })).toBe("Motion (Reference video)");
    expect(menuTargetDescription({ menu: "motion", slot: "video" }, "id")).toBe("Motion (Video referensi)");
  });

  it("evicts trashed or deleted upload ids from all menu drafts", () => {
    const storage = memoryStorage();
    writeSlotToDraft({ menu: "character", slot: "upload" }, img1, storage);
    writeSlotToDraft({ menu: "reverse", slot: "image" }, img2, storage);
    writeSlotToDraft({ menu: "motion", slot: "photo" }, img1, storage);
    writeSlotToDraft({ menu: "motion", slot: "video" }, vid1, storage);
    writeSlotToDraft({ menu: "composer", slot: 0 }, img1, storage);
    writeSlotToDraft({ menu: "composer", slot: 1 }, img2, storage);

    evictUploadFromDrafts(["img-1"], storage);
    expect(readCharacterDraft(storage)).toBeUndefined();
    expect(readReverseDraft(storage)?.id).toBe("img-2");
    expect(readMotionDraft(storage)).toEqual({ video: vid1 });
    expect(parseComposerDraft(storage.getItem(COMPOSER_DRAFT_KEY))?.uploads.map((u) => u?.id ?? null)).toEqual([
      null,
      "img-2",
      null,
      null,
    ]);
  });
});
