import { stat } from 'node:fs/promises';
import { isAbsolute, relative, resolve } from 'node:path';

/** Resolves a packaged static asset without allowing paths to escape the client directory. */
export async function staticFile(dir: string, pathname: string): Promise<string | undefined> {
  if (pathname === '/') return;
  let decoded: string;
  try { decoded = decodeURIComponent(pathname); }
  catch { return; }
  const file = resolve(dir, '.' + decoded);
  const rel = relative(dir, file);
  if (!rel || rel.startsWith('..') || isAbsolute(rel)) return;
  try { if ((await stat(file)).isFile()) return file; }
  catch { /* Missing assets fall through to routing. */ }
}
