// The image engines the user can choose from (D45). The app never changes the choice by itself.
import { codexImageBackend, codexImageEngine } from './codex-image-engine.server.ts';
import { comfyImageBackend, comfyImageEngine } from './comfyui-image-engine.server.ts';
import { IMAGEGEN_SETTINGS_KEY, type ImageEngine, type ImagegenBackendFactory, type ImagegenSettings } from './image-engine.server.ts';
import type { ImageEngineId } from '../core/runner/imagegen-availability.ts';
import type { Store } from './store.server.ts';

const ENGINES: Record<ImageEngineId, { engine: ImageEngine; backend: ImagegenBackendFactory }> = {
  codex: { engine: codexImageEngine, backend: codexImageBackend },
  comfyui: { engine: comfyImageEngine, backend: comfyImageBackend },
};

const chosen = (db: Store) => ENGINES[db.setting<ImagegenSettings>(IMAGEGEN_SETTINGS_KEY)?.engine ?? 'codex'];

export const imageEngine = (db: Store): ImageEngine => chosen(db).engine;
export const imageBackend: ImagegenBackendFactory = (db) => chosen(db).backend(db);
