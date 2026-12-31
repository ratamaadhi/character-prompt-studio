import { posterAnalysis } from '../core/prompt/__fixtures__/reverse.ts';
import { describe, it, expect, vi } from 'vitest';
import { mkdtempSync, rmSync, statSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Store, maskKey } from './store.server.ts';
import { Service } from './service.server.ts';
import { promptTextHash } from '../core/prompt/shared.ts';
import type { RunnerAdapter } from '../core/runner/types.ts';
import { checkFfmpeg } from '../core/media/frames.ts';
import { execFileSync } from 'node:child_process';

const sample = {identity:{descriptor:'The subject',pronoun:'they',identityString:'an adult',traitString:'dark hair',referenceType:'photo'},variants:[{poseLead:'standing',poseDetail:'arms relaxed',camera:''}],outfit:['a shirt'],scene:{verb:'features',objects:['a wall']},light:{description:'daylight',grade:'natural'},direction:'',warnings:[],refusal:null};

it('snapshots diagnostic language when each job starts and keeps existing diagnostic text', async () => {
 const dir = mkdtempSync(join(tmpdir(), 'studio-language-'));
 const db = new Store(dir);
 try {
  expect(db.appLocale()).toBe('en');
  db.putUpload({view:{id:'image',kind:'image',name:'image.jpg',url:'/api/media/image'},original:'/tmp/image.jpg',mime:'image/jpeg',prepared:{path:'/tmp/image.jpg',mimeType:'image/jpeg'}});
  const systems: string[] = [];
  const studio = new Service(db, () => ({ id: 'codex', invoke: async (request) => {
   const system = request.system ?? '';
   systems.push(system);
   const warning = system.includes('Indonesian (Bahasa Indonesia)') ? 'Cahaya kurang jelas.' : 'The lighting is unclear.';
   return { output: { ...sample, warnings: [warning] } };
  } }));
  const request = { runner: { runnerId: 'codex' }, input: {
   menu: 'composer', images: [{ label: '@image_1', uploadId: 'image' }], preset: 'matching', mapping: { identity: '@image_1' },
  } } as const;
  const english = studio.start({ ...request, input: { ...request.input, images: [...request.input.images] } });
  db.setAppLocale('id');
  const indonesian = studio.start({ ...request, input: { ...request.input, images: [...request.input.images] } });
  await viWait(() => db.jobs().every((job) => job.status === 'done'));
  expect(systems).toEqual(expect.arrayContaining([
   expect.stringContaining('warnings, written in English'),
   expect.stringContaining('warnings, written in Indonesian'),
  ]));
  const englishJob = studio.db.job(english.jobId);
  const indonesianJob = studio.db.job(indonesian.jobId);
  expect(englishJob.result?.warnings).toContain('The lighting is unclear.');
  expect(indonesianJob.result?.warnings).toContain('Cahaya kurang jelas.');
  expect(englishJob.panels).toEqual(indonesianJob.panels);
  const reopened = new Store(dir);
  try {
   expect(reopened.appLocale()).toBe('id');
   expect(reopened.job(english.jobId).result?.warnings).toContain('The lighting is unclear.');
  } finally { reopened.db.close(); }
 } finally { db.db.close(); rmSync(dir, { recursive: true, force: true }); }
});

describe('server persistence and jobs',()=>{
 it('masks and stores keys separately from returned data and SQLite',()=>{const dir=mkdtempSync(join(tmpdir(),'studio-test-')); try {const db=new Store(dir); const key='sk-super-secret-1234'; const view=db.saveConnection({name:'Test',baseUrl:'https://example.test/v1',defaultModel:'model',apiKey:key}); expect(maskKey(key)).toBe('sk-…1234'); expect(maskKey('1234')).toBe('…'); expect(JSON.stringify([view,db.views()])).not.toContain(key); if(process.platform!=='win32') expect(statSync(join(dir,'connections.json')).mode & 0o777).toBe(0o600); // Windows does not implement POSIX mode bits.
 expect(readFileSync(join(dir,'studio.sqlite')).includes(Buffer.from(key))).toBe(false); db.db.close(); } finally {rmSync(dir,{recursive:true,force:true});}});
 it('runs, edits, copies and duplicates job data through an injected adapter',async()=>{const dir=mkdtempSync(join(tmpdir(),'studio-test-')); try {const db=new Store(dir); const secret='sk-very-secret-1234'; db.saveConnection({name:'Test',baseUrl:'https://example.test',defaultModel:'model',apiKey:secret}); db.putUpload({view:{id:'image',kind:'image',name:'image.jpg',url:'/api/media/image'},original:'/tmp/image.jpg',mime:'image/jpeg',prepared:{path:'/tmp/image.jpg',mimeType:'image/jpeg'}}); const adapter:RunnerAdapter={id:'codex',invoke:async()=>({output:{...sample,direction:secret},usage:{inputTokens:1}})}; const s=new Service(db,()=>adapter); const request={runner:{runnerId:'codex' as const},input:{menu:'composer' as const,images:[{label:'@image_1' as const,uploadId:'image'}],preset:'matching' as const,mapping:{identity:'@image_1' as const}}}; const {jobId}=s.start(request); expect(db.job(jobId).status).toBe('running'); await viWait(()=>db.job(jobId).status!=='running'); const job=db.job(jobId); expect(job.status).toBe('done'); expect(job.number).toBe(1); expect(job.usage?.inputTokens).toBe(1); expect(JSON.stringify(job)).not.toContain(secret); expect(s.panel(jobId,0,'custom').rawEdited).toBe(true); expect(s.panel(jobId,0).panels[0]?.copiedAt).toBeTruthy(); expect(s.start({runner:job.runner,input:job.input}).jobId).not.toBe(jobId); await viWait(()=>db.jobs().every(x=>x.status!=='running')); expect(db.jobs()[0]?.number).toBe(2); db.db.close(); } finally {rmSync(dir,{recursive:true,force:true});}});
});
it('freezes the saved identity on the job so edits survive deleting the character',async()=>{const dir=mkdtempSync(join(tmpdir(),'studio-test-')); try {const db=new Store(dir); db.putUpload({view:{id:'image',kind:'image',name:'image.jpg',url:'/api/media/image'},original:'/tmp/image.jpg',mime:'image/jpeg',prepared:{path:'/tmp/image.jpg',mimeType:'image/jpeg'}}); db.saveCharacter({id:'nala',name:'Nala',identity:'frozen nala identity',sourceUpload:db.upload('image').view,basePrompt:'b',sheetPrompt:'s',createdAt:new Date().toISOString()}); const adapter:RunnerAdapter={id:'codex',invoke:async()=>({output:sample})}; const s=new Service(db,()=>adapter); const {jobId}=s.start({runner:{runnerId:'codex'},input:{menu:'composer',images:[{label:'@image_1',uploadId:'image'}],preset:'matching',mapping:{identity:'@image_1'},savedCharacterId:'nala'}}); await viWait(()=>db.job(jobId).status!=='running'); expect(db.job(jobId).panels[0]?.text).toContain('frozen nala identity'); db.deleteCharacter('nala'); const edited=await s.update(jobId,db.job(jobId).analysis); expect(edited.panels[0]?.text).toContain('frozen nala identity'); const dup=s.start({runner:edited.runner,input:edited.input}); await viWait(()=>db.job(dup.jobId).status!=='running'); expect(db.job(dup.jobId).panels[0]?.text).toContain('frozen nala identity'); db.db.close(); } finally {rmSync(dir,{recursive:true,force:true});}});
it('cancels a running job that no process owns, and flags refusals in the list',async()=>{const dir=mkdtempSync(join(tmpdir(),'studio-test-')); try {const db=new Store(dir); db.createJob({id:'orphan',menu:'composer',status:'running',createdAt:new Date().toISOString(),runner:{runnerId:'codex',label:'Codex'},input:{menu:'composer',images:[],preset:'matching',mapping:{identity:'@image_1'}},uploads:[],panels:[],rawEdited:false}); db.putUpload({view:{id:'image',kind:'image',name:'image.jpg',url:'/api/media/image'},original:'/tmp/image.jpg',mime:'image/jpeg',prepared:{path:'/tmp/image.jpg',mimeType:'image/jpeg'}}); const adapter:RunnerAdapter={id:'codex',invoke:async()=>({output:{...sample,refusal:'Ditolak untuk uji.'}})}; const s=new Service(db,()=>adapter); const cancelled=s.cancel('orphan'); expect(cancelled.status).toBe('cancelled'); expect(cancelled.error?.message).toBe('Job dibatalkan.'); const {jobId}=s.start({runner:{runnerId:'codex'},input:{menu:'composer',images:[{label:'@image_1',uploadId:'image'}],preset:'matching',mapping:{identity:'@image_1'}}}); await viWait(()=>db.job(jobId).status!=='running'); expect(s.list().map(j=>[j.id,!!j.refused])).toEqual([[jobId,true],['orphan',false]]); db.db.close(); } finally {rmSync(dir,{recursive:true,force:true});}});
it('archives and restores finished jobs, leaves running ones, and survives a later save',()=>{const dir=mkdtempSync(join(tmpdir(),'studio-test-')); try {const db=new Store(dir); const make=(id:string,status:'running'|'done')=>db.createJob({id,menu:'composer',status,createdAt:new Date().toISOString(),runner:{runnerId:'codex',label:'Codex'},input:{menu:'composer',images:[],preset:'matching',mapping:{identity:'@image_1'}},uploads:[],panels:[{index:0,text:'p',edited:false}],rawEdited:false}); make('done','done'); make('busy','running'); const s=new Service(db); expect(s.setArchived(['done','busy','done'],true)).toEqual(['done']); expect(s.setArchived(['done'],true)).toEqual([]); s.panel('done',0,'edited after archiving'); expect(s.list().map(j=>[j.id,!!j.archived])).toEqual([['busy',false],['done',true]]); expect(s.setArchived(['done','busy'],false)).toEqual(['done']); expect(s.list().some(j=>j.archived)).toBe(false); db.db.close(); } finally {rmSync(dir,{recursive:true,force:true});}});
async function viWait(predicate:()=>boolean) { for(let i=0;i<100 && !predicate();i++) await new Promise(r=>setTimeout(r,10)); expect(predicate()).toBe(true); }
describe('runner model list', () => {
 it('lists once, keeps used ids, and lists again on refresh', async () => {
  const dir=mkdtempSync(join(tmpdir(),'studio-test-'));
  try {
   const db=new Store(dir); const connection=db.saveConnection({name:'Test',baseUrl:'https://example.test/v1',defaultModel:'chosen',apiKey:'sk-test-1234'});
   let calls=0;
   const s=new Service(db,undefined,async (_runner,options)=>{ if(options?.connection?.apiKey==='sk-test-1234') calls++; return [{id:'listed',label:'Listed'}]; });
   const models=async(refresh?:boolean)=>(await s.choices(refresh)).find(c=>c.connectionId===connection.id)!.models.map(m=>m.id);
   expect(await models()).toEqual(['','chosen','listed']);
   await models(); expect(calls).toBe(1);
   await models(true); expect(calls).toBe(2);
   db.db.close();
  } finally {rmSync(dir,{recursive:true,force:true});}
 });
});

