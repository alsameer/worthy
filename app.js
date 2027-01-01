import { Vault } from './vault.js';
import { Cloud, configured } from './sync.js';
import { buildTemplate, exportVersion, parseWorkbook } from './excel.js';
import { CATALOG, LIABILITIES, ALL, OWNERS, LIQ, CURRENCIES, PURITY, spec, groupedCats, applyCustom, BASE_CURRENCIES } from './catalog.js';
import { toMinor, itemValue, totals, byCategory, fmt, purityFactor, metalRate, fxRate } from './calc.js';

import * as ZK from './zakat-ui.js';
import * as INS from './insurance-ui.js';
import * as ZAKAT from './zakat.js';
import * as INSMOD from './insurance.js';
import * as LG from './logins-ui.js';
import * as IAM from './iam-ui.js';
import * as SP from './support-ui.js';
import * as LN from './loans-ui.js';
import { flag, onFlags } from './flags.js';
import { Stats } from './stats.js';
import { keyNote, noteText, findKey, copyText, printNote } from './recovery.js';

const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const uid = () => Math.random().toString(36).slice(2, 10);
const today = () => new Date().toISOString().slice(0, 10);
const APP_VERSION = '1.4', APP_URL = 'https://worthy.co.in';
const dt = iso => { const d = new Date(iso + 'T00:00:00'); return isNaN(d) ? iso : d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }); };
const plural = (n, one, many) => n + ' ' + (n === 1 ? one : many);
const COLORS = ['#006845', '#E3B450', '#06392A', '#4FA37C', '#B45309', '#8CC9A9', '#C9962B', '#2F7F5E', '#D98B4B', '#A8D5BD', '#7A6A2E', '#5C6F66', '#3E8E6D', '#F0C860'];

const DEFAULT_RATES = () => ({ fetchedAt: null, source: 'Manual values (live rates not fetched)', fx: { USD: 85, EUR: 92, GBP: 107, AED: 23.1, SGD: 63, CAD: 61, AUD: 55, JPY: 0.56, CHF: 95 }, metal: { gold: 12500, silver: 150, platinum: 3300 }, premium: { gold: 0, silver: 0, platinum: 0 }, over: {} });
let S = null;           // decrypted app state
let route = 'welcome', W = null; // W = working copy of version being edited
const STARTERS = [['Savings account', 'asset', 'Cash and bank', 'Savings account'], ['Fixed deposit', 'asset', 'Deposits', 'Bank fixed deposit'], ['Interest to give away', 'asset', 'Interest to give away', 'Savings account interest'], ['EPF', 'asset', 'Retirement', 'EPF'], ['PPF', 'asset', 'Retirement', 'PPF'], ['Gold jewellery', 'asset', 'Gold and precious metals', 'Gold jewellery'], ['Stocks', 'asset', 'Equity', 'Indian stocks'], ['Mutual funds', 'asset', 'Mutual funds and ETFs', 'Equity fund'], ['Home', 'asset', 'Real estate', 'Primary home'], ['Car', 'asset', 'Vehicles', 'Car'], ['Home loan', 'liability', 'Home and property loans', 'Home loan'], ['Car loan', 'liability', 'Vehicle loans', 'Car loan'], ['Credit card', 'liability', 'Personal and consumer credit', 'Credit card outstanding']];
let picked = new Set(['Savings account']), allocView = 'cat';
let initErr = '', hideSheetFn = null, unlockedAt = 0, hiddenAt = 0;
const newState = () => { const st = { settings: { fmt: 'in', blur: false, showPersonal: false, hiddenCats: [], lastBackup: null, currencies: BASE_CURRENCIES.slice(), customOwners: [], customCats: [], customSubs: {}, recent: [] }, versions: [], pinned: null, rates: DEFAULT_RATES() }; ZK.setDefaults(st); INS.setDefaults(st); return st; };
const grp = v => { const n = Number(String(v).replace(/,/g, '')); return isNaN(n) ? v : n.toLocaleString(S?.settings.fmt === 'intl' ? 'en-US' : 'en-IN', { maximumFractionDigits: 2 }); };
const opts = () => ({ fmtStyle: S?.settings.fmt, showPersonal: S?.settings.showPersonal });
const money = (m, c) => fmt(m, { ...opts(), compact: c });
const persist = async () => { if (S?.demo) return; if (Cloud.active) Cloud.queue(S); else await Vault.save(S); };
function toast(t) { const e = $('#toast'); e.textContent = t; e.style.display = 'block'; clearTimeout(toast.t); toast.t = setTimeout(() => e.style.display = 'none', 2200); }
function goHist() { histOpen = true; go('home'); }
function go(r) { if (r === 'versions') { histOpen = true; r = 'home'; } route = r; location.hash = r; render(); }
function sheet(html) { $('#sheet').innerHTML = html ? `<div class="sheet">${html}</div>` : ''; }
const saved = () => S.versions.filter(v => v.status === 'saved').sort((a, b) => a.asOf.localeCompare(b.asOf) || a.capturedAt.localeCompare(b.capturedAt));
const latest = () => { const s = saved(); return S.pinned && s.find(v => v.id === S.pinned) || s[s.length - 1]; };
const tot = v => totals(v.items, v.rates, opts());
const ctx = { S: () => S, persist: () => persist(), money: (m, c) => money(m, c), esc, shell: b => shell(b), go: r => go(r), sheet: h => sheet(h), toast: t => toast(t), uid, today, saved: () => saved(), latest: () => latest(), render: () => render(), route: () => route };
ZK.init(ctx); INS.init(ctx); LG.init(ctx); IAM.init(ctx); SP.init(ctx, APP_VERSION); LN.init(ctx);
Stats.init({ version: APP_VERSION, mode: () => (Cloud.active ? 'cloud' : 'device'), versions: () => (S ? S.versions.filter(v => v.status === 'saved').length : 0), zakat: () => ZK.enabled() });
onFlags(() => { if (S && !['edit', 'compare'].includes(route) && !$('.sheet')) render(); });

/* ---------------- Rates ---------------- */
async function fetchRates(showMsg) {
  const r = S.rates;
  try {
    const fx = await (await fetch('https://api.frankfurter.dev/v1/latest?base=INR')).json();
    for (const c of CURRENCIES) if (c !== 'INR' && fx.rates?.[c]) r.fx[c] = 1 / fx.rates[c];
    r.fxDate = fx.date;
    let src = 'Frankfurter (ECB)';
    try {
      const usd = r.fx.USD;
      const g = async s => (await (await fetch('https://api.gold-api.com/price/' + s)).json()).price;
      const [au, ag, pt] = await Promise.all([g('XAU'), g('XAG'), g('XPT')]);
      r.metal = { gold: au * usd / 31.1035, silver: ag * usd / 31.1035, platinum: pt * usd / 31.1035 };
      src += ' + gold-api.com spot';
    } catch { toast('Metal rates unavailable, keeping last values'); }
    r.fetchedAt = new Date().toISOString(); r.source = src;
    await persist(); if (showMsg) toast('Rates updated');
  } catch { if (showMsg) toast('Could not fetch rates. Using last saved values.'); }
}
const stale = r => !r.fetchedAt || Date.now() - new Date(r.fetchedAt) > 864e5;

/* ---------------- Charts ---------------- */
function trend(vs) {
  if (vs.length < 2) return `<p class="mut">Save two or more versions to see the trend.</p>`;
  const pts = vs.map(v => ({ d: new Date(v.asOf).getTime(), n: tot(v).net, name: v.name }));
  const xs = pts.map(p => p.d), ys = pts.map(p => p.n); const x0 = Math.min(...xs), x1 = Math.max(...xs) || 1, y0 = Math.min(...ys, 0), y1 = Math.max(...ys) || 1;
  const X = d => 16 + (x1 === x0 ? 0 : (d - x0) / (x1 - x0)) * 326, Y = n => 112 - (y1 === y0 ? 0 : (n - y0) / (y1 - y0)) * 84;
  const line = pts.map(p => X(p.d) + ' ' + Y(p.n)).join(' L');
  return `<svg viewBox="0 0 358 150" width="100%" role="img" aria-label="Net worth trend"><g style="stroke:var(--line)"><line x1="8" x2="350" y1="20" y2="20"/><line x1="8" x2="350" y1="70" y2="70"/><line x1="8" x2="350" y1="120" y2="120" style="stroke:var(--field)"/></g><path d="M${line} L${X(pts[pts.length - 1].d)} 120 L${X(pts[0].d)} 120Z" fill="#E3B450" fill-opacity=".10"/><path d="M${line}" fill="none" style="stroke:var(--gt)" stroke-width="2.5" stroke-linejoin="round"/>${pts.map((p, i) => `<circle cx="${X(p.d)}" cy="${Y(p.n)}" r="${i === pts.length - 1 ? 5.5 : 4.5}" style="fill:${i === pts.length - 1 ? 'var(--gt)' : 'var(--card)'};stroke:var(--gt)" stroke-width="2"><title>${esc(p.name)}: ${money(p.n)}</title></circle>`).join('')}<g font-size="11" style="fill:var(--mut)" font-family="Inter,sans-serif"><text x="10" y="140">${dt(vs[0].asOf)}</text><text x="350" y="140" text-anchor="end">${dt(vs[vs.length - 1].asOf)}</text></g><g font-size="11.5" font-weight="600" style="fill:var(--tx)" font-family="Inter,sans-serif"><text x="${X(pts[pts.length - 1].d)}" y="${Math.max(12, Y(pts[pts.length - 1].n) - 10)}" text-anchor="end">${money(pts[pts.length - 1].n, 1)}</text></g></svg>`;
}
function spark(vs) {
  if (vs.length < 2) return '';
  const ys = vs.map(v => tot(v).net), lo = Math.min(...ys), hi = Math.max(...ys);
  const pts = ys.map((n, i) => `${i / (ys.length - 1) * 100},${hi === lo ? 15 : 27 - (n - lo) / (hi - lo) * 24}`).join(' ');
  return `<svg class="spark" viewBox="0 0 100 30" preserveAspectRatio="none" aria-hidden="true"><polyline points="${pts}" fill="none" stroke="#F0C860" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" vector-effect="non-scaling-stroke"/></svg>`;
}
function delta(cur, prev) {
  if (!prev) return '';
  const d = tot(cur).net - tot(prev).net, p = tot(prev).net ? d / Math.abs(tot(prev).net) * 100 : 0;
  return `<span class="dl ${d >= 0 ? 'up' : 'dn'}">${d >= 0 ? '+' : '−'}${money(Math.abs(d), 1)} · ${d >= 0 ? '+' : '−'}${Math.abs(p).toFixed(1)}%</span>`;
}

