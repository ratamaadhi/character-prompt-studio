import { mkdir, readFile, rm, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { downloadItem, inspectUrl, MEDIA_EXTENSIONS, type ImportItem } from '../core/media/url-import.ts';
import { importStem } from '../core/media/import-stem.ts';
import { install, maybeUpdate, remove, resolveYtdlp, status, updateIfNewer, type BinaryOptions } from '../core/media/ytdlp-binary.ts';
import type { UploadOrigin } from './contract.ts';
import type { Ingest } from './imagegen.server.ts';
import type { Store } from './store.server.ts';

export function isHosted() { return process.env.PROMPT_STUDIO_HOSTED === '1'; }
function assertLocal() { if(isHosted()) throw new Error('Impor URL tidak tersedia dalam mode hosted.'); }
export function parseUrlOrigin(value: unknown): Extract<UploadOrigin, {kind:'url'}> {
 if(!value || typeof value!=='object' || Array.isArray(value)) throw new Error('Sumber URL tidak valid.');
 const o=value as Record<string,unknown>;
 if(Object.keys(o).some(k=>!['kind','url','startSeconds','frameSeconds'].includes(k)) || o.kind!=='url' || typeof o.url!=='string') throw new Error('Sumber URL tidak valid.');
 let url: URL; try { url=new URL(o.url); } catch { throw new Error('Sumber URL tidak valid.'); }
 if(!['http:','https:'].includes(url.protocol) || url.username || url.password) throw new Error('Sumber URL tidak valid.');
 for(const key of ['startSeconds','frameSeconds']) if(o[key]!==undefined && (typeof o[key]!=='number' || !Number.isFinite(o[key]) || o[key]<0)) throw new Error('Sumber URL tidak valid.');
 return o as Extract<UploadOrigin, {kind:'url'}>;
}
const SESSION_ID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
/** A readable Gallery name such as "instagram.com-DUfz70WkxKU.jpg". */
function importName(url:string,item:ImportItem,mime:string) { return `${importStem(url,item.id)}.${MEDIA_EXTENSIONS[mime] ?? 'bin'}`; }
type Session = { url:string; items:ImportItem[]; controller:AbortController; progress:number; active?:Promise<unknown>; files:Map<number,{path:string;mimeType:string}> };
export class UrlImport {
 private sessions=new Map<string,Session>();
 readonly options: BinaryOptions;
 constructor(private db:Store, private ingest:Ingest, options?:BinaryOptions) { this.options=options ?? {dir:join(db.dir,'bin'),web:!process.env.PROMPT_STUDIO_FFMPEG_DIR}; }
 private session(id:string) { assertLocal(); const s=this.sessions.get(id); if(!s) throw new Error('Sesi impor tidak ditemukan.'); return s; }
 private item(s:Session,index:number) { const item=s.items.find(i=>i.index===index); if(!item) throw new Error('Item impor tidak ditemukan.'); return item; }
 /** The client picks the session id so it can cancel while the post is still being read. */
 async start(url:string,id:string):Promise<{needsInstall:true}|{needsInstall:false;items:ImportItem[]}> {
  assertLocal(); parseUrlOrigin({kind:'url',url});
  if(!SESSION_ID.test(id) || this.sessions.has(id)) throw new Error('Sesi impor tidak valid.');
  // Registered before any await, so cancelImport works from the first moment.
  const s:Session={url,items:[],controller:new AbortController(),progress:0,files:new Map()}, dir=join(this.db.dir,'tmp','import',id), signal=s.controller.signal;
  this.sessions.set(id,s);
  try {
   if(!await resolveYtdlp(this.options)) { this.sessions.delete(id); return {needsInstall:true}; }
   // A failed update check must not block an import that the installed copy can still do.
   try { await maybeUpdate({...this.options,signal}); } catch { /* retried on the next import */ }
   signal.throwIfAborted(); await mkdir(dir,{recursive:true,mode:0o700});
   s.items=(await inspectUrl(url,{...this.options,signal})).items; return {needsInstall:false,items:s.items};
  } catch(e) { this.sessions.delete(id); await rm(dir,{recursive:true,force:true}); throw e; }
 }
 async thumbnail(id:string,index:number) {
  const s=this.session(id), url=this.item(s,index).thumbnailUrl;
  if(!url) throw new Error('Thumbnail tidak tersedia.');
  let parsed:URL; try { parsed=new URL(url); } catch { throw new Error('URL thumbnail tidak valid.'); }
  if(!['http:','https:'].includes(parsed.protocol) || parsed.username || parsed.password) throw new Error('URL thumbnail tidak valid.');
  const response=await (this.options.fetch ?? fetch)(url,{signal:s.controller.signal});
  const mimeType=response.headers.get('content-type')?.split(';')[0]?.trim() ?? '';
  if(!response.ok || !mimeType.startsWith('image/')) throw new Error('Thumbnail gagal dimuat.');
  const bytes=Buffer.from(await response.arrayBuffer());
  if(bytes.length>10*1024*1024) throw new Error('Thumbnail terlalu besar.');
  return {mimeType,base64:bytes.toString('base64')};
 }
 async download(id:string,index:number) {
  const s=this.session(id), item=this.item(s,index); if(s.active) throw new Error('Unduhan masih berlangsung.');
  const task=(async()=>{ const file=await downloadItem(s.url,item,join(this.db.dir,'tmp','import',id),{...this.options,signal:s.controller.signal,onProgress:p=>{s.progress=p;}}); if(s.controller.signal.aborted) throw new Error('Impor dibatalkan.'); s.files.set(index,file); return {kind:file.mimeType.startsWith('video/')?'video' as const:'image' as const,mimeType:file.mimeType,...(item.durationSeconds!==undefined?{durationSeconds:item.durationSeconds}:{})}; })();
  s.progress=0; s.active=task; try { return await task; } finally { delete s.active; }
 }
 progress(id:string) { const s=this.session(id); return {percent:s.progress,downloading:!!s.active}; }
 async file(id:string,index:number) { const s=this.session(id); this.item(s,index); const f=s.files.get(index); if(!f) throw new Error('Media belum diunduh.'); return {path:f.path,mime:f.mimeType,size:(await stat(f.path)).size}; }
 async finish(id:string,index:number) { const s=this.session(id); if(s.active) throw new Error('Unduhan masih berlangsung.'); const f=await this.file(id,index); const upload=await this.ingest(await readFile(f.path),importName(s.url,this.item(s,index),f.mime),{kind:'url',url:s.url}); await this.cancel(id); return upload; }
 async cancel(id:string) { const s=this.session(id); this.sessions.delete(id); s.controller.abort(); try { await s.active; } catch { /* cancelled */ } await rm(join(this.db.dir,'tmp','import',id),{recursive:true,force:true}); }
 async status() { assertLocal(); return status(this.options); }
 async install() { assertLocal(); await install(this.options); return status(this.options); }
 async update() { assertLocal(); if(!await resolveYtdlp(this.options)) throw new Error('yt-dlp belum terpasang.'); return updateIfNewer(this.options); }
 async remove() { assertLocal(); await remove(this.options); }
}