describe('media files',()=>{
 it('serves a cached WebP thumbnail for images and the original otherwise',async()=>{
  const dir=mkdtempSync(join(tmpdir(),'studio-test-'));
  try {
   const db=new Store(dir); const s=new Service(db);
   const {default:sharp}=await import('sharp');
   const original=join(dir,'photo.jpg'); await sharp({create:{width:1600,height:1200,channels:3,background:'#808080'}}).jpeg().toFile(original);
   const broken=join(dir,'broken.jpg'); writeFileSync(broken,'not an image');
   const clip=join(dir,'clip.mp4'); writeFileSync(clip,'video bytes');
   db.putUpload({view:{id:'photo',kind:'image',name:'photo.jpg',url:'/api/media/photo'},original,mime:'image/jpeg'});
   db.putUpload({view:{id:'broken',kind:'image',name:'broken.jpg',url:'/api/media/broken'},original:broken,mime:'image/jpeg'});
   db.putUpload({view:{id:'clip',kind:'video',name:'clip.mp4',url:'/api/media/clip'},original:clip,mime:'video/mp4'});
   expect(await s.media('photo')).toEqual({path:original,mime:'image/jpeg',size:statSync(original).size});
   const thumb=await s.media('photo',480);
   expect(thumb).toMatchObject({path:join(dir,'media','photo','thumb-480.webp'),mime:'image/webp'});
   expect(thumb.size).toBeLessThan(statSync(original).size);
   expect(await s.media('broken',480)).toEqual({path:broken,mime:'image/jpeg',size:12});
   await expect(s.media('clip',480)).rejects.toThrow();
   expect(await s.media('clip')).toEqual({path:clip,mime:'video/mp4',size:11});
   await expect(s.media('missing')).rejects.toThrow();
   db.db.close();
  } finally {rmSync(dir,{recursive:true,force:true});}
 });
 it('lazily generates and reuses video posters',async(ctx)=>{
  const ffmpeg=await checkFfmpeg(); if(!ffmpeg.available) { ctx.skip(); return; }
  const dir=mkdtempSync(join(tmpdir(),'studio-video-test-')); const db=new Store(dir);
  try {
   const clip=join(dir,'clip.mp4');
   execFileSync(ffmpeg.ffmpegPath!,['-y','-v','error','-f','lavfi','-i','color=blue:size=640x360:rate=25:duration=1','-pix_fmt','yuv420p',clip]);
   db.putUpload({view:{id:'video',kind:'video',name:'clip.mp4',url:'/api/media/video'},original:clip,mime:'video/mp4'});
   const s=new Service(db); const [a,b]=await Promise.all([s.media('video',480),s.media('video',480)]);
   expect(a).toEqual(b); expect(a).toMatchObject({path:join(dir,'media','video','thumb-480.webp'),mime:'image/webp'});
   const {default:sharp}=await import('sharp'); expect(await sharp(readFileSync(a.path)).metadata()).toMatchObject({format:'webp',width:640,height:360});
   expect(statSync(join(dir,'media','video','poster.jpg')).size).toBeGreaterThan(0);
   expect(await s.media('video')).toMatchObject({path:clip,mime:'video/mp4'});
   expect(await s.media('video',480)).toEqual(a);
  } finally {db.db.close(); rmSync(dir,{recursive:true,force:true});}
 });
});

