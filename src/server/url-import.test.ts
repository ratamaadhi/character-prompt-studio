import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { chmodSync, existsSync, mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sharp from 'sharp';
import { Store } from './store.server.ts';
import { Service } from './service.server.ts';
import { UrlImport } from './url-import.server.ts';

let dir:string, db:Store, service:Service, importer:UrlImport, jpeg:Buffer;
beforeEach(async()=>{
 dir=mkdtempSync(join(tmpdir(),'import-server-')); db=new Store(dir); service=new Service(db);
 jpeg=await sharp({create:{width:4,height:4,channels:3,background:'red'}}).jpeg().toBuffer();
 const bin=join(dir,'bin'); mkdirSync(bin); writeFileSync(join(bin,'image'),jpeg);
 writeFileSync(join(bin,'yt-dlp'),`#!/usr/bin/env node
const fs=require('node:fs'), path=require('node:path'), a=process.argv.slice(2);
if(a.includes('--dump-json')) console.log(JSON.stringify({id:'photo',thumbnail:'https://example.com/image'}));
else { if(process.env.FAKE_WAIT) {setTimeout(()=>{},10000);return;} fs.copyFileSync(path.join(__dirname,'image'),a[a.indexOf('-o')+1].replace('%(ext)s','heic')); console.log('progress: 42%'); }
`); chmodSync(join(bin,'yt-dlp'),0o755);
 writeFileSync(join(bin,'yt-dlp.json'),JSON.stringify({version:'2026.12.12',checkedAt:new Date().toISOString()}));
 importer=new UrlImport(db,(...args)=>service.ingest(...args),{dir:bin,fetch:vi.fn(async()=>new Response(new Uint8Array(jpeg),{headers:{'content-type':'image/jpeg'}})) as typeof fetch});
});
afterEach(()=>{delete process.env.PROMPT_STUDIO_HOSTED; delete process.env.FAKE_WAIT; db.db.close(); rmSync(dir,{recursive:true,force:true});});
async function start() { const result=await importer.start('https://example.com/post'); if(result.needsInstall) throw new Error('missing'); return result; }
describe('URL import sessions',()=>{
 it('detects content, preserves URL in gallery, and deduplicates',async()=>{
  const first=await start(); await importer.download(first.sessionId,1); const upload=await importer.finish(first.sessionId,1);
  expect(upload).toMatchObject({kind:'image',origin:{kind:'url',url:'https://example.com/post'}});
  expect(db.upload(upload.id).mime).toBe('image/jpeg'); expect(service.listGallery(false)[0]?.origin).toEqual(upload.origin);
  const second=await start(); await importer.download(second.sessionId,1); expect((await importer.finish(second.sessionId,1)).id).toBe(upload.id);
  expect(service.listGallery(false)).toHaveLength(1);
 });
 it('validates client provenance and detects a JPEG regardless of MIME',async()=>{
  const form=new FormData(); form.set('file',new File([new Uint8Array(jpeg)],'photo.heic',{type:'image/heic'})); form.set('origin',JSON.stringify({kind:'url',url:'https://example.com',frameSeconds:1.2}));
  expect((await service.upload(form)).origin).toMatchObject({kind:'url',frameSeconds:1.2});
  form.set('origin',JSON.stringify({kind:'generated',jobId:'x',panelIndex:0})); await expect(service.upload(form)).rejects.toThrow('Sumber URL');
  form.set('origin',JSON.stringify({kind:'url',url:'https://example.com',caption:'private'})); await expect(service.upload(form)).rejects.toThrow('Sumber URL');
 });
 it('only proxies thumbnails belonging to an inspected item',async()=>{
  const s=await start(); await expect(importer.thumbnail(s.sessionId,2)).rejects.toThrow('Item'); expect(importer.options.fetch).not.toHaveBeenCalled();
  expect((await importer.thumbnail(s.sessionId,1)).mimeType).toBe('image/jpeg'); await importer.cancel(s.sessionId);
 });
 it('cancels a running download and removes its folder',async()=>{
  const s=await start(); process.env.FAKE_WAIT='1'; const downloading=importer.download(s.sessionId,1); const rejected=expect(downloading).rejects.toBeDefined();
  await importer.cancel(s.sessionId); await rejected; expect(existsSync(join(dir,'tmp','import',s.sessionId))).toBe(false);
 });
 it('cleans abandoned sessions on Store open',()=>{
  const path=join(dir,'tmp','import','old'); mkdirSync(path,{recursive:true}); writeFileSync(join(path,'file'),'x');
  const reopened=new Store(dir); expect(existsSync(path)).toBe(false); reopened.db.close();
 });
 it('returns needs-install without contacting the network',async()=>{
  rmSync(join(dir,'bin','yt-dlp')); expect(await importer.start('https://example.com')).toEqual({needsInstall:true}); expect(importer.options.fetch).not.toHaveBeenCalled();
 });
 it('rejects every operation in hosted mode',async()=>{
  const s=await start(); process.env.PROMPT_STUDIO_HOSTED='1';
  for(const call of [()=>importer.start('https://example.com'),()=>importer.thumbnail(s.sessionId,1),()=>importer.download(s.sessionId,1),()=>importer.file(s.sessionId,1),()=>importer.finish(s.sessionId,1),()=>importer.cancel(s.sessionId),()=>importer.status(),()=>importer.install(),()=>importer.update(),()=>importer.remove()]) await expect(call()).rejects.toThrow('hosted');
  expect(()=>importer.progress(s.sessionId)).toThrow('hosted');
 });
});