/* ---------------- Screens ---------------- */
function mkItem(kind, cat, sub, name, extra = {}) {
  const sp = spec(kind, cat, sub), it = { id: uid(), kind, cat, sub, name: name || sub, inst: '', owner: 'Self', share: 100, cur: 'INR', method: sp.method, liq: sp.liq, notes: '', maturity: '', ...extra };
  if (sp.method === 'metal') Object.assign(it, { metal: sp.metal, grams: 0, purity: sub === 'Gold jewellery' ? '22K' : PURITY[sp.metal][0][0], ...extra });
  else if (sp.method === 'units') Object.assign(it, { units: 0, price: 0, ...extra }); else Object.assign(it, { amount: 0, ...extra });
  return it;
}
function onboard() {
  return `<section class="card onb">${S.settings.onboarding ? '<span class="step">Step 3 of 3</span>' : ''}<h2>What do you have?</h2><p class="mut" style="margin:4px 0 12px">Tick what applies. You then type one amount for each and save your first version.</p>
  <div class="chipsel">${STARTERS.map(([n]) => `<button class="selchip ${picked.has(n) ? 'on' : ''}" data-act="starter" data-k="${esc(n)}" aria-pressed="${picked.has(n)}">${picked.has(n) ? '✓ ' : ''}${esc(n)}</button>`).join('')}</div>
  <button class="btn block" style="margin-top:14px" data-act="startgo" ${picked.size ? '' : 'disabled'}>Enter amounts (${picked.size})</button>
  <div class="two2" style="margin-top:10px">${flag('excel') ? '<button class="btn ghost" data-act="ximport">Import from Excel</button>' : ''}<button class="btn ghost" data-act="sample">Try sample data</button></div>
  <p class="mut" style="margin:12px 0 0;text-align:center"><a href="#" data-act="xltemplate">Download the Excel template</a> to fill in offline.</p></section>`;
}
const LOGO = `<img class="std" src="brand/logo-mark.svg" alt=""><img class="rev" src="brand/logo-mark-reverse.svg" alt="">`;
const logo = `<span class="logo">${LOGO}</span>`;
const LOGOFULL = `<span class="logo lw"><img class="std" src="brand/logo-full.png" alt="Worthy"><img class="rev" src="brand/logo-full-reverse.png" alt="Worthy"></span>`;
const aboutBody = () => {
  const sv = S ? S.versions.filter(v => v.status === 'saved') : [], items = S ? S.versions.reduce((a, v) => a + v.items.length, 0) : 0;
  const mode = !S ? '' : S.demo ? 'Demo (nothing is saved)' : Cloud.active ? 'Google sync, encrypted before upload' : 'Device-only, encrypted on this device';
  const sec = (h, rows) => `<section class="ab"><h3>${h}</h3>${rows}</section>`;
  const li = (h, d) => `<li><b>${h}</b><span>${d}</span></li>`;
  return `<div class="abhero">${LOGOFULL}<div><div class="gold-t">Know Your Worth. Make It Worthy.</div><div class="mut">Version ${APP_VERSION}</div></div></div>
  <p class="lead2">Worthy is a simple, private net worth tracker. You type what you own and owe, save it as a dated version, and watch your net worth move over time. Nothing is pulled from banks or brokers.</p>
  ${sec('How it works', `<ol class="steps"><li><b>Add items</b> from simple lists: Indian asset types, loans and foreign holdings. ₹ is the base currency.</li><li><b>Save a version</b> with a name and an as-of date. Update the latest one, or keep each month as its own version.</li><li><b>Compare</b> any two versions, see what changed and how your money is spread out.</li></ol>`)}
  ${sec('What is inside', `<ul class="feat">${li('Net worth and allocation', 'By category and by how quickly you can get to the money.')}${li('Versions and history', 'Overwrite, save as new, or keep a draft. The last 5 overwritten states are kept for undo.')}${li('Zakat (optional)', 'Rules by school, nisab, plans and payments. Turn it on in More > Optional modules.')}${li('Insurance and important logins', 'Policies, renewals and nominees, plus an encrypted address book of your key accounts. No documents are stored; you add a link to your own Drive or OneDrive.')}${li('Excel import and export', 'Fill a template offline, or export any version.')}${li('Currencies and rates', 'Add the currencies you hold. Live gold, silver and currency rates are fetched only when you ask.')}</ul>`)}
  ${sec('Privacy and security', `<ul class="feat">${li('Encrypted before it is stored', 'AES-256-GCM, with a key made from your password or sync passphrase. The password is never stored or sent.')}${li('Two ways to use it', 'Device-only needs no account. Google sign-in syncs only ciphertext, so neither Google nor Worthy can read your numbers.')}${li('Optional usage stats', 'Off unless you turn them on in More. Anonymous, no amounts or names, and you can delete them any time.')}${li('You hold the keys', 'Without your password or recovery key nobody can recover your data, including us.')}${li('Where outside data comes from', 'Only when you tap Fetch: currency from Frankfurter (ECB) and gold, silver and platinum spot prices from gold-api.com.')}</ul>`)}
  ${sec('Tips', `<ul class="feat">${li('Install it', 'Use your browser’s Add to Home Screen or Install to run Worthy like an app.')}${li('Keyboard (desktop)', 'In the editor, Enter or Tab moves to the next amount. N adds an item, Ctrl or Cmd + S saves, Esc closes a sheet.')}</ul>`)}
  ${S ? sec('Your data on this device', `<p class="mut" style="margin:0">${plural(sv.length, 'saved version', 'saved versions')} · ${plural(items, 'item', 'items')} across all versions<br>${esc(mode)}</p>`) : ''}
  <p class="mut" style="margin:14px 0 0"><a href="brand.html">Brand and style guide</a> · Manual entry only. No bank or broker links.</p>`;
};
function aboutSheet() {
  return `<div class="grab"></div><div class="row"><h2 class="sp">About Worthy</h2><button class="btn ghost" data-act="closesheet" aria-label="Close">✕</button></div><div class="about">${aboutBody()}</div>`;
}
const STAT_LIST = '<ul class="feat"><li>Which screens you use and roughly how long (rounded to 10 seconds a day)</li><li>Your country, worked out by the server. Your IP address is not stored</li><li>Cloud or device-only, app version, language, online or offline launch</li><li>How many versions you hold (as a range) and how many saves you made</li><li>Whether Zakat is switched on and which tools you used, as yes or no</li></ul><p class="mut">Never sent: amounts, item or version names, email, or anything you type.</p>';
function setPrivacy() {
  const on = Stats.on;
  return shell(`${subTop('Privacy and usage stats')}<div class="card"><h3>Share anonymous usage stats</h3><p class="mut" style="margin-top:0">Optional and off by default. Worthy works the same either way. Stats use a random number made on this device, not linked to your email or Google account.</p>${STAT_LIST}
  <div class="row" style="flex-wrap:wrap"><button class="btn ${on ? 'sec' : ''}" data-act="${on ? 'statsoff' : 'statson'}">${on ? 'Stop sharing and delete my stats' : 'Share anonymous stats'}</button><button class="btn ghost" data-act="statsview">See what would be sent</button></div>
  <p class="mut">You can switch this off at any time. Turning it off deletes the stats stored under this device's random number. Stats are kept for 90 days, then only combined totals remain.</p></div>
  <div class="card"><h3>Other network use</h3><p class="mut" style="margin:0">The app checks which features are enabled when it opens. That request contains no data about you. Live rates are fetched only when you tap Fetch. If you use Google sync, Worthy also records the date you last opened the app, so accounts that have been unused for a very long time can be reviewed. It never records what you did.</p></div>`);
}
function statsPrompt() {
  return `<div class="grab"></div><h2>Help improve Worthy?</h2><p class="mut">Share anonymous usage stats: which screens are used, for how long, and your country. Never amounts, names or your email. Optional, and you can switch it off any time in More, Privacy and usage stats.</p>${STAT_LIST}
  <button class="btn block" data-act="statson">Share anonymous stats</button><br><button class="btn sec block" data-act="statsno">No thanks</button>`;
}
let askTimer = null;
function maybeAsk() {
  if (askTimer || route !== 'home' || !S || S.demo || S.settings.onboarding || Stats.asked || !flag('usage_stats')) return;
  askTimer = setTimeout(() => { askTimer = null; if (route === 'home' && S && !Stats.asked && !$('.sheet') && flag('usage_stats')) sheet(statsPrompt()); }, 1500);
}
function setAbout() { return shell(`${subTop('About Worthy')}<div class="card about">${aboutBody()}</div>`); }
function welcome() {
  return `<div class="full wide"><div class="split"><div class="brandrow lockup">${LOGOFULL}</div>
  <div><h1 class="hl">Know Your Worth.<br><span>Make It Worthy.</span></h1>
  <p class="lead">Everything you own and owe, saved as dated versions. Manual entry, no bank links.</p></div>
  <div class="ctas"><button class="pill white" data-act="google"><span class="g">G</span>Continue with Google</button>
  <button class="pill line" data-act="device"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="6" y="2" width="12" height="20" rx="2"/><path d="M11 18h2"/></svg>Use on this device only</button>
  ${initErr ? `<p class="fine" style="color:#F3B27A">${esc(initErr)}</p>` : ''}<p class="fine">Google syncs across devices, and the same account opens Wellthy, our family health app. Device-only needs no account: your data stays on this device, encrypted with a password you set.</p>
  <p class="fine"><a href="#demo" data-act="demo" style="color:var(--lgold)">Try it with sample data</a> (nothing is saved)</p>
  <p class="fine"><a href="#restore" data-act="restore" style="color:var(--lgold)">Restore from an encrypted backup</a> · <a href="#about" data-act="about" style="color:var(--lgold)">About Worthy</a></p></div></div></div>`;
}
function setpw() {
  return `<div class="full"><div>${logo}<span class="step">Step 1 of 3</span><h1>Set an app password</h1><p class="mut">It encrypts your data on this device. It is never stored or sent anywhere.</p>
  <label>Password (10+ characters)</label><input id="pw1" type="password" autocomplete="new-password"><div class="bar"><i id="meter" style="width:0"></i></div>
  <label>Confirm password</label><input id="pw2" type="password" autocomplete="new-password"><div class="err" id="err"></div>
  <button class="btn gold block" style="margin-top:16px" data-act="createvault">Continue</button>
  <button class="btn ghost block" style="margin-top:8px" data-act="back">Back</button></div></div>`;
}
function cloudsetup() {
  return `<div class="full"><div>${logo}<span class="step">Step 1 of 3</span><h1>Set your passphrase</h1><p class="mut">Signed in as ${esc(Cloud.user?.email)}. Your data is encrypted on this device with this passphrase before it is saved. Google sign-in alone cannot open it, and neither can we. Wellthy has its own passphrase: you can use the same words, but changing one does not change the other.</p>
  <label>Passphrase (10+ characters)</label><input id="pw1" type="password" autocomplete="new-password"><div class="bar"><i id="meter" style="width:0"></i></div>
  <label>Confirm passphrase</label><input id="pw2" type="password" autocomplete="new-password"><div class="err" id="err"></div>
  <button class="btn gold block" style="margin-top:16px" data-act="cloudcreate">Continue</button>
  <button class="btn ghost block" style="margin-top:8px" data-act="cloudout">Sign out</button></div></div>`;
}
function cloudlock(msg) {
  return `<div class="full"><div>${logo}<h1>Unlock your data</h1><p class="mut">Signed in as ${esc(Cloud.user?.email)}. Enter your passphrase to open it on this device.</p>
  <label id="lbl">Passphrase</label><input id="pw" type="password" autocomplete="current-password" data-enter="unlock"><div class="err" id="err">${msg || ''}</div>
  <button class="btn gold block" style="margin-top:14px" data-act="cloudunlock">Unlock</button>
  <p class="mut" style="text-align:center"><a href="#" data-act="usekey" style="color:var(--lgold)">Forgot passphrase? Use recovery key</a></p>
  <button class="btn ghost block" data-act="cloudout">Sign out</button></div></div>`;
}
let RK = '';            // the recovery key on screen, kept only until the person moves on
const secretWord = () => (Cloud.active ? 'passphrase' : 'password');
const rkNote = () => keyNote({ key: RK, app: 'Worthy', url: APP_URL, about: 'A private net worth tracker. It keeps what you own and owe, saved as dated versions.', holds: 'your financial records', secret: secretWord(), account: Cloud.user?.email, deviceOnly: !Cloud.active, date: dt(today()), sister: { name: 'Wellthy', about: 'the family health app from the same makers' } });
const keyBox = () => `<div class="rk">${esc(RK)}</div><div class="rkacts"><button class="btn sec" data-act="copykey">Copy</button><button class="btn sec" data-act="savekey">Download</button><button class="btn sec" data-act="printkey">Print</button></div>
  <p class="mut">Each one adds a short note saying what the key is for and how to use it.</p>`;
function reckey(k) {
  RK = k;
  return `<div class="full"><div>${logo}<span class="step">Step 2 of 3</span><h1>Save your recovery key</h1><p class="mut">If you forget your ${secretWord()}, this key is the only other way in. <b>If you lose both, nobody can recover your data, including us.</b></p>
  ${keyBox()}
  <label class="tickl"><input type="checkbox" id="saved"> I have saved it somewhere safe</label>
  <button class="btn gold block" style="margin-top:12px" data-act="keydone">Continue</button></div></div>`;
}
function newKeySheet(k) {
  RK = k;
  return `<div class="grab"></div><h2>Your new recovery key</h2><p class="mut">The old one no longer works. Save this one now: it is not shown again.</p>${keyBox()}<button class="btn block" style="margin-top:14px" data-act="newkeydone">I have saved it</button>`;
}
function lock(msg) {
  return `<div class="full"><div class="center">${logo}<h1>Worthy is locked</h1><p class="tag">Know Your Worth. Make It Worthy.</p><p class="fine">Device-only · data encrypted on this device</p>
  <label id="lbl">App password</label><input id="pw" type="password" autocomplete="current-password" data-enter="unlock"><div class="err" id="err">${msg || ''}</div>
  <button class="btn gold block" style="margin-top:14px" data-act="unlock">Unlock</button>
  <p class="mut" style="text-align:center"><a href="#" data-act="usekey" style="color:var(--lgold)">Forgot password? Use recovery key</a></p>
  <p class="mut" style="text-align:center"><a href="#" data-act="google" style="color:var(--lgold)">Sign in with Google instead</a> · <a href="#" data-act="about" style="color:var(--lgold)">About</a></p></div></div>`;
}
const CATICON = { 'Cash and bank': '<rect x="3" y="6" width="18" height="12" rx="2"/><circle cx="12" cy="12" r="2.5"/>', 'Deposits': '<path d="M3 10l9-6 9 6"/><path d="M5 10v8M9 10v8M15 10v8M19 10v8M3 20h18"/>', 'Retirement': '<path d="M3 12a9 9 0 0 1 18 0z"/><path d="M12 12v6a2 2 0 0 0 4 0"/>', 'Equity': '<path d="M4 18l5-6 4 3 7-9"/><path d="M15 6h5v5"/>', 'Mutual funds and ETFs': '<path d="M5 20V11M11 20V4M17 20v-6M3 20h18"/>', 'Bonds and fixed income': '<rect x="5" y="3" width="14" height="18" rx="2"/><path d="M9 8h6M9 12h6M9 16h3"/>', 'Gold and precious metals': '<path d="M3 18l3-8h12l3 8z"/><path d="M8 10l2-5h4l2 5"/>', 'Gems and jewellery (non-metal)': '<path d="M6 3h12l3 6-9 12L3 9z"/><path d="M3 9h18"/>', 'Real estate': '<path d="M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z"/>', 'Insurance with cash value': '<path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z"/>', 'Business and receivables': '<rect x="3" y="7" width="18" height="13" rx="2"/><path d="M9 7V5a2 2 0 0 1 2-2h2a2 2 0 0 1 2 2v2"/>', 'Vehicles': '<path d="M5 16v-5l2-5h10l2 5v5"/><circle cx="8" cy="16" r="1.5"/><circle cx="16" cy="16" r="1.5"/><path d="M5 11h14"/>', 'Alternatives and collectibles': '<circle cx="12" cy="12" r="9"/><path d="M12 7v10M9 9.5h4.5a2 2 0 0 1 0 4H9"/>', 'Personal property': '<rect x="4" y="9" width="16" height="10" rx="2"/><path d="M8 9V6h8v3"/>',
  'Home and property loans': '<path d="M3 11l9-7 9 7v9a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1z"/><path d="M9 21v-6h6v6"/>', 'Vehicle loans': '<path d="M5 16v-5l2-5h10l2 5v5"/><circle cx="8" cy="16" r="1.5"/><circle cx="16" cy="16" r="1.5"/>', 'Personal and consumer credit': '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 10h18"/>', 'Education loans': '<path d="M2 9l10-5 10 5-10 5z"/><path d="M6 11v5c3 2 9 2 12 0v-5"/>', 'Secured against assets': '<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>', 'Business borrowing': '<rect x="3" y="7" width="18" height="13" rx="2"/><path d="M9 7V5a2 2 0 0 1 2-2h2a2 2 0 0 1 2 2v2"/>', 'Personal dues and other': '<circle cx="12" cy="12" r="9"/><path d="M12 8v5M12 16h.01"/>' };
const catIcon = (cat, cls = '') => `<span class="ti ${cls}" aria-hidden="true">${CATICON[cat] ? `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${CATICON[cat]}</svg>` : esc(cat[0])}</span>`;
const ICONS = {
  ins: '<path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z"/><path d="M9 12l2 2 4-4"/>',
  zakat: '<path d="M12 21s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 11c0 5.6-7 10-7 10z"/>',
  home: '<path d="M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z"/>', versions: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>', add: '<path d="M12 5v14M5 12h14"/>',
  rates: '<path d="M4 17l5-5 4 3 7-8"/><path d="M15 7h5v5"/>', settings: '<circle cx="5" cy="12" r="1.6"/><circle cx="12" cy="12" r="1.6"/><circle cx="19" cy="12" r="1.6"/>' };
