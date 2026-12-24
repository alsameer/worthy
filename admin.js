// /admin: usage dashboard and feature flags, for the superadmin only. This page holds no data of its own.
// Access is enforced in the database (see supabase/admin.sql): every call below is refused unless the signed-in
// token carries the protected superadmin role and the administrator's verified email.
import { SUPABASE_URL, SUPABASE_ANON_KEY } from './config.js';

const $ = s => document.querySelector(s), root = $('#root');
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const num = n => Number(n || 0).toLocaleString('en-IN');
let sb = null, user = null, range = 30, tab = 'usage', data = null, cloud = null, flags = null, busy = '', acc = null, accFilter = '1y', tk = null, tkStatus = 'open', tkErr = '';

function loadLib() { return new Promise((res, rej) => { if (window.supabase) return res(); const s = document.createElement('script'); s.src = 'vendor/supabase.js'; s.onload = res; s.onerror = () => rej(new Error('Could not load the sign-in library')); document.head.appendChild(s); }); }
const notFound = () => { root.innerHTML = '<div class="center"><h1>Not found</h1><p>There is nothing at this address.</p></div>'; };

async function boot() {
  try { await loadLib(); } catch (e) { root.innerHTML = `<div class="center"><h1>Could not load</h1><p class="err">${esc(e.message)}</p></div>`; return; }
  sb = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY, { auth: { flowType: 'pkce', persistSession: true, detectSessionInUrl: true } });
  const { data: s } = await sb.auth.getSession(); user = s.session?.user || null;
  if (!user) { root.innerHTML = '<div class="center"><h1>Worthy admin</h1><p>Sign in to continue.</p><button class="btn" id="go">Sign in with Google</button></div>'; $('#go').onclick = () => sb.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: location.origin + '/admin' } }); return; }
  const r = await sb.rpc('admin_flags');            // the first server check: refused for anyone but the superadmin
  if (r.error) return notFound();
  flags = r.data; await load(); loadTickets();
}
async function load() {
  const r = await sb.rpc('admin_dashboard', { days: range });
  if (r.error) return notFound();
  data = r.data;
  const c = await sb.rpc('admin_cloud_activity', { days: range }); cloud = c.error ? null : c.data;   // null until admin-accounts.sql is run
  draw();
}
async function loadAccounts() {
  const r = await sb.rpc('admin_accounts', { f: accFilter, lim: 100, off_: 0 });
  if (r.error) { acc = { error: r.error.message }; } else acc = r.data;
  draw();
}
const GB = b => b > 1e9 ? (b / 1e9).toFixed(2) + ' GB' : b > 1e6 ? (b / 1e6).toFixed(1) + ' MB' : Math.max(1, Math.round(b / 1e3)) + ' KB';
const idleText = d => d >= 730 ? Math.floor(d / 365) + 'y ' + Math.floor((d % 365) / 30) + 'm' : d >= 60 ? Math.floor(d / 30) + ' months' : d + ' days';
function cloudView() {
  if (!cloud) return `<div class="c s12"><h3>CLOUD ACCOUNT ACTIVITY</h3><div class="empty">Not available yet. Run supabase/admin-accounts.sql in the Supabase SQL editor.</div></div>`;
  const f = cloud.freq, ft = Object.values(f).reduce((a, b) => a + b, 0) || 1, stick = cloud.mau ? Math.round(100 * cloud.dau / cloud.mau) : 0;
  return `<div class="c s4 kpi"><h3>CLOUD ACTIVE TODAY · 7 · 30 DAYS</h3><div class="v">${num(cloud.dau)} · ${num(cloud.wau)} · ${num(cloud.mau)}</div><div class="d">Stickiness ${stick}% (today vs 30 days) · peak day ${num(cloud.peak_dau)}</div><span class="src">Exact, cloud accounts</span></div>
   <div class="c s4 kpi"><h3>SERVER STORAGE</h3><div class="v">${GB(cloud.storage.bytes)}</div><div class="d">${num(cloud.storage.rows)} encrypted versions · ${cloud.accounts ? GB(cloud.storage.bytes / cloud.accounts) : '-'} per account</div><span class="src">Exact</span></div>
   <div class="c s4"><h3>HOW OFTEN CLOUD USERS OPEN THE APP (LAST 30 DAYS)</h3>${bars(Object.entries(f).map(([k, v]) => [k + (k === '1' ? ' day' : ' days'), 100 * v / ft, num(v)]), 'g')}<div class="note">${num(cloud.tracked)} of ${num(cloud.accounts)} accounts have opened the updated app so far.</div></div>
   <div class="c s8"><h3>CLOUD ACCOUNTS ACTIVE PER DAY</h3>${chart(cloud.series)}</div>
   <div class="c s4"><h3>NEW CLOUD SIGN-UPS PER WEEK</h3>${bars(cloud.signups.map(w => [w.week.slice(5), 100 * w.n / Math.max(...cloud.signups.map(x => x.n)), num(w.n)]))}</div>`;
}
function accountsView() {
  const fl = [['all', 'All'], ['1y', 'Away 1 year+'], ['2y', 'Away 2 years+']];
  if (!acc) return '<div class="empty">Loading…</div>';
  if (acc.error) return `<div class="c"><h3>ACCOUNTS</h3><div class="empty">Not available yet. Run supabase/admin-accounts.sql in the Supabase SQL editor. (${esc(acc.error)})</div></div>`;
  const k = acc.counts;
  return `<div class="bar"><div>${fl.map(([v, l]) => `<button class="chip" data-f="${v}" aria-pressed="${v === accFilter}">${l}</button>`).join('')}</div><span class="mut small">${num(k.all)} accounts · ${num(k.y1)} away 1 year+ · ${num(k.y2)} away 2 years+ (${GB(k.bytes_y2)} of encrypted data)</span></div>
  <div class="c"><h3>CLOUD ACCOUNTS, LONGEST AWAY FIRST</h3><p class="mut" style="margin-top:0">Last active is the later of the last time the app was opened and the last sign-in. Accounts that have not opened the updated app yet show their last sign-in. Delete is only allowed after 2 years away, never for an account with Inactive Account Manager switched on. Deleting removes the account and all its encrypted data and cannot be undone.</p>
  ${acc.rows.length ? `<table><tr><th>Email</th><th>Joined</th><th>Last active</th><th>Away</th><th>Versions</th><th>Size</th><th></th></tr>${acc.rows.map(r => `<tr><td>${esc(r.email || '(no email)')}${r.iam ? ' <span class="pill on">IAM on</span>' : ''}</td><td class="mut small">${new Date(r.created_at).toLocaleDateString()}</td><td class="mut small">${new Date(r.last_active).toLocaleDateString()}</td><td>${r.idle >= 730 ? `<span class="pill off">${idleText(r.idle)}</span>` : idleText(r.idle)}</td><td>${num(r.versions)}</td><td>${GB(r.bytes)}</td><td style="text-align:right">${r.idle >= 730 && !r.iam ? `<button class="btn ghost" data-del="${esc(r.id)}" data-em="${esc(r.email || '')}">Delete…</button>` : ''}</td></tr>`).join('')}</table>${k.all > acc.rows.length && accFilter === 'all' ? '<div class="note">Showing the 100 who have been away longest.</div>' : ''}` : '<div class="empty">No accounts match.</div>'}</div>`;
}

