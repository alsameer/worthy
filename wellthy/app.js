// Starts the app: sign-in, passphrase, lock, routes and the frame around every screen. Screens live in the *-ui.js files.
import * as CFG from './config.js';
import { createStore, browserCache } from './store.js';
import { html, $, icon, logo, toast, dialog, closeDialog, download, field, input, select, check, plural } from './ui.js';
import { keyNote, noteText, findKey, copyText, printNote } from './recovery.js';
import { attention, isDate, age, today, nice, reminderDates } from './health.js';
import home from './home-ui.js'; import records from './records-ui.js'; import meds from './meds-ui.js'; import rx from './rx-ui.js'; import plan from './plan-ui.js';
import report from './report-ui.js'; import share from './share-ui.js'; import output from './export-ui.js'; import settings from './settings-ui.js'; import forms from './forms.js'; import dental from './dental-ui.js';

const sb = window.supabase.createClient(CFG.SUPABASE_URL, CFG.SUPABASE_ANON_KEY, { db: { schema: CFG.SCHEMA }, auth: { flowType: 'pkce', persistSession: true, detectSessionInUrl: true } });
const isOffline = e => !navigator.onLine || /failed to fetch|networkerror|load failed|network request/i.test(e?.message || '');
const api = {
  isOffline,
  async rpc(fn, args) { const { data, error } = await sb.rpc(fn, args || {}); if (error) throw Object.assign(new Error(error.message || 'Something went wrong'), { code: error.code }); return data; },
};
const screens = {}, actions = {}, after = [];
let stage = 'loading', idle, remindT, booted = false;

