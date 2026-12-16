import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { existsSync, mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sharp from 'sharp';
import { randomUUID } from 'node:crypto';
import { Store } from './store.server.ts';
import { Service } from './service.server.ts';
import { UrlImport } from './url-import.server.ts';
import { writeFakeYtdlp } from '../core/media/__fixtures__/fake-ytdlp.ts';

let dir:string, db:Store, service:Service, importer:UrlImport, jpeg:Buffer, launcher:string;
beforeEach(async()=>{
 dir=mkdtempSync(join(tmpdir(),'import-server-')); db=new Store(dir); service=new Service(db);
 jpeg=await sharp({create:{width:4,height:4,channels:3,background:'red'}}).jpeg().toBuffer();
 const bin=join(dir,'bin'); mkdirSync(bin); writeFileSync(join(bin,'image'),jpeg);
 launcher=await writeFakeYtdlp(bin,`const fs=require('node:fs'), path=require('node:path'), a=process.argv.slice(2);
if(a.includes('--dump-json')) { fs.writeFileSync(path.join(__dirname,'inspected'),''); if(process.env.FAKE_INSPECT_WAIT) {setTimeout(()=>{},10000);return;} console.log(JSON.stringify({id:'photo',thumbnail:'https://example.com/image'})); }
else { if(process.env.FAKE_WAIT) {setTimeout(()=>{},10000);return;} fs.copyFileSync(path.join(__dirname,'image'),a[a.indexOf('-o')+1].replace('%(ext)s','heic')); console.log('progress: 42%'); }
`);
 writeFileSync(join(bin,'yt-dlp.json'),JSON.stringify({version:'2026.12.12',checkedAt:new Date().toISOString()}));
 importer=new UrlImport(db,(...args)=>service.ingest(...args),{dir:bin,fetch:vi.fn(async()=>new Response(new Uint8Array(jpeg),{headers:{'content-type':'image/jpeg'}})) as typeof fetch});
});
afterEach(()=>{delete process.env.PROMPT_STUDIO_HOSTED; delete process.env.FAKE_WAIT; delete process.env.FAKE_INSPECT_WAIT; db.db.close(); rmSync(dir,{recursive:true,force:true});});
async function start() { const sessionId=randomUUID(), result=await importer.start('https://example.com/post',sessionId); if(result.needsInstall) throw new Error('missing'); return {...result,sessionId}; }
describe('URL import sessions',()=>{
 it('detects content, preserves URL in gallery, and deduplicates',async()=>{
  const first=await start(); await importer.download(first.sessionId,1); const upload=await importer.finish(first.sessionId,1);
  expect(upload).toMatchObject({kind:'image',name:'example.com-photo.jpg',origin:{kind:'url',url:'https://example.com/post'}});
  expect(db.upload(upload.id).mime).toBe('image/jpeg'); expect(service.listGallery(false)[0]?.origin).toEqual(upload.origin);
  const second=await start(); await importer.download(second.sessionId,1); expect((await importer.finish(second.sessionId,1)).id).toBe(upload.id);
  expect(service.listGallery(false)).toHaveLength(1);
 });
 it('validates client provenance and detects a JPEG regardless of MIME',async()=>{
  const form=new FormData(); form.set('file',new File([new Uint8Array(jpeg)],'photo.heic',{type:'image/heic'})); form.set('origin',JSON.stringify({kind:'url',url:'https://example.com',frameSeconds:1.2}));
  expect((await service.upload(form)).origin).toMatchObject({kind:'url',frameSeconds:1.2});
  form.set('origin',JSON.stringify({kind:'generated',jobId:'x',panelIndex:0})); await expect(service.upload(form)).rejects.toThrow(/source URL|Sumber URL/);
  form.set('origin',JSON.stringify({kind:'url',url:'https://example.com',caption:'private'})); await expect(service.upload(form)).rejects.toThrow(/source URL|Sumber URL/);
 });
 it('only proxies thumbnails belonging to an inspected item',async()=>{
  const s=await start(); await expect(importer.thumbnail(s.sessionId,2)).rejects.toThrow('Import item not found.'); expect(importer.options.fetch).not.toHaveBeenCalled();
  expect((await importer.thumbnail(s.sessionId,1)).mimeType).toBe('image/jpeg'); await importer.cancel(s.sessionId);
 });
 it('cancels a running download and removes its folder',async()=>{
  const s=await start(); process.env.FAKE_WAIT='1'; const downloading=importer.download(s.sessionId,1); const rejected=expect(downloading).rejects.toBeDefined();
  await importer.cancel(s.sessionId); await rejected; expect(existsSync(join(dir,'tmp','import',s.sessionId))).toBe(false);
 });
 it('cancels while the post is still being read',async()=>{
  process.env.FAKE_INSPECT_WAIT='1'; const sessionId=randomUUID(); const starting=importer.start('https://example.com/post',sessionId); const rejected=expect(starting).rejects.toBeDefined();
  await new Promise(r=>setTimeout(r,100)); await importer.cancel(sessionId); await rejected; expect(existsSync(join(dir,'tmp','import',sessionId))).toBe(false);
 });
 it('cancels during the update check without starting inspection',async()=>{
  writeFileSync(join(dir,'bin','yt-dlp.json'),JSON.stringify({version:'2026.12.12',checkedAt:'2000-01-01T00:00:00Z'}));
  vi.mocked(importer.options.fetch!).mockImplementationOnce((_url,init)=>new Promise((_,reject)=>init?.signal?.addEventListener('abort',()=>reject(init.signal!.reason))));
  const sessionId=randomUUID(); const starting=importer.start('https://example.com/post',sessionId); const rejected=expect(starting).rejects.toBeDefined();
  await new Promise(r=>setTimeout(r,50)); await importer.cancel(sessionId); await rejected;
  expect(existsSync(join(dir,'bin','inspected'))).toBe(false); expect(existsSync(join(dir,'tmp','import',sessionId))).toBe(false);
 });
 it('rejects a malformed or reused session id',async()=>{
  await expect(importer.start('https://example.com','../x')).rejects.toThrow('The import session is invalid.'); const s=await start(); await expect(importer.start('https://example.com',s.sessionId)).rejects.toThrow('The import session is invalid.');
 });
 it('imports when the daily update check fails',async()=>{
  writeFileSync(join(dir,'bin','yt-dlp.json'),JSON.stringify({version:'2026.12.12',checkedAt:'2000-01-01T00:00:00Z'})); vi.mocked(importer.options.fetch!).mockRejectedValueOnce(new Error('offline'));
  expect((await start()).items).toHaveLength(1);
 });
 it('refuses a thumbnail that is not an image',async()=>{
  const s=await start(); vi.mocked(importer.options.fetch!).mockResolvedValueOnce(new Response('<html>',{headers:{'content-type':'text/html'}})); await expect(importer.thumbnail(s.sessionId,1)).rejects.toThrow('The thumbnail could not be loaded.');
 });
 it('cleans abandoned sessions on Store open',()=>{
  const path=join(dir,'tmp','import','old'); mkdirSync(path,{recursive:true}); writeFileSync(join(path,'file'),'x');
  const reopened=new Store(dir); expect(existsSync(path)).toBe(false); reopened.db.close();
 });
 it('returns needs-install without contacting the network',async()=>{
  rmSync(launcher); expect(await importer.start('https://example.com',randomUUID())).toEqual({needsInstall:true}); expect(importer.options.fetch).not.toHaveBeenCalled();
 });
 it('rejects every operation in hosted mode',async()=>{
  const s=await start(); process.env.PROMPT_STUDIO_HOSTED='1';
  for(const call of [()=>importer.start('https://example.com',randomUUID()),()=>importer.thumbnail(s.sessionId,1),()=>importer.download(s.sessionId,1),()=>importer.file(s.sessionId,1),()=>importer.finish(s.sessionId,1),()=>importer.cancel(s.sessionId),()=>importer.status(),()=>importer.install(),()=>importer.update(),()=>importer.remove()]) await expect(call()).rejects.toThrow('hosted');
  expect(()=>importer.progress(s.sessionId)).toThrow('hosted');
 });
});
