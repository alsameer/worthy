// Feature flags set by the administrator in /admin. A flag that is off hides its feature from every user.
// The last known values are cached on the device so flags still apply offline. Flags only switch features
// on or off; they never change or delete anyone's saved data, so turning one back on restores it.
import { SUPABASE_URL, SUPABASE_ANON_KEY } from './config.js';

const KEY = 'worthy.flags';
// Used until the first successful fetch (first run, or offline with no cache).
export const DEFAULT_FLAGS = { zakat: true, iam: false, insurance: true, logins: true, excel: true, usage_stats: true, support: true, loans: false };
let cur = { ...DEFAULT_FLAGS };
try { const c = JSON.parse(localStorage.getItem(KEY) || '{}'); for (const k in c) if (typeof c[k] === 'boolean') cur[k] = c[k]; } catch { /* no cache */ }
const subs = new Set();

export const flag = k => (k in cur ? !!cur[k] : !!DEFAULT_FLAGS[k]);
export const onFlags = fn => { subs.add(fn); return () => subs.delete(fn); };

export async function refreshFlags() {
  if (!SUPABASE_URL || !SUPABASE_ANON_KEY) return false;
  try {
    const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), 6000);
    const r = await fetch(SUPABASE_URL + '/rest/v1/rpc/worthy_get_flags', {
      method: 'POST', signal: ctl.signal, headers: { apikey: SUPABASE_ANON_KEY, Authorization: 'Bearer ' + SUPABASE_ANON_KEY, 'Content-Type': 'application/json' }, body: '{}'
    });
    clearTimeout(t);
    if (!r.ok) return false;
    const j = await r.json(); if (!j || typeof j !== 'object' || Array.isArray(j)) return false;
    const next = { ...DEFAULT_FLAGS }; for (const k in j) if (typeof j[k] === 'boolean') next[k] = j[k];
    const changed = JSON.stringify(next) !== JSON.stringify(cur);
    cur = next;
    try { localStorage.setItem(KEY, JSON.stringify(cur)); } catch { /* private mode */ }
    if (changed) subs.forEach(f => { try { f(cur); } catch (e) { console.error(e); } });
    return true;
  } catch { return false; }
}

if (typeof document !== 'undefined') {
  refreshFlags();
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') refreshFlags(); });
  setInterval(() => { if (document.visibilityState === 'visible') refreshFlags(); }, 10 * 60e3);
}
