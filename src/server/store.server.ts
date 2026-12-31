import { LOCALE_SETTING, resolveLocale, translate, type Locale } from '../core/locale.ts';
import { DatabaseSync } from 'node:sqlite';
import { mkdirSync, existsSync, readFileSync, writeFileSync, chmodSync, copyFileSync, statSync, rmSync } from 'node:fs';
import { homedir } from 'node:os';
import { isAbsolute, join } from 'node:path';
import { randomUUID, createHash } from 'node:crypto';
import { loadEnvFile } from 'node:process';
try { loadEnvFile(); } catch (e) { if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e; }
import { inputMedia, withPosePrompts } from '../lib/job-media.ts';
import type { MediaGroup } from '../lib/media-groups.ts';
import type { ConnectionInput, ConnectionView, Generation, Job, JobInput, SavedCharacter, StoredAgentAccount, Upload, VisionStatus } from './contract.ts';
import type { StructuredMode } from '../core/runner/openai-compatible.ts';
import type { CliRunnerId, RunnerOverrides } from '../core/runner/detect.ts';

export interface StoredUpload { view: Upload; original: string; mime: string; prepared?: { path: string; mimeType: 'image/png'|'image/jpeg'|'image/webp' }; /** Gallery groups chosen by hand (D50); absent while they follow the jobs. */ groups?: MediaGroup[] }
export function uploadIds(input: JobInput): string[] { return inputMedia(input).map(x=>x.uploadId); }
export interface UploadReferences { jobs: {id:string;number:number}[]; characters: {id:string;name:string}[] }
export interface Connection { id: string; name: string; baseUrl: string; defaultModel: string; apiKey: string; structuredMode?: StructuredMode; env?: boolean }
export function maskKey(key: string): string { return key ? (key.length <= 4 ? '…' : `${key.startsWith('sk-') ? 'sk-' : ''}…${key.slice(-4)}`) : 'Tidak ada key'; }
export class Store {
  readonly dir: string;
  readonly db: DatabaseSync;
  constructor(dir = process.env.PROMPT_STUDIO_DATA_DIR || join(homedir(), '.prompt-studio')) {
    this.dir = dir; mkdirSync(dir, { recursive: true, mode: 0o700 });
    rmSync(join(dir, 'tmp', 'import'), { recursive: true, force: true });
    const path=join(dir, 'studio.sqlite'), existed=existsSync(path);
    this.db = new DatabaseSync(path);
    const version=Number(this.db.prepare('PRAGMA user_version').get()!.user_version);
    if(version<2 && existed) { const checkpoint=this.db.prepare('PRAGMA wal_checkpoint(FULL)').get(); if(Number(checkpoint?.busy)!==0) throw new Error('Cadangan database gagal karena database sedang digunakan.'); copyFileSync(path, `${path}.bak-${Date.now()}-${randomUUID().slice(0,8)}`); }
    this.db.exec(`PRAGMA journal_mode=WAL; CREATE TABLE IF NOT EXISTS uploads (id TEXT PRIMARY KEY, data TEXT NOT NULL); CREATE TABLE IF NOT EXISTS jobs (number INTEGER PRIMARY KEY AUTOINCREMENT, id TEXT UNIQUE NOT NULL, data TEXT NOT NULL, raw TEXT); CREATE TABLE IF NOT EXISTS panels (job_id TEXT NOT NULL, idx INTEGER NOT NULL, data TEXT NOT NULL, PRIMARY KEY(job_id,idx)); CREATE TABLE IF NOT EXISTS connections (id TEXT PRIMARY KEY, data TEXT NOT NULL); CREATE TABLE IF NOT EXISTS vision (selection TEXT PRIMARY KEY, data TEXT NOT NULL); CREATE TABLE IF NOT EXISTS characters (id TEXT PRIMARY KEY, data TEXT NOT NULL); CREATE TABLE IF NOT EXISTS archived (job_id TEXT PRIMARY KEY, archived_at TEXT NOT NULL);`);
    this.db.exec('CREATE TABLE IF NOT EXISTS runner_paths (id TEXT PRIMARY KEY, path TEXT NOT NULL)');
    this.db.exec('CREATE TABLE IF NOT EXISTS agent_accounts (id TEXT PRIMARY KEY, data TEXT NOT NULL)');
    this.db.exec('CREATE TABLE IF NOT EXISTS job_names (job_id TEXT PRIMARY KEY, name TEXT NOT NULL)');
    this.db.exec('CREATE TABLE IF NOT EXISTS generations (id TEXT PRIMARY KEY, job_id TEXT NOT NULL, data TEXT NOT NULL); CREATE INDEX IF NOT EXISTS generations_job ON generations(job_id)');
    this.db.exec('CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, data TEXT NOT NULL)');
    this.db.exec('CREATE TABLE IF NOT EXISTS start_requests (request_id TEXT PRIMARY KEY, job_id TEXT NOT NULL, payload_hash TEXT NOT NULL, created_at TEXT NOT NULL)');
    this.db.exec('CREATE TABLE IF NOT EXISTS generation_requests (request_id TEXT PRIMARY KEY, generation_id TEXT NOT NULL, payload_hash TEXT NOT NULL, created_at TEXT NOT NULL)');
    if(version<2) this.migrateGallery();
  }
  private migrateGallery() {
    const uploads=this.uploads(), jobs=this.jobs(), characters=this.characters();
    const groups=new Map<string,StoredUpload[]>();
    for(const upload of uploads) {
      try {
        const bytes=readFileSync(upload.original), date=statSync(upload.original).mtime.toISOString();
        upload.view.sha256=createHash('sha256').update(bytes).digest('hex'); upload.view.createdAt=date; upload.view.lastUsedAt=date;
        const group=groups.get(upload.view.sha256) ?? []; group.push(upload); groups.set(upload.view.sha256,group);
      } catch(e) { if((e as NodeJS.ErrnoException).code!=='ENOENT') throw e; }
    }
    const replacements=new Map<string,StoredUpload>(), duplicates:StoredUpload[]=[];
    for(const group of groups.values()) {
      group.sort((a,b)=>a.view.createdAt!.localeCompare(b.view.createdAt!) || a.view.id.localeCompare(b.view.id));
      const canonical=group[0]!;
      for(const upload of group) replacements.set(upload.view.id,canonical);
      duplicates.push(...group.slice(1));
    }
    for(const job of jobs) {
      const ids=new Set([...uploadIds(job.input),...job.uploads.map(x=>x.id)]);
      for(const id of ids) { const canonical=replacements.get(id); if(canonical && job.createdAt>canonical.view.lastUsedAt!) canonical.view.lastUsedAt=job.createdAt; }
      const replace=(id:string)=>replacements.get(id)?.view.id ?? id;
      const input=job.input;
      if(input.menu==='character' || input.menu==='reverse') input.uploadId=replace(input.uploadId);
      else if(input.menu==='composer') input.images.forEach(x=>x.uploadId=replace(x.uploadId));
      else { input.photoUploadId=replace(input.photoUploadId); input.videoUploadId=replace(input.videoUploadId); }
      job.uploads=job.uploads.map(x=>replacements.get(x.id)?.view ?? x);
    }
    for(const character of characters) character.sourceUpload=replacements.get(character.sourceUpload.id)?.view ?? character.sourceUpload;
    this.db.exec('BEGIN IMMEDIATE');
    try {
      for(const upload of uploads) if(!duplicates.includes(upload)) this.saveUpload(upload);
      for(const job of jobs) this.db.prepare('UPDATE jobs SET data=? WHERE id=?').run(JSON.stringify(job),job.id);
      for(const character of characters) this.saveCharacter(character);
      for(const upload of duplicates) this.db.prepare('DELETE FROM uploads WHERE id=?').run(upload.view.id);
      this.db.exec('PRAGMA user_version=2; COMMIT');
    } catch(e) { this.db.exec('ROLLBACK'); throw e; }
    for(const upload of duplicates) rmSync(join(this.dir,'media',upload.view.id),{recursive:true,force:true});
  }
  uploads(): StoredUpload[] { return this.db.prepare('SELECT data FROM uploads').all().map(r=>JSON.parse(r.data as string)); }
  saveUpload(v:StoredUpload) { this.db.prepare('UPDATE uploads SET data=? WHERE id=?').run(JSON.stringify(v),v.view.id); }
  uploadByHash(hash:string) { return this.uploads().find(u=>u.view.sha256===hash); }
  /** Uploads deleted for good while something still refers to them (D32), with the time of deletion. */
  private deletedUploads(): Map<string,string> { return new Map(this.db.prepare("SELECT id, json_extract(data,'$.view.deletedAt') AS at FROM uploads WHERE json_extract(data,'$.view.deletedAt') IS NOT NULL").all().map(r=>[r.id as string,r.at as string])); }
  /** Every upload a job (as input or generated image) or a saved character refers to. */
  private referencedUploadIds(): Set<string> { return new Set([...this.uploadReferences().keys(),...this.generations().flatMap(g=>g.uploadId ? [g.uploadId] : [])]); }
  /** Forgets uploads for good. One that is still referred to keeps its entry as a marker, without its file. */
  removeUploads(ids:string[]) {
    const referenced=this.referencedUploadIds(), deletedAt=new Date().toISOString();
    for(const id of ids) {
      if(!referenced.has(id)) { this.deleteUpload(id); continue; }
      const upload=this.upload(id); delete upload.view.trashedAt; upload.view.deletedAt=deletedAt; this.saveUpload(upload);
    }
  }
  /** Removes jobs and everything kept about them, then the deletion markers nothing refers to any more. */
  deleteJobs(ids:string[]) {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      for(const id of ids) {
        this.db.prepare('DELETE FROM generation_requests WHERE generation_id IN (SELECT id FROM generations WHERE job_id=?)').run(id);
        for(const table of ['generations','start_requests','panels','job_names','archived']) this.db.prepare(`DELETE FROM ${table} WHERE job_id=?`).run(id);
        this.db.prepare('DELETE FROM jobs WHERE id=?').run(id);
      }
      const referenced=this.referencedUploadIds();
      for(const id of this.deletedUploads().keys()) if(!referenced.has(id)) this.deleteUpload(id);
      this.db.exec('COMMIT');
    } catch(e) { this.db.exec('ROLLBACK'); throw e; }
  }
  deleteUpload(id:string) { this.db.prepare('DELETE FROM uploads WHERE id=?').run(id); }
  uploadReferences(): Map<string,UploadReferences> {
    const refs=new Map<string,UploadReferences>();
    const get=(id:string)=>{ let value=refs.get(id); if(!value) { value={jobs:[],characters:[]}; refs.set(id,value); } return value; };
    for(const job of this.jobs()) for(const id of new Set([...uploadIds(job.input),...job.uploads.map(x=>x.id)])) get(id).jobs.push({id:job.id,number:job.number});
    for(const character of this.characters()) get(character.sourceUpload.id).characters.push({id:character.id,name:character.name});
    return refs;
  }
  runnerPaths(): RunnerOverrides { return Object.fromEntries(this.db.prepare('SELECT id, path FROM runner_paths').all().map(row => [row.id, row.path])) as RunnerOverrides; }
  setRunnerPath(id: CliRunnerId, path: string) {
    if (!['claude-code','codex','opencode','antigravity'].includes(id) || typeof path !== 'string') throw new Error(this.uiText('Runner atau path tidak valid.', 'The runner or path is invalid.'));
    const value = path.trim();
    if (value && !isAbsolute(value)) throw new Error(this.uiText('Masukkan path absolut.', 'Enter an absolute path.'));
    if (value) this.db.prepare('INSERT OR REPLACE INTO runner_paths VALUES (?,?)').run(id,value);
    else this.db.prepare('DELETE FROM runner_paths WHERE id=?').run(id);
  }
  /** Oldest first. The sign-in itself lives in the account's folder, never here. */
  agentAccounts(): StoredAgentAccount[] { return this.db.prepare('SELECT data FROM agent_accounts ORDER BY rowid').all().map(row => JSON.parse(row.data as string)); }
  agentAccount(id: string): StoredAgentAccount { const account = this.agentAccounts().find(a => a.id === id); if (!account) throw new Error(this.uiText('Akun tidak ditemukan.', 'Account not found.')); return account; }
  saveAgentAccount(account: StoredAgentAccount) { this.db.prepare('INSERT INTO agent_accounts VALUES (?,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data').run(account.id, JSON.stringify(account)); }
  deleteAgentAccount(id: string) { this.db.prepare('DELETE FROM agent_accounts WHERE id=?').run(id); }
  putUpload(v: StoredUpload) { this.db.prepare('INSERT INTO uploads VALUES (?,?)').run(v.view.id, JSON.stringify(v)); }
  upload(id: string): StoredUpload { const row = this.db.prepare('SELECT data FROM uploads WHERE id=?').get(id); if (!row) throw new Error(this.uiText('Media tidak ditemukan.', 'Media not found.')); return JSON.parse(row.data as string); }
  startRequest(requestId: string): { jobId: string; payloadHash: string } | null {
    const row = this.db.prepare('SELECT job_id, payload_hash FROM start_requests WHERE request_id=?').get(requestId);
    return row ? { jobId: row.job_id as string, payloadHash: row.payload_hash as string } : null;
  }
  createJob(job: Omit<Job, 'number'>): Job { return this.createJobWithRequest(job).job; }
  createJobWithRequest(
    job: Omit<Job, 'number'>,
    request?: { requestId: string; payloadHash: string },
    touchUploadIds: string[] = [],
  ): { job: Job; created: boolean } {
    let inTx = false;
    this.db.exec('BEGIN IMMEDIATE');
    inTx = true;
    try {
      if (request) {
        const existing = this.startRequest(request.requestId);
        if (existing) {
          this.db.exec('ROLLBACK');
          inTx = false;
          if (existing.payloadHash !== request.payloadHash) throw new Error(this.uiText('ID permintaan sudah digunakan dengan payload berbeda.', 'This request ID was already used with a different payload.'));
          return { job: this.job(existing.jobId), created: false };
        }
      }
      for (const id of new Set(touchUploadIds)) {
        const u = this.upload(id);
        u.view.lastUsedAt = job.createdAt;
        this.saveUpload(u);
      }
      const r = this.db.prepare('INSERT INTO jobs(id,data) VALUES (?,?)').run(job.id, '{}');
      const full = { ...job, number: Number(r.lastInsertRowid) };
      this.saveJob(full);
      if (request) this.db.prepare('INSERT INTO start_requests VALUES (?,?,?,?)').run(request.requestId, full.id, request.payloadHash, job.createdAt);
      this.db.exec('COMMIT');
      inTx = false;
      return { job: full, created: true };
    } catch (e) {
      if (inTx) this.db.exec('ROLLBACK');
      throw e;
    }
  }
  private redact(value: unknown): unknown { const secrets=this.connections().map(c=>c.apiKey).filter(Boolean); const visit=(v:unknown):unknown=> typeof v==='string' ? secrets.reduce((s,key)=>s.replaceAll(key,'[REDACTED]'),v) : Array.isArray(v) ? v.map(visit) : v && typeof v==='object' ? Object.fromEntries(Object.entries(v).map(([k,x])=>[k,visit(x)])) : v; return visit(value); }
  saveJob(job: Job, raw?: unknown) { const {name:_, generations:__, ...record}=job; job=this.redact(record) as Job; raw=this.redact(raw); const {changes}=this.db.prepare('UPDATE jobs SET data=?, raw=COALESCE(?,raw) WHERE id=?').run(JSON.stringify(job), raw === undefined ? null : JSON.stringify(raw), job.id); if(!changes) return; /* deleted meanwhile: leave no panels behind */ const del = this.db.prepare('DELETE FROM panels WHERE job_id=?'); del.run(job.id); const ins = this.db.prepare('INSERT INTO panels VALUES (?,?,?)'); for (const p of job.panels) ins.run(job.id,p.index,JSON.stringify(p)); }
  job(id: string): Job { const row = this.db.prepare('SELECT j.data, n.name FROM jobs j LEFT JOIN job_names n ON n.job_id=j.id WHERE j.id=?').get(id); if (!row) throw new Error(this.uiText('Job tidak ditemukan.', 'Job not found.')); return this.withDetails(row,this.deletedUploads()); }
  jobs(): Job[] { const deleted=this.deletedUploads(); return this.db.prepare('SELECT j.data, n.name FROM jobs j LEFT JOIN job_names n ON n.job_id=j.id ORDER BY j.number DESC').all().map(r => this.withDetails(r,deleted)); }
  /** The job record plus what is kept apart from it: its name, its generations, and which of its uploads are deleted. */
  private withDetails(row: Record<string, unknown>, deleted: Map<string,string>): Job { const job=JSON.parse(row.data as string) as Job; job.uploads=job.uploads.map(({deletedAt:_,...upload})=>{ const deletedAt=deleted.get(upload.id); return deletedAt ? {...upload,deletedAt} : upload; }); const generations=this.generations(job.id); return withPosePrompts({...job,...(typeof row.name==='string' ? {name:row.name} : {}),...(generations.length ? {generations} : {})}); }
  // Kept apart from the job record, so a save already in flight (panel edit, regenerate) cannot drop a generation.
  saveGeneration(g: Generation) { const {image:_, ...record}=g; this.db.prepare('INSERT INTO generations VALUES (?,?,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data').run(g.id,g.jobId,JSON.stringify(record)); }
  private withGenerationImage(g: Generation): Generation {
    if (!g.uploadId) return g;
    try { return { ...g, image: this.upload(g.uploadId).view }; } catch { return g; }
  }
  generation(id: string): Generation { const row=this.db.prepare('SELECT data FROM generations WHERE id=?').get(id); if (!row) throw new Error(this.uiText('Hasil generate tidak ditemukan.', 'Generation not found.')); return this.withGenerationImage(JSON.parse(row.data as string) as Generation); }
  /** Oldest first, each with its image when the image still exists. */
  generations(jobId?: string): Generation[] {
    const rows=jobId ? this.db.prepare('SELECT data FROM generations WHERE job_id=? ORDER BY rowid').all(jobId) : this.db.prepare('SELECT data FROM generations ORDER BY rowid').all();
    return rows.map(r => this.withGenerationImage(JSON.parse(r.data as string) as Generation));
  }
  generationRequest(requestId: string): { generationId: string; payloadHash: string } | null {
    const row = this.db.prepare('SELECT generation_id, payload_hash FROM generation_requests WHERE request_id=?').get(requestId);
    return row ? { generationId: row.generation_id as string, payloadHash: row.payload_hash as string } : null;
  }
  createGenerationWithRequest(
    g: Generation,
    request?: { requestId: string; payloadHash: string },
  ): { generation: Generation; created: boolean } {
    let inTx = false;
    this.db.exec('BEGIN IMMEDIATE');
    inTx = true;
    try {
      if (request) {
        const existing = this.generationRequest(request.requestId);
        if (existing) {
          this.db.exec('ROLLBACK');
          inTx = false;
          if (existing.payloadHash !== request.payloadHash) throw new Error(this.uiText('ID permintaan sudah digunakan dengan payload berbeda.', 'This request ID was already used with a different payload.'));
          return { generation: this.generation(existing.generationId), created: false };
        }
      }
      this.saveGeneration(g);
      if (request) this.db.prepare('INSERT INTO generation_requests VALUES (?,?,?,?)').run(request.requestId, g.id, request.payloadHash, g.createdAt);
      this.db.exec('COMMIT');
      inTx = false;
      return { generation: this.generation(g.id), created: true };
    } catch (e) {
      if (inTx) this.db.exec('ROLLBACK');
      throw e;
    }
  }
  /** Jobs with an image queued or generating. */
  generatingJobIds(): Set<string> {
    return new Set(this.db.prepare("SELECT job_id FROM generations WHERE json_extract(data,'$.status') IN ('queued','running')").all().map(r => r.job_id as string));
  }
  setting<T>(key: string): T | undefined { const row=this.db.prepare('SELECT data FROM settings WHERE key=?').get(key); return row ? JSON.parse(row.data as string) as T : undefined; }
  setSetting(key: string, value: unknown) { this.db.prepare('INSERT OR REPLACE INTO settings VALUES (?,?)').run(key,JSON.stringify(value)); }
  appLocale(): Locale { return resolveLocale(this.setting(LOCALE_SETTING)); }
  uiText(indonesian: string, english: string): string { return translate(this.appLocale(), indonesian, english); }
  setAppLocale(locale: Locale): void { this.setSetting(LOCALE_SETTING, locale); }
  // Kept apart from the job record, like archive state, so a save already in flight cannot undo a rename.
  setJobName(id: string, name: string) { if (name) this.db.prepare('INSERT INTO job_names VALUES (?,?) ON CONFLICT(job_id) DO UPDATE SET name=excluded.name').run(id,name); else this.db.prepare('DELETE FROM job_names WHERE job_id=?').run(id); }
  // Kept apart from the job record, so a save already in flight (panel edit, regenerate) cannot undo an archive.
  archivedIds(): Set<string> { return new Set(this.db.prepare('SELECT job_id FROM archived').all().map(r => r.job_id as string)); }
  setArchived(id: string, archived: boolean) { if (archived) this.db.prepare('INSERT OR IGNORE INTO archived VALUES (?,?)').run(id,new Date().toISOString()); else this.db.prepare('DELETE FROM archived WHERE job_id=?').run(id); }
  vision(key: string): VisionStatus | null { const row = this.db.prepare('SELECT data FROM vision WHERE selection=?').get(key); return row ? JSON.parse(row.data as string) : null; }
  setVision(key: string, status: VisionStatus) { this.db.prepare('INSERT OR REPLACE INTO vision VALUES (?,?)').run(key,JSON.stringify(status)); }
  characters(): SavedCharacter[] { return this.db.prepare('SELECT data FROM characters ORDER BY rowid DESC').all().map(r => JSON.parse(r.data as string)); }
  character(id: string): SavedCharacter { const row = this.db.prepare('SELECT data FROM characters WHERE id=?').get(id); if (!row) throw new Error(this.uiText('Karakter tidak ditemukan.', 'Character not found.')); return JSON.parse(row.data as string); }
  saveCharacter(v: SavedCharacter) { this.db.prepare('INSERT OR REPLACE INTO characters VALUES (?,?)').run(v.id,JSON.stringify(v)); }
  deleteCharacter(id: string) { this.db.prepare('DELETE FROM characters WHERE id=?').run(id); }
  private configPath() { return join(this.dir, 'connections.json'); }
  private readConnections(): Connection[] { const path = this.configPath(); return existsSync(path) ? JSON.parse(readFileSync(path,'utf8')) : []; }
  private writeConnections(connections: Connection[]) { const path=this.configPath(); writeFileSync(path,JSON.stringify(connections,null,2), {mode:0o600}); chmodSync(path,0o600); }
  connections(): Connection[] { const all = this.readConnections(); if (process.env.PROMPT_STUDIO_API_BASE_URL && process.env.PROMPT_STUDIO_API_MODEL && process.env.PROMPT_STUDIO_API_KEY) all.unshift({id:'env', name:'Koneksi dari env', baseUrl:process.env.PROMPT_STUDIO_API_BASE_URL, defaultModel:process.env.PROMPT_STUDIO_API_MODEL, apiKey:process.env.PROMPT_STUDIO_API_KEY, env:true, structuredMode: this.envMode()}); return all; }
  private envMode(): StructuredMode | undefined { const row=this.db.prepare('SELECT data FROM connections WHERE id=?').get('env'); return row ? JSON.parse(row.data as string).structuredMode : undefined; }
  connection(id: string): Connection { const c=this.connections().find(x=>x.id===id); if (!c) throw new Error(this.uiText('Koneksi tidak ditemukan.', 'Connection not found.')); return c; }
  views(): ConnectionView[] { return this.redact(this.connections().map(({id,name,baseUrl,defaultModel,apiKey,structuredMode,env})=>({id,name,baseUrl,defaultModel,maskedKey: env ? 'dari env PROMPT_STUDIO_API_KEY' : maskKey(apiKey), ...(structuredMode ? {structuredMode} : {})}))) as ConnectionView[]; }
  saveConnection(input: ConnectionInput): ConnectionView { if (input.id === 'env') throw new Error(this.uiText('Koneksi env tidak dapat diubah di sini.', 'The environment connection cannot be edited here.')); const all=this.readConnections(); const old=all.find(c=>c.id===input.id); if (input.id && !old) throw new Error(this.uiText('Koneksi tidak ditemukan.', 'Connection not found.')); const url=new URL(input.baseUrl); if (!['http:','https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash) throw new Error(this.uiText('URL koneksi tidak valid.', 'The connection URL is invalid.')); const apiKey=input.apiKey || old?.apiKey; if (!apiKey || !input.name.trim() || !input.defaultModel.trim()) throw new Error(this.uiText('Nama, model, dan API key wajib diisi.', 'Name, model, and API key are required.')); const id=old?.id || randomUUID(); const c={id,name:input.name.trim(),baseUrl:input.baseUrl.replace(/\/+$/, ''),defaultModel:input.defaultModel.trim(),apiKey, ...(old?.structuredMode ? {structuredMode:old.structuredMode} : {})}; this.writeConnections([...all.filter(x=>x.id!==id),c]); this.db.prepare('INSERT OR REPLACE INTO connections VALUES (?,?)').run(id,JSON.stringify({name:c.name,baseUrl:c.baseUrl,defaultModel:c.defaultModel,structuredMode:c.structuredMode})); return this.views().find(x=>x.id===id)!; }
  deleteConnection(id: string) { if(id==='env') throw new Error(this.uiText('Koneksi env tidak dapat dihapus di sini.', 'The environment connection cannot be deleted here.')); this.writeConnections(this.readConnections().filter(c=>c.id!==id)); this.db.prepare('DELETE FROM connections WHERE id=?').run(id); }
  setMode(id: string, mode: StructuredMode) { if (id==='env') { this.db.prepare('INSERT OR REPLACE INTO connections VALUES (?,?)').run(id,JSON.stringify({structuredMode:mode})); return; } const all=this.readConnections(); const c=all.find(x=>x.id===id); if(c){ c.structuredMode=mode; this.writeConnections(all); this.db.prepare('INSERT OR REPLACE INTO connections VALUES (?,?)').run(id,JSON.stringify({name:c.name,baseUrl:c.baseUrl,defaultModel:c.defaultModel,structuredMode:mode})); } }
}
let singleton: Store | undefined;
export function store() { return singleton ??= new Store(); }
