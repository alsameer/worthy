// Optional anonymous usage statistics. Off until the user says yes (Settings > Privacy and usage stats).
// Sends only the fixed fields listed in payload(): never amounts, names, emails, item or version names.
// The server (worthy_collect in supabase/admin.sql) re-checks every field and drops anything unexpected.
import { SUPABASE_URL, SUPABASE_ANON_KEY } from './config.js';
import { flag } from './flags.js';

const K = 'worthy.stats', D = 'worthy.stats.day';
const SECTIONS = ['home', 'versions', 'editor', 'rates', 'zakat', 'insurance', 'settings', 'logins', 'other'];
const ROUTE_SECTION = { home: 'home', versions: 'versions', compare: 'versions', edit: 'editor', rates: 'rates', zakat: 'zakat', zplan: 'zakat', ins: 'insurance', logins: 'logins', settings: 'settings' };
const FEATS = ['excel_export', 'excel_import', 'compare', 'rates', 'insurance', 'logins'];
const load = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) || d; } catch { return d; } };
const save = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* private mode */ } };
const today = () => new Date().toISOString().slice(0, 10);
const blankDay = () => ({ day: today(), sec: {}, n: 0, off: 0, sn: 0, so: 0, er: 0, f: {} });

let st = load(K, { on: false, asked: false, id: null });
let day = load(D, null); if (!day || day.day !== today()) day = blankDay();
let ctx = { version: '0', mode: () => 'device', versions: () => 0, zakat: () => false };
let section = null, since = 0, dirty = false, lastSend = 0, launched = false, timer = null;

const live = () => st.on && !!st.id && flag('usage_stats');
const section_of = r => (r ? (ROUTE_SECTION[r] || (r.startsWith('set-') ? 'settings' : null)) : null);
const bucket = n => (n <= 0 ? '0' : n === 1 ? '1' : n <= 5 ? '2-5' : n <= 10 ? '6-10' : '11+');
const platform = () => (matchMedia('(display-mode: standalone)').matches || navigator.standalone ? 'pwa' : 'web');

function roll() { if (day.day !== today()) { day = blankDay(); launched = false; } }
function tick() {            // add the time spent in the current section
  if (!section || !since) return;
  const s = Math.round((Date.now() - since) / 1000); since = Date.now();
  if (s > 0 && s < 3600) { day.sec[section] = Math.min(86400, (day.sec[section] || 0) + s); dirty = true; }
}

export function payload() {
  return {
    id: st.id, p: platform(), m: ctx.mode(), v: String(ctx.version), l: (navigator.language || 'xx').slice(0, 5),
    vb: bucket(ctx.versions()), n: Math.max(1, day.n), off: day.off, sn: day.sn, so: day.so, er: day.er,
    sec: Object.fromEntries(SECTIONS.filter(k => day.sec[k] >= 10).map(k => [k, Math.floor(day.sec[k] / 10) * 10])),
    f: { ...Object.fromEntries(FEATS.filter(k => day.f[k]).map(k => [k, true])), zakat: !!ctx.zakat() }
  };
}

async function send(keepalive) {
  if (!live() || !SUPABASE_URL || !SUPABASE_ANON_KEY) return;
  roll(); tick(); save(D, day);
  if (!dirty && Date.now() - lastSend < 6 * 3600e3) return;
  dirty = false; lastSend = Date.now();
  try {
    await fetch(SUPABASE_URL + '/rest/v1/rpc/worthy_collect', {
      method: 'POST', keepalive: !!keepalive, headers: { apikey: SUPABASE_ANON_KEY, Authorization: 'Bearer ' + SUPABASE_ANON_KEY, 'Content-Type': 'application/json' },
      body: JSON.stringify({ p: payload() })
    });
  } catch { dirty = true; }
}

export const Stats = {
  init(c) {
    ctx = { ...ctx, ...c };
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') { tick(); since = 0; save(D, day); send(true); }
      else if (section) since = Date.now();
    });
    addEventListener('pagehide', () => { tick(); save(D, day); send(true); });
    timer = setInterval(() => { if (document.visibilityState === 'visible') send(); }, 5 * 60e3);
  },
  get on() { return st.on; },
  get asked() { return st.asked; },
  view(route) {                     // call on every screen change
    roll(); tick();
    section = live() ? section_of(route) : null;
    since = section ? Date.now() : 0;
    if (live() && section && !launched) { launched = true; day.n++; if (!navigator.onLine) day.off++; dirty = true; }
    if (live()) save(D, day);
  },
  count(name) { if (!live()) return; roll(); day[name] = Math.min(100, (day[name] || 0) + 1); dirty = true; save(D, day); },   // sn, so, er
  feat(name) { if (!live()) return; roll(); day.f[name] = true; dirty = true; save(D, day); },
  async optIn() {
    st = { on: true, asked: true, id: crypto.randomUUID() }; save(K, st); day = blankDay(); launched = false; dirty = true; this.view('home'); send();
  },
  decline() { st = { ...st, asked: true, on: false }; save(K, st); },
  async optOut() {          // stop, forget the install id on this device, and delete what the server holds for it
    const id = st.id; st = { on: false, asked: true, id: null }; save(K, st); day = blankDay(); save(D, day); section = null;
    if (id && SUPABASE_URL) { try { await fetch(SUPABASE_URL + '/rest/v1/rpc/worthy_stats_forget', { method: 'POST', headers: { apikey: SUPABASE_ANON_KEY, Authorization: 'Bearer ' + SUPABASE_ANON_KEY, 'Content-Type': 'application/json' }, body: JSON.stringify({ iid: id }) }); } catch { /* offline: ids are random and expire after 90 days */ } }
  },
  preview() { roll(); tick(); return JSON.stringify(payload(), null, 1); }
};