const navItems = () => [['home', 'Home'], ...(flag('insurance') ? [['ins', 'Insurance']] : []), ['add', 'Update values'], ...(ZK.enabled() ? [['zakat', 'Zakat']] : []), ['settings', 'More']];
const initial = () => (Cloud.user?.email || 'D')[0].toUpperCase();
function syncBanner() { return Cloud.active && /^Not synced/.test(Cloud.status) ? `<div class="banner" id="syncbanner"><span class="sp">${esc(Cloud.status)}. Your latest changes are not saved to the cloud yet.</span><button class="btn gold" data-act="syncnow">Retry</button></div>` : ''; }
const isSet = r => r === 'settings' || r.startsWith('set-') || r === 'rates' || r === 'logins';
const setGroups = () => {
  const feat = [
    ...(flag('logins') ? [['logins', 'Important logins', LG.count() ? LG.count() + ' saved · encrypted' : 'Bank, insurance, demat and other accounts']] : []),
    ...(Cloud.active && flag('loans') ? [['set-loans', 'Friends and family loans', LN.summary()]] : []),
    ...(Cloud.active && IAM.visible() ? [['set-iam', 'Inactive Account Manager', IAM.summary()]] : [])];
  const set = [['rates', 'Rates', S.rates.fetchedAt ? 'Gold, silver, currency · updated ' + new Date(S.rates.fetchedAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }) : 'Manual values. Fetch live rates when you want'],
  ['set-currency', 'Currency', plural(CURRENCIES.length, 'currency', 'currencies') + ' · base INR'],
  ['set-display', 'Display', (S.settings.fmt === 'in' ? 'Indian' : 'International') + ' numbers · ' + ({ light: 'light', dark: 'dark' }[S.settings.theme] || 'auto theme') + (S.settings.blur ? ' · amounts hidden' : '')],
  ['set-cats', 'Categories', 'Choose what shows when you add an item'],
  ...(flag('zakat') ? [['set-modules', 'Optional modules', ZK.enabled() ? 'Zakat is on' : 'Zakat is off']] : []),
  ...(flag('excel') ? [['set-data', 'Excel import and export', 'Template, import, export a version']] : []),
  ...(Cloud.active ? [['set-sync', 'Google sync and security', esc(Cloud.status || 'Synced')]] : [['set-security', 'Security and backup', !S.settings.lastBackup || Date.now() - new Date(S.settings.lastBackup) > 30 * 864e5 ? 'Backup due' : 'Encrypted on this device'], ['set-sync', 'Google sync', 'Sync across devices']]),
  ...(flag('support') ? [['set-support', 'Support', SP.summary()]] : []),
  ['set-privacy', 'Privacy and usage stats', Stats.on ? 'Sharing anonymous stats' : 'Off. Nothing is shared'],
  ['set-about', 'About Worthy', 'Version ' + APP_VERSION + ' · how it works, privacy']];
  return [...(feat.length ? [['Features', feat]] : []), ['Settings', set], ['Also from us', [['wellthy', 'Wellthy', 'Your family\'s health records. Same login, separate data']]]];
};
const srow = (k, t, sub, on) => k === 'wellthy' ? `<a class="srow" style="text-decoration:none;color:inherit" href="https://wellthy.worthy.co.in"><span class="sp"><b>${t}</b><small>${sub}</small></span><span class="chev" aria-hidden="true">›</span></a>` : `<button class="srow ${on ? 'on' : ''}" data-act="nav" data-k="${k}"><span class="sp"><b>${t}</b><small>${sub}</small></span><span class="chev" aria-hidden="true">›</span></button>`;
function setList() { const act = route === 'settings' ? 'set-display' : route; return `<h1 class="topbar mhd">More</h1>${setGroups().map(([h, rows]) => `<h2 class="sgh">${h}</h2><div class="slist">${rows.map(([k, t, sub]) => srow(k, t, sub, k === act)).join('')}</div>`).join('')}`; }
function shell(body) {
  const cur = route === 'edit' || route === 'compare' ? 'home' : isSet(route) ? 'settings' : route === 'zplan' ? 'zakat' : route;
  if (isSet(route)) body = `<div class="setsplit ${route === 'settings' ? '' : 'has'}"><div class="sl">${setList()}</div><div class="sd">${route === 'settings' ? `<div class="topbar"><h1>Display</h1></div>${displayCard()}` : body}</div></div>`;
  const nm = Cloud.active ? esc((Cloud.user.email || '').split('@')[0]) : S.demo ? 'Demo' : 'Device-only', sub = Cloud.active ? 'Signed in with Google' : S.demo ? 'Nothing is saved' : 'Encrypted on this device';
  const user = `<button class="usr" data-act="acct" aria-label="Account menu"><span class="av">${esc(Cloud.active ? initial() : 'D')}</span><span><b>${nm}</b><small>${sub}</small></span></button>`;
  const demo = S.demo ? `<div class="banner"><span class="sp"><b>Demo.</b> Nothing here is saved. Set a password to keep your own data.</span><button class="btn gold" data-act="device">Set up</button></div>` : '';
  return `<div class="shell ${S.settings.blur ? 'blur' : ''} ${route === 'edit' ? 'editing' : ''} ${route === 'compare' ? 'narrow' : ''}"><nav class="nav" aria-label="Main"><div class="brand"><span>${LOGOFULL}<small>Know Your Worth. Make It Worthy.</small></span></div>${navItems().map(([k, l]) => `<button data-act="nav" data-k="${k}" class="${k === 'add' ? 'add' + (route === 'edit' ? ' on' : '') : cur === k ? 'on' : ''}" aria-label="${l}"${(k === 'add' ? route === 'edit' : cur === k) ? ' aria-current="page"' : ''}><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${k === 'add' ? 2.4 : 1.8}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[k]}</svg><span class="lb">${l}</span></button>`).join('')}<span class="sp"></span>${user}</nav><main class="main">${demo}${syncBanner()}${body}</main></div>`;
}
function ratesStrip(items) {
  const r = S.rates;
  if (!r.fetchedAt && !(items || []).some(i => i.method === 'metal' || (i.cur && i.cur !== 'INR'))) return '';
  const line = r.fetchedAt ? `Gold ${fmt(metalRate(r, 'gold') * 100)}/g · USD ₹${fxRate(r, 'USD').toFixed(2)} · ${new Date(r.fetchedAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}${stale(r) ? ' · stale' : ''}` : 'Rates are manual. Tap to fetch live gold and currency rates.';
  return `<a href="#" class="tick" data-act="nav" data-k="rates"><span class="sp">${line}</span><b>${r.fetchedAt ? 'Rates' : 'Fetch'} ›</b></a>`;
}
function topHeader(cur) {
  const sv = saved(), real = sv[sv.length - 1], pinned = cur && real && cur.id !== real.id && S.pinned === cur.id;
  return `<header class="hdr"><span class="logo sm">${LOGO}</span><label class="vsel"><span>Viewing${cur ? ' · as of ' + dt(cur.asOf) : ''} ▾</span>${cur ? `<b class="vn">${esc(cur.name)}</b>` : ''}${sv.length ? `<select data-pin aria-label="Choose version to view">${sv.slice().reverse().map(v => `<option value="${v.id}" ${cur && v.id === cur.id ? 'selected' : ''}>${esc(v.name)}</option>`).join('')}</select>` : '<b>No versions yet</b>'}</label><button class="av" data-act="acct" aria-label="Account menu">${esc(S.demo ? 'D' : initial())}</button></header>${pinned ? `<div class="pinrow"><span class="chip">Pinned</span><span class="mut sp">You are looking at an older version.</span><button class="lnkbtn" data-act="unpin">Back to latest</button></div>` : ''}`;
}
function acctSheet() {
  const dev = !Cloud.active, nm = Cloud.active ? esc(Cloud.user?.email || '') : S.demo ? 'Demo' : 'Device-only';
  return `<div class="grab"></div><div class="row"><span class="av">${esc(Cloud.active ? initial() : 'D')}</span><div class="sp"><b>${nm}</b><div class="mut">${Cloud.active ? esc(Cloud.status || 'Synced') : S.demo ? 'Nothing here is saved' : 'Encrypted on this device'}</div></div><button class="btn ghost" data-act="closesheet" aria-label="Close">✕</button></div>
  <div class="acts">${Cloud.active ? '<button class="btn sec block" data-act="syncnow">Sync now</button>' : ''}${dev && !S.demo ? '<button class="btn sec block" data-act="backup">Back up now</button>' : ''}${S.demo ? '<button class="btn block" data-act="device">Set a password to keep your data</button>' : '<button class="btn sec block" data-act="lockapp">Lock now</button>'}<button class="btn ghost block" data-act="acctgo" data-k="settings">More and settings</button><button class="btn ghost block" data-act="acctgo" data-k="set-about">About Worthy</button></div>`;
}
function backupNote() {
  if (Cloud.active || S.demo) return '';
  const lb = S.settings.lastBackup, days = lb ? Math.floor((Date.now() - new Date(lb)) / 864e5) : null;
  if (lb && days < 30) return '';
  if (S.settings.backupSnooze && Date.now() < new Date(S.settings.backupSnooze)) return '';
  return `<div class="warnbar"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#7C2D12" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/></svg><span class="sp">Device-only · ${lb ? 'last backup ' + days + ' days ago' : 'no backup yet'}. ${lb ? 'Back up so a lost phone does not lose your numbers.' : 'This is the only copy of your data.'}</span><a href="#" data-act="backup"><b>Back up</b></a><button class="ib" data-act="snoozebackup" aria-label="Remind me in 7 days" title="Remind me in 7 days">✕</button></div>`;
}
const liqMap = cur => { const m = {}; cur.items.filter(i => i.kind === 'asset' && (i.cat !== 'Personal property' || S.settings.showPersonal)).forEach(i => m[i.liq] = (m[i.liq] || 0) + itemValue(i, cur.rates)); return m; };
function allocCard(cur) {
  let rows;
  if (allocView === 'liq') { const m = liqMap(cur); rows = LIQ.map(l => ({ name: l, v: m[l] || 0 })); }
  else rows = Object.entries(byCategory(cur.items, cur.rates, opts())).filter(([k]) => k.startsWith('asset')).map(([k, v]) => ({ name: k.split('|')[1], v }));
  rows = rows.filter(r => r.v > 0).sort((a, b) => b.v - a.v);
  if (rows.length > 6) { const rest = rows.slice(5).reduce((a, r) => a + r.v, 0); rows = [...rows.slice(0, 5), { name: 'Other', v: rest }]; }
  const total = rows.reduce((a, r) => a + r.v, 0) || 1;
  return `<section class="card"><div class="row"><h3 class="sp">Where it sits</h3><div class="segc"><button class="${allocView === 'cat' ? 'on' : ''}" data-act="allocview" data-k="cat">Category</button><button class="${allocView === 'liq' ? 'on' : ''}" data-act="allocview" data-k="liq">Liquidity</button></div></div>
  ${rows.length ? `<div class="stack" role="img" aria-label="Allocation">${rows.map((r, i) => `<s style="width:${r.v / total * 100}%;background:${COLORS[i % COLORS.length]}"></s>`).join('')}</div>
  <div class="alloc">${rows.map((r, i) => `<div class="ar"><i style="background:${COLORS[i % COLORS.length]}"></i><span class="sp">${esc(r.name)}</span><span class="num mut">${money(r.v, 1)}</span><b class="num">${Math.round(r.v / total * 100)}%</b></div>`).join('')}</div>` : '<p class="mut">No assets yet.</p>'}</section>`;
}
function draftBar() {
  const d = S.versions.filter(v => v.status === 'draft').sort((a, b) => (b.modifiedAt || '').localeCompare(a.modifiedAt || ''))[0];
  const au = S.autosave && !W ? `<div class="warnbar draftbar"><span class="sp">Unsaved edits from ${new Date(S.autosave.at).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}</span><a href="#" data-act="resume"><b>Resume ›</b></a><button class="ib" data-act="dropauto" aria-label="Discard unsaved edits">✕</button></div>` : '';
  return au + (d ? `<a href="#" class="warnbar draftbar" data-act="openver" data-id="${d.id}"><span class="sp">Draft in progress: <b>${esc(d.name)}</b></span><b>Continue ›</b></a>` : '');
}
function nextSteps(cur) {
  const sv = saved(), hasFx = cur.items.some(i => i.method === 'metal' || (i.cur && i.cur !== 'INR')), r = S.rates;
  const st = [];
  if (sv.length < 2) st.push(['Save a second version', 'Update your numbers next month to see the trend.', 'updnow']);
  if (hasFx && !r.fetchedAt) st.push(['Fetch gold and currency rates', 'Your gold and foreign holdings use manual rates for now.', 'nav', 'rates']);
  if (!Cloud.active && !S.demo && !S.settings.lastBackup) st.push(['Back up your data', 'Download an encrypted backup you can restore later.', 'backup']);
  if (!st.length) return '';
  return `<section class="card"><h3>What to do next</h3>${st.map(([t, d, a, k]) => `<button class="srow nx" data-act="${a}"${k ? ` data-k="${k}"` : ''}><span class="sp"><b>${t}</b><small>${d}</small></span><span class="chev" aria-hidden="true">›</span></button>`).join('')}</section>`;
}
const zakatCard = () => flag('zakat') && !ZK.enabled() && !S.settings.zakatDismissed ? `<div class="card zprompt"><div class="sp"><b>Calculate Zakat on your net worth?</b><div class="mut">Optional. Rules follow your school, and you can turn it off any time.</div></div><button class="btn sec" data-act="nav" data-k="set-modules">Set up</button><button class="ib" data-act="zdismiss" aria-label="Dismiss">✕</button></div>` : '';
function home() {
  const sv = saved(), cur = latest();
  if (!cur) return shell(`${topHeader(null)}${backupNote()}${draftBar()}${onboard()}`);
  const prev = sv[sv.indexOf(cur) - 1], t = tot(cur);
  const nA = cur.items.filter(i => i.kind === 'asset').length, nL = cur.items.length - nA, ratio = t.assets ? Math.round(t.liabilities / t.assets * 100) : 0;
  const right = (sv.length >= 2 ? `<section class="card"><h3>Net worth across versions</h3><br>${trend(sv)}</section>` : '') + nextSteps(cur) + (prev ? moversCard(cur, prev) : '');
  return shell(`${topHeader(cur)}${backupNote()}${flag('insurance') ? INS.homeBanner() : ''}${draftBar()}
  <div class="homegrid"><div class="hcol">
  <section class="hero"><div class="row" style="align-items:flex-end"><div class="sp"><span class="lbl">Net worth</span><div class="big num">${money(t.net, 1)}</div><span class="exact num">${money(t.net)}</span></div>${spark(sv)}</div><div class="pillrow">${delta(cur, prev) || '<span style="color:#CFE3D8;font-size:13px">First version</span>'}</div></section>
  <div class="two2"><div class="stat"><span>Assets</span><b class="num a">${money(t.assets, 1)}</b><small>${plural(nA, 'asset', 'assets')}</small></div><div class="stat"><span>Liabilities</span><b class="num l">${money(t.liabilities, 1)}</b><small>${plural(nL, 'liability', 'liabilities')}</small></div></div>
  <div class="ratio mut">Debt is ${ratio}% of assets</div>
  <button class="btn upd" data-act="updnow">Update values</button>
  ${histSection()}
  ${ratesStrip(cur.items)}${allocCard(cur)}</div>
  <div class="hcol">${right}${zakatCard()}</div></div>`);
}
function moversCard(cur, prev, n = 3) {
  const a = byCategory(cur.items, cur.rates, opts()), b = byCategory(prev.items, prev.rates, opts());
  const m = [...new Set([...Object.keys(a), ...Object.keys(b)])].map(k => ({ k, d: ((a[k] || 0) - (b[k] || 0)) * (k.startsWith('liab') ? -1 : 1) })).filter(x => x.d).sort((x, y) => Math.abs(y.d) - Math.abs(x.d)).slice(0, n);
  return `<section class="card"><h3>What changed since ${esc(prev.name)}</h3>${m.map(x => `<div class="li" style="cursor:default"><span class="sp">${esc(x.k.split('|')[1])}</span><span class="amt ${x.d >= 0 ? 'a' : 'l'}">${x.d >= 0 ? '+' : '−'}${money(Math.abs(x.d), 1)}</span></div>`).join('') || '<p class="mut" style="margin:8px 0 0">No change.</p>'}</section>`;
}
let histOpen = false;
function histSection() {
  const sv = saved(), lat = latest();
  const all = [...S.versions].sort((a, b) => (a.status === 'draft') - (b.status === 'draft') ? (b.status === 'draft') - (a.status === 'draft') : b.asOf.localeCompare(a.asOf));
  const card = v => { const t = tot(v), p = sv[sv.indexOf(v) - 1], dr = v.status === 'draft';
    return `<div class="tli"><i class="tdot ${dr ? 'draft' : lat && lat.id === v.id ? 'now' : ''}"></i><div class="vc ${dr ? 'draft' : ''}" data-act="openver" data-id="${v.id}"><div class="row"><b class="sp">${esc(v.name)}</b>${dr ? '<span class="chip warn">Draft</span>' : lat && lat.id === v.id ? '<span class="chip">Latest</span>' : ''}${S.pinned === v.id ? '<span class="chip">Pinned</span>' : ''}${ZK.versionChip(v)}<button class="ib" data-act="vmenu" data-id="${v.id}" aria-label="More">⋯</button></div>
    <div class="mut">As of ${dt(v.asOf)} · ${plural(v.items.filter(i => i.kind === 'asset').length, 'asset', 'assets')} · ${plural(v.items.filter(i => i.kind === 'liability').length, 'liability', 'liabilities')}${dr ? ' · not in trends. Tap to continue' : ''}</div><div class="row" style="align-items:baseline"><b class="num sp" style="font-size:20px">${money(t.net, 1)}</b>${!dr && p ? `<span class="num ${tot(v).net >= tot(p).net ? 'up' : 'dn'}" style="font-size:13px;font-weight:600">${delta(v, p).replace(/<[^>]+>/g, '')}</span>` : ''}</div></div></div>`; };
  return `<details class="card vhist" data-hist ${histOpen ? 'open' : ''}><summary><span class="sp"><b>Version history</b><small>${plural(all.length, 'version', 'versions')} · older ones are here</small></span></summary>
  <div class="row vhacts">${sv.length >= 2 ? '<button class="btn ghost" data-act="comparepick">Compare</button>' : ''}<button class="btn" data-act="newver">+ New version</button></div>
  <div class="tline">${all.map(card).join('')}</div></details>`;
}
function itemRow(i) {
  const sp = spec(i.kind, i.cat, i.sub), m = i.method || sp?.method, liab = i.kind === 'liability', cur = i.cur && i.cur !== 'INR' ? i.cur : '₹';
  const val = `<small class="num" data-iv="${i.id}">${liab ? '-' : ''}${money(itemValue(i, W.rates))}</small>`;
  const inp = (f, v, unit, w = '') => `<label class="inw ${w}"><span>${unit}</span><input inputmode="decimal" data-in="${f}" data-iid="${i.id}" value="${v === 0 || v === '' || v == null ? '' : (f === 'amount' || f === 'price' ? grp(v) : v)}" placeholder="0" aria-label="${esc(i.name || i.sub)} ${f}"></label>`;
  const name = `<span class="sp" data-act="edititem" data-id="${i.id}"><b>${esc(i.name || i.sub)}</b><small>${esc(i.owner)}${(i.name || i.sub) === i.sub ? '' : ' · ' + esc(i.sub)}${i.cur && i.cur !== 'INR' ? ' · ' + esc(i.cur) : ''}</small></span>`;
  if (m === 'units') return `<div class="gi wrapit">${name}<div class="uin">${inp('units', i.units, 'Units', 'sm')}<span aria-hidden="true">×</span>${inp('price', (i.price || 0) / 100, cur, 'sm')}</div>${val}</div>`;
  if (m === 'metal') return `<div class="gi">${name}<div class="inc">${inp('grams', i.grams, 'g')}${val}</div></div>`;
  return `<div class="gi">${name}<div class="inc">${inp('amount', (i.amount || 0) / 100, cur)}${i.cur && i.cur !== 'INR' ? val : ''}</div></div>`;
}
function editor() {
  const t = totals(W.items, W.rates, opts());
  const of = W.ownerFilter || 'All';
  const items = W.items.filter(i => of === 'All' || i.owner === of);
  const groups = {}; items.forEach(i => (groups[i.kind + '|' + i.cat] ||= []).push(i));
  const zz = W.baseId && S.versions.find(v => v.id === W.baseId)?.status === 'saved' ? ZK.zakatByCategory({ items: W.items, rates: W.rates }, W.baseId) : null;
  const grp = ([k, its]) => { const [kind, cat] = k.split('|'); return `<section class="gc"><div class="gh">${catIcon(cat, 'sm')}<span class="sp"><b>${esc(cat)}</b><small>${plural(its.length, 'item', 'items')}${zz && kind === 'asset' ? ' · <span class="zt" data-zc="' + esc(cat) + '">Zakat ' + money(zz.by[cat] || 0) + '</span>' : ''}</small></span><b class="num ${kind === 'liability' ? 'l' : ''}" data-gt="${esc(k)}">${money(its.reduce((a, i) => a + itemValue(i, W.rates), 0), 1)}</b></div>${its.map(itemRow).join('')}<button class="addrow" data-act="additem" data-kind="${kind}" data-cat="${esc(cat)}">+ Add to ${esc(cat)}</button></section>`; };
  const A = Object.entries(groups).filter(([k]) => k.startsWith('asset')), L = Object.entries(groups).filter(([k]) => k.startsWith('liab'));
  return shell(`<div class="edhead"><div class="row"><button class="ib big" data-act="closeedit" aria-label="Back">←</button><div class="sp"><div class="mut" style="font-size:11px">Editing · as of ${dt(W.asOf)}</div><b class="vname">${esc(W.name || (W.fromId ? 'Updating ' + (S.versions.find(v => v.id === W.fromId)?.name || 'latest') : 'New version'))}</b></div></div>
  <div class="sum3"><span>Assets<b class="num" id="sa">${money(t.assets, 1)}</b></span><span>Liabilities<b class="num" id="sl">${money(t.liabilities, 1)}</b></span><span>Net worth<b class="num gold" id="sn">${money(t.net, 1)}</b></span></div>
  ${W.items.some(i => i.owner && i.owner !== 'Self') || of !== 'All' ? `<div class="chips">${['All', ...OWNERS].map(o => `<button class="oc ${of === o ? 'on' : ''}" data-act="ownerf" data-k="${o}">${o === 'All' ? 'All owners' : o}</button>`).join('')}</div>` : ''}</div>
  ${W.sample ? '<div class="warnbar"><span class="sp">Sample data. Leave without saving to discard it.</span></div>' : ''}
  ${zz ? `<div class="zline">Zakat on this version: <b id="zdue">${money(zz.totals.due)}</b> <span class="mut">(live; finalize it in Zakat)</span></div>` : ''}
  <p class="mut edhint" style="margin:0 4px">Type new amounts right here. Tap a name for more details.</p>
  <p class="mut kbhint">Enter or Tab moves to the next amount · N adds an item · Ctrl/Cmd+S saves · Esc closes a sheet</p>
  ${W.items.length ? '' : '<div class="card mut">No items yet. Tap + Add item.</div>'}
  ${A.length ? '<h2 class="sec a">Assets</h2>' : ''}${A.map(grp).join('')}${L.length ? '<h2 class="sec l">Liabilities</h2>' : ''}${L.map(grp).join('')}
  <div class="bottombar"><button class="btn ghost" data-act="additem">+ Add item</button><button class="btn" data-act="savedlg">Save</button></div>`);
}
function refreshTotals() {
  const t = totals(W.items, W.rates, opts()); $('#sa').textContent = money(t.assets, 1); $('#sl').textContent = money(t.liabilities, 1); $('#sn').textContent = money(t.net, 1);
  document.querySelectorAll('[data-gt]').forEach(e => { const [kind, cat] = e.dataset.gt.split('|'); e.textContent = money(W.items.filter(i => i.kind === kind && i.cat === cat).reduce((a, i) => a + itemValue(i, W.rates), 0), 1); });
  if ($('#zdue') && W.baseId) { const zz = ZK.zakatByCategory({ items: W.items, rates: W.rates }, W.baseId); if (zz) { $('#zdue').textContent = money(zz.totals.due); document.querySelectorAll('[data-zc]').forEach(e => e.textContent = 'Zakat ' + money(zz.by[e.dataset.zc] || 0)); } }
  document.querySelectorAll('[data-iv]').forEach(e => { const i = W.items.find(x => x.id === e.dataset.iv); if (i) e.textContent = (i.kind === 'liability' ? '-' : '') + money(itemValue(i, W.rates)); });
}
function rates() {
  const r = S.rates, row = (lbl, key, val, unit) => `<div class="row" style="margin-top:8px"><span class="sp">${lbl}</span><input style="width:130px" inputmode="decimal" data-rate="${key}" value="${val.toFixed(2)}"><span class="mut">${unit}</span></div>`;
  return shell(`<div class="topbar"><button class="ib big" data-act="nav" data-k="settings" aria-label="Back">←</button><h1 class="sp">Rates</h1><button class="btn" data-act="refresh">Fetch live rates</button></div>
  <div class="card"><p class="mut">Source: ${esc(r.source)}${r.fetchedAt ? ' · fetched ' + new Date(r.fetchedAt).toLocaleString() : ''} ${stale(r) ? '<span class="chip warn">stale</span>' : ''}</p>
  <p class="mut">Live rates are off until you tap “Fetch live rates”; nothing is fetched automatically. Only metals and currency use them. Saving a version freezes the rates it used. Edit a value below to override it manually.</p></div>
  <div class="card"><h3>Precious metals (INR per gram)</h3>${row('Gold 24K', 'm:gold', metalRate(r, 'gold'), '₹/g')}${row('Silver 999', 'm:silver', metalRate(r, 'silver'), '₹/g')}${row('Platinum', 'm:platinum', metalRate(r, 'platinum'), '₹/g')}
  <p class="mut">22K, 18K and 14K gold are derived from 24K by purity.</p>
  <details class="more" ${r.premium.gold || r.premium.silver ? 'open' : ''}><summary>Advanced: market premium</summary><label>Premium over spot (duty and GST), % — gold</label><input inputmode="decimal" data-prem="gold" value="${r.premium.gold}"><label>Silver %</label><input inputmode="decimal" data-prem="silver" value="${r.premium.silver}"></details></div>
  <div class="card"><h3>Currency (INR per 1 unit)</h3>${CURRENCIES.filter(c => c !== 'INR').map(c => row(c, 'fx:' + c, fxRate(r, c), '₹')).join('')}</div>`);
}
const subTop = t => `<div class="topbar"><button class="ib big" data-act="nav" data-k="settings" aria-label="Back">←</button><h1>${t}</h1></div>`;
function settings() { return shell(''); }
const displayCard = () => { const s = S.settings;
  return `<div class="card"><label style="margin-top:0">Appearance</label><select data-set="theme"><option value="auto" ${(s.theme || 'auto') === 'auto' ? 'selected' : ''}>Match my device</option><option value="light" ${s.theme === 'light' ? 'selected' : ''}>Light</option><option value="dark" ${s.theme === 'dark' ? 'selected' : ''}>Dark</option></select><label>Number format</label><select data-set="fmt"><option value="in" ${s.fmt === 'in' ? 'selected' : ''}>Indian (lakh, crore)</option><option value="intl" ${s.fmt === 'intl' ? 'selected' : ''}>International (million)</option></select>
  <label style="display:flex;gap:8px;align-items:center"><input type="checkbox" style="width:auto;min-height:0" data-chk="blur" ${s.blur ? 'checked' : ''}> Hide amounts on screen (privacy blur)</label>
  <label style="display:flex;gap:8px;align-items:center"><input type="checkbox" style="width:auto;min-height:0" data-chk="showPersonal" ${s.showPersonal ? 'checked' : ''}> Count personal property (furniture, electronics) in net worth</label></div>`; };
