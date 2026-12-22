import { describe, expect, it } from "vitest";
import { accountErrorText, describeGate } from "./account-status";

describe("describeGate", () => {
  it("words every gate state in both languages", () => {
    const trialEndsAt = "2027-01-08T00:00:00Z";
    const expiresAt = "2027-02-01T00:00:00Z";
    expect(describeGate({ state: "trial", trialEndsAt, expiresAt }, "en").label).toBe("Trial");
    expect(describeGate({ state: "read_only", trialEndsAt, expiresAt }, "id")).toMatchObject({ label: "Baca saja", tone: "error" });
    expect(describeGate({ state: "read_only", trialEndsAt, expiresAt }, "en").detail).toContain("new jobs and Generate are locked");
    expect(describeGate({ state: "purchased", expiresAt }, "en").label).toBe("Purchased");
    expect(describeGate({ state: "signed_out" }, "id").label).toBe("Belum masuk");
  });

  it("explains the release limit", () => {
    expect(accountErrorText("release_limit", "en")).toContain("3 per 30 days");
  });
});
