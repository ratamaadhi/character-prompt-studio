// What Generate needs from an image engine (D45). Codex is in codex-image-engine.server.ts.
import type { Locale } from '../core/locale.ts';
import type { GeneratedImage, GenerateImageRequest } from '../core/runner/imagegen.ts';
import type { ImageEngineId } from '../core/runner/imagegen-availability.ts';
import type { ImagegenStatus } from './contract.ts';
import type { Store } from './store.server.ts';

/** An engine set up with the user's settings; tests inject a fake. */
export interface ImagegenBackend {
  /** The app-managed Codex account it runs on; absent = the system login. */
  accountId?: string;
  generate(req: GenerateImageRequest): Promise<GeneratedImage>;
  availability(locale?: Locale): Promise<Pick<ImagegenStatus, 'state' | 'version' | 'reason'>>;
}
export type ImagegenBackendFactory = (db: Store, engine: ImageEngineId) => Promise<ImagegenBackend>;

/** Indonesian, then English. */
type Text = [string, string];

/** An engine's limits and wording. */
export interface ImageEngine {
  id: ImageEngineId;
  /** Images generated at the same time. */
  maxRunning: number;
  /** Shown when a check finds the engine not ready without saying why. */
  notReady: Text;
  /** Failures worded for this engine; timeouts, cancels and refusals read the same for all. */
  errors: Record<'unavailable' | 'auth' | 'runner-failed', Text>;
  /** Whether a failure message only says the engine stopped, so `errors` reads better. */
  isBareFailure(message: string): boolean;
  /** Whether a failure before the first image can mean the user has no image generation at all. */
  failureMayMeanNoAccess: boolean;
}

export const IMAGEGEN_SETTINGS_KEY = 'imagegen';
export interface ImagegenSettings {
  enabled: boolean;
  /** The default, unless one is picked for the image (D48). Absent = Codex. */
  engine?: ImageEngineId;
  /** Codex account that generates; absent = the system login. */
  accountId?: string;
  /** Address of the user's ComfyUI. */
  comfyUrl?: string;
  /** The latest test or generate on each engine. */
  tests?: Partial<Record<ImageEngineId, ImagegenStatus['test']>>;
  /** Written up to 0.12: the result for `engine`. */
  test?: ImagegenStatus['test'];
}