describe('Reverse content', () => {
 const adaptation = {
  replaced: [{ id: 'field:0', value: 'sate padang' }],
  items: [{ id: 'field:1', action: 'rewrite', value: 'SATE PADANG' }, { id: 'field:2', action: 'keep', value: '' }, { id: 'detail:0', action: 'drop', value: '' }, { id: 'detail:1', action: 'keep', value: '' }],
  refusal: null as string | null,
 };
 async function setup(output: () => unknown = () => adaptation, analysis: unknown = posterAnalysis) {
  const dir = mkdtempSync(join(tmpdir(), 'reverse-content-')), db = new Store(dir);
  db.putUpload({ view: { id: 'image', kind: 'image', name: 'image.jpg', url: '/api/media/image' }, original: '/tmp/image.jpg', mime: 'image/jpeg', prepared: { path: '/tmp/image.jpg', mimeType: 'image/jpeg' } });
  const requests: Parameters<RunnerAdapter['invoke']>[0][] = [];
  const s = new Service(db, () => ({ id: 'codex', invoke: async (req) => { requests.push(req); return { output: req.schemaName === 'reverse_analysis' ? analysis : output() }; } }));
  const { jobId } = s.start({ runner: { runnerId: 'codex' }, input: { menu: 'reverse', uploadId: 'image', options: {} } });
  await vi.waitFor(() => expect(db.job(jobId).status).toBe('done'));
  return { db, s, jobId, requests, close: () => { db.db.close(); rmSync(dir, { recursive: true, force: true }); } };
 }

 it('makes one prompt, then rewrites it around the replaced content and back', async () => {
  const t = await setup();
  try {
   const original = t.db.job(t.jobId);
   expect(original.panels).toMatchObject([{ index: 3, edited: false }]);
   expect(original.panels[0]?.text).toContain('seafood fried rice');
   t.s.panel(t.jobId, 3); t.s.panel(t.jobId, 3, 'manual');

   const job = await t.s.setReverseContent(t.jobId, { 'field:0': 'sate padang' });
   expect(job.panels).toMatchObject([{ index: 3, edited: false, copiedAt: expect.any(String) }]);
   expect(job.panels[0]?.text).toContain('reading "SATE PADANG"');
   expect(job.panels[0]?.text).not.toContain('fried');
   expect(t.requests[1]?.images).toEqual([]);
   expect((await t.s.reverseContent(t.jobId)).map((item) => item.state)).toEqual(['user', 'ai', 'original', 'removed', 'original', 'removed']);

   await t.s.setReverseContent(t.jobId, { 'field:0': 'sate padang', 'detail:1': '' });
   expect(t.requests).toHaveLength(2);
   const reset = await t.s.setReverseContent(t.jobId, {});
   expect(reset.panels[0]?.text).toBe(original.panels[0]?.text);
   expect(t.requests).toHaveLength(2);
  } finally { t.close(); }
 });

 it('keeps the job as it was when the runner refuses, the edit is invalid or the content changed meanwhile', async () => {
  let output: () => unknown = () => ({ ...adaptation, refusal: 'not allowed' });
  const t = await setup(() => output());
  try {
   const before = t.db.job(t.jobId);
   await expect(t.s.setReverseContent(t.jobId, { 'field:0': 'x' })).rejects.toThrow('Request refused: not allowed');
   await expect(t.s.setReverseContent(t.jobId, { 'field:9': 'x' })).rejects.toThrow('Unknown content');
   expect(t.db.job(t.jobId)).toEqual(before);
   output = () => {
    const other = t.db.job(t.jobId);
    if (other.input.menu === 'reverse') other.input.options.content = { 'field:2': { text: '99K', by: 'user' } };
    t.db.saveJob(other);
    return adaptation;
   };
   await expect(t.s.setReverseContent(t.jobId, { 'field:0': 'x' })).rejects.toThrow('changed while its content was processing');
   expect(t.db.job(t.jobId).input).toMatchObject({ options: { content: { 'field:2': { text: '99K' } } } });
   output = () => { t.s.panel(t.jobId, 3, 'typed meanwhile'); return adaptation; };
   await expect(t.s.setReverseContent(t.jobId, { 'field:0': 'x' })).rejects.toThrow('changed while its content was processing');
   expect(t.db.job(t.jobId).panels[0]?.text).toBe('typed meanwhile');
  } finally { t.close(); }
 });

 it('starts a new analysis from the image alone', async () => {
  const t = await setup();
  try {
   const { jobId } = t.s.start({ runner: { runnerId: 'codex' }, input: { menu: 'reverse', uploadId: 'image', options: { ownBrand: true, agentNotes: ' look ', content: { 'field:0': { text: 'x', by: 'user' } }, parts: {} } } } as never);
   expect(t.db.job(jobId).input).toEqual({ menu: 'reverse', uploadId: 'image', options: { ownBrand: true, agentNotes: 'look' } });
   await vi.waitFor(() => expect(t.db.job(jobId).status).toBe('done'));
  } finally { t.close(); }
 });

 it('leaves jobs of the older Reverse usable but not editable', async () => {
  const t = await setup();
  try {
   const old = { ...t.db.job(t.jobId), analysis: { kind: 'photo', anchors: [] }, panels: [0, 1, 2].map((index) => ({ index, text: `p${index}`, edited: false })) };
   t.db.saveJob(old);
   await expect(t.s.setReverseContent(t.jobId, {})).rejects.toThrow('older Reverse');
   await expect(t.s.regenerate(t.jobId, 'style')).rejects.toThrow('no slots');
   expect(t.s.panel(t.jobId, 2, 'edited').panels[2]).toMatchObject({ text: 'edited', edited: true });
  } finally { t.close(); }
 });

 it('keeps the warning language of the job and drops warnings that no longer apply', async () => {
  const t = await setup();
  try {
   const job = t.db.job(t.jobId);
   t.db.saveJob({ ...job, locale: 'id', warningProvenance: { computed: job.result!.warnings! }, result: { ...job.result!, warnings: [...job.result!.warnings!, 'Stored diagnostic.'] } });
   const same = await t.s.setReverseContent(t.jobId, { 'detail:1': 'PESAN' });
   expect(same.result?.warnings).toEqual([expect.stringContaining('Merek dibuang dari prompt: Warung Jaya.'), 'Stored diagnostic.']);
   const retyped = await t.s.setReverseContent(t.jobId, { 'detail:2': 'Toko Kita' });
   expect(retyped.result?.warnings).toEqual(['Stored diagnostic.']);
  } finally { t.close(); }
 });
});

it('keeps Composer regeneration in the draft until an explicit save', async () => {
 const dir=mkdtempSync(join(tmpdir(),'studio-draft-'));
 try {
  const db=new Store(dir);
  db.putUpload({view:{id:'image',kind:'image',name:'image.jpg',url:'/api/media/image'},original:'/tmp/image.jpg',mime:'image/jpeg',prepared:{path:'/tmp/image.jpg',mimeType:'image/jpeg'}});
  db.createJob({id:'job',menu:'composer',status:'done',createdAt:new Date().toISOString(),runner:{runnerId:'codex',label:'Codex'},input:{menu:'composer',images:[{label:'@image_1',uploadId:'image'}],preset:'matching',mapping:{identity:'@image_1'}},uploads:[],analysis:sample,panels:[{index:0,text:'manual',edited:true}],rawEdited:true});
  const s=new Service(db,()=>({id:'codex',invoke:async()=>({output:{outfit:['new jacket'],refusal:null}})}));
  const before=db.job('job');
  const regenerated=await s.composerDraftRegenerate('job','outfit',{...sample,direction:'unsaved edit'});
  expect(regenerated.outfit).toEqual(['new jacket']);
  expect(regenerated.direction).toBe('unsaved edit');
  expect(db.job('job')).toEqual(before);
  const saved=await s.update('job',regenerated);
  expect((saved.analysis as typeof sample).outfit).toEqual(['new jacket']);
  expect(saved.rawEdited).toBe(false);
  db.db.close();
 } finally { rmSync(dir,{recursive:true,force:true}); }
});

