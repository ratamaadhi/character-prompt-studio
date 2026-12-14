export interface McpConfirmation {
  title: string;
  message: string;
  detail?: string;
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
