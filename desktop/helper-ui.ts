import { resolveLocale, translate, type Locale } from "../src/core/locale.ts";

export function confirmationDialogButtons(locale?: Locale): [string, string] {
  const resolved = resolveLocale(locale);
  return [translate(resolved, "Tolak", "Decline"), translate(resolved, "Izinkan", "Allow")];
}

export function confirmationWindowTitle(locale?: Locale): string {
  return translate(resolveLocale(locale), "Konfirmasi Prompt Studio", "Prompt Studio Confirmation");
}

export function buildConfirmationPage(locale?: Locale): string {
  const resolved = resolveLocale(locale);
  const t = (indonesian: string, english: string) => translate(resolved, indonesian, english);
  const [denyLabel, approveLabel] = confirmationDialogButtons(resolved);
  return `<!doctype html>
<html lang="${resolved}">
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'">
<style>
  :root { color-scheme: light dark; font: 14px system-ui, sans-serif }
  body { margin: 0; padding: 20px; box-sizing: border-box; height: 100vh; display: flex; flex-direction: column; gap: 12px; background: Canvas; color: CanvasText }
  h1, p { margin: 0; overflow-wrap: anywhere; white-space: pre-wrap }
  h1 { font-size: 18px }
  main { overflow: auto; flex: 1; min-height: 0 }
  pre { font: inherit; white-space: pre-wrap; overflow-wrap: anywhere; margin: 6px 0; padding: 10px; border: 1px solid GrayText; unicode-bidi: isolate }
  h2 { font-size: 14px; margin: 12px 0 0 }
  footer { display: flex; flex: none; justify-content: flex-end; gap: 8px }
  button { padding: 7px 12px; font: inherit }
</style>
<h1 id="title"></h1>
<p id="message"></p>
<main tabindex="0" aria-label="${t("Rincian konfirmasi", "Confirmation details")}">
  <p id="detail"></p>
  <section id="prompt-display" hidden>
    <h2>${t("Prompt yang akan dikirim", "Prompt to be sent")}</h2>
    <pre id="prompt"></pre>
  </section>
</main>
<footer><button id="deny">${denyLabel}</button><button id="approve">${approveLabel}</button></footer>`;
}

export function credentialWindowTitle(locale?: Locale): string {
  return translate(resolveLocale(locale), "Koneksi Prompt Studio", "Prompt Studio Connection");
}

export function buildCredentialPage(locale?: Locale): string {
  const resolved = resolveLocale(locale);
  const t = (indonesian: string, english: string) => translate(resolved, indonesian, english);
  return `<!doctype html>
<html lang="${resolved}">
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; form-action 'none'">
<style>
  :root { color-scheme: light dark; font: 14px system-ui, sans-serif }
  body { margin: 24px; background: Canvas; color: CanvasText }
  h1 { font-size: 18px; margin: 0 0 12px }
  p { line-height: 1.45; margin: 0 0 12px; overflow-wrap: anywhere; white-space: pre-wrap }
  #detail { max-height: 100px; overflow: auto }
  label { display: block; font-weight: 600 }
  input { width: 100%; box-sizing: border-box; padding: 9px; margin: 6px 0 16px; font: inherit }
  .actions { display: flex; gap: 8px; justify-content: flex-end }
  button { padding: 7px 12px; font: inherit }
</style>
<h1 id="title"></h1>
<p id="message"></p>
<p id="detail"></p>
<form>
  <label for="key">API key</label>
  <input id="key" type="password" required maxlength="8192" autocomplete="off" spellcheck="false">
  <div class="actions">
    <button type="button" id="cancel">${t("Batal", "Cancel")}</button>
    <button type="submit">${t("Simpan koneksi", "Save connection")}</button>
  </div>
</form>`;
}
