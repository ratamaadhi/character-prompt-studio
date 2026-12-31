import { automaticGroups, MEDIA_GROUPS, orderedGroups } from '../lib/media-groups.ts';
import { translate, type Locale } from '../core/locale.ts';
import { uploadRefReason } from '../lib/upload-ref-reason.ts';
import { deletedMediaReason, stepPhoto, withPosePrompts } from '../lib/job-media.ts';
import { randomUUID, createHash } from 'node:crypto';
import sharp from 'sharp';
import type * as z from 'zod';
import { mkdir, writeFile, rm, stat } from 'node:fs/promises';
import { extname, join } from 'node:path';
import { MEDIA_EXTENSIONS, sniffMediaBytes } from '../core/media/url-import.ts';
import { UrlImport, parseUrlOrigin, isHosted } from './url-import.server.ts';
import { prepareImage } from '../core/media/resize.ts';
import { ensureThumbnail } from '../core/media/thumbnail.ts';
import { probeVideo, extractFrameGrid, checkFfmpeg, ensureSilentVideo, ensureVideoPoster } from '../core/media/frames.ts';
import { detectRunners, resolveRunnerCommand } from '../core/runner/detect.ts';
import { Agents } from './agents.server.ts';
import { accountEnv, hasToken, listAccountModels } from '../core/agents/account.ts';
import { accountFolder, accountTarget, agentCommand, holdAccount } from './runner-lookup.server.ts';
import { listModels, type ListedModel } from '../core/runner/models.ts';
import { runStructured, type StructuredRequest } from '../core/runner/run-structured.ts';
import { runVisionTest as testVision } from '../core/runner/vision-test.ts';
import { RunnerError, type RunnerAdapter, type RunnerErrorKind } from '../core/runner/types.ts';
import { createClaudeCodeAdapter } from '../core/runner/claude-code.ts';
import { createCodexAdapter } from '../core/runner/codex.ts';
import { createOpenCodeAdapter } from '../core/runner/opencode.ts';
import { createAntigravityAdapter } from '../core/runner/antigravity.ts';
import { createOpenAICompatibleAdapter, type StructuredMode } from '../core/runner/openai-compatible.ts';
import * as character from '../core/prompt/character.ts';
import * as composer from '../core/prompt/composer.ts';
import * as motion from '../core/prompt/motion.ts';
import * as reverse from '../core/prompt/reverse.ts';
import { isKnownComputedWarning } from '../core/prompt/computed-warnings.ts';
import { IMAGE_RATIOS } from '../core/prompt/ratio.ts';
import { promptTextHash, type LabeledImage, type PromptResult } from '../core/prompt/shared.ts';
import { Store, store, uploadIds, type StoredUpload, type UploadReferences } from './store.server.ts';
import type { MediaFile } from './media-response.server.ts';
import { assertWorkAllowed, prepareWork, workSucceeded } from './work-gate.server.ts';
import { imageBackend } from './image-engines.server.ts';
import type { ImagegenBackendFactory } from './image-engine.server.ts';
import { Imagegen } from './imagegen.server.ts';
import { JOB_NAME_MAX } from './contract.ts';
import type { ConnectionInput, FrameRatio, Job, JobInput, JobSummary, RatioEdit, RunnerChoice, RunnerSelection, SavedCharacter, StartJobRequest, StoredAgentAccount, Upload, UploadOrigin, PromptPanel, ReverseJobInput, GalleryItem, DeleteResult, DeleteJobsResult, GroupChange } from './contract.ts';
// libvips keeps recently read files open; on Windows an open file cannot be deleted, so a media
// folder would survive "Hapus permanen". Nothing here rereads a file often enough to need the cache.
sharp.cache(false);

const labels = {'claude-code':'Claude Code',codex:'Codex',opencode:'OpenCode',antigravity:'Antigravity','openai-compatible':'API kompatibel OpenAI'} as const;
const selectionKey = (s: RunnerSelection) => JSON.stringify([s.runnerId,s.connectionId ?? '',s.model ?? '',...(s.accountId ? [s.accountId] : [])]);
const accountLabel = (account: StoredAgentAccount) => `${labels[account.agentId]} – ${account.name}`;
export type AdapterFactory = (s: RunnerSelection, db: Store) => RunnerAdapter | Promise<RunnerAdapter>;
export const defaultAdapter: AdapterFactory = async (s, db) => {
 if (s.runnerId === 'openai-compatible') { const c=db.connection(s.connectionId ?? ''); return createOpenAICompatibleAdapter({baseURL:c.baseUrl,apiKey:c.apiKey,defaultModel:c.defaultModel,structuredMode:c.structuredMode}); }
 if (s.accountId) return accountAdapter(s.accountId, db);
 const resolved = await resolveRunnerCommand(s.runnerId, { overrides: db.runnerPaths() });
 if (!resolved.path) throw new RunnerError(s.runnerId, 'unavailable', resolved.error ?? 'Runner tidak ditemukan. Atur path manual di Pengaturan.');
 const options = { command: resolved.path };
 switch(s.runnerId) { case 'claude-code': return createClaudeCodeAdapter(options); case 'codex': return createCodexAdapter(options); case 'opencode': return createOpenCodeAdapter(options); case 'antigravity': return createAntigravityAdapter(options); }
};
async function accountAdapter(accountId: string, db: Store): Promise<RunnerAdapter> {
 const { agentId } = db.agentAccount(accountId);
 const { command, folder } = await accountTarget(db, accountId).catch((cause: Error) => { throw new RunnerError(agentId, 'unavailable', cause.message, { cause }); });
 const env = accountEnv(agentId, folder);
 const adapter = agentId === 'codex' ? createCodexAdapter({ command, env }) : createAntigravityAdapter({ command, env, geminiDir: folder });
 return { id: adapter.id, invoke: req => holdAccount(accountId, () => adapter.invoke(req)) };
}
type PreparedInput = Awaited<ReturnType<Service['input']>>;
function assembleFor(input: PreparedInput, data: unknown, locale: Locale, errorLocale: Locale = locale) {
 try {
  switch(input.menu) { case 'character': return character.assemble(character.analysisSchema.parse(data),input.value,locale); case 'composer': return composer.assemble(composer.analysisSchema.parse(data),input.value,locale); case 'reverse': return reverse.assemble(reverse.analysisSchema.parse(data),input.value,locale); case 'motion': return motion.assemble(motion.analysisSchema.parse(data),input.value,locale); }
 } catch(e) {
  if(e instanceof Error && e.message.startsWith('Unknown image mention: ')) {
   throw new Error(translate(errorLocale, "Lampiran tidak dikenal", "Unknown attachment") + `: ${e.message.slice('Unknown image mention: '.length)}`);
  }
  throw e;
 }
}