const setDisplay = () => shell(`${subTop('Display')}${displayCard()}`);
const catOpen = new Set();
function setCats() {
  const hid = S.settings.hiddenCats, used = new Set(S.versions.flatMap(v => v.items.map(i => i.kind + '|' + i.cat)));
  const row = c => `<label class="catrow"><input type="checkbox" data-cat="${esc(c.cat)}" ${hid.includes(c.cat) ? '' : 'checked'}>${catIcon(c.cat, 'sm')}<span class="sp"><b>${esc(c.cat)}</b><small>${plural(c.subs.length, 'type', 'types')}${c.custom ? ' · yours' : ''}</small></span>${c.custom && !used.has(c.kind + '|' + c.cat) ? `<button class="lnkbtn" data-act="rmcat" data-kind="${c.kind}" data-cat="${esc(c.cat)}">Remove</button>` : ''}</label>`;
  const groups = kind => groupedCats(kind).map(g => { const n = g.cs.filter(c => !hid.includes(c.cat)).length;
    return `<details class="catgrp" data-grp="${g.kind}|${g.id}" ${catOpen.has(g.kind + '|' + g.id) ? '' : 'open'}><summary><span class="sp"><b>${esc(g.name)}</b></span><small>${n} of ${g.cs.length} shown</small></summary>${g.cs.map(row).join('')}<button class="lnkbtn" data-act="grpall" data-kind="${g.kind}" data-id="${g.id}">${n ? 'Hide all in this group' : 'Show all in this group'}</button></details>`; }).join('');
  return shell(`${subTop('Categories')}<p class="mut" style="margin:0">Untick a category you never use to hide it when adding an item. Your own categories are added from the add-item screen.</p>
  <h2 class="sec a">Assets</h2>${groups('asset')}<h2 class="sec l">Liabilities</h2>${groups('liability')}`);
}
const curName = c => { try { return new Intl.DisplayNames(['en'], { type: 'currency' }).of(c) || c; } catch { return c; } };
const curUse = c => S.versions.reduce((a, v) => a + v.items.filter(i => i.cur === c).length, 0) + (W?.items || []).filter(i => i.cur === c).length;
function setCurrency() {
  const r = S.rates, list = CURRENCIES.filter(c => c !== 'INR');
  let all = []; try { all = Intl.supportedValuesOf('currency').filter(c => !CURRENCIES.includes(c)); } catch { }
  return shell(`${subTop('Currency')}<div class="card"><p class="mut" style="margin:0">Base currency is the Indian rupee (INR). Add the currencies you hold assets or loans in; each is converted to rupees with the rate below. Tap “Fetch live rates” in Rates to refresh them.</p></div>
  <div class="card"><h3>Your currencies</h3>${list.length ? list.map(c => { const n = curUse(c); return `<div class="currow"><span class="sp"><b>${c}</b><small>${esc(curName(c))}${n ? ' · ' + plural(n, 'item', 'items') : ''}</small></span><label class="inw"><span>₹</span><input inputmode="decimal" data-rate="fx:${c}" value="${fxRate(r, c).toFixed(2)}" aria-label="${c} in rupees"></label><button class="ib" data-act="currm" data-c="${c}" aria-label="Remove ${c}" ${n ? 'disabled title="In use"' : ''}>✕</button></div>`; }).join('') : '<p class="mut">Only INR for now.</p>'}
  <div class="currow base"><span class="sp"><b>INR</b><small>Indian rupee · base currency</small></span></div></div>
  <div class="card"><h3>Add a currency</h3><label>Code (3 letters)</label><input data-cur="code" list="curlist" maxlength="5" autocapitalize="characters" placeholder="e.g. NPR" autocomplete="off"><datalist id="curlist">${all.map(c => `<option value="${c}">${esc(curName(c))}</option>`).join('')}</datalist>
  <label>Rate: ₹ for 1 unit (optional)</label><input data-cur="rate" inputmode="decimal" placeholder="Leave blank to look it up"><div class="err" id="err"></div>
  <div class="row" style="margin-top:12px;flex-wrap:wrap"><button class="btn" data-act="curadd">Add currency</button>${CURRENCIES.join() !== BASE_CURRENCIES.join() ? '<button class="btn ghost" data-act="curreset">Reset to defaults</button>' : ''}</div></div>`);
}
function setModules() {
  return shell(`${subTop('Optional modules')}<p class="mut" style="margin:0">Turn on only what you need. Hidden modules stay out of the menu.</p>${ZK.settingsCard()}`);
}
function setData() {
  return shell(`${subTop('Excel import and export')}<div class="card"><p class="mut" style="margin-top:0">Fill one simple sheet to load your data quickly, or export any version in the same format. Works offline.</p>
  <div class="row" style="flex-wrap:wrap"><button class="btn sec" data-act="xltemplate">Download template</button><button class="btn" data-act="ximport">Import from Excel</button></div>
  ${S.versions.length ? `<label>Export a version</label><div class="row"><select data-xv class="sp">${S.versions.map(v => `<option value="${v.id}">${esc(v.name)} (${dt(v.asOf)})</option>`).join('')}</select><button class="btn ghost" data-act="xexport">Export</button></div>` : ''}</div>`);
}
function setSecurity() {
  const s = S.settings;
  return shell(`${subTop('Security and backup')}<div class="card"><p class="mut" style="margin-top:0">Data is encrypted on this device (AES-256-GCM). Last backup: ${s.lastBackup ? new Date(s.lastBackup).toLocaleDateString() : 'never'}${!s.lastBackup || Date.now() - new Date(s.lastBackup) > 30 * 864e5 ? ' <span class="chip warn">backup due</span>' : ''}</p>
  <div class="row" style="flex-wrap:wrap"><button class="btn" data-act="backup">Download encrypted backup</button><button class="btn sec" data-act="exportjson">Export JSON (unencrypted)</button><button class="btn sec" data-act="chpw">Change password</button><button class="btn sec" data-act="newkey">New recovery key</button><button class="btn sec" data-act="lockapp">Lock now</button></div></div>
  <div class="card"><h3 style="color:var(--br)">Delete everything</h3><p class="mut">Erases all data on this device. This cannot be undone.</p><button class="btn warn" data-act="wipe">Delete all data</button></div>`);
}
function setSync() {
  return shell(`${subTop(Cloud.active ? 'Google sync' : 'Google sync')}${Cloud.active ? cloudCard() : `<div class="card"><p class="mut" style="margin-top:0">Sign in with Google to sync encrypted data across devices. Your current on-device data stays separate; use a backup export if you want to copy it over.</p><button class="btn" data-act="google">Continue with Google</button></div>`}`);
}
function cloudCard() {
  return `<div class="card"><h3>Google account sync</h3><p class="mut">Signed in as ${esc(Cloud.user?.email)}. Encrypted on this device before upload (AES-256-GCM). The server stores only ciphertext.</p>
  <p class="mut" id="syncstat">${esc(Cloud.status || 'Synced')}${Cloud.lastSync ? ' · last sync ' + Cloud.lastSync.toLocaleTimeString() : ''}</p>
  <p class="mut">If you edit the same version on two devices, the later save wins and you are told when it replaces another copy.</p>
  <div class="row" style="flex-wrap:wrap"><button class="btn" data-act="syncnow">Sync now</button><button class="btn sec" data-act="exportjson">Export JSON (unencrypted)</button><button class="btn sec" data-act="chpw">Change passphrase</button><button class="btn sec" data-act="newkey">New recovery key</button><button class="btn sec" data-act="lockapp">Lock now</button><button class="btn sec" data-act="cloudout">Sign out</button></div></div>
  <div class="card"><h3 style="color:var(--br)">Delete cloud data</h3><p class="mut">Erases your synced data and key from the server and signs you out. Other devices lose access. This cannot be undone.</p><button class="btn warn" data-act="wipe">Delete cloud data</button></div>`;
}
function compare(aId, bId) {
  const sv = saved(); aId ||= sv[sv.length - 2]?.id; bId ||= sv[sv.length - 1]?.id;
  const A = S.versions.find(v => v.id === aId), B = S.versions.find(v => v.id === bId);
  const ca = byCategory(A.items, A.rates, opts()), cb = byCategory(B.items, B.rates, opts());
  const keys = [...new Set([...Object.keys(ca), ...Object.keys(cb)])];
  const sel = (id, n) => `<select data-cmp="${n}" aria-label="Version ${n === 'a' ? 'before' : 'after'}">${sv.map(v => `<option value="${v.id}" ${v.id === id ? 'selected' : ''}>${esc(v.name)}</option>`).join('')}</select>`;
  const ta = tot(A), tb = tot(B), dn = tb.net - ta.net;
  const all = keys.map(k => { const x = ca[k] || 0, y = cb[k] || 0, sgn = k.startsWith('liab') ? -1 : 1; return { k, x, y, sgn, d: (y - x) * sgn }; });
  const moved = all.filter(r => r.d !== 0).sort((p, q) => Math.abs(q.d) - Math.abs(p.d)), same = all.filter(r => r.d === 0);
  const maxD = Math.max(1, ...moved.map(r => Math.abs(r.d))), showAll = W?.showAll;
  const row = r => `<div class="cmprow"><div class="row"><span class="sp"><b>${esc(r.k.split('|')[1])}</b>${r.sgn < 0 ? ' <span class="chip warn">liability</span>' : ''}<small class="mut" style="display:block">${money(r.x, 1)} → ${money(r.y, 1)}</small></span><b class="num ${r.d >= 0 ? 'up' : 'dn'}">${r.d >= 0 ? '+' : '−'}${money(Math.abs(r.d), 1)}</b></div><div class="bt"><i style="width:${Math.max(3, Math.abs(r.d) / maxD * 100)}%;background:${r.d >= 0 ? 'var(--g)' : 'var(--br)'}"></i></div></div>`;
  return shell(`<div class="topbar"><button class="ib big" data-act="nav" data-k="home" aria-label="Back">←</button><h1>Compare</h1></div>
  <div class="cmpsel">${sel(aId, 'a')}<button class="ib big" data-act="cmpswap" aria-label="Swap versions">⇄</button>${sel(bId, 'b')}</div>
  <section class="hero"><span class="lbl">Net worth change</span><div class="big num" style="font-size:30px">${dn >= 0 ? '+' : '−'}${money(Math.abs(dn), 1)}</div><span class="exact num">${money(ta.net, 1)} → ${money(tb.net, 1)}</span></section>
  <div class="card cmplist">${moved.length ? moved.map(row).join('') : '<p class="mut" style="margin:0">Nothing changed between these two versions.</p>'}${showAll ? same.map(row).join('') : ''}${same.length ? `<button class="lnkbtn" data-act="cmpall">${showAll ? 'Hide' : 'Show'} ${plural(same.length, 'unchanged category', 'unchanged categories').replace('categorys', 'categories')}</button>` : ''}</div>`);
}