export const A = {
  S: createStore(api, browserCache()), CFG, flags: {}, pid: null, state: {}, sb,
  screen: (n, f) => { screens[n] = f; }, on: (n, f) => { actions[n] = f; }, after: f => { after.push(f); },
  flag: k => A.flags[k] === true,
  person: (id = A.pid) => A.S.person(id), recs: (t, id = A.pid) => A.S.of(id, t),
  has: (s, id = A.pid) => !!A.person(id)?.sections.includes(s), can: (s, id = A.pid) => !!A.person(id)?.canEdit && (!s || A.has(s, id)),
  go: h => { if (location.hash === '#/' + h) A.render(); else location.hash = '#/' + h; },
  route: () => { const [n, ...p] = location.hash.replace(/^#\/?/, '').split('/').map(decodeURIComponent); return { n: screens[n] ? n : 'home', p }; },
  render, rpc: api.rpc,
  // The passphrase again, before anything that takes data out, shares it or deletes it
  reauth: (why, ok = 'Continue') => dialog({ title: 'Enter your passphrase', body: html`<p>${why}</p>${field('Passphrase', input('pw', '', { type: 'password', required: true, auto: 'current-password', focus: true }))}`, ok, submit: async v => { if (!await A.S.check(v.pw)) throw new Error('That passphrase is not right.'); return true; } }),
  async run(f, done) { try { const r = await f(); if (done) toast(done); return r; } catch (e) { console.error(e); toast(isOffline(e) ? 'No connection. Nothing was changed.' : e.message, true); } },
  by: () => A.S.me.email, consent: (purpose, profile = null) => A.S.me.consents.find(c => c.purpose === purpose && c.profile === profile),
  // The server gets a list of dates and nothing about what they are for
  queueReminders() { clearTimeout(remindT); if (A.S.offline || !A.S.me.account.prefs.reminders) return; remindT = setTimeout(() => A.run(() => api.rpc('set_reminders', { p_dates: [...new Set(A.S.people.filter(p => p.canEdit).flatMap(p => reminderDates(A.S.of(p.id), A.S.settings.lead ?? 3)))].sort() })), 1500); },
};
for (const m of [forms, home, records, dental, meds, rx, plan, report, share, output, settings]) m(A);

// ---------------------------------------------------------------- frame
const NAV = () => [['home', 'Home'], ['records', 'Records'], ['add', 'Add'], ['dental', 'Dental'], ...(A.flag('medicines') ? [['medicines', 'Medicines']] : []), ...(A.flag('plan') ? [['plan', 'Plan']] : []), ['more', 'More']];
const TAB = { home: 'home', family: 'home', notifications: 'home', records: 'records', test: 'records', report: 'records', saved: 'records', medicines: 'medicines', prescription: 'medicines', plan: 'plan', dental: 'dental' };
const initial = n => (n || '?').trim()[0]?.toUpperCase() || '?';
export const avatar = p => html`<span class="av c${A.S.people.indexOf(p) % 5}" aria-hidden="true">${initial(p.card.name)}</span>`;
function frame(body, n) {
  const p = A.person(), cur = TAB[n] || 'more', alerts = A.state.alerts || 0;
  const sub = p && [p.card.relation, isDate(p.card.dob) && plural(age(p.card.dob), 'year'), !p.mine && `shared by ${p.owner_email}`].filter(Boolean).join(' · ');
  return html`<div class="shell"><nav class="nav" aria-label="Main"><div class="brand">${logo()}</div>
    ${NAV().map(([k, l]) => html`<button data-a="${k === 'add' ? 'add' : 'go'}" data-v="${k}" class="${k === 'add' ? 'add' : cur === k ? 'on' : ''}${k === 'dental' ? ' wide' : ''}" ${cur === k ? html`aria-current="page"` : ''}>${icon(k === 'dental' ? 'tooth' : k)}<span>${l}</span></button>`)}
    <span class="sp"></span><button class="usr" data-a="acct" aria-label="Account menu"><span class="av">${initial(A.S.me.email)}</span><span class="sp"><b>${A.S.me.email.split('@')[0]}</b><small>Signed in with Google</small></span></button></nav>
    <main class="main" id="main" tabindex="-1"><header class="hdr">${logo('mark')}${p ? html`<button class="person" data-a="people" aria-haspopup="dialog">${avatar(p)}<span class="sp"><b>${p.card.name}</b><small>${sub || (p.mine ? 'Your record' : '')}</small></span>${icon('down', 18)}</button>` : html`<span class="sp"></span>`}
      <button class="ib bell" data-a="go" data-v="notifications" aria-label="Notifications${alerts ? `, ${alerts} new` : ''}">${icon('bell')}${alerts ? html`<i>${alerts > 9 ? '9+' : alerts}</i>` : ''}</button><button class="av acct" data-a="acct" aria-label="Account menu">${initial(A.S.me.email)}</button></header>
      ${A.S.offline ? html`<div class="note warn" role="status">You are offline. You can read your records. Changes need a connection. <button class="lnk" data-a="sync">Try again</button></div>` : ''}
      ${A.S.unreadable ? html`<div class="note warn">${plural(A.S.unreadable, 'record')} could not be opened on this device. Nothing has been deleted.</div>` : ''}
      ${A.S.me.account.status === 'paused' ? html`<div class="note warn">Wellthy is paused: no emails, and people you share with cannot open your records. <button class="lnk" data-a="resume">Resume</button></div>` : ''}
      ${A.S.conflicts.length ? html`<div class="note warn">${plural(A.S.conflicts.length, 'record was', 'records were')} also changed on another device. <button class="lnk" data-a="conflict">Compare</button></div>` : ''}
      ${body}</main></div>`;
}
// Sign-in, setup and unlock look and read the same as in Worthy (app.js and styles.css there). Change both together.
const full = body => html`<main class="full" id="main"><div>${logo('mark')}${body}</div></main>`;
const welcome = () => { const [a, b] = CFG.TAGLINE.split(/ (?=Live)/); return html`<main class="full wide" id="main"><div class="split"><div class="lockup">${logo()}</div>
  <div><h1 class="hl">${a}<br><span>${b}</span></h1><p class="lead">Lab results, medicines and what is due next for your whole family. Kept private, in one place.</p></div>
  <div class="ctas"><button class="pill white" data-a="signin"><span class="g">G</span>Continue with Google</button>
  <p class="fine">Use the same Google account as ${CFG.SISTER.name}, our net worth app. Your records are encrypted on this device before they are saved, so nobody at Wellthy can read them.</p>
  <p class="fine"><a href="privacy.html">Privacy notice</a> · <a href="./">About Wellthy</a> · <a href="${CFG.SISTER.url}">Go to ${CFG.SISTER.name}</a></p></div></div></main>`; };
// The recovery key with its explanation, for copying, downloading and printing
const rkNote = key => keyNote({ key, app: CFG.APP_NAME, url: CFG.SITE_URL, about: CFG.ABOUT, holds: 'your family\'s health records', secret: 'passphrase', account: A.S.me.email, date: nice(today()), sister: CFG.SISTER });
A.keyBox = key => html`<output class="rk">${key}</output><div class="rkacts"><button type="button" class="btn sec" data-a="rkcopy" data-v="${key}">Copy</button><button type="button" class="btn sec" data-a="rksave" data-v="${key}">Download</button><button type="button" class="btn sec" data-a="rkprint" data-v="${key}">Print</button></div><p class="mut">Each one adds a short note saying what the key is for and how to use it.</p>`;
const err = html`<p class="err" role="alert" hidden></p>`;

// ---------------------------------------------------------------- before the records open
const STAGES = {
  loading: () => html`<p class="mut">Opening…</p>`,
  closed: () => html`<h1>Wellthy is not open to everyone yet</h1><p class="mut">Signed in as ${A.S.me.email}. We are opening Wellthy to a few people first. Nothing has been stored about your health.</p><button class="btn ghost block" data-a="signout">Sign out</button><p class="mut mid"><a href="${CFG.SISTER.url}">Go to ${CFG.SISTER.name}</a></p>`,
  setup: () => html`<span class="step">Step 1 of 3</span><h1>Set your passphrase</h1><p class="mut">Signed in as ${A.S.me.email}. Your data is encrypted on this device with this passphrase before it is saved. Google sign-in alone cannot open it, and neither can we. ${CFG.SISTER.name} has its own passphrase: you can use the same words, but changing one does not change the other.</p>
    <form data-f="setup">${field('Passphrase (10+ characters)', input('pw', '', { type: 'password', required: true, auto: 'new-password', focus: true }))}<div class="meter"><i id="meter"></i></div>${field('Confirm passphrase', input('pw2', '', { type: 'password', required: true, auto: 'new-password' }))}
    ${check('ok', html`I have read the <a href="privacy.html" target="_blank">privacy notice</a>, I am 18 or older, and I agree to Wellthy storing my encrypted health records in ${CFG.DATA_REGION}.`)}${check('rem', 'Email me when something is due (optional)', false, 'The email only says that you have a reminder. You can change this at any time.')}
    ${err}<button class="btn gold block">Continue</button><button type="button" class="btn ghost block" data-a="signout">Sign out</button></form>`,
  recovery: () => html`<span class="step">Step 2 of 3</span><h1>Save your recovery key</h1><p class="mut">If you forget your passphrase, this key is the only other way in. <b>If you lose both, nobody can recover your data, including us.</b></p>
    ${A.keyBox(A.state.rk)}<form data-f="recovery">${check('saved', 'I have saved it somewhere safe')}${err}<button class="btn gold block">Continue</button></form>`,
  first: () => html`<span class="step">Step 3 of 3</span><h1>Whose record is first?</h1><p class="mut">Most people start with their own. You can add family members later.</p><form data-f="first">${personFields({}, 'self')}${err}<button class="btn gold block">Start</button></form>
    ${A.state.invitesIn?.length ? html`<p class="mut">Someone invited you to a record. You can also <button class="lnk" data-a="skipfirst">open the invitation first</button>.</p>` : ''}<p class="mut mid">Moving from another Wellthy account? <button class="lnk" data-a="import">Import an export file</button></p>`,
  lock: () => html`<h1>Unlock your data</h1><p class="mut">Signed in as ${A.S.me.email}. Enter your ${A.state.useRec ? 'recovery key' : 'passphrase'} to open it on this device.</p>${A.S.offline ? html`<div class="note warn">You are offline. You can open the copy saved on this device.</div>` : ''}
    <form data-f="unlock">${A.state.useRec ? field('Recovery key', input('rk', '', { required: true, focus: true, auto: 'off' })) : field('Passphrase', input('pw', '', { type: 'password', required: true, auto: 'current-password', focus: true }))}${err}<button class="btn gold block">Unlock</button></form>
    <p class="mut mid"><button class="lnk" data-a="userec">${A.state.useRec ? 'Use my passphrase' : 'Forgot passphrase? Use recovery key'}</button></p><button class="btn ghost block" data-a="signout">Sign out</button>`,
  failed: () => html`<h1>Wellthy could not open</h1><p class="mut">${A.state.error}</p><button class="btn gold block" data-a="retry">Try again</button><button class="btn ghost block" data-a="signout">Sign out</button>`,
};
export const personFields = (c, kind) => html`${field('Name', input('name', c.name, { required: true, auto: 'off' }), 'As it is usually printed on their reports')}
  <div class="two">${field('Date of birth', input('dob', c.dob, { type: 'date', max: today() }))}${field('Sex', select('sex', c.sex, [['', 'Not set'], ['female', 'Female'], ['male', 'Male'], ['other', 'Other']]))}</div>${kind === 'self' ? '' : field('Relation to you', input('relation', c.relation, { list: ['Spouse', 'Son', 'Daughter', 'Father', 'Mother', 'Brother', 'Sister', 'Grandparent', 'Other'] }))}`;

let lastRoute = '';
function render() {
  document.documentElement.dataset.theme = A.S.settings.theme || 'auto'; const app = $('#app');
  if (stage !== 'open') { app.innerHTML = stage === 'signin' ? welcome() : full(STAGES[stage]()); app.querySelector('[autofocus]')?.focus(); return; }
  if (!A.person()) A.pid = (A.S.people.find(p => p.mine) || A.S.people[0])?.id || null;
  const { n, p } = A.route(), key = location.hash + A.pid; after.length = 0;
  A.state.alerts = (A.state.invitesIn?.length || 0) + (A.state.ready?.length || 0) + A.S.people.reduce((t, x) => t + attention(A.S.of(x.id)).filter(i => i.late).length, 0);
  const y = scrollY; app.innerHTML = frame(!A.pid && !['settings', 'more', 'notifications', 'export', 'security', 'privacy', 'account', 'invites'].includes(n) ? html`<div class="card empty"><h2>No records yet</h2><p>Add yourself or a family member to begin.</p><button class="btn" data-a="addperson">Add a person</button></div>` : screens[n](...p), n);
  for (const f of after) f(); if (key !== lastRoute) { scrollTo(0, 0); if (lastRoute) $('#main').focus?.({ preventScroll: true }); } else scrollTo(0, y); lastRoute = key;
  document.title = ($('#main h1')?.textContent || 'Home') + ' · ' + CFG.APP_NAME;
}
// Not while a report is being checked: its own draft saves would redraw the page under the person's finger or cursor
A.S.onChange = () => { if (stage === 'open') { if (!(A.route().n === 'report' && A.state.rep?.stage === 'review')) render(); A.queueReminders(); } };
const setStage = s => { stage = s; render(); };

async function boot() {
  setStage('loading');
  try {
    const { data } = await sb.auth.getSession(), last = Number(localStorage.getItem('wellthy.used') || 0);
    if (data.session && last && Date.now() - last > 30 * 864e5) { await sb.auth.signOut({ scope: 'local' }); return setStage('signin'); }    // 30 days unused: sign in again
    if (!data.session && navigator.onLine) return setStage('signin');
    localStorage.setItem('wellthy.used', Date.now());
    A.flags = await api.rpc('get_flags').then(f => { localStorage.setItem('wellthy.flags', JSON.stringify(f)); return f; }).catch(e => { if (!isOffline(e)) throw e; return JSON.parse(localStorage.getItem('wellthy.flags') || '{}'); });
    await A.S.start().catch(e => { if (!data.session) { setStage('signin'); throw null; } throw e; });
    if (!A.S.me.account) return setStage(A.S.me.may_join ? 'setup' : 'closed'); setStage('lock');
  } catch (e) { if (!e) return; console.error(e); A.state.error = isOffline(e) ? 'There is no connection, and this device has no saved copy yet.' : e.message; setStage('failed'); }
}
async function opened() {
  A.state.useRec = false; await A.checkInvites(); booted = true;
  if (!A.S.people.length && !A.state.skipFirst) return setStage('first'); await A.S.remove([...A.S.recs.values()].filter(r => r.type === 'draft' && r.until < today() && A.can(r.s, r.p))).catch(() => { });
  if (!location.hash || /error|code=/.test(location.hash)) history.replaceState(null, '', location.pathname + '#/home'); setStage('open'); A.queueReminders(); bump(); A.takeShared?.();
}
A.checkInvites = async () => { if (A.S.offline) return; try { const l = await api.rpc('list_invites'); A.state.invitesIn = l.in; A.state.invitesOut = l.out; A.state.ready = l.out.filter(i => i.status !== 'pending'); } catch (e) { console.warn(e.message); } };
function lock(why) { closeDialog(); A.S.lock(); A.state = {}; $('#print').innerHTML = ''; setStage('lock'); if (why) toast(why); }
// Locks after a quiet spell, also when the phone was asleep meanwhile
let used = Date.now(); const bump = () => { used = Date.now(); };
idle = setInterval(() => { if (A.S.unlocked && stage === 'open' && Date.now() - used > (A.S.settings.lockMin || 10) * 6e4) lock('Locked after a quiet spell'); }, 5000);
for (const e of ['pointerdown', 'keydown', 'scroll']) addEventListener(e, () => { if (Date.now() - used < (A.S.settings.lockMin || 10) * 6e4) bump(); }, { passive: true });
const sync = async () => { if (stage !== 'open') return; await A.checkInvites(); await A.S.refresh(); };
setInterval(() => { if (!document.hidden) sync().catch(() => { }); }, 12e4); document.addEventListener('visibilitychange', () => { if (!document.hidden) sync().catch(() => { }); }); addEventListener('online', () => sync().catch(() => { })); addEventListener('offline', () => { if (stage === 'open') { A.S.offline = true; render(); } });

const FORMS = {
  async setup(v) { if (v.pw.length < 10) throw new Error('Use at least 10 characters.'); if (v.pw !== v.pw2) throw new Error('The two passphrases are not the same.'); if (!v.ok) throw new Error('Please read the notice and tick the box to continue.'); A.state.rk = await A.S.setup(v.pw, CFG.NOTICE_VERSION, v.rem, Intl.DateTimeFormat().resolvedOptions().timeZone); await A.S.refresh(true); setStage('recovery'); },
  async recovery(v) { if (!v.saved) throw new Error('Tick the box once the key is saved.'); A.state.rk = null; await A.S.saveSettings({ rk: today() }).catch(() => { }); await opened(); },
  async first(v) { if (!v.name) throw new Error('Please enter a name.'); A.pid = await A.S.addPerson(v, 'self', CFG.NOTICE_VERSION); await opened(); },
  async unlock(v) { try { await A.S.unlock(v.rk ?? v.pw, !!v.rk); } catch (e) { A.S.lock(); if (e.name === 'OperationError') throw new Error(!v.rk ? 'That passphrase is not right.' : findKey(v.rk, 4) ? `That is a ${CFG.SISTER.name} recovery key. Wellthy has its own.` : 'That recovery key is not right.'); throw e; } const rec = !!v.rk; await opened(); if (rec && stage === 'open') { A.go('security'); toast('Choose a new passphrase now'); } },
};
Object.assign(actions, {
  go: v => A.go(v), lock: () => lock(), sync: () => A.run(sync), retry: boot, add: () => A.addSheet(),
  signin: () => A.run(async () => { const { error } = await sb.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: location.origin + location.pathname } }); if (error) throw error; }),
  // "local" matters: the login is shared, and signing out here must not end the person's other sessions
  signout: async () => { await sb.auth.signOut({ scope: 'local' }).catch(() => { }); await A.S.wipe(); localStorage.removeItem('wellthy.used'); A.state = {}; setStage('signin'); },
  userec: () => { A.state.useRec = !A.state.useRec; render(); }, skipfirst: () => { A.state.skipFirst = true; location.hash = '#/invites'; setStage('open'); },
  rkcopy: async k => { const ok = await copyText(noteText(rkNote(k))); toast(ok ? 'Key and note copied' : 'Could not copy. Use Download or Print.', !ok); },
  rksave: k => download('wellthy-recovery-key.txt', noteText(rkNote(k)), 'text/plain'), rkprint: k => printNote(rkNote(k)),
  acct: () => dialog({ title: 'Account', cancel: null, body: html`<div class="row"><span class="av">${initial(A.S.me.email)}</span><span class="sp"><b>${A.S.me.email}</b><br><small>${A.S.offline ? 'Offline' : A.S.syncedAt ? `Up to date at ${A.S.syncedAt.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}` : 'Signed in with Google'}</small></span></div>
    <div class="acts"><button type="button" class="btn sec block" data-a="syncnow" data-close>Sync now</button><button type="button" class="btn sec block" data-a="lock">Lock now</button><button type="button" class="btn ghost block" data-a="go" data-v="more" data-close>More and settings</button><button type="button" class="btn ghost block" data-a="signout" data-close>Sign out</button></div>` }),
  syncnow: () => A.run(sync, 'Up to date'),
  resume: () => A.run(async () => { await api.rpc('set_paused', { p: false }); await A.S.start(); render(); }, 'Wellthy is running again'),
});
A.lockNow = lock; A.boot = boot; A.setStage = setStage; A.opened = opened;

