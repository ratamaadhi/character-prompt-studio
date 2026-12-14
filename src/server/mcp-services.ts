export interface McpConfirmation {
  title: string;
  message: string;
  detail?: string;
  prompt?: string;
}

export const confirmationBusyMessage = 'Dialog Prompt Studio lain sedang terbuka. Selesaikan dialog itu lalu ulangi permintaan.';

export function isConfirmationBusy(error: unknown) {
  return error instanceof Error && error.message === confirmationBusyMessage;
}

/** Keeps a user-supplied label on one line and neutralizes directional overrides. */
export function confirmationLabel(text: string): string {
  const clean = text.replace(/[\p{Cc}\u061c\u200e\u200f\u2028-\u202e\u2066-\u2069]+/gu, ' ').trim();
  const characters = Array.from(clean);
  return characters.length > 120 ? `${characters.slice(0, 120).join('')}…` : clean;
}

export interface McpMediaSelection {
  source: string;
  output: string;
  kind: 'frame' | 'clip';
  seconds: number;
  signal?: AbortSignal;
}

export interface McpServices {
  signal: AbortSignal;
  confirm(options: McpConfirmation, signal?: AbortSignal): Promise<boolean>;
  requestCredential(options: McpConfirmation, signal?: AbortSignal): Promise<string | null>;
  selectMedia(input: McpMediaSelection): Promise<number | void>;
}