/* ---------------- Item form ---------------- */
let F = null; // item form state
const addBox = (what, ph, extra = '') => `<div class="addbox"><input data-newval placeholder="${ph}" autocomplete="off" autofocus>${extra}<div class="row"><button class="btn" data-act="addnew">Add</button><button class="btn ghost" data-act="canceladd">Cancel</button></div></div>`;
const visibleCats = () => ALL.filter(c => c.kind === F.kind && !S.settings.hiddenCats.includes(c.cat));
function itemPick() {
  const cats = visibleCats(), q = (F.q || '').trim().toLowerCase();
  const tile = c => `<button class="tile" data-act="pickcat" data-cat="${esc(c.cat)}">${catIcon(c.cat)}<b>${esc(c.cat)}</b><small>${plural(c.subs.length, 'type', 'types')}</small></button>`;
  const pend = F.pendingSub ? `<p class="mut">Pick a category for “${esc(F.pendingSub)}”.</p>` : '';
  const tiles = () => pend + groupedCats(F.kind).map(g => ({ ...g, cs: g.cs.filter(c => cats.includes(c)) })).filter(g => g.cs.length).map(g => `<h4 class="gtl">${esc(g.name)}</h4><div class="tiles">${g.cs.map(tile).join('')}</div>`).join('') + (F.adding === 'cat' ? addBox('cat', 'New category, e.g. Pets or Crowdfunding') : '<button class="addrow" data-act="addcat">＋ Add a new category</button>');
  if (q) {
    const hits = cats.flatMap(c => c.subs.filter(sub => (sub + ' ' + c.cat).toLowerCase().includes(q)).map(sub => ({ cat: c.cat, sub })));
    return (hits.length ? `<div class="pickrows">${hits.slice(0, 30).map(h => `<button class="pickrow" data-act="pickboth" data-cat="${esc(h.cat)}" data-sub="${esc(h.sub)}"><b>${esc(h.sub)}</b><small>${esc(h.cat)}</small></button>`).join('')}</div>` : `<p class="mut">Nothing matches “${esc(F.q)}”.</p>`) + `<button class="addrow" data-act="addtypeq">＋ Add “${esc(F.q.trim())}” as a new type</button>`;
  }
  const rec = (S.settings.recent || []).filter(r => r.kind === F.kind && cats.some(c => c.cat === r.cat && c.subs.includes(r.sub))).slice(0, 5);
  return (rec.length && !F.pendingSub ? `<h4 class="gtl">Recent</h4><div class="pickrows">${rec.map(h => `<button class="pickrow" data-act="pickboth" data-cat="${esc(h.cat)}" data-sub="${esc(h.sub)}"><b>${esc(h.sub)}</b><small>${esc(h.cat)}</small></button>`).join('')}</div>` : '') + tiles();
}
function subPick() {
  const c = ALL.find(x => x.kind === F.kind && x.cat === F.cat), q = (F.q || '').trim().toLowerCase();
  const subs = c.subs.filter(sub => !q || sub.toLowerCase().includes(q));
  const rec = !q ? (S.settings.recent || []).filter(r => r.kind === F.kind && r.cat === F.cat && c.subs.includes(r.sub)).slice(0, 3) : [];
  const row = sub => `<button class="pickrow" data-act="picksub" data-sub="${esc(sub)}"><b>${esc(sub)}</b></button>`;
  return (rec.length ? `<h4 class="gtl">Recent</h4><div class="pickrows">${rec.map(r => row(r.sub)).join('')}</div><h4 class="gtl">All types</h4>` : '') + (subs.length ? `<div class="pickrows">${subs.map(row).join('')}</div>` : `<p class="mut">${c.subs.length ? 'Nothing matches “' + esc(F.q) + '”.' : 'No types here yet.'}</p>`)
    + (F.adding === 'type' ? addBox('type', 'New type, e.g. ' + (F.kind === 'liability' ? 'Chit fund' : 'Fixed royalty')) : q ? `<button class="addrow" data-act="addtypeq">＋ Add “${esc(F.q.trim())}” to ${esc(F.cat)}</button>` : '<button class="addrow" data-act="addtype">＋ Add a new type</button>');
}
function itemSheet() {
  const liab = F.kind === 'liability';
  const head = (title, back) => `<div class="grab"></div><div class="row">${back ? '<button class="ib big" data-act="itemback" aria-label="Back">←</button>' : ''}<h2 class="sp">${title}</h2><button class="btn ghost" data-act="closesheet" aria-label="Close">✕</button></div>`;
  const kindTabs = F.id ? '' : `<div class="tabs"><button class="btn ${F.kind === 'asset' ? '' : 'sec'}" data-act="kind" data-k="asset">Asset</button><button class="btn ${liab ? '' : 'sec'}" data-act="kind" data-k="liability">Liability</button></div>`;
  if (!F.cat) return head(F.id ? 'Edit item' : liab ? 'Add liability' : 'Add asset') + kindTabs + `<input type="search" data-q placeholder="Search: PPF, FD, gold, home loan…" value="${esc(F.q || '')}" aria-label="Search types"><div id="qres" style="margin-top:12px">${itemPick()}</div>`;
  if (!F.sub) return head(esc(F.cat), true) + `<input type="search" data-q placeholder="Search in ${esc(F.cat)}…" value="${esc(F.q || '')}" aria-label="Search types"><p class="mut" style="margin:10px 0 0">What kind?</p><div id="qres">${subPick()}</div>`;
  const sp = spec(F.kind, F.cat, F.sub), method = sp.method, foreign = F.cur && F.cur !== 'INR', metal = sp.metal || 'gold';
  const preview = itemValue(compileItem(), W.rates);
  const num = (k, lbl, mode = 'decimal') => `<label>${lbl}</label><input inputmode="${mode}" data-f="${k}" value="${esc(F[k] ?? '')}">`;
  const main = method === 'metal' ? `<label>Weight (grams)</label><input class="amtin" inputmode="decimal" data-f="grams" value="${esc(F.grams ?? '')}" autofocus><label>Purity</label><select data-f="purity">${PURITY[metal].map(pu => `<option ${pu[0] === (F.purity || PURITY[metal][0][0]) ? 'selected' : ''}>${pu[0]}</option>`).join('')}</select><p class="mut">Valued at ${fmt(metalRate(W.rates, metal) * 100)}/g (pure) from this version's rates.</p>`
    : method === 'units' ? `<label>Units / quantity</label><input class="amtin" inputmode="decimal" data-f="units" value="${esc(F.units ?? '')}">${num('price', 'Price per unit (' + (F.cur || 'INR') + ')')}`
    : `<label>${liab ? 'Outstanding amount' : 'Current value'} (${esc(F.cur || 'INR')})</label><input class="amtin" inputmode="decimal" data-f="amount" value="${esc(F.amount ?? '')}" placeholder="0">`;
  const more = `<details class="more" data-more ${F.more || F.adding === 'cur' || F.adding === 'owner' ? 'open' : ''}><summary>More details</summary>
    <label>${liab ? 'Lender / owed to' : 'Institution'}</label><input data-f="inst" value="${esc(F.inst || '')}">
    ${method !== 'metal' ? `<label>Currency</label>${F.adding === 'cur' ? addBox('cur', 'Code, e.g. NPR', '<input data-newrate inputmode="decimal" placeholder="₹ for 1 unit (blank = look it up)">') : `<select data-f="cur">${CURRENCIES.map(c => `<option ${c === (F.cur || 'INR') ? 'selected' : ''}>${c}</option>`).join('')}<option value="__new">＋ Add new currency…</option></select>`}` : ''}
    ${foreign && method !== 'metal' ? `<p class="mut">1 ${esc(F.cur)} = ₹${fxRate(W.rates, F.cur).toFixed(2)}</p>` : ''}
    <div class="row"><div class="sp"><label>Owner</label>${F.adding === 'owner' ? addBox('owner', 'Name, e.g. Sibling') : `<select data-f="owner">${OWNERS.map(o => `<option ${o === (F.owner || 'Self') ? 'selected' : ''}>${o}</option>`).join('')}<option value="__new">＋ Add new owner…</option></select>`}</div><div class="sp"><label>Ownership share %</label><input inputmode="decimal" data-f="share" value="${F.share ?? 100}"></div></div>
    ${!liab ? `<label>Liquidity</label><select data-f="liq">${LIQ.map(l => `<option ${l === (F.liq || sp.liq) ? 'selected' : ''}>${l}</option>`).join('')}</select>` : ''}
    ${liab ? `${sp.fields.includes('rate') ? num('rate', 'Interest rate %') : ''}${sp.fields.includes('emi') ? num('emi', 'EMI (₹)') : ''}${sp.fields.includes('end') ? `<label>End date</label><input type="date" data-f="end" value="${esc(F.end || '')}">` : ''}${sp.fields.includes('due') ? `<label>Due date</label><input type="date" data-f="due" value="${esc(F.due || '')}">` : ''}${sp.fields.includes('linked') ? `<label>Linked asset</label><input data-f="linked" value="${esc(F.linked || '')}">` : ''}` : `<label>Maturity / end date (optional)</label><input type="date" data-f="maturity" value="${esc(F.maturity || '')}">`}
    <label>Notes</label><input data-f="notes" value="${esc(F.notes || '')}">
    ${F.id ? '<div class="row" style="margin-top:14px"><button class="btn ghost" data-act="dupitem">Duplicate</button><button class="btn warn" data-act="delitem">Delete</button></div>' : ''}</details>`;
  return head(F.id ? 'Edit item' : liab ? 'Add liability' : 'Add asset') + `<button class="chosen" data-act="itemback"><span class="sp"><small>${esc(F.cat)}</small><b>${esc(F.sub)}</b></span><span class="lnk2">Change</span></button>
  <label>Name</label><input data-f="name" value="${esc(F.name || '')}" placeholder="e.g. ${liab ? 'Home loan' : 'HDFC savings'}">${main}${more}
  <div class="stickyact"><div class="sp"><small class="mut">Value (INR)</small><b class="num" id="prev">${liab ? '-' : ''}${fmt(preview)}</b></div>${F.id ? '' : '<button class="btn ghost" data-act="saveitem" data-next="1">Add another</button>'}<button class="btn" data-act="saveitem">${F.id ? 'Done' : 'Add'}</button></div>`;
}
function compileItem() {
  const sp = spec(F.kind, F.cat, F.sub), pm = x => toMinor(x), pf = x => parseFloat(x) || 0;
  const it = { id: F.id || uid(), kind: F.kind, cat: F.cat, sub: F.sub, name: F.name || F.sub, inst: F.inst || '', owner: F.owner || 'Self', share: F.share === '' ? 100 : pf(F.share ?? 100), cur: F.cur || 'INR', method: sp.method, liq: F.liq || sp.liq, notes: F.notes || '', maturity: F.maturity || '', rate: F.rate, emi: F.emi, end: F.end, due: F.due, linked: F.linked };
  if (sp.method === 'metal') { it.metal = sp.metal; it.grams = pf(F.grams); it.purity = F.purity || PURITY[sp.metal][0][0]; it.cur = 'INR'; }
  else if (sp.method === 'units') { it.units = pf(F.units); it.price = pm(F.price); }
  else it.amount = pm(F.amount);
  return it;
}
function openItem(it) {
  F = it ? { ...it, amount: it.amount != null ? it.amount / 100 : '', price: it.price != null ? it.price / 100 : '' } : { kind: 'asset', owner: 'Self', share: 100, cur: 'INR' };
  sheet(itemSheet());
}
function refreshItemSheet() { const y = $('.sheet')?.scrollTop; sheet(itemSheet()); if ($('.sheet')) $('.sheet').scrollTop = y; }

/* ---------------- Save dialog ---------------- */
function summary(oldV, items) {
  const o = Object.fromEntries(oldV.items.map(i => [i.id, i])), n = Object.fromEntries(items.map(i => [i.id, i]));
  const added = items.filter(i => !o[i.id]), removed = oldV.items.filter(i => !n[i.id]);
  const changed = items.filter(i => o[i.id] && (itemValue(o[i.id], oldV.rates) !== itemValue(i, W.rates) || o[i.id].name !== i.name));
  return { added, removed, changed, before: tot(oldV).net, after: totals(items, W.rates, opts()).net };
}
const suggestName = () => { const base = new Date().toLocaleString('en-GB', { month: 'short', year: 'numeric' }); let n = base, i = 2; while (S.versions.some(v => v.name.toLowerCase() === n.toLowerCase())) n = base + ' (' + i++ + ')'; return n; };
let SD = { mode: 'new', name: '', asOf: '', upd: false };
const overBase = () => { const id = W.baseId || W.fromId, b = id && S.versions.find(v => v.id === id); return b && b.status === 'saved' ? b : null; };
function saveSheet() {
  const base = overBase(), nm = base ? base.name : '';
  const over = SD.mode === 'over', draft = SD.mode === 'draft';
  const modes = [...(base ? [['over', `Overwrite “${esc(nm)}”`, 'Replaces its saved numbers. The last 5 states are kept for undo.']] : []), ['new', 'Save as a new version', 'Keeps every existing version as it is.'], ['draft', 'Save as a draft', 'Not counted in trends until you finish it.']];
  let body;
  if (!over) body = `<label>Version name</label><input data-sd="name" value="${esc(SD.name)}" placeholder="e.g. Dec 2026 · After flat booking"><label>As-of date</label><input type="date" data-sd="asOf" value="${esc(SD.asOf)}">`;
  else { const s = summary(base, W.items); body = `<div class="card" style="margin-top:12px"><b>What changes in “${esc(nm)}”</b><p class="mut">${s.added.length} added · ${s.removed.length} removed · ${s.changed.length} changed</p><p style="margin:0">Net worth ${money(s.before)} → <b>${money(s.after)}</b></p></div><label style="display:flex;gap:8px;align-items:center"><input type="checkbox" style="width:auto;min-height:0" data-sd="upd" ${SD.upd ? 'checked' : ''}> Update rates to now (keeps the saved rates if unticked)</label>`; }
  return `<div class="grab"></div><h2 style="font-size:20px">Save</h2><p class="mut" style="margin:4px 0 0">${plural(W.items.length, "item", "items")} · net worth ${money(totals(W.items, W.rates, opts()).net, 1)}</p>
  <div class="radios" role="radiogroup" aria-label="How to save">${modes.map(([k, l, d]) => `<button class="rad ${SD.mode === k ? 'on' : ''}" role="radio" aria-checked="${SD.mode === k}" data-act="sdmode" data-k="${k}"><i></i><span><b>${l}</b><small>${d}</small></span></button>`).join('')}</div>${body}<div class="err" id="err"></div>
  <button class="btn ${over ? 'warn' : ''} block" style="margin-top:14px" data-act="dosave">${over ? 'Overwrite “' + esc(nm) + '”' : draft ? 'Save draft' : 'Save as new version'}</button>
  <div class="altrow"><button class="lnkbtn" data-act="closesheet">Keep editing</button></div>`;
}
async function doSave() {
  W.items = W.items.filter(i => !(i.starter && itemValue(i, W.rates) === 0)).map(({ starter, ...i }) => i);
  const base = SD.mode === 'over' ? overBase() : W.baseId && S.versions.find(v => v.id === W.baseId), now = new Date().toISOString();
  if (SD.mode !== 'over' && W.keepIds) W.items = W.items.map(i => ({ ...i, id: uid() }));
  if (SD.mode === 'over') {
    base.history = [...(base.history || []), { at: now, copy: JSON.parse(JSON.stringify({ name: base.name, asOf: base.asOf, items: base.items, rates: base.rates })) }].slice(-5);
    const nn = (W.name || '').trim();
    if (nn && nn !== base.name) { if (S.versions.some(v => v.id !== base.id && v.name.toLowerCase() === nn.toLowerCase())) return $('#err').textContent = 'Another version already uses that name. Change the name at the top of the editor.'; base.name = nn; }
    base.asOf = W.asOf || base.asOf;
    base.items = W.items; base.modifiedAt = now; if (SD.upd) base.rates = JSON.parse(JSON.stringify(S.rates));
    toast('Version overwritten');
  } else {
    const name = SD.name.trim(); if (!name) return $('#err').textContent = 'Give the version a name first (type it above).';
    if (S.versions.some(v => v.name.toLowerCase() === name.toLowerCase() && v.id !== (SD.mode === 'draft' ? W.baseId : null))) return $('#err').textContent = 'A version with this name already exists.';
    if (SD.mode === 'draft' && W.baseId && S.versions.find(v => v.id === W.baseId)?.status === 'draft') { const d = S.versions.find(v => v.id === W.baseId); Object.assign(d, { name, asOf: SD.asOf, items: W.items, modifiedAt: now }); }
    else S.versions.push({ id: uid(), name, asOf: SD.asOf || today(), status: SD.mode === 'draft' ? 'draft' : 'saved', notes: '', capturedAt: now, modifiedAt: now, items: W.items, rates: JSON.parse(JSON.stringify(W.rates)), history: [] });
    toast(SD.mode === 'draft' ? 'Draft saved' : 'Version saved');
  }
  if (SD.mode !== 'draft') { S.settings.onboarding = false; Stats.count(SD.mode === 'over' ? 'so' : 'sn'); }
  S.autosave = null; await persist(); sheet(''); W = null; (SD.mode === 'draft' ? goHist() : go('home'));
}
const dirty = () => JSON.stringify(W.items) !== W.orig;
function startEdit(v, copyFrom, opt = {}) {
  const src = v || copyFrom, keep = opt.keepIds && !v;
  W = { baseId: v?.id || null, fromId: keep ? copyFrom.id : null, keepIds: keep, name: v ? v.name : '', asOf: v ? v.asOf : today(), items: src ? JSON.parse(JSON.stringify(src.items)).map(i => v || keep ? i : { ...i, id: uid() }) : [], rates: src && v ? JSON.parse(JSON.stringify(src.rates)) : JSON.parse(JSON.stringify(S.rates)) };
  W.orig = JSON.stringify(W.items);
  go('edit');
}

