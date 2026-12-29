// The image engines the user can choose from (D45, D48). The app never changes the choice by itself.
import { codexImageBackend, codexImageEngine } from './codex-image-engine.server.ts';
import { comfyImageBackend, comfyImageEngine } from './comfyui-image-engine.server.ts';
import type { ImageEngine, ImagegenBackendFactory } from './image-engine.server.ts';
import type { ImageEngineId } from '../core/runner/imagegen-availability.ts';

const ENGINES: Record<ImageEngineId, { engine: ImageEngine; backend: ImagegenBackendFactory }> = {
  codex: { engine: codexImageEngine, backend: codexImageBackend },
  comfyui: { engine: comfyImageEngine, backend: comfyImageBackend },
};

export const imageEngine = (id: ImageEngineId): ImageEngine => ENGINES[id].engine;
export const imageBackend: ImagegenBackendFactory = (db, id) => ENGINES[id].backend(db, id);
