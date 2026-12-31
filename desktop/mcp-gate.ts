// D29: after the trial or subscription (read-only) or when signed out, the desktop MCP server refuses tools that change
// data. The app window keeps editing old results; agents only read. Tools that stop work, update the
// app, or open, export and read files stay open, like Riwayat and Galeri do.
import type { McpServer } from '@modelcontextprotocol/server';
import type { WorkBlock } from './account/entitlement.ts';
import { translate, type Locale } from '../src/core/locale.ts';

/** Tools without readOnlyHint that stay usable in read-only mode. */
export const OPEN_WRITE_TOOLS: ReadonlySet<string> = new Set([
  'cancel_job', 'cancel_generation', 'cancel_url_import',
  'check_for_updates', 'install_update', 'set_update_prerelease',
  'open_media', 'export_media', 'open_log_folder', 'select_local_video',
]);

const BLOCKED: Record<WorkBlock, [id: string, en: string]> = {
  signed_out: [
    'Masuk ke akun di app Character Prompt Studio agar alat MCP bisa mengubah data.',
    'Sign in to your account in the Character Prompt Studio app so MCP tools can change data.',
  ],
  trial_ended: [
    'Trial sudah berakhir, jadi alat MCP hanya bisa membaca. Beli lewat WhatsApp di halaman Akun app untuk mengubah data lagi.',
    'Your trial has ended, so MCP tools can only read. Buy via WhatsApp on the app\'s Account page to change data again.',
  ],
  subscription_ended: [
    'Langganan sudah habis, jadi alat MCP hanya bisa membaca. Perpanjang lewat WhatsApp di halaman Akun app untuk mengubah data lagi.',
    'Your subscription has ended, so MCP tools can only read. Renew via WhatsApp on the app\'s Account page to change data again.',
  ],
};

export function writeBlockedText(locale: Locale, block: WorkBlock): string {
  return translate(locale, ...BLOCKED[block]);
}

/**
 * Wraps server.registerTool so every later registration of a write tool checks the gate first. Install
 * it before the tools are registered.
 */
export function gateWriteTools(server: McpServer, check: () => WorkBlock | null, getLocale: () => Promise<Locale>) {
  const register = server.registerTool.bind(server) as (name: string, config: { annotations?: { readOnlyHint?: boolean } }, handler: (...args: never[]) => unknown) => unknown;
  server.registerTool = ((name: string, config: { annotations?: { readOnlyHint?: boolean } }, handler: (...args: never[]) => unknown) => {
    if (config.annotations?.readOnlyHint || OPEN_WRITE_TOOLS.has(name)) return register(name, config, handler);
    return register(name, config, async (...args: never[]) => {
      const block = check();
      if (block) throw new Error(writeBlockedText(await getLocale(), block));
      return handler(...args);
    });
  }) as typeof server.registerTool;
}
