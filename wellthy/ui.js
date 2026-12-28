// Small helpers for drawing screens. html`` escapes everything put into it unless it came from html`` itself.
class Html { constructor(s) { this.s = s; } toString() { return this.s; } }
const E = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => E[c]);
const put = v => v instanceof Html ? v.s : Array.isArray(v) ? v.map(put).join('') : v === false || v == null ? '' : esc(v);
export const html = (t, ...v) => new Html(t.reduce((a, s, i) => a + s + (i < v.length ? put(v[i]) : ''), ''));
export const $ = (s, r = document) => r.querySelector(s);
export const plural = (n, a, b = a + 's') => `${n} ${n === 1 ? a : b}`;

const P = {
  home: '<path d="M4 11l8-7 8 7v8a1 1 0 0 1-1 1h-4v-6H9v6H5a1 1 0 0 1-1-1z"/>', records: '<path d="M6 3h9l4 4v13a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1z"/><path d="M8 13h2l1.500-3 2 6 1.500-3h1.500"/>', add: '<path d="M12 5v14M5 12h14"/>',
  medicines: '<rect x="3" y="8.500" width="18" height="7" rx="3.500" transform="rotate(-45 12 12)"/><path d="M9.500 9.500l5 5"/>', plan: '<rect x="4" y="5" width="16" height="15" rx="2"/><path d="M4 10h16M8 3v4M16 3v4M9 15l2 2 4-4"/>', more: '<circle cx="5" cy="12" r="1.600"/><circle cx="12" cy="12" r="1.600"/><circle cx="19" cy="12" r="1.600"/>',
  tooth: '<path d="M12 6.500C10.500 5 8.500 4 6.800 4.600C4.500 5.400 4 8 4.800 10.800C5.500 13 6 14 6.300 16.500C6.600 19 7.200 20.500 8.200 20.500C9.800 20.500 9.500 15 12 15C14.500 15 14.200 20.500 15.800 20.500C16.800 20.500 17.400 19 17.700 16.500C18 14 18.500 13 19.200 10.800C20 8 19.500 5.400 17.200 4.600C15.500 4 13.500 5 12 6.500z"/>',
  bell: '<path d="M6 16V11a6 6 0 0 1 12 0v5l1.500 2h-15zM10 20.500h4"/>', back: '<path d="M15 5l-7 7 7 7"/>', next: '<path d="M9 5l7 7-7 7"/>', down: '<path d="M5 9l7 7 7-7"/>', x: '<path d="M6 6l12 12M18 6L6 18"/>', check: '<path d="M5 12.500l4.500 4.500L19 7.500"/>', lock: '<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>',
  report: '<path d="M12 15V4M8 8l4-4 4 4M5 14v5a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-5"/>', test: '<path d="M9 3h6M10 3v6l-5 9a2 2 0 0 0 1.800 3h10.400A2 2 0 0 0 19 18l-5-9V3M7.500 15h9"/>', condition: '<path d="M12 20s-7-4.500-7-10a4 4 0 0 1 7-2.500A4 4 0 0 1 19 10c0 5.500-7 10-7 10z"/>', allergy: '<path d="M12 3l9 16H3zM12 10v4M12 16.500v.5"/>', vaccine: '<path d="M15 3l6 6M18 6l-9 9-4 1 1-4 9-9M8 11l2 2M11 8l2 2M5 16l-2.500 5"/>', event: '<path d="M12 4v16M4 12h16"/><rect x="3" y="3" width="18" height="18" rx="4"/>', reading: '<path d="M3 13h4l2-6 4 11 2-5h6"/>', people: '<circle cx="9" cy="8" r="3.500"/><path d="M2.500 20a6.500 6.500 0 0 1 13 0M16 4.800a3.500 3.500 0 0 1 0 6.400M18 14.200a6.500 6.500 0 0 1 3.500 5.800"/>',
  share: '<circle cx="6" cy="12" r="2.500"/><circle cx="18" cy="6" r="2.500"/><circle cx="18" cy="18" r="2.500"/><path d="M8.200 10.900l7.600-3.800M8.200 13.100l7.600 3.800"/>', card: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M8 9v6M5 12h6M14 10h4M14 14h4"/>', summary: '<path d="M6 3h12v18H6zM9 8h6M9 12h6M9 16h3"/>', out: '<path d="M12 4v11M8 11l4 4 4-4M5 20h14"/>', gear: '<circle cx="12" cy="12" r="3"/><path d="M12 3v3M12 18v3M3 12h3M18 12h3M5.600 5.600l2.200 2.200M16.200 16.200l2.200 2.200M18.400 5.600l-2.200 2.200M7.800 16.200l-2.200 2.200"/>', up: '<path d="M12 19V6M6 11l6-6 6 6"/>', dn: '<path d="M12 5v13M6 13l6 6 6-6"/>', spark: '<path d="M12 3l2 6 6 3-6 3-2 6-2-6-6-3 6-3z"/>', edit: '<path d="M4 20l1-4L16 5l3 3L8 19z"/>', eye: '<path d="M2.500 12S6 6 12 6s9.500 6 9.500 6-3.500 6-9.500 6-9.500-6-9.500-6z"/><circle cx="12" cy="12" r="2.500"/>',
};
export const icon = (k, n = 22) => new Html(`<svg width="${n}" height="${n}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.800" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${P[k]}</svg>`);
// logo() is the full wordmark, logo('mark') the "e" alone for small spaces, as in Worthy
export const logo = (kind = 'word') => new Html(kind === 'mark' ? '<span class="logo mark"><img class="std" src="brand/logo-mark.png" alt=""><img class="rev" src="brand/logo-mark-reverse.png" alt=""></span>' : '<span class="logo lw"><img class="std" src="brand/logo-word.png" alt="Wellthy"><img class="rev" src="brand/logo-reverse-word.png" alt="Wellthy"></span>');
export const flagChip = f => f === 'H' ? html`<span class="chip hi">${icon('up', 13)} High</span>` : f === 'L' ? html`<span class="chip hi">${icon('dn', 13)} Low</span>` : '';

