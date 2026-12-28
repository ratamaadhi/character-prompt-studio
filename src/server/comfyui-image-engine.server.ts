// The user's own ComfyUI as the image engine (D45): its limits and wording, and the address it is reached on.
import { comfyAvailability, createComfyImageGenerator } from '../core/runner/comfyui.ts';
import { availabilityReason } from '../core/runner/imagegen-availability.ts';
import { RunnerError } from '../core/runner/types.ts';
import { IMAGEGEN_SETTINGS_KEY, type ImageEngine, type ImagegenBackendFactory, type ImagegenSettings } from './image-engine.server.ts';

export const comfyImageEngine: ImageEngine = {
  id: 'comfyui',
  maxRunning: 1,
  notReady: ['ComfyUI belum siap.', 'ComfyUI is not ready.'],
  errors: {
    unavailable: ['ComfyUI tidak dapat dihubungi. Pastikan ComfyUI berjalan dan alamatnya benar.', 'Could not reach ComfyUI. Make sure it is running and the address is correct.'],
    auth: ['ComfyUI menolak akses. Alamat yang memerlukan login belum didukung.', 'ComfyUI refused access. An address that requires signing in is not supported.'],
    'runner-failed': ['ComfyUI tidak menghasilkan gambar.', 'ComfyUI did not produce an image.'],
  },
  isBareFailure: () => false,
  failureMayMeanNoAccess: false,
};

export const comfyImageBackend: ImagegenBackendFactory = async (db) => {
  const url = db.setting<ImagegenSettings>(IMAGEGEN_SETTINGS_KEY)?.comfyUrl;
  if (!url) return {
    generate: () => Promise.reject(new RunnerError('comfyui', 'unavailable', availabilityReason('no-address', 'en'))),
    availability: async (locale = 'id') => ({ state: 'no-address', reason: availabilityReason('no-address', locale) }),
  };
  return { generate: createComfyImageGenerator({ url }).generateImage, availability: (locale = 'id') => comfyAvailability({ url, locale }) };
};
