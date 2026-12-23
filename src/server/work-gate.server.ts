// Desktop gate for new work (D29). The backend worker of the desktop app installs a check that reads the
// entitlement token; the local web mode never does, so it keeps every feature. Only operations that
// start an agent are gated: new jobs, slot regeneration, Reverse refinement and image generation.
// Reading, copying and editing existing results stay open in read-only mode. The desktop MCP server
// also refuses its other write tools (desktop/mcp-gate.ts).
import type { Store } from './store.server.ts';

export type WorkBlock = 'signed_out' | 'trial_ended';

let check: () => WorkBlock | null = () => null;

export function setWorkGate(next: () => WorkBlock | null) {
  check = next;
}

export function assertWorkAllowed(db: Pick<Store, 'uiText'>) {
  const block = check();
  if (block === 'signed_out') {
    throw new Error(db.uiText(
      'Masuk ke akun di app Character Prompt Studio untuk memulai pekerjaan baru.',
      'Sign in to your account in the Character Prompt Studio app to start new work.',
    ));
  }
  if (block === 'trial_ended') {
    throw new Error(db.uiText(
      'Trial sudah berakhir. Riwayat dan Galeri tetap bisa dibuka; beli lewat WhatsApp untuk memulai pekerjaan baru.',
      'Your trial has ended. History and Gallery stay available; buy via WhatsApp to start new work.',
    ));
  }
}
