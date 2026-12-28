// Everything between the screens and the server: unlocking, reading, saving, sharing keys, conflicts and the offline copy.
// `api.rpc(name, args)` is the only way to the network, so the whole file can be tested without a browser.
import * as C from './crypto.js';

export const SECTIONS = ['core', 'labs', 'medicines', 'lifestyle', 'sensitive'];
const ALL = ['basic', ...SECTIONS];
export const uuid = () => globalThis.crypto.randomUUID();
const at = (p, s, id) => `${p}|${s}|${id}`, keyAt = (p, s, v) => `${p}|${s}|${v}`;
const strip = o => { const { id, p, s, rev, kv, at: a, ...c } = o; return c; };

export function createStore(api, cache = null) {
  let keys = null, sk = new Map(), seq = 0, access = '', raw = new Map();
  const S = {
    me: null, people: [], recs: new Map(), settings: {}, conflicts: [], unreadable: 0, offline: false, syncedAt: null, onChange: () => { },
    get unlocked() { return !!keys; },

    async start() {                       // who is signed in, and do they have a Wellthy account?
      try { S.me = await api.rpc('me'); S.offline = false; if (S.me.account) await cache?.put('me', S.me); }
      catch (e) { if (!api.isOffline(e)) throw e; const c = await cache?.get('me'); if (!c) throw e; S.me = c; S.offline = true; }
      return S.me;
    },
    async setup(pass, notice, reminders, tz) {
      const k = await C.newAccountKeys(pass);
      await api.rpc('open_account', { p_public_key: k.publicKey, p_key_blob: k.keyBlob, p_notice: notice, p_reminders: reminders, p_tz: tz });
      await S.start(); keys = await C.unlockAccount(k.keyBlob, pass); return k.recovery;
    },
    async unlock(secret, isRecovery) {
      keys = await C.unlockAccount(S.me.account.key_blob, secret, isRecovery);
      if (S.me.account.settings_blob) try { S.settings = await C.open(keys.master, S.me.account.settings_blob, 'settings'); } catch { S.settings = {}; }
      await S.refresh(true);
    },
    async check(secret, isRecovery) { try { await C.unlockAccount(S.me.account.key_blob, secret, isRecovery); return true; } catch { return false; } },
    lock() { keys = null; sk = new Map(); raw = new Map(); seq = 0; access = ''; S.people = []; S.recs = new Map(); S.settings = {}; S.conflicts = []; },
    async wipe() { S.lock(); S.me = null; await cache?.clear(); },

    // start() first: another device may have changed the passphrase or the recovery key since this one unlocked
    async changePassphrase(pass) { S.online(); await S.start(); await S.saveKeyBlob(await C.changePassphrase(S.me.account.key_blob, keys, pass)); },
    async newRecovery() { S.online(); await S.start(); const r = await C.changeRecovery(S.me.account.key_blob, keys); await S.saveKeyBlob(r.keyBlob); return r.recovery; },
    async saveKeyBlob(b) { S.online(); await api.rpc('set_key_blob', { p_key_blob: b }); S.me.account.key_blob = b; await cache?.put('me', S.me); },
    async saveSettings(patch) { S.settings = { ...S.settings, ...patch }; if (S.offline) return; const b = await C.seal(keys.master, S.settings, 'settings'); await api.rpc('set_settings', { p_blob: b }); S.me.account.settings_blob = b; await cache?.put('me', S.me); },
    online() { if (S.offline) throw new Error('You are offline. You can read your records, but changes need a connection.'); },

    // ---- reading ----
    async refresh(full) {
      let r;
      try { r = await api.rpc('pull', { p_since: full ? 0 : Math.max(0, seq - 200) }); S.offline = false; }
      catch (e) { if (!api.isOffline(e)) throw e; S.offline = true; if (S.people.length) return; r = await cache?.get('data'); if (!r) throw e; full = true; }
      const sig = JSON.stringify(r.profiles.map(p => [p.access, p.sections]));
      if (!full && sig !== access) return S.refresh(true);       // access changed, so start again from nothing
      if (full) { S.recs = new Map(); raw = new Map(); sk = new Map(); }
      access = sig; S.unreadable = 0;
      const people = [];
      for (const p of r.profiles) {
        for (const s of ALL) for (const [v, env] of Object.entries(p.keys[s] || {})) if (!sk.has(keyAt(p.id, s, v))) try { sk.set(keyAt(p.id, s, v), await C.unlockKey(keys, env, keyAt(p.id, s, v))); } catch { /* counted below, when a record needs it */ }
        people.push({ id: p.id, access: p.access, role: p.role, mine: p.role === 'owner', canEdit: p.role !== 'viewer', sections: p.sections, kv: p.kv, ends_at: p.ends_at, owner_email: p.owner_email, rotate: p.rotate, created_at: p.created_at });
      }
      await Promise.all(r.records.map(x => S.take(x)));
      seq = Math.max(seq, r.seq || 0);
      S.people = people.map(p => ({ ...p, card: S.recs.get(p.id) || { name: 'Name not available' } }));
      if (!S.offline) { S.syncedAt = new Date(); await cache?.put('data', { profiles: r.profiles, records: [...raw.values()], seq }); for (const p of S.people) if (p.rotate) await S.changeKeys(p.id, []).catch(e => console.warn('key change', e.message)); }
      S.onChange();
    },
    async take(x) {
      const had = raw.get(x.id); if (had && had.rev >= x.rev) return; raw.set(x.id, x);
      if (x.d) { S.recs.delete(x.id); return; }
      try { S.recs.set(x.id, { ...await C.open(sk.get(keyAt(x.p, x.s, x.kv)), x.b, at(x.p, x.s, x.id)), id: x.id, p: x.p, s: x.s, rev: x.rev, at: x.at }); } catch { S.unreadable++; raw.delete(x.id); }
    },
    of(profile, type) { const out = []; for (const r of S.recs.values()) if (r.p === profile && r.id !== profile && (!type || r.type === type)) out.push(r); return out; },
    person(id) { return S.people.find(p => p.id === id); },

    // ---- saving ----
    // Each item is a whole record with id, p (person) and s (section). New ones have no rev.
    async save(items, retry = true) {
      S.online(); const list = [].concat(items), done = [];
      for (let i = 0; i < list.length; i += 200) {
        const part = list.slice(i, i + 200), wire = [];
        for (const o of part) { const kv = S.person(o.p)?.kv[o.s], k = sk.get(keyAt(o.p, o.s, kv)); if (!k) throw new Error('You cannot save to this section'); wire.push({ id: o.id, profile: o.p, section: o.s, base: o.rev || 0, kv, blob: o.gone ? null : await C.seal(k, strip(o), at(o.p, o.s, o.id)) }); }
        let res; try { res = await api.rpc('save_records', { p_items: wire }); }
        catch (e) { if (retry && /stale key/.test(e.message)) { await S.refresh(); return S.save(list.slice(i), false); } throw e; }
        for (const [j, r] of res.entries()) {
          const o = part[j], w = wire[j];
          if (r.ok) { const now = r.updated_at || new Date().toISOString(); raw.set(o.id, { id: o.id, p: o.p, s: o.s, rev: r.rev, kv: w.kv, d: !w.blob, b: w.blob, at: now }); if (o.gone) S.recs.delete(o.id); else S.recs.set(o.id, { ...o, rev: r.rev, at: now }); done.push(o.id); }
          else { await S.take({ id: o.id, p: o.p, s: o.s, rev: r.rev, kv: r.kv, d: r.deleted, b: r.blob, at: r.updated_at }); S.conflicts.push({ mine: o, theirs: r.deleted ? null : S.recs.get(o.id) }); }
        }
      }
      for (const p of S.people) if (S.recs.has(p.id)) p.card = S.recs.get(p.id);
      const c = await cache?.get('data'); if (c) await cache.put('data', { ...c, records: [...raw.values()] });
      S.onChange(); return done;
    },
    remove(items) { return S.save([].concat(items).filter(o => o.rev).map(o => ({ ...o, gone: true }))); },
    // Two devices changed the same record. Nothing is lost: the person picks one, or keeps both.
    async settle(c, choice) {
      S.conflicts = S.conflicts.filter(x => x !== c); const { rev, ...m } = c.mine;
      if (choice === 'mine') await S.save({ ...m, id: c.theirs ? m.id : uuid(), rev: c.theirs?.rev });
      if (choice === 'both') await S.save({ ...m, id: uuid() });
      S.onChange();
    },
    // Changing section means a new record under the other key, and the old copy is erased from the server.
    async move(o, section, patch = {}) { const { rev, ...rest } = o, n = { ...rest, ...patch, id: uuid(), s: section }; await S.save(n); await S.remove(o); return n; },
    async moveTo(o, person) { const { rev, ...rest } = o, n = { ...rest, id: uuid(), p: person }; await S.save(n); await S.remove(o); return n; },

    // ---- people ----
    async addPerson(card, kind, notice, id = uuid()) {
      S.online(); const env = {}, fresh = {};
      for (const s of ALL) { fresh[s] = await C.newSectionKey(); env[s] = { 1: await C.lockFor(S.me.account.public_key, fresh[s], keyAt(id, s, 1)) }; }
      await api.rpc('create_profile', { p_id: id, p_keys: env, p_kind: kind, p_notice: notice });
      await S.refresh(true); await S.save({ id, p: id, s: 'basic', type: 'card', v: 1, ...card, kind }); await S.refresh(); return id;
    },
    async deletePerson(id) { S.online(); await api.rpc('delete_profile', { p_id: id }); await S.refresh(true); },

    // ---- sharing ----
    code: pub => C.pairCode(S.me.account.public_key, pub),
    // Locks every version of the shared sections, so earlier records open too.
    async grant(invite) {
      S.online(); await S.refresh(); const p = S.person(invite.profile), env = {};
      for (const s of ['basic', ...invite.sections]) { env[s] = {}; for (let v = 1; v <= p.kv[s]; v++) { const k = sk.get(keyAt(p.id, s, v)); if (k) env[s][v] = await C.lockFor(invite.to_key, k, keyAt(p.id, s, v)); } }
      await api.rpc('grant_access', { p_invite: invite.id, p_keys: env });
    },
    // Removes people (and anyone whose end date has passed) and gives everyone who stays new keys for what they could see.
    async changeKeys(profile, remove) {
      S.online(); const p = S.person(profile), all = await api.rpc('list_access', { p_profile: profile });
      const out = all.filter(a => a.role !== 'owner' && (remove.includes(a.id) || a.expired)), stay = all.filter(a => !out.includes(a));
      const secs = p.rotate && !out.length ? ALL : ['basic', ...new Set(out.flatMap(a => a.sections))]; const kv = {}, env = Object.fromEntries(stay.map(a => [a.id, {}]));
      for (const s of secs) { const v = kv[s] = p.kv[s] + 1, k = await C.newSectionKey(); for (const a of stay) if (s === 'basic' || a.sections.includes(s)) env[a.id][s] = { [v]: await C.lockFor(a.public_key, k, keyAt(profile, s, v)) }; }
      await api.rpc('change_keys', { p_profile: profile, p_remove: remove, p_kv: kv, p_keys: env });
      p.rotate = false; await S.refresh(true);
    },
    async leave(profile) { S.online(); await api.rpc('leave_profile', { p_profile: profile }); await S.refresh(true); },

    // ---- taking everything out, and putting it back (SEP-12) ----
    exportAll(ids) {
      return { app: 'wellthy-export', v: 1, at: new Date().toISOString(), people: S.people.filter(p => ids.includes(p.id)).map(p => ({ card: { ...strip(p.card), gone: undefined }, records: S.of(p.id).filter(r => r.type !== 'draft').map(r => ({ id: r.id, section: r.s, ...strip(r) })) })) };
    },
    async importAll(file, notice) {
      if (file?.app !== 'wellthy-export' || !Array.isArray(file.people)) throw new Error('This is not a Wellthy export file');
      for (const x of file.people) if (!x.card?.name || !Array.isArray(x.records) || x.records.some(r => !SECTIONS.includes(r.section) || typeof r.type !== 'string')) throw new Error('This file is damaged, so nothing was added');
      let n = 0;
      for (const x of file.people) {
        const { type, v, kind, ...card } = x.card, pid = await S.addPerson(card, ['self', 'adult', 'child'].includes(kind) ? kind : 'adult', notice), ids = new Map(x.records.map(r => [r.id, uuid()]));
        const fix = val => typeof val === 'string' && ids.has(val) ? ids.get(val) : Array.isArray(val) ? val.map(fix) : val && typeof val === 'object' ? Object.fromEntries(Object.entries(val).map(([k, y]) => [k, fix(y)])) : val;
        await S.save(x.records.map(({ section, ...r }) => ({ ...fix(r), p: pid, s: section }))); n += x.records.length;
      }
      return { people: file.people.length, records: n };
    },
  };
  return S;
}

// Encrypted copy for offline reading. Holds exactly what the server holds, so nothing readable is on the disk.
export function browserCache() {
  const db = () => new Promise((ok, no) => { const r = indexedDB.open('wellthy', 1); r.onupgradeneeded = () => r.result.createObjectStore('kv'); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
  const run = async (mode, f) => { const d = await db(); try { return await new Promise((ok, no) => { const t = d.transaction('kv', mode), q = f(t.objectStore('kv')); t.oncomplete = () => ok(q.result); t.onerror = () => no(t.error); }); } finally { d.close(); } };
  const safe = p => p.catch(e => { console.warn('offline copy', e?.message); });
  return { get: k => safe(run('readonly', s => s.get(k))), put: (k, v) => safe(run('readwrite', s => s.put(v, k))), clear: () => safe(run('readwrite', s => s.clear())) };
}
