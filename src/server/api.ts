import { createServerFn } from '@tanstack/react-start';
import type { ImageEngineId } from '../core/runner/imagegen-availability.ts';
import type { ConnectionInput, RunnerSelection, StartJobRequest, Job, ReversePartId, ReversePartSetting, FrameRatio, ImageRatio, RatioEdit } from './contract.ts';
import type { ManagedAgentId } from '../core/agents/account.ts';
import type { CliRunnerId } from '../core/runner/detect.ts';
import type { Step } from '../core/prompt/composer.ts';
import { resolveLocale, type Locale } from '../core/locale.ts';

export const getAppLocale = createServerFn().handler(async () => (await import('./store.server.ts')).store().appLocale());
export const saveAppLocale = createServerFn({ method: 'POST' })
  .validator((locale: Locale) => {
    if (locale !== 'id' && locale !== 'en') throw new Error('Unsupported language.');
    return locale;
  })
  .handler(async ({ data }) => { (await import('./store.server.ts')).store().setAppLocale(data); });

type Json = string | number | boolean | null | Json[] | { [key: string]: Json };
const serializableJob = (job: Job) => job as Omit<Job, 'analysis'> & { analysis?: Json };

export const uploadMedia = createServerFn({method:'POST'}).validator((data:FormData)=>data).handler(async ({data})=> (await import('./media-text.server.ts')).withMediaLocale(async () => (await import('./service.server.ts')).service().upload(data)));
export const listRunnerChoices = createServerFn().validator((data?:{refresh?:boolean})=>data).handler(async ({data})=>(await import('./service.server.ts')).service().choices(data?.refresh));
export const saveRunnerPath = createServerFn({method:'POST'}).validator((data:{id:CliRunnerId;path:string})=>data).handler(async ({data})=>(await import('./store.server.ts')).store().setRunnerPath(data.id,data.path));
export const agentsOverview = createServerFn().handler(async ()=>(await import('./service.server.ts')).service().agents.overview());
export const installAgent = createServerFn({method:'POST'}).validator((data:{id:ManagedAgentId})=>data).handler(async ({data})=>{(await import('./service.server.ts')).service().agents.install(data.id);});
export const cancelAgentInstall = createServerFn({method:'POST'}).validator((data:{id:ManagedAgentId})=>data).handler(async ({data})=>(await import('./service.server.ts')).service().agents.cancelInstall(data.id));
export const uninstallAgent = createServerFn({method:'POST'}).validator((data:{id:ManagedAgentId})=>data).handler(async ({data})=>(await import('./service.server.ts')).service().agents.uninstall(data.id));
/** Adds the account and starts its sign-in. */
export const addAgentAccount = createServerFn({method:'POST'}).validator((data:{agentId:ManagedAgentId;name:string})=>data).handler(async ({data})=>{const {agents}=(await import('./service.server.ts')).service(); agents.login(agents.add(data.agentId,data.name).id);});
export const renameAgentAccount = createServerFn({method:'POST'}).validator((data:{id:string;name:string})=>data).handler(async ({data})=>(await import('./service.server.ts')).service().agents.rename(data.id,data.name));
export const loginAgentAccount = createServerFn({method:'POST'}).validator((data:{id:string})=>data).handler(async ({data})=>{(await import('./service.server.ts')).service().agents.login(data.id);});
export const cancelAgentLogin = createServerFn({method:'POST'}).handler(async ()=>(await import('./service.server.ts')).service().agents.cancelLogin());
export const logoutAgentAccount = createServerFn({method:'POST'}).validator((data:{id:string})=>data).handler(async ({data})=>(await import('./service.server.ts')).service().agents.logout(data.id));
export const removeAgentAccount = createServerFn({method:'POST'}).validator((data:{id:string})=>data).handler(async ({data})=>(await import('./service.server.ts')).service().agents.remove(data.id));
export const checkMotionAvailability = createServerFn().validator((data?: { locale: Locale }) => data).handler(async ({ data }) => {
  const locale = data ? resolveLocale(data.locale) : (await import('./store.server.ts')).store().appLocale();
  return (await import('./service.server.ts')).checkFfmpeg({ locale });
});
export const runVisionTest = createServerFn({method:'POST'}).validator((data:RunnerSelection)=>data).handler(async ({data})=>(await import('./service.server.ts')).service().vision(data));
export const listConnections = createServerFn().handler(async ()=>(await import('./store.server.ts')).store().views());
export const saveConnection = createServerFn({method:'POST'}).validator((data:ConnectionInput)=>data).handler(async ({data})=>(await import('./store.server.ts')).store().saveConnection(data));
export const deleteConnection = createServerFn({method:'POST'}).validator((data:{id:string})=>data).handler(async ({data})=>(await import('./store.server.ts')).store().deleteConnection(data.id));
export const startJob = createServerFn({method:'POST'}).validator((data:StartJobRequest)=>data).handler(async ({data})=>(await import('./service.server.ts')).service().start(data));
export const getJob = createServerFn().validator((data:{id:string})=>data).handler(async ({data})=>serializableJob(await (await import('./service.server.ts')).service().job(data.id)));
export const listJobs = createServerFn().handler(async ()=>(await import('./service.server.ts')).service().list());
export const setJobsArchived = createServerFn({method:'POST'}).validator((data:{ids:string[];archived:boolean})=>data).handler(async ({data})=>(await import('./service.server.ts')).service().setArchived(data.ids,data.archived));
export const deleteJobs = createServerFn({method:'POST'}).validator((data:{ids:string[]})=>data).handler(async ({data})=>(await import('./service.server.ts')).service().deleteJobs(data.ids));
export const renameJob = createServerFn({method:'POST'}).validator((data:{id:string;name:string})=>data).handler(async ({data})=>(await import('./service.server.ts')).service().renameJob(data.id,data.name));
export const cancelJob = createServerFn({method:'POST'}).validator((data:{id:string})=>data).handler(async ({data})=>serializableJob((await import('./service.server.ts')).service().cancel(data.id)));
export const duplicateJob = createServerFn({method:'POST'}).validator((data:{id:string;runner:RunnerSelection})=>data).handler(async ({data})=>{const s=(await import('./service.server.ts')).service(); return s.start({runner:data.runner,input:s.db.job(data.id).input});});
export const regenerateSlot = createServerFn({method:'POST'}).validator((data:{jobId:string;slot:string;runner?:RunnerSelection})=>data).handler(async ({data})=>(await import('./service.server.ts')).service().regenerate(data.jobId,data.slot,data.runner).then(serializableJob));
export const updateAnalysis = createServerFn({method:'POST'}).validator((data:{jobId:string;analysis:unknown;ratios?:RatioEdit})=>data).handler(async ({data})=>(await import('./service.server.ts')).service().update(data.jobId,data.analysis,undefined,data.ratios).then(serializableJob));
export const setPanelText = createServerFn({method:'POST'}).validator((data:{jobId:string;index:number;text:string})=>data).handler(async ({data})=>serializableJob((await import('./service.server.ts')).service().panel(data.jobId,data.index,data.text)));
export const chooseStepPhoto = createServerFn({method:'POST'}).validator((data:{jobId:string;step:Step;uploadId:string|null})=>data).handler(async ({data})=>serializableJob((await import('./service.server.ts')).service().chooseStepPhoto(data.jobId,data.step,data.uploadId)));
export const markCopied = createServerFn({method:'POST'}).validator((data:{jobId:string;index:number})=>data).handler(async ({data})=>serializableJob((await import('./service.server.ts')).service().panel(data.jobId,data.index)));
export const listSavedCharacters = createServerFn().handler(async ()=>(await import('./store.server.ts')).store().characters());
export const saveCharacter = createServerFn({method:'POST'}).validator((data:{jobId:string;name:string})=>data).handler(async ({data})=>(await import('./service.server.ts')).service().saveCharacter(data.jobId,data.name));
export const renameCharacter = createServerFn({method:'POST'}).validator((data:{id:string;name:string})=>data).handler(async ({data})=>{const db=(await import('./store.server.ts')).store(); const character=db.character(data.id); character.name=data.name.trim(); if(!character.name) throw new Error(db.uiText('Nama wajib diisi.', 'Enter a name.')); db.saveCharacter(character); return character;});
export const deleteCharacter = createServerFn({method:'POST'}).validator((data:{id:string})=>data).handler(async ({data})=>(await import('./store.server.ts')).store().deleteCharacter(data.id));

