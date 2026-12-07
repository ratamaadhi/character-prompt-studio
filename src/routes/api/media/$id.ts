import { createFileRoute } from '@tanstack/react-router';

// Browsers fetch <video> with Range requests (metadata first, then seeks). Without
// 206 responses some thumbnails stall at readyState 0, so honour a single range.
export const Route = createFileRoute('/api/media/$id')({
  server: { handlers: { GET: async ({params, request}) => {
    let media: { bytes: Uint8Array | Buffer; mime: string };
    try { media = await (await import('../../../server/service.server.ts')).service().media(params.id); }
    catch { return new Response('Media tidak ditemukan.', {status: 404}); }
    const bytes = new Uint8Array(media.bytes);
    const headers = {'Content-Type': media.mime, 'X-Content-Type-Options': 'nosniff', 'Accept-Ranges': 'bytes'};
    const range = /^bytes=(\d*)-(\d*)$/.exec(request.headers.get('range') ?? '');
    if (!range || (!range[1] && !range[2])) return new Response(bytes, {headers: {...headers, 'Content-Length': String(bytes.length)}});
    const size = bytes.length;
    const start = range[1] ? Number(range[1]) : Math.max(0, size - Number(range[2]));
    const end = range[1] && range[2] ? Math.min(Number(range[2]), size - 1) : size - 1;
    if (start >= size || start > end) return new Response(null, {status: 416, headers: {...headers, 'Content-Range': `bytes */${size}`}});
    return new Response(bytes.subarray(start, end + 1), {status: 206, headers: {...headers, 'Content-Range': `bytes ${start}-${end}/${size}`, 'Content-Length': String(end - start + 1)}});
  } } },
});
