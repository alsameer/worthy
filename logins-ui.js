// Important logins: a small encrypted address book of the user's key financial accounts (bank, insurance, demat, EPFO...).
// Lives in S.logins, outside every version, so it never touches net worth or Zakat. It is encrypted with the rest of the vault
// (device password or sync passphrase) and travels with the settings blob when Google sync is on. app.js passes a small context
// and forwards "lg*" events here, the same way it does for zakat-ui.js.
import { OWNERS } from './catalog.js';

let c = null, F = null, q = '', typeF = 'All';
const shown = new Set(), timers = {};
const esc = s => String(s ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
export const TYPES = ['Bank', 'Insurance', 'Stocks and demat', 'Mutual funds', 'Retirement and pension', 'Tax and government', 'Loans and cards', 'Crypto', 'Email and identity', 'Other'];
export const TWOFA = ['None', 'SMS OTP', 'Email OTP', 'Authenticator app', 'Hardware key', 'Bank app approval', 'Other'];
const list = () => (c.S().logins ||= []);
export const count = () => c?.S()?.logins?.length || 0;
export function init(ctx) {
  c = ctx;
  if (!document.getElementById('lg-css')) {
    const s = document.createElement('style'); s.id = 'lg-css';
    s.textContent = `.lgc{display:flex;flex-direction:column;gap:10px}.lgc h3{margin:0;overflow-wrap:anywhere}.lgf{display:flex;align-items:center;gap:8px;min-height:36px}.lgf small{color:var(--mut);font-size:12px;flex:0 0 74px}.lgf code{flex:1;min-width:0;font:600 14px ui-monospace,Menlo,monospace;overflow-wrap:anywhere}.lgf .btn{min-height:36px;padding:0 12px;font-size:13px}
.lgc details summary{cursor:pointer;color:var(--gt);font-weight:600;font-size:13px;min-height:36px;display:flex;align-items:center}.lgc dl{display:grid;grid-template-columns:110px 1fr;gap:6px 10px;margin:4px 0 0;font-size:13px}.lgc dt{color:var(--mut)}.lgc dd{margin:0;overflow-wrap:anywhere}
.lgrem{font-size:13px;color:var(--mut);white-space:pre-wrap;overflow-wrap:anywhere}.lgg{display:grid;gap:14px}@media(min-width:900px){.lgg{grid-template-columns:1fr 1fr;align-items:start}}.lgw{font-size:12px;color:var(--warntx)}`;
    document.head.appendChild(s);
  }
  document.addEventListener('input', e => { if (e.target.dataset?.lgq !== undefined) { q = e.target.value; const el = document.getElementById('lglist'); if (el) el.innerHTML = cards(); } });
  document.addEventListener('visibilitychange', () => { if (document.hidden && shown.size) { shown.clear(); if (c.route() === 'logins') c.render(); } });
}
export function reset() { shown.clear(); Object.values(timers).forEach(clearTimeout); F = null; }
const safeUrl = u => { try { const x = new URL(/^[a-z]+:\/\//i.test(u) ? u : 'https://' + u); return /^https?:$/.test(x.protocol) ? x.href : ''; } catch { return ''; } };
const ageDays = d => d ? Math.floor((Date.now() - new Date(d + 'T00:00:00')) / 864e5) : null;
const nm = o => (o.name || '').toLowerCase();

function card(l) {
  const open = safeUrl(l.url), pw = shown.has(l.id), age = ageDays(l.pwChanged);
  const more = [['Customer / account ID', l.custId], ['Transaction password / PIN', l.txnPass && (pw ? l.txnPass : '••••••••')], ['Registered mobile', l.mobile], ['Registered email', l.email], ['2-step verification', l.twofa && l.twofa !== 'None' ? l.twofa : l.twofa], ['Nominee on account', l.nominee], ['Password changed', l.pwChanged]].filter(([, v]) => v);
  return `<section class="card lgc"><div class="row"><h3 class="sp">${esc(l.name)}</h3><button class="btn ghost" data-act="lgedit" data-id="${l.id}" aria-label="Edit ${esc(l.name)}">Edit</button></div>
  <div class="row" style="flex-wrap:wrap;gap:6px"><span class="chip">${esc(l.type)}</span>${l.owner && l.owner !== 'Self' ? `<span class="chip">${esc(l.owner)}</span>` : ''}${age !== null && age > 365 ? '<span class="chip warn">Password 1y+ old</span>' : ''}${open ? `<a class="chip" href="${esc(open)}" target="_blank" rel="noopener noreferrer">Open site ↗</a>` : ''}</div>
  ${l.username ? `<div class="lgf"><small>Username</small><code>${esc(l.username)}</code><button class="btn sec" data-act="lgcopy" data-id="${l.id}" data-k="username" aria-label="Copy username">Copy</button></div>` : ''}
  ${l.password ? `<div class="lgf"><small>Password</small><code>${pw ? esc(l.password) : '••••••••••'}</code><button class="btn sec" data-act="lgshow" data-id="${l.id}" aria-pressed="${pw}">${pw ? 'Hide' : 'Show'}</button><button class="btn sec" data-act="lgcopy" data-id="${l.id}" data-k="password" aria-label="Copy password">Copy</button></div>` : ''}
  ${l.remarks ? `<div class="lgrem">${esc(l.remarks)}</div>` : ''}
  ${more.length ? `<details><summary>More details</summary><dl>${more.map(([k, v]) => `<dt>${k}</dt><dd>${esc(v)}</dd>`).join('')}</dl></details>` : ''}</section>`;
}
function cards() {
  const t = q.trim().toLowerCase();
  const rows = list().filter(l => (typeF === 'All' || l.type === typeF) && (!t || [l.name, l.type, l.username, l.custId, l.remarks, l.owner].some(v => String(v || '').toLowerCase().includes(t))));
  if (!list().length) return `<div class="card"><h3>No logins saved yet</h3><p class="mut">Add the accounts your family would need to find if something happened to you: banks, insurance, demat, EPFO, tax portal, email.</p><button class="btn" data-act="lgadd">+ Add a login</button></div>`;
  if (!rows.length) return `<p class="mut">Nothing matches. Try another word or clear the filter.</p>`;
  return `<div class="lgg">${rows.sort((a, b) => nm(a).localeCompare(nm(b))).map(card).join('')}</div>`;
}
export function screen() {
  const types = ['All', ...[...TYPES, ...new Set(list().map(l => l.type).filter(t => t && !TYPES.includes(t)))].filter(t => list().some(l => l.type === t))];
  return c.shell(`<div class="topbar"><button class="ib big" data-act="nav" data-k="settings" aria-label="Back">←</button><h1 class="sp">Important logins</h1><button class="btn" data-act="lgadd">+ Add</button></div>
  <p class="mut" style="margin:0">Encrypted with the rest of your data and kept out of net worth and Zakat. Passwords stay hidden until you tap Show.</p>
  ${list().length ? `<input type="search" data-lgq placeholder="Search name, username, remarks" value="${esc(q)}" aria-label="Search logins">${types.length > 2 ? `<div class="chips">${types.map(t => `<button class="oc ${typeF === t ? 'on' : ''}" data-act="lgtype" data-k="${esc(t)}">${esc(t)}</button>`).join('')}</div>` : ''}` : ''}
  <div id="lglist">${cards()}</div>`);
}

function form() {
  const v = k => esc(F[k] ?? ''), sel = (k, arr) => { const a = F[k] && !arr.includes(F[k]) ? [...arr, F[k]] : arr; return `<select data-lg="${k}">${a.map(o => `<option ${F[k] === o ? 'selected' : ''}>${esc(o)}</option>`).join('')}${k === 'type' || k === 'twofa' ? '<option value="__new">＋ Add new…</option>' : ''}</select>`; };
  return `<div class="grab"></div><div class="row"><h2 class="sp">${F.id ? 'Edit login' : 'Add login'}</h2><button class="btn ghost" data-act="closesheet" aria-label="Close">✕</button></div>
  <label>Institution or site name</label><input data-lg="name" value="${v('name')}" placeholder="e.g. HDFC Bank, LIC, Zerodha" autocomplete="off">
  <label>Type</label>${sel('type', TYPES)}
  <label>Website (URL)</label><input data-lg="url" value="${v('url')}" inputmode="url" placeholder="https://" autocomplete="off" autocapitalize="off">
  <label>Username / login ID</label><input data-lg="username" value="${v('username')}" autocomplete="off" autocapitalize="off">
  <label>Password</label><div class="row"><input class="sp" data-lg="password" id="lgpw" type="password" value="${v('password')}" autocomplete="off"><button class="btn sec" data-act="lgtog">Show</button><button class="btn sec" data-act="lggen" title="Generate a strong password">Generate</button></div>
  <label>Owner</label>${sel('owner', OWNERS)}
  <label>Remarks</label><textarea data-lg="remarks" rows="3" placeholder="Conditions, who has access, what to do first, anything your family should know" style="width:100%">${esc(F.remarks || '')}</textarea>
  <details ${F.id && (F.custId || F.mobile || F.email || F.nominee || F.txnPass || F.pwChanged || (F.twofa && F.twofa !== 'None')) ? 'open' : ''} style="margin-top:12px"><summary style="cursor:pointer;font-weight:600;color:var(--gt);min-height:36px;display:flex;align-items:center">More details (optional)</summary>
  <label>Customer ID / account, folio or policy number</label><input data-lg="custId" value="${v('custId')}" autocomplete="off">
  <label>Transaction password or PIN</label><input data-lg="txnPass" type="password" value="${v('txnPass')}" autocomplete="off">
  <label>Registered mobile</label><input data-lg="mobile" value="${v('mobile')}" inputmode="tel" autocomplete="off">
  <label>Registered email</label><input data-lg="email" value="${v('email')}" inputmode="email" autocomplete="off" autocapitalize="off">
  <label>2-step verification</label>${sel('twofa', TWOFA)}
  <label>Nominee on this account</label><input data-lg="nominee" value="${v('nominee')}" autocomplete="off">
  <label>Password last changed</label><input data-lg="pwChanged" type="date" value="${v('pwChanged')}"></details>
  <div class="err" id="err"></div>
  <div class="stickyact">${F.id ? '<button class="btn warn" data-act="lgdel">Delete</button>' : ''}<span class="sp"></span><button class="btn" data-act="lgsave">Save</button></div>`;
}
const blank = () => ({ type: 'Bank', owner: 'Self', twofa: 'None' });
function genPw() { const a = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#$%&*?', r = crypto.getRandomValues(new Uint32Array(16)); return Array.from(r, x => a[x % a.length]).join(''); }
function clip(text) { navigator.clipboard?.writeText(text); clearTimeout(clip.t); clip.t = setTimeout(() => navigator.clipboard?.writeText('').catch(() => {}), 30000); }

export async function click(a, el) {
  const id = el.dataset.id;
  switch (a) {
    case 'lgadd': F = blank(); c.sheet(form()); return true;
    case 'lgedit': F = { ...blank(), ...list().find(l => l.id === id) }; c.sheet(form()); return true;
    case 'lgtype': typeF = el.dataset.k; c.render(); return true;
    case 'lgshow': if (shown.has(id)) { shown.delete(id); clearTimeout(timers[id]); } else { shown.add(id); timers[id] = setTimeout(() => { shown.delete(id); if (c.route() === 'logins') c.render(); }, 15000); } c.render(); return true;
    case 'lgcopy': { const l = list().find(x => x.id === id); if (!l) return true; clip(l[el.dataset.k] || ''); c.toast(el.dataset.k === 'password' ? 'Password copied. Clipboard clears in 30 seconds.' : 'Username copied'); return true; }
    case 'lgtog': { const i = document.getElementById('lgpw'); i.type = i.type === 'password' ? 'text' : 'password'; el.textContent = i.type === 'password' ? 'Show' : 'Hide'; return true; }
    case 'lggen': { const i = document.getElementById('lgpw'); i.value = genPw(); i.type = 'text'; document.querySelector('[data-act=lgtog]').textContent = 'Hide'; return true; }
    case 'lgsave': {
      const o = { ...F }; document.querySelectorAll('#sheet [data-lg]').forEach(i => o[i.dataset.lg] = i.value.trim());
      if (!o.name) { document.getElementById('err').textContent = 'Give it a name, for example the bank or company.'; return true; }
      if (o.url && !safeUrl(o.url)) { document.getElementById('err').textContent = 'The website should be a normal web address, like https://example.com.'; return true; }
      o.type ||= 'Other'; o.twofa ||= 'None'; o.updated = c.today(); o.id ||= c.uid();
      const i = list().findIndex(l => l.id === o.id); if (i >= 0) list()[i] = o; else list().push(o);
      await c.persist(); F = null; c.sheet(''); c.render(); c.toast('Saved'); return true;
    }
    case 'lgdel': {
      const l = list().find(x => x.id === F?.id); if (!l || !confirm('Delete the login for "' + l.name + '"? This cannot be undone.')) return true;
      c.S().logins = list().filter(x => x.id !== l.id); await c.persist(); F = null; c.sheet(''); c.render(); return true;
    }
  }
  return false;
}