export const getAboutInfo = createServerFn().handler(async ()=>({dataDir:(await import('./store.server.ts')).store().dir, nodeVersion:process.versions.node}));

export const reverseParts = createServerFn().validator((data:{jobId:string})=>data).handler(async ({data})=>(await import('./service.server.ts')).service().reverseParts(data.jobId));
export const setReverseParts = createServerFn({method:'POST'}).validator((data:{jobId:string;parts:Partial<Record<ReversePartId,ReversePartSetting>>})=>data).handler(async ({data})=>serializableJob(await (await import('./service.server.ts')).service().setReverseParts(data.jobId,data.parts)));
export const refineReversePart = createServerFn({method:'POST'}).validator((data:{jobId:string;partId:ReversePartId;text:string;runner?:RunnerSelection})=>data).handler(async ({data})=>(await import('./service.server.ts')).service().refineReversePart(data.jobId,data.partId,data.text,data.runner));

export const regenerateComposerDraft = createServerFn({method:'POST'}).validator((data:{jobId:string;slot:string;analysis:unknown;runner?:RunnerSelection})=>data).handler(async ({data})=>(await import('./service.server.ts')).service().composerDraftRegenerate(data.jobId,data.slot,data.analysis,data.runner));
export const previewComposerAnalysis = createServerFn({method:'POST'}).validator((data:{jobId:string;analysis:unknown;ratio?:FrameRatio})=>data).handler(async ({data})=>(await import('./service.server.ts')).service().composerPreview(data.jobId,data.analysis,data.ratio));
export const availableUploads = createServerFn({method:'POST'}).validator((data:{ids:string[]})=>({ids:Array.isArray(data?.ids)?data.ids.filter((id):id is string=>typeof id==='string' && id.length>0).slice(0,4):[]})).handler(async ({data})=>(await import('./service.server.ts')).service().availableUploads(data.ids));

