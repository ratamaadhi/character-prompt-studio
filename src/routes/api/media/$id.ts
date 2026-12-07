import { createFileRoute } from '@tanstack/react-router';
export const Route = createFileRoute('/api/media/$id')({
  server: { handlers: { GET: async ({params}) => {
    try { const media=await (await import('../../../server/service.server.ts')).service().media(params.id); return new Response(new Uint8Array(media.bytes),{headers:{'Content-Type':media.mime,'X-Content-Type-Options':'nosniff'}}); }
    catch { return new Response('Media tidak ditemukan.',{status:404}); }
  } } },
});
