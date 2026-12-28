// All encryption happens here, in the browser. The server only ever stores what these functions return.
//   passphrase or recovery key -> PBKDF2 (600k) -> unlocks the master key -> unlocks the account's private key
//   section key (one per person, per section, per version) -> encrypts records with AES-256-GCM
//   section keys are locked to an account's public key, which is how a record is shared without the server seeing a key
import { findKey } from './recovery.js';
const ITER = 600000, te = new TextEncoder(), td = new TextDecoder(), S = globalThis.crypto.subtle;
const GCM = 'AES-GCM', CURVE = { name: 'ECDH', namedCurve: 'P-256' };
export const b64 = b => { let s = ''; for (const x of new Uint8Array(b)) s += String.fromCharCode(x); return btoa(s); };
export const unb64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
const rnd = n => globalThis.crypto.getRandomValues(new Uint8Array(n));
const ALPHA = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
// The whole saved note can be pasted, not only the key
export const cleanRecovery = s => (findKey(s, 5) || s).toUpperCase().replace(/[^A-Z0-9]/g, '');
const newRecovery = () => Array.from(rnd(25), x => ALPHA[x % 32]).join('').match(/.{5}/g).join('-');

async function kek(secret, salt, iter) {
  const base = await S.importKey('raw', te.encode(secret.normalize('NFKC')), 'PBKDF2', false, ['deriveKey']);
  return S.deriveKey({ name: 'PBKDF2', salt, iterations: iter, hash: 'SHA-256' }, base, { name: GCM, length: 256 }, false, ['encrypt', 'decrypt']);
}
async function wrapRaw(secret, raw) {
  const salt = rnd(16), iv = rnd(12);
  return { salt: b64(salt), iv: b64(iv), ct: b64(await S.encrypt({ name: GCM, iv }, await kek(secret, salt, ITER), raw)), n: ITER };
}
const unwrapRaw = async (secret, w) => S.decrypt({ name: GCM, iv: unb64(w.iv) }, await kek(secret, unb64(w.salt), w.n), unb64(w.ct));
const aes = raw => S.importKey('raw', raw, GCM, true, ['encrypt', 'decrypt']);

// --- account keys ---
export async function newAccountKeys(passphrase) {
  const raw = rnd(32), recovery = newRecovery(), pair = await S.generateKey(CURVE, true, ['deriveBits']);
  const iv = rnd(12), priv = await S.encrypt({ name: GCM, iv }, await aes(raw), await S.exportKey('pkcs8', pair.privateKey));
  const { kty, crv, x, y } = await S.exportKey('jwk', pair.publicKey);
  const keyBlob = { v: 1, pw: await wrapRaw(passphrase, raw), rec: await wrapRaw(cleanRecovery(recovery), raw), priv: { iv: b64(iv), ct: b64(priv) } };
  return { recovery, publicKey: { kty, crv, x, y }, keyBlob };
}
export async function unlockAccount(keyBlob, secret, isRecovery) {       // throws if the secret is wrong
  const raw = await unwrapRaw(isRecovery ? cleanRecovery(secret) : secret, isRecovery ? keyBlob.rec : keyBlob.pw);
  const master = await aes(raw), pk = await S.decrypt({ name: GCM, iv: unb64(keyBlob.priv.iv) }, master, unb64(keyBlob.priv.ct));
  return { master, priv: await S.importKey('pkcs8', pk, CURVE, false, ['deriveBits']) };
}
export async function changePassphrase(keyBlob, keys, passphrase) { return { ...keyBlob, pw: await wrapRaw(passphrase, await S.exportKey('raw', keys.master)) }; }
export async function changeRecovery(keyBlob, keys) {
  const recovery = newRecovery();
  return { recovery, keyBlob: { ...keyBlob, rec: await wrapRaw(cleanRecovery(recovery), await S.exportKey('raw', keys.master)) } };
}

// --- records ---
// `where` ties the content to its place, so the server cannot move a record to another person or section unnoticed.
// Text is padded to steps of 256 characters, so its size says little about what it holds.
export async function seal(key, obj, where) {
  const s = JSON.stringify(obj), iv = rnd(12);
  return { iv: b64(iv), ct: b64(await S.encrypt({ name: GCM, iv, additionalData: te.encode(where) }, key, te.encode(s.padEnd(Math.ceil(s.length / 256) * 256)))) };
}
export async function open(key, blob, where) {
  return JSON.parse(td.decode(await S.decrypt({ name: GCM, iv: unb64(blob.iv), additionalData: te.encode(where) }, key, unb64(blob.ct))));
}
export const newSectionKey = () => aes(rnd(32));

// --- locking a section key to someone's public key ---
async function shared(priv, pub, info) {
  const bits = await S.deriveBits({ name: 'ECDH', public: pub }, priv, 256), k = await S.importKey('raw', bits, 'HKDF', false, ['deriveKey']);
  return S.deriveKey({ name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(32), info: te.encode(info) }, k, { name: GCM, length: 256 }, false, ['encrypt', 'decrypt']);
}
const importPub = jwk => S.importKey('jwk', { ...jwk, ext: true, key_ops: [] }, CURVE, false, []);
export async function lockFor(publicKey, sectionKey, where) {
  const e = await S.generateKey(CURVE, true, ['deriveBits']), iv = rnd(12);
  const k = await shared(e.privateKey, await importPub(publicKey), 'wellthy-key|' + where);
  const { kty, crv, x, y } = await S.exportKey('jwk', e.publicKey);
  return { e: { kty, crv, x, y }, iv: b64(iv), ct: b64(await S.encrypt({ name: GCM, iv }, k, await S.exportKey('raw', sectionKey))) };
}
export async function unlockKey(keys, env, where) {
  const k = await shared(keys.priv, await importPub(env.e), 'wellthy-key|' + where);
  return aes(await S.decrypt({ name: GCM, iv: unb64(env.iv) }, k, unb64(env.ct)));
}

// The short code two people compare before sharing. Both sides get the same 12 digits only if neither key was swapped on the way.
export async function pairCode(pubA, pubB) {
  const raw = [pubA, pubB].map(p => p.x + '.' + p.y).sort().join('|');
  const base = await S.importKey('raw', te.encode(raw), 'PBKDF2', false, ['deriveBits']);
  const d = new DataView(await S.deriveBits({ name: 'PBKDF2', salt: te.encode('wellthy-pair'), iterations: ITER, hash: 'SHA-256' }, base, 128));
  return String((d.getBigUint64(0) ^ d.getBigUint64(8)) % 1000000000000n).padStart(12, '0').match(/.{4}/g).join(' ');
}
