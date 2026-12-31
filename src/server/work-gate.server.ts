// Desktop gate for new work (D29, D51). The backend worker of the desktop app installs a gate that reads
// the entitlement token; the local web mode never does, so it keeps every feature. Only operations that
// start an agent are gated: new jobs, slot regeneration, Reverse refinement and image generation.
// Reading, copying and editing existing results stay open in read-only mode. The desktop MCP server
// also refuses its other write tools (desktop/mcp-gate.ts).
import type { Store } from './store.server.ts';

export type WorkBlock =
  | 'signed_out' | 'trial_ended' | 'subscription_ended'
  // The trial has not started and cannot be started right now.
  | 'trial_offline' | 'trial_session' | 'trial_device_limit';

export interface WorkGate {
  /** Why new work is refused now, or null. Never touches the network. */
  block(): WorkBlock | null;
  /** Runs before new work. Only a trial that has not started asks the server. */
  prepare(): Promise<WorkBlock | null>;
  /** An analysis or image succeeded: the first one starts the trial. */
  succeeded(): void;
}

const open: WorkGate = { block: () => null, prepare: async () => null, succeeded: () => {} };
let gate = open;

/** No argument removes the gate. */
export function setWorkGate(next: WorkGate = open) {
  gate = next;
}

const TEXT: Record<WorkBlock, [id: string, en: string]> = {
  signed_out: [
    'Masuk ke akun di app Character Prompt Studio untuk memulai pekerjaan baru.',
    'Sign in to your account in the Character Prompt Studio app to start new work.',
  ],
  trial_ended: [
    'Trial sudah berakhir. Riwayat dan Galeri tetap bisa dibuka; beli lewat WhatsApp untuk memulai pekerjaan baru.',
    'Your trial has ended. History and Gallery stay available; buy via WhatsApp to start new work.',
  ],
  subscription_ended: [
    'Langganan sudah habis. Riwayat dan Galeri tetap bisa dibuka; perpanjang lewat WhatsApp untuk memulai pekerjaan baru.',
    'Your subscription has ended. History and Gallery stay available; renew via WhatsApp to start new work.',
  ],
  trial_offline: ['Sambungkan internet untuk memulai trial.', 'Connect to the internet to start your trial.'],
  trial_session: [
    'Sesi masuk sudah berakhir. Masuk lagi di halaman Akun untuk memulai trial.',
    'Your sign-in has ended. Sign in again on the Account page to start your trial.',
  ],
  trial_device_limit: [
    'Perangkat ini tidak terdaftar di akun. Lepas perangkat lain di halaman Akun untuk memulai trial.',
    'This device is not registered on the account. Release another device on the Account page to start your trial.',
  ],
};

function refuse(db: Pick<Store, 'uiText'>, block: WorkBlock | null) {
  if (block) throw new Error(db.uiText(...TEXT[block]));
}

/** Call `prepareWork` first on paths that start an agent; without it a trial that has not started is refused. */
export function assertWorkAllowed(db: Pick<Store, 'uiText'>) {
  refuse(db, gate.block());
}

export async function prepareWork(db: Pick<Store, 'uiText'>) {
  refuse(db, await gate.prepare());
}

export function workSucceeded() {
  try {
    gate.succeeded();
  } catch (error) {
    // The result the user waited for is still delivered.
    console.warn('work gate: could not record the first result', error);
  }
}
