import { describe, it, expect } from 'vitest';
import { existsSync, mkdtempSync, mkdirSync, readdirSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { DatabaseSync } from 'node:sqlite';
import { join } from 'node:path';
import sharp from 'sharp';
import { Store } from './store.server.ts';
import { Service } from './service.server.ts';
import { PREVIEW_SIDE, previewUrl } from '../lib/media-url.ts';

describe('gallery',()=>{
 it('deduplicates uploads, restores trash, tracks use, and protects references',async()=>{
  const dir=mkdtempSync(join(tmpdir(),'gallery-')); const db=new Store(dir);
  try {
   const s=new Service(db,()=>({id:'codex',invoke:async()=>{throw new Error('test');}}));
   const bytes=await sharp({create:{width:2000,height:1000,channels:3,background:'#456789'}}).png().toBuffer();
   const form=()=>{const f=new FormData(); f.set('file',new File([new Uint8Array(bytes)],'test.png',{type:'image/png'})); return f;};
   const first=await s.upload(form()); expect(first.sha256).toHaveLength(64);
   expect((await s.upload(form())).id).toBe(first.id); expect(db.uploads()).toHaveLength(1);
   expect((await s.availableUploads([first.id])).map(u=>u.id)).toEqual([first.id]);
   expect(s.setUploadsTrashed([first.id,first.id],true)).toEqual([first.id]);
   expect(await s.availableUploads([first.id])).toEqual([]);
   const restored=await s.upload(form()); expect(restored.id).toBe(first.id); expect(restored.trashedAt).toBeUndefined();
   db.putUpload({view:{id:'available-video',kind:'video',name:'video',url:'/api/media/available-video'},original:db.upload(first.id).original,mime:'video/mp4'});
   expect((await s.availableUploads(['available-video'])).map(u=>u.id)).toEqual(['available-video']);
   s.setUploadsTrashed(['available-video'],true); expect(await s.availableUploads(['available-video'])).toEqual([]);
   const u=db.upload(first.id); u.view.lastUsedAt='2000-01-01T00:00:00.000Z'; db.saveUpload(u);
   const {jobId}=s.start({runner:{runnerId:'codex'},input:{menu:'character',uploadId:first.id,options:{}}});
   expect(db.upload(first.id).view.lastUsedAt! > '2000').toBe(true);
   expect(s.listGallery(false)[0]?.usedBy.jobs).toEqual([{id:jobId,number:1,busy:true}]);
   s.setUploadsTrashed([first.id],true);
   expect(await s.deleteUploads([first.id])).toEqual({deleted:[],rejected:[{id:first.id,reason:'In use by JOB 001'}]});
   const preview=await s.preview(first.id,PREVIEW_SIDE); const metadata=await sharp(preview.path).metadata();
   expect([metadata.format,metadata.width,metadata.height]).toEqual(['webp',1280,640]);
   expect(await s.preview(first.id,PREVIEW_SIDE)).toEqual(preview); expect(previewUrl(first.url)).toBe(`${first.url}?preview=1280`);
   for(let i=0;i<100 && db.job(jobId).status==='running';i++) await new Promise(resolve=>setTimeout(resolve,10));
   expect(db.job(jobId).status).not.toBe('running');
   const other=await sharp({create:{width:20,height:20,channels:3,background:'#abcdef'}}).png().toBuffer(); const next=new FormData(); next.set('file',new File([new Uint8Array(other)],'other.png',{type:'image/png'})); const second=await s.upload(next);
   db.saveCharacter({id:'saved',name:'Nala',identity:'x',sourceUpload:second,basePrompt:'b',sheetPrompt:'s',createdAt:'2022'}); s.setUploadsTrashed([second.id],true);
   expect(await s.deleteUploads([second.id])).toEqual({deleted:[],rejected:[{id:second.id,reason:'Used by saved character Nala'}]});
   db.deleteCharacter('saved'); expect(await s.deleteUploads([second.id])).toEqual({deleted:[second.id],rejected:[]}); expect(existsSync(join(dir,'media',second.id))).toBe(false);
   db.putUpload({view:{id:'video',kind:'video',name:'video',url:'/api/media/video'},original:'missing',mime:'video/mp4'}); await expect(s.preview('video',PREVIEW_SIDE)).rejects.toThrow('Previews are available for images only.');
  } finally {db.db.close(); rmSync(dir,{recursive:true,force:true});}
 });
 it('backs up and migrates duplicates once, rewriting all reference types and leaving missing files',()=>{
  const dir=mkdtempSync(join(tmpdir(),'gallery-migrate-')); let db=new Store(dir);
  try {
   for(const [id,date] of [['old','2020-01-01'],['duplicate','2021-01-01']] as const) {
    const folder=join(dir,'media',id); mkdirSync(folder,{recursive:true}); const original=join(folder,'original.png'); writeFileSync(original,'same bytes'); utimesSync(original,new Date(date),new Date(date));
    db.putUpload({view:{id,kind:'image',name:id,url:`/api/media/${id}`},original,mime:'image/png'});
   }
   db.putUpload({view:{id:'missing',kind:'image',name:'missing',url:'/api/media/missing'},original:join(dir,'missing'),mime:'image/png'});
   const dup=db.upload('duplicate').view;
   db.createJob({id:'job',menu:'composer',status:'done',createdAt:'2022-01-01T00:00:00.000Z',runner:{runnerId:'codex',label:'Codex'},input:{menu:'composer',images:[{label:'@image_1',uploadId:'duplicate'}],preset:'matching',mapping:{identity:'@image_1'}},uploads:[dup],panels:[],rawEdited:false});
   db.saveCharacter({id:'character',name:'Nala',identity:'x',sourceUpload:dup,basePrompt:'b',sheetPrompt:'s',createdAt:'2022'});
   db.db.exec('PRAGMA user_version=1'); db.db.close(); db=new Store(dir);
   expect(db.uploads().map(x=>x.view.id).sort()).toEqual(['missing','old']);
   const job=db.job('job'); expect(job.input.menu==='composer' && job.input.images[0]?.uploadId).toBe('old'); expect(job.uploads[0]?.url).toBe('/api/media/old');
   expect(db.character('character').sourceUpload.id).toBe('old'); expect(db.upload('old').view.lastUsedAt).toBe(job.createdAt);
   expect(db.upload('missing').view.sha256).toBeUndefined(); expect(existsSync(join(dir,'media','duplicate'))).toBe(false);
   expect(new Service(db).listGallery(false).find(x=>x.id==='old')?.usedBy.characters).toEqual([{id:'character',name:'Nala'}]);
   const backups=readdirSync(dir).filter(x=>/^studio\.sqlite\.bak-\d+-[0-9a-f]{8}$/.test(x)); expect(backups).toHaveLength(1);
   const backup=new DatabaseSync(join(dir,backups[0]!),{readOnly:true}); expect(backup.prepare('SELECT count(*) AS count FROM uploads').get()?.count).toBe(3); expect(backup.prepare('PRAGMA user_version').get()?.user_version).toBe(1); backup.close();
   const snapshot=JSON.stringify(db.uploads()); db.db.close(); db=new Store(dir); expect(JSON.stringify(db.uploads())).toBe(snapshot); expect(readdirSync(dir).filter(x=>/^studio\.sqlite\.bak-\d+-[0-9a-f]{8}$/.test(x))).toEqual(backups);
  } finally {db.db.close(); rmSync(dir,{recursive:true,force:true});}
 });
});

describe('gallery groups',()=>{
 it('follows the jobs until the user chooses, and can go back',async()=>{
  const dir=mkdtempSync(join(tmpdir(),'gallery-groups-')); const db=new Store(dir);
  try {
   const s=new Service(db);
   const bytes=await sharp({create:{width:8,height:8,channels:3,background:'#123456'}}).png().toBuffer();
   const upload=await s.ingest(bytes,'ref.png');
   const groups=()=>s.listGallery(false).map(({groups,groupsLocked})=>({groups,groupsLocked}))[0];
   db.createJob({id:'job',menu:'character',status:'done',createdAt:'2026-01-01T00:00:00.000Z',runner:{} as never,input:{menu:'character',uploadId:upload.id,options:{} as never},uploads:[upload],panels:[],rawEdited:false});
   expect(groups()).toEqual({groups:['identity'],groupsLocked:false});
   expect(s.setUploadGroups([upload.id],{add:'pose'})).toEqual([upload.id]);
   expect(groups()).toEqual({groups:['identity','pose'],groupsLocked:true});
   s.setUploadGroups([upload.id],{set:[]});
   expect(groups()).toEqual({groups:[],groupsLocked:true});
   s.setUploadGroups([upload.id],{set:null});
   expect(groups()).toEqual({groups:['identity'],groupsLocked:false});
   expect(()=>s.setUploadGroups([upload.id],{add:'background' as never})).toThrow();
  } finally {db.db.close(); rmSync(dir,{recursive:true,force:true});}
 });
});
