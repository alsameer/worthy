// Inactive Account Manager screens: the owner's settings (route set-iam) and the contact's read-only view (route inherit).
// Hidden unless the admin feature flag "iam" is on (flags.js, owned by the admin dashboard). app.js forwards "iam*" events here.
import { Cloud } from './sync.js';
import { Vault } from './vault.js';
import { totals, fmt, itemValue } from './calc.js';
import * as I from './iam.js';
import { flag } from './flags.js';

let c = null, st = { loaded: false, cfg: null, contacts: [], err: '', busy: false };
export const visible = () => flag('iam');
const esc = s => String(s ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
const $ = s => document.querySelector(s);
const NOT_READY = 'The Inactive Account Manager is not set up on the server yet.';
const friendly = e => /relation .* does not exist|function .* does not exist|schema cache|PGRST20\d/.test(e?.message || '') ? NOT_READY : (e?.message || 'Something went wrong');

export function init(ctx) {
  c = ctx;
  if (!document.getElementById('iam-css')) { const e = document.createElement('style'); e.id = 'iam-css'; e.textContent = '.inh .mut,.inh small{color:#4b6358!important}.inh input,.inh select{background:#fff;color:#0b2b20;border:1px solid #cfd8d3}.inh input::placeholder{color:#8a9a92}.inh .err{color:#b42318}.inh details summary{cursor:pointer}'; document.head.appendChild(e); }
}
export function reset() { st = { loaded: false, cfg: null, contacts: [], err: '', busy: false }; }
export const summary = () => !st.loaded ? 'Trusted contacts get access if you stop signing in' : st.cfg?.enabled ? 'On · ' + st.contacts.length + (st.contacts.length === 1 ? ' contact' : ' contacts') : 'Off';

let lastBeat = 0;
export function heartbeat(force) {   // owner is active: restart the clock and cancel any notice or access
  if (!Cloud.active || (!force && Date.now() - lastBeat < 3600e3)) return;
  lastBeat = Date.now(); Cloud.rpc('iam_heartbeat').catch(() => { lastBeat = 0; });
}

async function load() {
  try { const r = await Cloud.iamRows(); st = { ...st, loaded: true, cfg: r.cfg, contacts: r.contacts, err: '' }; }
  catch (e) { st = { ...st, loaded: true, err: friendly(e) }; }
  if (c.route() === 'set-iam') c.render();
}

const dur = (k, d) => { const { n, unit } = I.fromDays(d); return `<div class="row" style="gap:8px"><input type="number" min="1" step="any" data-iamn="${k}" value="${n}" style="width:90px" aria-label="${k}"><select data-iamu="${k}" style="width:120px" aria-label="${k} unit"><option value="weeks" ${unit === 'weeks' ? 'selected' : ''}>weeks</option><option value="months" ${unit === 'months' ? 'selected' : ''}>months</option></select></div>`; };
const dDate = d => d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
const STAGE = { off: 'Off', active: 'On. You are active, nothing is pending.', reminded: 'You have been inactive. A reminder is due or sent to you.', noticed: 'Your contacts have been notified. Sign in to stop it.', open: 'Your contacts can now open your data. Sign in to stop it.' };

export function screen() {
  const back = `<div class="topbar"><button class="ib big" data-act="nav" data-k="settings" aria-label="Back">←</button><h1>Inactive Account Manager</h1></div>`;
  if (!visible()) return c.shell(`${back}<div class="card"><p class="mut" style="margin:0">This feature is not available right now.</p></div>`);
  if (!Cloud.active) return c.shell(`${back}<div class="card"><p class="mut" style="margin:0">It needs Google sync, so your contacts can be given access to the synced copy. Sign in with Google first.</p></div>`);
  if (!st.loaded && !st.busy) { st.busy = true; load().finally(() => { st.busy = false; }); }
  if (!st.loaded) return c.shell(`${back}<p class="mut">Loading…</p>`);
  const cfg = st.cfg || { ...I.DEFAULTS, enabled: false, last_active_at: new Date().toISOString() }, on = !!st.cfg?.enabled;
  const tl = I.timeline(cfg), s = I.stage(st.cfg);
  return c.shell(`${back}
  ${st.err ? `<div class="banner"><span class="sp">${esc(st.err)}</span></div>` : ''}
  <div class="card"><p class="mut" style="margin-top:0">If you stop signing in for a long time, you are reminded first. If you still do not return, the people you trust are warned, and only after that can they open your data. Nothing is shared without notice, and signing in at any point cancels it.</p>
  <label class="row" style="gap:8px;margin:8px 0"><input type="checkbox" id="iam-on" style="width:auto;min-height:0" ${on ? 'checked' : ''}> <b>Turn on the Inactive Account Manager</b></label>
  <h3>When should each step happen?</h3>
  <label>1. Remind me after I have been away for</label>${dur('remind_days', cfg.remind_days)}
  <label>2. Then notify my contacts (copying me) after a further</label>${dur('notice_days', cfg.notice_days)}
  <label>3. Then let my contacts open my data after a further</label>${dur('access_days', cfg.access_days)}
  <p class="mut">Each period can be 2 weeks to 24 months. With these settings, if you never sign in again: reminder on <b>${dDate(tl.remind)}</b>, contacts notified on <b>${dDate(tl.notice)}</b>, access opens on <b>${dDate(tl.access)}</b>.</p>
  <div class="err" id="err"></div><button class="btn" data-act="iamsave">Save settings</button>
  ${st.cfg ? `<p class="mut">Status: ${esc(STAGE[s])}${st.cfg.contact_opened_at ? ' A contact opened your data on ' + dDate(new Date(st.cfg.contact_opened_at)) + '.' : ''}</p>` : ''}</div>
  <div class="card"><div class="row"><h3 class="sp" style="margin:0">Trusted contacts</h3><button class="btn" data-act="iamaddc" ${st.contacts.length >= 5 ? 'disabled' : ''}>+ Add contact</button></div>
  <p class="mut">Up to 5. Each gets full access to your synced data once step 3 is reached: net worth versions, insurance and important logins. Each contact needs their own access code, which you give them in person. Contact access is free for 1 year from the day it opens, so they have time to collect what is needed. After that, your account must be renewed to keep it open.</p>
  ${st.contacts.length ? st.contacts.map(k => `<div class="row" style="padding:10px 0;border-top:1px solid var(--line)"><span class="sp"><b>${esc(k.name)}</b>${k.relation ? ' <span class="mut">· ' + esc(k.relation) + '</span>' : ''}<br><small class="mut">${esc(k.email)}</small></span><button class="btn ghost" data-act="iamdelc" data-id="${esc(k.id)}" aria-label="Remove ${esc(k.name)}">Remove</button></div>`).join('') : '<p class="mut">No contacts yet. Add at least one before turning this on.</p>'}</div>
  <div class="card"><h3>How your privacy is kept</h3><p class="mut" style="margin:0">Your data stays encrypted. Worthy cannot read it, and cannot open it for anyone alone. A contact needs two things: a key that Worthy releases only after the notice period, and the access code that only you and they know. If a contact loses their code, remove them and add them again to make a new one. We store each contact's name and email so we can write to them.</p></div>`);
}

function addForm() {
  return `<div class="grab"></div><div class="row"><h2 class="sp">Add a trusted contact</h2><button class="btn ghost" data-act="closesheet" aria-label="Close">✕</button></div>
  <label>Name</label><input id="iam-name" autocomplete="off" maxlength="80"><label>Their Google email address</label><input id="iam-email" type="email" inputmode="email" autocapitalize="off" autocomplete="off" placeholder="They sign in with this to open your data">
  <label>Relation (optional)</label><input id="iam-rel" list="iam-rels" maxlength="40" autocomplete="off"><datalist id="iam-rels"><option>Spouse</option><option>Son</option><option>Daughter</option><option>Parent</option><option>Sibling</option><option>Friend</option><option>Lawyer</option><option>Chartered accountant</option></datalist>
  <div class="err" id="err"></div><div class="stickyact"><span class="sp"></span><button class="btn" data-act="iamsavec">Add and create access code</button></div>`;
}
const codeSheet = (name, code) => `<div class="grab"></div><h2>Give ${esc(name)} this access code</h2><p class="mut">Tell them in person or by phone, or write it on paper. Do not email it. Worthy does not keep it and cannot show it again.</p><div class="rk">${esc(code)}</div>
  <button class="btn sec block" data-act="iamcopy" data-k="${esc(code)}">Copy code</button><button class="btn block" style="margin-top:8px" data-act="closesheet">I have noted it</button>`;

export async function click(a, el) {
  switch (a) {
    case 'iamsave': {
      const get = k => I.toDays($(`[data-iamn=${k}]`).value, $(`[data-iamu=${k}]`).value);
      const v = { remind_days: get('remind_days'), notice_days: get('notice_days'), access_days: get('access_days') }, on = $('#iam-on').checked;
      const err = I.validate(v); if (err) { $('#err').textContent = err; return true; }
      if (on && !st.contacts.length) { $('#err').textContent = 'Add at least one trusted contact first.'; return true; }
      el.disabled = true; try { await Cloud.rpc('iam_save', { p_enabled: on, p_remind: v.remind_days, p_notice: v.notice_days, p_access: v.access_days }); await load(); c.toast('Saved'); }
      catch (e) { $('#err').textContent = friendly(e); el.disabled = false; } return true;
    }
    case 'iamaddc': c.sheet(addForm()); return true;
    case 'iamsavec': {
      const name = $('#iam-name').value.trim(), email = $('#iam-email').value.trim(), rel = $('#iam-rel').value.trim();
      if (!name) { $('#err').textContent = 'Enter their name.'; return true; } if (!I.EMAIL_RE.test(email)) { $('#err').textContent = 'Enter a valid email address.'; return true; }
      el.disabled = true; el.textContent = 'Encrypting…';
      try {
        if (!st.cfg) await Cloud.rpc('iam_save', { p_enabled: false, ...Object.fromEntries(Object.entries(I.DEFAULTS).map(([k, v]) => ['p_' + k.replace('_days', ''), v])) });
        const rk = Vault.newReleaseKey(), code = Vault.newAccessCode(), sealed = await Vault.sealKeyFor(rk, code);
        await Cloud.rpc('iam_add_contact', { p_name: name, p_email: email, p_relation: rel, p_sealed: sealed, p_release_key: rk });
        await load(); c.sheet(codeSheet(name, code));
      } catch (e) { $('#err').textContent = /duplicate key/.test(e.message) ? 'That person is already added.' : friendly(e); el.disabled = false; el.textContent = 'Add and create access code'; }
      return true;
    }
    case 'iamdelc': if (confirm('Remove this contact? Their access code stops working.')) { try { await Cloud.rpc('iam_remove_contact', { p_id: el.dataset.id }); await load(); } catch (e) { c.toast(friendly(e)); } } return true;
    case 'iamcopy': navigator.clipboard?.writeText(el.dataset.k); c.toast('Code copied'); return true;
  }
  return false;
}

/* ---------------- Contact side: route "inherit" ---------------- */
let H = { phase: 'start', grants: [], err: '', view: null };
export const inheritReset = () => { H = { phase: 'start', grants: [], err: '', view: null }; };
const wrapPage = (head, body, light) => `<div class="full wide" style="align-items:flex-start;overflow:auto"><div style="max-width:860px;width:100%;margin:auto">${head}${light ? `<div class="inh" style="background:#F4F6F5;color:#0b2b20;border-radius:14px;padding:18px;margin-top:12px">${body}</div>` : body}</div></div>`;
export async function inheritLoad() {
  H.phase = 'loading'; try { H.grants = await Cloud.rpc('iam_contact_grants') || []; H.phase = 'list'; } catch (e) { H.err = friendly(e); H.phase = 'list'; }
}
export function inheritScreen(logo) {
  const head = `<div class="brandrow lockup">${logo}</div><h1>Open shared records</h1>`;
  if (!Cloud.user) return wrapPage(head, `<p class="mut">Someone you know chose to let you open their Worthy records if they stopped using it. Sign in with the Google account they named. You will also need the access code they gave you.</p><button class="pill white" data-act="iamsignin"><span class="g">G</span>Continue with Google</button>`);
  if (H.phase === 'loading' || H.phase === 'start') return wrapPage(head, `<p class="mut">Checking…</p>`);
  if (H.view) return wrapPage(head, viewHtml(), true);
  const rows = H.grants.map(g => `<div class="card" style="margin:12px 0"><b>${esc(g.owner_email)}</b><p class="mut">Enter the access code ${esc(g.owner_email)} gave you.</p>${g.access_until ? `<p class="mut">Access is free until ${dDate(new Date(g.access_until))}. After that the account must be renewed.</p>` : ''}<input data-iamcode="${esc(g.contact_id)}" placeholder="XXXX-XXXX-XXXX-XXXX" autocomplete="off" autocapitalize="characters"><div class="err" id="err-${esc(g.contact_id)}"></div><button class="btn gold" data-act="iamopen" data-id="${esc(g.contact_id)}">Open records</button></div>`).join('');
  return wrapPage(head, `<p class="mut">Signed in as ${esc(Cloud.user.email)}.</p>${H.err ? `<div class="err">${esc(H.err)}</div>` : ''}
  ${rows || `<div class="card"><p class="mut" style="margin:0">No records are open to this account right now. Access opens only after the owner has been inactive for the full period they chose, and after you have been sent a notice.</p></div>`}
  <button class="btn sec" style="margin-top:12px" data-act="iamout">Sign out</button>`, true);
}
function viewHtml() {
  const { owner, versions, meta, ver } = H.view, v = versions.find(x => x.id === ver) || versions[0], o = { fmtStyle: meta?.settings?.fmt };
  const pick = `<select data-iamver aria-label="Version">${versions.map(x => `<option value="${esc(x.id)}" ${x === v ? 'selected' : ''}>${esc(x.name)} · ${esc(x.asOf)} · ${fmt(totals(x.items, x.rates, { showPersonal: true }).net, o)}</option>`).join('')}</select>`;
  const t = v ? totals(v.items, v.rates, { showPersonal: true }) : null;
  const line = it => `<tr><td>${esc(it.cat)}${it.sub ? ' · ' + esc(it.sub) : ''}</td><td>${esc(it.name || '')}${it.owner && it.owner !== 'Self' ? ' <small class="mut">(' + esc(it.owner) + ')</small>' : ''}</td><td style="text-align:right">${fmt(itemValue(it, v.rates), o)}</td></tr>`;
  const tbl = k => { const its = v.items.filter(i => i.kind === k); return its.length ? `<h3>${k === 'asset' ? 'Assets' : 'Liabilities'}</h3><table style="width:100%;border-collapse:collapse"><tbody>${its.map(line).join('')}</tbody></table>` : ''; };
  const pol = meta?.insurance?.policies || [], lg = meta?.logins || [];
  const lgs = lg.map(l => `<details class="card" style="margin:8px 0"><summary><b>${esc(l.name)}</b> <span class="mut">${esc(l.type || '')}</span></summary><dl style="display:grid;grid-template-columns:140px 1fr;gap:4px 10px">${[['Username', l.username], ['Password', l.password], ['Customer ID', l.custId], ['Transaction PIN', l.txnPass], ['Mobile', l.mobile], ['Email', l.email], ['Nominee', l.nominee], ['Remarks', l.remarks]].filter(x => x[1]).map(x => `<dt class="mut">${x[0]}</dt><dd style="margin:0;overflow-wrap:anywhere">${esc(x[1])}</dd>`).join('')}</dl></details>`).join('');
  const pls = pol.map(p => `<div class="card" style="margin:8px 0"><b>${esc(p.name)}</b> <span class="mut">${esc(p.insurer || '')} ${p.policyNo ? '· ' + esc(p.policyNo) : ''}</span>${p.sum ? `<div>Sum assured ${fmt(p.sum, o)}</div>` : ''}${(p.nominees || []).length ? `<div class="mut">Nominees: ${p.nominees.map(n => esc(n.name)).join(', ')}</div>` : ''}${p.helpline ? `<div class="mut">Claim helpline: ${esc(p.helpline)}</div>` : ''}${p.docUrl ? `<div><a href="${/^https?:\/\//.test(p.docUrl) ? esc(p.docUrl) : '#'}" target="_blank" rel="noopener noreferrer">Policy document</a></div>` : ''}</div>`).join('');
  return `<p class="mut">These are the records of <b>${esc(owner)}</b>, opened with your access code. They are shown here only; nothing is changed or saved.${H.view.until ? ' Access is free until ' + dDate(new Date(H.view.until)) + '; after that the account must be renewed.' : ''}</p>
  ${versions.length ? `${pick}<div class="card" style="margin:12px 0"><span class="mut">Net worth</span><div style="font-size:28px;font-weight:700">${fmt(t.net, o)}</div><span class="mut">Assets ${fmt(t.assets, o)} · Liabilities ${fmt(t.liabilities, o)}</span></div>${tbl('asset')}${tbl('liability')}` : '<div class="card"><p class="mut" style="margin:0">No net worth versions were saved.</p></div>'}
  ${pol.length ? `<h3>Insurance and benefits</h3>${pls}` : ''}${lg.length ? `<h3>Important logins</h3>${lgs}` : ''}${(H.view.loans || []).length ? `<h3>Loans with friends and family</h3><p class="mut" style="margin-top:0">Money ${esc(owner)} lent or borrowed, as recorded by them.</p><table style="width:100%;border-collapse:collapse"><tbody>${H.view.loans.map(l => `<tr><td>${l.role === 'lender' ? 'Lent to' : 'Borrowed from'} ${esc(l.other)}<br><small class="mut">${esc(l.start_date)} · ${esc(l.status === 'open' ? (l.disputed ? 'disputed' : 'open') : l.status)}</small></td><td style="text-align:right">${esc(l.currency)} ${Number(l.balance).toLocaleString('en-IN')}<br><small class="mut">of ${Number(l.amount).toLocaleString('en-IN')}</small></td></tr>`).join('')}</tbody></table>` : ''}
  <div class="row" style="margin-top:16px;gap:8px"><button class="btn sec" data-act="iamdl">Download everything (JSON)</button><button class="btn sec" data-act="iamclose">Close</button></div>`;
}
export async function inheritClick(a, el) {
  switch (a) {
    case 'iamsignin': sessionStorage.setItem('worthy-after', 'inherit'); el.disabled = true; await Cloud.signIn(); return true;
    case 'iamout': await Cloud.signOut(); inheritReset(); c.render(); return true;
    case 'iamclose': H.view = null; c.render(); return true;
    case 'iamdl': { const d = H.view.raw; const aEl = document.createElement('a'); aEl.href = URL.createObjectURL(new Blob([JSON.stringify(d, null, 1)], { type: 'application/json' })); aEl.download = 'worthy-shared-records.json'; aEl.click(); return true; }
    case 'iamopen': {
      const id = el.dataset.id, g = H.grants.find(x => x.contact_id === id), code = document.querySelector(`[data-iamcode="${CSS.escape(id)}"]`).value, err = document.getElementById('err-' + id);
      if (!code.trim()) { err.textContent = 'Enter the access code.'; return true; }
      el.disabled = true; el.textContent = 'Opening…';
      try {
        const open = await Vault.openInherited(g.sealed, g.release_key, code).catch(() => { throw new Error('That code is not right.'); });
        const rows = await Cloud.rpc('iam_contact_data', { p_contact: id }), versions = [], raw = { owner: g.owner_email, versions: [], meta: null }; let meta = null;
        const loans = await Cloud.rpc('iam_contact_loans', { p_contact: id }).catch(() => []); raw.loans = loans;
        for (const r of rows) { const o = await open(r.blob); if (r.id === '_meta') { meta = o; raw.meta = o; } else { versions.push(o); raw.versions.push(o); } }
        versions.sort((x, y) => (y.asOf || '').localeCompare(x.asOf || '') || (y.capturedAt || '').localeCompare(x.capturedAt || ''));
        H.view = { owner: g.owner_email, until: g.access_until, versions: versions.filter(v => v.status === 'saved'), meta, raw, loans, ver: null }; c.render();
      } catch (e) { err.textContent = e.message || 'Could not open.'; el.disabled = false; el.textContent = 'Open records'; }
      return true;
    }
  }
  return false;
}
export function inheritChange(t) { if (t.dataset.iamver != null) { H.view.ver = t.value; c.render(); return true; } return false; }
