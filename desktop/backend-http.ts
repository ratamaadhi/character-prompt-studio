import { request as httpRequest, type IncomingMessage } from 'node:http';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { ReadableStream as NodeStream } from 'node:stream/web';
import { backendSurfaceHeader } from './backend-address.ts';

export const backendTokenHeader = 'x-prompt-studio-token';
export type BackendSurface = 'app' | 'mcp' | 'control';
const connectionHeaders = ['connection', 'keep-alive', 'proxy-authenticate', 'proxy-authorization', 'te', 'trailer', 'transfer-encoding', 'upgrade'];

function removeConnectionHeaders(headers: Headers): Headers {
  const named = headers.get('connection')?.split(',') ?? [];
  for (const name of named) if (name.trim()) headers.delete(name.trim());
  for (const name of connectionHeaders) headers.delete(name);
  return headers;
}

export function readHeaders(message: IncomingMessage): Headers {
  const headers = new Headers();
  for (let i = 0; i < message.rawHeaders.length; i += 2) {
    const name = message.rawHeaders[i];
    const value = message.rawHeaders[i + 1];
    if (name !== undefined && value !== undefined) headers.append(name, value);
  }
  return headers;
}

export function nodeBody(stream: ReadableStream<Uint8Array>): Readable {
  return Readable.fromWeb(stream as NodeStream<Uint8Array>);
}

export function sendToBackend(socket: string, token: string, surface: BackendSurface, input: Request): Promise<Response> {
  return new Promise((resolve, reject) => {
    const url = new URL(input.url);
    const headers = removeConnectionHeaders(new Headers(input.headers));
    headers.delete('host');
    headers.set(backendSurfaceHeader, surface);
    headers.set(backendTokenHeader, token);
    const request = httpRequest({
      socketPath: socket,
      path: url.pathname + url.search,
      method: input.method,
      headers: Object.fromEntries(headers),
      signal: input.signal,
      agent: false,
    }, response => {
      const status = response.statusCode ?? 500;
      const body = input.method === 'HEAD' || [204, 205, 304].includes(status) ? null : Readable.toWeb(response);
      if (!body) response.resume();
      resolve(new Response(body as ReadableStream<Uint8Array> | null, {
        status,
        statusText: response.statusMessage,
        headers: removeConnectionHeaders(readHeaders(response)),
      }));
    });
    request.once('error', reject);
    if (input.body) void pipeline(nodeBody(input.body), request).catch(reject);
    else request.end();
  });
}
