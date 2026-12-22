// Where the account server lives and how to buy (D29). Both wait on the owner: until ACCOUNT_URL is set,
// the desktop app has no sign-in and no gate, so a release cut before 0.8.0 keeps working as before.
// PROMPT_STUDIO_ACCOUNT_URL overrides it for development (prompt-studio-web runs on port 4000).

const BUILT_IN_ACCOUNT_URL: string | null = null;

/** WhatsApp number for wa.me, digits only with the country code (62…), or null until the owner sets it. */
export const WHATSAPP_NUMBER: string | null = null;

/** The custom protocol the browser opens after Google sign-in (registered by protocol.ts). */
export const DESKTOP_SCHEME = "promptstudio";

export function accountUrl(env: Record<string, string | undefined> = process.env): string | null {
  const url = env.PROMPT_STUDIO_ACCOUNT_URL?.trim() || BUILT_IN_ACCOUNT_URL;
  return url ? url.replace(/\/+$/, "") : null;
}

/** wa.me link with a message carrying the account email, so the owner can activate the right account. */
export function purchaseUrl(email: string): string | null {
  if (!WHATSAPP_NUMBER) return null;
  const text = `Halo, saya ingin membeli Character Prompt Studio. Email akun: ${email}`;
  return `https://wa.me/${WHATSAPP_NUMBER}?text=${encodeURIComponent(text)}`;
}