const bars = (rows, cls) => rows.length ? rows.map(([k, pct, n]) => `<div class="hb"><span class="k" title="${esc(k)}">${esc(k)}</span><span class="t"><i class="${cls || ''}" style="width:${Math.max(1, Math.min(100, pct))}%"></i></span><span class="n">${esc(n)}</span></div>`).join('') : '<div class="empty">No data yet</div>';
const share = (obj, total, fmt) => { const t = total || Object.values(obj).reduce((a, b) => a + b, 0) || 1; return Object.entries(obj).sort((a, b) => (a[0] === 'Under 5') - (b[0] === 'Under 5') || b[1] - a[1]).map(([k, v]) => [k, 100 * v / t, fmt ? fmt(v, t) : Math.round(100 * v / t) + '%']); };
const mmss = s => (s >= 60 ? Math.floor(s / 60) + 'm ' : '') + (s % 60) + 's';
const NAMES = { home: 'Home', versions: 'History', editor: 'Editor', rates: 'Rates', zakat: 'Zakat', insurance: 'Insurance', settings: 'More', logins: 'Logins', other: 'Other', cloud: 'Cloud sync', device: 'Device only', pwa: 'Installed (PWA)', web: 'Browser', android: 'Android', ios: 'iOS', excel_export: 'Excel export', excel_import: 'Excel import', compare: 'Compare', rates_: 'Rates viewed' };
const nm = k => NAMES[k] || k;

