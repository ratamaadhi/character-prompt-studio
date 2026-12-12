import { describe, expect, it } from "vitest";
import { uploadRefReason } from "./upload-ref-reason";

describe("uploadRefReason", () => {
  it("prefers the first job, then the first character, and allows unreferenced media", () => {
    const jobs = [{ id: "j", number: 12 }];
    const characters = [{ id: "c", name: "Nala" }];
    expect(uploadRefReason({ jobs, characters })).toBe("Dipakai di JOB 012");
    expect(uploadRefReason({ jobs: [], characters })).toBe("Dipakai oleh Karakter Tersimpan Nala");
    expect(uploadRefReason({ jobs: [], characters: [] })).toBeNull();
  });
});