/** One panel per prompt, unedited. Copy marks carry over from the panels they replace. */
function assembledPanels(menu: Job['menu'], result: PromptResult, previous: PromptPanel[] = []): PromptPanel[] {
 const texts = result.prompts.map((text, i) => ({ index: menu === 'reverse' ? reverse.PROMPT_PANEL : i, text }));
 if (result.outfitPrompt) texts.push({ index: composer.STEP_PANELS.outfit, text: result.outfitPrompt });
 if (result.poseGuide) texts.push({ index: composer.STEP_PANELS.pose, text: result.poseGuide.prompt });
 return texts.map(({ index, text }) => {
  const { copiedAt, copiedHash } = previous.find(p => p.index === index) ?? {};
  return { index, text, edited: false, ...(copiedAt ? { copiedAt } : {}), ...(copiedHash ? { copiedHash } : {}) };
 });
}
/** The job's uploads without picked step photos. */
function inputUploads(job: Job): Upload[] { const ids = new Set(uploadIds(job.input)); return job.uploads.filter(u => ids.has(u.id)); }

function assemblyLocaleOf(job: Job): Locale {
 return job.assemblyLocale ?? job.locale ?? 'id';
}

function extractAnalysisWarnings(menu: Job['menu'], analysis: unknown): string[] {
 if (menu !== 'composer' && menu !== 'reverse') return [];
 if (analysis && typeof analysis === 'object' && 'warnings' in analysis) {
  const raw = (analysis as { warnings?: unknown }).warnings;
  if (Array.isArray(raw)) return raw.filter((w): w is string => typeof w === 'string');
 }
 return [];
}

function buildWarningProvenance(
 menu: Job['menu'],
 analysis: unknown,
 resultWarnings?: readonly string[],
): NonNullable<Job['warningProvenance']> {
 const analysisWarnings = extractAnalysisWarnings(menu, analysis);
 const computed = (resultWarnings ?? []).slice(analysisWarnings.length);
 return {
  computed,
  ...(analysisWarnings.length ? { analysis: [...analysisWarnings] } : {}),
 };
}

