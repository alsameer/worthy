// Zakat screens and actions. app.js hands this module a small context (state, helpers) and forwards "z*" events to it.
import { toMinor, totals } from './calc.js';
import { flag } from './flags.js';
import { calcZakat, DEFAULT_ZAKAT_SETTINGS, DEFAULT_RULES, PRESETS, SCHOOLS, PURPOSES, purpose, VIA, checkDates, planStatus, activePlan, planTotals, lineStats, elapsedPct, dueReminders, hijri, addDays, isLinked } from './zakat.js';

let c = null;                       // context from app.js
const Z = { tab: 'home', planId: null, calcVer: null };
let ZF = null;                      // draft of the sheet being edited (plan, line or payment)
const esc = s => String(s ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
const zk = () => (c.S().zakat ||= { calcs: {}, plans: [] });
const cfg = () => (c.S().settings.zakat ||= DEFAULT_ZAKAT_SETTINGS());
export const enabled = () => flag('zakat') && !!c?.S()?.settings.zakat?.enabled;
const ver = id => c.S().versions.find(v => v.id === id);
const calcOf = id => zk().calcs[id];
const live = id => { const v = ver(id), k = calcOf(id); return v && k ? calcZakat(v, k) : null; };
const dueOf = p => { if (!p.versionId) return 0; const k = calcOf(p.versionId), l = live(p.versionId); return !k || !l ? 0 : (k.finalized ? k.finalized.due : l.totals.due); };
const giveOf = p => { if (!p?.versionId) return 0; const k = calcOf(p.versionId), l = live(p.versionId); return !k || !l ? 0 : (k.finalized && k.finalized.give != null ? k.finalized.give : l.totals.giveAway); };
const plan = id => zk().plans.find(p => p.id === id);
const enabledVersions = () => c.saved().filter(v => calcOf(v.id));
const m = (x, compact) => c.money(x, compact);
const bar = (pct, cls = '') => `<div class="pbar ${cls}"><i style="width:${Math.max(0, Math.min(100, pct))}%"></i></div>`;
const hj = iso => iso ? `<span class="mut">${esc(hijri(iso))}</span>` : '';
const badgeCls = b => b === 'Eligible' ? 'ok' : b === 'Not Zakat' ? 'no' : 'maybe';

export function init(ctx) { c = ctx; }
export function setDefaults(S) { S.zakat ||= { calcs: {}, plans: [] }; S.settings.zakat ||= DEFAULT_ZAKAT_SETTINGS(); }

/* ---------- shared bits ---------- */
export function zakatByCategory(version, versionId) {
  const k = calcOf(versionId); if (!enabled() || !k) return null;
  const r = calcZakat(version, k), by = {}; r.groups.forEach(g => by[g.cat] = g.zakat); return { by, totals: r.totals };
}
export function versionChip(v) { const k = enabled() && calcOf(v.id); if (!k) return ''; const t = k.finalized ? k.finalized.due : live(v.id).totals.due; return `<span class="chip">Zakat ${m(t, 1)}</span>`; }
export function versionMenu(v) {
  if (!enabled() || v.status !== 'saved') return '';
  return calcOf(v.id) ? `<button class="btn sec block" data-act="zopencalc" data-id="${v.id}">Open Zakat calculation</button><br><br>` : `<button class="btn sec block" data-act="zenable" data-id="${v.id}">Enable Zakat for this version</button><br><br>`;
}
export function onVersionDeleted(id) {
  delete zk().calcs[id];
  zk().plans.forEach(p => { if (p.versionId === id) { p.versionId = null; p.start = ''; p.end = ''; } });
}
export function linkedPlansFor(id) { return zk().plans.filter(p => p.versionId === id); }

function rulesFields(rules, target) {
  const sel = (k, lbl, opts, hint = '') => `<label>${lbl}</label><select data-zr="${k}" data-zt="${target}">${opts.map(([v, t]) => `<option value="${v}" ${String(rules[k]) === String(v) ? 'selected' : ''}>${t}</option>`).join('')}</select>${hint ? `<p class="mut" style="margin:4px 0 0">${hint}</p>` : ''}`;
  return `${sel('school', 'School of thought (sets the defaults below)', Object.entries(SCHOOLS))}
  ${sel('nisab', 'Nisab based on', [['silver', 'Silver (612.36 g) – lower threshold'], ['gold', 'Gold (87.48 g)']])}
  ${sel('deduction', 'Debts deducted', [['twelve', 'Due in the next 12 months (EMIs: 12 instalments)'], ['full', 'Full outstanding balance'], ['none', 'Nothing']])}
  ${sel('jewellery', 'Jewellery worn personally', [['zakatable', 'Counted (Hanafi view)'], ['exempt', 'Exempt (other schools)']])}
  ${sel('investPct', 'Shares, funds and ETFs counted at', [[100, 'Full market value'], [30, '30% (long-term holding, share of company assets)'], [25, '25%']])}
  ${sel('retirement', 'EPF, PPF, NPS and similar', [['include', 'Counted'], ['exclude', 'Not counted (pay when withdrawn)']])}
  ${sel('insurance', 'Insurance surrender value', [['include', 'Counted'], ['exclude', 'Not counted']], 'Scholars differ on these. Check with one you trust.')}
  ${sel('rate', 'Rate', [['lunar', '2.5% (lunar year)'], ['solar', '2.5775% (solar year)']])}`;
}
export function settingsCard() {
  const on = cfg().enabled;
  return `<div class="card"><div class="row"><span class="sp"><h3>Zakat</h3><span class="mut">Calculate Zakat on a version, plan who to give it to, and track every payment.</span></span><label class="sw"><input type="checkbox" data-zen aria-label="Turn Zakat on" ${on ? 'checked' : ''}><span></span></label></div>
  ${on ? `<p class="mut" style="margin:10px 0 0">Zakat is on. Enable it for a version from Zakat, Calculation (or a version’s ⋯ menu). Turning this off only hides it; nothing is deleted.</p></div>
  <div class="card"><h3>Default Zakat rules</h3><p class="mut">Used when you enable Zakat for a version. Each version keeps its own copy, which you can change there. This app is a calculator, not a fatwa; confirm points of difference with a scholar you trust.</p>${rulesFields(cfg(), 'settings')}</div>` : '</div>'}`;
}

/* ---------- gauge ---------- */
function arc(r, pct) {
  const a = Math.PI + Math.min(Math.max(pct, 0), 99.99) / 100 * Math.PI, x = 100 + r * Math.cos(a), y = 100 + r * Math.sin(a);
  return `M${100 - r} 100A${r} ${r} 0 0 1 ${x.toFixed(1)} ${y.toFixed(1)}`;
}
function gauge(paidPct, timePct, noTime) {
  return `<svg viewBox="0 0 200 112" class="gauge" role="img" aria-label="${Math.round(paidPct)}% paid, ${Math.round(timePct)}% of time elapsed"><path d="M20 100A80 80 0 0 1 180 100" fill="none" stroke="#E3E6EA" stroke-width="14"/>${paidPct > 0 ? `<path d="${arc(80, paidPct)}" fill="none" stroke="#006845" stroke-width="14" stroke-linecap="round"/>` : ''}
  ${noTime ? '' : `<path d="M40 100A60 60 0 0 1 160 100" fill="none" stroke="#EEF1F4" stroke-width="10"/>${timePct > 0 ? `<path d="${arc(60, timePct)}" fill="none" stroke="#E3B450" stroke-width="10" stroke-linecap="round"/>` : ''}`}
  <text x="100" y="86" text-anchor="middle" font-size="26" font-weight="700" font-family="Poppins,Inter,sans-serif" fill="#06392A">${Math.round(paidPct)}%</text><text x="100" y="103" text-anchor="middle" font-size="10" fill="#556070" font-family="Inter,sans-serif">paid${noTime ? '' : ` · ${Math.round(timePct)}% of time`}</text></svg>`;
}

/* ---------- main screens ---------- */
function tabs() {
  const t = [['home', 'Overview'], ['calc', 'Calculation'], ['plans', 'Plans']];
  return `<div class="seg" role="tablist">${t.map(([k, l]) => `<button role="tab" aria-selected="${Z.tab === k}" class="${Z.tab === k ? 'on' : ''}" data-act="ztab" data-k="${k}">${l}</button>`).join('')}</div>`;
}
export function screen() {
  if (!enabled()) return c.shell(`<h1 class="topbar">Zakat</h1><div class="card"><p>Zakat is turned off.</p><button class="btn" data-act="znav" data-k="settings">Turn it on in Settings</button></div>`);
  const body = Z.tab === 'calc' ? calcView() : Z.tab === 'plans' ? plansView() : overview();
  return c.shell(`<div class="topbar"><h1>Zakat</h1><span class="sp"></span>${Z.tab === 'plans' ? '<button class="btn" data-act="znewplan">+ New plan</button>' : ''}<button class="btn ghost zhelp" data-act="zhelp" aria-label="How Zakat works">? How it works</button></div>${tabs()}${body}`);
}

function pickPlan() {
  const ps = zk().plans, t = c.today();
  return plan(Z.planId) || activePlan(ps, t) || ps.filter(p => planStatus(p, t) === 'Upcoming').sort((a, b) => a.start.localeCompare(b.start))[0] || [...ps].sort((a, b) => (b.start || '').localeCompare(a.start || ''))[0] || null;
}

/* ---------- guidance ---------- */
const STEPS = [
  ['Pick a version and calculate', 'Choose the saved version that reflects your wealth on your Zakat date. Zakat is worked out on that version: what counts, what is deducted, and the amount due.', 'calc'],
  ['Plan the distribution', 'Create a plan linked to that version. Add lines for where the Zakat will go and how much. A plan has start and end dates, and plans never overlap.', 'plans'],
  ['Record payments and track', 'Each time you pay, record it against a plan line. The overview shows how much is paid, what is left, and how that compares with the time that has passed.', 'home'],
];
function helpSheet() {
  return `<div class="row"><h2 class="sp">How Zakat works here</h2>${closeBtn}</div>
  <ol class="zsteps">${STEPS.map(([t, d]) => `<li><b>${t}</b><p class="mut">${d}</p></li>`).join('')}</ol>
  <div class="hint"><b>Good to know</b> Zakat is usually 2.5% of your net zakatable wealth once it stays above the nisab for a lunar year. Each version keeps its own rules, so changing one never alters another. Debts are deducted and some items (for example a home you live in) are exempt. Each asset on the Calculation tab says why.</div>
  <p class="mut">This app is a calculator, not a fatwa. Where scholars differ, check with one you trust.</p>
  <div class="row" style="margin-top:12px"><span class="sp"></span><button class="btn" data-act="closesheet">Got it</button></div>`;
}
function stepStrip(ver0, p) {
  const k = ver0 && calcOf(ver0.id), has = !!k, fin = !!k?.finalized, planned = !!p && p.lines.length > 0, paid = !!p && p.payments.length > 0, np = zk().plans.length;
  const st = [fin ? 'done' : 'now', planned ? 'done' : fin || has ? 'now' : 'todo', paid ? 'done' : planned ? 'now' : 'todo'];
  const pl = n => n + ' payment' + (n === 1 ? '' : 's');
  const sub = [fin ? 'Finalized' : has ? 'Not finalized' : 'Not started', np ? `${np} plan${np > 1 ? 's' : ''}${p ? ' · ' + p.lines.length + ' line' + (p.lines.length === 1 ? '' : 's') : ''}` : 'No plan yet', p ? pl(p.payments.length) : 'None yet'];
  const nm = ['Calculate', 'Plan', 'Payments'];
  return `<div class="zstrip">${STEPS.map(([, , tab], i) => `<button class="zs ${st[i]}" data-act="ztab" data-k="${tab}"><span class="zt1"><i>${st[i] === 'done' ? '✓' : i + 1}</i><b>${nm[i]}</b></span><small>${sub[i]}</small></button>`).join('')}</div>`;
}
function basisCard(v, k, T, p) {
  if (!v) return '';
  const tw = totals(v.items, v.rates), fin = k?.finalized, dueNow = fin ? fin.due : T.due, give = fin && fin.give != null ? fin.give : T.giveAway;
  return `<section class="card zbasis"><div class="row zbh"><span class="sp"><b>Version: ${esc(v.name)}</b></span>${fin ? `<span class="chip">Finalized</span>` : '<span class="chip warn">Not finalized</span>'}</div>
  <div class="zfig"><div><small class="mut">Total worth</small><b class="num">${m(tw.net, 1)}</b></div><div><small class="mut">Zakatable</small><b class="num">${m(T.zakatable, 1)}</b></div><div><small class="mut">Net after debts</small><b class="num">${m(T.net, 1)}</b></div><div><small class="mut">Zakat due ${T.rate}%</small><b class="num a">${m(dueNow, 1)}</b></div></div>
  <div class="row zbf"><span class="mut sp">As of ${esc(v.asOf)} · ${T.above ? 'above' : 'below'} nisab (${m(T.nisab, 1)})${p ? ` · plan “${esc(p.name)}”` : ''}${give ? ` · interest to give away <b>${m(give, 1)}</b>` : ''}</span><button class="btn ghost" data-act="zopencalc" data-id="${v.id}">Details</button></div></section>`;
}
function basisFor(p) {
  const v = p && p.versionId ? ver(p.versionId) : null, vv = v && calcOf(v.id) ? v : (enabledVersions().slice(-1)[0] || null), k = vv && calcOf(vv.id);
  return vv && k ? [vv, k, calcZakat(vv, k).totals] : [null, null, null];
}
function overview() {
  const ps = zk().plans;
  if (!ps.length) { const [bv, bk, bT] = basisFor(null); return `${stepStrip(bv, null)}${bk ? basisCard(bv, bk, bT, null) : ''}<div class="card" style="text-align:center;padding:28px"><h2>${bk ? 'Next: plan where it will go' : 'Plan your Zakat'}</h2><p class="mut">${bk ? 'You have a calculation. Create a distribution plan linked to it, then record each payment.' : 'Start by calculating Zakat on a saved version. Then plan who you will give it to and track each payment.'}</p>
    <div class="row" style="justify-content:center;flex-wrap:wrap"><button class="btn" data-act="ztab" data-k="calc">${bk ? 'Review calculation' : 'Calculate Zakat'}</button><button class="btn ghost" data-act="znewplan">Create a distribution plan</button></div></div>`; }
  const p = pickPlan(), t = c.today(), st = planStatus(p, t), due = dueOf(p), T = planTotals(p, due, giveOf(p)), linked = isLinked(p), tp = elapsedPct(p, t);
  const paidPct = T.net > 0 ? T.paid / T.net * 100 : 0;
  const byPurpose = {}; p.lines.filter(l => purpose(l.purpose).counts).forEach(l => { const s = lineStats(p, l); const o = byPurpose[l.purpose] ||= { planned: 0, paid: 0 }; o.planned += l.planned; o.paid += s.paid; });
  const rem = dueReminders(p, t), recent = [...p.payments].sort((a, b) => b.date.localeCompare(a.date)).slice(0, 5);
  const months = linked ? (() => { const left = Math.max(0, (Date.parse(p.end) - Date.parse(t)) / 864e5 / 30.4); return left >= 1 ? Math.round(left) + ' months left' : Math.max(0, Math.round(left * 30.4)) + ' days left'; })() : '';
  const [bv, bk, bT] = basisFor(p);
  return `${stepStrip(bv, p)}${bk ? basisCard(bv, bk, bT, p) : ''}${ps.length > 1 ? `<label class="vsel" style="margin:0"><span>Plan ▾</span><b class="vn">${esc(p.name)} · ${st}</b><select data-zplansel aria-label="Choose plan">${ps.map(x => `<option value="${x.id}" ${x.id === p.id ? 'selected' : ''}>${esc(x.name)} (${planStatus(x, t)})</option>`).join('')}</select></label>` : ''}
  ${!linked && !p.closed ? `<div class="banner"><span class="sp">“${esc(p.name)}” is a draft. Link it to a version and set its dates to see the Zakat due here.</span><button class="btn gold" data-act="zeditplan" data-id="${p.id}">Link</button></div>` : ''}
  ${rem.map(r => `<div class="banner"><span class="sp">Reminder: “${esc(purpose(r.line.purpose).name)}${r.line.recipient ? ' · ' + esc(r.line.recipient) : ''}” still has ${m(lineStats(p, r.line).left, 1)} to pay. Last payment ${esc(r.since)}.</span><button class="btn gold" data-act="zaddpay" data-id="${p.id}" data-line="${r.line.id}">Pay</button></div>`).join('')}
  <div class="grid two"><section class="card"><div class="row"><h3 class="sp">${esc(p.name)}</h3><span class="chip ${st === 'Active' ? '' : 'warn'}">${st}</span></div>
    <div class="eq"><span><small>Net to pay</small><b class="num">${m(T.net, 1)}</b></span><i>=</i><span><small>Paid</small><b class="num a">${m(T.paid, 1)}</b></span><i>+</i><span><small>Remaining</small><b class="num ${T.remaining < 0 ? 'a' : 'l'}">${m(T.remaining, 1)}</b></span></div>
    ${T.remaining < 0 ? `<p class="mut" style="margin:6px 0 0">You have paid ${m(-T.remaining)} more than due. Close the plan to carry it forward.</p>` : ''}
    <div class="gwrap">${gauge(paidPct, tp, !linked)}</div>${linked ? `<div class="row mut" style="justify-content:space-between;font-size:12px"><span>${esc(p.start)}</span><span>${months}</span><span>${esc(p.end)}</span></div><div class="legend2"><span><i style="background:#006845"></i>Paid</span><span><i style="background:#E3B450"></i>Time elapsed</span></div>` : ''}
    <div class="row" style="justify-content:space-between;margin-top:12px"><b>Total planned</b><b class="num">${m(T.planned)}</b></div>${bar(T.net > 0 ? T.planned / T.net * 100 : 0)}<div class="row mut" style="justify-content:space-between;font-size:12px;margin-top:4px"><span>Remaining to plan</span><span class="num">${m(Math.max(0, T.toPlan))}</span></div>
    <div class="two2" style="margin-top:14px"><button class="btn" data-act="zaddpay" data-id="${p.id}">Record payment</button><button class="btn ghost" data-act="zopenplan" data-id="${p.id}">Open plan</button></div></section>
  <div style="display:flex;flex-direction:column;gap:14px"><section class="card"><h3>By purpose</h3><div class="bars">${Object.entries(byPurpose).map(([id, o]) => `<div><div class="bl"><span>${esc(purpose(id).name)}</span><span class="num mut">${m(o.paid, 1)} of ${m(o.planned, 1)}</span></div>${bar(o.planned ? o.paid / o.planned * 100 : 0)}</div>`).join('') || '<p class="mut">No plan lines yet. Open the plan to add where your Zakat will go.</p>'}</div>${T.giveDue ? `<div style="margin-top:12px"><div class="bl"><span>Interest to give away</span><span class="num mut">${m(T.interestPaid, 1)} of ${m(T.giveDue, 1)}</span></div>${bar(T.interestPaid / T.giveDue * 100)}</div>` : ''}${T.other - T.interestPaid > 0 ? `<p class="mut" style="margin:10px 0 0">Sadaqah and other giving: ${m(T.other - T.interestPaid)} (not counted against Zakat).</p>` : ''}</section>
  <section class="card"><h3>Recent payments</h3>${recent.map(x => payRow(p, x)).join('') || '<p class="mut">No payments yet.</p>'}</section></div></div>`;
}
function payRow(p, x) {
  const l = p.lines.find(y => y.id === x.lineId), nm = x.recipient || (l ? purpose(l.purpose).name : 'Unplanned');
  return `<div class="li" data-act="zeditpay" data-id="${p.id}" data-pay="${x.id}"><span class="dot"></span><span class="sp"><b>${esc(nm)}</b><div class="mut">${esc(l ? purpose(l.purpose).name : 'Unplanned')} · ${esc(x.date)}${x.via ? ' · ' + esc(x.via) : ''}</div></span><span class="amt">${m(x.amount)}</span></div>`;
}

function calcView() {
  const sv = c.saved(); if (!sv.length) return `<div class="card"><p>Save a version first. Zakat is calculated on a saved version.</p></div>`;
  const id = (Z.calcVer && sv.find(v => v.id === Z.calcVer)?.id) || enabledVersions().slice(-1)[0]?.id || c.latest()?.id, v = ver(id), k = calcOf(id);
  const pick = `<label class="vsel" style="margin:0"><span>Version ▾</span><b class="vn">${esc(v.name)}</b><select data-zcalcsel aria-label="Choose version">${sv.slice().reverse().map(x => `<option value="${x.id}" ${x.id === id ? 'selected' : ''}>${esc(x.name)}${calcOf(x.id) ? ' · Zakat on' : ''}</option>`).join('')}</select></label>`;
  if (!k) return `${pick}<div class="card"><h3>Zakat is not enabled for this version</h3><p class="mut">Enabling it adds a calculation for “${esc(v.name)}” (as of ${esc(v.asOf)}), using your default rules. You can change the rules for this version afterwards.</p><button class="btn" data-act="zenable" data-id="${id}">Enable Zakat for this version</button></div>`;
  const r = calcZakat(v, k), T = r.totals, fin = k.finalized, stale = fin && fin.due !== T.due, rate = T.rate;
  return `${pick}
  <section class="hero"><span class="lbl">Zakat due · ${esc(v.name)}</span><div class="big num">${m(fin ? fin.due : T.due, 1)}</div><span class="exact num">${m(fin ? fin.due : T.due)}</span><div class="pillrow">${fin ? `<span class="dl">Finalized ${esc(fin.at.slice(0, 10))}</span>` : '<span class="dl dn">Not finalized</span>'}${T.giveAway ? `<span class="dl">Interest to give away ${m(fin && fin.give != null ? fin.give : T.giveAway, 1)}</span>` : ''}</div></section>
  ${stale ? `<div class="banner"><span class="sp">This version has changed since you finalized (now ${m(T.due)} instead of ${m(fin.due)}). Payments and plans keep the finalized amount until you recalculate.</span><button class="btn gold" data-act="zfinalize" data-id="${id}">Recalculate</button></div>` : ''}
  <div class="card"><div class="two2"><div><small class="mut">Zakatable assets</small><div class="num"><b>${m(T.zakatable)}</b></div></div><div><small class="mut">Debts deducted</small><div class="num"><b>−${m(T.deduct)}</b></div></div><div><small class="mut">Net zakatable wealth</small><div class="num"><b>${m(T.net)}</b></div></div><div><small class="mut">Nisab (${k.rules.nisab})</small><div class="num"><b>${m(T.nisab)}</b></div></div></div>
  <p class="${T.above ? 'mut' : 'warnbox'}" style="margin:12px 0 0">${T.above ? `Above nisab, so Zakat is ${rate}% of ${m(T.net)}.` : T.net ? `Net wealth is below the nisab, so no Zakat is due on this version.` : 'Nothing zakatable yet.'}</p>
  <label>Zakat date (when your year completes)</label><div class="row"><input type="date" data-zc="zakatDate" value="${esc(k.zakatDate || v.asOf)}" style="max-width:200px"><span class="mut sp">${esc(hijri(k.zakatDate || v.asOf))}</span></div>
  <div class="row" style="margin-top:12px;flex-wrap:wrap"><button class="btn" data-act="zfinalize" data-id="${id}">${fin ? 'Re-finalize' : 'Finalize amount'}</button><button class="btn ghost" data-act="zrules" data-id="${id}">Rules (${esc(SCHOOLS[k.rules.school])})</button></div></div>
  <h2 class="sec a">Assets · Zakat by group</h2>
  ${r.groups.map(g => `<details class="gc zg" ${g.zakat ? 'open' : ''}><summary class="gh"><span class="sp"><b>${esc(g.cat)}</b><small>${m(g.value, 1)} value · ${m(g.zakatable, 1)} zakatable</small></span><b class="num zk">${g.items.some(i => i.interest) ? 'Give away ' + m(g.items.reduce((a, i) => a + i.give, 0)) : g.zakatable ? 'Zakat ' + m(g.zakat) : 'Exempt'}</b></summary>
    ${g.items.map(i => i.interest ? `<div class="gi" style="cursor:default"><span class="sp"><b>${esc(i.name)}</b><small>${esc(i.sub)} · not Zakat, given away</small></span><span class="vz"><span class="num">${m(i.value)}</span><small class="zamt">Give away ${m(i.give)}</small></span><span class="pct"><input inputmode="decimal" aria-label="Percent of ${esc(i.name)} to give away" data-zgive="${i.id}" value="${i.givePct}" class="${i.giveOver ? 'ov' : ''}">%</span>${i.giveOver ? `<button class="ib" data-act="zreset" data-id="${i.id}" data-ver="${id}" aria-label="Reset" title="Reset to 100%">↺</button>` : ''}</div>` : `<div class="gi" style="cursor:default"><span class="sp"><b>${esc(i.name)}</b><small>${esc(i.sub)} · ${esc(i.why)}</small></span><span class="vz"><span class="num">${m(i.value)}</span><small class="zamt ${i.zakat ? '' : 'z0'}">${i.zakat ? 'Zakat ' + m(i.zakat) : (i.pct === 0 ? 'Zakat ₹0 · exempt' : 'Zakat ₹0')}</small>${i.pct > 0 && i.pct < 100 ? `<small class="zamt z0">${i.pct}% counted</small>` : ''}</span><span class="pct"><input inputmode="decimal" aria-label="Zakatable percent for ${esc(i.name)}" data-zpct="${i.id}" value="${i.pct}" class="${i.over ? 'ov' : ''}">%</span>${i.over ? `<button class="ib" data-act="zreset" data-id="${i.id}" data-ver="${id}" aria-label="Reset" title="Reset to default">↺</button>` : ''}</div>`).join('')}</details>`).join('') || '<div class="card mut">No assets in this version.</div>'}
  ${r.debts.length ? `<h2 class="sec l">Liabilities · deducted</h2><details class="gc zg"><summary class="gh"><span class="sp"><b>Debts</b><small>${r.debts.length} item${r.debts.length > 1 ? 's' : ''}</small></span><b class="num l">−${m(T.deduct)}</b></summary>${r.debts.map(i => `<div class="gi" style="cursor:default"><span class="sp"><b>${esc(i.name)}</b><small>${esc(i.cat)} · ${esc(i.why)}</small></span><span class="num l">${m(i.value)}</span><span class="pct"><input inputmode="decimal" aria-label="Deducted percent for ${esc(i.name)}" data-zpct="${i.id}" value="${i.pct}" class="${i.over ? 'ov' : ''}">%</span>${i.over ? `<button class="ib" data-act="zreset" data-id="${i.id}" data-ver="${id}" aria-label="Reset">↺</button>` : ''}</div>`).join('')}</details>` : ''}
  <p class="mut">Each group’s Zakat is its share of the total, with debts deducted in proportion, so the groups add up to the amount due. This is a calculator, not a fatwa. Where scholars differ, check with one you trust.</p>
  <button class="btn ghost" data-act="zdisable" data-id="${id}">Remove Zakat from this version</button>`;
}

function timeline(ps) {
  const d = ps.filter(isLinked); if (!d.length) return '';
  const { dayNum } = { dayNum: iso => Math.floor(Date.parse(iso + 'T00:00:00Z') / 864e5) };
  const lo = Math.min(...d.map(p => dayNum(p.start))), hi = Math.max(...d.map(p => dayNum(p.end)), dayNum(c.today())), span = Math.max(1, hi - lo), tx = (dayNum(c.today()) - lo) / span * 100;
  return `<section class="card"><h3>Timeline</h3><p class="mut" style="margin:2px 0 8px">Plans can never overlap, so at most one runs at a time.</p><div class="tl">${d.sort((a, b) => a.start.localeCompare(b.start)).map(p => `<div class="tlr"><i class="tlb ${p.closed ? 'cl' : ''}" style="left:${(dayNum(p.start) - lo) / span * 100}%;width:${Math.max(2, (dayNum(p.end) - dayNum(p.start) + 1) / span * 100)}%" data-act="zopenplan" data-id="${p.id}" title="${esc(p.name)}"><span>${esc(p.name)}</span></i></div>`).join('')}<u class="tlt" style="left:${tx}%"></u></div><div class="row mut" style="justify-content:space-between;font-size:12px"><span>${new Date(lo * 864e5).toISOString().slice(0, 10)}</span><span>today</span><span>${new Date(hi * 864e5).toISOString().slice(0, 10)}</span></div></section>`;
}
function plansView() {
  const ps = zk().plans, t = c.today();
  if (!ps.length) return `<div class="card" style="text-align:center;padding:28px"><h2>No distribution plans</h2><p class="mut">A plan holds where you intend to give your Zakat and every payment you make. Create one, link it to a version, and give it start and end dates.</p><button class="btn" data-act="znewplan">+ New plan</button></div>`;
  const order = { Active: 0, Upcoming: 1, Draft: 2, Ended: 3, Closed: 4 };
  const sel = pickPlan();
  return `${timeline(ps)}<div class="zsplit"><div class="vlist zl">${[...ps].sort((a, b) => order[planStatus(a, t)] - order[planStatus(b, t)] || (b.start || '').localeCompare(a.start || '')).map(p => {
    const T = planTotals(p, dueOf(p), giveOf(p)), st = planStatus(p, t), v = ver(p.versionId);
    return `<div class="vc ${sel && sel.id === p.id ? 'sel' : ''}" data-act="zopenplan" data-id="${p.id}"><div class="row"><b class="sp">${esc(p.name)}</b><span class="chip ${st === 'Active' ? '' : 'warn'}">${st}</span></div><div class="mut">${isLinked(p) ? esc(p.start) + ' to ' + esc(p.end) : 'No dates yet'} · ${v ? esc(v.name) : 'Not linked to a version'}</div>
    <div class="row" style="align-items:baseline"><b class="num sp" style="font-size:18px">${m(T.net, 1)}</b><span class="mut">paid ${m(T.paid, 1)} · left ${m(T.remaining, 1)}</span></div>${bar(T.net > 0 ? T.paid / T.net * 100 : 0)}</div>`;
  }).join('')}</div>${sel ? `<div class="zdet">${planBody(sel)}</div>` : ''}</div>`;
}

export function planScreen() {
  const p = plan(Z.planId); if (!p) { Z.tab = 'plans'; return screen(); }
  const st = planStatus(p, c.today());
  return c.shell(`<div class="topbar"><button class="btn ghost" data-act="zback" aria-label="Back">←</button><h1 class="sp" style="font-size:20px">${esc(p.name)}</h1><span class="chip ${st === 'Active' ? '' : 'warn'}">${st}</span><button class="ib big" data-act="zplanmenu" data-id="${p.id}" aria-label="More">⋯</button></div>${planBody(p, false)}`);
}
function planBody(p, head = true) {
  const t = c.today(), due = dueOf(p), T = planTotals(p, due, giveOf(p)), st = planStatus(p, t), v = ver(p.versionId), counts = p.lines.filter(l => purpose(l.purpose).counts), other = p.lines.filter(l => !purpose(l.purpose).counts);
  const unplanned = p.payments.filter(x => !x.lineId);
  const lineCard = l => { const s = lineStats(p, l), pu = purpose(l.purpose); return `<div class="gi" data-act="zeditline" data-id="${p.id}" data-line="${l.id}"><span class="sp"><b>${esc(pu.name)}${l.recipient ? ' · ' + esc(l.recipient) : ''}</b><small>${l.target ? 'Target ' + esc(l.target) + ' · ' : ''}${l.remind && l.remind !== 'none' ? 'Reminder ' + l.remind + ' · ' : ''}${pu.badge}</small>
      <div class="eq sm"><span><small>Planned</small><b class="num">${m(l.planned, 1)}</b></span><i>=</i><span><small>Paid</small><b class="num a">${m(s.paid, 1)}</b></span><i>+</i><span><small>Left</small><b class="num ${s.left < 0 ? 'a' : ''}">${m(s.left, 1)}</b></span></div>${bar(l.planned ? s.paid / l.planned * 100 : 0)}</span><button class="ib big" data-act="zaddpay" data-id="${p.id}" data-line="${l.id}" aria-label="Record payment">＋</button></div>`; };
  return `${'' /* plan header */}${head ? `<div class="row zdh"><h2 class="sp" style="margin:0">${esc(p.name)}</h2><span class="chip ${st === 'Active' ? '' : 'warn'}">${st}</span><button class="ib big" data-act="zplanmenu" data-id="${p.id}" aria-label="More">⋯</button></div>` : ''}
  <div class="card"><div class="mut">${isLinked(p) ? `${esc(p.start)} to ${esc(p.end)}<br>${esc(hijri(p.start))} to ${esc(hijri(p.end))}` : 'Draft: not linked to a version, no dates'}${v ? `<br>Linked to <b>${esc(v.name)}</b>` : ''}</div>
  <div class="eq" style="margin-top:8px"><span><small>Net to pay</small><b class="num">${m(T.net, 1)}</b></span><i>=</i><span><small>Paid</small><b class="num a">${m(T.paid, 1)}</b></span><i>+</i><span><small>Remaining</small><b class="num l">${m(T.remaining, 1)}</b></span></div>
  ${p.carryIn ? `<p class="mut" style="margin:6px 0 0">Includes ${m(p.carryIn)} carried in from an earlier plan.</p>` : ''}
  ${v && !calcOf(v.id)?.finalized ? '<p class="mut" style="margin:6px 0 0">The linked calculation is not finalized yet, so the due amount can still change.</p>' : ''}
  <div class="row" style="justify-content:space-between;margin-top:10px"><b>Planned ${m(T.planned, 1)}</b><span class="mut">${T.toPlan >= 0 ? m(T.toPlan, 1) + ' still to plan' : m(-T.toPlan, 1) + ' planned over the due amount'}</span></div>${bar(T.net > 0 ? T.planned / T.net * 100 : 0)}
  <div class="row" style="margin-top:12px;flex-wrap:wrap"><button class="btn" data-act="zaddpay" data-id="${p.id}">Record payment</button><button class="btn ghost" data-act="zeditplan" data-id="${p.id}">Edit plan</button></div></div>
  ${T.giveDue || T.interestPlanned ? `<div class="card zint"><div class="row"><h3 class="sp">Interest to give away</h3><span class="chip warn">Not Zakat</span></div><p class="mut" style="margin:2px 0 0">Interest is given away in full, separately from your Zakat. It comes from the same version calculation.</p>
  <div class="eq"><span><small>To give away</small><b class="num">${m(T.giveDue, 1)}</b></span><i>=</i><span><small>Paid</small><b class="num a">${m(T.interestPaid, 1)}</b></span><i>+</i><span><small>Left</small><b class="num ${T.interestLeft < 0 ? 'a' : 'l'}">${m(T.interestLeft, 1)}</b></span></div>${bar(T.giveDue > 0 ? T.interestPaid / T.giveDue * 100 : 0)}
  <div class="row mut" style="justify-content:space-between;font-size:12px;margin-top:4px"><span>Planned ${m(T.interestPlanned, 1)}</span><span>${T.interestToPlan > 0 ? m(T.interestToPlan, 1) + ' still to plan' : 'Fully planned'}</span></div></div>` : ''}
  <h2 class="sec a">Where the Zakat will go</h2>
  <div class="gc">${counts.map(lineCard).join('') || '<div class="gi mut" style="cursor:default">No lines yet. Add where you plan to give.</div>'}${unplanned.length ? `<div class="gi" style="cursor:default"><span class="sp"><b>Unplanned payments</b><small>Paid without a plan line</small></span><span class="num">${m(unplanned.reduce((a, x) => a + x.amount, 0))}</span></div>` : ''}</div>
  <button class="btn sec" data-act="zaddline" data-id="${p.id}">+ Add plan line</button>
  ${other.length ? `<h2 class="sec l">Other giving (not Zakat)</h2><div class="gc">${other.map(lineCard).join('')}</div>` : ''}
  <h2 class="sec a">Payments</h2><div class="card" style="padding:4px 16px">${[...p.payments].sort((a, b) => b.date.localeCompare(a.date)).map(x => payRow(p, x)).join('') || '<p class="mut">No payments yet.</p>'}</div>`;
}

/* ---------- sheets ---------- */
const closeBtn = '<button class="btn ghost" data-act="closesheet">✕</button>';
function planSheet() {
  const f = ZF, vs = enabledVersions(), others = zk().plans.filter(p => p.id !== f.id);
  const carry = zk().plans.filter(p => p.closed && p.carryOut && !p.consumed && p.id !== f.id);
  return `<div class="row"><h2 class="sp">${f.id ? 'Edit plan' : 'New distribution plan'}</h2>${closeBtn}</div>
  <label>Plan name</label><input data-zf="name" value="${esc(f.name)}" placeholder="e.g. Ramadan 1448">
  <label>Link to a version (optional)</label><select data-zf="versionId" data-zrefresh><option value="">Not linked (draft)</option>${vs.map(v => `<option value="${v.id}" ${f.versionId === v.id ? 'selected' : ''}>${esc(v.name)} · Zakat ${m(dueOf({ versionId: v.id }), 1)}</option>`).join('')}</select>
  ${vs.length ? '<p class="mut" style="margin:4px 0 0">Only versions with Zakat enabled are listed. You can re-link the plan to another version later.</p>' : '<p class="mut" style="margin:4px 0 0">No version has Zakat enabled yet. Enable it in Zakat, Calculation. You can still save this as a draft.</p>'}
  ${f.versionId ? `<div class="two2"><div><label>Start date</label><input type="date" data-zf="start" data-zdate value="${esc(f.start)}"><div class="mut" id="zh1">${esc(hijri(f.start))}</div></div><div><label>End date</label><input type="date" data-zf="end" data-zdate value="${esc(f.end)}"><div class="mut" id="zh2">${esc(hijri(f.end))}</div></div></div><p class="mut" style="margin:6px 0 0">Plans can never overlap. ${others.filter(isLinked).length ? 'Existing: ' + others.filter(isLinked).map(o => `${esc(o.name)} (${esc(o.start)} to ${esc(o.end)})`).join('; ') + '.' : ''}</p>` : ''}
  ${carry.length ? `<label>Carry over a balance</label><select data-zf="carryFrom"><option value="">None</option>${carry.map(o => `<option value="${o.id}" ${f.carryFrom === o.id ? 'selected' : ''}>${esc(o.name)}: ${o.carryOut > 0 ? m(o.carryOut) + ' unpaid' : m(-o.carryOut) + ' paid in excess'}</option>`).join('')}</select>` : ''}
  <div class="err" id="zerr">${esc(f.err || '')}</div><div class="row" style="margin-top:12px"><span class="sp"></span><button class="btn" data-act="zsaveplan">Save plan</button></div>`;
}
function lineSheet() {
  const f = ZF, pu = purpose(f.purpose), p = plan(f.planId), T = planTotals(p, dueOf(p), giveOf(p));
  return `<div class="row"><h2 class="sp">${f.id ? 'Edit plan line' : 'Add plan line'}</h2>${closeBtn}</div>
  <label>Purpose</label><select data-zf="purpose" data-zrefresh>${PURPOSES.map(x => `<option value="${x.id}" ${x.id === f.purpose ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select>
  <div class="hint ${badgeCls(pu.badge)}"><b>${pu.badge}</b> ${esc(pu.hint)}</div>
  <label>Recipient or organisation (optional)</label><input data-zf="recipient" value="${esc(f.recipient || '')}" placeholder="e.g. Badhariya Child Care">
  <label>Planned amount (₹)</label><input inputmode="decimal" data-zf="planned" value="${esc(f.planned)}">${pu.counts ? `<p class="mut" style="margin:4px 0 0">${T.toPlan > 0 ? m(T.toPlan) + ' of the Zakat is still unplanned.' : 'The Zakat due is fully planned already.'}</p>` : f.purpose === 'interest' ? `<p class="mut" style="margin:4px 0 0">${T.interestToPlan > 0 ? m(T.interestToPlan) + ' of the interest to give away is still unplanned.' : 'The interest to give away is fully planned already.'}</p>` : ''}
  <label>Target date (optional)</label><input type="date" data-zf="target" value="${esc(f.target || '')}">
  <label>Reminder</label><select data-zf="remind">${[['none', 'None'], ['weekly', 'Every week while a balance is left'], ['monthly', 'Every month while a balance is left']].map(([v, t]) => `<option value="${v}" ${(f.remind || 'none') === v ? 'selected' : ''}>${t}</option>`).join('')}</select>
  <label>Notes</label><input data-zf="notes" value="${esc(f.notes || '')}">
  <div class="err" id="zerr"></div><div class="row" style="margin-top:12px">${f.id ? '<button class="btn warn" data-act="zdelline">Delete line</button>' : ''}<span class="sp"></span><button class="btn" data-act="zsaveline">Save</button></div>`;
}
function paySheet() {
  const f = ZF, p = plan(f.planId), t = c.today();
  const l = p.lines.find(x => x.id === f.lineId), left = l ? lineStats(p, l).left + (f.id ? (p.payments.find(x => x.id === f.id)?.amount || 0) : 0) : 0;
  return `<div class="row"><h2 class="sp">${f.id ? 'Edit payment' : 'Record payment'}</h2>${closeBtn}</div>
  <label>Plan line</label><select data-zf="lineId" data-zrefresh><option value="">Unplanned (no line)</option>${p.lines.map(x => `<option value="${x.id}" ${x.id === f.lineId ? 'selected' : ''}>${esc(purpose(x.purpose).name)}${x.recipient ? ' · ' + esc(x.recipient) : ''}</option>`).join('')}</select>
  <label>Amount (₹)</label><div class="row"><input inputmode="decimal" data-zf="amount" id="zamt" value="${esc(f.amount)}" class="sp">${l && left > 0 ? `<button class="btn sec" data-act="zrest" data-left="${left / 100}">Pay the rest (${m(left, 1)})</button>` : ''}</div>
  <label>Paid on</label><input type="date" data-zf="date" data-zdatepay value="${esc(f.date)}"><div class="warnbox" id="zdw" style="display:none;margin-top:8px"></div>
  <label>Recipient (optional)</label><input data-zf="recipient" value="${esc(f.recipient || '')}" placeholder="${esc(l?.recipient || 'Who received it')}">
  <label>Paid via</label><select data-zf="via">${[...VIA, ...(f.via && !VIA.includes(f.via) ? [f.via] : [])].map(x => `<option ${x === (f.via || 'UPI') ? 'selected' : ''}>${x}</option>`).join('')}<option value="__new">＋ Add new…</option></select>
  <label>Notes</label><input data-zf="note" value="${esc(f.note || '')}">
  <div class="err" id="zerr"></div><div class="row" style="margin-top:12px">${f.id ? '<button class="btn warn" data-act="zdelpay">Delete</button>' : ''}<span class="sp"></span><button class="btn" data-act="zsavepay">Save</button></div>`;
}
function rulesSheet(id) {
  const k = calcOf(id); return `<div class="row"><h2 class="sp">Rules for this version</h2>${closeBtn}</div><p class="mut">Choosing a school sets the defaults below; you can then change any rule. Changing rules recalculates and may mark a finalized amount as out of date.</p>${rulesFields(k.rules, id)}<button class="btn block" style="margin-top:14px" data-act="closesheet">Done</button>`;
}
function dateWarn() {
  const f = ZF, p = plan(f.planId), el = document.getElementById('zdw'); if (!el) return;
  const out = p && isLinked(p) && f.date && (f.date < p.start || f.date > p.end);
  el.style.display = out ? 'block' : 'none'; if (out) el.textContent = `This date is outside the plan (${p.start} to ${p.end}). You can still save it.`;
}
const planCheck = () => { const e = checkDates({ ...ZF }, zk().plans); const el = document.getElementById('zerr'); if (el) el.textContent = ZF.versionId && ZF.start && ZF.end ? (e.error || '') : ''; };

/* ---------- events ---------- */
const refreshSheet = () => { const y = document.querySelector('.sheet')?.scrollTop; c.sheet(sheetHtml()); const s = document.querySelector('.sheet'); if (s) s.scrollTop = y; if (ZF?.kind === 'pay') dateWarn(); };
const sheetHtml = () => ZF.kind === 'plan' ? planSheet() : ZF.kind === 'line' ? lineSheet() : paySheet();
const today = () => c.today();
export async function click(a, el) {
  const id = el.dataset.id, S = c.S();
  switch (a) {
    case 'znav': c.go(el.dataset.k); return true;
    case 'ztab': Z.tab = el.dataset.k; c.render(); return true;
    case 'zback': Z.tab = 'plans'; c.go('zakat'); return true;
    case 'zopenplan': Z.planId = id; if (Z.tab === 'plans' && matchMedia('(min-width:900px)').matches) { c.render(); return true; } c.go('zplan'); return true;
    case 'zhelp': c.sheet(helpSheet()); return true;
    case 'zopencalc': Z.tab = 'calc'; Z.calcVer = id; c.sheet(''); c.go('zakat'); return true;
    case 'zenable': {
      const v = ver(id); zk().calcs[id] = { rules: JSON.parse(JSON.stringify({ ...DEFAULT_RULES(), ...cfg(), enabled: undefined })), overrides: {}, zakatDate: v.asOf, enabledAt: new Date().toISOString() };
      delete zk().calcs[id].rules.enabled; await c.persist(); Z.tab = 'calc'; Z.calcVer = id; c.sheet(''); c.toast('Zakat enabled for ' + v.name); c.go('zakat'); return true;
    }
    case 'zdisable': {
      const lk = linkedPlansFor(id); if (!confirm(lk.length ? `Plans linked to this version (${lk.map(p => p.name).join(', ')}) will become drafts and lose their dates; their lines and payments stay. Continue?` : 'Remove the Zakat calculation from this version?')) return true;
      onVersionDeleted(id); await c.persist(); c.render(); return true;
    }
    case 'zfinalize': { const v = ver(id), k = calcOf(id), r = calcZakat(v, k); k.finalized = { at: new Date().toISOString(), due: r.totals.due, zakatable: r.totals.zakatable, net: r.totals.net, nisab: r.totals.nisab, give: r.totals.giveAway }; await c.persist(); c.toast('Zakat amount finalized'); c.render(); return true; }
    case 'zreset': { delete calcOf(el.dataset.ver).overrides[id]; delete calcOf(el.dataset.ver).overrides['give:' + id]; await c.persist(); c.render(); return true; }
    case 'zrules': c.sheet(rulesSheet(id)); return true;
    case 'znewplan': ZF = { kind: 'plan', name: '', versionId: '', start: '', end: '' }; c.sheet(planSheet()); return true;
    case 'zeditplan': { const p = plan(id); ZF = { kind: 'plan', id, name: p.name, versionId: p.versionId || '', start: p.start || '', end: p.end || '' }; c.sheet(planSheet()); return true; }
    case 'zsaveplan': {
      const f = ZF; if (!f.name.trim()) { document.getElementById('zerr').textContent = 'Give the plan a name.'; return true; }
      if (zk().plans.some(p => p.id !== f.id && p.name.toLowerCase() === f.name.trim().toLowerCase())) { document.getElementById('zerr').textContent = 'Another plan already has this name.'; return true; }
      if (f.versionId) { const e = checkDates(f, zk().plans); if (e.error) { document.getElementById('zerr').textContent = e.error; return true; } }
      const p = f.id ? plan(f.id) : { id: c.uid(), lines: [], payments: [], createdAt: new Date().toISOString() };
      Object.assign(p, { name: f.name.trim(), versionId: f.versionId || null, start: f.versionId ? f.start : '', end: f.versionId ? f.end : '' });
      if (f.carryFrom) { const src = plan(f.carryFrom); p.carryIn = src.carryOut; src.consumed = true; }
      if (!f.id) zk().plans.push(p);
      Z.planId = p.id; await c.persist(); c.sheet(''); c.toast('Plan saved'); if (c.route() === 'zakat' || c.route() === 'zplan') c.render(); else c.go('zplan'); return true;
    }
    case 'zplanmenu': { const p = plan(id); c.sheet(`<div class="row"><h2 class="sp">${esc(p.name)}</h2>${closeBtn}</div>${p.closed ? `<button class="btn sec block" data-act="zreopen" data-id="${id}">Reopen plan</button><br><br>` : `<button class="btn sec block" data-act="zclose" data-id="${id}">Close plan and carry balance forward</button><br><br>`}<button class="btn sec block" data-act="zclone" data-id="${id}">Clone as a new draft</button><br><br><button class="btn warn block" data-act="zdelplan" data-id="${id}">Delete plan</button>`); return true; }
    case 'zclose': { const p = plan(id), T = planTotals(p, dueOf(p), giveOf(p)); if (!confirm(`Close “${p.name}”? Balance to carry forward: ${m(T.remaining)}. Its dates stay reserved so plans never overlap.`)) return true; p.closed = true; p.carryOut = T.remaining; p.consumed = false; await c.persist(); c.sheet(''); c.render(); return true; }
    case 'zreopen': { const p = plan(id); p.closed = false; p.carryOut = 0; await c.persist(); c.sheet(''); c.render(); return true; }
    case 'zclone': { const p = plan(id); let n = p.name + ' copy', i = 2; while (zk().plans.some(x => x.name === n)) n = p.name + ' copy ' + i++; const q = { id: c.uid(), name: n, versionId: null, start: '', end: '', lines: p.lines.map(l => ({ ...l, id: c.uid(), created: today() })), payments: [], createdAt: new Date().toISOString() }; zk().plans.push(q); Z.planId = q.id; await c.persist(); c.sheet(''); c.toast('Cloned as a draft. Link it to a version and set dates.'); c.render(); return true; }
    case 'zdelplan': { const p = plan(id); if (!confirm(`Delete “${p.name}” and its ${p.payments.length} payment${p.payments.length === 1 ? '' : 's'}? This cannot be undone.`)) return true; S.zakat.plans = S.zakat.plans.filter(x => x.id !== id); await c.persist(); c.sheet(''); Z.tab = 'plans'; c.go('zakat'); return true; }
    case 'zaddline': ZF = { kind: 'line', planId: id, purpose: 'poor', planned: '', remind: 'none' }; c.sheet(lineSheet()); return true;
    case 'zeditline': { const l = plan(id).lines.find(x => x.id === el.dataset.line); if (!l) return true; ZF = { kind: 'line', planId: id, id: l.id, purpose: l.purpose, recipient: l.recipient, planned: l.planned / 100, target: l.target, remind: l.remind || 'none', notes: l.notes }; c.sheet(lineSheet()); return true; }
    case 'zsaveline': {
      const f = ZF, p = plan(f.planId), amt = toMinor(f.planned); if (amt <= 0) { document.getElementById('zerr').textContent = 'Enter a planned amount.'; return true; }
      const l = f.id ? p.lines.find(x => x.id === f.id) : { id: c.uid(), created: today() }; Object.assign(l, { purpose: f.purpose, recipient: (f.recipient || '').trim(), planned: amt, target: f.target || '', remind: f.remind || 'none', notes: f.notes || '' });
      if (!f.id) p.lines.push(l); await c.persist(); c.sheet(''); c.render(); return true;
    }
    case 'zdelline': { const p = plan(ZF.planId); if (!confirm('Delete this line? Its payments stay and become unplanned.')) return true; p.payments.forEach(x => { if (x.lineId === ZF.id) x.lineId = null; }); p.lines = p.lines.filter(x => x.id !== ZF.id); await c.persist(); c.sheet(''); c.render(); return true; }
    case 'zaddpay': { const p = plan(id); if (!p.lines.length && !p.payments.length) { /* allowed: unplanned */ } ZF = { kind: 'pay', planId: id, lineId: el.dataset.line || '', amount: '', date: today(), via: 'UPI' }; c.sheet(paySheet()); dateWarn(); return true; }
    case 'zeditpay': { const p = plan(id), x = p.payments.find(y => y.id === el.dataset.pay); ZF = { kind: 'pay', planId: id, id: x.id, lineId: x.lineId || '', amount: x.amount / 100, date: x.date, recipient: x.recipient, via: x.via, note: x.note }; c.sheet(paySheet()); dateWarn(); return true; }
    case 'zrest': { ZF.amount = el.dataset.left; const i = document.getElementById('zamt'); if (i) i.value = ZF.amount; return true; }
    case 'zsavepay': {
      const f = ZF, p = plan(f.planId), amt = toMinor(f.amount); if (amt <= 0) { document.getElementById('zerr').textContent = 'Enter the amount paid.'; return true; } if (!f.date) { document.getElementById('zerr').textContent = 'Choose the date.'; return true; }
      const x = f.id ? p.payments.find(y => y.id === f.id) : { id: c.uid() }; Object.assign(x, { lineId: f.lineId || null, amount: amt, date: f.date, recipient: (f.recipient || '').trim(), via: f.via || 'UPI', note: f.note || '' });
      if (!f.id) p.payments.push(x); await c.persist(); c.sheet(''); c.toast('Payment saved'); c.render(); return true;
    }
    case 'zdelpay': { const p = plan(ZF.planId); if (!confirm('Delete this payment?')) return true; p.payments = p.payments.filter(x => x.id !== ZF.id); await c.persist(); c.sheet(''); c.render(); return true; }
  }
  return false;
}
export function input(t) {
  if (t.dataset.zf && ZF) {
    ZF[t.dataset.zf] = t.value;
    if (t.hasAttribute('data-zdate')) { const h = document.getElementById(t.dataset.zf === 'start' ? 'zh1' : 'zh2'); if (h) h.textContent = hijri(t.value); planCheck(); }
    if (t.hasAttribute('data-zdatepay')) dateWarn();
  }
}
export async function change(t) {
  const S = c.S();
  if (t.hasAttribute('data-zen')) { cfg().enabled = t.checked; await c.persist(); c.render(); return true; }
  if (t.dataset.zr) {
    const tgt = t.dataset.zt === 'settings' ? cfg() : calcOf(t.dataset.zt)?.rules; if (!tgt) return true;
    const k = t.dataset.zr; tgt[k] = ['investPct'].includes(k) ? Number(t.value) : t.value;
    if (k === 'school' && PRESETS[t.value]) Object.assign(tgt, PRESETS[t.value]);
    else if (k !== 'school' && ['jewellery', 'insurance', 'retirement'].includes(k) && PRESETS[tgt.school] && PRESETS[tgt.school][k] !== t.value) tgt.school = 'custom';
    await c.persist(); c.render(); if (t.dataset.zt !== 'settings') c.sheet(rulesSheet(t.dataset.zt)); return true;
  }
  if (t.dataset.zplansel !== undefined && t.hasAttribute('data-zplansel')) { Z.planId = t.value; c.render(); return true; }
  if (t.hasAttribute('data-zcalcsel')) { Z.calcVer = t.value; c.render(); return true; }
  if (t.dataset.zc) { const k = calcOf(Z.calcVer || enabledVersions().slice(-1)[0]?.id); if (k) { k[t.dataset.zc] = t.value; await c.persist(); c.render(); } return true; }
  if (t.dataset.zgive) {
    const id = Z.calcVer && calcOf(Z.calcVer) ? Z.calcVer : enabledVersions().slice(-1)[0]?.id, k = calcOf(id); if (!k) return true;
    const v = String(t.value).trim(), key = 'give:' + t.dataset.zgive; if (v === '') delete k.overrides[key]; else { const n = parseFloat(v); if (isNaN(n)) return true; k.overrides[key] = Math.max(0, Math.min(100, n)); }
    await c.persist(); c.render(); return true;
  }
  if (t.dataset.zpct) {
    const id = Z.calcVer && calcOf(Z.calcVer) ? Z.calcVer : enabledVersions().slice(-1)[0]?.id, k = calcOf(id); if (!k) return true;
    const v = String(t.value).trim(); if (v === '') delete k.overrides[t.dataset.zpct]; else { const n = parseFloat(v); if (isNaN(n)) return true; k.overrides[t.dataset.zpct] = Math.max(0, Math.min(100, n)); }
    await c.persist(); c.render(); return true;
  }
  if (t.dataset.zf && ZF) {
    if (t.dataset.zf === 'versionId' && ZF.kind === 'plan') {
      const k = calcOf(t.value); if (k && !ZF.start) { ZF.start = k.zakatDate || ver(t.value).asOf; ZF.end = addDays(ZF.start, 353); }
      if (!t.value) { ZF.start = ''; ZF.end = ''; }
    }
    if (t.hasAttribute('data-zrefresh')) { refreshSheet(); if (ZF.kind === 'plan') planCheck(); }
    return true;
  }
  return false;
}
export function reset() { ZF = null; }
