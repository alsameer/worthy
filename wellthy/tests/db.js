// Test helper: runs the real schema.sql on a local Postgres and answers rpc() calls the way Supabase does.
// Needs `psql` and a server. Set WELLTHY_TEST_DB to an administrator connection string, e.g. postgres://postgres:postgres@localhost/postgres
import { execFileSync, spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
const ADMIN = process.env.WELLTHY_TEST_DB, here = new URL('.', import.meta.url).pathname;
export const available = !!ADMIN;
const lit = v => v == null ? 'null' : `$q$${typeof v === 'string' ? v : JSON.stringify(v)}$q$`;

export class Db {
  constructor(name) { this.name = name; const u = new URL(ADMIN); u.pathname = '/' + name; this.url = u.href; }
  static async create(name) { const a = new URL(ADMIN).href; execFileSync('psql', [a, '-q', '-c', `drop database if exists ${name} with (force)`, '-c', `create database ${name}`], { stdio: 'pipe' }); const d = new Db(name); d.file(here + 'supabase-stub.sql'); return d; }
  file(f) { execFileSync('psql', [this.url, '-q', '-v', 'ON_ERROR_STOP=1', '-f', f], { stdio: ['ignore', 'pipe', 'pipe'] }); }
  schema() { this.file(here + '../supabase/schema.sql'); this.file(here + '../supabase/schema.sql'); }   // twice: it must be safe to run again
  // One long-lived psql, so a test run is not thousands of processes
  sql(q) { return this.queue = (this.queue || Promise.resolve()).catch(() => { }).then(() => this.run(q)); }
  run(q) {
    if (!this.p) {
      this.p = spawn('sh', ['-c', 'exec psql "$0" -qAtX 2>&1', this.url], { stdio: 'pipe' }); this.out = '';   // one stream, so errors arrive in order
      this.p.stdout.on('data', d => {
        this.out += d; const i = this.out.indexOf('\u0001END\n'); if (i < 0 || !this.wait) return;
        const o = this.out.slice(0, i).trim(), w = this.wait, m = o.match(/^ERROR: {2}([^\n]*)/m); this.out = this.out.slice(i + 5); this.wait = null;
        m ? w.no(new Error(m[1])) : w.ok(o);
      });
    }
    return new Promise((ok, no) => { this.wait = { ok, no }; this.p.stdin.write(`${q}\n;\n\\echo \u0001END\n`); });
  }
  async json(q) { const o = await this.sql(q); return o ? JSON.parse(o) : null; }
  async user(email) { const id = randomUUID(); await this.sql(`insert into auth.users (id, email) values ('${id}', '${email}')`); return id; }
  async rpc(uid, fn, args = {}, role = uid ? 'authenticated' : 'anon') {
    const a = Object.entries(args).map(([k, v]) => `${k} => ${Array.isArray(v) && fn !== 'save_records' ? (v.length ? `array[${v.map(lit)}]` : `'{}'`) + (fn === 'set_reminders' ? '::date[]' : k === 'p_remove' ? '::uuid[]' : '::text[]') : v !== null && typeof v === 'object' ? lit(v) + '::jsonb' : typeof v === 'number' || typeof v === 'boolean' ? v : lit(v)}`).join(', ');
    try { const o = await this.sql(`begin; set local role ${role}; set local request.jwt.claims = '${JSON.stringify(uid ? { sub: uid } : {})}'; select to_jsonb(x.r) from (select wellthy.${fn}(${a}) as r) x; commit`); return o ? JSON.parse(o) : null; }
    catch (e) { await this.sql('rollback').catch(() => { }); throw e; }
  }
  api(uid) { const d = this; return { offline: false, isOffline(e) { return e.message === 'offline'; }, async rpc(fn, a) { if (this.offline) throw new Error('offline'); return d.rpc(uid, fn, a); } }; }
  close() { this.p?.stdin.end(); this.p?.kill(); this.p = null; }
}
export const memoryCache = () => { const m = new Map(); return { m, get: async k => structuredClone(m.get(k)), put: async (k, v) => { m.set(k, structuredClone(v)); }, clear: async () => m.clear() }; };