function previousJobWarnings(input: PreparedInput, job: Job): { system: Set<string>; analysis: Set<string> } {
 if (!job.result?.warnings?.length) return { system: new Set(), analysis: new Set() };
 if (job.warningProvenance) {
  return {
   system: new Set(job.warningProvenance.computed),
   analysis: new Set(job.warningProvenance.analysis ?? []),
  };
 }
 const system = new Set<string>();
 const analysis = new Set<string>(extractAnalysisWarnings(job.menu, job.analysis));
 if (job.analysis != null) {
  try {
   let prevParsed: unknown;
   let prevAnalysisWarnings: readonly string[] = [];
   if (input.menu === 'character') {
    prevParsed = character.analysisSchema.parse(job.analysis);
   } else if (input.menu === 'composer') {
    const parsed = composer.analysisSchema.parse(job.analysis);
    prevParsed = parsed;
    prevAnalysisWarnings = parsed.warnings;
   } else if (input.menu === 'reverse') {
    const parsed = reverse.analysisSchema.parse(job.analysis);
    prevParsed = parsed;
    prevAnalysisWarnings = parsed.warnings;
   } else {
    prevParsed = motion.analysisSchema.parse(job.analysis);
   }
   for (const w of prevAnalysisWarnings) analysis.add(w);
   for (const loc of ['id', 'en'] as const) {
    const prevResult = assembleFor(input, prevParsed, loc, loc);
    if (!prevResult.refusal && prevResult.warnings) {
     for (const w of prevResult.warnings.slice(prevAnalysisWarnings.length)) {
      system.add(w);
     }
    }
   }
  } catch {
   // Stored analysis could not reassemble; fall back to known computed warning templates below.
  }
 }
 for (const warning of job.result.warnings) {
  if (!analysis.has(warning) && isKnownComputedWarning(warning, job.menu)) {
   system.add(warning);
  }
 }
 return { system, analysis };
}
export class Service {
 private running = new Map<string, AbortController>();
 /** Jobs whose runner is regenerating or refining a part, with the number of requests in flight. */
 private editing = new Map<string, number>();
 // Listing spawns CLIs and calls APIs, so keep it until the user asks to detect again. The key
 // includes the connection's URL and API key, so editing a connection lists it afresh.
 private modelLists = new Map<string, Promise<ListedModel[]>>();
 readonly imagegen: Imagegen;
 readonly urlImport: UrlImport;
 readonly agents: Agents;
 constructor(readonly db: Store, readonly adapter: AdapterFactory = defaultAdapter, readonly models: typeof listModels = listModels, imagegenBackend: ImagegenBackendFactory = imageBackend) { this.imagegen=new Imagegen(db,(...args)=>this.ingest(...args),imagegenBackend); this.urlImport=new UrlImport(db,(...args)=>this.ingest(...args)); this.agents=new Agents(db); }
 private listFor(choice: RunnerChoice): Promise<ListedModel[]> {
  const c = choice.connectionId ? this.db.connection(choice.connectionId) : undefined;
  const key = JSON.stringify([choice.key, choice.path, c?.baseUrl, c?.apiKey]);
  let list = this.modelLists.get(key);
  if (!list && choice.accountId) this.modelLists.set(key, list = accountTarget(this.db, choice.accountId).then(listAccountModels, () => []));
  if (!list) this.modelLists.set(key, list = this.models(choice.runnerId, c ? { connection: { baseURL: c.baseUrl, apiKey: c.apiKey } } : { command: choice.path }));
  return list;
 }
 private uploadQueue: Promise<void> = Promise.resolve();
 /** One change to the media folder at a time, so a deletion cannot remove a file being stored again. */
 private async withMediaLock<T>(work: () => Promise<T>): Promise<T> {
  const previous=this.uploadQueue; let release!:()=>void; this.uploadQueue=new Promise<void>(resolve=>{release=resolve;});
  await previous;
  try { return await work(); } finally { release(); }
 }
 async upload(form: FormData): Promise<Upload> {
  const file=form.get('file'); if (!(file instanceof File)) throw new Error(this.db.uiText('Pilih file untuk diunggah.', 'Choose a file to upload.'));
  const raw=form.get('origin'); let origin: UploadOrigin | undefined; if(raw!==null) { if(isHosted()) throw new Error(this.db.uiText('Impor URL tidak tersedia dalam mode hosted.', 'URL import is unavailable in hosted mode.')); if(typeof raw!=='string') throw new Error(this.db.uiText('Sumber URL tidak valid.', 'The source URL is invalid.')); try { origin=parseUrlOrigin(JSON.parse(raw), this.db.appLocale()); } catch { throw new Error(this.db.uiText('Sumber URL tidak valid.', 'The source URL is invalid.')); } }
  return this.ingest(Buffer.from(await file.arrayBuffer()),file.name,origin);
 }
 /** Stores media once per content hash. A known hash returns the existing entry, used again and out of Sampah;
  * one deleted for good gets its file back under the same id, so the jobs that used it are whole again (D32). */
 async ingest(buffer: Buffer, name: string, origin?: UploadOrigin): Promise<Upload> {
  let type: string; try { type=sniffMediaBytes(buffer); } catch { type=''; }
  const ext=MEDIA_EXTENSIONS[type]; if(!ext) throw new Error(this.db.uiText('Format file harus PNG, JPEG, WebP, MP4, atau MOV.', 'Choose a PNG, JPEG, WebP, MP4, or MOV file.'));
  const hash=createHash('sha256').update(buffer).digest('hex');
  return this.withMediaLock(async () => {
   const existing=this.db.uploadByHash(hash), now=new Date().toISOString();
   if(existing && !existing.view.deletedAt) { existing.view.lastUsedAt=now; delete existing.view.trashedAt; this.db.saveUpload(existing); return existing.view; }
   const id=existing?.view.id ?? randomUUID(), dir=join(this.db.dir,'media',id); await mkdir(dir,{recursive:true,mode:0o700}); const original=join(dir,`original.${ext}`);
   const put=(upload:StoredUpload)=>{ if(existing) this.db.saveUpload(upload); else this.db.putUpload(upload); return upload.view; };
   try {
    await writeFile(original,buffer,{mode:0o600});
    const {deletedAt:_,...kept}: Omit<Upload,'kind'>=existing?.view ?? {id,name,url:`/api/media/${id}`,sha256:hash,createdAt:now,...(origin ? {origin} : {})};
    const fields={...kept,lastUsedAt:now};
    if(type.startsWith('image/')) { const prepared=await prepareImage(original,dir); return put({view:{...fields,kind:'image',width:prepared.width,height:prepared.height},original,mime:type,prepared,...(existing?.groups ? {groups:existing.groups} : {})}); }
    const probe=await probeVideo(original); if(probe.duration>15) throw new Error(this.db.uiText('Video maksimal 15 detik. Potong video terlebih dahulu.', 'Videos are limited to 15 seconds. Trim the video first.'));
    return put({view:{...fields,kind:'video',width:probe.width,height:probe.height,durationSeconds:probe.duration},original,mime:type});
   } catch(e) { await rm(dir,{recursive:true,force:true}); throw e; }
  });
 }
 async preview(id:string,side:number): Promise<MediaFile> {
  const u=this.db.upload(id); if(u.view.kind!=='image') throw new Error(this.db.uiText('Pratinjau hanya tersedia untuk gambar.', 'Previews are available for images only.'));
  const t=await ensureThumbnail(u.original,join(this.db.dir,'media',id,`preview-${side}.webp`),side,'inside'); return {path:t.path,mime:t.mimeType,size:t.size};
 }
 /** What uses each upload, marking the jobs that are working with it right now. */
 uploadReferences(): Map<string,UploadReferences> {
  const refs=this.db.uploadReferences(), busy=this.busyJobIds();
  for(const ref of refs.values()) ref.jobs=ref.jobs.map(job=>busy.has(job.id) ? {...job,busy:true} : job);
  return refs;
 }
 /** Uploads without a hash lost their file before the gallery migration: nothing to show or reuse. */
 listGallery(trashed:boolean) { const refs=this.uploadReferences(), grouping=this.grouping(); return this.db.uploads().filter(u=>u.view.sha256 && !u.view.deletedAt && !!u.view.trashedAt===trashed).map(u=>({...u.view,...grouping(u),usedBy:refs.get(u.view.id) ?? {jobs:[],characters:[]},...this.originJob(u.view)})).sort((a,b)=>(b.lastUsedAt ?? '').localeCompare(a.lastUsedAt ?? '')); }
 private originJob(view:Upload): Pick<GalleryItem,'originJob'> { if(view.origin?.kind!=='generated') return {}; try { const job=this.db.job(view.origin.jobId); return {originJob:{id:job.id,number:job.number,menu:job.menu}}; } catch { return {}; } }
 /** Each upload's Gallery groups (D50), read from the jobs once for a whole listing. */
 grouping(): (upload:StoredUpload)=>Pick<GalleryItem,'groups'|'groupsLocked'> {
  const automatic=automaticGroups(this.db.jobs(),this.db.generations(),this.db.characters());
  return u=>({groups:u.view.kind==='image' ? orderedGroups(u.groups ?? automatic.get(u.view.id) ?? []) : [],groupsLocked:u.view.kind==='image' && !!u.groups});
 }
 /** Changes images' groups by hand, which locks them; videos have none and are left alone. */
 setUploadGroups(ids:string[],change:GroupChange): string[] {
  const named='set' in change ? change.set ?? [] : ['add' in change ? change.add : change.remove];
  if(!named.every(group=>MEDIA_GROUPS.includes(group))) throw new Error(this.db.uiText('Kelompok tidak valid.', 'The group is invalid.'));
  const grouping=this.grouping(), changed:string[]=[];
  for(const u of [...new Set(ids)].map(id=>this.db.upload(id))) {
   if(u.view.kind!=='image' || u.view.deletedAt) continue;
   if('set' in change && change.set===null) delete u.groups;
   else u.groups=orderedGroups('set' in change ? change.set! : 'add' in change ? [...grouping(u).groups,change.add] : grouping(u).groups.filter(group=>group!==change.remove));
   this.db.saveUpload(u); changed.push(u.view.id);
  }
  return changed;
 }
 setUploadsTrashed(ids:string[],trashed:boolean) { const changed:string[]=[]; for(const id of new Set(ids)) { const u=this.db.upload(id); if(u.view.deletedAt || !!u.view.trashedAt===trashed) continue; if(trashed) u.view.trashedAt=new Date().toISOString(); else delete u.view.trashedAt; this.db.saveUpload(u); changed.push(id); } return changed; }
 /** Deletes media in Sampah for good. Jobs that used it show it as deleted; saved characters and working jobs keep theirs (D32). */
 deleteUploads(ids:string[]): Promise<DeleteResult> {
  return this.withMediaLock(async () => {
   const refs=this.uploadReferences(), deleted:string[]=[], rejected:DeleteResult['rejected']=[];
   for(const id of new Set(ids)) {
    const used=refs.get(id);
    const reason=(used && uploadRefReason(used,this.db.appLocale())) ?? (this.db.upload(id).view.trashedAt ? null : this.db.uiText('Media belum berada di Sampah.', 'Move this media to Trash before deleting it.'));
    if(reason) rejected.push({id,reason}); else deleted.push(id);
   }
   this.db.removeUploads(deleted);
   for(const id of deleted) await rm(join(this.db.dir,'media',id),{recursive:true,force:true});
   return {deleted,rejected};
  });
 }
 /** The file behind /api/media/<id>. `thumbnail` (px) asks for a small WebP copy: of the image, or of an
  * early frame of a video. An image sharp cannot read is served as the original. */
 async media(id:string,thumbnail?:number): Promise<MediaFile> {
  const u=this.db.upload(id);
  if(thumbnail) {
   const dir=join(this.db.dir,'media',id), out=join(dir,`thumb-${thumbnail}.webp`);
   // A video has no fallback an <img> can show: a failed poster throws (404), so the tile switches
   // to <video> at once instead of downloading the whole clip into an <img>.
   if(u.view.kind==='video') { const poster=join(dir,'poster.jpg'); await ensureVideoPoster(u.original,poster); const t=await ensureThumbnail(poster,out,thumbnail); return {path:t.path,mime:t.mimeType,size:t.size}; }
   try { const t=await ensureThumbnail(u.original,out,thumbnail); return {path:t.path,mime:t.mimeType,size:t.size}; }
   catch { /* sharp cannot read it: serve the original */ }
  }
  return {path:u.original,mime:u.mime,size:(await stat(u.original)).size};
 }
 /** A copy of an uploaded video without sound, for Flow's video editor (D49). */
 async silentVideo(id:string): Promise<MediaFile> {
  const u=this.db.upload(id);
  if(u.view.kind!=='video') throw new Error(this.db.uiText('Salinan tanpa suara hanya tersedia untuk video.', 'A silent copy is available only for videos.'));
  const path=join(this.db.dir,'media',id,`silent${extname(u.original)}`);
  await ensureSilentVideo(u.original,path,{locale:this.db.appLocale()});
  return {path,mime:u.mime,size:(await stat(path)).size};
 }
 async choices(refresh = false): Promise<RunnerChoice[]> {
  if (refresh) this.modelLists.clear();
  const overrides = this.db.runnerPaths();
  const detected = await detectRunners({ overrides });
  const jobs = this.db.jobs();
  const choices: RunnerChoice[] = detected.filter(x => x.id !== 'openai-compatible').map(d => ({ key: d.id, runnerId: d.id, label: labels[d.id], installed: d.installed, version: d.version, path: d.path, error: d.error, manualPath: d.id === 'openai-compatible' ? undefined : overrides[d.id], models: [] }));
  choices.push(...await Promise.all(this.db.agentAccounts().map(account => this.accountChoice(account))));
  for (const c of this.db.connections()) choices.push({ key: `openai-compatible:${c.id}`, runnerId: 'openai-compatible', connectionId: c.id, label: c.name, installed: true, models: [] });
  await Promise.all(choices.map(async choice => {
   const listed = choice.installed ? await this.listFor(choice) : [];
   const labelOf = new Map(listed.map(m => [m.id, m.label]));
   // Keep ids the list may not carry: the connection's default and ones already used by a job.
   const extra = choice.connectionId ? [this.db.connection(choice.connectionId).defaultModel] : [];
   const used = jobs.filter(j => j.runner.runnerId === choice.runnerId && j.runner.connectionId === choice.connectionId && j.runner.accountId === choice.accountId).map(j => j.runner.model ?? '');
   choice.models = [...new Set(['', ...extra, ...used, ...labelOf.keys()])].map(id => ({ id, label: labelOf.get(id) ?? (id || this.db.uiText('Bawaan runner', 'Runner default')), vision: this.db.vision(selectionKey({ runnerId: choice.runnerId, connectionId: choice.connectionId, accountId: choice.accountId, model: id })) }));
  }));
  return choices;
 }
 private async accountChoice(account: StoredAgentAccount): Promise<RunnerChoice> {
  const [{ path, error }, signedIn] = await Promise.all([agentCommand(this.db, account.agentId), hasToken(account.agentId, accountFolder(this.db, account))]);
  return { key: `${account.agentId}:${account.id}`, runnerId: account.agentId, accountId: account.id, label: accountLabel(account), installed: Boolean(path) && signedIn, path, error: error ?? (signedIn ? undefined : this.db.uiText('Akun belum login.', 'This account is not signed in.')), models: [] };
 }
 async vision(s:RunnerSelection) { const locale=this.db.appLocale(); const adapter=await this.adapter(s,this.db); const tracking: RunnerAdapter={id:adapter.id,invoke:async req=>{const result=await adapter.invoke(req); const mode=result.meta?.structuredMode; if(s.connectionId && ['json_schema','json_object','prompt'].includes(String(mode))) this.db.setMode(s.connectionId,mode as StructuredMode); return result;}}; const result=await testVision(tracking,s.model || undefined); if(result.error && UNRELATED_TO_VISION.has(result.error.kind)) throw new Error(result.error.kind==='quota' ? result.error.messageFor(locale) : jobFailureMessage(locale,result.error.kind), {cause:result.error}); const status={passed:result.passed,...(!result.passed ? {reason:translate(locale, 'Tes vision gagal. Pastikan model dapat membaca gambar.', 'The vision test failed. Choose a model that can read images.')} : {}),testedAt:new Date().toISOString()}; this.db.setVision(selectionKey(s),status); return status; }
 private image(id:string,label:`@image_${number}`): LabeledImage { const u=this.db.upload(id); if(!u.prepared) throw new Error(this.db.uiText('Gambar referensi tidak valid.', 'The reference image is invalid.')); return {label,image:u.prepared,name:u.view.name}; }
 private async input(input:JobInput) { if(input.menu==='character') return {menu:'character' as const, value:{...input.options,image:this.image(input.uploadId,'@image_1')}}; if(input.menu==='reverse') return {menu:'reverse' as const, value:{...input.options,image:this.image(input.uploadId,'@image_1')}}; if(input.menu==='composer') { const {savedCharacterId,savedIdentity,menu:_,...rest}=input; const identity=savedIdentity ?? (savedCharacterId ? this.db.character(savedCharacterId).identity : undefined); return {menu:'composer' as const,value:{...rest,images:input.images.map(x=>this.image(x.uploadId,x.label)),...(identity ? {savedCharacter:{identity}} : {})}}; } const video=this.db.upload(input.videoUploadId); if(video.view.kind!=='video') throw new Error(this.db.uiText('Video referensi tidak valid.', 'The reference video is invalid.'));
  // Prompts are assembled from the analysis alone, so editing a job survives a deleted video.
  const grid=video.view.deletedAt ? {path:'',mimeType:'image/jpeg' as const} : await extractFrameGrid(video.original,join(this.db.dir,'media',video.view.id)); return {menu:'motion' as const,value:{...input.options,photo:this.image(input.photoUploadId,'@image_1'),frameGrid:{label:'@image_2' as const,image:grid},videoName:video.view.name}}; }
 /** Current saved identity; a duplicated job keeps its frozen copy if the character is gone. */
 private frozenIdentity(id:string,fallback?:string) { try { return this.db.character(id).identity; } catch(e) { if(fallback) return fallback; throw e; } }
 private uploads(input:JobInput) { return uploadIds(input).map(id=>this.db.upload(id).view); }
 /** Reports whether this service still owns running analysis jobs or queued/running image generations. */
 hasActiveJobs(): boolean { return this.running.size > 0 || this.db.generatingJobIds().size > 0 || this.agents.busy; }
 private busyJobIds(): Set<string> { return new Set([...this.running.keys(),...this.editing.keys(),...this.db.generatingJobIds()]); }
 /** Runners read the original files, so work that needs a deleted one is refused before it starts. */
 private assertMedia(job:Pick<Job,'input'|'uploads'>) { const reason=deletedMediaReason(job,this.db.appLocale()); if(reason) throw new Error(reason); }
 /** Marks orphaned running jobs (not owned by this process) as failed; invoke only at worker startup. */
 reconcileInterrupted(): string[] {
  const reconciled: string[] = [];
  const finishedAt = new Date().toISOString();
  for (const job of this.db.jobs()) {
   if (job.status !== 'running' || this.running.has(job.id)) continue;
   this.db.saveJob({ ...job, status: 'failed', finishedAt, error: { kind: 'runner-failed', message: translate(job.locale ?? 'id', 'Analisis terhenti karena backend berhenti sebelum job selesai.', 'Analysis stopped because the backend shut down before the job finished.') } });
   reconciled.push(job.id);
  }
  return reconciled;
 }
 /** The runner's display name. Refuses a runner that cannot do the work. */
 private runnerLabel(runner:RunnerSelection):string {
  if(this.db.vision(selectionKey(runner))?.passed===false) throw new Error(this.db.uiText('Model ini tidak lolos tes vision.', 'This model did not pass the vision test.'));
  const invalid=()=>new Error(this.db.uiText('Runner tidak valid.', 'The runner is invalid.'));
  if(runner.accountId) { const account=this.db.agentAccount(runner.accountId); if(account.agentId!==runner.runnerId) throw invalid(); return accountLabel(account); }
  const label=runner.runnerId==='openai-compatible'?this.db.connection(runner.connectionId ?? '').name:labels[runner.runnerId];
  if(!label) throw invalid();
  return label;
 }
 /** `start` for callers: a trial that has not started is checked against the server first (D51). */
 async launch(req:StartJobRequest,requestId?:string) {
  await prepareWork(this.db);
  return this.start(req,requestId);
 }
 start(req:StartJobRequest,requestId?:string) {
  assertWorkAllowed(this.db);
  let idempotency: { requestId: string; payloadHash: string } | undefined;
  if (requestId !== undefined) {
   if (typeof requestId !== 'string' || !requestId.trim()) throw new Error(this.db.uiText('ID permintaan tidak valid.', 'The request ID is invalid.'));
   const payloadHash = requestPayloadHash(req);
   const existing = this.db.startRequest(requestId);
   if (existing) {
    if (existing.payloadHash !== payloadHash) throw new Error(this.db.uiText('ID permintaan sudah digunakan dengan payload berbeda.', 'This request ID was already used with a different payload.'));
    return { jobId: existing.jobId };
   }
   idempotency = { requestId, payloadHash };
  }
  const label=this.runnerLabel(req.runner); const uploads=this.uploads(req.input); this.assertMedia({input:req.input,uploads}); // Freeze the saved identity on the job so later block edits survive the character being renamed or deleted.
  const input:JobInput=req.input.menu==='composer' && req.input.savedCharacterId ? {...req.input,savedIdentity:this.frozenIdentity(req.input.savedCharacterId,req.input.savedIdentity)} : req.input.menu==='reverse' ? freshReverseInput(req.input) : req.input;
  const now=new Date().toISOString();
  const { job, created } = this.db.createJobWithRequest({id:randomUUID(),menu:req.input.menu,status:'running',createdAt:now,runner:{...req.runner,label},input,uploads,panels:[],rawEdited:false,locale:this.db.appLocale()},idempotency,uploadIds(input));
  if (!created) return { jobId: job.id };
  const controller=new AbortController(); this.running.set(job.id,controller); void this.execute(job.id,controller); return {jobId:job.id};
 }
 private async execute(id: string, controller: AbortController) {
  const job = this.db.job(id);
  const locale = job.locale ?? "id";
  try {
   const input = await this.input(job.input);
   const request = input.menu === 'character' ? character.buildAnalysisRequest(input.value, locale)
    : input.menu === 'composer' ? composer.buildAnalysisRequest(input.value, locale)
    : input.menu === 'reverse' ? reverse.buildAnalysisRequest(input.value, locale)
    : motion.buildAnalysisRequest(input.value, locale);
   const output = await runStructured<z.ZodType>(await this.adapter(job.runner, this.db), {
    ...request, model: job.runner.model || undefined, signal: controller.signal,
   });
   if (controller.signal.aborted) throw new RunnerError(job.runner.runnerId, 'aborted', 'cancelled');

   const result = assembleFor(input, output.data, locale);
   const warningProvenance = !result.refusal ? buildWarningProvenance(input.menu, output.data, result.warnings) : undefined;
   if (job.runner.connectionId && ['json_schema', 'json_object', 'prompt'].includes(String(output.meta?.structuredMode))) {
    this.db.setMode(job.runner.connectionId, output.meta!.structuredMode as StructuredMode);
   }
   if (!warningProvenance) delete job.warningProvenance;
   Object.assign(job, {
    status: result.refusal ? 'failed' : 'done',
    analysis: output.data, result,
    ...(warningProvenance ? { warningProvenance } : {}),
    panels: assembledPanels(input.menu, result),
    usage: output.usage, durationMs: output.durationMs, attempts: output.attempts,
    finishedAt: new Date().toISOString(),
    ...(result.refusal ? { error: { kind: 'refused', message: result.refusal } } : {}),
   });
   if (this.db.job(id).status === 'running') {
    if (!result.refusal) workSucceeded();
    this.db.saveJob(job, output.rawOutput);
   }
  } catch (error) {
   const kind = controller.signal.aborted ? 'aborted' : error instanceof RunnerError ? error.kind : 'input';
   const message = error instanceof RunnerError && (kind === 'refused' || kind === 'quota') ? error.messageFor(locale) : jobFailureMessage(locale, kind);
   Object.assign(job, {
    status: kind === 'aborted' ? 'cancelled' : 'failed',
    finishedAt: new Date().toISOString(),
    error: { kind, message },
   });
   if (this.db.job(id).status === 'running') this.db.saveJob(job);
  } finally {
   this.running.delete(id);
  }
 }
 cancel(id:string) {
  const job=this.db.job(id);
  if(job.status==='running') {
   const controller=this.running.get(id);
   if(controller) controller.abort();
   else this.db.saveJob({...job,status:'cancelled',finishedAt:new Date().toISOString(),error:{kind:'aborted',message:jobFailureMessage(job.locale ?? "id", 'aborted')}});
  }
  return this.db.job(id);
 }
 /** Hides or restores jobs; returns the ids that actually changed. Running jobs stay visible. */
 setArchived(ids:string[],archived:boolean) { const hidden=this.db.archivedIds(); const changed=[...new Set(ids)].filter(id=>hidden.has(id)!==archived && !(archived && this.db.job(id).status==='running')); for(const id of changed) this.db.setArchived(id,archived); return changed; }
 /** Deletes archived jobs for good (D32). Their generated images move to Sampah; the media they used stays. */
 deleteJobs(ids:string[]): DeleteJobsResult {
  const archived=this.db.archivedIds(), busy=this.busyJobIds(), deleted:string[]=[], rejected:DeleteResult['rejected']=[];
  for(const id of new Set(ids)) {
   if(!archived.has(id)) rejected.push({id,reason:this.db.uiText('Job belum berada di Arsip.', 'Move this job to Archive before deleting it.')});
   else if(busy.has(id)) rejected.push({id,reason:this.db.uiText('Job masih memproses atau membuat gambar.', 'This job is still processing or generating an image.')});
   else deleted.push(id);
  }
  const trashedUploadIds=this.setUploadsTrashed(deleted.flatMap(id=>galleryImages(this.db.job(id)).map(image=>image.id)),true);
  this.db.deleteJobs(deleted);
  return {deleted,rejected,trashedUploadIds};
 }
 /** Names or renames a job, running or not; an empty name clears it. Returns the stored name. */
 renameJob(id:string,name:string):string|null { const clean=name.trim().replace(/\s+/g,' '); if(clean.length>JOB_NAME_MAX) throw new Error(this.db.uiText(`Nama job maksimal ${JOB_NAME_MAX} karakter.`, `Job names can use up to ${JOB_NAME_MAX} characters.`)); this.db.job(id); this.db.setJobName(id,clean); return clean || null; }
 list():JobSummary[] {const hidden=this.db.archivedIds(); return this.db.jobs().map(j=>({...(hidden.has(j.id) ? {archived:true} : {}),...(j.name ? {name:j.name} : {}),id:j.id,number:j.number,menu:j.menu,status:j.status,createdAt:j.createdAt,runnerLabel:j.runner.label,thumbnails:inputUploads(j).map(x=>({url:x.url,...(x.deletedAt ? {deleted:true} : {})})),firstPromptExcerpt:j.panels[0]?.text.slice(0,160),...generationSummary(j),...(j.result?.refusal || j.error?.kind==='refused' ? {refused:true} : {})}));}
 /** Reassembles the prompts from edited analysis blocks and, for Character and Composer, new output ratios. */
 async update(id:string,analysis:unknown,locale?:Locale,ratios:RatioEdit={}) {
  const job=this.db.job(id); if(job.status!=='done') throw new Error(this.db.uiText('Job belum selesai.', 'The job has not finished.'));
  const targetLocale = locale ?? assemblyLocaleOf(job);
  const errorLocale = locale ?? this.db.appLocale();
  job.input=this.withRatios(job.input,ratios);
  const input=await this.input(job.input);
  const parsed=input.menu==='character'?character.analysisSchema.parse(analysis):input.menu==='composer'?composer.analysisSchema.parse(analysis):input.menu==='reverse'?this.currentReverse(analysis):motion.analysisSchema.parse(analysis);
  const previousWarnings = previousJobWarnings(input, job);
  const result=assembleFor(input,parsed,targetLocale,errorLocale);
  if (!result.refusal) {
   const nextProvenance = buildWarningProvenance(input.menu, parsed, result.warnings);
   const preserved = (job.result?.warnings ?? []).filter((warning) =>
    !previousWarnings.system.has(warning) &&
    !previousWarnings.analysis.has(warning),
   );
   const merged = [
    ...new Set([
     ...(result.warnings ?? []),
     ...preserved,
    ]),
   ];
   if (merged.length) result.warnings = merged;
   else if (result.warnings) result.warnings = [];
   job.warningProvenance = nextProvenance;
  } else {
   delete job.warningProvenance;
  }
  if (locale !== undefined) job.assemblyLocale = locale;
  job.analysis=parsed; job.result=result; job.panels=assembledPanels(job.menu,result,job.panels); job.rawEdited=false; this.db.saveJob(job); return withPosePrompts(job);
 }
 private withRatios(input:JobInput,{ratio,sheetRatio}:RatioEdit):JobInput {
  if(ratio===undefined && sheetRatio===undefined) return input;
  const valid=[ratio,sheetRatio].every(r=>r===undefined || IMAGE_RATIOS.includes(r));
  if(valid && input.menu==='character') return {...input,options:{...input.options,...(ratio ? {ratio} : {}),...(sheetRatio ? {sheetRatio} : {})}};
  if(valid && input.menu==='composer' && ratio && ratio!=='auto' && !sheetRatio) return {...input,ratio};
  throw new Error(this.db.uiText('Rasio tidak valid.', 'The aspect ratio is invalid.'));
 }
 /** Picks the outfit photo or pose guide Composer's final prompts send (D37): a generated one, or any image in Galeri. Null drops the pose guide. */
 chooseStepPhoto(id:string,step:composer.Step,uploadId:string|null):Job {
  const job=this.db.job(id);
  if(!job.panels.some(p=>p.index===composer.STEP_PANELS[step]) || job.menu!=='composer') throw new Error(this.db.uiText('Job ini tidak memakai foto terpisah untuk langkah ini.', 'This job does not use a separate photo for this step.'));
  if(uploadId===null && step==='outfit') throw new Error(this.db.uiText('Foto outfit wajib ada.', 'An outfit photo is required.'));
  const upload=uploadId===null ? undefined : this.db.upload(uploadId);
  if(upload && (!upload.prepared || upload.view.trashedAt || upload.view.deletedAt)) throw new Error(this.db.uiText('Pilih gambar yang masih ada di Galeri.', 'Choose an image that is still in the Gallery.'));
  job.stepPhotos={...job.stepPhotos,[step]:{uploadId,chosenAt:new Date().toISOString()}};
  const picked=new Set(Object.values(job.stepPhotos).map(pick=>pick.uploadId)), inputs=inputUploads(job);
  const known=new Map([...job.uploads,...(upload ? [upload.view] : [])].map(u=>[u.id,u]));
  job.uploads=[...inputs,...[...known.values()].filter(u=>picked.has(u.id) && !inputs.some(input=>input.id===u.id))];
  this.db.saveJob(job);
  return this.db.job(id);
 }
 async composerPreview(id:string,analysis:unknown,ratio?:FrameRatio) {
  const locale = this.db.appLocale();
  const job=this.db.job(id); if(job.status!=='done' || job.input.menu!=='composer') throw new Error(this.db.uiText('Job Composer belum selesai.', 'The Composer job has not finished.'));
  const input=await this.input(this.withRatios(job.input,{ratio})); if(input.menu!=='composer') throw new Error(this.db.uiText('Input tidak valid.', 'The input is invalid.'));
  const parsed=composer.analysisSchema.parse(analysis);
  try {
   const result=composer.assemble(parsed,input.value,locale);
   return {prompts:result.poseGuide && stepPhoto(job,'pose') ? result.poseGuide.prompts : result.prompts,warnings:result.warnings??[],policySwaps:result.policySwaps??[],refusal:result.refusal};
  } catch(e) {
   if(e instanceof Error && e.message.startsWith('Unknown image mention: ')) {
    const reference = e.message.slice('Unknown image mention: '.length);
    throw new Error(translate(locale, `Lampiran tidak dikenal: ${reference}`, `Unknown attachment: ${reference}`));
   }
   throw e;
  }
 }
 /** Edits run on `runner`, the one in the top bar (D36). MCP has no top bar, so it falls back to the job's own. */
 async composerDraftRegenerate(id:string,slot:string,analysis:unknown,runner?:RunnerSelection) {
  const locale = this.db.appLocale();
  const job=this.db.job(id); if(job.status!=='done' || job.input.menu!=='composer') throw new Error(this.db.uiText('Job Composer belum selesai.', 'The Composer job has not finished.'));
  if(!['identity','variants','outfit','scene','light','direction'].includes(slot)) throw new Error(this.db.uiText('Slot tidak valid.', 'The slot is invalid.'));
  if(slot==='identity' && job.input.savedCharacterId) throw new Error(this.db.uiText('Identitas tersimpan tidak bisa dibuat ulang.', 'A saved identity cannot be regenerated.'));
  const input=await this.input(job.input); if(input.menu!=='composer') throw new Error(this.db.uiText('Input tidak valid.', 'The input is invalid.'));
  const draft=composer.analysisSchema.parse(analysis);
  const request=composer.buildSlotRequest(slot as composer.Slot,input.value,draft,locale);
  const output = await this.runEdit(job, request, locale, runner ?? job.runner);
  const merged=composer.analysisSchema.parse({...draft,...(output.data as object)});
  // Same checks as saving (refusal, variant count, @image references), so a bad regeneration never reaches the draft.
  let check;
  try {
   check=composer.assemble(merged,input.value,locale);
  } catch(e) {
   if(e instanceof Error && e.message.startsWith('Unknown image mention: ')) {
    const reference = e.message.slice('Unknown image mention: '.length);
    throw new Error(translate(locale, `Lampiran tidak dikenal: ${reference}`, `Unknown attachment: ${reference}`));
   }
   throw e;
  }
  if(check.refusal) throw new Error(refusedEditMessage(locale, check.refusal));
  return merged;
 }
 private async runEdit<S extends z.ZodType>(job: Job, request: StructuredRequest<S>, locale: Locale, runner: RunnerSelection) {
  await prepareWork(this.db);
  assertWorkAllowed(this.db);
  this.runnerLabel(runner);
  if(request.images.length) this.assertMedia(job);
  this.editing.set(job.id,(this.editing.get(job.id) ?? 0)+1);
  try {
   const output = await runStructured(await this.adapter(runner, this.db), { ...request, model: runner.model || undefined });
   if (!(output.data as { refusal?: string }).refusal) workSucceeded();
   return output;
  } catch (error) {
   if (!(error instanceof RunnerError)) throw error;
   if (error.kind === 'quota') throw new Error(error.messageFor(locale), { cause: error });
   if (error.kind === 'refused') throw new Error(refusedEditMessage(locale, error.messageFor(locale)), { cause: error });
   const message = jobFailureMessage(locale, error.kind);
   throw new Error(error.kind === 'runner-failed' ? `${message} ${error.messageFor(locale)}` : message, { cause: error });
  } finally {
   const left=this.editing.get(job.id)!-1; if(left) this.editing.set(job.id,left); else this.editing.delete(job.id);
  }
 }
 async availableUploads(ids:string[]):Promise<Upload[]> {
  const uploads=await Promise.all(ids.slice(0,4).map(async id=>{try {const u=this.db.upload(id); await stat(u.original); if(u.prepared) await stat(u.prepared.path); return !u.view.trashedAt ? u.view : undefined;} catch {return undefined;}}));
  return uploads.filter((u):u is Upload=>!!u);
 }
 async regenerate(id:string,slot:string,selected?:RunnerSelection) { const locale=this.db.appLocale(); const job=this.db.job(id); const runner=selected ?? job.runner; if(job.status!=='done') throw new Error(this.db.uiText('Job belum selesai.', 'The job has not finished.')); const input=await this.input(job.input); let request; if(input.menu==='character') { if(!(slot in character.analysisSchema.shape) || slot==='refusal' || slot==='species' || slot==='noteChanges') throw new Error(this.db.uiText('Slot tidak valid.', 'The slot is invalid.')); request=character.buildSlotRequest(slot as character.Slot,input.value,character.analysisSchema.parse(job.analysis),locale); } else if(input.menu==='composer') {if(!(slot in composer.analysisSchema.shape) || slot==='refusal') throw new Error(this.db.uiText('Slot tidak valid.', 'The slot is invalid.')); request=composer.buildSlotRequest(slot as composer.Slot,input.value,composer.analysisSchema.parse(job.analysis),locale);} else if(input.menu==='reverse') throw new Error(this.db.uiText('Reverse tidak punya slot untuk dibuat ulang. Ubah isinya atau analisis ulang.', 'Reverse has no slots to regenerate. Change its content or re-analyze.')); else {if(!(slot in motion.analysisSchema.shape) || slot==='refusal') throw new Error(this.db.uiText('Slot tidak valid.', 'The slot is invalid.')); request=motion.buildSlotRequest(slot as motion.Slot,input.value,motion.analysisSchema.parse(job.analysis),locale);} const output=await this.runEdit<z.ZodType>(job,request,locale,runner); return this.update(id,{...(job.analysis as object),...(output.data as object)},locale); }
 /** The analysis of a Reverse job that can still be edited; jobs from before D47 only keep their prompts. */
 private currentReverse(analysis:unknown):reverse.Analysis {
  const parsed=reverse.analysisSchema.safeParse(analysis);
  if(!parsed.success) throw new Error(this.db.uiText('Isi job ini tidak bisa diubah: hasilnya dari Reverse versi lama atau analisisnya tidak valid. Analisis ulang gambarnya.', 'This job\'s content cannot be changed: it is from the older Reverse or its analysis is invalid. Re-analyze the image.'));
  return parsed.data;
 }
 private async reverseJob(id:string) {
  const job=this.db.job(id);
  if(job.status!=='done' || job.input.menu!=='reverse') throw new Error(this.db.uiText('Job Reverse belum selesai.', 'The Reverse job has not finished.'));
  const analysis=this.currentReverse(job.analysis), input=await this.input(job.input);
  if(input.menu!=='reverse') throw new Error(this.db.uiText('Input tidak valid.', 'The input is invalid.'));
  return {job,analysis,input:input.value};
 }
 /** Everything a Reverse prompt mentions that can be replaced, with its current content. */
 async reverseContent(id:string):Promise<reverse.Item[]> { const {analysis,input}=await this.reverseJob(id); return reverse.items(analysis,input); }
 /** Replaces a Reverse job's content (D47). The runner fits the rest of the image around it when needed. */
 async setReverseContent(id:string,edits:reverse.ContentEdits,selected?:RunnerSelection) {
  const locale=this.db.appLocale();
  const {job,analysis,input}=await this.reverseJob(id);
  reverse.validateEdits(analysis,input,edits,locale);
  let adaptation:reverse.Adaptation|undefined;
  if(reverse.needsAdaptation(analysis,input,edits)) {
   adaptation=(await this.runEdit(job,reverse.buildAdaptationRequest(analysis,input,edits,locale),locale,selected ?? job.runner)).data;
   if(adaptation.refusal) throw new Error(refusedEditMessage(locale,adaptation.refusal));
   // The runner took a while: a deleted job, newer content or a hand-edited prompt must not be overwritten.
   const snapshot=({input,analysis,panels}:Job)=>JSON.stringify([input,analysis,panels.map(p=>p.text)]);
   if(snapshot(this.db.job(id))!==snapshot(job)) throw new Error(this.db.uiText('Job ini berubah saat isinya diproses. Coba lagi.', 'This job changed while its content was processing. Try again.'));
  }
  const saved=this.db.job(id);
  if(saved.input.menu==='reverse') saved.input.options.content=reverse.mergeContent(analysis,input,edits,adaptation);
  this.db.saveJob(saved);
  return this.update(id,analysis);
 }
 panel(id:string,index:number,text?:string) {const job=this.db.job(id); const panel=job.panels.find(p=>p.index===index); if(!panel) throw new Error(this.db.uiText('Panel tidak ditemukan.', 'Panel not found.')); if(text===undefined) {panel.copiedAt=new Date().toISOString(); panel.copiedHash=promptTextHash(panel.text);} else {panel.text=text;panel.edited=true;job.rawEdited=true;} this.db.saveJob(job); return job;}
 async saveCharacter(id:string,name:string):Promise<SavedCharacter> { const job=this.db.job(id); if(job.status!=='done' || job.input.menu!=='character') throw new Error(this.db.uiText('Job karakter belum selesai.', 'The Character job has not finished.')); this.assertMedia(job); const input=await this.input(job.input); if(input.menu!=='character') throw new Error(this.db.uiText('Input tidak valid.', 'The input is invalid.')); const identity=character.identityString(character.analysisSchema.parse(job.analysis),input.value); if(!identity || !job.panels[0] || !job.panels[1]) throw new Error(this.db.uiText('Identitas karakter tidak tersedia.', 'Character identity is unavailable.')); const saved={id:randomUUID(),name:name.trim() || this.db.uiText('Karakter', 'Character'),identity,sourceUpload:this.db.upload(job.input.uploadId).view,basePrompt:job.panels[0].text,sheetPrompt:job.panels[1].text,createdAt:new Date().toISOString()}; this.db.saveCharacter(saved); return saved; }
}
function refusedEditMessage(locale: Locale, reason: string): string {
 return translate(locale, `Permintaan ditolak: ${reason}`, `Request refused: ${reason}`);
}

