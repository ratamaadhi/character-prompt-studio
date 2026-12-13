import { createFileRoute } from '@tanstack/react-router';

export const Route = createFileRoute('/api/import/$sessionId/$index')({
 server: { handlers: { GET: async ({params,request}) => {
  const {service}=await import('../../../../server/service.server.ts');
  const {mediaResponse}=await import('../../../../server/media-response.server.ts');
  try {
   if(!/^\d+$/.test(params.index)) throw new Error();
   const file=await service().urlImport.file(params.sessionId,Number(params.index));
   const response=mediaResponse(file,request.headers.get('range')); response.headers.set('Cache-Control','no-store'); return response;
  } catch { return new Response('Media impor tidak ditemukan.',{status:404}); }
 } } },
});