function chart(series) {
  if (!series.length) return '<div class="empty">No opted-in activity yet</div>';
  const W = 700, H = 200, L = 34, B = 24, T = 10, R = 8, map = Object.fromEntries(series.map(s => [s.day, s.n])), days = [];
  const first = new Date(series[0].day + 'T00:00:00Z'), last = new Date();
  for (let d = new Date(Math.max(first, last - (range - 1) * 864e5)); d <= last; d = new Date(+d + 864e5)) days.push(d.toISOString().slice(0, 10));
  const vals = days.map(d => map[d] || 0), n = Math.max(2, days.length), mx = Math.max(5, Math.ceil(Math.max(...vals) / 5) * 5);
  const x = i => L + i * (W - L - R) / (n - 1), y = v => T + (H - T - B) * (1 - v / mx);
  let g = ''; for (let i = 0; i <= 4; i++) { const v = Math.round(mx * i / 4); g += `<line x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}" stroke="#e3e9e5"/><text x="${L - 6}" y="${y(v) + 4}" text-anchor="end">${v}</text>`; }
  const d = vals.map((v, i) => (i ? 'L' : 'M') + x(i).toFixed(1) + ' ' + y(v).toFixed(1)).join(''), lv = vals[vals.length - 1];
  return `<svg viewBox="0 0 ${W} ${H}" width="100%" role="img" aria-label="Daily active installs">${g}<path d="${d}L${x(vals.length - 1)} ${H - B}L${x(0)} ${H - B}Z" fill="#006845" opacity=".12"/><path d="${d}" fill="none" stroke="#006845" stroke-width="2"/><circle cx="${x(vals.length - 1)}" cy="${y(lv)}" r="4" fill="#E3B450" stroke="#06392A"/><text x="${L}" y="${H - 6}">${esc(days[0])}</text><text x="${W - R}" y="${H - 6}" text-anchor="end">today ${lv}</text></svg>`;
}

