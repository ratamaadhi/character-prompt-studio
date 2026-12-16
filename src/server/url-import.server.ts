import { translate, type Locale } from "../core/locale.ts";
import { randomUUID } from 'node:crypto';
import { mkdir, readFile, rm, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { probeVideo } from '../core/media/frames.ts';
import { downloadItem, inspectUrl, MEDIA_EXTENSIONS, sniffMediaBytes, type ImportItem } from '../core/media/url-import.ts';
import { cleanImportUrl, importStem } from '../core/media/import-stem.ts';
import { install, maybeUpdate, remove, resolveYtdlp, status, updateIfNewer, type BinaryOptions } from '../core/media/ytdlp-binary.ts';
import type { Upload, UploadOrigin } from './contract.ts';
import type { Ingest } from './imagegen.server.ts';
import type { Store } from './store.server.ts';

export type SelectMediaFn = (input: {
  source: string;
  output: string;
  kind: 'frame' | 'clip';
  seconds: number;
  signal?: AbortSignal;
}) => Promise<number | void>;

export function validateSelectionSeconds(kind: 'frame' | 'clip', seconds: number, durationSeconds?: number, locale: Locale = "id"): void {
  if (typeof seconds !== 'number' || !Number.isFinite(seconds) || seconds < 0) {
    throw new Error(translate(locale, 'Waktu pilihan media tidak valid.', 'The selected media timestamp is invalid.'));
  }
  if (durationSeconds === undefined || !Number.isFinite(durationSeconds) || durationSeconds <= 0) return;
  const epsilon = 1e-3;
  if (kind === 'frame') {
    if (seconds > durationSeconds + epsilon) {
      throw new Error(translate(locale, 'Waktu frame melebihi durasi video.', 'The selected frame is past the end of the video.'));
    }
    return;
  }
  if (durationSeconds > 15) {
    const maxStart = Math.max(0, durationSeconds - 15);
    if (seconds > maxStart + epsilon) {
      throw new Error(translate(locale, `Titik mulai potongan maksimal ${maxStart.toFixed(1)} detik agar durasi potongan tetap 15 detik.`, `Start the clip at or before ${maxStart.toFixed(1)} seconds to keep a full 15 seconds of video.`));
    }
    return;
  }
  if (seconds >= durationSeconds) {
    throw new Error(translate(locale, 'Titik mulai potongan melebihi durasi video.', 'The clip starts past the end of the video.'));
  }
}

export function isHosted() { return process.env.PROMPT_STUDIO_HOSTED === '1'; }
function hostedError(locale: Locale = 'id') { return new Error(translate(locale, 'Impor URL tidak tersedia dalam mode hosted.', 'URL import is unavailable in hosted mode.')); }
export function parseUrlOrigin(value: unknown, locale: Locale = 'id'): Extract<UploadOrigin, {kind:'url'}> {
 const invalid = () => new Error(translate(locale, 'Sumber URL tidak valid.', 'The source URL is invalid.'));
 if(!value || typeof value!=='object' || Array.isArray(value)) throw invalid();
 const o=value as Record<string,unknown>;
 if(Object.keys(o).some(k=>!['kind','url','startSeconds','frameSeconds'].includes(k)) || o.kind!=='url' || typeof o.url!=='string') throw invalid();
 let url: URL; try { url=new URL(o.url); } catch { throw invalid(); }
 if(!['http:','https:'].includes(url.protocol) || url.username || url.password) throw invalid();
 for(const key of ['startSeconds','frameSeconds']) if(o[key]!==undefined && (typeof o[key]!=='number' || !Number.isFinite(o[key]) || o[key]<0)) throw invalid();
 return o as Extract<UploadOrigin, {kind:'url'}>;
}
const SESSION_ID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
/** A readable Gallery name such as "instagram.com-DUfz70WkxKU.jpg". */
function importName(url:string,item:ImportItem,mime:string) { return `${importStem(url,item.id)}.${MEDIA_EXTENSIONS[mime] ?? 'bin'}`; }
type DownloadedFile = { path: string; mimeType: string; durationSeconds?: number; width?: number; height?: number };
type Session = { url:string; items:ImportItem[]; controller:AbortController; progress:number; active?:Promise<unknown>; files:Map<number,DownloadedFile> };
export class UrlImport {
 private sessions=new Map<string,Session>();
 readonly options: BinaryOptions;
 constructor(private db:Store, private ingest:Ingest, options?:BinaryOptions) { this.options=options ?? {dir:join(db.dir,'bin'),web:!process.env.PROMPT_STUDIO_FFMPEG_DIR}; }
 private assertLocal() { if (isHosted()) throw hostedError(this.db.appLocale()); }
 private session(id:string) { this.assertLocal(); const s=this.sessions.get(id); if(!s) throw new Error(this.db.uiText('Sesi impor tidak ditemukan.', 'Import session not found.')); return s; }
 private item(s:Session,index:number) { const item=s.items.find(i=>i.index===index); if(!item) throw new Error(this.db.uiText('Item impor tidak ditemukan.', 'Import item not found.')); return item; }
 hasSession(id:string):boolean { this.assertLocal(); return this.sessions.has(id); }
 itemInfo(id:string,index:number):ImportItem { return this.item(this.session(id),index); }
 /** The client picks the session id so it can cancel while the post is still being read. */
 async start(url:string,id:string):Promise<{needsInstall:true}|{needsInstall:false;items:ImportItem[]}> {
  this.assertLocal();
  const cleaned=cleanImportUrl(url);
  if(!cleaned) throw new Error(this.db.uiText('Sumber URL tidak valid.', 'The source URL is invalid.'));
  if(!SESSION_ID.test(id) || this.sessions.has(id)) throw new Error(this.db.uiText('Sesi impor tidak valid.', 'The import session is invalid.'));
  // Registered before any await, so cancelImport works from the first moment.
  const s:Session={url:cleaned,items:[],controller:new AbortController(),progress:0,files:new Map()}, dir=join(this.db.dir,'tmp','import',id), signal=s.controller.signal;
  this.sessions.set(id,s);
  try {
   if(!await resolveYtdlp(this.options)) { this.sessions.delete(id); return {needsInstall:true}; }
   // A failed update check must not block an import that the installed copy can still do.
   try { await maybeUpdate({...this.options,signal}); } catch { /* retried on the next import */ }
   signal.throwIfAborted(); await mkdir(dir,{recursive:true,mode:0o700});
   s.items=(await inspectUrl(cleaned,{...this.options,signal})).items; return {needsInstall:false,items:s.items};
  } catch(e) { this.sessions.delete(id); await rm(dir,{recursive:true,force:true}); throw e; }
 }
 async thumbnail(id:string,index:number) {
  const s=this.session(id), url=this.item(s,index).thumbnailUrl;
  if(!url) throw new Error(this.db.uiText('Thumbnail tidak tersedia.', 'There is no thumbnail available.'));
  let parsed:URL; try { parsed=new URL(url); } catch { throw new Error(this.db.uiText('URL thumbnail tidak valid.', 'The thumbnail URL is invalid.')); }
  if(!['http:','https:'].includes(parsed.protocol) || parsed.username || parsed.password) throw new Error(this.db.uiText('URL thumbnail tidak valid.', 'The thumbnail URL is invalid.'));
  const response=await (this.options.fetch ?? fetch)(url,{signal:s.controller.signal});
  const mimeType=response.headers.get('content-type')?.split(';')[0]?.trim() ?? '';
  if(!response.ok || !mimeType.startsWith('image/')) throw new Error(this.db.uiText('Thumbnail gagal dimuat.', 'The thumbnail could not be loaded.'));
  const bytes=Buffer.from(await response.arrayBuffer());
  if(bytes.length>10*1024*1024) throw new Error(this.db.uiText('Thumbnail terlalu besar.', 'The thumbnail is too large.'));
  return {mimeType,base64:bytes.toString('base64')};
 }
 async download(id:string,index:number) {
  const s=this.session(id), item=this.item(s,index); if(s.active) throw new Error(this.db.uiText('Unduhan masih berlangsung.', 'A download is already in progress.'));
  const task=(async()=>{
   const file=await downloadItem(s.url,item,join(this.db.dir,'tmp','import',id),{...this.options,signal:s.controller.signal,onProgress:p=>{s.progress=p;}});
   if(s.controller.signal.aborted) throw new Error(this.db.uiText('Impor dibatalkan.', 'The import was cancelled.'));
   const kind=file.mimeType.startsWith('video/')?'video' as const:'image' as const;
   let durationSeconds=item.durationSeconds;
   let width:number|undefined;
   let height:number|undefined;
   if(kind==='video') {
    try {
     const probe=await probeVideo(file.path);
     durationSeconds=probe.duration;
     width=probe.width;
     height=probe.height;
    } catch { /* fall back to metadata duration when ffprobe is unavailable */ }
   }
   s.files.set(index,{...file,...(durationSeconds!==undefined?{durationSeconds}:{}),...(width!==undefined?{width}:{}),...(height!==undefined?{height}:{})});
   return {kind,mimeType:file.mimeType,...(durationSeconds!==undefined?{durationSeconds}:{}),...(width!==undefined?{width}:{}),...(height!==undefined?{height}:{})};
  })();
  s.progress=0; s.active=task; try { return await task; } finally { delete s.active; }
 }
 progress(id:string) { const s=this.session(id); return {percent:s.progress,downloading:!!s.active}; }
 async file(id:string,index:number) { const s=this.session(id); this.item(s,index); const f=s.files.get(index); if(!f) throw new Error(this.db.uiText('Media belum diunduh.', 'The media has not been downloaded.')); return {path:f.path,mime:f.mimeType,size:(await stat(f.path)).size,...(f.durationSeconds!==undefined?{durationSeconds:f.durationSeconds}:{}),...(f.width!==undefined?{width:f.width}:{}),...(f.height!==undefined?{height:f.height}:{})}; }
 async finish(id:string,index:number) { const s=this.session(id); if(s.active) throw new Error(this.db.uiText('Unduhan masih berlangsung.', 'A download is already in progress.')); const f=await this.file(id,index); const upload=await this.ingest(await readFile(f.path),importName(s.url,this.item(s,index),f.mime),{kind:'url',url:s.url}); await this.cancel(id); return upload; }
 async finishSelection(id:string,index:number,options:{kind:'frame'|'clip';seconds:number;selectMedia:SelectMediaFn}):Promise<Upload> {
  const s=this.session(id);
  if(s.active) throw new Error(this.db.uiText('Proses impor masih berlangsung.', 'An import is already in progress.'));
  const item=this.item(s,index);
  const f=await this.file(id,index);
  if(!f.mime.startsWith('video/')) throw new Error(this.db.uiText('Pemilihan frame atau potongan hanya tersedia untuk video.', 'Frame selection and trimming are available for video only.'));
  const duration=f.durationSeconds ?? item.durationSeconds;
  validateSelectionSeconds(options.kind,options.seconds,duration,this.db.appLocale());
  const dir=join(this.db.dir,'tmp','import',id);
  const output=join(dir,`selected-${randomUUID()}.${options.kind==='clip'?'mp4':'jpg'}`);
  let upload: Upload;
  const task=(async()=>{
   try {
    const seconds=await options.selectMedia({source:f.path,output,kind:options.kind,seconds:options.seconds,signal:s.controller.signal}) ?? options.seconds;
    s.controller.signal.throwIfAborted();
    const buffer=await readFile(output);
    const mime=sniffMediaBytes(buffer);
    if(options.kind==='frame' && !mime.startsWith('image/')) throw new Error(this.db.uiText('Hasil pemilihan frame bukan gambar.', 'The selected frame is not an image.'));
    if(options.kind==='clip' && !mime.startsWith('video/')) throw new Error(this.db.uiText('Hasil potongan bukan video.', 'The trimmed clip is not a video.'));
    const suffix=options.kind==='clip'?'potongan.mp4':'frame.jpg';
    const origin: Extract<UploadOrigin,{kind:'url'}>={kind:'url',url:s.url,...(options.kind==='clip'?{startSeconds:seconds}:{frameSeconds:seconds})};
    return await this.ingest(buffer,`${importStem(s.url,item.id)}-${suffix}`,origin);
   } finally {
    await rm(output,{force:true}).catch(()=>{});
   }
  })();
  s.active=task;
  try { upload=await task; } finally { delete s.active; }
  await this.cancel(id);
  return upload;
 }
 async cancel(id:string) { const s=this.session(id); this.sessions.delete(id); s.controller.abort(); try { await s.active; } catch { /* cancelled */ } await rm(join(this.db.dir,'tmp','import',id),{recursive:true,force:true}); }
 async status() { this.assertLocal(); return status(this.options); }
 async install() { this.assertLocal(); await install(this.options); return status(this.options); }
 async update() { this.assertLocal(); if(!await resolveYtdlp(this.options)) throw new Error(this.db.uiText('yt-dlp belum terpasang.', 'yt-dlp is not installed.')); return updateIfNewer(this.options); }
 async remove() { this.assertLocal(); await remove(this.options); }
}
