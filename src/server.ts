import handler from '@tanstack/react-start/server-entry';
import type { StartJobRequest } from './server/contract.ts';

// Export both surfaces from the same server bundle so they share the same Service and Store.
// TanStack's web entry calls fetch only. The private operations are called by the IPC worker.
export default {
  fetch: handler.fetch,
  async initializeWorker() {
    (await import('./server/service.server.ts')).service().reconcileInterrupted();
  },
  async hasActiveJobs() {
    return (await import('./server/service.server.ts')).service().hasActiveJobs();
  },
  async mcp(request: Request) {
    if (request.method !== 'POST') return new Response(null, { status: 405 });
    const { service } = await import('./server/service.server.ts');
    const studio = service();
    try {
      switch (new URL(request.url).pathname) {
        case '/upload': return Response.json(await studio.upload(await request.formData()));
        case '/start': {
          const { job, requestId } = await request.json() as { job: StartJobRequest; requestId?: string };
          return Response.json(await studio.start(job, requestId));
        }
        case '/job': return Response.json(await studio.job((await request.json() as { jobId: string }).jobId));
        case '/cancel': return Response.json(studio.cancel((await request.json() as { jobId: string }).jobId));
        default: return new Response(null, { status: 404 });
      }
    } catch (error) {
      return Response.json({ error: error instanceof Error ? error.message : 'Operasi Prompt Studio gagal.' }, { status: 400 });
    }
  },
};