const fire = (el, ev) => { const f = actions[el.dataset.a || el.dataset.c]; if (f) f(el.dataset.v, el, ev); };
document.addEventListener('click', e => { const b = e.target.closest('[data-a]'); if (b && !b.disabled) { if (b.tagName === 'A') e.preventDefault(); fire(b, e); } });
document.addEventListener('change', e => { if (e.target.dataset?.c) fire(e.target, e); });
// The same strength bar as Worthy's
const strength = p => Math.min(4, (p.length >= 8) + (p.length >= 12) + (/[A-Z]/.test(p) && /[a-z]/.test(p)) + (/\d/.test(p) && /[^A-Za-z0-9]/.test(p)));
document.addEventListener('input', e => { const m = $('#meter'); if (!m || e.target.name !== 'pw') return; const n = strength(e.target.value); m.style.width = n * 25 + '%'; m.style.background = ['#B45309', '#B45309', '#E3B450', '#4FA37C', '#7fe0b0'][n]; });
document.addEventListener('submit', async e => {
  const f = e.target.closest('[data-f]'); if (!f) return; e.preventDefault(); const { values } = await import('./ui.js'), b = f.querySelector('button:not([type=button])'), err = f.querySelector('.err'); b.disabled = true; err.hidden = true;
  try { await FORMS[f.dataset.f](values(f)); } catch (x) { console.error(x); err.textContent = isOffline(x) ? 'No connection. Please try again.' : x.message; err.hidden = false; } b.disabled = false;
});
addEventListener('hashchange', () => { if (stage === 'open') { closeDialog(); A.state.d = {}; A.state.doc = null; if (!/^#\/report/.test(location.hash)) A.dropReport(); if (!/^#\/prescription/.test(location.hash)) A.dropRx(); render(); } });
sb.auth.onAuthStateChange(e => { if (e === 'SIGNED_OUT' && booted && A.S.unlocked && stage === 'open' && navigator.onLine) lock('Please sign in again'); });
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => { });
boot();