export const listGallery = createServerFn().validator((data:{trashed:boolean})=>data).handler(async ({data})=>(await import('./service.server.ts')).service().listGallery(data.trashed));
export const setUploadsTrashed = createServerFn({method:'POST'}).validator((data:{ids:string[];trashed:boolean})=>data).handler(async ({data})=>(await import('./service.server.ts')).service().setUploadsTrashed(data.ids,data.trashed));
export const deleteUploads = createServerFn({method:'POST'}).validator((data:{ids:string[]})=>data).handler(async ({data})=>(await import('./service.server.ts')).service().deleteUploads(data.ids));

// Image generation (D22, D45).
export const getImagegenStatus = createServerFn().validator((data?:{refresh?:boolean})=>data).handler(async ({data})=>(await import('./service.server.ts')).service().imagegen.getStatus(data?.refresh));
export const setImagegenEnabled = createServerFn({method:'POST'}).validator((data:{enabled:boolean})=>({enabled:data?.enabled===true})).handler(async ({data})=>(await import('./service.server.ts')).service().imagegen.setEnabled(data.enabled));
export const setImagegenAccount = createServerFn({method:'POST'}).validator((data:{accountId?:string})=>data).handler(async ({data})=>(await import('./service.server.ts')).service().imagegen.setAccount(data.accountId));
export const setImageEngine = createServerFn({method:'POST'}).validator((data:{engine:ImageEngineId})=>data).handler(async ({data})=>(await import('./service.server.ts')).service().imagegen.setEngine(data.engine));
export const setComfyUrl = createServerFn({method:'POST'}).validator((data:{url:string})=>({url:String(data?.url??'')})).handler(async ({data})=>(await import('./service.server.ts')).service().imagegen.setComfyUrl(data.url));
export const testImagegen = createServerFn({method:'POST'}).handler(async ()=>(await import('./service.server.ts')).service().imagegen.test());
export const generateImage = createServerFn({method:'POST'}).validator((data:{jobId:string;panelIndex:number;ratio:ImageRatio})=>data).handler(async ({data})=>(await import('./service.server.ts')).service().imagegen.generate(data.jobId,data.panelIndex,data.ratio));
export const cancelGeneration = createServerFn({method:'POST'}).validator((data:{id:string})=>data).handler(async ({data})=>(await import('./service.server.ts')).service().imagegen.cancel(data.id));

// URL import and explicit yt-dlp management (D23).
export const urlImportMode = createServerFn().handler(async () => ({hosted:(await import('./url-import.server.ts')).isHosted()}));
export const startUrlImport = createServerFn({method:'POST'}).validator((data:{url:string;sessionId:string})=>data).handler(async ({data})=> (await import('./media-text.server.ts')).withMediaLocale(async () => (await import('./service.server.ts')).service().urlImport.start(data.url,data.sessionId)));
export const importItemThumbnail = createServerFn().validator((data:{sessionId:string;index:number})=>data).handler(async ({data})=> (await import('./media-text.server.ts')).withMediaLocale(async () => (await import('./service.server.ts')).service().urlImport.thumbnail(data.sessionId,data.index)));
export const downloadImportItem = createServerFn({method:'POST'}).validator((data:{sessionId:string;index:number})=>data).handler(async ({data})=> (await import('./media-text.server.ts')).withMediaLocale(async () => (await import('./service.server.ts')).service().urlImport.download(data.sessionId,data.index)));
export const importProgress = createServerFn().validator((data:{sessionId:string})=>data).handler(async ({data})=>(await import('./service.server.ts')).service().urlImport.progress(data.sessionId));
export const finishImport = createServerFn({method:'POST'}).validator((data:{sessionId:string;index:number})=>data).handler(async ({data})=> (await import('./media-text.server.ts')).withMediaLocale(async () => (await import('./service.server.ts')).service().urlImport.finish(data.sessionId,data.index)));
export const cancelImport = createServerFn({method:'POST'}).validator((data:{sessionId:string})=>data).handler(async ({data})=>(await import('./service.server.ts')).service().urlImport.cancel(data.sessionId));
export const ytdlpStatus = createServerFn().handler(async ()=>(await import('./service.server.ts')).service().urlImport.status());
export const installYtdlp = createServerFn({method:'POST'}).handler(async ()=> (await import('./media-text.server.ts')).withMediaLocale(async () => (await import('./service.server.ts')).service().urlImport.install()));
export const updateYtdlp = createServerFn({method:'POST'}).handler(async ()=> (await import('./media-text.server.ts')).withMediaLocale(async () => (await import('./service.server.ts')).service().urlImport.update()));
export const removeYtdlp = createServerFn({method:'POST'}).handler(async ()=>(await import('./service.server.ts')).service().urlImport.remove());