it('rejects a Composer regeneration the runner refused, leaving the job untouched', async () => {
 const dir=mkdtempSync(join(tmpdir(),'studio-draft-refused-'));
 try {
  const db=new Store(dir);
  db.putUpload({view:{id:'image',kind:'image',name:'image.jpg',url:'/api/media/image'},original:'/tmp/image.jpg',mime:'image/jpeg',prepared:{path:'/tmp/image.jpg',mimeType:'image/jpeg'}});
  db.createJob({id:'job',menu:'composer',status:'done',createdAt:new Date().toISOString(),runner:{runnerId:'codex',label:'Codex'},input:{menu:'composer',images:[{label:'@image_1',uploadId:'image'}],preset:'matching',mapping:{identity:'@image_1'}},uploads:[],analysis:sample,panels:[{index:0,text:'p',edited:false}],rawEdited:false});
  const s=new Service(db,()=>({id:'codex',invoke:async()=>({output:{outfit:[],refusal:'Tidak bisa memproses gambar ini.'}})}));
  const before=db.job('job');
  await expect(s.composerDraftRegenerate('job','outfit',sample)).rejects.toThrow();
  expect(db.job('job')).toEqual(before);
  db.db.close();
 } finally { rmSync(dir,{recursive:true,force:true}); }
});

it('stores copiedHash on markCopied and preserves it across text and block edits', async () => {
 const dir=mkdtempSync(join(tmpdir(),'studio-copy-hash-'));
 try {
  const db=new Store(dir);
  db.putUpload({view:{id:'image',kind:'image',name:'image.jpg',url:'/api/media/image'},original:'/tmp/image.jpg',mime:'image/jpeg',prepared:{path:'/tmp/image.jpg',mimeType:'image/jpeg'}});
  db.createJob({id:'job',menu:'composer',status:'done',createdAt:new Date().toISOString(),runner:{runnerId:'codex',label:'Codex'},input:{menu:'composer',images:[{label:'@image_1',uploadId:'image'}],preset:'matching',mapping:{identity:'@image_1'}},uploads:[],analysis:sample,panels:[{index:0,text:'initial prompt',edited:false}],rawEdited:false});
  db.createJob({id:'legacy',menu:'composer',status:'done',createdAt:new Date().toISOString(),runner:{runnerId:'codex',label:'Codex'},input:{menu:'composer',images:[{label:'@image_1',uploadId:'image'}],preset:'matching',mapping:{identity:'@image_1'}},uploads:[],analysis:sample,panels:[{index:0,text:'legacy prompt',edited:false,copiedAt:'2026-12-01T00:00:00.000Z'}],rawEdited:false});
  const s=new Service(db);

  const copied=s.panel('job',0);
  expect(copied.panels[0]?.copiedAt).toBeTruthy();
  expect(copied.panels[0]?.copiedHash).toBe(promptTextHash('initial prompt'));

  const editedText=s.panel('job',0,'edited prompt');
  expect(editedText.panels[0]?.copiedHash).toBe(promptTextHash('initial prompt'));
  expect(editedText.panels[0]?.copiedHash).not.toBe(promptTextHash(editedText.panels[0]!.text));

  const updatedBlock=await s.update('job',{...sample,direction:'new direction'});
  expect(updatedBlock.panels[0]?.copiedAt).toBe(copied.panels[0]?.copiedAt);
  expect(updatedBlock.panels[0]?.copiedHash).toBe(promptTextHash('initial prompt'));
  expect(updatedBlock.panels[0]?.copiedHash).not.toBe(promptTextHash(updatedBlock.panels[0]!.text));

  const recopied=s.panel('job',0);
  expect(recopied.panels[0]?.copiedHash).toBe(promptTextHash(recopied.panels[0]!.text));

  const legacyReopened=db.job('legacy');
  expect(legacyReopened.panels[0]?.copiedAt).toBe('2026-12-01T00:00:00.000Z');
  expect(legacyReopened.panels[0]?.copiedHash).toBeUndefined();
  const legacyUpdated=await s.update('legacy',sample);
  expect(legacyUpdated.panels[0]?.copiedAt).toBe('2026-12-01T00:00:00.000Z');
  expect(legacyUpdated.panels[0]?.copiedHash).toBeUndefined();
  db.db.close();
 } finally { rmSync(dir,{recursive:true,force:true}); }
});

it('previews Composer draft assembly without saving the job or invoking the runner', async () => {
 const dir=mkdtempSync(join(tmpdir(),'studio-preview-'));
 try {
  const db=new Store(dir);
  db.putUpload({view:{id:'image',kind:'image',name:'image.jpg',url:'/api/media/image'},original:'/tmp/image.jpg',mime:'image/jpeg',prepared:{path:'/tmp/image.jpg',mimeType:'image/jpeg'}});
  db.createJob({id:'job',menu:'composer',status:'done',createdAt:new Date().toISOString(),runner:{runnerId:'codex',label:'Codex'},input:{menu:'composer',images:[{label:'@image_1',uploadId:'image'}],preset:'matching',mapping:{identity:'@image_1'}},uploads:[],analysis:sample,panels:[{index:0,text:'saved panel',edited:true}],rawEdited:true});
  const adapter:RunnerAdapter={id:'codex',invoke:async()=>{throw new Error('runner must not be called');}};
  const s=new Service(db,()=>adapter);
  const before=db.job('job');

  const longOutfit=Array.from({length:90},(_,i)=>`item${i}`).join(' ');
  const preview=await s.composerPreview('job',{...sample,outfit:[longOutfit],direction:'Add hat'});
  expect(preview.prompts).toHaveLength(1);
  expect(preview.prompts[0]).toContain('Add hat');
  expect(preview.warnings.some((w)=>w.includes('Block Outfit was trimmed'))).toBe(true);
  expect(db.job('job')).toEqual(before);

  await expect(s.composerPreview('job',{...sample,direction:'Use @image_9'})).rejects.toThrow(/Unknown attachment: @image_9/);
  await expect(s.update('job',{...sample,direction:'Use @image_9'})).rejects.toThrow(/Unknown attachment: @image_9/);
  expect(db.job('job')).toEqual(before);
  db.db.close();
 } finally { rmSync(dir,{recursive:true,force:true}); }
});

it('maps RunnerError failures cleanly on Composer draft regeneration', async () => {
 const dir=mkdtempSync(join(tmpdir(),'studio-draft-error-'));
 try {
  const db=new Store(dir);
  const {RunnerError}=await import('../core/runner/types.ts');
  db.putUpload({view:{id:'image',kind:'image',name:'image.jpg',url:'/api/media/image'},original:'/tmp/image.jpg',mime:'image/jpeg',prepared:{path:'/tmp/image.jpg',mimeType:'image/jpeg'}});
  db.createJob({id:'job',menu:'composer',status:'done',createdAt:new Date().toISOString(),runner:{runnerId:'codex',label:'Codex'},input:{menu:'composer',images:[{label:'@image_1',uploadId:'image'}],preset:'matching',mapping:{identity:'@image_1'}},uploads:[],analysis:sample,panels:[{index:0,text:'p',edited:false}],rawEdited:false});
  const s=new Service(db,()=>({id:'codex',invoke:async()=>{throw new RunnerError('codex','auth','Codex is not logged in.');}}));
  await expect(s.composerDraftRegenerate('job','outfit',sample)).rejects.toThrow('Runner authentication failed.');
  db.db.close();
 } finally { rmSync(dir,{recursive:true,force:true}); }
});
it('names running and finished jobs, keeps the name through later saves, and clears it when empty',()=>{const dir=mkdtempSync(join(tmpdir(),'studio-test-')); try {const db=new Store(dir); db.createJob({id:'busy',menu:'composer',status:'running',createdAt:new Date().toISOString(),runner:{runnerId:'codex',label:'Codex'},input:{menu:'composer',images:[],preset:'matching',mapping:{identity:'@image_1'}},uploads:[],panels:[{index:0,text:'p',edited:false}],rawEdited:false}); const s=new Service(db); expect(s.renameJob('busy','  Iklan   sepatu  ')).toBe('Iklan sepatu'); s.panel('busy',0,'edited after renaming'); expect(db.job('busy').name).toBe('Iklan sepatu'); expect(s.list()[0]?.name).toBe('Iklan sepatu'); expect(JSON.parse(db.db.prepare('SELECT data FROM jobs WHERE id=?').get('busy')!.data as string).name).toBeUndefined(); expect(()=>s.renameJob('busy','x'.repeat(61))).toThrow('up to 60'); expect(()=>s.renameJob('missing','Nama')).toThrow('Job not found.'); expect(s.renameJob('busy','   ')).toBeNull(); expect(db.job('busy').name).toBeUndefined(); expect(s.list()[0]).not.toHaveProperty('name'); db.db.close(); } finally {rmSync(dir,{recursive:true,force:true});}});