/** Failures that say nothing about whether the model reads images, so they must not block the model. */
const UNRELATED_TO_VISION = new Set<RunnerErrorKind>(['unavailable', 'auth', 'timeout', 'aborted', 'quota']);

function jobFailureMessage(locale: Locale, kind: NonNullable<Job['error']>['kind']): string {
 const messages: Record<typeof kind, [string, string]> = {
  unavailable: ['Runner tidak tersedia.', 'The runner is unavailable.'],
  auth: ['Autentikasi runner gagal.', 'Runner authentication failed.'],
  timeout: ['Waktu analisis habis.', 'Analysis timed out.'],
  aborted: ['Job dibatalkan.', 'The job was cancelled.'],
  quota: ['Kuota agent ini sudah habis.', 'This agent\'s quota is used up.'],
  'runner-failed': ['Runner gagal menjalankan analisis.', 'The runner failed to complete analysis.'],
  refused: ['Runner menolak permintaan.', 'The runner refused the request.'],
  'invalid-output': ['Hasil runner tidak valid.', 'The runner returned an invalid result.'],
  input: ['Input atau media tidak valid.', 'The input or media is invalid.'],
  media: ['Media tidak valid.', 'The media is invalid.'],
 };
 return translate(locale, ...messages[kind]);
}

function canonicalValue(value: unknown): unknown {
 if (value === null || typeof value !== 'object') return value;
 if (Array.isArray(value)) return value.map(v => (v === undefined ? null : canonicalValue(v)));
 const out: Record<string, unknown> = {};
 for (const key of Object.keys(value).sort()) {
  const v = (value as Record<string, unknown>)[key];
  if (v !== undefined) out[key] = canonicalValue(v);
 }
 return out;
}
function requestPayloadHash(req: StartJobRequest): string {
 const canonical = JSON.stringify(canonicalValue({ runner: req.runner, input: req.input }));
 return createHash('sha256').update(canonical).digest('hex');
}
/** A new analysis starts from the image alone: earlier content, and settings of the older Reverse, do not carry over. */
function freshReverseInput({menu,uploadId,options:{ownBrand,agentNotes}}:ReverseJobInput):ReverseJobInput {
 return {menu,uploadId,options:{...(ownBrand ? {ownBrand} : {}),...(agentNotes?.trim() ? {agentNotes:agentNotes.trim()} : {})}};
}
/** Latest generated image that still exists and is not in Sampah, and how many images the job has made. */
function generationSummary(job:Job): Pick<JobSummary,'latestGenerationUrl'|'generationCount'|'galleryGenerationCount'> {
 const count=(job.generations ?? []).filter(g=>g.status==='done').length, images=galleryImages(job), latest=images.at(-1);
 return count ? {generationCount:count,...(images.length ? {galleryGenerationCount:images.length} : {}),...(latest ? {latestGenerationUrl:latest.url} : {})} : {};
}
/** The job's generated images that are still in Galeri, oldest first. */
function galleryImages(job:Job): Upload[] { return (job.generations ?? []).flatMap(g=>g.status==='done' && g.image && !g.image.trashedAt && !g.image.deletedAt ? [g.image] : []); }
let singleton:Service|undefined; export function service() { if(!singleton) { singleton=new Service(store()); void singleton.imagegen.getStatus(true).catch(()=>{}); } return singleton; }
export {checkFfmpeg};
