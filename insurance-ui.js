// Insurance & Benefits screens. Policies live in S.insurance and are never part of net worth, versions or Zakat.
import { toMinor } from './calc.js';
import { TYPES, BUNDLE_SOURCES, FREQ, type, defaultChecklist, totals, reminders, dueText, isExpired, daysUntil, nextDueAfter, parseNominees, nomineesText, nomineeWarning, shareSummary, annualPremium } from './insurance.js';

let c = null;
let F = null;                       // draft of the policy being added or edited
const esc = s => String(s ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
const store = () => (c.S().insurance ||= { policies: [] });
const list = () => store().policies;
const pol = id => list().find(p => p.id === id);
const m = (x, compact) => c.money(x, compact);
const closeBtn = '<button class="btn ghost" data-act="closesheet" aria-label="Close">✕</button>';
const safeUrl = u => { u = String(u || '').trim(); if (!u) return ''; if (!/^[a-z][a-z0-9+.-]*:/i.test(u)) u = 'https://' + u; try { const x = new URL(u); return /^https?:$/.test(x.protocol) ? x.href : ''; } catch { return ''; } };
const dt = iso => iso ? new Date(iso + 'T00:00:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '';

export function init(ctx) { c = ctx; }
export function setDefaults(S) { S.insurance ||= { policies: [] }; }
export function reset() { F = null; }

/* Home screen nudge: one line when something needs attention. */
export function homeBanner() {
  const r = c?.S() ? reminders(list(), c.today()) : []; if (!r.length) return '';
  const first = r[0];
  return `<a href="#" class="banner" data-act="nav" data-k="ins"><span class="sp"><b>Insurance:</b> ${esc(dueText(first.days, first.kind))} for ${esc(first.p.name)}${r.length > 1 ? ` and ${r.length - 1} more` : ''}.</span><b>View</b></a>`;
}

/* ---------- main screen ---------- */
export function screen() {
  const ps = list(), t = c.today(), T = totals(ps, t), rem = reminders(ps, t);
  const add = '<button class="btn" data-act="iadd">+ Add</button>';
  if (!ps.length) return c.shell(`<div class="topbar"><h1>Insurance</h1><span class="sp"></span></div>
  <div class="card" style="text-align:center;padding:28px"><h2>Keep your cover on record</h2><p class="mut">Life and health policies with death cover, and the cover that comes free with bank accounts, cards and loans. Your family can then find it all when it matters.</p>
  <button class="btn" data-act="iadd">Add a policy</button><p class="mut" style="margin:14px 0 0;font-size:13px">Kept apart from your net worth and Zakat. Nothing here changes those numbers.</p></div>`);
  const groups = TYPES.map(ty => [ty, ps.filter(p => p.type === ty.id)]).filter(([, a]) => a.length);
  return c.shell(`<div class="topbar"><h1>Insurance</h1><span class="sp"></span>${add}</div>
  <section class="hero"><span class="lbl">Total cover on record</span><div class="big num">${m(T.cover, 1)}</div><span class="exact num">${m(T.cover)}</span>
    <div class="pillrow"><span class="dl">${T.count} active ${T.count === 1 ? 'policy' : 'policies'}</span>${T.annual ? `<span class="dl">${m(T.annual, 1)} premiums a year</span>` : ''}${T.expired ? `<span class="dl dn">${T.expired} ended</span>` : ''}</div></section>
  <p class="mut" style="margin:0">Not counted in net worth, versions or Zakat. This is a record, not an asset.</p>
  ${rem.map(r => `<div class="banner" data-act="iopen" data-id="${r.p.id}" style="cursor:pointer"><span class="sp"><b>${esc(dueText(r.days, r.kind))}</b>: ${esc(r.p.name)} · ${esc(dt(r.date))}</span>${r.kind === 'premium' ? `<button class="btn gold" data-act="ipaid" data-id="${r.p.id}">Paid</button>` : '<b>View</b>'}</div>`).join('')}
  <section class="card"><div class="row"><span class="sp"><h3>Share with nominees</h3><span class="mut">${T.shared} of ${ps.length} tagged to share. Tagged policies, nominees and claim steps go to your nominee when the Inactive Account Manager is on (coming soon).</span></span><button class="btn sec" data-act="icopy" ${T.shared ? '' : 'disabled'}>Copy summary</button></div></section>
  ${groups.map(([ty, a]) => `<h2 class="sec a">${esc(ty.name)} · ${m(a.filter(p => !isExpired(p, t)).reduce((s, p) => s + (p.sum || 0), 0), 1)}</h2><section class="card" style="padding:4px 14px">${a.map(p => row(p, t)).join('')}</section>`).join('')}`);
}
function row(p, t) {
  const ex = isExpired(p, t), d = daysUntil(p.nextDue, t), warn = !ex && p.freq !== 'none' && p.freq !== 'single' && d != null && d <= 30;
  const sub = [p.insurer, p.type === 'bundled' ? [p.source, p.linked].filter(Boolean).join(' ') : '', p.insured ? 'for ' + p.insured : ''].filter(Boolean).join(' · ');
  return `<div class="li" data-act="iopen" data-id="${p.id}" role="button" tabindex="0"><span class="sp"><b>${esc(p.name)}</b><div class="mut">${esc(sub || type(p.type).name)}</div>${p.nextDue && !ex && p.freq !== 'none' && p.freq !== 'single' ? `<div class="${warn ? 'l' : 'mut'}" style="font-size:12px">Premium ${esc(dt(p.nextDue))}</div>` : ''}</span>
    <span style="text-align:right"><span class="num"><b>${m(p.sum || 0, 1)}</b></span><div>${ex ? '<span class="chip warn">Ended</span>' : p.share ? '<span class="chip">Shared</span>' : ''}</div></span></div>`;
}

/* ---------- detail ---------- */
function detail(p) {
  const t = c.today(), ex = isExpired(p, t), line = (k, v) => v ? `<div class="row" style="align-items:flex-start;padding:7px 0;border-top:1px solid var(--line2)"><span class="mut" style="flex:0 0 40%">${k}</span><span class="sp" style="text-align:right;white-space:pre-wrap;overflow-wrap:anywhere">${esc(v)}</span></div>` : '';
  const ns = (p.nominees || []).map(n => `${n.name}${n.relation ? ' (' + n.relation + ')' : ''}${n.pct != null ? ' · ' + n.pct + '%' : ''}`).join('\n');
  const steps = (p.checklist || []).map((s, i) => `<label style="display:flex;gap:10px;align-items:flex-start;margin:8px 0"><input type="checkbox" style="width:20px;height:20px;flex:0 0 auto;margin-top:1px" data-istep="${i}" data-id="${p.id}" ${s.done ? 'checked' : ''}><span>${esc(s.t)}</span></label>`).join('');
  return `<div class="row"><h2 class="sp">${esc(p.name)}</h2>${closeBtn}</div>
  <div class="row" style="margin:2px 0 8px"><span class="chip">${esc(type(p.type).name)}</span>${ex ? '<span class="chip warn">Ended</span>' : ''}${p.share ? '<span class="chip">Shared with nominees</span>' : ''}</div>
  <div class="num" style="font:700 28px/1.2 Poppins">${m(p.sum || 0)}</div><div class="mut">Sum assured</div>
  ${line('Insurer', p.insurer)}${line('Policy number', p.policyNo)}${line('Insured person', p.insured)}${p.type === 'bundled' ? line('Comes with', [p.source, p.linked].filter(Boolean).join(' · ')) + line('Conditions to stay covered', p.conditions) : ''}${line('Nominees', ns)}
  ${line('Premium', p.freq === 'none' ? 'None' : p.premium ? m(p.premium) + ' · ' + (FREQ.find(f => f[0] === p.freq)?.[1] || '') : '')}${line('Next premium due', p.freq !== 'none' && p.freq !== 'single' ? dt(p.nextDue) : '')}${line('Maturity or expiry', dt(p.expiry))}${line('Claim helpline', p.helpline)}${p.docUrl ? `<div class="row" style="padding:7px 0;border-top:1px solid var(--line2)"><span class="mut" style="flex:0 0 40%">Policy document</span><a class="sp" style="text-align:right;color:var(--gt);font-weight:600" href="${esc(p.docUrl)}" target="_blank" rel="noopener noreferrer">Open link ↗</a></div>` : ''}${line('Other place kept', p.docLocation)}${line('Notes', p.notes)}
  ${steps ? `<h3 style="margin:16px 0 0">How to claim</h3><p class="mut" style="margin:2px 0 0">Tick steps as you prepare them. Your nominee sees this list.</p>${steps}` : ''}
  <div class="row" style="margin-top:16px;flex-wrap:wrap">${p.nextDue && nextDueAfter(p.nextDue, p.freq) ? `<button class="btn gold" data-act="ipaid" data-id="${p.id}">Premium paid</button>` : ''}<button class="btn warn" data-act="idel" data-id="${p.id}">Delete</button><span class="sp"></span><button class="btn" data-act="iedit" data-id="${p.id}">Edit</button></div>`;
}

/* ---------- form ---------- */
const fld = (k, label, ph = '', extra = '') => `<label>${label}</label><input data-if="${k}" value="${esc(F[k] ?? '')}" placeholder="${esc(ph)}" ${extra}>`;
function form() {
  const ty = type(F.type), bundled = F.type === 'bundled', hasPrem = F.freq !== 'none';
  return `<div class="row"><h2 class="sp">${F.id ? 'Edit policy' : 'Add a policy'}</h2>${closeBtn}</div>
  <label>Type</label><select data-if="type" data-irefresh>${TYPES.map(x => `<option value="${x.id}" ${x.id === F.type ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select><p class="mut" style="margin:4px 0 0">${esc(ty.hint)}</p>
  ${fld('name', 'Name', bundled ? 'e.g. HDFC Millennia card cover' : 'e.g. LIC Tech Term')}
  ${fld('insurer', 'Insurer or provider', 'e.g. LIC, HDFC Life, Star Health')}
  ${bundled ? `<label>Comes with</label><select data-if="source">${['', ...BUNDLE_SOURCES, ...(F.source && !BUNDLE_SOURCES.includes(F.source) ? [F.source] : [])].map(x => `<option value="${esc(x)}" ${x === (F.source || '') ? 'selected' : ''}>${x || 'Choose'}</option>`).join('')}<option value="__new">＋ Add new…</option></select>
    ${fld('linked', 'Linked account or card', 'e.g. Savings account ending 4321')}
    ${fld('conditions', 'Conditions to stay covered', 'e.g. Card used in the last 90 days')}` : ''}
  ${fld('policyNo', bundled ? 'Policy or certificate number (if any)' : 'Policy number')}
  ${fld('insured', 'Insured person', 'e.g. Sameer')}
  <label>Sum assured (₹)</label><input inputmode="decimal" data-if="sum" value="${esc(F.sum)}" placeholder="e.g. 1,00,00,000">
  <label>Nominees</label><textarea data-if="nominees" rows="3" placeholder="One per line: name, relation, share %&#10;Asha, Spouse, 60&#10;Rahul, Son, 40">${esc(F.nominees || '')}</textarea>
  <label>Premium</label><select data-if="freq" data-irefresh>${FREQ.map(([v, t]) => `<option value="${v}" ${v === F.freq ? 'selected' : ''}>${t}</option>`).join('')}</select>
  ${hasPrem ? `<div class="two2"><div><label>Premium amount (₹)</label><input inputmode="decimal" data-if="premium" value="${esc(F.premium)}"></div>${F.freq !== 'single' ? `<div><label>Next due date</label><input type="date" data-if="nextDue" value="${esc(F.nextDue || '')}"></div>` : ''}</div>` : ''}
  <label>Maturity or expiry date (optional)</label><input type="date" data-if="expiry" value="${esc(F.expiry || '')}">
  ${fld('helpline', 'Claim helpline', 'Phone number or email', 'inputmode="tel"')}
  ${fld('docUrl', 'Link to the policy document', 'Google Drive, OneDrive or any link you open with your own login', 'inputmode="url"')}<p class="mut" style="margin:4px 0 0">Worthy does not store documents. Keep the file in your own Drive or OneDrive and paste its link here.</p>
  ${fld('docLocation', 'Other place the papers are kept (optional)', 'e.g. Blue folder in the almirah')}
  ${fld('notes', 'Notes')}
  <label>How to claim (one step per line)</label><textarea data-if="steps" rows="5">${esc(F.steps)}</textarea>
  <label class="row" style="margin-top:14px;gap:12px"><span class="sp"><b>Share with nominee</b><div class="mut">Include this policy in what your nominee receives.</div></span><span class="sw"><input type="checkbox" data-if="share" aria-label="Share with nominee" ${F.share ? 'checked' : ''}><span></span></span></label>
  <div class="err" id="ierr"></div><div class="row" style="margin-top:12px"><span class="sp"></span><button class="btn" data-act="isave">Save policy</button></div>`;
}
const draftFrom = p => ({ id: p.id, type: p.type, name: p.name, insurer: p.insurer || '', policyNo: p.policyNo || '', insured: p.insured || '', sum: p.sum ? p.sum / 100 : '', source: p.source || '', linked: p.linked || '', conditions: p.conditions || '', nominees: nomineesText(p.nominees), freq: p.freq || 'yearly', premium: p.premium ? p.premium / 100 : '', nextDue: p.nextDue || '', expiry: p.expiry || '', helpline: p.helpline || '', docLocation: p.docLocation || '', docUrl: p.docUrl || '', notes: p.notes || '', steps: (p.checklist || []).map(s => s.t).join('\n'), share: !!p.share, checklist: p.checklist || [], stepsTouched: true });
const blank = () => ({ type: 'term', name: '', insurer: '', policyNo: '', insured: '', sum: '', source: '', linked: '', conditions: '', nominees: '', freq: 'yearly', premium: '', nextDue: '', expiry: '', helpline: '', docLocation: '', docUrl: '', notes: '', steps: defaultChecklist('term').map(s => s.t).join('\n'), share: true, stepsTouched: false });

/* ---------- events ---------- */
export async function click(a, el) {
  const id = el.dataset.id;
  switch (a) {
    case 'iadd': F = blank(); c.sheet(form()); return true;
    case 'iopen': { const p = pol(id); if (p) c.sheet(detail(p)); return true; }
    case 'iedit': { const p = pol(id); if (!p) return true; F = draftFrom(p); c.sheet(form()); return true; }
    case 'isave': {
      const f = F, err = t => { document.getElementById('ierr').textContent = t; return true; };
      if (!f.name.trim()) return err('Give the policy a name.');
      if (f.docUrl.trim() && !safeUrl(f.docUrl)) return err('The document link is not a valid web address.');
      const nominees = parseNominees(f.nominees), w = nomineeWarning(nominees); if (nominees.some(n => !n.name)) return err('Each nominee line needs a name.');
      if (w && !f.warned) { f.warned = true; return err(w + ' Press Save again to keep it as is.'); }
      const old = f.id ? pol(f.id) : null, oldSteps = old?.checklist || [];
      const checklist = f.steps.split('\n').map(s => s.trim()).filter(Boolean).map(t => ({ t, done: !!oldSteps.find(o => o.t === t)?.done }));
      const rec = { id: f.id || c.uid(), type: f.type, name: f.name.trim(), insurer: f.insurer.trim(), policyNo: f.policyNo.trim(), insured: f.insured.trim(), sum: toMinor(f.sum), source: f.type === 'bundled' ? f.source : '', linked: f.type === 'bundled' ? f.linked.trim() : '', conditions: f.type === 'bundled' ? f.conditions.trim() : '', nominees, freq: f.freq, premium: f.freq === 'none' ? 0 : toMinor(f.premium), nextDue: f.freq === 'none' || f.freq === 'single' ? '' : f.nextDue, expiry: f.expiry, helpline: f.helpline.trim(), docLocation: f.docLocation.trim(), docUrl: safeUrl(f.docUrl), notes: f.notes.trim(), checklist, share: !!f.share, updatedAt: new Date().toISOString() };
      if (old) Object.assign(old, rec); else list().push(rec);
      await c.persist(); F = null; c.sheet(''); c.toast('Policy saved'); c.render(); return true;
    }
    case 'idel': { const p = pol(id); if (!p || !confirm(`Delete “${p.name}” from your records? This cannot be undone.`)) return true; store().policies = list().filter(x => x.id !== id); await c.persist(); c.sheet(''); c.render(); return true; }
    case 'ipaid': { const p = pol(id), n = p && nextDueAfter(p.nextDue, p.freq); if (!n) return true; p.nextDue = n; await c.persist(); c.sheet(''); c.toast('Next premium due ' + dt(n)); c.render(); return true; }
    case 'icopy': {
      const txt = shareSummary(list(), x => m(x), c.today());
      try { await navigator.clipboard.writeText(txt); c.toast('Summary copied'); } catch { c.sheet(`<div class="row"><h2 class="sp">Nominee summary</h2>${closeBtn}</div><textarea rows="14" readonly style="width:100%">${esc(txt)}</textarea>`); }
      return true;
    }
  }
  return false;
}
export function input(t) {
  if (!t.dataset.if || !F) return;
  const k = t.dataset.if; F[k] = t.type === 'checkbox' ? t.checked : t.value;
  if (k === 'steps') F.stepsTouched = true;
  if (k === 'nominees') F.warned = false;
}
export async function change(t) {
  if (t.dataset.istep !== undefined) { const p = pol(t.dataset.id), s = p?.checklist?.[+t.dataset.istep]; if (s) { s.done = t.checked; await c.persist(); } return true; }
  if (t.dataset.if && F) {
    input(t);
    if (t.dataset.if === 'type' && !F.stepsTouched) F.steps = defaultChecklist(F.type).map(s => s.t).join('\n');
    if (t.hasAttribute('data-irefresh')) { const y = document.querySelector('.sheet')?.scrollTop; c.sheet(form()); if (document.querySelector('.sheet')) document.querySelector('.sheet').scrollTop = y; }
    return true;
  }
  return false;
}