describe('worker lifecycle and start idempotency', () => {
 it('reconciles orphaned running jobs only when explicitly invoked, leaving live and finished jobs intact', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'studio-reconcile-'));
  try {
   const db = new Store(dir);
   db.putUpload({ view: { id: 'image', kind: 'image', name: 'image.jpg', url: '/api/media/image' }, original: '/tmp/image.jpg', mime: 'image/jpeg', prepared: { path: '/tmp/image.jpg', mimeType: 'image/jpeg' } });
   const input = { menu: 'composer' as const, images: [{ label: '@image_1' as const, uploadId: 'image' }], preset: 'matching' as const, mapping: { identity: '@image_1' as const } };
   db.createJob({ id: 'orphan', menu: 'composer', status: 'running', createdAt: new Date().toISOString(), runner: { runnerId: 'codex', label: 'Codex' }, input, uploads: [], panels: [], rawEdited: false });
   db.setJobName('orphan', 'Job terputus');
   db.createJob({ id: 'done-job', menu: 'composer', status: 'done', createdAt: new Date().toISOString(), finishedAt: '2026-12-01T00:00:00.000Z', runner: { runnerId: 'codex', label: 'Codex' }, input, uploads: [], panels: [{ index: 0, text: 'kept', edited: false }], rawEdited: false });

   let releaseLive!: () => void;
   const liveDone = new Promise<void>(resolve => { releaseLive = resolve; });
   const s = new Service(db, () => ({ id: 'codex', invoke: async () => { await liveDone; return { output: sample }; } }));

   // Normal Service initialization must not reconcile orphans automatically.
   expect(db.job('orphan').status).toBe('running');

   const { jobId: liveId } = s.start({ runner: { runnerId: 'codex' }, input });
   expect(s.reconcileInterrupted()).toEqual(['orphan']);

   const orphan = db.job('orphan');
   expect(orphan.status).toBe('failed');
   expect(orphan.finishedAt).toBeTruthy();
   expect(orphan.error?.kind).toBe('runner-failed');
   expect(orphan.error?.message).toMatch(/terhenti|berhenti/i);
   expect(orphan.name).toBe('Job terputus');

   expect(db.job('done-job')).toMatchObject({ status: 'done', finishedAt: '2026-12-01T00:00:00.000Z' });
   expect(db.job(liveId).status).toBe('running');
   expect(s.reconcileInterrupted()).toEqual([]);

   releaseLive();
   await viWait(() => db.job(liveId).status !== 'running');
   expect(db.job(liveId).status).toBe('done');
   db.db.close();
  } finally { rmSync(dir, { recursive: true, force: true }); }
 });

 it('tracks active analysis jobs and queued/running image generations via hasActiveJobs()', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'studio-active-'));
  try {
   const db = new Store(dir);
   const { default: sharp } = await import('sharp');
   const imgPath = join(dir, 'image.jpg');
   await sharp({ create: { width: 32, height: 32, channels: 3, background: '#336699' } }).jpeg().toFile(imgPath);
   db.putUpload({ view: { id: 'image', kind: 'image', name: 'image.jpg', url: '/api/media/image' }, original: imgPath, mime: 'image/jpeg', prepared: { path: imgPath, mimeType: 'image/jpeg' } });
   const input = { menu: 'composer' as const, images: [{ label: '@image_1' as const, uploadId: 'image' }], preset: 'matching' as const, mapping: { identity: '@image_1' as const } };
   db.createJob({ id: 'orphan', menu: 'composer', status: 'running', createdAt: new Date().toISOString(), runner: { runnerId: 'codex', label: 'Codex' }, input, uploads: [], panels: [], rawEdited: false });

   let releaseAnalysis!: () => void;
   const analysisGate = new Promise<void>(resolve => { releaseAnalysis = resolve; });
   let finishGen!: () => void;
   const s = new Service(
    db,
    () => ({ id: 'codex', invoke: async () => { await analysisGate; return { output: sample }; } }),
    undefined,
    async () => ({
     availability: async () => ({ state: 'ready', version: '0.175.0' }),
     generate: (req) => new Promise((resolve, reject) => {
      finishGen = async () => {
       try {
        const out = join(req.workDir, 'gen.png');
        await sharp({ create: { width: 32, height: 32, channels: 3, background: '#996633' } }).png().toFile(out);
        resolve({ path: out, durationMs: 5, sentPrompt: req.prompt });
       } catch (e) { reject(e); }
      };
     }),
    }),
   );

   expect(s.hasActiveJobs()).toBe(false);
   const { jobId } = s.start({ runner: { runnerId: 'codex' }, input });
   expect(s.hasActiveJobs()).toBe(true);
   releaseAnalysis();
   await viWait(() => db.job(jobId).status === 'done');
   expect(s.hasActiveJobs()).toBe(false);

   const gen = await s.imagegen.generate(jobId, 0, 'auto');
   expect(s.hasActiveJobs()).toBe(true);
   await viWait(() => typeof finishGen === 'function');
   expect(s.hasActiveJobs()).toBe(true);
   finishGen();
   await viWait(() => db.generation(gen.id).status === 'done');
   expect(s.hasActiveJobs()).toBe(false);
   db.db.close();
  } finally { rmSync(dir, { recursive: true, force: true }); }
 });

 it('deduplicates Service.start by requestId across concurrent retries, payload key order, and restarts, and rejects changed payloads', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'studio-idempotency-'));
  try {
   const db = new Store(dir);
   db.putUpload({ view: { id: 'image', kind: 'image', name: 'image.jpg', url: '/api/media/image', lastUsedAt: '2026-12-01T00:00:00.000Z' }, original: '/tmp/image.jpg', mime: 'image/jpeg', prepared: { path: '/tmp/image.jpg', mimeType: 'image/jpeg' } });
   db.saveCharacter({ id: 'nala', name: 'Nala', identity: 'nala id', sourceUpload: db.upload('image').view, basePrompt: 'b', sheetPrompt: 's', createdAt: new Date().toISOString() });

   let invokeCount = 0;
   let release!: () => void;
   const gate = new Promise<void>(resolve => { release = resolve; });
   const s = new Service(db, () => ({ id: 'codex', invoke: async () => { invokeCount++; await gate; return { output: sample }; } }));

   const req = {
    runner: { runnerId: 'codex' as const, model: undefined },
    input: { menu: 'composer' as const, images: [{ label: '@image_1' as const, uploadId: 'image' }], preset: 'matching' as const, mapping: { identity: '@image_1' as const }, savedCharacterId: 'nala' },
   };

   expect(() => s.start(req, '')).toThrow('The request ID is invalid.');
   expect(() => s.start(req, '   ')).toThrow('The request ID is invalid.');

   // Failed validation before creation must not consume the requestId.
   expect(() => s.start({ ...req, input: { ...req.input, images: [{ label: '@image_1', uploadId: 'missing' }] } }, 'req-retry-after-fix')).toThrow('Media not found.');
   const fixed = s.start(req, 'req-retry-after-fix');
   expect(db.jobs()).toHaveLength(1);

   const [c1, c2] = await Promise.all([
    Promise.resolve().then(() => s.start(req, 'req-1')),
    Promise.resolve().then(() => s.start({
     input: { savedCharacterId: 'nala', mapping: { identity: '@image_1' as const }, preset: 'matching' as const, images: [{ uploadId: 'image', label: '@image_1' as const }], menu: 'composer' as const },
     runner: { runnerId: 'codex' as const },
    }, 'req-1')),
   ]);
   expect(c1.jobId).toBe(c2.jobId);
   expect(c1.jobId).not.toBe(fixed.jobId);
   expect(db.jobs()).toHaveLength(2);

   // Changed payload with same requestId is rejected.
   expect(() => s.start({ ...req, input: { ...req.input, notes: 'different' } }, 'req-1')).toThrow('different payload');
   expect(db.jobs()).toHaveLength(2);

   // Without requestId, identical payload starts a distinct job as usual.
   const unkeyed = s.start(req);
   expect(unkeyed.jobId).not.toBe(c1.jobId);
   expect(db.jobs()).toHaveLength(3);

   release();
   await viWait(() => db.jobs().every(j => j.status !== 'running'));
   expect(invokeCount).toBe(3);

   // Retry after completion & savedCharacter deletion still returns the original job without re-running or touching upload timestamp.
   const lastUsedBeforeRetry = db.upload('image').view.lastUsedAt;
   await new Promise(r => setTimeout(r, 5));
   db.deleteCharacter('nala');
   expect(s.start(req, 'req-1')).toEqual(c1);
   expect(db.upload('image').view.lastUsedAt).toBe(lastUsedBeforeRetry);
   expect(invokeCount).toBe(3);

   // Durable across worker restart + reconcileInterrupted.
   db.createJobWithRequest(
    { id: 'interrupted-id', menu: 'composer', status: 'running', createdAt: new Date().toISOString(), runner: { runnerId: 'codex', label: 'Codex' }, input: req.input, uploads: [], panels: [], rawEdited: false },
    { requestId: 'req-restart', payloadHash: db.startRequest('req-1')!.payloadHash },
   );
   db.db.close();

   const db2 = new Store(dir);
   let restartedInvokes = 0;
   const s2 = new Service(db2, () => ({ id: 'codex', invoke: async () => { restartedInvokes++; return { output: sample }; } }));
   expect(s2.reconcileInterrupted()).toEqual(['interrupted-id']);
   expect(s2.start(req, 'req-restart')).toEqual({ jobId: 'interrupted-id' });
   expect(s2.start(req, 'req-1')).toEqual(c1);
   expect(db2.job('interrupted-id').status).toBe('failed');
   expect(() => s2.start({ ...req, runner: { runnerId: 'codex', model: 'other' } }, 'req-restart')).toThrow('different payload');
   expect(restartedInvokes).toBe(0);
   db2.db.close();
  } finally { rmSync(dir, { recursive: true, force: true }); }
 });

 it('rolls back Store.createJobWithRequest atomically when touching uploads fails', () => {
  const dir = mkdtempSync(join(tmpdir(), 'studio-atomic-'));
  try {
   const db = new Store(dir);
   expect(() => db.createJobWithRequest(
    { id: 'rolled-back', menu: 'composer', status: 'running', createdAt: new Date().toISOString(), runner: { runnerId: 'codex', label: 'Codex' }, input: { menu: 'composer', images: [], preset: 'matching', mapping: { identity: '@image_1' } }, uploads: [], panels: [], rawEdited: false },
    { requestId: 'req-atomic', payloadHash: 'hash' },
    ['missing-upload'],
   )).toThrow('Media not found.');
   expect(db.jobs()).toEqual([]);
   expect(db.startRequest('req-atomic')).toBeNull();
   db.db.close();
  } finally { rmSync(dir, { recursive: true, force: true }); }
 });
});