function usage() {
  const a = data.accounts, i = data.installs, f = data.features || {}, fu = data.funnel, n = i.in_range || 0;
  const zk = n ? Math.round(100 * (f.zakat || 0) / n) + '%' : '-';
  const mode = data.mode || {}, mt = Object.values(mode).reduce((x, y) => x + y, 0);
  const cloudPct = mt ? Math.round(100 * (mode.cloud || 0) / mt) : 0;
  const secs = Object.entries(data.sections || {}).sort((x, y) => y[1] - x[1]), smax = secs[0]?.[1] || 1;
  const featRows = ['excel_export', 'excel_import', 'compare', 'rates', 'insurance', 'logins', 'zakat'].filter(k => f[k]).map(k => [nm(k === 'rates' ? 'rates_' : k), 100 * f[k] / (n || 1), Math.round(100 * f[k] / (n || 1)) + '%']);
  const funRows = [['Opened', fu.opened], ['Saved a version', fu.first], ['Saved a second', fu.second], ['Zakat on', fu.zakat]].map(([k, v]) => [k, 100 * v / (fu.opened || 1), num(v)]);
  const vb = ['0', '1', '2-5', '6-10', '11+'].filter(k => data.vbucket[k]).map(k => [k, 0, data.vbucket[k]]).concat(data.vbucket['Under 5'] ? [['Under 5', 0, data.vbucket['Under 5']]] : []);
  const vt = vb.reduce((s, r) => s + r[2], 0) || 1; vb.forEach(r => { r[1] = 100 * r[2] / vt; r[2] = Math.round(100 * r[2] / vt) + '%'; });
  const sv = data.saves, svt = (sv.new + sv.over) || 1;
  const today = new Date(); const cohorts = data.cohorts.map(c => { const wk = new Date(c.week + 'T00:00:00Z'); return `<tr><th>${esc(c.week)}</th><td>${num(c.size)}</td>${[0, 1, 2, 3, 4].map(w => (+wk + w * 7 * 864e5 > +today || !c.ret) ? '<td class="mut">-</td>' : `<td style="background:rgba(0,104,69,${(0.08 + 0.8 * c.ret[w] / c.size).toFixed(2)});color:${c.ret[w] / c.size > .5 ? '#fff' : '#16231d'}">${Math.round(100 * c.ret[w] / c.size)}%</td>`).join('')}</tr>`; }).join('');
  return `<div class="bar"><div>${[7, 30, 90].map(r => `<button class="chip" data-r="${r}" aria-pressed="${r === range}">${r} days</button>`).join('')}</div><span class="mut small">Updated ${new Date(data.generated).toLocaleTimeString()} · <a href="#" id="rf">Refresh</a></span></div>
  <div class="grid">
   <div class="c s3 kpi"><h3>CLOUD ACCOUNTS</h3><div class="v">${num(a.total)}</div><div class="d">+${num(a.new)} in range · ${num(a.active30)} signed in last 30 days</div><span class="src">Exact, from sign-in records</span></div>
   <div class="c s3 kpi"><h3>OPTED-IN INSTALLS</h3><div class="v">${num(i.total)}</div><div class="d">+${num(i.new)} new · ${num(n)} active in range</div><span class="src">Sample, opt-in only</span></div>
   <div class="c s3 kpi"><h3>ACTIVE TODAY · 7 DAYS · 30 DAYS</h3><div class="v">${num(i.dau)} · ${num(i.wau)} · ${num(i.mau)}</div><div class="d">Opted-in installs</div><span class="src">Sample, opt-in only</span></div>
   <div class="c s3 kpi"><h3>ZAKAT SWITCHED ON</h3><div class="v">${zk}</div><div class="d">${num(f.zakat || 0)} of ${num(n)} installs</div><span class="src">Sample, opt-in only</span></div>
   ${cloudView()}
   <div class="c s8"><h3>DAILY ACTIVE INSTALLS (OPTED-IN)</h3>${chart(data.series)}</div>
   <div class="c s4"><h3>STORAGE MODE</h3>${mt ? `<div class="donut"><div class="ring" style="background:conic-gradient(var(--green) 0 ${cloudPct}%,var(--gold) ${cloudPct}% 100%)"></div><div class="leg"><div><i style="background:var(--green)"></i>Cloud sync ${cloudPct}%</div><div><i style="background:var(--gold)"></i>Device only ${100 - cloudPct}%</div></div></div><div class="note">Offline launches: ${data.offline_pct}% of app opens. ${num(data.synced.accounts)} cloud accounts have saved versions, averaging ${data.synced.avg_versions} each.</div>` : '<div class="empty">No data yet</div>'}</div>
   <div class="c s5"><h3>COUNTRY</h3>${bars(share(data.country, 0))}<div class="note">Country only. Groups under 5 installs are combined.</div></div>
   <div class="c s7"><h3>MEDIAN TIME PER ACTIVE DAY, BY SECTION</h3>${secs.length ? bars(secs.map(([k, v]) => [nm(k), 100 * v / smax, mmss(v)]), 'g') : '<div class="empty">Shown once 5 installs have used a section</div>'}</div>
   <div class="c s4"><h3>VERSIONS HELD PER INSTALL</h3>${bars(vb)}<div class="note">Saves in range: ${num(sv.new)} as new, ${num(sv.over)} overwrites (${Math.round(100 * sv.over / svt)}% overwrite).</div></div>
   <div class="c s4"><h3>FEATURE USE (SHARE OF INSTALLS)</h3>${bars(featRows)}</div>
   <div class="c s4"><h3>FIRST-RUN FUNNEL</h3>${bars(funRows, 'g')}</div>
   <div class="c s7"><h3>RETENTION BY FIRST-SEEN WEEK</h3>${cohorts ? `<table class="cohort"><tr><th>Week of</th><th>Installs</th><th>Wk 0</th><th>Wk 1</th><th>Wk 2</th><th>Wk 3</th><th>Wk 4</th></tr>${cohorts}</table>` : '<div class="empty">Cohorts appear once a week has 5 or more new installs</div>'}</div>
   <div class="c s5"><h3>PLATFORM AND APP VERSION</h3>${bars(share(data.platform, 0).map(r => [nm(r[0]), r[1], r[2]]))}<div style="height:8px"></div>${bars(share(data.version, 0).map(r => ['v' + r[0], r[1], r[2]]), 'g')}</div>
   <div class="c s12"><h3>PRIVACY STATUS</h3><div style="display:flex;gap:32px;flex-wrap:wrap"><span>Sync errors reported in range: <b>${num(data.errors)}</b></span><span>Raw rows older than 90 days: <b>${num(data.privacy.raw_older_than_90d)}</b></span><span>Admin dashboard reads, 30 days: <b>${num(data.privacy.admin_reads_30d)}</b></span><span class="mut">No per-person view exists. Groups under 5 are combined.</span></div></div>
  </div>`;
}

