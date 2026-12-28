// Supabase Google sign-in + end-to-end encrypted sync. The server only ever sees ciphertext.
import { SUPABASE_URL, SUPABASE_ANON_KEY } from './config.js';
import { Vault } from './vault.js';
const T = 'worthy_versions', P = 'worthy_profiles', META = '_meta';
let sb = null, timer = null, running = Promise.resolve();

export const configured = () => !!(SUPABASE_URL && SUPABASE_ANON_KEY);
function loadLib() {
  return new Promise((res, rej) => {
    if (window.supabase) return res();
    const s = document.createElement('script'); s.src = 'vendor/supabase.js'; s.onload = res; s.onerror = () => rej(new Error('Could not load the sync library')); document.head.appendChild(s);
  });
}
const metaOf = S => ({ settings: S.settings, pinned: S.pinned, rates: S.rates, zakat: S.zakat, insurance: S.insurance, logins: S.logins });

export const Cloud = {
  active: false, user: null, keyBlob: null, revs: {}, sent: {}, status: '', lastSync: null,
  onNotice: () => { }, onStatus: () => { },
  async init() {
    if (!configured()) return null;
    await loadLib();
    sb = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY, { auth: { flowType: 'pkce', persistSession: true, detectSessionInUrl: true } });
    const { data } = await sb.auth.getSession(); this.user = data.session?.user || null; return this.user;
  },
  async signIn() {
    if (!sb) await this.init();
    const { error } = await sb.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: location.origin + location.pathname } });
    if (error) throw error;
  },
  async signOut() { await sb.auth.signOut({ scope: 'local' }); this.reset(); },   // the login is shared: "local" leaves Wellthy and other devices signed in
  reset() { this.active = false; this.user = null; this.keyBlob = null; this.revs = {}; this.sent = {}; clearTimeout(timer); Vault.lock(); },
  async hasProfile() {
    const { data, error } = await sb.from(P).select('key_blob').maybeSingle(); if (error) throw error;
    this.keyBlob = data?.key_blob || null; return !!this.keyBlob;
  },
  async setup(pass) {            // first sign-in: create the data key, wrapped by passphrase + recovery key
    const { rk, blob } = await Vault.newCloudKey(pass);
    const { error } = await sb.from(P).insert({ key_blob: blob }); if (error) throw error;
    this.keyBlob = blob; return rk;
  },
  async unlock(secret, isRecovery) { await Vault.openCloudKey(this.keyBlob, secret, isRecovery); },
  async changePassphrase(newPw) {
    await this.hasProfile();     // another device may have changed the passphrase or the recovery key since this one unlocked
    await this.saveKeyBlob(await Vault.rewrap(this.keyBlob, newPw));
  },
  async newRecovery(pass) { await this.hasProfile(); const { rk, blob } = await Vault.newRecoveryFor(this.keyBlob, pass); await this.saveKeyBlob(blob); return rk; },
  async saveKeyBlob(blob) { const { error } = await sb.from(P).update({ key_blob: blob }).eq('user_id', this.user.id); if (error) throw error; this.keyBlob = blob; },
  // Pull everything newer than what we have. Returns names of versions that were replaced by a newer remote copy.
  // Tell the server once a day that this account was opened, so "last seen" is accurate for long-lived sessions (no other detail is sent).
  async seen() {
    try { const k = new Date().toISOString().slice(0, 10) + (this.user?.id || ''); if (localStorage.getItem('worthy.seen') === k) return; const { error } = await sb.rpc('worthy_seen'); if (!error) localStorage.setItem('worthy.seen', k); } catch { /* not set up yet, or offline */ }
  },
  async pull(S) {
    this.seen();
    const { data, error } = await sb.from(T).select('id,rev,deleted,blob'); if (error) throw error;
    const changed = [];
    for (const r of data) {
      if (r.rev <= (this.revs[r.id] || 0)) continue;
      this.revs[r.id] = r.rev;
      if (r.deleted) { const had = S.versions.find(v => v.id === r.id); S.versions = S.versions.filter(v => v.id !== r.id); this.sent[r.id] = null; if (had) changed.push(had.name + ' (deleted)'); continue; }
      const o = await Vault.open(r.blob);
      if (r.id === META) { Object.assign(S, o); this.sent[META] = JSON.stringify(metaOf(S)); continue; }
      const i = S.versions.findIndex(v => v.id === r.id);
      if (i >= 0) { S.versions[i] = o; changed.push(o.name); } else S.versions.push(o);
      this.sent[r.id] = JSON.stringify(o);
    }
    this.lastSync = new Date(); return changed;
  },
  queue(S) { clearTimeout(timer); this.set('Saving…'); timer = setTimeout(() => this.flush(S), 700); },
  flush(S) {
    clearTimeout(timer);
    running = running.then(() => this._flush(S)).catch(e => { console.error(e); this.set('Not synced: ' + e.message); this.onNotice('Could not sync. Your changes are only on this screen until it works; check your connection.'); });
    return running;
  },
  async _flush(S) {
    const cur = { [META]: JSON.stringify(metaOf(S)) }; for (const v of S.versions) cur[v.id] = JSON.stringify(v);
    const jobs = Object.keys(cur).filter(id => this.sent[id] !== cur[id]);
    for (const id of Object.keys(this.sent)) if (this.sent[id] != null && !(id in cur)) jobs.push(id);
    for (const id of jobs) {
      const body = cur[id]; const label = id === META ? 'Settings' : (S.versions.find(v => v.id === id)?.name || 'A version');
      await this.pushOne(id, body ? JSON.parse(body) : null, label);
      this.sent[id] = body ?? null;
    }
    this.lastSync = new Date(); this.set('Synced');
  },
  async pushOne(id, obj, label) {
    const blob = obj ? await Vault.seal(obj) : null, deleted = !obj, base = this.revs[id] || 0;
    if (base === 0) {
      const r = await sb.from(T).insert({ id, rev: 1, deleted, blob });
      if (!r.error) { this.revs[id] = 1; return; } if (r.error.code !== '23505') throw r.error;
    } else {
      const r = await sb.from(T).update({ rev: base + 1, deleted, blob }).eq('id', id).eq('rev', base).select('rev');
      if (r.error) throw r.error; if (r.data.length) { this.revs[id] = base + 1; return; }
    }
    // Conflict: someone else wrote this item since we last pulled. Last write wins, but say so plainly.
    const { data: cur, error } = await sb.from(T).select('rev').eq('id', id).maybeSingle(); if (error) throw error;
    const nrev = (cur?.rev || 0) + 1;
    const w = cur ? await sb.from(T).update({ rev: nrev, deleted, blob }).eq('id', id).eq('rev', cur.rev).select('rev') : await sb.from(T).insert({ id, rev: nrev, deleted, blob }).select('rev');
    if (w.error) throw w.error; if (!w.data.length) throw new Error('Changed again on another device, try once more');
    this.revs[id] = nrev;
    this.onNotice(`“${label}” was also changed on another device. Your save was newer, so it replaced that copy.`);
  },
  set(t) { this.status = t; this.onStatus(t); },
  // Inactive Account Manager plumbing (the logic lives in iam.js)
  async rpc(fn, args) { const { data, error } = await sb.rpc(fn, args || {}); if (error) throw error; return data; },
  async iamRows() {
    const a = await sb.from('worthy_iam').select('*').maybeSingle(); if (a.error) throw a.error;
    const c = await sb.from('worthy_iam_contacts').select('id,name,email,relation,created_at').order('created_at'); if (c.error) throw c.error;
    return { cfg: a.data, contacts: c.data };
  },
  async eraseRemote() { await sb.from(T).delete().eq('user_id', this.user.id); await sb.from(P).delete().eq('user_id', this.user.id); },
};