describe('manual analysis update locale and warning preservation', () => {
 it('assembles job-owned warnings in the job captured language (or id for preexisting jobs) across language switches', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'studio-update-locale-'));
  const db = new Store(dir);
  try {
   db.putUpload({ view: { id: 'image', kind: 'image', name: 'image.jpg', url: '/api/media/image' }, original: '/tmp/image.jpg', mime: 'image/jpeg', prepared: { path: '/tmp/image.jpg', mimeType: 'image/jpeg' } });
   const charAnalysis = { species: 'human', human: { age: 'mid-20s', ethnicityLook: null, descriptor: 'woman', pronoun: 'she', skinTone: 'warm tan', skinTexture: null, hair: 'dark hair', face: 'oval face', makeup: null, build: 'average build' }, animal: null, pose: 'standing', heldItem: null, clothing: 'sheer blouse', wornItems: null, environment: 'studio', refusal: null };
   // Preexisting job (no locale stored) and explicit Indonesian job
   db.createJob({ id: 'legacy-char', menu: 'character', status: 'done', createdAt: new Date().toISOString(), runner: { runnerId: 'codex', label: 'Codex' }, input: { menu: 'character', uploadId: 'image', options: { sheetAsIdentityAnchor: true } }, uploads: [], analysis: charAnalysis, result: { prompts: ['b', 's'], attachments: [], refusal: null, warnings: ['Sheet memakai outfit netral sebagai anchor identitas. Pasangan Base–Sheet ini tidak lagi membuktikan konsistensi outfit; pakai Sheet hanya sebagai sumber identitas.', 'Kata bernuansa transparan atau kulit terbuka dihapus dari prompt.', 'Catatan diagnostik tersimpan.'] }, panels: [{ index: 0, text: 'b', edited: false }, { index: 1, text: 's', edited: false }], rawEdited: false });
   // English job
   db.createJob({ id: 'en-comp', locale: 'en', menu: 'composer', status: 'done', createdAt: new Date().toISOString(), runner: { runnerId: 'codex', label: 'Codex' }, input: { menu: 'composer', images: [{ label: '@image_1', uploadId: 'image' }], preset: 'matching', mapping: { identity: '@image_1' } }, uploads: [], analysis: { ...sample, warnings: ['Model note in English.'] }, result: { prompts: ['p'], attachments: [], refusal: null, warnings: ['Model note in English.', 'Identity may be less consistent without a labeled turnaround sheet.', 'Extra historical diagnostic.'] }, panels: [{ index: 0, text: 'p', edited: false }], rawEdited: false });

   const s = new Service(db);
   // App language is English ('en'), yet manual update on preexisting job uses 'id'
   expect(db.appLocale()).toBe('en');
   const updatedLegacy = await s.update('legacy-char', { ...charAnalysis, clothing: 'cotton blouse' });
   expect(updatedLegacy.result?.warnings).toContain('Sheet memakai outfit netral sebagai anchor identitas. Pasangan Base–Sheet ini tidak lagi membuktikan konsistensi outfit; pakai Sheet hanya sebagai sumber identitas.');
   // System warning that ceased to apply ('revealingRemoved') is dropped
   expect(updatedLegacy.result?.warnings).not.toContain('Kata bernuansa transparan atau kulit terbuka dihapus dari prompt.');
   // Unrelated stored diagnostic warning is preserved
   expect(updatedLegacy.result?.warnings).toContain('Catatan diagnostik tersimpan.');
   expect(updatedLegacy.result?.warnings?.some((w) => w.includes('Sheet uses a neutral outfit'))).toBe(false);

   // Switch app language to Indonesian ('id'), yet manual update on 'en' job keeps 'en'
   db.setAppLocale('id');
   const updatedEn = await s.update('en-comp', { ...sample, direction: 'add rim light', warnings: ['Model note in English.'] });
   expect(updatedEn.result?.warnings).toContain('Model note in English.');
   expect(updatedEn.result?.warnings).toContain('Identity may be less consistent without a labeled turnaround sheet.');
   expect(updatedEn.result?.warnings).toContain('Extra historical diagnostic.');
   expect(updatedEn.result?.warnings?.some((w) => w.includes('Penguncian identitas'))).toBe(false);
  } finally { db.db.close(); rmSync(dir, { recursive: true, force: true }); }
 });

 it('explicitly passes captured locale on new model regenerations and drops ceased system warnings from the old locale', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'studio-regen-locale-'));
  const db = new Store(dir);
  try {
   db.putUpload({ view: { id: 'image', kind: 'image', name: 'image.jpg', url: '/api/media/image' }, original: '/tmp/image.jpg', mime: 'image/jpeg', prepared: { path: '/tmp/image.jpg', mimeType: 'image/jpeg' } });
   const charAnalysis = { species: 'human', human: { age: 'mid-20s', ethnicityLook: null, descriptor: 'woman', pronoun: 'she', skinTone: 'warm tan', skinTexture: null, hair: 'dark hair', face: 'oval face', makeup: null, build: 'average build' }, animal: null, pose: 'standing', heldItem: null, clothing: 'sheer blouse', wornItems: null, environment: 'studio', refusal: null };
   db.createJob({ id: 'char-id', locale: 'id', menu: 'character', status: 'done', createdAt: new Date().toISOString(), runner: { runnerId: 'codex', label: 'Codex' }, input: { menu: 'character', uploadId: 'image', options: { sheetAsIdentityAnchor: true } }, uploads: [], analysis: charAnalysis, result: { prompts: ['b', 's'], attachments: [], refusal: null, warnings: ['Sheet memakai outfit netral sebagai anchor identitas. Pasangan Base–Sheet ini tidak lagi membuktikan konsistensi outfit; pakai Sheet hanya sebagai sumber identitas.', 'Kata bernuansa transparan atau kulit terbuka dihapus dari prompt.'] }, panels: [{ index: 0, text: 'b', edited: false }, { index: 1, text: 's', edited: false }], rawEdited: false });

   const s = new Service(db, () => ({ id: 'codex', invoke: async () => ({ output: { clothing: 'cotton blouse', refusal: null } }) }));
   // App locale is 'en': regeneration starts in 'en' and emits 'en' warnings while dropping ceased 'id' warning
   const regenerated = await s.regenerate('char-id', 'clothing');
   expect(regenerated.result?.warnings).toContain('Sheet uses a neutral outfit as an identity anchor. Use it as an identity reference only.');
   expect(regenerated.result?.warnings).not.toContain('Kata bernuansa transparan atau kulit terbuka dihapus dari prompt.');
   expect(regenerated.result?.warnings?.some((w) => w.includes('Sheet memakai outfit netral'))).toBe(false);
  } finally { db.db.close(); rmSync(dir, { recursive: true, force: true }); }
 });

 it('keeps EN assembly locale on manual updates after an ID job regenerates in EN while keeping original start locale', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'studio-regen-then-manual-'));
  const db = new Store(dir);
  try {
   db.putUpload({ view: { id: 'image', kind: 'image', name: 'image.jpg', url: '/api/media/image' }, original: '/tmp/image.jpg', mime: 'image/jpeg', prepared: { path: '/tmp/image.jpg', mimeType: 'image/jpeg' } });
   db.setAppLocale('id');
   let invokeCount = 0;
   const s = new Service(db, () => ({
    id: 'codex',
    invoke: async () => {
     invokeCount++;
     if (invokeCount === 1) {
      return { output: { ...sample, warnings: ['Catatan model awal.'] } };
     }
     return { output: { direction: 'brighter rim light', refusal: null } };
    },
   }));

   // Start job in ID
   const { jobId } = s.start({
    runner: { runnerId: 'codex' },
    input: { menu: 'composer', images: [{ label: '@image_1', uploadId: 'image' }], preset: 'matching', mapping: { identity: '@image_1' } },
   });
   await viWait(() => db.job(jobId).status === 'done');
   expect(db.job(jobId).locale).toBe('id');
   expect(db.job(jobId).result?.warnings).toContain('Penguncian identitas bisa lebih lemah tanpa sheet turnaround berlabel.');

   // Switch app to EN and regenerate a slot -> assemblyLocale becomes 'en', job.locale stays 'id'
   db.setAppLocale('en');
   const regenerated = await s.regenerate(jobId, 'direction');
   expect(regenerated.locale).toBe('id');
   expect(regenerated.assemblyLocale).toBe('en');
   expect(regenerated.result?.warnings).toContain('Catatan model awal.');
   expect(regenerated.result?.warnings).toContain('Identity may be less consistent without a labeled turnaround sheet.');
   expect(regenerated.result?.warnings?.some((w) => w.includes('Penguncian identitas'))).toBe(false);

   // Switch app back to ID, then run manual update_job_analysis -> newly assembled warnings stay EN
   db.setAppLocale('id');
   const longOutfit = Array.from({ length: 90 }, (_, i) => `item${i}`).join(' ');
   const updated = await s.update(jobId, {
    ...(regenerated.analysis as typeof sample),
    outfit: [longOutfit],
    warnings: ['Catatan model awal.'],
   });
   expect(updated.locale).toBe('id');
   expect(updated.assemblyLocale).toBe('en');
   expect(updated.result?.warnings).toContain('Catatan model awal.');
   expect(updated.result?.warnings).toContain('Identity may be less consistent without a labeled turnaround sheet.');
   expect(updated.result?.warnings).toContain('Block Outfit was trimmed to 80 words; secondary details were removed.');
   expect(updated.result?.warnings?.some((w) => w.includes('dipotong') || w.includes('Penguncian identitas'))).toBe(false);

   // Original job lifecycle keeps original start locale ('id')
   db.createJob({
    id: 'orphan-id',
    locale: 'id',
    assemblyLocale: 'en',
    menu: 'composer',
    status: 'running',
    createdAt: new Date().toISOString(),
    runner: { runnerId: 'codex', label: 'Codex' },
    input: { menu: 'composer', images: [{ label: '@image_1', uploadId: 'image' }], preset: 'matching', mapping: { identity: '@image_1' } },
    uploads: [],
    panels: [],
    rawEdited: false,
   });
   expect(s.cancel('orphan-id').error?.message).toBe('Job dibatalkan.');
  } finally { db.db.close(); rmSync(dir, { recursive: true, force: true }); }
 });

 it('replaces outdated computed warnings using provenance and safe legacy fallback even when prior analysis cannot reassemble or identity changed', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'studio-provenance-fallback-'));
  const db = new Store(dir);
  try {
   db.putUpload({ view: { id: 'image', kind: 'image', name: 'image.jpg', url: '/api/media/image' }, original: '/tmp/image.jpg', mime: 'image/jpeg', prepared: { path: '/tmp/image.jpg', mimeType: 'image/jpeg' } });
   db.saveCharacter({ id: 'nala', name: 'Nala', identity: 'voluptuous figure', sourceUpload: db.upload('image').view, basePrompt: 'b', sheetPrompt: 's', createdAt: new Date().toISOString() });

   // 1. New job with warningProvenance whose stored analysis cannot reassemble (@image_9) and saved identity changed
   db.createJob({
    id: 'prov-broken',
    locale: 'en',
    menu: 'composer',
    status: 'done',
    createdAt: new Date().toISOString(),
    runner: { runnerId: 'codex', label: 'Codex' },
    input: { menu: 'composer', images: [{ label: '@image_1', uploadId: 'image' }], preset: 'matching', mapping: { identity: '@image_1' }, savedCharacterId: 'nala' },
    uploads: [],
    analysis: { ...sample, direction: 'Use @image_9', warnings: ['Old model note.'] },
    result: {
     prompts: ['p'],
     attachments: [],
     refusal: null,
     warnings: [
      'Old model note.',
      'The saved identity includes terms that may trigger the Flow filter and was used as written.',
      'Identity may be less consistent without a labeled turnaround sheet.',
      'Independent diagnostic kept.',
     ],
    },
    warningProvenance: {
     computed: [
      'The saved identity includes terms that may trigger the Flow filter and was used as written.',
      'Identity may be less consistent without a labeled turnaround sheet.',
     ],
     analysis: ['Old model note.'],
    },
    panels: [{ index: 0, text: 'p', edited: false }],
    rawEdited: false,
   });

   // 2. Legacy job WITHOUT warningProvenance whose analysis cannot reassemble (@image_9) and whose character changed
   db.createJob({
    id: 'legacy-broken',
    locale: 'en',
    menu: 'composer',
    status: 'done',
    createdAt: new Date().toISOString(),
    runner: { runnerId: 'codex', label: 'Codex' },
    input: { menu: 'composer', images: [{ label: '@image_1', uploadId: 'image' }], preset: 'matching', mapping: { identity: '@image_1' }, savedCharacterId: 'nala' },
    uploads: [],
    analysis: { ...sample, direction: 'Use @image_9', warnings: ['Old legacy model note.'] },
    result: {
     prompts: ['p'],
     attachments: [],
     refusal: null,
     warnings: [
      'Old legacy model note.',
      'The saved identity includes terms that may trigger the Flow filter and was used as written.',
      'Identity may be less consistent without a labeled turnaround sheet.',
      'Historical model diagnostic kept.',
     ],
    },
    panels: [{ index: 0, text: 'p', edited: false }],
    rawEdited: false,
   });

   // Identity dependency changed before manual edit
   db.saveCharacter({ id: 'nala', name: 'Nala', identity: 'average build', sourceUpload: db.upload('image').view, basePrompt: 'b', sheetPrompt: 's', createdAt: new Date().toISOString() });

   const s = new Service(db);
   const turnaroundSample = {
    ...sample,
    identity: { ...sample.identity, referenceType: 'turnaround' as const },
    warnings: ['Current model note.'],
   };

   const updatedProv = await s.update('prov-broken', turnaroundSample);
   expect(updatedProv.result?.warnings).toEqual(['Current model note.', 'Independent diagnostic kept.']);
   expect(updatedProv.warningProvenance).toEqual({ computed: [], analysis: ['Current model note.'] });

   const updatedLegacy = await s.update('legacy-broken', turnaroundSample);
   expect(updatedLegacy.result?.warnings).toEqual(['Current model note.', 'Historical model diagnostic kept.']);
   expect(updatedLegacy.warningProvenance).toEqual({ computed: [], analysis: ['Current model note.'] });
  } finally { db.db.close(); rmSync(dir, { recursive: true, force: true }); }
 });
});