async function loadTickets() {
  const r = await sb.rpc('admin_tickets', { p_status: tkStatus === 'all' ? null : tkStatus });
  if (r.error) { tkErr = /does not exist|schema cache/.test(r.error.message) ? 'Support tickets are not set up yet. Run supabase/support.sql in the Supabase SQL editor.' : r.error.message; tk = { counts: {}, rows: [] }; } else { tk = r.data; tkErr = ''; }
  draw();
}
const when = t => new Date(t).toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
const KIND = { question: 'Question', suggestion: 'Suggestion', problem: 'Problem' };
function ticketsView() {
  if (!tk) { loadTickets(); return '<div class="c"><p class="mut">Loading…</p></div>'; }
  const n = tk.counts || {};
  const link = u => /^https:\/\/\S+$/i.test(u || '') ? `<a href="${esc(u)}" target="_blank" rel="noopener noreferrer">Shared link</a>` : '';
  return `<div class="bar"><div>${[['open', 'Open'], ['answered', 'Answered'], ['closed', 'Closed'], ['all', 'All']].map(([k, l]) => `<button class="chip" data-ts="${k}" aria-pressed="${k === tkStatus}">${l}${k !== 'all' ? ' ' + num(n[k]) : ''}</button>`).join('')}</div><span class="mut small"><a href="#" id="tkrf">Refresh</a></span></div>
  ${tkErr ? `<div class="c"><p class="err" style="margin:0">${esc(tkErr)}</p></div>` : ''}
  ${tk.rows.length ? tk.rows.map(t => `<div class="c" style="margin-bottom:12px"><h3>${esc(KIND[t.kind] || t.kind).toUpperCase()} · <span class="pill ${t.status === 'closed' ? 'off' : 'on'}">${esc(t.status)}</span></h3>
    <div><b>${esc(t.subject)}</b></div><div class="mut small">${esc(t.email)} · ${esc(when(t.created_at))}${t.app_version ? ' · app v' + esc(t.app_version) : ''} ${link(t.link)}</div>
    <p style="white-space:pre-wrap">${esc(t.body)}</p>
    ${t.reply ? `<div class="note"><b>Your reply</b> ${t.replied_at ? '· ' + esc(when(t.replied_at)) : ''}<br><span style="white-space:pre-wrap">${esc(t.reply)}</span></div>` : ''}
    <textarea data-rp="${esc(t.id)}" rows="3" maxlength="4000" placeholder="${t.reply ? 'Write a new reply (replaces the one above)' : 'Write a reply. The user reads it inside Worthy.'}" style="width:100%;margin-top:8px;font:inherit"></textarea>
    <div style="margin-top:8px;display:flex;gap:8px;flex-wrap:wrap"><button class="btn" data-send="${esc(t.id)}">Send reply</button><button class="btn ghost" data-sendclose="${esc(t.id)}">Reply and close</button>${t.status !== 'closed' ? `<button class="btn ghost" data-close="${esc(t.id)}">Close</button>` : ''}<button class="btn ghost" data-del="${esc(t.id)}">Delete</button></div></div>`).join('') : '<div class="c"><div class="empty">No tickets here</div></div>'}
  <div class="note">Users see replies inside the app. Ticket text is never combined with vault data, which stays encrypted. Delete tickets once they are no longer needed.</div>`;
}

function flagsView() {
  return `<div class="c"><h3>FEATURE FLAGS</h3><p class="mut" style="margin-top:0">Turning a flag off hides that feature from every user the next time their app opens or refreshes (within about 10 minutes for open apps). Saved data is not touched, and turning the flag on again brings everything back.</p>
  <table><tr><th>Feature</th><th>What it controls</th><th>Key</th><th>Status</th><th>Changed</th><th style="text-align:right">Enabled</th></tr>
  ${flags.map(f => `<tr><td><b>${esc(f.label)}</b></td><td class="mut">${esc(f.description)}</td><td><code>${esc(f.key)}</code></td><td><span class="pill ${f.enabled ? 'on' : 'off'}">${f.enabled ? 'On' : 'Off'}</span></td><td class="mut small">${new Date(f.updated_at).toLocaleDateString()}</td><td style="text-align:right"><button class="sw" role="switch" aria-checked="${f.enabled}" aria-label="${esc(f.label)}" data-k="${esc(f.key)}" ${busy ? 'disabled' : ''}></button></td></tr>`).join('')}</table>
  <div class="note">New features should be added here as a flag first. Inactive Account Manager is off until it is ready to release.</div></div>`;
}

