// Support screen (route set-support): send a question, suggestion or problem as a ticket, and read the replies.
// Needs Google sign-in so a reply can be shown here. Hidden unless the admin feature flag "support" is on.
// Worthy stores no documents, so a ticket takes text plus one optional https link (Drive, OneDrive and so on).
import { Cloud } from './sync.js';
import { flag } from './flags.js';
import * as P from './support.js';

let c = null, st = { loaded: false, rows: [], err: '', busy: false, draft: { kind: 'question', subject: '', body: '', link: '' } };
export const visible = () => flag('support');
const esc = s => String(s ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
const $ = s => document.querySelector(s);
const NOT_READY = 'Support is not set up on the server yet. Please try again later.';
const friendly = e => /relation .* does not exist|function .* does not exist|schema cache|PGRST20\d/.test(e?.message || '') ? NOT_READY : (e?.message || 'Something went wrong');
const dDate = s => new Date(s).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });

export function init(ctx, version) { c = ctx; st.version = version; }
export function reset() { st = { ...st, loaded: false, rows: [], err: '', busy: false, draft: { kind: 'question', subject: '', body: '', link: '' } }; }
export const summary = () => !st.loaded ? 'Ask a question or suggest an improvement' : st.rows.some(r => r.status === 'answered') ? 'You have a reply' : st.rows.some(r => r.status === 'open') ? st.rows.filter(r => r.status === 'open').length + ' waiting for a reply' : 'Ask a question or suggest an improvement';

async function load() {
  try { st = { ...st, loaded: true, rows: await Cloud.rpc('support_my'), err: '' }; }
  catch (e) { st = { ...st, loaded: true, err: friendly(e) }; }
  if (c.route() === 'set-support') c.render();
}

const ticket = r => `<details class="tk" style="border-top:1px solid var(--line);padding:10px 0"${r.status === 'answered' ? ' open' : ''}>
  <summary style="cursor:pointer"><b>${esc(r.subject)}</b><br><small class="mut">${esc(P.KINDS[r.kind] || r.kind)} · ${dDate(r.created_at)} · ${esc(P.STATUS[r.status] || r.status)}</small></summary>
  <p style="white-space:pre-wrap;margin:8px 0">${esc(r.body)}</p>${r.link ? `<p class="mut" style="margin:0 0 8px"><a href="${esc(r.link)}" target="_blank" rel="noopener noreferrer">Link you shared</a></p>` : ''}
  ${r.reply ? `<div class="card" style="margin:8px 0"><small class="mut">Reply${r.replied_at ? ' · ' + dDate(r.replied_at) : ''}</small><p style="white-space:pre-wrap;margin:4px 0 0">${esc(r.reply)}</p></div>` : ''}
  ${r.status !== 'closed' ? `<button class="btn ghost" data-act="spclose" data-id="${esc(r.id)}">Mark as done</button>` : ''}</details>`;

export function screen() {
  const back = `<div class="topbar"><button class="ib big" data-act="nav" data-k="settings" aria-label="Back">←</button><h1>Support</h1></div>`;
  if (!visible()) return c.shell(`${back}<div class="card"><p class="mut" style="margin:0">This is not available right now.</p></div>`);
  if (!Cloud.active) return c.shell(`${back}<div class="card"><p class="mut" style="margin:0">To send a question or suggestion and read our reply here, sign in with Google first (More, then Google sync). Your reply stays inside Worthy, so there is nothing to check in your inbox.</p></div>`);
  if (!st.loaded && !st.busy) { st.busy = true; load().finally(() => { st.busy = false; }); }
  const d = st.draft;
  return c.shell(`${back}
  ${st.err ? `<div class="banner"><span class="sp">${esc(st.err)}</span></div>` : ''}
  <div class="card"><h3 style="margin-top:0">Send us a ticket</h3>
  <p class="mut" style="margin-top:0">Worthy is run to cover its costs, not for profit. We read every ticket and reply here.</p>
  <label>What is it about?</label><select id="sp-kind">${Object.entries(P.KINDS).map(([k, l]) => `<option value="${k}" ${d.kind === k ? 'selected' : ''}>${l}</option>`).join('')}</select>
  <label>Subject</label><input id="sp-subject" maxlength="120" autocomplete="off" value="${esc(d.subject)}">
  <label>Message</label><textarea id="sp-body" rows="6" maxlength="4000">${esc(d.body)}</textarea>
  <label>Link to a screenshot or file (optional)</label><input id="sp-link" type="url" inputmode="url" autocomplete="off" placeholder="https:// … from Google Drive, OneDrive and so on" value="${esc(d.link)}">
  <p class="mut">Worthy does not store files. Share a file from your own Drive or OneDrive and paste its link. We will see your Google email address with the ticket so we can answer you. <b>Never write passwords, access codes or your recovery key here.</b> You do not need to include amounts.</p>
  <div class="err" id="err"></div><button class="btn block" data-act="spsend">Send ticket</button></div>
  <div class="card"><h3 style="margin-top:0">Your tickets</h3>${!st.loaded ? '<p class="mut" style="margin:0">Loading…</p>' : st.rows.length ? st.rows.map(ticket).join('') : '<p class="mut" style="margin:0">No tickets yet.</p>'}</div>`);
}

const keep = () => { st.draft = { kind: $('#sp-kind')?.value || 'question', subject: $('#sp-subject')?.value || '', body: $('#sp-body')?.value || '', link: $('#sp-link')?.value || '' }; return st.draft; };

export async function click(a, el) {
  switch (a) {
    case 'spsend': {
      const t = keep(), err = P.validate(t); if (err) { $('#err').textContent = err; return true; }
      el.disabled = true; el.textContent = 'Sending…';
      try {
        await Cloud.rpc('support_create', { p_kind: t.kind, p_subject: t.subject.trim(), p_body: t.body.trim(), p_link: t.link.trim() || null, p_version: st.version || null });
        st.draft = { kind: 'question', subject: '', body: '', link: '' }; await load(); c.toast('Ticket sent. We will reply here.');
      } catch (e) { $('#err').textContent = friendly(e); el.disabled = false; el.textContent = 'Send ticket'; }
      return true;
    }
    case 'spclose': try { await Cloud.rpc('support_close', { p_id: el.dataset.id }); await load(); } catch (e) { c.toast(friendly(e)); } return true;
  }
  return false;
}
