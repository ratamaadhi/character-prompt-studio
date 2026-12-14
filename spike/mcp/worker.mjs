import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { lstat, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import { dirname, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import sharp from 'sharp';
import { checkFfmpeg } from '../../src/core/media/frames.ts';
import { detectRunner } from '../../src/core/runner/detect.ts';
import { endpointFor, protocolVersion } from './endpoint.mjs';

async function start(dataDirectory) {
  const { socket, lock } = await endpointFor(dataDirectory);
  const db = new DatabaseSync(lock);
  try {
    // An OS-released SQLite lock prevents a loser from unlinking a live worker's socket.
    db.exec('BEGIN IMMEDIATE');
  } catch (error) {
    db.close();
    if (error.errcode === 5) return; // SQLITE_BUSY
    throw error;
  }

  try {
    const oldSocket = await lstat(socket).catch(error => {
      if (error.code !== 'ENOENT') throw error;
    });
    if (oldSocket) {
      if (!oldSocket.isSocket()) throw new Error('Path IPC uji sudah dipakai oleh file lain.');
      await rm(socket);
    }

    const resources = process.resourcesPath ?? resolve(dirname(process.execPath), '../Resources');
    const bundledFfmpeg = resolve(resources, 'ffmpeg');
    const ffmpegDirectory = process.env.PROMPT_STUDIO_FFMPEG_DIR ?? bundledFfmpeg;
    const [ffmpeg, codex] = await Promise.all([
      checkFfmpeg({ timeoutMs: 1_500, env: { ...process.env, PROMPT_STUDIO_FFMPEG_DIR: ffmpegDirectory } }),
      detectRunner('codex', { timeoutMs: 1_500 }),
      sharp({ create: { width: 1, height: 1, channels: 3, background: 'black' } }).png().toBuffer(),
    ]);
    const usesBundledFfmpeg = ffmpeg.available && [ffmpeg.ffmpegPath, ffmpeg.ffprobePath]
      .every(path => path && dirname(path) === bundledFfmpeg);
    const status = {
      protocolVersion,
      backendId: randomUUID(),
      pid: process.pid,
      nodeVersion: process.versions.node,
      sqliteVersion: db.prepare('SELECT sqlite_version() AS version').get().version,
      sharpVersion: sharp.versions.sharp,
      ffmpegReady: ffmpeg.available,
      usesBundledFfmpeg,
      codexReady: Boolean(codex.installed && codex.version),
    };

    const server = createServer((request, response) => {
      if (request.method !== 'GET' || request.url !== '/status') {
        response.writeHead(404).end();
        return;
      }
      idle.refresh();
      response.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(status));
    });
    const stop = () => {
      clearTimeout(idle);
      server.close();
    };
    const idle = setTimeout(stop, 30_000);
    process.once('SIGTERM', stop);
    process.once('SIGINT', stop);
    try {
      server.listen(socket);
      await once(server, 'listening');
      await once(server, 'close');
    } finally {
      clearTimeout(idle);
    }
  } finally {
    db.close();
  }
}

await start(process.argv[2]);
