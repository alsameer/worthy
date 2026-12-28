// The recovery key as people keep it: on paper or in a notes app, away from the app that made it. So the note says which
// app the key opens, what that app does, why the key matters and how to use it. Worthy and Wellthy each hold a copy of
// this file, word for word, so both notes read alike and either app can live on its own.
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// o: key, app, url, about, holds, secret ("passphrase" or "password"), date, sister { name, about }, and either
// account (an email address) or deviceOnly (true when the data never leaves this browser).
export function keyNote(o) {
  return {
    title: `${o.app} recovery key`, key: o.key,
    facts: [['App', `${o.app}, ${o.url}`], ['What it does', o.about], o.deviceOnly ? ['Where the data is', 'Only in the browser on the device where this key was made'] : ['Account', `${o.account} (Google sign-in)`], ['Key made on', o.date]],
    parts: [
      ['Why you need this key', [`${o.app} locks ${o.holds} with your ${o.secret}. If you forget your ${o.secret}, this key is the only other way in. If you lose both, nobody can open your data again, including the makers of ${o.app}.`]],
      ['How to use it', [`1. Open ${o.url} ${o.deviceOnly ? 'in the same browser, on the same device.' : 'and sign in with the Google account above.'}`, '2. On the unlock screen, choose "Use recovery key".', `3. Type or paste this key, then set a new ${o.secret}.`]],
      ['Keep it safe', [`Keep it private, and apart from your ${o.secret}. Do not send it to anyone, including people who say they are from ${o.app}. We never ask for it.`, `This key opens ${o.app} only. ${o.sister.name}, ${o.sister.about}, has its own key.`, `If you make a new ${o.app} recovery key, this one stops working.`]],
    ],
  };
}
export const noteText = n => [n.title.toUpperCase(), '', n.key, '', ...n.facts.map(([k, v]) => `${k}: ${v}`), ...n.parts.flatMap(([h, l]) => ['', h.toUpperCase(), ...l]), ''].join('\n');
export const noteHtml = n => `<article class="keynote"><h1>${esc(n.title)}</h1><p class="k">${esc(n.key)}</p><dl>${n.facts.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join('')}</dl>${n.parts.map(([h, l]) => `<h2>${esc(h)}</h2>${l.map(x => `<p>${esc(x)}</p>`).join('')}`).join('')}</article>`;

// Finds a key of this many groups of five in whatever was pasted, so the whole note can be pasted back. Null if there is none.
// Some browsers drop the line breaks of pasted text, so the key may touch the words around it.
export const findKey = (text, groups) => (String(text).toUpperCase().match(/[A-Z0-9]{5}(?:-[A-Z0-9]{5})+/g) || []).find(t => t.length === groups * 6 - 1) || null;

export async function copyText(t) {
  try { await navigator.clipboard.writeText(t); return true; } catch { return false; }
}
// Prints the note alone. The key leaves the page again as soon as the print window closes.
export function printNote(n) {
  let el = document.getElementById('keyprint'); if (!el) { el = document.createElement('div'); el.id = 'keyprint'; document.body.append(el); }
  el.innerHTML = noteHtml(n); document.body.classList.add('printkey');
  addEventListener('afterprint', () => { el.remove(); document.body.classList.remove('printkey'); }, { once: true });
  window.print();
}
