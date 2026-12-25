// Serves the app with a stand-in for Supabase, on the real schema in a local Postgres. For browser tests only.
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { Db } from './db.js';
import { handle } from '../supabase/functions/wellthy-ai/core.js';

const root = new URL('..', import.meta.url).pathname, TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json', '.wasm': 'application/wasm' };
export async function serve(port, ask) {
  const db = await Db.create('wellthy_browser'); db.schema(); const origin = `http://localhost:${port}`, calls = [];
  const csp = JSON.parse(await readFile(root + 'vercel.json', 'utf8')).headers[0].headers[0].value.replace(/https:\/\/\w+\.supabase\.co/, origin);
  const uidOf = t => { try { return JSON.parse(Buffer.from(t.split('.')[1], 'base64url')).sub; } catch { return null; } };
  const server = http.createServer(async (req, res) => {
    const u = new URL(req.url, origin), chunks = []; for await (const c of req) chunks.push(c); const body = Buffer.concat(chunks).toString(), token = (req.headers.authorization || '').replace(/^Bearer /, ''), send = (s, o, h = {}) => { res.writeHead(s, { 'Content-Type': 'application/json', ...h }); res.end(o == null ? '' : JSON.stringify(o)); };
    if (u.pathname.startsWith('/rest/v1/rpc/')) { const fn = u.pathname.slice(13); calls.push({ fn, body }); try { const r = await db.rpc(uidOf(token), fn, body ? JSON.parse(body) : {}); return r == null ? send(204, null) : send(200, r); } catch (e) { return send(400, { message: e.message, code: 'P0001' }); } }
    if (u.pathname === '/functions/v1/wellthy-ai') { calls.push({ fn: 'ai', body }); const r = await handle(new Request(origin + '/ai', { method: req.method, headers: req.headers, body: req.method === 'POST' ? body : undefined }), { ready: true, model: 'claude-opus-5-5', origins: [origin], userId: async t => uidOf(t), rpc: (f, a) => db.rpc(null, f, a, 'service_role'), ask }); res.writeHead(r.status, Object.fromEntries(r.headers)); return res.end(await r.text()); }
    if (u.pathname.startsWith('/auth/v1/')) return send(u.pathname.endsWith('logout') ? 204 : 200, u.pathname.endsWith('logout') ? null : { id: uidOf(token) });
    const p = normalize(u.pathname === '/' ? '/index.html' : u.pathname === '/admin' ? '/admin.html' : u.pathname);
    try { let f = await readFile(join(root, p)); if (p === '/config.js') f = f.toString().replace(/https:\/\/\w+\.supabase\.co/, origin); res.writeHead(200, { 'Content-Type': TYPES[extname(p)] || 'application/octet-stream', 'Content-Security-Policy': csp, 'Cache-Control': 'no-store' }); res.end(f); } catch { res.writeHead(404); res.end(); }
  });
  await new Promise(r => server.listen(port, r));
  return { db, origin, calls, stop: () => { server.close(); db.close(); },
    async signIn(context, email) { const id = await db.user(email), b = o => Buffer.from(JSON.stringify(o)).toString('base64url'), exp = Math.floor(Date.now() / 1000) + 86400, t = `${b({ alg: 'none' })}.${b({ sub: id, exp, email, role: 'authenticated' })}.x`;
      await context.addInitScript(([k, v]) => { if (!localStorage.getItem('e2e.off')) localStorage.setItem(k, v); }, ['sb-localhost-auth-token', JSON.stringify({ access_token: t, refresh_token: 'r', expires_at: exp, expires_in: 86400, token_type: 'bearer', user: { id, email, aud: 'authenticated', app_metadata: {}, user_metadata: {}, created_at: '2026-01-01' } })]); return id; } };
}
