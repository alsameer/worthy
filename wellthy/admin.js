// Administration: totals and switches. The database refuses every call unless the signed-in email is in wellthy.admins.
// There is no health data here and no way to reach any.
import * as CFG from './config.js';
import { html, $, logo, toast, ask } from './ui.js';

const sb = window.supabase.createClient(CFG.SUPABASE_URL, CFG.SUPABASE_ANON_KEY, { db: { schema: CFG.SCHEMA }, auth: { flowType: 'pkce', persistSession: true, detectSessionInUrl: true } }), root = $('#root');
const RISKY = { signups: 'Anyone with a Google account can then store health records. Check that the database is in India and the legal review is done.', ai: 'Report text will then go to the AI provider. Check that the no-retention agreement is active and the key is set.' };
const panel = b => { root.className = 'full'; root.innerHTML = html`<main>${logo('mark')}${b}</main>`; };
let S;
const act = async f => { const { data, error } = await f; if (error) toast(error.message, true); else { S = data; draw(); } };
const set = (what, key, value) => act(sb.rpc('admin_set', { p_what: what, p_key: key, p_value: value }));
function draw() {
  root.className = ''; const n = (l, v) => html`<div class="card"><small>${l}</small><div class="big">${v}</div></div>`;
  root.innerHTML = html`<main class="main"><p><a href="app.html">Back to Wellthy</a></p><h1>Administration</h1>
  <div class="cards">${n('Accounts', S.accounts.total)}${n('Active in 7 days', S.accounts.active7)}${n('Active in 30 days', S.accounts.active30)}${n('People recorded', S.profiles)}${n('Accounts with a family', S.families)}${n('Encrypted records', S.records)}${n('Shared access', S.shared)}${n('AI requests this month', `${S.ai.requests}${S.ai.failed ? ` (${S.ai.failed} failed)` : ''}`)}${n('AI cost this month', '$' + Number(S.ai.cost).toFixed(2))}${n('Emails waiting', `${S.mail.waiting}${S.mail.stuck ? `, ${S.mail.stuck} stuck` : ''}`)}</div>
  <div class="cols"><section class="card"><h2>Switches</h2>${S.flags.map(f => html`<label class="ck"><input type="checkbox" data-flag="${f.key}" ${f.enabled ? html`checked` : ''}><span>${f.label}<small>${f.description}</small></span></label>`)}<h3>Limits</h3>${S.limits.map(l => html`<label class="f"><span>${l.label}</span><input type="number" min="0" value="${l.value}" data-limit="${l.key}"></label>`)}</section>
  <div><section class="card"><h2>Early access</h2><p class="mut">These people can set up Wellthy while it is not open to everyone.</p><form id="add" class="row"><input type="email" aria-label="Email" placeholder="name@gmail.com" required><button class="btn">Add</button></form><ul class="list">${S.early_access.map(e => html`<li><span class="sp">${e}</span><button class="lnk bad" data-rm="${e}">Remove</button></li>`)}</ul></section>
  <section class="card"><h2>Changes</h2><ul class="list">${S.log.map(l => html`<li><span class="sp"><b>${l.action}</b><small>${l.who}</small></span><small>${new Date(l.at).toLocaleString()}</small></li>`)}</ul></section></div></div></main>`;
  root.querySelectorAll('[data-flag]').forEach(c => { c.onchange = async () => { if (c.checked && RISKY[c.dataset.flag] && !await ask('Switch this on?', RISKY[c.dataset.flag], 'Switch on')) { c.checked = false; return; } set('flag', c.dataset.flag, c.checked); }; });
  root.querySelectorAll('[data-limit]').forEach(c => { c.onchange = () => set('limit', c.dataset.limit, Number(c.value)); }); root.querySelectorAll('[data-rm]').forEach(b => { b.onclick = () => set('early', b.dataset.rm, false); });
  $('#add').onsubmit = e => { e.preventDefault(); set('early', e.target.elements[0].value, true); };
}
const { data } = await sb.auth.getSession();
if (!data.session) { panel(html`<h1>Administration</h1><button class="pill white" id="go"><span class="g">G</span>Continue with Google</button>`); $('#go').onclick = () => sb.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: location.origin + '/admin' } }); }
else { const r = await sb.rpc('admin_state'); if (r.error) panel(html`<h1>Not found</h1><p>There is nothing at this address.</p>`); else { S = r.data; draw(); } }
