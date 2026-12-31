import handler from '@tanstack/react-start/server-entry';
import type { StartJobRequest } from './server/contract.ts';
import type { McpServices } from './server/mcp-services.ts';
import type { WorkGate } from './server/work-gate.server.ts';

// Export both surfaces from the same server bundle so they share the same Service and Store.
// TanStack's web entry calls fetch only. The private operations are called by the IPC worker.
export default {
  fetch: handler.fetch,
  async getAppLocale() {
    return (await import('./server/store.server.ts')).store().appLocale();
  },
  async initializeWorker() {
    (await import('./server/service.server.ts')).service().reconcileInterrupted();
  },
  /** Desktop only (D29): the worker passes the entitlement check for new work. */
  async setWorkGate(gate: WorkGate) {
    (await import('./server/work-gate.server.ts')).setWorkGate(gate);
  },
  async hasActiveJobs() {
    return (await import('./server/service.server.ts')).service().hasActiveJobs();
  },
  async mcp(request: Request, services: McpServices) {
    if (request.method !== 'POST') return new Response(null, { status: 405 });
    const { service } = await import('./server/service.server.ts');
    const studio = service();
    try {
      const path = new URL(request.url).pathname;
      switch (path) {
        case '/upload': {
          const { withMediaLocale } = await import('./server/media-text.server.ts');
          return Response.json(await withMediaLocale(async () => studio.upload(await request.formData()), studio.db.appLocale()));
        }
        case '/start': {
          const { job, requestId } = await request.json() as { job: StartJobRequest; requestId?: string };
          return Response.json(await studio.launch(job, requestId));
        }
        case '/job': return Response.json(studio.db.job((await request.json() as { jobId: string }).jobId));
        case '/cancel': return Response.json(studio.cancel((await request.json() as { jobId: string }).jobId));
        case '/desktop/media-path': {
          const { uploadId } = await request.json() as { uploadId: string };
          const file = await studio.media(uploadId);
          if (!file.mime.startsWith('image/') && !file.mime.startsWith('video/')) return new Response(null, { status: 404 });
          return Response.json({ path: file.path });
        }
        case '/workspace/media': {
          const { resolveWorkspaceMediaFile } = await import('./server/mcp-workspace.ts');
          const { file } = await resolveWorkspaceMediaFile(studio, await request.json());
          const { mediaResponse } = await import('./server/media-response.server.ts');
          return mediaResponse(file, null);
        }
      }
      if (path.startsWith('/workspace/')) {
        const { handleWorkspaceMcp } = await import('./server/mcp-workspace.ts');
        return Response.json(await handleWorkspaceMcp(studio, path, await request.json()));
      }
      if (path.startsWith('/imagegen/')) {
        const { handleImagegenMcp } = await import('./server/mcp-imagegen.ts');
        return Response.json(await handleImagegenMcp(studio, path, await request.json(), services));
      }
      if (path.startsWith('/import/')) {
        const { handleImportMcp } = await import('./server/mcp-import.ts');
        return Response.json(await handleImportMcp(studio, path, await request.json(), services));
      }
      if (path.startsWith('/admin/')) {
        const { handleAdminMcp } = await import('./server/mcp-admin.ts');
        return Response.json(await handleAdminMcp(studio, path, await request.json(), services));
      }
      return new Response(null, { status: 404 });
    } catch (error) {
      return Response.json({ error: error instanceof Error ? error.message : studio.db.uiText('Operasi Prompt Studio gagal.', 'Prompt Studio operation failed.') }, { status: 400 });
    }
  },
};