function draw() {
  root.innerHTML = `<header><div class="in"><h1>Worthy admin</h1><div class="who">${esc(user.email)} · superadmin <button id="so">Sign out</button></div></div>
  <div class="tabs" role="tablist"><button role="tab" aria-selected="${tab === 'usage'}" data-t="usage">Usage</button><button role="tab" aria-selected="${tab === 'tickets'}" data-t="tickets">Support${tk?.counts?.open ? ' (' + tk.counts.open + ')' : ''}</button><button role="tab" aria-selected="${tab === 'flags'}" data-t="flags">Feature flags</button><button role="tab" aria-selected="${tab === 'accounts'}" data-t="accounts">Accounts</button></div></header>
  <main>${tab === 'usage' ? usage() : tab === 'tickets' ? ticketsView() : tab === 'accounts' ? accountsView() : flagsView()}</main>`;
  $('#so').onclick = async () => { await sb.auth.signOut(); location.reload(); };
  root.querySelectorAll('.tabs button').forEach(b => b.onclick = () => { tab = b.dataset.t; if (tab === 'accounts' && !acc) { draw(); loadAccounts(); } else draw(); });
  root.querySelectorAll('.chip[data-r]').forEach(b => b.onclick = async () => { range = +b.dataset.r; await load(); });
  root.querySelectorAll('.chip[data-f]').forEach(b => b.onclick = async () => { accFilter = b.dataset.f; acc = null; draw(); await loadAccounts(); });
  root.querySelectorAll('[data-del]').forEach(b => b.onclick = async () => {
    const em = b.dataset.em, t = prompt(`Delete ${em} and all their encrypted data? This cannot be undone.\n\nType the email to confirm:`);
    if (t === null) return;
    const r = await sb.rpc('admin_delete_account', { uid: b.dataset.del, confirm_email: t.trim() });
    if (r.error) alert('Not deleted: ' + r.error.message); else alert('Deleted. ' + GB(r.data.bytes) + ' cleared.');
    acc = null; draw(); await loadAccounts();
  });
  const rf = $('#rf'); if (rf) rf.onclick = async e => { e.preventDefault(); await load(); };
  root.querySelectorAll('[data-ts]').forEach(b => b.onclick = () => { tkStatus = b.dataset.ts; loadTickets(); });
  const tr = $('#tkrf'); if (tr) tr.onclick = e => { e.preventDefault(); loadTickets(); };
  const reply = async (id, close, sendText) => {
    const txt = sendText ? (root.querySelector(`[data-rp="${id}"]`).value || '').trim() : '';
    if (sendText && !txt) return alert('Write a reply first.');
    const r = await sb.rpc('admin_ticket_reply', { p_id: id, p_reply: txt, p_close: close });
    if (r.error) alert('Could not save: ' + r.error.message); else loadTickets();
  };
  root.querySelectorAll('[data-send]').forEach(b => b.onclick = () => reply(b.dataset.send, false, true));
  root.querySelectorAll('[data-sendclose]').forEach(b => b.onclick = () => reply(b.dataset.sendclose, true, true));
  root.querySelectorAll('[data-close]').forEach(b => b.onclick = () => reply(b.dataset.close, true, false));
  root.querySelectorAll('[data-del]').forEach(b => b.onclick = async () => { if (!confirm('Delete this ticket for good?')) return; const r = await sb.rpc('admin_ticket_delete', { p_id: b.dataset.del }); if (r.error) alert('Could not delete: ' + r.error.message); else loadTickets(); });
  root.querySelectorAll('.sw').forEach(b => b.onclick = async () => {
    const k = b.dataset.k, f = flags.find(x => x.key === k), to = !f.enabled;
    if (!confirm(`${to ? 'Turn on' : 'Turn off'} "${f.label}" for all users?` + (to ? '' : '\n\nIt will be hidden from everyone. Their saved data is kept.'))) return;
    busy = k; draw();
    const r = await sb.rpc('admin_set_flag', { k, on_: to }); busy = '';
    if (r.error) alert('Could not change the flag: ' + r.error.message); else flags = r.data;
    draw();
  });
}
boot();
