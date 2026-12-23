import { describe, expect, it } from "vitest";
import { affectedJobsText, uploadRefReason } from "./upload-ref-reason";

const job = (number: number, busy = false) => ({ id: `j${number}`, number, ...(busy ? { busy } : {}) });

describe("uploadRefReason", () => {
  it("blocks saved characters first, then jobs working with the media, and allows the rest", () => {
    const characters = [{ id: "c", name: "Nala" }];
    expect(uploadRefReason({ jobs: [job(12, true)], characters })).toBe("Dipakai oleh Karakter Tersimpan Nala");
    expect(uploadRefReason({ jobs: [job(3), job(12, true)], characters: [] })).toBe("Sedang dipakai JOB 012");
    expect(uploadRefReason({ jobs: [job(12)], characters: [] })).toBeNull();
    expect(uploadRefReason({ jobs: [], characters: [] })).toBeNull();
  });
});

describe("affectedJobsText", () => {
  it("names the jobs that lose the media, once each and in order", () => {
    expect(affectedJobsText([{ usedBy: { jobs: [] } }])).toBeNull();
    expect(affectedJobsText([{ usedBy: { jobs: [job(12), job(3)] } }], "en")).toBe("Used in JOB 003, JOB 012. If permanently deleted, it will be marked as deleted there.");
    expect(affectedJobsText([{ usedBy: { jobs: [job(3)] } }, { usedBy: { jobs: [job(3)] } }, { usedBy: { jobs: [] } }], "en")).toBe("2 of them are used in JOB 003 and will be marked as deleted there.");
  });

  it("shortens a long list", () => {
    const jobs = [1, 2, 3, 4, 5, 6, 7].map((n) => job(n));
    expect(affectedJobsText([{ usedBy: { jobs } }], "en")).toContain("JOB 005, and 2 more");
  });
});