/* ---------------- Render + events ---------------- */
function render() {
  if (S) applyCustom(S.settings);
  const off = { zakat: !flag('zakat'), zplan: !flag('zakat'), 'set-modules': !flag('zakat'), ins: !flag('insurance'), logins: !flag('logins'), 'set-data': !flag('excel'), 'set-support': !flag('support'), 'set-loans': !flag('loans') };
  if (S && off[route]) route = 'home';
  const app = $('#app'); document.documentElement.dataset.theme = S?.settings.theme || 'auto';
  if (!S && !['setpw', 'reckey', 'cloudsetup', 'cloudlock', 'welcome', 'lock', 'inherit'].includes(route)) route = 'welcome';
  app.innerHTML = ({ welcome, setpw: () => setpw(), lock: () => lock(), cloudsetup, cloudlock: () => cloudlock(), home, edit: editor, rates, settings, 'set-display': setDisplay, 'set-cats': setCats, 'set-currency': setCurrency, 'set-about': setAbout, 'set-data': setData, 'set-modules': setModules, 'set-privacy': setPrivacy, 'set-iam': IAM.screen, 'set-support': SP.screen, 'set-loans': LN.screen, inherit: () => IAM.inheritScreen(LOGOFULL), 'set-security': setSecurity, 'set-sync': setSync, zakat: ZK.screen, ins: INS.screen, logins: LG.screen, zplan: ZK.planScreen, compare: () => compare(W?.a, W?.b) }[route] || home)();
  if (route === 'compare') { /* uses W as scratch */ }
  if (S) { Stats.view(route); const fe = { compare: 'compare', rates: 'rates', ins: 'insurance', logins: 'logins' }[route]; if (fe) Stats.feat(fe); maybeAsk(); }
}
const pwScore = p => Math.min(4, (p.length >= 8) + (p.length >= 12) + (/[A-Z]/.test(p) && /[a-z]/.test(p)) + (/\d/.test(p) && /[^A-Za-z0-9]/.test(p)));
function download(name, text, type = 'application/json') { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type })); a.download = name; a.click(); }
function downloadBlob(name, blob) { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); }
const fileSafe = t => String(t).replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '-') || 'version';
let IMP = null;
function pickXlsx(cb) { const i = document.createElement('input'); i.type = 'file'; i.accept = '.xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'; i.onchange = async () => { if (i.files[0]) cb(await i.files[0].arrayBuffer(), i.files[0].name); }; i.click(); }
function importSheet() {
  const head = `<div class="grab"></div><div class="row"><h2 class="sp">Import from Excel</h2><button class="btn ghost" data-act="closesheet">✕</button></div><p class="mut">${esc(IMP.file)}</p>`;
  if (IMP.errors.length) return head + `<div class="warnbox"><b>${IMP.errors.length} problem${IMP.errors.length > 1 ? 's' : ''} found.</b> Nothing was imported. Fix these in the file and try again.</div><ul class="errs">${IMP.errors.slice(0, 20).map(e => `<li>${esc(e)}</li>`).join('')}</ul>${IMP.errors.length > 20 ? `<p class="mut">…and ${IMP.errors.length - 20} more.</p>` : ''}<div class="two2" style="margin-top:14px"><button class="btn ghost" data-act="xltemplate">Download template</button><button class="btn" data-act="ximport">Choose file again</button></div>`;
  const t = totals(IMP.items, S.rates, opts()), sv = S.versions;
  const mode = IMP.mode, tgt = sv.find(v => v.id === IMP.target) || sv[0];
  const modes = [['new', 'Create a new version', 'Adds the imported rows as a new saved version.'], ...(sv.length ? [['add', 'Add to an existing version', 'Appends the rows to the version you pick.'], ['replace', 'Replace an existing version’s items', 'Swaps its items for the imported ones. The last 5 states are kept for undo.']] : [])];
  return head + `<div class="two2"><div class="stat"><span>Rows ready</span><b>${IMP.items.length}</b><small>${IMP.items.filter(i => i.kind === 'asset').length} assets · ${plural(IMP.items.filter(i => i.kind === 'liability').length, 'liability', 'liabilities')}</small></div><div class="stat"><span>Net worth</span><b class="num">${money(t.net, 1)}</b><small>at current rates</small></div></div>
  <div class="gc" style="margin-top:12px;max-height:200px;overflow:auto">${IMP.items.slice(0, 40).map(i => `<div class="gi"><span class="sp"><b>${esc(i.name)}</b><small>${esc(i.cat)} · ${esc(i.sub)}</small></span><span class="num ${i.kind === 'liability' ? 'l' : ''}">${i.kind === 'liability' ? '-' : ''}${money(itemValue(i, S.rates))}</span></div>`).join('')}${IMP.items.length > 40 ? `<div class="gi mut">…and ${IMP.items.length - 40} more</div>` : ''}</div>
  <div class="radios">${modes.map(([k, l, d]) => `<button class="rad ${mode === k ? 'on' : ''}" role="radio" aria-checked="${mode === k}" data-act="impmode" data-k="${k}"><i></i><span><b>${l}</b><small>${d}</small></span></button>`).join('')}</div>
  ${mode === 'new' ? `<label>Version name</label><input data-imp="name" value="${esc(IMP.name)}"><label>As-of date</label><input type="date" data-imp="asOf" value="${esc(IMP.asOf)}">` : `<label>Version</label><select data-imp="target">${sv.map(v => `<option value="${v.id}" ${v.id === (tgt && tgt.id) ? 'selected' : ''}>${esc(v.name)} (${esc(v.asOf)})</option>`).join('')}</select>`}
  <div class="err" id="err"></div><div class="stickyact"><button class="btn ${mode === 'replace' ? 'warn' : ''} block" data-act="impgo">${mode === 'new' ? 'Import as new version' : mode === 'add' ? 'Add rows' : 'Replace items'}</button></div>`;
}
async function doImport() {
  const now = new Date().toISOString();
  if (IMP.mode === 'new') {
    const name = IMP.name.trim(); if (!name) return $('#err').textContent = 'Give the version a name.';
    if (S.versions.some(v => v.name.toLowerCase() === name.toLowerCase())) return $('#err').textContent = 'A version with this name already exists.';
    S.versions.push({ id: uid(), name, asOf: IMP.asOf || today(), status: 'saved', notes: '', capturedAt: now, modifiedAt: now, items: IMP.items, rates: JSON.parse(JSON.stringify(S.rates)), history: [] });
  } else {
    const v = S.versions.find(x => x.id === (IMP.target || S.versions[0].id));
    if (IMP.mode === 'replace') v.history = [...(v.history || []), { at: now, copy: JSON.parse(JSON.stringify({ name: v.name, asOf: v.asOf, items: v.items, rates: v.rates })) }].slice(-5);
    v.items = IMP.mode === 'replace' ? IMP.items : [...v.items, ...IMP.items]; v.modifiedAt = now;
  }
  await persist(); sheet(''); toast(IMP.items.length + ' rows imported'); IMP = null; goHist();
}
function startImport() {
  pickXlsx(async (buf, name) => {
    try { const r = await parseWorkbook(buf, uid); IMP = { ...r, file: name, mode: 'new', name: r.meta.name ? r.meta.name + ' (imported)' : suggestName(), asOf: /^\d{4}-\d{2}-\d{2}$/.test(r.meta.asOf) ? r.meta.asOf : today(), target: S.versions[0]?.id }; if (S.versions.some(v => v.name.toLowerCase() === IMP.name.toLowerCase())) IMP.name = suggestName(); sheet(importSheet()); Stats.feat('excel_import'); }
    catch (e) { toast(e.message); }
  });
}
function pick(cb) { const i = document.createElement('input'); i.type = 'file'; i.accept = '.json,application/json'; i.onchange = async () => cb(await i.files[0].text()); i.click(); }
function promptSheet(title, label, cta, act, extra = '') { sheet(`<div class="row"><h2 class="sp">${title}</h2><button class="btn ghost" data-act="closesheet">✕</button></div><label>${label}</label><input id="pw" type="password">${extra}<div class="err" id="err"></div><button class="btn block" style="margin-top:14px" data-act="${act}">${cta}</button>`); }

