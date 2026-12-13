import { McpServer } from '@modelcontextprotocol/server';
import { StdioServerTransport } from '@modelcontextprotocol/server/stdio';
import { confirmExample } from './confirmation.mjs';
import { connectOrStart } from './endpoint.mjs';

const dataDirectory = process.argv[2];
if (!dataDirectory) throw new Error('Sertakan path folder data uji yang sudah ada.');

// Run before tool discovery so Codex can verify startup without sending a model request.
await connectOrStart(dataDirectory);

const server = new McpServer({ name: 'prompt-studio-spike', version: '0.1.0' });
server.registerTool('backend_status', {
  description: 'Periksa identitas backend lokal uji dan kesiapan SQLite, gambar, video, serta Codex.',
  annotations: { readOnlyHint: true },
}, async () => {
  const status = await connectOrStart(dataDirectory);
  return { content: [{ type: 'text', text: JSON.stringify(status) }], structuredContent: status };
});
if (process.platform === 'darwin' && process.argv.includes('--native-confirmation', 3)) {
  server.registerTool('request_example_confirmation', {
    description: 'Tampilkan dialog konfirmasi lokal untuk Item Contoh. Uji ini tidak mengubah data.',
  }, async () => {
    const decision = await confirmExample();
    const messages = {
      approved: 'Pengguna menyetujui tindakan uji.',
      declined: 'Pengguna menolak tindakan uji.',
      expired: 'Waktu konfirmasi tindakan uji habis.',
      unavailable: 'Dialog konfirmasi lokal tidak tersedia.',
    };
    return { content: [{ type: 'text', text: messages[decision] }], structuredContent: { decision } };
  });
}
await server.connect(new StdioServerTransport());
