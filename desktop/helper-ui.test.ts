import { describe, expect, it } from "vitest";
import {
  buildConfirmationPage,
  buildCredentialPage,
  confirmationDialogButtons,
  confirmationWindowTitle,
  credentialWindowTitle,
} from "./helper-ui.ts";

describe("helper-ui localization", () => {
  it("renders confirmation dialog buttons and scrollable page in English by default", () => {
    expect(confirmationDialogButtons()).toEqual(["Decline", "Allow"]);
    expect(confirmationWindowTitle()).toBe("Prompt Studio Confirmation");
    const page = buildConfirmationPage();
    expect(page).toContain('<html lang="en">');
    expect(page).toContain('aria-label="Confirmation details"');
    expect(page).toContain("<h2>Prompt to be sent</h2>");
    expect(page).toContain('<button id="deny">Decline</button><button id="approve">Allow</button>');
  });

  it("renders confirmation dialog buttons and scrollable page in Indonesian when id", () => {
    expect(confirmationDialogButtons("id")).toEqual(["Tolak", "Izinkan"]);
    expect(confirmationWindowTitle("id")).toBe("Konfirmasi Prompt Studio");
    const page = buildConfirmationPage("id");
    expect(page).toContain('<html lang="id">');
    expect(page).toContain('aria-label="Rincian konfirmasi"');
    expect(page).toContain("<h2>Prompt yang akan dikirim</h2>");
    expect(page).toContain('<button id="deny">Tolak</button><button id="approve">Izinkan</button>');
  });

  it("renders credential helper window in English by default and Indonesian when id", () => {
    expect(credentialWindowTitle()).toBe("Prompt Studio Connection");
    const enPage = buildCredentialPage();
    expect(enPage).toContain('<html lang="en">');
    expect(enPage).toContain(">Cancel</button>");
    expect(enPage).toContain(">Save connection</button>");

    expect(credentialWindowTitle("id")).toBe("Koneksi Prompt Studio");
    const idPage = buildCredentialPage("id");
    expect(idPage).toContain('<html lang="id">');
    expect(idPage).toContain(">Batal</button>");
    expect(idPage).toContain(">Simpan koneksi</button>");
  });
});
