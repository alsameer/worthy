// Wellthy must be able to move out of this repository with nothing left behind (SEP-01, 02, 06).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync, existsSync } from 'node:fs';
import { join, resolve, dirname, extname } from 'node:path';

const root = resolve(new URL('..', import.meta.url).pathname), skip = /\/(vendor|fonts|brand|node_modules)$/;
const walk = d => readdirSync(d).flatMap(f => { const p = join(d, f); return statSync(p).isDirectory() ? (skip.test(p) ? [] : walk(p)) : [p]; }), files = walk(root), read = f => readFileSync(f, 'utf8'), rel = f => f.slice(root.length + 1);

test('no file reaches outside this folder, and every local import exists', () => {
  for (const f of files.filter(f => ['.js', '.mjs', '.ts', '.html', '.css'].includes(extname(f)))) for (const m of read(f).matchAll(/(?:from\s+|import\s*\(\s*|import\s+)['"](\.[^'"]+)['"]|(?:src|href)="(?!https?:|#|data:)([^"$]+)"|url\((?!data:)([^)]+)\)/g)) {
    const t = (m[1] || m[2] || m[3]).split(/[?#]/)[0]; if (!t || t === './') continue; const p = resolve(dirname(f), t); assert.ok(p.startsWith(root + '/'), `${rel(f)} reaches ${t}`); assert.ok(existsSync(p), `${rel(f)} needs ${t}`);
  }
});
test('addresses are named only in config.js, apart from the listed pages and server settings', () => {
  const ok = new Set(['config.js', 'vercel.json', 'index.html', 'privacy.html', 'supabase/functions/wellthy-ai/index.ts', 'supabase/functions/wellthy-tick/index.ts']);
  for (const f of files.filter(f => /\.(js|ts|json|html|css|webmanifest)$/.test(f) && !rel(f).startsWith('tests/'))) if (!ok.has(rel(f))) assert.doesNotMatch(read(f), /supabase\.co\b|worthy\.co\.in|sb_publishable_/, rel(f));
  const host = read(join(root, 'config.js')).match(/https:\/\/\w+\.supabase\.co/)[0]; assert.ok(read(join(root, 'vercel.json')).includes(host), 'vercel.json must allow the same database as config.js');
});
test('no secret is in the folder', () => { for (const f of files.filter(f => rel(f) !== 'tests/separate.test.js')) assert.doesNotMatch(read(f), /sk-ant-[a-z0-9]|\bre_[A-Za-z0-9]{12,}|sb_secret_|eyJhbGciOi[\w-]+\.eyJ/, rel(f)); });
test('the offline list names real files and every app file', () => { const l = [...read(join(root, 'sw.js')).match(/const F = \[([^\]]+)/)[1].matchAll(/'([^']+)'/g)].map(m => m[1]); for (const f of l) assert.ok(existsSync(join(root, f)), f); for (const f of readdirSync(root).filter(f => f.endsWith('.js') && !['admin.js', 'sw.js'].includes(f))) assert.ok(l.includes(f), f + ' is missing from sw.js'); });
test('the database schema stays in its own space', () => { const s = read(join(root, 'supabase/schema.sql')); for (const m of s.matchAll(/^create (?:table|or replace function|index|sequence)(?: if not exists)?\s+(?:\w+\s+on\s+)?([\w.]+)/gmi)) assert.match(m[1], /^wellthy\./, m[0]); assert.doesNotMatch(s, /\bpublic\.\w+/); });