let restoreText = null;
const ci = (a, b) => String(a).trim().toLowerCase() === String(b).trim().toLowerCase();
async function lookupRate(code) { try { const j = await (await fetch('https://api.frankfurter.dev/v1/latest?base=' + code + '&symbols=INR')).json(); return j.rates?.INR || 0; } catch { return 0; } }
async function addCurrency(codeRaw, rateRaw) {
  const code = String(codeRaw).trim().toUpperCase(); if (!/^[A-Z]{3}$/.test(code)) return 'Use the 3-letter currency code, for example NPR.';
  if (CURRENCIES.includes(code)) return code + ' is already in your list.';
  let rate = parseFloat(String(rateRaw || '').replace(/,/g, '')); if (!(rate > 0)) rate = await lookupRate(code);
  if (!(rate > 0)) return 'Could not look up ' + code + '. Type its rate in rupees.';
  S.settings.currencies = [...CURRENCIES, code]; S.rates.fx[code] = rate; if (W) W.rates.fx[code] = rate;
  applyCustom(S.settings); await persist(); return '';
}
let asT;
function autosave() {
  if (!W || W.sample || S?.demo) return; clearTimeout(asT);
  asT = setTimeout(async () => { if (!W || !S || !dirty()) return; S.autosave = { at: new Date().toISOString(), baseId: W.baseId, fromId: W.fromId || null, keepIds: !!W.keepIds, name: W.name, asOf: W.asOf, items: W.items, rates: W.rates, orig: W.orig }; try { if (!Cloud.active) await Vault.save(S); } catch (e) { console.error(e); } }, 1500);
}
const clearAuto = async () => { clearTimeout(asT); if (S?.autosave) { S.autosave = null; if (!Cloud.active && !S.demo) await Vault.save(S).catch(() => { }); } };
// Demo only: a Zakat plan that is active with part of it paid, and a few insurance policies.
const isoAdd = (iso, n) => new Date(Date.parse(iso + 'T00:00:00Z') + n * 864e5).toISOString().slice(0, 10);
function seedDemo(st, v) {
  const t = today(), now = new Date().toISOString(), ago = n => isoAdd(t, -n);
  st.settings.zakat = { ...st.settings.zakat, enabled: true };
  const rules = { ...ZAKAT.DEFAULT_RULES() };
  const calc = { rules, overrides: {}, zakatDate: v.asOf, enabledAt: now };
  st.zakat.calcs[v.id] = calc;
  const r = ZAKAT.calcZakat(v, calc), due = r.totals.due, give = r.totals.giveAway || 0;
  const pct = (n, p) => Math.round(n * p / 100 / 100) * 100;
  const L = (purpose, recipient, planned, extra = {}) => ({ id: uid(), purpose, recipient, planned, target: '', remind: 'none', notes: '', created: ago(70), ...extra });
  const lines = [L('poor', 'Neighbourhood families (monthly rations)', pct(due, 35), { remind: 'monthly' }), L('medical', 'Hospital bills of needy patients', pct(due, 25)), L('education', 'School fees for two students', pct(due, 20)), L('orphanage', 'Local orphanage', pct(due, 20))];
  if (give > 0) lines.push(L('interest', 'Given away without reward', give));
  const P = (line, frac, date, recipient, via) => ({ id: uid(), lineId: line.id, amount: Math.round(line.planned * frac / 100) * 100, date, recipient, via, note: '' });
  const payments = [P(lines[0], 0.5, ago(55), 'Rations, December', 'Bank transfer'), P(lines[0], 0.25, ago(20), 'Rations, January', 'UPI'), P(lines[1], 0.6, ago(33), 'City hospital', 'Bank transfer'), P(lines[2], 1, ago(48), 'School fees, term 2', 'Cheque')];
  if (give > 0) payments.push(P(lines[4], 0.5, ago(12), 'Charity trust', 'Bank transfer'));
  st.zakat.plans.push({ id: uid(), name: 'Zakat ' + t.slice(0, 4), versionId: v.id, start: ago(75), end: isoAdd(t, 290), lines, payments, createdAt: now });
  const m = n => n * 100, N = (name, relation, pct2) => ({ name, relation, pct: pct2 });
  const base = { insurer: '', policyNo: '', insured: 'Self', source: '', linked: '', conditions: '', nominees: [N('Spouse', 'Spouse', 100)], freq: 'yearly', premium: 0, nextDue: '', expiry: '', helpline: '', docLocation: '', docUrl: '', notes: '', share: true, updatedAt: now };
  const mk = (type, o) => ({ id: uid(), type, checklist: INSMOD.defaultChecklist(type), ...base, ...o });
  st.insurance.policies.push(
    mk('term', { name: 'Term life 2 crore', insurer: 'HDFC Life', policyNo: 'TL-4821907', sum: m(20000000), premium: m(24500), nextDue: isoAdd(t, 18), expiry: isoAdd(t, 365 * 22), helpline: '1800 266 9777', docLocation: 'Folder in the Drive, Insurance', nominees: [N('Spouse', 'Spouse', 70), N('Child', 'Child', 30)] }),
    mk('health', { name: 'Family health floater', insurer: 'Niva Bupa', policyNo: 'FH-7745120', insured: 'Self, spouse, child', sum: m(1000000), premium: m(31800), nextDue: isoAdd(t, 52), expiry: isoAdd(t, 52), helpline: '1860 500 8888' }),
    mk('accident', { name: 'Personal accident cover', insurer: 'Tata AIG', policyNo: 'PA-3390218', sum: m(5000000), premium: m(3200), nextDue: isoAdd(t, -6), expiry: isoAdd(t, 200) }),
    mk('bundled', { name: 'Salary account accident cover', insurer: 'HDFC Bank', source: 'Bank account', linked: 'Salary account', conditions: 'Account must be active and have a salary credit in the last 90 days.', sum: m(2500000), freq: 'none', nominees: [N('Spouse', 'Spouse', 100)] }),
    mk('group', { name: 'Employer group term cover', insurer: 'ICICI Lombard (employer)', policyNo: 'GRP-55120', sum: m(7500000), freq: 'none', notes: 'Ends when I leave the company.', share: false }),
  );
}
const sampleItems = rich => [mkItem('asset', 'Cash and bank', 'Savings account', 'HDFC savings', { amount: 42000000 }), mkItem('asset', 'Deposits', 'Bank fixed deposit', 'SBI FD', { amount: 80000000 }), mkItem('asset', 'Retirement', 'EPF', 'EPF', { amount: 125000000 }), mkItem('asset', 'Real estate', 'Primary home', 'Flat', { amount: 950000000 }), mkItem('liability', 'Home and property loans', 'Home loan', 'Home loan', { amount: 420000000 }), ...(rich ? [mkItem('asset', 'Gold and precious metals', 'Gold jewellery', 'Family gold', { grams: 120 }), mkItem('asset', 'Mutual funds and ETFs', 'Index fund', 'Nifty 50 index fund', { units: 1800, price: 2450000 }), mkItem('asset', 'Interest to give away', 'Savings account interest', 'Savings interest this year', { amount: 1850000 })] : [])];
document.addEventListener('click', async e => {
  const el = e.target.closest('[data-act]'); if (!el) return; const a = el.dataset.act, id = el.dataset.id;
  if (el.tagName === 'A') e.preventDefault();
  try {
    if (a.startsWith('sp') && await SP.click(a, el)) return;
    if (a.startsWith('ln') && await LN.click(a, el)) return;
    if (a.startsWith('iam') && (await IAM.click(a, el) || await IAM.inheritClick(a, el))) return;
    if (a[0] === 'z' && await ZK.click(a, el, e)) return;
    if (a[0] === 'i' && await INS.click(a, el, e)) return;
    if (a.startsWith('lg') && await LG.click(a, el)) return;
    switch (a) {
      case 'google': if (!configured()) { toast('Cloud sync is not set up in this build yet. Use "this device only".'); break; } el.disabled = true; await Cloud.signIn(); break;
      case 'cloudcreate': {
        const p = $('#pw1').value, c = $('#pw2').value;
        if (p.length < 10) return $('#err').textContent = 'Use at least 10 characters.'; if (p !== c) return $('#err').textContent = 'Passphrases do not match.';
        el.disabled = true; el.textContent = 'Encrypting…'; S = newState(); S.settings.onboarding = true; const k = await Cloud.setup(p); Cloud.active = true; await Cloud.flush(S); IAM.heartbeat(true); $('#app').innerHTML = reckey(k); break;
      }
      case 'cloudunlock': await doCloudUnlock(false); break;
      case 'cloudunlockkey': await doCloudUnlock(true); break;
      case 'cloudout': await Cloud.signOut(); IAM.reset(); SP.reset(); LN.reset(); S = null; W = null; sheet(''); if (await Vault.exists()) { route = 'lock'; $('#app').innerHTML = lock(); } else go('welcome'); break;
      case 'syncnow': { await Cloud.flush(S); const ch = await Cloud.pull(S); if (ch.length) toast('Updated from another device: ' + ch.join(', ')); else toast('Up to date'); render(); break; }
      case 'device': sheet(''); go('setpw'); break;
      case 'back': go('welcome'); break;
      case 'createvault': {
        const p = $('#pw1').value, c = $('#pw2').value;
        if (p.length < 10) return $('#err').textContent = 'Use at least 10 characters.'; if (p !== c) return $('#err').textContent = 'Passwords do not match.';
        el.disabled = true; el.textContent = 'Encrypting…'; S = newState(); S.settings.onboarding = true;
        const k = await Vault.create(p, S); $('#app').innerHTML = reckey(k); break;
      }
      case 'copykey': toast(await copyText(noteText(rkNote())) ? 'Key and note copied' : 'Could not copy. Use Download or Print.'); break;
      case 'savekey': downloadBlob('worthy-recovery-key.txt', new Blob([noteText(rkNote())], { type: 'text/plain' })); break;
      case 'printkey': printNote(rkNote()); break;
      case 'keydone': if (!$('#saved').checked) return toast('Tick the box once the key is saved'); RK = ''; unlockedAt = Date.now(); go('home'); break;
      case 'newkey': promptSheet('New recovery key', 'Your current ' + secretWord(), 'Make a new key', 'donewkey', '<p class="mut">The old recovery key stops working when you make a new one.</p>'); break;
      case 'donewkey': {
        const p = $('#pw').value; el.disabled = true;
        try { sheet(newKeySheet(await (Cloud.active ? Cloud : Vault).newRecovery(p))); } catch (x) { if (x.name !== 'OperationError') throw x; $('#err').textContent = `That ${secretWord()} is not right.`; el.disabled = false; } break;
      }
      case 'newkeydone': RK = ''; sheet(''); break;
      case 'unlock': await doUnlock(false); break;
      case 'usekey': $('#lbl').textContent = 'Recovery key'; $('#pw').type = 'text'; $('#pw').value = ''; el.dataset.act = 'usepw'; el.textContent = 'Use my ' + (route === 'cloudlock' ? 'passphrase' : 'password'); $('#err').textContent = ''; $('#pw').focus(); $('.full button[data-act=unlock],.full button[data-act=cloudunlock]').dataset.act = Cloud.user && route === 'cloudlock' ? 'cloudunlockkey' : 'unlockkey'; break;
      case 'usepw': $('#app').innerHTML = route === 'cloudlock' ? cloudlock() : lock(); $('#pw').focus(); break;
      case 'unlockkey': await doUnlock(true); break;
      case 'restore': pick(t => { restoreText = t; promptSheet('Restore backup', 'Backup password', 'Restore', 'dorestore'); }); break;
      case 'dorestore': try { S = await Vault.restoreBackup(restoreText, $('#pw').value, false); S.rates ||= DEFAULT_RATES(); ZK.setDefaults(S); INS.setDefaults(S); sheet(''); unlockedAt = Date.now(); go('home'); } catch { $('#err').textContent = 'Wrong password or invalid backup.'; } break;
      case 'nav': { const k = el.dataset.k; if (k === 'add') { if (route === 'edit') return openItem(); const l = latest(); startEdit(null, l, { keepIds: true }); if (!l) openItem(); return; } go(k); break; }
      case 'starter': { const n = el.dataset.k; picked.has(n) ? picked.delete(n) : picked.add(n); render(); break; }
      case 'startgo': { startEdit(null, null); W.items = STARTERS.filter(([n]) => picked.has(n)).map(([, k, c, sub, nm]) => mkItem(k, c, sub, undefined, { starter: true })); W.name = ''; render(); break; }
      case 'sample': { startEdit(null, null); W.items = sampleItems(); W.sample = true; render(); break; }
      case 'demo': { S = newState(); S.demo = true; const now = new Date().toISOString(); S.versions.push({ id: uid(), name: 'Sample data', asOf: today(), status: 'saved', notes: '', capturedAt: now, modifiedAt: now, items: sampleItems(true), rates: JSON.parse(JSON.stringify(S.rates)), history: [] }); seedDemo(S, S.versions[0]); unlockedAt = Date.now(); go('home'); break; }
      case 'allocview': allocView = el.dataset.k; render(); break;
      case 'updnow': { const l = latest(); startEdit(null, l, { keepIds: true }); if (!l) openItem(); break; }
      case 'newver': {
        const l = latest(); if (!l) return startEdit(null, null);
        sheet(`<div class="row"><h2 class="sp">New version</h2><button class="btn ghost" data-act="closesheet">✕</button></div><button class="btn block" data-act="copynew">Copy “${esc(l.name)}” and edit changes</button><br><button class="btn sec block" data-act="blanknew">Start blank</button><br><br><button class="btn ghost block" data-act="ximport">Import from Excel</button>`); break;
      }
      case 'copynew': sheet(''); startEdit(null, latest()); break;
      case 'blanknew': sheet(''); startEdit(null, null); break;
      case 'openver': { if (e.target.closest('[data-act=vmenu]')) break; startEdit(S.versions.find(v => v.id === id)); break; }
      case 'vmenu': { e.stopPropagation(); const v = S.versions.find(x => x.id === id);
        sheet(`<div class="row"><h2 class="sp">${esc(v.name)}</h2><button class="btn ghost" data-act="closesheet">✕</button></div>
        <button class="btn sec block" data-act="vact" data-id="${id}" data-k="rename">Rename / change date</button><br><br>${ZK.versionMenu(v)}${v.status === 'saved' && saved().indexOf(v) > 0 ? `<button class="btn sec block" data-act="vact" data-id="${id}" data-k="cmpprev">Compare with previous</button><br><br>` : ''}<button class="btn sec block" data-act="vact" data-id="${id}" data-k="dup">Duplicate</button><br><br>
        ${v.status === 'saved' ? `<button class="btn sec block" data-act="vact" data-id="${id}" data-k="pin">${S.pinned === id ? 'Unpin from dashboard' : 'Pin to dashboard'}</button><br><br>` : ''}
        ${v.history?.length ? `<button class="btn sec block" data-act="vact" data-id="${id}" data-k="undo">Undo last overwrite (${v.history.length} kept)</button><br><br>` : ''}
        ${flag('excel') ? `<button class="btn sec block" data-act="vact" data-id="${id}" data-k="xlsx">Export to Excel</button><br><br>` : ''}<button class="btn warn block" data-act="vact" data-id="${id}" data-k="del">Delete</button>`); break; }
      case 'vact': { const v = S.versions.find(x => x.id === id), k = el.dataset.k;
        if (k === 'cmpprev') { const sv = saved(), i = sv.indexOf(v); W = { a: sv[i - 1].id, b: v.id }; sheet(''); go('compare'); break; }
        if (k === 'xlsx') { Stats.feat('excel_export'); downloadBlob('Worthy-' + fileSafe(v.name) + '.xlsx', await exportVersion(v)); sheet(''); break; }
        if (k === 'rename') { sheet(`<h2>Rename</h2><label>Name</label><input data-rn="name" value="${esc(v.name)}"><label>As-of date</label><input type="date" data-rn="asOf" value="${esc(v.asOf)}"><button class="btn block" style="margin-top:14px" data-act="dorename" data-id="${id}">Save</button>`); break; }
        if (k === 'dup') { let n = v.name + ' copy', i = 2; while (S.versions.some(x => x.name === n)) n = v.name + ' copy ' + i++; S.versions.push({ ...JSON.parse(JSON.stringify(v)), id: uid(), name: n, history: [], capturedAt: new Date().toISOString(), modifiedAt: new Date().toISOString() }); toast('Duplicated'); }
        if (k === 'pin') S.pinned = S.pinned === id ? null : id;
        if (k === 'undo') { const h = v.history.pop(); Object.assign(v, { items: h.copy.items, rates: h.copy.rates }); toast('Reverted to previous state'); }
        if (k === 'del') { const lk = ZK.linkedPlansFor(id); if (!confirm('Delete "' + v.name + '"? This cannot be undone.' + (lk.length ? '\n\nZakat plans linked to it (' + lk.map(p => p.name).join(', ') + ') become drafts; their lines and payments stay.' : ''))) break; ZK.onVersionDeleted(id); S.versions = S.versions.filter(x => x.id !== id); if (S.pinned === id) S.pinned = null; }
        await persist(); sheet(''); render(); break; }
      case 'dorename': { const v = S.versions.find(x => x.id === id), n = $('[data-rn=name]').value.trim(); if (!n || S.versions.some(x => x.id !== id && x.name.toLowerCase() === n.toLowerCase())) return toast('Name is empty or already used'); v.name = n; v.asOf = $('[data-rn=asOf]').value || v.asOf; await persist(); sheet(''); render(); break; }
      case 'comparepick': W = null; go('compare'); break;
      case 'cmpswap': { const a = $('[data-cmp=a]').value, b = $('[data-cmp=b]').value; W = { ...(W || {}), a: b, b: a }; render(); break; }
      case 'cmpall': W = { ...(W || {}), a: $('[data-cmp=a]').value, b: $('[data-cmp=b]').value, showAll: !W?.showAll }; render(); break;
      case 'additem': openItem(); if (el.dataset.cat) { F.kind = el.dataset.kind; F.cat = el.dataset.cat; refreshItemSheet(); } break;
      case 'edititem': openItem(W.items.find(i => i.id === id)); break;
      case 'kind': F = { kind: el.dataset.k, owner: 'Self', share: 100, cur: 'INR' }; refreshItemSheet(); break;
      case 'pickcat': F.cat = el.dataset.cat; F.sub = ''; F.q = ''; if (F.pendingSub) { const k = F.kind + '|' + F.cat, cs = S.settings.customSubs ||= {}; (cs[k] ||= []).push(F.pendingSub); applyCustom(S.settings); F.sub = F.pendingSub; F.pendingSub = ''; F.liq = spec(F.kind, F.cat, F.sub)?.liq; await persist(); } refreshItemSheet(); break;
      case 'picksub': F.q = ''; F.sub = el.dataset.sub; F.liq = spec(F.kind, F.cat, F.sub)?.liq; refreshItemSheet(); break;
      case 'pickboth': F.q = ''; F.cat = el.dataset.cat; F.sub = el.dataset.sub; F.liq = spec(F.kind, F.cat, F.sub)?.liq; refreshItemSheet(); break;
      case 'itemback': F.adding = ''; F.q = ''; if (F.sub) F.sub = ''; else { F.cat = ''; F.pendingSub = ''; } refreshItemSheet(); break;
      case 'addcat': F.adding = 'cat'; refreshItemSheet(); break;
      case 'addtype': F.adding = 'type'; refreshItemSheet(); break;
      case 'addtypeq': { const v = (F.q || '').trim(); if (!v) break; if (F.cat) { F.adding = 'type'; refreshItemSheet(); $('[data-newval]').value = v; } else { F.pendingSub = v; F.q = ''; refreshItemSheet(); } break; }
      case 'canceladd': F.adding = ''; refreshItemSheet(); break;
      case 'addnew': {
        const w = F.adding, v = ($('[data-newval]')?.value || '').trim(), st = S.settings; if (!v) return toast('Type a name first');
        if (w === 'type') { const c = ALL.find(x => x.kind === F.kind && x.cat === F.cat), have = c.subs.find(x => ci(x, v)); if (!have) { const k = F.kind + '|' + F.cat; ((st.customSubs ||= {})[k] ||= []).push(v); applyCustom(st); } F.sub = have || v; F.q = ''; F.liq = spec(F.kind, F.cat, F.sub)?.liq; }
        else if (w === 'cat') { const have = ALL.find(c => c.kind === F.kind && ci(c.cat, v)); if (!have) { (st.customCats ||= []).push({ kind: F.kind, cat: v }); applyCustom(st); } F.cat = have ? have.cat : v; F.q = ''; F.sub = ''; if (F.pendingSub) { const k = F.kind + '|' + F.cat; ((st.customSubs ||= {})[k] ||= []).push(F.pendingSub); applyCustom(st); F.sub = F.pendingSub; F.pendingSub = ''; F.liq = spec(F.kind, F.cat, F.sub)?.liq; F.adding = ''; } else { await persist(); F.adding = 'type'; return refreshItemSheet(); } }
        else if (w === 'owner') { const have = OWNERS.find(o => ci(o, v)); if (!have) (st.customOwners ||= []).push(v); applyCustom(st); F.owner = have || v; }
        else if (w === 'cur') { const err = await addCurrency(v, $('[data-newrate]')?.value); if (err) return toast(err); F.cur = v.toUpperCase(); }
        F.adding = ''; await persist(); refreshItemSheet(); break;
      }
      case 'saveitem': { const it = compileItem(), k = F.kind; if (it.cur && it.cur !== 'INR' && !fxRate(W.rates, it.cur)) W.rates.fx[it.cur] = S.rates.fx[it.cur] || 0; const rc = S.settings.recent ||= []; S.settings.recent = [{ kind: it.kind, cat: it.cat, sub: it.sub }, ...rc.filter(r => !(r.kind === it.kind && r.cat === it.cat && r.sub === it.sub))].slice(0, 8); persist(); autosave(); const i = W.items.findIndex(x => x.id === it.id); if (i >= 0) W.items[i] = it; else W.items.push(it); sheet(''); render(); if (el.dataset.next) { F = { kind: k, owner: 'Self', share: 100, cur: 'INR' }; sheet(itemSheet()); toast('Added. Add another.'); } break; }
      case 'dupitem': { const it = compileItem(); it.id = uid(); it.name += ' copy'; W.items.push(it); autosave(); sheet(''); render(); break; }
      case 'delitem': W.items = W.items.filter(i => i.id !== F.id); autosave(); sheet(''); render(); break;
      case 'closesheet': sheet(''); break;
      case 'statson': await Stats.optIn(); sheet(''); toast('Thank you. You can turn this off in More.'); if (route === 'set-privacy') render(); break;
      case 'statsno': Stats.decline(); sheet(''); break;
      case 'statsoff': await Stats.optOut(); toast('Stopped. Your stats were deleted.'); render(); break;
      case 'statsview': sheet(`<div class="grab"></div><div class="row"><h2 class="sp">What would be sent</h2><button class="btn ghost" data-act="closesheet">✕</button></div><p class="mut">Today's totals, exactly as sent. The country is added by the server.</p><pre style="white-space:pre-wrap;font-size:12px">${esc(Stats.preview())}</pre>`); break;
      case 'about': if (S) { sheet(''); go('set-about'); } else sheet(aboutSheet()); break;
      case 'acct': sheet(acctSheet()); break;
      case 'acctgo': sheet(''); go(el.dataset.k); break;
      case 'unpin': S.pinned = null; await persist(); render(); break;
      case 'snoozebackup': S.settings.backupSnooze = new Date(Date.now() + 7 * 864e5).toISOString(); await persist(); render(); break;
      case 'zdismiss': S.settings.zakatDismissed = true; await persist(); render(); break;
      case 'resume': { const a = S.autosave; if (!a) break; W = { baseId: a.baseId, fromId: a.fromId, keepIds: a.keepIds, name: a.name, asOf: a.asOf, items: a.items, rates: a.rates, orig: a.orig }; go('edit'); break; }
      case 'dropauto': if (confirm('Discard your unsaved edits?')) { await clearAuto(); render(); } break;
      case 'grpall': { const cs = groupedCats(el.dataset.kind).find(g => g.id === el.dataset.id).cs, h = S.settings.hiddenCats, anyOn = cs.some(c => !h.includes(c.cat)); S.settings.hiddenCats = anyOn ? [...new Set([...h, ...cs.map(c => c.cat)])] : h.filter(x => !cs.some(c => c.cat === x)); await persist(); render(); break; }
      case 'rmcat': { const st = S.settings; st.customCats = (st.customCats || []).filter(c => !(c.kind === el.dataset.kind && c.cat === el.dataset.cat)); delete (st.customSubs || {})[el.dataset.kind + '|' + el.dataset.cat]; applyCustom(st); await persist(); render(); break; }
      case 'curadd': { const err = await addCurrency($('[data-cur=code]').value, $('[data-cur=rate]').value); if (err) return $('#err').textContent = err; toast('Currency added'); render(); break; }
      case 'currm': { const c = el.dataset.c; if (curUse(c)) return toast(c + ' is used by saved items'); S.settings.currencies = CURRENCIES.filter(x => x !== c); applyCustom(S.settings); await persist(); render(); break; }
      case 'curreset': if (confirm('Go back to the default currency list? Currencies in use stay.')) { const keep = [...new Set([...BASE_CURRENCIES, ...CURRENCIES.filter(c => curUse(c))])]; S.settings.currencies = keep; applyCustom(S.settings); await persist(); render(); } break;
      case 'xltemplate': el.disabled = true; downloadBlob('Worthy-template.xlsx', await buildTemplate()); el.disabled = false; break;
      case 'ximport': if (flag('excel')) startImport(); break;
      case 'xexport': { const v = S.versions.find(x => x.id === ($('[data-xv]')?.value || id)); if (!v) return toast('Pick a version first'); el.disabled = true; downloadBlob('Worthy-' + fileSafe(v.name) + '.xlsx', await exportVersion(v)); el.disabled = false; break; }
      case 'impmode': IMP.mode = el.dataset.k; sheet(importSheet()); break;
      case 'impgo': await doImport(); break;
      case 'editlatest': startEdit(S.versions.find(v => v.id === id)); break;
      case 'ownerf': W.ownerFilter = el.dataset.k; render(); break;
      case 'closeedit': if (!dirty()) { W = null; await clearAuto(); goHist(); } else sheet(`<div class="grab"></div><h2>Leave without saving?</h2><p class="mut">You have changes that are not saved in a version yet.</p><button class="btn block" data-act="leavedraft">Save as draft and leave</button><br><br><button class="btn ghost block" data-act="closesheet">Keep editing</button><br><br><button class="btn warn block" data-act="discard">Discard changes</button>`); break;
      case 'discard': sheet(''); W = null; await clearAuto(); goHist(); break;
      case 'leavedraft': { const b = W.baseId && S.versions.find(v => v.id === W.baseId); SD = { mode: 'draft', name: b?.status === 'draft' ? b.name : suggestName() + ' draft', asOf: W.asOf, upd: false }; await doSave(); break; }
      case 'savedlg': { const b = W.baseId && S.versions.find(v => v.id === W.baseId); SD = { mode: overBase() ? 'over' : 'new', name: b?.status === 'draft' ? b.name : suggestName(), asOf: W.asOf, upd: !!W.fromId }; sheet(saveSheet()); break; }
      case 'sdmode': SD.mode = el.dataset.k; if (SD.mode !== 'over' && !SD.name) SD.name = suggestName(); sheet(saveSheet()); break;
      case 'dosave': await doSave(); break;
      case 'refresh': el.disabled = true; el.textContent = 'Fetching…'; await fetchRates(true); render(); break;
      case 'backup': download('worthy-backup-' + today() + '.json', await Vault.exportBackup()); S.settings.lastBackup = new Date().toISOString(); await persist(); render(); break;
      case 'exportjson': if (confirm('This file is NOT encrypted. Keep it somewhere safe.')) download('worthy-export-' + today() + '.json', JSON.stringify(S, null, 1)); break;
      case 'chpw': promptSheet(Cloud.active ? 'Change passphrase' : 'Change password', 'New ' + (Cloud.active ? 'passphrase' : 'password') + ' (10+ characters)', 'Change', 'dochpw'); break;
      case 'dochpw': { const p = $('#pw').value; if (p.length < 10) return $('#err').textContent = 'Use at least 10 characters.'; if (Cloud.active) await Cloud.changePassphrase(p); else await Vault.changePassword(p); sheet(''); toast('Changed'); break; }
      case 'lockapp': lockNow(); break;
      case 'wipe': if (Cloud.active) { if (confirm('Delete ALL your synced data from the server? This cannot be undone.') && prompt('Type DELETE to confirm') === 'DELETE') { await Cloud.eraseRemote(); await Cloud.signOut(); S = null; go('welcome'); } break; } if (confirm('Delete ALL data on this device? This cannot be undone.') && prompt('Type DELETE to confirm') === 'DELETE') { await Vault.wipe(); S = null; go('welcome'); } break;
    }
  } catch (err) { console.error(err); toast('Something went wrong: ' + err.message); }
});
document.addEventListener('focusin', e => { const t = e.target; if (t.dataset?.in && /^(amount|price)$/.test(t.dataset.in)) { t.value = t.value.replace(/,/g, ''); t.select?.(); } });
document.addEventListener('focusout', e => { const t = e.target; if (t.dataset?.in && /^(amount|price)$/.test(t.dataset.in) && t.value) t.value = grp(t.value); });
document.addEventListener('toggle', e => { if (e.target.dataset?.hist !== undefined) histOpen = e.target.open; if (e.target.dataset?.more !== undefined && F) F.more = e.target.open; if (e.target.dataset?.grp) { e.target.open ? catOpen.delete(e.target.dataset.grp) : catOpen.add(e.target.dataset.grp); } }, true);
$('#sheet').addEventListener('click', e => { if (e.target.id === 'sheet') sheet(''); });
let gy = null;
document.addEventListener('touchstart', e => { gy = e.target.closest('.grab') ? e.touches[0].clientY : null; }, { passive: true });
document.addEventListener('touchend', e => { if (gy != null && e.changedTouches[0].clientY - gy > 60) sheet(''); gy = null; });
document.addEventListener('keydown', e => {
  if (e.key === 'Enter' && e.target.dataset.enter) document.querySelector('[data-act=unlock],[data-act=unlockkey],[data-act=cloudunlock],[data-act=cloudunlockkey]')?.click();
  if (!S) return;
  const inField = /^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName), hasSheet = !!$('.sheet');
  if (e.key === 'Escape' && hasSheet) { sheet(''); return; }
  if (route === 'edit' && W && (e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') { e.preventDefault(); if (!hasSheet) $('[data-act=savedlg]')?.click(); return; }
  if (e.key === 'Enter' && e.target.dataset?.in) { const all = [...document.querySelectorAll('[data-in]')], i = all.indexOf(e.target); e.preventDefault(); (all[i + 1] || e.target).focus(); return; }
  if (route === 'edit' && W && !hasSheet && !inField && !e.metaKey && !e.ctrlKey && !e.altKey && e.key.toLowerCase() === 'n') { e.preventDefault(); openItem(); }
});
/* Any dropdown marked with an "Add new" option turns into a text box when that option is chosen */
document.addEventListener('change', e => {
  const t = e.target; if (t.tagName !== 'SELECT' || t.value !== '__new' || t.dataset.f !== undefined) return;
  e.stopImmediatePropagation();
  const i = document.createElement('input'); for (const a of t.attributes) if (a.name !== 'class') i.setAttribute(a.name, a.value); i.type = 'text'; i.placeholder = 'Type the new name'; i.value = '';
  t.replaceWith(i); i.focus();
}, true);
document.addEventListener('input', e => {
  const t = e.target;
  if (t.tagName === 'SELECT' && t.value === '__new' && t.dataset.f === undefined) return;
  ZK.input(t); INS.input(t);
  if (t.id === 'pw1') $('#meter').style.width = pwScore(t.value) * 25 + '%', $('#meter').style.background = ['#B45309', '#B45309', '#E3B450', '#4FA37C', '#7fe0b0'][pwScore(t.value)];
  if ('q' in t.dataset && F) { F.q = t.value; $('#qres').innerHTML = F.cat ? subPick() : itemPick(); return; }
  if (t.dataset.f && F && t.value === '__new') { F.adding = { cur: 'cur', owner: 'owner' }[t.dataset.f]; refreshItemSheet(); return; }
  if (t.dataset.f && F) { F[t.dataset.f] = t.value; const k = t.dataset.f; if (['cat', 'sub', 'cur', 'purity', 'liq', 'owner'].includes(k)) { if (k === 'cat') { F.sub = ''; } if (k === 'sub') { const s = spec(F.kind, F.cat, F.sub); F.liq = s?.liq; } refreshItemSheet(); } else if ($('#prev')) $('#prev').textContent = (F.kind === 'liability' ? '-' : '') + fmt(itemValue(compileItem(), W.rates)); }
  if (t.dataset.in && W) { const it = W.items.find(i => i.id === t.dataset.iid), f = t.dataset.in; if (it) { it[f] = (f === 'amount' || f === 'price') ? toMinor(t.value) : (parseFloat(t.value) || 0); refreshTotals(); autosave(); } return; }
  if (t.dataset.w && W) W[t.dataset.w] = t.value;
  if (t.dataset.imp && IMP) IMP[t.dataset.imp] = t.value;
  if (t.dataset.sd) SD[t.dataset.sd] = t.type === 'checkbox' ? t.checked : t.value;
  if (t.dataset.rate) { const v = parseFloat(t.value); S.rates.over ||= {}; if (v > 0) S.rates.over[t.dataset.rate] = v; else delete S.rates.over[t.dataset.rate]; persist(); }
  if (t.dataset.prem) { S.rates.premium[t.dataset.prem] = parseFloat(t.value) || 0; persist(); }
});
document.addEventListener('change', async e => {
  const t = e.target;
  if (IAM.inheritChange(t)) return;
  if (await ZK.change(t)) return;
  if (await INS.change(t)) return;
  if (t.dataset.imp === 'target' && IMP) { IMP.target = t.value; }
  if (t.dataset.pin) { const sv = saved(); S.pinned = sv.length && sv[sv.length - 1].id === t.value ? null : t.value; await persist(); render(); }
  if (t.dataset.set) { S.settings[t.dataset.set] = t.value; await persist(); render(); }
  if (t.dataset.chk) { S.settings[t.dataset.chk] = t.checked; await persist(); render(); }
  if (t.dataset.cat) { const h = S.settings.hiddenCats; if (t.checked) S.settings.hiddenCats = h.filter(c => c !== t.dataset.cat); else h.push(t.dataset.cat); await persist(); }
  if (t.dataset.cmp) { W = { ...(W || {}), [t.dataset.cmp]: t.value }; const o = t.dataset.cmp === 'a' ? 'b' : 'a'; W[o] ||= $(`[data-cmp=${o}]`).value; render(); }
  if (t.dataset.rate) render();
});
// A Wellthy key has five groups and a Worthy key four, so a mix-up can be named
const keyError = () => (findKey($('#pw').value, 5) ? 'That is a Wellthy recovery key. Worthy has its own.' : 'That recovery key is not right.');
async function doUnlock(isKey) {
  const f = JSON.parse(localStorage.getItem('wfail') || '{"n":0,"until":0}');
  if (Date.now() < f.until) return $('#err').textContent = `Too many attempts. Try again in ${Math.ceil((f.until - Date.now()) / 1000)}s.`;
  try {
    S = await Vault.unlock($('#pw').value, isKey); localStorage.removeItem('wfail');
    S.settings.hiddenCats ||= []; S.rates ||= DEFAULT_RATES(); ZK.setDefaults(S); INS.setDefaults(S); unlockedAt = Date.now();
    if (isKey) { go('set-security'); toast('Choose a new password now'); } else go(route === 'lock' || route === 'welcome' ? 'home' : route);
  } catch {
    f.n++; if (f.n >= 5) f.until = Date.now() + (f.n >= 10 ? 300e3 : 30e3); localStorage.setItem('wfail', JSON.stringify(f));
    $('#err').textContent = isKey ? keyError() : 'That password is not right.';
  }
}
async function doCloudUnlock(isKey) {
  const f = JSON.parse(localStorage.getItem('wfail') || '{"n":0,"until":0}');
  if (Date.now() < f.until) return $('#err').textContent = `Too many attempts. Try again in ${Math.ceil((f.until - Date.now()) / 1000)}s.`;
  try { await Cloud.unlock($('#pw').value, isKey); } catch {
    f.n++; if (f.n >= 5) f.until = Date.now() + (f.n >= 10 ? 300e3 : 30e3); localStorage.setItem('wfail', JSON.stringify(f));
    return $('#err').textContent = isKey ? keyError() : 'That passphrase is not right.';
  }
  localStorage.removeItem('wfail');
  const el = $('.full button.gold'); if (el) { el.disabled = true; el.textContent = 'Syncing…'; }
  try {
    S = newState(); S.versions = []; Cloud.revs = {}; Cloud.sent = {}; await Cloud.pull(S);
    S.settings.hiddenCats ||= []; S.rates ||= DEFAULT_RATES(); ZK.setDefaults(S); INS.setDefaults(S); Cloud.active = true; unlockedAt = Date.now(); Cloud.set('Synced'); IAM.heartbeat(true);
    if (isKey) { go('set-sync'); toast('Choose a new passphrase now'); } else go('home');
  } catch (err) { console.error(err); Vault.lock(); S = null; $('#err').textContent = 'Could not load your data: ' + err.message; if (el) { el.disabled = false; el.textContent = 'Unlock'; } }
}
function lockNow() { Vault.lock(); S = null; W = null; ZK.reset(); INS.reset(); LG.reset(); IAM.reset(); SP.reset(); LN.reset(); sheet(''); if (Cloud.active) { Cloud.active = false; route = 'cloudlock'; $('#app').innerHTML = cloudlock(); } else { route = 'lock'; $('#app').innerHTML = lock(); } }
document.addEventListener('visibilitychange', async () => {
  if (document.hidden) { hiddenAt = Date.now(); if (S && Cloud.active) Cloud.flush(S); }
  else if (S && !S.demo && hiddenAt && Date.now() - hiddenAt > 300e3) lockNow();
  else if (S && Cloud.active) { IAM.heartbeat(); try { await Cloud.flush(S); const ch = await Cloud.pull(S); if (ch.length) { toast('Updated from another device: ' + ch.join(', ')); if (route !== 'edit') render(); } } catch (e) { console.error(e); } }
});
Cloud.onNotice = t => toast(t);
Cloud.onStatus = t => { if (/^Not synced/.test(t)) Stats.count('er'); const e = $('#syncstat'); if (e) e.textContent = t; if (S && !['edit', 'compare'].includes(route) && !$('.sheet') && (/^Not synced/.test(t) !== !!$('#syncbanner'))) render(); };
addEventListener('pagehide', () => { if (S && Cloud.active) Cloud.flush(S); });
addEventListener('online', () => { if (S && Cloud.active && /^Not synced/.test(Cloud.status)) Cloud.flush(S); });
window.addEventListener('hashchange', () => { const h = location.hash.slice(1); if (h && h !== route && S && ['home', 'rates', 'settings', 'zakat', 'ins', 'set-display', 'set-cats', 'set-data', 'set-security', 'set-sync', 'set-modules', 'set-privacy', 'set-currency', 'set-about', 'set-iam', 'set-support', 'set-loans'].includes(h)) { route = h; render(); } });

(async () => {
  navigator.storage?.persist?.();
  if ('serviceWorker' in navigator && location.protocol.startsWith('http')) navigator.serviceWorker.register('sw.js').catch(() => { });
  if (location.hash.startsWith('#loan-stop=')) { const ok = await LN.optout(location.hash.slice(11)); location.hash = ''; $('#app').innerHTML = `<div class="card" style="margin:24px auto;max-width:480px"><h3 style="margin-top:0">${ok ? 'You will not get more invites' : 'This link did not work'}</h3><p class="mut">${ok ? 'We will not email you about loans from this person again.' : 'It may have expired. You can ignore the email.'}</p><p><a href="app.html">Open Worthy</a></p></div>`; return; }
  try { if (configured() && (location.hash === '#inherit' || sessionStorage.getItem('worthy-after') === 'inherit')) { sessionStorage.removeItem('worthy-after'); await Cloud.init(); route = 'inherit'; if (Cloud.user) await IAM.inheritLoad(); return render(); } } catch (e) { console.error(e); initErr = 'Could not check access (' + e.message + ').'; }
  try { if (configured() && await Cloud.init()) { route = (await Cloud.hasProfile()) ? 'cloudlock' : 'cloudsetup'; return render(); } } catch (e) { console.error(e); initErr = 'Google sync is unavailable right now (' + e.message + '). You can still use this device only.'; }
  if (await Vault.exists()) { route = 'lock'; $('#app').innerHTML = lock(); } else { route = 'welcome'; render(); }
})();
