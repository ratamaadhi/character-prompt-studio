import { describe, expect, it } from "vitest";
import { accountErrorText, describeGate, gateNotice, planNote } from "./account-status";

describe("describeGate", () => {
  it("words every gate state in both languages", () => {
    const trialEndsAt = "2027-01-08T00:00:00Z";
    const expiresAt = "2027-02-01T00:00:00Z";
    expect(describeGate({ state: "trial", trialEndsAt, expiresAt }, "en").label).toBe("Trial");
    const readOnly = { state: "read_only", endedAt: trialEndsAt, lapsed: "trial", expiresAt } as const;
    expect(describeGate(readOnly, "id")).toMatchObject({ label: "Baca saja", tone: "error" });
    expect(describeGate(readOnly, "en").detail).toContain("new jobs and Generate are locked");
    expect(describeGate({ ...readOnly, lapsed: "subscription" }, "id").detail).toContain("Perpanjang");
    expect(describeGate({ state: "purchased", subscription: null, expiresAt }, "en").label).toBe("Purchased");
    const subscription = { term: "yearly", endsAt: trialEndsAt, graceEndsAt: expiresAt } as const;
    expect(describeGate({ state: "purchased", subscription, expiresAt }, "id").detail).toContain("(paket Tahunan)");
    expect(describeGate({ state: "subscribed", ...subscription, remind: false, expiresAt }, "id").detail).toContain("Langganan sampai");
    expect(describeGate({ state: "grace", ...subscription, expiresAt }, "en").label).toBe("Grace period");
    expect(describeGate({ state: "not_started", pending: false, expiresAt }, "id").detail).toContain("pertama yang berhasil");
    expect(describeGate({ state: "not_started", pending: true, expiresAt }, "en").detail).toContain("not recorded");
    expect(describeGate({ state: "signed_out" }, "id").label).toBe("Belum masuk");
  });

  it("raises a notice only for what needs attention", () => {
    const at = "2027-01-08T00:00:00Z";
    const subscription = { term: "monthly", endsAt: at, graceEndsAt: at, expiresAt: at } as const;
    expect(gateNotice({ state: "trial", trialEndsAt: at, expiresAt: at }, "en")).toBeNull();
    expect(gateNotice({ state: "purchased", subscription: null, expiresAt: at }, "en")).toBeNull();
    expect(gateNotice({ state: "subscribed", ...subscription, remind: false }, "en")).toBeNull();
    expect(gateNotice({ state: "subscribed", ...subscription, remind: true }, "en")?.title).toContain("Subscribed until");
    expect(gateNotice({ state: "grace", ...subscription }, "id")?.body).toContain("Perpanjang sekarang");
    expect(gateNotice({ state: "read_only", endedAt: at, lapsed: "subscription", expiresAt: at }, "id")?.title).toBe("Langganan sudah habis.");
    expect(gateNotice({ state: "not_started", pending: false, expiresAt: at }, "id")?.body).toContain("hasil pertama");
  });

  it("works the yearly saving out from the two prices", () => {
    expect(planNote("yearly", 80_000, 8_000, "id")).toBe("Hemat Rp16.000, setara Rp6.667 per bulan");
    expect(planNote("yearly", 80_000, null, "id")).toBe("Setara Rp6.667 per bulan");
  });

  it("explains the release limit", () => {
    expect(accountErrorText("release_limit", "en")).toContain("3 per 30 days");
  });
});
