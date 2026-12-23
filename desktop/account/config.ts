// Where the account server lives and how to buy (D29). Built in from 0.8.0: with it the desktop app
// asks for sign-in and applies the gate. Releases before 0.8.0 had null here, so no sign-in and no gate.
// PROMPT_STUDIO_ACCOUNT_URL overrides it for development (prompt-studio-web runs on port 4000).

const BUILT_IN_ACCOUNT_URL: string | null = "https://cps.tamaspace.web.id";

/** The custom protocol the browser opens after Google sign-in (registered by protocol.ts). */
export const DESKTOP_SCHEME = "promptstudio";

export function accountUrl(env: Record<string, string | undefined> = process.env): string | null {
  const url = env.PROMPT_STUDIO_ACCOUNT_URL?.trim() || BUILT_IN_ACCOUNT_URL;
  return url ? url.replace(/\/+$/, "") : null;
}

/**
 * wa.me link with a message carrying the account email, so the owner can activate the right account.
 * The number comes from the account server (set at /admin/settings); null hides the buy button.
 */
export function purchaseUrl(email: string, whatsappNumber: string | null): string | null {
  if (!whatsappNumber) return null;
  const text = `Halo, saya ingin membeli Character Prompt Studio. Email akun: ${email}`;
  return `https://wa.me/${whatsappNumber}?text=${encodeURIComponent(text)}`;
}
