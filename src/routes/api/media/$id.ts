import { createFileRoute } from '@tanstack/react-router';
import { MediaError } from '../../../core/media/errors.ts';
import { THUMBNAIL_SIDE, PREVIEW_SIDE, silentFileName } from '../../../lib/media-url.ts';

// GET /api/media/<id> serves the original upload; ?thumb=<THUMBNAIL_SIDE> a small WebP copy of an image;
// ?silent=1 a video without its sound; ?download=1 saves the original or the silent copy as an attachment.
export const Route = createFileRoute('/api/media/$id')({
  server: { handlers: { GET: async ({params, request}) => {
    const query = new URL(request.url).searchParams;
    const thumb = query.get('thumb');
    const preview = query.get('preview');
    const silent = query.get('silent') === '1';
    if (silent && (thumb !== null || preview !== null)) return new Response('Varian media tidak didukung.', {status: 400});
    if (preview !== null && (preview !== String(PREVIEW_SIDE) || thumb !== null)) return new Response('Ukuran pratinjau tidak didukung.', {status: 400});
    // Only the current size: any other value would be cached for good under its own URL.
    if (thumb !== null && thumb !== String(THUMBNAIL_SIDE)) return new Response('Ukuran thumbnail tidak didukung.', {status: 400});
    const {service} = await import('../../../server/service.server.ts');
    const {mediaResponse} = await import('../../../server/media-response.server.ts');
    let file;
    if (silent) {
      try { file = await service().silentVideo(params.id); }
      catch (error) { return new Response(error instanceof MediaError ? error.message : 'Media tidak ditemukan.', {status: error instanceof MediaError ? 500 : 404}); }
    } else if (preview !== null) {
      try { if (service().db.upload(params.id).view.kind === 'video') return new Response('Pratinjau hanya tersedia untuk gambar.', {status: 400}); file = await service().preview(params.id, PREVIEW_SIDE); }
      catch { return new Response('Media tidak ditemukan.', {status: 404}); }
    } else try { file = await service().media(params.id, thumb ? THUMBNAIL_SIDE : undefined); }
    catch { return new Response('Media tidak ditemukan.', {status: 404}); }
    const response = mediaResponse(file, request.headers.get('range'));
    // ?download=1 saves the original under its stored name (generated images: "JOB 014 Sheet 02.png").
    if (query.get('download') === '1' && thumb === null && preview === null) {
      const original = service().db.upload(params.id).view.name;
      const name = silent ? silentFileName(original) : original;
      response.headers.set('Content-Disposition', `attachment; filename="${name.replace(/[^\x20-\x7e]|["\\]/g, '_')}"; filename*=UTF-8''${encodeURIComponent(name)}`);
    }
    return response;
  } } },
});
