// Friends and family loans (route set-loans): money lent to or borrowed from friends and family, tagged by email.
// Loans live in a shared ledger on the server (supabase/loans.sql) so both people see the same loan. That ledger is NOT
// end-to-end encrypted like the rest of Worthy; the screen says so. Hidden unless the admin feature flag "loans" is on.
import { Cloud } from './sync.js';
import { flag } from './flags.js';
import * as L from './loans.js';
import { CURRENCIES } from './catalog.js';
import { SUPABASE_URL, SUPABASE_ANON_KEY } from './config.js';

let c = null, st = fresh();
function fresh() { return { loaded: false, me: '', loans: [], blocks: [], err: '', busy: false, view: '', plan: [], filter: 'open' }; }
export const visible = () => flag('loans');
const esc = s => String(s ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
const $ = s => document.querySelector(s);
const val = s => ($(s)?.value ?? '').trim();
const NOT_READY = 'Loans are not set up on the server yet. Please try again later.';
const friendly = e => /relation .* does not exist|function .* does not exist|schema cache|PGRST20\d/.test(e?.message || '') ? NOT_READY : (e?.message || 'Something went wrong');
const dDate = s => s ? new Date(s + (s.length === 10 ? 'T00:00:00' : '')).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '';
const money = (n, cur) => { try { return new Intl.NumberFormat(cur === 'INR' ? 'en-IN' : 'en-US', { style: 'currency', currency: cur, maximumFractionDigits: 2 }).format(n); } catch { return cur + ' ' + n; } };
const today = () => new Date().toISOString().slice(0, 10);
const loanById = id => st.loans.find(l => l.id === id);

export function init(ctx) { c = ctx; }
export function reset() { st = fresh(); }
export function summary() {
  if (!st.loaded) return 'Money lent to or borrowed from friends and family';
  const t = L.totals(st.loans), k = Object.keys(t); if (!k.length) return 'Nothing open';
  const cur = t.INR ? 'INR' : k[0]; return 'You owe ' + money(t[cur].owe, cur) + ' · you are owed ' + money(t[cur].owed, cur);
}

async function load(quiet) {
  try { const r = await Cloud.rpc('loan_list'); st = { ...st, loaded: true, me: r.me, loans: r.loans || [], err: '', blocks: await Cloud.rpc('loan_blocks').catch(() => st.blocks) }; }
  catch (e) { st = { ...st, loaded: true, err: friendly(e) }; }
  if (c.route() === 'set-loans' && !quiet) c.render(); else if (c.route() === 'set-loans') c.render();
}
async function run(fn, done) {
  try { await fn(); await load(); if (done) c.toast(done); return true; } catch (e) { c.toast(friendly(e)); return true; }
}

const chip = l => { const s = L.STATUS(l); return `<span class="chip ${s === 'Disputed' || L.isOverdue(l, today()) ? 'warn' : ''}">${L.isOverdue(l, today()) && s !== 'Disputed' ? 'Overdue' : s}</span>`; };
const person = email => `<b>${esc(email)}</b>`;

function homeView() {
  const t = L.totals(st.loans), cur = Object.keys(t);
  const sums = cur.length ? cur.map(k => `<div class="row" style="gap:12px"><div class="card sp" style="flex:1"><small class="mut">You owe</small><div><b>${money(t[k].owe, k)}</b></div></div><div class="card sp" style="flex:1"><small class="mut">You are owed</small><div><b>${money(t[k].owed, k)}</b></div></div></div>`).join('') : '<p class="mut" style="margin:0">No open loans. Tap “Add a loan” to record one.</p>';
  const people = L.byPerson(st.loans.filter(l => st.filter === 'all' || l.status === 'open'));
  const nw = cur.map(k => `<li>${k}: money lent to others ${money(t[k].owed, k)} (Business and receivables) · borrowed from family or friends ${money(t[k].owe, k)} (Personal dues and other)</li>`).join('');
  return `${st.err ? `<div class="banner"><span class="sp">${esc(st.err)}</span></div>` : ''}
  <div class="card"><div class="row" style="justify-content:space-between;align-items:center"><h3 style="margin:0">Friends and family loans</h3><button class="btn" data-act="lnnew">Add a loan</button></div>
  <div style="margin-top:12px;display:grid;gap:8px">${sums}</div>
  <p class="mut" style="margin:12px 0 0">Loans are shared with the person you tag, so you both see the same balance. Unlike the rest of Worthy, loan details are stored so that both of you can read them, not encrypted on your device. Emails we send never include amounts.</p></div>
  <div class="card"><div class="row" style="justify-content:space-between;align-items:center"><h3 style="margin:0">People</h3>
  <span><button class="selchip ${st.filter === 'open' ? 'on' : ''}" data-act="lnfilter" data-id="open">Open</button> <button class="selchip ${st.filter === 'all' ? 'on' : ''}" data-act="lnfilter" data-id="all">All</button></span></div>
  ${!st.loaded ? '<p class="mut">Loading…</p>' : people.length ? people.map(p => `<button class="srow" data-act="lnperson" data-id="${esc(p.email)}"><span class="sp"><b>${esc(p.email)}</b><small>${p.loans.length} ${p.loans.length === 1 ? 'loan' : 'loans'}${Object.entries(p.net).filter(([, v]) => v).map(([k, v]) => ' · ' + (v > 0 ? 'owes you ' : 'you owe ') + money(Math.abs(v), k)).join('')}</small></span><span class="chev" aria-hidden="true">›</span></button>`).join('') : '<p class="mut" style="margin:8px 0 0">Nobody yet.</p>'}</div>
  ${nw ? `<div class="card"><h3 style="margin-top:0">For your net worth</h3><p class="mut" style="margin-top:0">Loans are not added to your net worth on their own. If you want them counted, add these as items when you update your values:</p><ul class="feat" style="margin:0">${nw}</ul></div>` : ''}
  ${st.blocks.length ? `<div class="card"><h3 style="margin-top:0">Blocked senders</h3>${st.blocks.map(b => `<div class="row" style="justify-content:space-between;align-items:center;padding:4px 0"><span>${esc(b)}</span><button class="btn ghost" data-act="lnunblock" data-id="${esc(b)}">Unblock</button></div>`).join('')}</div>` : ''}`;
}

function personView(email) {
  const loans = st.loans.filter(l => l.other === email), p = L.byPerson(loans)[0];
  const joined = loans[0]?.other_joined;
  return `<div class="card"><h3 style="margin:0">${person(email)}</h3>
  <p class="mut" style="margin:4px 0 0">${Object.entries(p?.net || {}).filter(([, v]) => v).map(([k, v]) => (v > 0 ? 'Owes you ' : 'You owe ') + money(Math.abs(v), k)).join(' · ') || 'Nothing open'}${joined ? '' : ' · Not on Worthy yet. We email them a few reminders to join.'}</p>
  <div class="row" style="gap:8px;margin-top:12px"><button class="btn" data-act="lnnew" data-id="${esc(email)}">Add a loan with them</button><button class="btn ghost" data-act="lnblock" data-id="${esc(email)}">Block</button></div></div>
  ${loans.map(l => `<button class="card srow" style="width:100%;text-align:left" data-act="lnopen" data-id="${l.id}"><span class="sp"><b>${l.role === 'lender' ? 'You lent' : 'You borrowed'} ${money(l.amount, l.currency)}</b><small>${dDate(l.start_date)} · balance ${money(l.balance, l.currency)}${l.next_due ? ' · next due ' + dDate(l.next_due) : ''}</small></span>${chip(l)}</button>`).join('')}`;
}

function loanView(l) {
  const lender = l.role === 'lender', open = l.status === 'open';
  const pays = l.payments.map(p => `<div style="border-top:1px solid var(--line);padding:8px 0"><div class="row" style="justify-content:space-between"><span><b>${money(p.amount, l.currency)}</b> · ${dDate(p.paid_on)}<br><small class="mut">Recorded by ${p.by === st.me ? 'you' : esc(p.by)}${p.note ? ' · ' + esc(p.note) : ''}</small></span>${p.disputed_by ? '<span class="chip warn">Disputed</span>' : ''}</div>
    ${p.disputed_by && p.dispute_note ? `<small class="mut">${esc(p.dispute_note)}</small><br>` : ''}
    ${p.by === st.me ? `<button class="btn ghost" data-act="lnpremove" data-id="${p.id}">Remove</button>` : p.disputed_by ? `<button class="btn ghost" data-act="lnpclear" data-id="${p.id}">Accept it after all</button>` : `<button class="btn ghost" data-act="lnpdispute" data-id="${p.id}">This is wrong</button>`}</div>`).join('');
  const plan = l.plan.length ? `<ul class="feat" style="margin:0">${l.plan.map(q => `<li>${dDate(q.due_on)}: ${money(q.amount, l.currency)}</li>`).join('')}</ul>` : '<p class="mut" style="margin:0">No instalments planned.</p>';
  return `<div class="card"><button class="ib" data-act="lnperson" data-id="${esc(l.other)}" aria-label="Back">←</button>
  <h3 style="margin:8px 0 0">${lender ? 'You lent' : 'You borrowed'} ${money(l.amount, l.currency)} ${lender ? 'to' : 'from'} ${esc(l.other)}</h3>
  <p class="mut" style="margin:4px 0">${dDate(l.start_date)}${l.due_date ? ' · due ' + dDate(l.due_date) : ''} · recorded by ${l.mine ? 'you' : esc(l.other)} ${chip(l)}</p>
  ${!l.shared ? '<p class="err" style="min-height:0">This person has blocked you, so they cannot see this loan.</p>' : ''}
  <p style="font-size:22px;margin:8px 0"><b>${money(l.balance, l.currency)}</b> <small class="mut">left of ${money(l.amount, l.currency)}${l.written_off ? ' · written off ' + money(l.written_off, l.currency) : ''}</small></p>
  ${l.note ? `<p style="white-space:pre-wrap">${esc(l.note)}</p>` : ''}${l.link ? `<p><a href="${esc(l.link)}" target="_blank" rel="noopener noreferrer">Link to proof</a></p>` : ''}
  ${l.disputed_by ? `<div class="banner"><span class="sp">Disputed by ${l.disputed_by === st.me ? 'you' : esc(l.disputed_by)}${l.dispute_note ? ': ' + esc(l.dispute_note) : ''}. It is left out of totals until resolved.</span></div>` : ''}
  <div class="row" style="gap:8px;flex-wrap:wrap">${open ? `<button class="btn" data-act="lnpay" data-id="${l.id}">Record a payment</button>` : ''}
  ${open && !lender ? `<button class="btn ghost" data-act="lnplan" data-id="${l.id}">Plan instalments</button>` : ''}
  ${open && lender && l.shared ? `<button class="btn ghost" data-act="lnremind" data-id="${l.id}">Ask for repayment</button><button class="btn ghost" data-act="lnwriteoff" data-id="${l.id}">Write off</button>` : ''}
  ${!l.mine ? (l.disputed_by === st.me ? `<button class="btn ghost" data-act="lnundispute" data-id="${l.id}">Withdraw dispute</button>` : !l.disputed_by ? `<button class="btn ghost" data-act="lndispute" data-id="${l.id}">This is wrong</button>` : '') : ''}
  ${l.mine && (!l.payments.length || l.disputed_by) ? `<button class="btn ghost" data-act="lndelete" data-id="${l.id}">Delete</button>` : ''}</div>
  ${l.last_remind_at ? `<p class="mut" style="margin:8px 0 0">Last asked for repayment on ${dDate(l.last_remind_at)}.</p>` : ''}</div>
  <div class="card"><h3 style="margin-top:0">Instalments</h3>${plan}</div>
  <div class="card"><h3 style="margin-top:0">Payments</h3>${pays || '<p class="mut" style="margin:0">No payments yet.</p>'}</div>`;
}

export function screen() {
  const back = `<div class="topbar"><button class="ib big" data-act="${st.view ? 'lnhome' : 'nav'}" data-k="settings" aria-label="Back">←</button><h1>Loans</h1></div>`;
  if (!visible()) return c.shell(`${back}<div class="card"><p class="mut" style="margin:0">This is not available right now.</p></div>`);
  if (!Cloud.active) return c.shell(`${back}<div class="card"><p class="mut" style="margin:0">Loans are shared with the friend or family member you tag, so they need Google sign-in. Sign in with Google first (More, then Google sync).</p></div>`);
  if (!st.loaded && !st.busy) { st.busy = true; load().finally(() => { st.busy = false; }); }
  let body;
  const l = st.view.startsWith('loan:') ? loanById(st.view.slice(5)) : null;
  if (l) body = loanView(l); else if (st.view.startsWith('person:')) body = personView(st.view.slice(7)); else body = homeView();
  return c.shell(back + body);
}

const curOpts = sel => [...new Set(['INR', ...CURRENCIES, ...(c.S()?.settings?.currencies || [])])].map(k => `<option ${k === sel ? 'selected' : ''}>${k}</option>`).join('');
function newSheet(email, role = 'lender') {
  return `<h3 style="margin:8px 0">Add a loan</h3>
  <label>I</label><select id="ln-role"><option value="lender" ${role === 'lender' ? 'selected' : ''}>lent money to someone</option><option value="borrower" ${role === 'borrower' ? 'selected' : ''}>borrowed money from someone</option></select>
  <label>Their email</label><input id="ln-email" type="email" inputmode="email" autocomplete="off" value="${esc(email || '')}">
  <div class="row" style="gap:8px"><div style="flex:1"><label>Amount</label><input id="ln-amount" inputmode="decimal" autocomplete="off"></div><div style="width:110px"><label>Currency</label><select id="ln-cur">${curOpts('INR')}</select></div></div>
  <div class="row" style="gap:8px"><div style="flex:1"><label>Date</label><input id="ln-start" type="date" value="${today()}"></div><div style="flex:1"><label>Due date (optional)</label><input id="ln-due" type="date"></div></div>
  <label>Note (optional)</label><input id="ln-note" maxlength="300" autocomplete="off">
  <label>Link to proof (optional)</label><input id="ln-link" type="url" inputmode="url" placeholder="https:// … from Google Drive, OneDrive and so on">
  <p class="mut">They are emailed, and if they are not on Worthy yet we send a few reminders to join. The email never shows the amount. Worthy stores no files; a link to your own Drive is fine.</p>
  <div class="err" id="err"></div><div class="row" style="gap:8px"><button class="btn block" data-act="lnsave">Save loan</button><button class="btn ghost" data-act="lnclose">Cancel</button></div>`;
}
const paySheet = l => `<h3 style="margin:8px 0">Record a payment</h3><p class="mut">Balance left: ${money(l.balance, l.currency)}. The other person is told and can mark it as wrong.</p>
  <label>Amount</label><input id="ln-amount" inputmode="decimal" autocomplete="off"><label>Date</label><input id="ln-start" type="date" value="${today()}">
  <label>Note (optional)</label><input id="ln-note" maxlength="200" autocomplete="off"><div class="err" id="err"></div>
  <div class="row" style="gap:8px"><button class="btn block" data-act="lnpaysave" data-id="${l.id}">Save payment</button><button class="btn ghost" data-act="lnclose">Cancel</button></div>`;
const planRows = () => st.plan.map((r, i) => `<div class="row" style="gap:8px;align-items:center;margin-top:6px"><input type="date" data-plan="${i}" data-f="due_on" value="${esc(r.due_on)}"><input inputmode="decimal" data-plan="${i}" data-f="amount" value="${esc(r.amount)}" style="width:110px"><button class="btn ghost" data-act="lnplandel" data-id="${i}" aria-label="Remove row">×</button></div>`).join('');
const planSheet = l => `<h3 style="margin:8px 0">Plan instalments</h3><p class="mut">${money(l.balance, l.currency)} is still owed. ${esc(l.other)} can see this plan. Reminders go out before each date.</p>
  <div class="row" style="gap:8px;align-items:end"><div style="width:90px"><label>Split in</label><input id="ln-n" type="number" min="1" max="60" value="3"></div><div style="flex:1"><label>First date</label><input id="ln-first" type="date" value="${today()}"></div><button class="btn ghost" data-act="lnplansplit" data-id="${l.id}">Split evenly</button></div>
  <div id="plan-rows">${planRows()}</div><button class="btn ghost" style="margin-top:8px" data-act="lnplanadd" data-id="${l.id}">Add a row</button>
  <div class="err" id="err"></div><div class="row" style="gap:8px"><button class="btn block" data-act="lnplansave" data-id="${l.id}">Save plan</button><button class="btn ghost" data-act="lnclose">Cancel</button></div>`;
const readPlan = () => { document.querySelectorAll('[data-plan]').forEach(e => { st.plan[+e.dataset.plan][e.dataset.f] = e.value; }); };

export async function click(a, el) {
  const id = el.dataset.id;
  switch (a) {
    case 'lnfilter': st.filter = id; c.render(); return true;
    case 'lnhome': st.view = ''; c.render(); return true;
    case 'lnperson': st.view = 'person:' + id; c.render(); return true;
    case 'lnopen': st.view = 'loan:' + id; c.render(); return true;
    case 'lnclose': c.sheet(''); return true;
    case 'lnnew': c.sheet(newSheet(id)); return true;
    case 'lnsave': {
      const l = { role: val('#ln-role'), email: val('#ln-email'), amount: val('#ln-amount'), currency: val('#ln-cur'), start: val('#ln-start'), due: val('#ln-due'), note: val('#ln-note'), link: val('#ln-link') };
      const err = L.validateLoan(l, st.me); if (err) { $('#err').textContent = err; return true; }
      el.disabled = true; el.textContent = 'Saving…';
      try { await Cloud.rpc('loan_create', { p_role: l.role, p_email: l.email, p_amount: L.num(l.amount), p_currency: l.currency, p_start: l.start, p_due: l.due || null, p_note: l.note || null, p_link: l.link || null }); c.sheet(''); st.view = 'person:' + l.email.toLowerCase(); await load(); c.toast('Loan saved. ' + l.email.toLowerCase() + ' has been emailed.'); }
      catch (e) { $('#err').textContent = friendly(e); el.disabled = false; el.textContent = 'Save loan'; }
      return true;
    }
    case 'lnpay': c.sheet(paySheet(loanById(id))); return true;
    case 'lnpaysave': {
      const amt = L.num(val('#ln-amount')); if (!(amt > 0)) { $('#err').textContent = 'Enter an amount above zero.'; return true; }
      el.disabled = true;
      try { await Cloud.rpc('loan_pay', { p_id: id, p_amount: amt, p_on: val('#ln-start') || today(), p_note: val('#ln-note') || null }); c.sheet(''); await load(); c.toast('Payment saved.'); }
      catch (e) { $('#err').textContent = friendly(e); el.disabled = false; }
      return true;
    }
    case 'lnpremove': if (confirm('Remove this payment?')) await run(() => Cloud.rpc('loan_payment_remove', { p_payment: id }), 'Payment removed.'); return true;
    case 'lnpdispute': { const n = prompt('What is wrong with this payment? (optional)'); if (n === null) return true; return run(() => Cloud.rpc('loan_payment_dispute', { p_payment: id, p_on: true, p_note: n }), 'Marked as disputed.'); }
    case 'lnpclear': return run(() => Cloud.rpc('loan_payment_dispute', { p_payment: id, p_on: false }), 'Dispute cleared.');
    case 'lndispute': { const n = prompt('What is wrong with this loan? (optional)'); if (n === null) return true; return run(() => Cloud.rpc('loan_dispute', { p_id: id, p_on: true, p_note: n }), 'Marked as disputed.'); }
    case 'lnundispute': return run(() => Cloud.rpc('loan_dispute', { p_id: id, p_on: false }), 'Dispute withdrawn.');
    case 'lndelete': if (confirm('Delete this loan for both of you?')) { const who = loanById(id)?.other; await run(() => Cloud.rpc('loan_delete', { p_id: id }), 'Loan deleted.'); st.view = 'person:' + who; c.render(); } return true;
    case 'lnremind': return run(() => Cloud.rpc('loan_remind', { p_id: id }), 'We have asked for repayment by email.');
    case 'lnwriteoff': { const l = loanById(id), v = prompt('How much do you forgive? The most you can write off is ' + l.balance, String(l.balance)); if (v === null) return true; const n = L.num(v); if (!(n > 0)) { c.toast('Enter an amount above zero.'); return true; } return run(() => Cloud.rpc('loan_writeoff', { p_id: id, p_amount: n }), 'Written off.'); }
    case 'lnblock': if (confirm('Block ' + id + '? Their new loans with you will be hidden from you and they get no more invites from you.')) await run(() => Cloud.rpc('loan_block', { p_email: id, p_on: true }), 'Blocked.'); return true;
    case 'lnunblock': return run(() => Cloud.rpc('loan_block', { p_email: id, p_on: false }), 'Unblocked.');
    case 'lnplan': { st.planLoan = id; const l = loanById(id); st.plan = l.plan.length ? l.plan.map(q => ({ due_on: q.due_on, amount: String(q.amount) })) : []; c.sheet(planSheet(l)); return true; }
    case 'lnplanadd': readPlan(); st.plan.push({ due_on: today(), amount: '' }); c.sheet(planSheet(loanById(id))); return true;
    case 'lnplandel': readPlan(); st.plan.splice(+id, 1); c.sheet(planSheet(loanById(st.planLoan))); return true;
    case 'lnplansplit': { const l = loanById(id), n = Math.max(1, Math.min(60, parseInt(val('#ln-n')) || 1)); st.plan = L.evenPlan(l.balance, n, val('#ln-first') || today()).map(r => ({ due_on: r.due_on, amount: String(r.amount) })); c.sheet(planSheet(l)); return true; }
    case 'lnplansave': {
      readPlan(); const l = loanById(id), rows = st.plan.map(r => ({ due_on: r.due_on, amount: L.num(r.amount) }));
      const err = L.validatePlan(rows, l.balance); if (err) { $('#err').textContent = err; return true; }
      el.disabled = true;
      try { await Cloud.rpc('loan_set_plan', { p_id: id, p_plan: rows }); c.sheet(''); await load(); c.toast('Plan saved.'); }
      catch (e) { $('#err').textContent = friendly(e); el.disabled = false; }
      return true;
    }
  }
  return false;
}

// Unsubscribe link from an invite email (#loan-stop=<token>): no sign-in needed. Stops invites from that sender.
export async function optout(token) {
  if (!/^[0-9a-f-]{36}$/i.test(token)) return false;
  try {
    const r = await fetch(SUPABASE_URL + '/rest/v1/rpc/loan_optout', { method: 'POST', headers: { apikey: SUPABASE_ANON_KEY, Authorization: 'Bearer ' + SUPABASE_ANON_KEY, 'Content-Type': 'application/json' }, body: JSON.stringify({ p_token: token }) });
    return r.ok && (await r.json()) === true;
  } catch { return false; }
}
