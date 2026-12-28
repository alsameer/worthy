import { findKey } from './recovery.js';
// Device-only encrypted storage: PBKDF2-SHA256 (600k) -> KEK wraps random 256-bit data key; AES-256-GCM for data. IndexedDB.
const ITER = 600000, enc = new TextEncoder(), dec = new TextDecoder();
const b64 = b => btoa(String.fromCharCode(...new Uint8Array(b)));
const unb64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
const rnd = n => crypto.getRandomValues(new Uint8Array(n));
let dataKey = null;
const accessSecret = (releaseKey, code) => releaseKey + '|' + String(code).toUpperCase().replace(/[^A-Z0-9]/g, '');

function db() {
  return new Promise((res, rej) => {
    const r = indexedDB.open('worthy', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('kv');
    r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
  });
}
async function get(k) { const d = await db(); return new Promise((res, rej) => { const q = d.transaction('kv').objectStore('kv').get(k); q.onsuccess = () => res(q.result); q.onerror = () => rej(q.error); }); }
async function put(k, v) { const d = await db(); return new Promise((res, rej) => { const t = d.transaction('kv', 'readwrite'); t.objectStore('kv').put(v, k); t.oncomplete = res; t.onerror = () => rej(t.error); }); }
async function del() { const d = await db(); return new Promise((res) => { const t = d.transaction('kv', 'readwrite'); t.objectStore('kv').clear(); t.oncomplete = res; }); }

async function kek(secret, salt) {
  const base = await crypto.subtle.importKey('raw', enc.encode(secret), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', salt, iterations: ITER, hash: 'SHA-256' }, base, { name: 'AES-GCM', length: 256 }, false, ['wrapKey', 'unwrapKey']);
}
async function wrap(secret, key) {
  const salt = rnd(16), iv = rnd(12), k = await kek(secret, salt);
  const w = await crypto.subtle.wrapKey('raw', key, k, { name: 'AES-GCM', iv });
  return { salt: b64(salt), iv: b64(iv), w: b64(w) };
}
async function unwrap(secret, o) {
  const k = await kek(secret, unb64(o.salt));
  return crypto.subtle.unwrapKey('raw', unb64(o.w), k, { name: 'AES-GCM', iv: unb64(o.iv) }, { name: 'AES-GCM', length: 256 }, true, ['encrypt', 'decrypt']);
}
async function seal(obj) {
  const iv = rnd(12), ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, dataKey, enc.encode(JSON.stringify(obj)));
  return { iv: b64(iv), ct: b64(ct) };
}
async function open(blob) { return JSON.parse(dec.decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(blob.iv) }, dataKey, unb64(blob.ct)))); }
const cleanKey = s => (findKey(s, 4) || s).replace(/[-\s]/g, '').toUpperCase();   // the whole saved note can be pasted, not only the key
function recoveryKey() { const a = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789', r = rnd(20); return Array.from(r, x => a[x % 32]).join('').match(/.{5}/g).join('-'); }

export const Vault = {
  // --- cloud mode: same key design, but the wrapped keys live in the user's Supabase profile row ---
  async newCloudKey(pass) {
    dataKey = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, true, ['encrypt', 'decrypt']);
    const rk = recoveryKey();
    return { rk, blob: { v: 1, iter: ITER, pw: await wrap(pass, dataKey), rec: await wrap(rk.replace(/-/g, ''), dataKey) } };
  },
  async openCloudKey(blob, secret, isRecovery) { dataKey = await unwrap(isRecovery ? cleanKey(secret) : secret, isRecovery ? blob.rec : blob.pw); },
  async rewrap(blob, newPw) { return { ...blob, pw: await wrap(newPw, dataKey) }; },
  // A new recovery key. The current passphrase is asked for again, and a wrong one throws.
  async newRecoveryFor(blob, pass) { const key = await unwrap(pass, blob.pw), rk = recoveryKey(); return { rk, blob: { ...blob, rec: await wrap(rk.replace(/-/g, ''), key) } }; },
  async newRecovery(password) { const { rk, blob } = await Vault.newRecoveryFor(await get('meta'), password); await put('meta', blob); return rk; },
  seal, open,
  // --- Inactive Account Manager: seal the data key for a contact, and open someone else's data with it ---
  newReleaseKey() { return btoa(String.fromCharCode(...rnd(32))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); },
  newAccessCode() { const a = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789', r = rnd(16); return Array.from(r, x => a[x % 32]).join('').match(/.{4}/g).join('-'); },
  sealKeyFor(releaseKey, code) { if (!dataKey) throw new Error('locked'); return wrap(accessSecret(releaseKey, code), dataKey); },
  async openInherited(sealed, releaseKey, code) {   // does not touch the signed-in user's own key
    const k = await unwrap(accessSecret(releaseKey, code), sealed);
    return async blob => JSON.parse(dec.decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(blob.iv) }, k, unb64(blob.ct))));
  },
  async exists() { return !!(await get('meta')); },
  isOpen: () => !!dataKey,
  async create(password, initial) {
    dataKey = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, true, ['encrypt', 'decrypt']);
    const rk = recoveryKey();
    await put('meta', { v: 1, iter: ITER, pw: await wrap(password, dataKey), rec: await wrap(rk.replace(/-/g, ''), dataKey) });
    await put('data', await seal(initial));
    return rk;
  },
  async unlock(secret, isRecovery) {
    const m = await get('meta');
    dataKey = await unwrap(isRecovery ? cleanKey(secret) : secret, isRecovery ? m.rec : m.pw);
    return open(await get('data'));
  },
  async save(state) { if (!dataKey) throw new Error('locked'); await put('data', await seal(state)); },
  lock() { dataKey = null; },
  async changePassword(newPw) { const m = await get('meta'); m.pw = await wrap(newPw, dataKey); await put('meta', m); },
  async exportBackup() { return JSON.stringify({ app: 'worthy-backup', meta: await get('meta'), data: await get('data'), at: new Date().toISOString() }); },
  async restoreBackup(text, secret, isRecovery) {
    const f = JSON.parse(text); if (f.app !== 'worthy-backup') throw new Error('Not a Worthy backup');
    const k = await unwrap(isRecovery ? cleanKey(secret) : secret, isRecovery ? f.meta.rec : f.meta.pw);
    dataKey = k; const st = await open(f.data);
    await put('meta', f.meta); await put('data', f.data); return st;
  },
  async wipe() { dataKey = null; await del(); },
};
