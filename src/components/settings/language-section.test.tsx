// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import type { Locale } from "@/core/locale";
import { LanguageSection } from "./language-section";

const mockLocaleState: {
  locale: Locale;
  setLocale: (next: Locale) => Promise<void>;
} = {
  locale: "en",
  setLocale: async () => {},
};

vi.mock("@/lib/locale", () => ({
  useLocale: () => ({
    locale: mockLocaleState.locale,
    intlLocale: mockLocaleState.locale === "id" ? "id-ID" : "en-US",
    t: (id: string, en: string) => (mockLocaleState.locale === "id" ? id : en),
    setLocale: mockLocaleState.setLocale,
  }),
}));

beforeAll(() => {
  if (!Element.prototype.hasPointerCapture) {
    Element.prototype.hasPointerCapture = () => false;
  }
  if (!Element.prototype.setPointerCapture) {
    Element.prototype.setPointerCapture = () => {};
  }
  if (!Element.prototype.releasePointerCapture) {
    Element.prototype.releasePointerCapture = () => {};
  }
  if (!Element.prototype.scrollIntoView) {
    Element.prototype.scrollIntoView = () => {};
  }
});

afterEach(() => {
  cleanup();
  mockLocaleState.locale = "en";
  mockLocaleState.setLocale = async () => {};
});

describe("LanguageSection", () => {
  it("renders an accessible select labeled Display language with autonym options", async () => {
    render(<LanguageSection />);

    const trigger = screen.getByRole("combobox", { name: "Display language" });
    expect(trigger.textContent).toContain("English");

    fireEvent.click(trigger);
    const idOption = await screen.findByRole("option", { name: "Bahasa Indonesia" });
    const enOption = await screen.findByRole("option", { name: "English" });
    expect(idOption).toBeTruthy();
    expect(enOption).toBeTruthy();
  });

  it("calls setLocale immediately on selection and displays a visible error if persistence fails", async () => {
    let rejectWrite: ((err: Error) => void) | undefined;
    const setLocaleSpy = vi.fn(
      () =>
        new Promise<void>((_, reject) => {
          rejectWrite = reject;
        }),
    );
    mockLocaleState.setLocale = setLocaleSpy;

    render(<LanguageSection />);
    fireEvent.click(screen.getByRole("combobox", { name: "Display language" }));
    fireEvent.click(await screen.findByRole("option", { name: "Bahasa Indonesia" }));

    expect(setLocaleSpy).toHaveBeenCalledTimes(1);
    expect(setLocaleSpy).toHaveBeenCalledWith("id");

    rejectWrite!(new Error("Disk read-only"));

    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toBe("Disk read-only");

    const trigger = screen.getByRole("combobox", { name: "Display language" });
    expect(trigger.getAttribute("aria-invalid")).toBe("true");
    expect(trigger.getAttribute("aria-describedby")).toBe(alert.id);
  });

  it("falls back to a localized error message on non-Error rejection and clears on next selection", async () => {
    mockLocaleState.locale = "id";
    mockLocaleState.setLocale = vi.fn().mockRejectedValueOnce("failed").mockResolvedValueOnce(undefined);

    render(<LanguageSection />);
    fireEvent.click(screen.getByRole("combobox", { name: "Bahasa tampilan" }));
    fireEvent.click(await screen.findByRole("option", { name: "English" }));

    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toBe("Gagal menyimpan pilihan bahasa.");

    fireEvent.click(screen.getByRole("combobox", { name: "Bahasa tampilan" }));
    fireEvent.click(await screen.findByRole("option", { name: "English" }));

    await waitFor(() => {
      expect(screen.queryByRole("alert")).toBeNull();
    });
  });
});
