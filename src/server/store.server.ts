import { DatabaseSync } from 'node:sqlite';
import { mkdirSync, existsSync, readFileSync, writeFileSync, chmodSync } from 'node:fs';
import { homedir } from 'node:os';
import { isAbsolute, join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { loadEnvFile } from 'node:process';
try { loadEnvFile(); } catch (e) { if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e; }
import type { ConnectionInput, ConnectionView, Job, SavedCharacter, Upload, VisionStatus } from './contract.ts';
import type { StructuredMode } from '../core/runner/openai-compatible.ts';
import type { CliRunnerId, RunnerOverrides } from '../core/runner/detect.ts';

export interface StoredUpload { view: Upload; original: string; mime: string; prepared?: { path: string; mimeType: 'image/png'|'image/jpeg'|'image/webp' } }
export interface Connection { id: string; name: string; baseUrl: string; defaultModel: string; apiKey: string; structuredMode?: StructuredMode; env?: boolean }
export function maskKey(key: string): string { return key ? (key.length <= 4 ? '…' : `${key.startsWith('sk-') ? 'sk-' : ''}…${key.slice(-4)}`) : 'Tidak ada key'; }
export class Store {
  readonly dir: string;
  readonly db: DatabaseSync;
  constructor(dir = process.env.PROMPT_STUDIO_DATA_DIR || join(homedir(), '.prompt-studio')) {
    this.dir = dir; mkdirSync(dir, { recursive: true, mode: 0o700 });
    this.db = new DatabaseSync(join(dir, 'studio.sqlite'));
    this.db.exec(`PRAGMA journal_mode=WAL; CREATE TABLE IF NOT EXISTS uploads (id TEXT PRIMARY KEY, data TEXT NOT NULL); CREATE TABLE IF NOT EXISTS jobs (number INTEGER PRIMARY KEY AUTOINCREMENT, id TEXT UNIQUE NOT NULL, data TEXT NOT NULL, raw TEXT); CREATE TABLE IF NOT EXISTS panels (job_id TEXT NOT NULL, idx INTEGER NOT NULL, data TEXT NOT NULL, PRIMARY KEY(job_id,idx)); CREATE TABLE IF NOT EXISTS connections (id TEXT PRIMARY KEY, data TEXT NOT NULL); CREATE TABLE IF NOT EXISTS vision (selection TEXT PRIMARY KEY, data TEXT NOT NULL); CREATE TABLE IF NOT EXISTS characters (id TEXT PRIMARY KEY, data TEXT NOT NULL); CREATE TABLE IF NOT EXISTS archived (job_id TEXT PRIMARY KEY, archived_at TEXT NOT NULL); PRAGMA user_version=1;`);
    this.db.exec('CREATE TABLE IF NOT EXISTS runner_paths (id TEXT PRIMARY KEY, path TEXT NOT NULL)');
  }
  runnerPaths(): RunnerOverrides { return Object.fromEntries(this.db.prepare('SELECT id, path FROM runner_paths').all().map(row => [row.id, row.path])) as RunnerOverrides; }
  setRunnerPath(id: CliRunnerId, path: string) {
    if (!['claude-code','codex','opencode','antigravity'].includes(id) || typeof path !== 'string') throw new Error('Runner atau path tidak valid.');
    const value = path.trim();
    if (value && !isAbsolute(value)) throw new Error('Masukkan path absolut.');
    if (value) this.db.prepare('INSERT OR REPLACE INTO runner_paths VALUES (?,?)').run(id,value);
    else this.db.prepare('DELETE FROM runner_paths WHERE id=?').run(id);
  }
  putUpload(v: StoredUpload) { this.db.prepare('INSERT INTO uploads VALUES (?,?)').run(v.view.id, JSON.stringify(v)); }
  upload(id: string): StoredUpload { const row = this.db.prepare('SELECT data FROM uploads WHERE id=?').get(id); if (!row) throw new Error('Media tidak ditemukan.'); return JSON.parse(row.data as string); }
  createJob(job: Omit<Job, 'number'>): Job { const r = this.db.prepare('INSERT INTO jobs(id,data) VALUES (?,?)').run(job.id, '{}'); const full = {...job, number: Number(r.lastInsertRowid)}; this.saveJob(full); return full; }
  private redact(value: unknown): unknown { const secrets=this.connections().map(c=>c.apiKey).filter(Boolean); const visit=(v:unknown):unknown=> typeof v==='string' ? secrets.reduce((s,key)=>s.replaceAll(key,'[REDACTED]'),v) : Array.isArray(v) ? v.map(visit) : v && typeof v==='object' ? Object.fromEntries(Object.entries(v).map(([k,x])=>[k,visit(x)])) : v; return visit(value); }
  saveJob(job: Job, raw?: unknown) { job=this.redact(job) as Job; raw=this.redact(raw); this.db.prepare('UPDATE jobs SET data=?, raw=COALESCE(?,raw) WHERE id=?').run(JSON.stringify(job), raw === undefined ? null : JSON.stringify(raw), job.id); const del = this.db.prepare('DELETE FROM panels WHERE job_id=?'); del.run(job.id); const ins = this.db.prepare('INSERT INTO panels VALUES (?,?,?)'); for (const p of job.panels) ins.run(job.id,p.index,JSON.stringify(p)); }
  job(id: string): Job { const row = this.db.prepare('SELECT data FROM jobs WHERE id=?').get(id); if (!row) throw new Error('Job tidak ditemukan.'); return JSON.parse(row.data as string); }
  jobs(): Job[] { return this.db.prepare('SELECT data FROM jobs ORDER BY number DESC').all().map(r => JSON.parse(r.data as string)); }
  // Kept apart from the job record, so a save already in flight (panel edit, regenerate) cannot undo an archive.
  archivedIds(): Set<string> { return new Set(this.db.prepare('SELECT job_id FROM archived').all().map(r => r.job_id as string)); }
  setArchived(id: string, archived: boolean) { if (archived) this.db.prepare('INSERT OR IGNORE INTO archived VALUES (?,?)').run(id,new Date().toISOString()); else this.db.prepare('DELETE FROM archived WHERE job_id=?').run(id); }
  vision(key: string): VisionStatus | null { const row = this.db.prepare('SELECT data FROM vision WHERE selection=?').get(key); return row ? JSON.parse(row.data as string) : null; }
  setVision(key: string, status: VisionStatus) { this.db.prepare('INSERT OR REPLACE INTO vision VALUES (?,?)').run(key,JSON.stringify(status)); }
  characters(): SavedCharacter[] { return this.db.prepare('SELECT data FROM characters ORDER BY rowid DESC').all().map(r => JSON.parse(r.data as string)); }
  character(id: string): SavedCharacter { const row = this.db.prepare('SELECT data FROM characters WHERE id=?').get(id); if (!row) throw new Error('Karakter tidak ditemukan.'); return JSON.parse(row.data as string); }
  saveCharacter(v: SavedCharacter) { this.db.prepare('INSERT OR REPLACE INTO characters VALUES (?,?)').run(v.id,JSON.stringify(v)); }
  deleteCharacter(id: string) { this.db.prepare('DELETE FROM characters WHERE id=?').run(id); }
  private configPath() { return join(this.dir, 'connections.json'); }
  private readConnections(): Connection[] { const path = this.configPath(); return existsSync(path) ? JSON.parse(readFileSync(path,'utf8')) : []; }
  private writeConnections(connections: Connection[]) { const path=this.configPath(); writeFileSync(path,JSON.stringify(connections,null,2), {mode:0o600}); chmodSync(path,0o600); }
  connections(): Connection[] { const all = this.readConnections(); if (process.env.PROMPT_STUDIO_API_BASE_URL && process.env.PROMPT_STUDIO_API_MODEL && process.env.PROMPT_STUDIO_API_KEY) all.unshift({id:'env', name:'Koneksi dari env', baseUrl:process.env.PROMPT_STUDIO_API_BASE_URL, defaultModel:process.env.PROMPT_STUDIO_API_MODEL, apiKey:process.env.PROMPT_STUDIO_API_KEY, env:true, structuredMode: this.envMode()}); return all; }
  private envMode(): StructuredMode | undefined { const row=this.db.prepare('SELECT data FROM connections WHERE id=?').get('env'); return row ? JSON.parse(row.data as string).structuredMode : undefined; }
  connection(id: string): Connection { const c=this.connections().find(x=>x.id===id); if (!c) throw new Error('Koneksi tidak ditemukan.'); return c; }
  views(): ConnectionView[] { return this.redact(this.connections().map(({id,name,baseUrl,defaultModel,apiKey,structuredMode,env})=>({id,name,baseUrl,defaultModel,maskedKey: env ? 'dari env PROMPT_STUDIO_API_KEY' : maskKey(apiKey), ...(structuredMode ? {structuredMode} : {})}))) as ConnectionView[]; }
  saveConnection(input: ConnectionInput): ConnectionView { if (input.id === 'env') throw new Error('Koneksi env tidak dapat diubah di sini.'); const all=this.readConnections(); const old=all.find(c=>c.id===input.id); if (input.id && !old) throw new Error('Koneksi tidak ditemukan.'); const url=new URL(input.baseUrl); if (!['http:','https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash) throw new Error('URL koneksi tidak valid.'); const apiKey=input.apiKey || old?.apiKey; if (!apiKey || !input.name.trim() || !input.defaultModel.trim()) throw new Error('Nama, model, dan API key wajib diisi.'); const id=old?.id || randomUUID(); const c={id,name:input.name.trim(),baseUrl:input.baseUrl.replace(/\/+$/, ''),defaultModel:input.defaultModel.trim(),apiKey, ...(old?.structuredMode ? {structuredMode:old.structuredMode} : {})}; this.writeConnections([...all.filter(x=>x.id!==id),c]); this.db.prepare('INSERT OR REPLACE INTO connections VALUES (?,?)').run(id,JSON.stringify({name:c.name,baseUrl:c.baseUrl,defaultModel:c.defaultModel,structuredMode:c.structuredMode})); return this.views().find(x=>x.id===id)!; }
  deleteConnection(id: string) { if(id==='env') throw new Error('Koneksi env tidak dapat dihapus di sini.'); this.writeConnections(this.readConnections().filter(c=>c.id!==id)); this.db.prepare('DELETE FROM connections WHERE id=?').run(id); }
  setMode(id: string, mode: StructuredMode) { if (id==='env') { this.db.prepare('INSERT OR REPLACE INTO connections VALUES (?,?)').run(id,JSON.stringify({structuredMode:mode})); return; } const all=this.readConnections(); const c=all.find(x=>x.id===id); if(c){ c.structuredMode=mode; this.writeConnections(all); this.db.prepare('INSERT OR REPLACE INTO connections VALUES (?,?)').run(id,JSON.stringify({name:c.name,baseUrl:c.baseUrl,defaultModel:c.defaultModel,structuredMode:mode})); } }
}
let singleton: Store | undefined;
export function store() { return singleton ??= new Store(); }