describe('output ratio edits', () => {
 const image = {view:{id:'image',kind:'image' as const,name:'image.jpg',url:'/api/media/image'},original:'/tmp/image.jpg',mime:'image/jpeg',prepared:{path:'/tmp/image.jpg',mimeType:'image/jpeg' as const}};
 const animal = {species:'animal',noteChanges:null,human:null,animal:{breed:'Shorthair cat',coat:'grey',skull:'round',ears:'small',eyes:'copper',build:'stocky',quadruped:true},pose:'sitting',heldItem:null,clothing:'None',wornItems:null,environment:'a sofa',refusal:null};
 it('changes the ratio of finished jobs without calling the runner, and keeps it afterwards', async () => {
  const dir=mkdtempSync(join(tmpdir(),'studio-ratio-')); const db=new Store(dir);
  try {
   db.putUpload(image); let calls=0, output:unknown=sample;
   const s=new Service(db,()=>({id:'codex',invoke:async()=>{calls++; return {output};}}));
   const composer=s.start({runner:{runnerId:'codex'},input:{menu:'composer',images:[{label:'@image_1',uploadId:'image'}],preset:'matching',mapping:{identity:'@image_1'}}}).jobId;
   await viWait(()=>db.job(composer).status==='done');
   output=animal;
   const character=s.start({runner:{runnerId:'codex'},input:{menu:'character',uploadId:'image',options:{ratio:'9:16'}}}).jobId;
   await viWait(()=>db.job(character).status==='done');
   expect(calls).toBe(2);
   const analysis=db.job(composer).analysis;
   expect((await s.composerPreview(composer,analysis,'1:1')).prompts[0]).toContain('square 1:1');
   expect(db.job(composer).panels[0]?.text).toContain('vertical 9:16');
   await s.update(composer,analysis,undefined,{ratio:'16:9'});
   expect((await s.update(composer,analysis)).panels[0]?.text).toContain('horizontal 16:9');
   const edited=await s.update(character,db.job(character).analysis,undefined,{ratio:'auto',sheetRatio:'3:2'});
   expect(edited.panels[0]?.text).not.toContain('9:16');
   expect(edited.panels[1]?.text).toContain('Horizontal 3:2 frame.');
   for(const bad of [{ratio:'auto'},{sheetRatio:'1:1'},{ratio:'wide'}]) await expect(s.update(composer,analysis,undefined,bad as never)).rejects.toThrow(/aspect ratio/);
   expect(calls).toBe(2);
  } finally { db.db.close(); rmSync(dir,{recursive:true,force:true}); }
 });
});
it('refuses new work while the desktop gate blocks it, and keeps reading, copying and editing',async()=>{
 const { setWorkGate } = await import('./work-gate.server.ts');
 const dir=mkdtempSync(join(tmpdir(),'studio-gate-'));
 const db=new Store(dir);
 try {
  db.putUpload({view:{id:'image',kind:'image',name:'image.jpg',url:'/api/media/image'},original:'/tmp/image.jpg',mime:'image/jpeg',prepared:{path:'/tmp/image.jpg',mimeType:'image/jpeg'}});
  const s=new Service(db,()=>({id:'codex',invoke:async()=>({output:sample})}));
  const request={runner:{runnerId:'codex' as const},input:{menu:'composer' as const,images:[{label:'@image_1' as const,uploadId:'image'}],preset:'matching' as const,mapping:{identity:'@image_1' as const}}};
  const {jobId}=s.start(request);
  await viWait(()=>db.job(jobId).status!=='running');
  const blocked=(block:'trial_ended'|'signed_out')=>({block:()=>block,prepare:async()=>null,succeeded:()=>{}});
  setWorkGate(blocked('trial_ended'));
  expect(()=>s.start(request)).toThrow('Your trial has ended.');
  await expect(s.regenerate(jobId,'light')).rejects.toThrow('Your trial has ended.');
  await expect(s.imagegen.generate(jobId,0,'1:1')).rejects.toThrow('Your trial has ended.');
  expect(s.panel(jobId,0,'edited').panels[0]?.text).toBe('edited');
  expect(s.panel(jobId,0).panels[0]?.copiedAt).toBeTruthy();
  setWorkGate(blocked('signed_out'));
  expect(()=>s.start(request)).toThrow('Sign in to your account');
 } finally { setWorkGate(); db.db.close(); rmSync(dir,{recursive:true,force:true}); }
});
