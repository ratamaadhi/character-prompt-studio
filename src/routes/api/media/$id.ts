import { createFileRoute } from '@tanstack/react-router';
import { THUMBNAIL_SIDE, PREVIEW_SIDE } from '../../../lib/media-url.ts';

// GET /api/media/<id> serves the original upload; ?thumb=<THUMBNAIL_SIDE> a small WebP copy of an image.
export const Route = createFileRoute('/api/media/$id')({
  server: { handlers: { GET: async ({params, request}) => {
    const thumb = new URL(request.url).searchParams.get('thumb');
    const preview = new URL(request.url).searchParams.get('preview');
    if (preview !== null && (preview !== String(PREVIEW_SIDE) || thumb !== null)) return new Response('Ukuran pratinjau tidak didukung.', {status: 400});
    // Only the current size: any other value would be cached for good under its own URL.
    if (thumb !== null && thumb !== String(THUMBNAIL_SIDE)) return new Response('Ukuran thumbnail tidak didukung.', {status: 400});
    const {service} = await import('../../../server/service.server.ts');
    const {mediaResponse} = await import('../../../server/media-response.server.ts');
    let file;
    if (preview !== null) {
      try { if (service().db.upload(params.id).view.kind === 'video') return new Response('Pratinjau hanya tersedia untuk gambar.', {status: 400}); file = await service().preview(params.id, PREVIEW_SIDE); }
      catch { return new Response('Media tidak ditemukan.', {status: 404}); }
    } else try { file = await service().media(params.id, thumb ? THUMBNAIL_SIDE : undefined); }
    catch { return new Response('Media tidak ditemukan.', {status: 404}); }
    return mediaResponse(file, request.headers.get('range'));
  } } },
});