let toastT;
// A popover, so that it also shows above an open dialog
export function toast(msg, bad) { const t = $('#toast'); t.textContent = msg; t.className = bad ? 'bad' : ''; if (t.showPopover) { t.popover = 'manual'; t.hidePopover(); t.showPopover(); } t.classList.add('show'); clearTimeout(toastT); toastT = setTimeout(() => { t.classList.remove('show'); t.hidePopover?.(); }, bad ? 7000 : 2200); }

let finish = null;
// One dialog at a time. submit(values, form) may throw: the message is shown in the dialog and nothing is lost.
export function dialog({ title, body, submit, ok = 'Save', cancel = 'Cancel', wide, danger, extra, ready }) {
  const d = $('#dlg'); if (d.open) d.close(); finish?.();
  d.className = wide ? 'wide' : '';
  d.innerHTML = html`<form method="dialog" novalidate><header><h2 id="dlgt">${title}</h2><button type="button" class="ib" data-close aria-label="Close">${icon('x')}</button></header><div class="dbody">${body}</div><p class="err" role="alert" hidden></p><footer>${extra || ''}<span class="sp"></span>${cancel ? html`<button type="button" class="btn ghost" data-close>${cancel}</button>` : ''}${submit ? html`<button class="btn ${danger ? 'danger' : ''}" type="submit">${ok}</button>` : ''}</footer></form>`;
  const f = $('form', d), err = $('.err', d);
  return new Promise(done => {
    let result; finish = () => { finish = null; d.innerHTML = ''; done(result); };
    d.onclose = () => { if (!d.open) finish?.(); };          // the event of an earlier dialog can arrive after this one opened
    d.onclick = e => { if (e.target.closest('[data-close]')) d.close(); };
    f.onsubmit = async e => {
      e.preventDefault(); if (!submit) return d.close(); err.hidden = true; const b = $('footer [type=submit]', f); b.disabled = true;
      try { const bad = [...f.querySelectorAll('[required]')].find(x => !x.value.trim()); if (bad) { bad.focus(); throw new Error('Please fill in “' + (bad.closest('label,fieldset')?.querySelector('span')?.textContent || 'this field') + '”.'); } result = await submit(values(f), f) ?? true; d.close(); }
      catch (x) { err.textContent = x.message; err.hidden = false; b.disabled = false; }
    };
    d.showModal(); ready?.(d); (d.querySelector('[autofocus]') || d.querySelector('.dbody input:not([type=checkbox]):not([type=radio]),.dbody select,.dbody textarea') || d.querySelector('footer button'))?.focus();
  });
}
export const closeDialog = () => { const d = $('#dlg'); if (d.open) d.close(); finish?.(); };
export const ask = (title, text, ok, danger) => dialog({ title, body: html`<p>${text}</p>`, ok, danger, submit: () => true });
export function values(f) {
  const o = {}; for (const el of f.elements) { if (!el.name || (el.type === 'radio' && !el.checked)) continue; if (el.type === 'checkbox') { if (el.dataset.multi != null) { o[el.name] ||= []; if (el.checked) o[el.name].push(el.value); } else o[el.name] = el.checked; } else o[el.name] = el.value.trim(); } return o;
}

// --- form fields ---
export const field = (label, control, hint) => html`<label class="f"><span>${label}</span>${control}${hint ? html`<small>${hint}</small>` : ''}</label>`;
export const input = (name, v = '', o = {}) => html`<input name="${name}" value="${v ?? ''}" type="${o.type || 'text'}" ${o.required ? new Html('required') : ''} ${o.focus ? new Html('autofocus') : ''} ${o.mode ? new Html(`inputmode="${o.mode}"`) : ''} ${o.list ? new Html(`list="dl-${name}"`) : ''} ${o.max ? new Html(`max="${esc(o.max)}"`) : ''} placeholder="${o.ph || ''}" autocomplete="${o.auto || 'off'}">${o.list ? html`<datalist id="dl-${name}">${o.list.map(x => html`<option value="${x}">`)}</datalist>` : ''}`;
export const select = (name, v, opts) => html`<select name="${name}">${opts.map(o => { const [k, l] = Array.isArray(o) ? o : [o, o]; return html`<option value="${k}" ${String(v ?? '') === String(k) ? new Html('selected') : ''}>${l}</option>`; })}</select>`;
export const area = (name, v = '', ph = '', rows = 3) => html`<textarea name="${name}" rows="${rows}" placeholder="${ph}">${v ?? ''}</textarea>`;
export const check = (name, label, on, hint) => html`<label class="ck"><input type="checkbox" name="${name}" ${on ? new Html('checked') : ''}><span>${label}${hint ? html`<small>${hint}</small>` : ''}</span></label>`;
export const checks = (name, list, on = []) => html`<div class="cks">${list.map(([k, l]) => html`<label class="ck"><input type="checkbox" name="${name}" value="${k}" data-multi ${on.includes(k) ? new Html('checked') : ''}><span>${l}</span></label>`)}</div>`;
export const raw = s => new Html(s);

export function download(name, data, type) { const a = document.createElement('a'); a.href = URL.createObjectURL(data instanceof Blob ? data : new Blob([data], { type })); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); }
