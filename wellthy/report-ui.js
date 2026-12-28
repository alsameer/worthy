// Adding a report: pick, read on the device (or with AI, after a preview), review every value, save. The file never leaves
// this page except as the redacted text or covered images the person chooses to send, and is dropped when the review ends.
import { html, icon, dialog, closeDialog, field, input, check, ask, toast, flagChip, plural, $ } from './ui.js';
import { itemsToLines, pageLines, shownLine, findPage, readReport, redact } from './extract.js';
import { makeResult, checkResult, flagOf, nameFits, nice, today, addDays, isDate, series, change, seriesKey, seriesName, rangeText } from './health.js';
import { matchTest, unitLabel, unitsFor, TESTS } from './catalog.js';
import { uuid } from './store.js';

const MAX_FILE = 25e6, MAX_PAGES = 40, blankItem = { name: '', value: '', unit: '', flag: '', rangeText: '', conf: 'low', st: '' };
let pdfjs; const loadPdf = async () => { if (!pdfjs) { pdfjs = await import('./vendor/pdfjs/pdf.min.mjs'); pdfjs.GlobalWorkerOptions.workerSrc = new URL('./vendor/pdfjs/pdf.worker.min.mjs', import.meta.url).href; } return pdfjs; };

// An explanation, always with the records it used and its limits
export const tellBox = (A, e) => html`<section class="card tell"><div class="row"><h2 class="sp">${icon('spark', 18)} In plain words</h2><small>${nice(e.date)}, written by AI</small></div>${e.parts.map(p => html`<p>${p.text} ${p.refs.map(id => { const r = A.S.recs.get(id); return r ? html`<button class="src" data-a="go" data-v="${r.type === 'result' ? 'test/' + encodeURIComponent(seriesKey(r)) : r.type === 'medicine' ? 'medicines/' + id : 'records'}">${r.type === 'result' ? `${seriesName(r)}, ${nice(r.date)}` : r.name || r.brand || r.generic || 'Record'}</button>` : ''; })}</p>`)}
  ${e.missing?.length ? html`<p><b>Missing:</b> ${e.missing.join('; ')}</p>` : ''}<p class="mut">${e.limits}</p><p class="mut">If you feel seriously unwell, call 112 or go to the nearest hospital. Do not wait for an app.</p>${A.can('labs') ? html`<button class="lnk" data-a="del" data-v="${e.id}">Remove this explanation</button>` : ''}</section>`;

export default function (A) {
  const R = () => A.state.rep, labName = i => i.test ? seriesName(i) : i.name;
  A.aiOn = (id = A.pid) => { const p = A.person(id); return A.flag('ai') && !!p?.canEdit && (p.mine ? !!A.consent('ai', id) : true); };
  // Asks once per person, and only the owner can agree
  A.aiReady = async () => {
    if (!A.flag('ai')) return false; if (A.aiOn()) return true; const p = A.person();
    return !!await dialog({ title: 'Use AI for ' + p.card.name + '?', ok: 'Agree', cancel: 'Not now', body: html`<p>With your agreement, Wellthy sends report text or images to Anthropic, the company that makes the AI model Claude, in the United States. You see what is sent each time, and names and contact details are taken out first.</p><p>What is sent can be read by that service while it works on it. It is not covered by the encryption that protects your saved records. Nothing is sent unless you press Send.</p><p>You can turn this off at any time under More, Privacy and consent.</p>`, submit: async () => { await A.rpc('give_consent', { p_purpose: 'ai', p_profile: A.pid, p_notice: A.CFG.NOTICE_VERSION }); await A.S.start(); return true; } });
  };
  A.askAI = async (kind, payload) => {
    const { data, error } = await A.sb.functions.invoke('wellthy-ai', { body: { kind, profile: A.pid, ...payload } });
    if (error) { let m; try { m = (await error.context.json()).error; } catch { /* not JSON */ } throw new Error(m || 'The AI service could not be reached. Please try again.'); } return data.result;
  };
  const drop = () => { const r = R(); r?.pdf?.destroy?.(); r?.urls?.forEach(u => URL.revokeObjectURL(u)); A.state.rep = null; };
  A.dropReport = drop;

  // ---------------------------------------------------------------- opening the file
  async function open(file, viewOnly) {
    if (!file) return; if (file.size > MAX_FILE) return toast('This file is larger than 25 MB', true);
    const pdf = file.type === 'application/pdf' || /\.pdf$/i.test(file.name), img = /^image\/(jpeg|png|webp)$/.test(file.type); if (!pdf && !img) return toast('Choose a PDF, JPG or PNG file', true);
    if (!viewOnly) drop(); const r = viewOnly ? R() : { stage: 'busy', pid: A.pid, items: [], patient: '', lab: '', date: '', dateKind: 'sample', text: '', source: 'device', s: 'labs' }; Object.assign(r, { page: 1, canv: {}, pages: 1, boxes: {}, texts: [], name: file.name }); A.state.rep = r; if (!viewOnly) A.render();
    try {
      if (pdf) {
        const lib = await loadPdf(), task = lib.getDocument({ data: new Uint8Array(await file.arrayBuffer()), wasmUrl: new URL('./vendor/pdfjs/wasm/', import.meta.url).href });
        let gaveUp = false; task.onPassword = async (give, why) => { const v = await dialog({ title: 'This file has a password', ok: 'Open', body: html`<p>${why === 2 ? 'That password did not open it. ' : ''}The password stays on this device. Labs often use a phone number or date of birth.</p>${field('File password', input('pw', '', { type: 'password', required: true, focus: true }))}`, submit: x => x.pw }); if (v) give(v); else { gaveUp = true; task.destroy(); } };
        try { r.pdf = await task.promise; } catch (e) { if (gaveUp) throw new Error(''); throw new Error('This PDF could not be opened. It may be damaged.'); }
        r.pages = r.pdf.numPages; if (r.pages > MAX_PAGES) throw new Error(`This file has ${r.pages} pages. The most is ${MAX_PAGES}. Split it first.`);
        for (let i = 1; i <= r.pages; i++) r.texts.push(itemsToLines((await (await r.pdf.getPage(i)).getTextContent()).items).join('\n'));
        if (!viewOnly) { r.text = r.texts.join('\n'); Object.assign(r, readReport(r.texts)); }
      } else { r.bmp = await createImageBitmap(file, { imageOrientation: 'from-image' }).catch(() => { throw new Error('This picture could not be opened.'); }); }
      if (viewOnly) { for (const i of r.items) if (!i.page) i.page = findPage(r.texts, i); if (r.look) see(r.look); else A.render(); return; }
      r.items = r.items.map(i => ({ ...blankItem, ...i, id: uuid(), readAs: i.value })); r.fits = nameFits(r.patient, A.person().card.name); r.stage = 'found';
    } catch (e) { console.warn('report', e.message); if (!viewOnly) drop(); if (e.message) toast(e.message, true); }
    A.render();
  }
  async function pageCanvas(n, width) {
    const r = R(), c = document.createElement('canvas');
    if (r.pdf) { const p = await r.pdf.getPage(n), v0 = p.getViewport({ scale: 1 }), v = p.getViewport({ scale: width / v0.width }); c.width = v.width; c.height = v.height; await p.render({ canvas: c, viewport: v }).promise; }
    else { const s = Math.min(1, width / r.bmp.width); c.width = r.bmp.width * s; c.height = r.bmp.height * s; c.getContext('2d').drawImage(r.bmp, 0, 0, c.width, c.height); } return c;
  }
  const hasPage = r => r && (r.pdf || r.bmp);
  // Where the line of the value being checked sits on page n, as shares of the page height. Null for scans and values typed in.
  async function lineAt(r, n) {
    const i = r.items.find(x => x.id === r.look); if (!r.pdf || !i?.line || i.page !== n) return null;
    const p = await r.pdf.getPage(n), l = pageLines((await p.getTextContent()).items).find(x => shownLine(x.text) === i.line); if (!l) return null;
    const v = p.getViewport({ scale: 1 }), y = [l.y - l.h * 0.5, l.y + l.h * 1.2].map(k => v.convertToViewportPoint(0, k)[1] / v.height); return [Math.min(...y), Math.max(...y)];
  }
  const pageBox = r => { A.after(async () => { const b = $('#pg'), cur = R(); if (!b || !hasPage(cur)) return; const n = cur.page; try { const c = cur.canv[n] ||= await pageCanvas(n, 1400), at = await lineAt(cur, n); if ($('#pg') !== b || R() !== cur || cur.page !== n) return;
      c.setAttribute('role', 'img'); c.setAttribute('aria-label', `Page ${n} of the report`); const s = document.createElement('div'); s.className = 'sheet'; s.append(c); b.replaceChildren(s); if (!at) return;
      const m = document.createElement('div'); m.className = 'mark'; m.style.top = at[0] * 100 + '%'; m.style.height = (at[1] - at[0]) * 100 + '%'; s.append(m);
      for (const box of [b, b.closest('.page')]) if (box && box.scrollHeight > box.clientHeight) box.scrollTop += m.getBoundingClientRect().top - box.getBoundingClientRect().top - box.clientHeight / 2; } catch (e) { console.warn('page', e.message); } });
    return html`<div class="pgn">${r.pages > 1 ? html`<button class="ib" data-a="reppage" data-v="-1" aria-label="Previous page" ${r.page > 1 ? '' : html`disabled`}>${icon('back', 18)}</button><span>Page ${r.page} of ${r.pages}</span><button class="ib" data-a="reppage" data-v="1" aria-label="Next page" ${r.page < r.pages ? '' : html`disabled`}>${icon('next', 18)}</button>` : ''}</div><div id="pg" class="${A.state.zoom ? 'zoom' : ''}"></div><button class="lnk" data-a="repzoom">${A.state.zoom ? 'Fit to width' : 'Zoom in'}</button>`; };
  A.on('reppage', v => { R().page += Number(v); A.render(); }); A.on('repzoom', () => { A.state.zoom = !A.state.zoom; A.render(); });
  A.on('repfile', (v, el) => { const f = el.files[0]; el.value = ''; open(f, v === 'view'); });
  A.on('repcancel', async () => { if (R()?.draft) return A.go('home'); drop(); A.go('home'); });

  // ---------------------------------------------------------------- drafts
  // Saved after each decision, without the file. Saves run one after another so that they never clash.
  let chain = Promise.resolve();
  const saveDraft = () => { const r = R(); if (!r) return; r.draft ||= uuid(); r.until ||= addDays(today(), 7); chain = chain.then(async () => { if (R() !== r || r.done || A.S.offline) return; const old = A.S.recs.get(r.draft); await A.S.save({ type: 'draft', v: 1, id: r.draft, p: r.pid, s: r.s, rev: old?.rev, until: r.until, lab: r.lab, date: r.date, dateKind: r.dateKind, source: r.source, impression: r.impression || '', items: r.items, by: A.by() }); }).catch(e => { console.warn('draft', e.message); }); return chain; };
  const start = () => { const r = R(); r.stage = 'review'; const seen = A.recs('result'); for (const i of r.items) { i.warn = warn(i, r, seen); if (i.warn.length) i.conf = 'low'; } saveDraft(); A.render(); };
  const asResult = (i, r) => makeResult({ name: i.name, value: i.value, unit: i.unit, rangeText: i.rangeText, flag: '', test: i.test || matchTest(i.name) || '', date: r.date });
  const warn = (i, r, seen = A.recs('result')) => { const o = asResult(i, r), w = checkResult(o, seen).filter(x => x !== 'No date' && !/date/.test(x)); if (i.flag && flagOf(o) !== i.flag) w.push(`The report marks this ${i.flag === 'H' ? 'high' : 'low'}, but the value and range read here do not`); if (R()?.items.some(x => x.id !== i.id && x.st !== 'skip' && seriesKey(asResult(x, r)) === seriesKey(o) && x.value !== i.value)) w.push('This test was read twice with different values'); return w; };

  A.screen('report', id => {
    let r = R(); if (r && r.pid !== A.pid) { drop(); r = null; }
    if (!A.flag('reports')) return html`<h1>Add a report</h1><p>Reading reports is switched off for now. You can <button class="lnk" data-a="new" data-v="result">type results in</button>.</p>`; if (!A.can('labs') && !A.can('sensitive')) return html`<h1>Add a report</h1><section class="card empty"><p>You can view this record, but not add reports to it.</p></section>`;
    if (id && r?.draft !== id) { const d = A.S.recs.get(id); if (!d) return html`<h1>Report</h1><section class="card empty"><p>This review is finished, or its 7 days have passed.</p></section>`; drop(); const { rev, at, ...c } = d; r = A.state.rep = { ...c, items: structuredClone(d.items), draft: id, pid: A.pid, stage: 'review', page: 1, pages: 1, canv: {}, boxes: {}, patient: '' }; }
    if (!r) return html`<h1>Add a report</h1><section class="card"><p>For <b>${A.person().card.name}</b>. ${A.S.people.length > 1 ? html`<button class="lnk" data-a="people">Change person</button>` : ''}</p><label class="drop">${icon('report', 30)}<b>Choose a PDF or photo</b><small>PDF, JPG or PNG, up to 25 MB</small><input type="file" class="vh" accept="application/pdf,image/jpeg,image/png,image/webp" data-c="repfile"></label><p class="calm">${icon('lock', 18)} The file is opened on this device. It is not uploaded or kept.</p></section>
      <p class="mut">For an X-ray, scan or ECG, <button class="lnk" data-a="new" data-v="scan">write down the impression</button> instead. No file? <button class="lnk" data-a="new" data-v="result">Type a result in</button>.</p>`;
    if (r.stage === 'busy') return html`<h1>Reading the report</h1><section class="card empty"><span class="spin" aria-hidden="true"></span><p role="status">${r.busy || 'Reading it on this device…'}</p></section>`;
    if (r.stage === 'found') return found(r); if (r.stage === 'send') return send(r); return review(r);
  });

  const found = r => { const p = A.person(), n = r.items.length; return html`<h1>${n ? `${plural(n, 'value')} found` : 'No values could be read'}</h1>
    ${r.fits === false ? html`<div class="note bad" role="alert"><b>Is this ${p.card.name}'s report?</b><p>The report says “${r.patient}”. Nothing has been saved or sent.</p>${A.S.people.length > 1 ? html`<button class="btn ghost" data-a="repwho">It belongs to someone else</button>` : ''}${check('own', `This report is for ${p.card.name}`, r.own)}</div>` : r.fits === null ? html`<div class="note warn">No patient name could be read. Please check that this report is for <b>${p.card.name}</b>.</div>` : html`<p class="calm">${icon('check')} The name on the report fits ${p.card.name}.</p>`}
    <div class="split"><section class="card">${n ? html`<p>${r.lab ? html`From <b>${r.lab}</b>` : 'No lab name found'}${r.date ? `, ${nice(r.date)}` : ''}. Next, check each value against the page. Nothing is saved until you approve it.</p><button class="btn block" data-a="repgo">Check the values</button>` : html`<p>${r.pdf ? 'This PDF has no readable text, so it is probably a scan, or its layout is unusual.' : 'Reading a photo needs AI.'} ${A.flag('ai') ? '' : 'AI reading is not available yet, so please type the values in while you look at the page.'}</p><button class="btn block ${A.flag('ai') ? 'ghost' : ''}" data-a="repgo">Type the values in</button>`}
      ${A.flag('ai') ? html`<button class="btn block ${n ? 'ghost' : ''}" data-a="repai">${icon('spark')} ${n ? 'Read it with AI instead' : 'Read it with AI'}</button><small>You see what is sent first.</small>` : ''}<button class="btn ghost block" data-a="repcancel">Cancel</button></section><section class="card page">${pageBox(r)}</section></div>`; };
  const nameOk = () => { const r = R(); if (r.fits === false && !document.querySelector('[name=own]')?.checked) { toast(`First confirm that this report is for ${A.person().card.name}`, true); document.querySelector('[name=own]')?.focus(); return false; } r.own = r.fits === false; return true; };
  A.on('repgo', () => { if (nameOk()) start(); });
  A.on('repwho', () => dialog({ title: 'Whose report is it?', cancel: 'Cancel', body: html`<ul class="list">${A.S.people.filter(p => p.id !== A.pid && p.canEdit && p.sections.includes('labs')).map(p => html`<li><button type="button" class="rowb" data-a="repto" data-v="${p.id}"><b class="sp">${p.card.name}</b>${icon('next', 18)}</button></li>`)}</ul>` }));
  A.on('repto', id => { closeDialog(); const r = R(); A.pid = r.pid = id; r.fits = nameFits(r.patient, A.person().card.name); A.render(); });

  // ---------------------------------------------------------------- AI reading: preview, cover, send
  A.on('repai', async () => { if (!nameOk() || !await A.aiReady()) return; const r = R(); r.stage = 'send'; r.mode = r.text.replace(/\s/g, '').length > 80 ? 'text' : 'image'; r.clean = redact(r.text, [A.person().card.name, r.patient]); r.pick = null; A.render(); });
  const send = r => html`<h1>Check what is sent</h1><section class="card"><p>This goes to the AI service and nothing else does. Names, numbers and addresses that Wellthy recognised are taken out. <b>Please look for anything it missed.</b></p>
    ${r.text.trim() ? html`<div class="seg" role="tablist"><button role="tab" aria-selected="${r.mode === 'text'}" class="${r.mode === 'text' ? 'on' : ''}" data-a="repmode" data-v="text">Text only</button><button role="tab" aria-selected="${r.mode === 'image'}" class="${r.mode === 'image' ? 'on' : ''}" data-a="repmode" data-v="image">Page images</button></div>` : ''}
    ${r.mode === 'text' ? html`<label class="f"><span>Text to send. You can edit it.</span><textarea rows="16" class="mono" data-c="repclean">${r.clean}</textarea></label>` : imageTool(r)}
    ${check('sure', r.mode === 'text' ? 'I have checked that this does not identify anyone' : 'I have covered names, addresses and ID numbers')}<div class="row"><button class="btn" data-a="repsend">Send</button><button class="btn ghost" data-a="repback">Back</button></div></section>`;
  A.on('repmode', v => { R().mode = v; A.render(); }); A.on('repclean', (v, el) => { R().clean = el.value; }); A.on('repback', () => { R().stage = 'found'; A.render(); });
  const imageTool = r => {
    r.pick ||= Array.from({ length: Math.min(r.pages, 12) }, (_, i) => i + 1);
    A.after(async () => { const h = $('#cover'); if (!h) return; const n = r.page; r.canv[n] ||= await pageCanvas(n, 1400); if ($('#cover') !== h || r.page !== n) return; const src = r.canv[n], c = document.createElement('canvas'), g = c.getContext('2d'); c.width = src.width; c.height = src.height; c.setAttribute('aria-label', `Page ${n}. Drag to cover an area`); h.replaceChildren(c); const boxes = r.boxes[n] ||= []; let now = null;
      const draw = () => { g.drawImage(src, 0, 0); g.fillStyle = '#111'; for (const b of [...boxes, now].filter(Boolean)) g.fillRect(...b); }; draw(); const at = e => { const q = c.getBoundingClientRect(); return [(e.clientX - q.left) * c.width / q.width, (e.clientY - q.top) * c.height / q.height]; }; let a;
      c.onpointerdown = e => { a = at(e); c.setPointerCapture(e.pointerId); }; c.onpointermove = e => { if (!a) return; const b = at(e); now = [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1])]; draw(); }; c.onpointerup = c.onpointercancel = () => { if (now && now[2] > 6 && now[3] > 6) boxes.push(now); a = now = null; draw(); }; });
    return html`<p>Drag across the page to cover names, addresses and ID numbers. Covered parts are painted out before sending.</p><div class="row wrap">${r.pages > 1 ? html`<button class="ib" data-a="reppage" data-v="-1" aria-label="Previous page" ${r.page > 1 ? '' : html`disabled`}>${icon('back', 18)}</button><span>Page ${r.page} of ${r.pages}</span><button class="ib" data-a="reppage" data-v="1" aria-label="Next page" ${r.page < r.pages ? '' : html`disabled`}>${icon('next', 18)}</button><label class="ck"><input type="checkbox" data-c="reppick" ${r.pick.includes(r.page) ? html`checked` : ''}><span>Send this page</span></label>` : ''}<button class="lnk" data-a="repband">Cover the top quarter</button><button class="lnk" data-a="repclear">Clear covers</button></div><div id="cover"></div>`;
  };
  A.on('reppick', (v, el) => { const r = R(); r.pick = el.checked ? [...r.pick, r.page].sort((a, b) => a - b) : r.pick.filter(x => x !== r.page); });
  A.on('repband', () => { const r = R(), c = r.canv[r.page]; if (c) (r.boxes[r.page] ||= []).push([0, 0, c.width, c.height / 4]); A.render(); }); A.on('repclear', () => { const r = R(); r.boxes[r.page] = []; A.render(); });
  A.on('repsend', async () => {
    const r = R(); if (!$('[name=sure]').checked) return toast('Tick the box once you have checked it', true); if (r.mode === 'image' && (!r.pick.length || r.pick.length > 12)) return toast('Choose between 1 and 12 pages', true);
    const text = $('textarea[data-c=repclean]')?.value ?? r.clean; r.clean = text; r.stage = 'busy'; r.busy = 'The AI is reading it. This can take a minute…'; A.render();
    try {
      let payload = { text };
      if (r.mode === 'image') { payload = { images: [] }; for (const n of r.pick) { const src = r.canv[n] ||= await pageCanvas(n, 1400), c = document.createElement('canvas'), g = c.getContext('2d'); c.width = src.width; c.height = src.height; g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(src, 0, 0); g.fillStyle = '#111'; for (const b of r.boxes[n] || []) g.fillRect(...b); payload.images.push(c.toDataURL('image/jpeg', 0.85).split(',')[1]); } }
      const o = await A.askAI('read', payload); if (R() !== r) return;      // cancelled or locked while waiting
      if (o.kind === 'imaging' && !o.items.length) { const date = isDate(o.date) ? o.date : r.date; drop(); A.go('records/reports'); return A.edit('scan', { study: o.study, part: o.body_part, impression: o.impression, date, lab: o.lab, source: 'ai' }); }
      r.source = 'ai'; r.lab = o.lab || r.lab; if (isDate(o.date)) { r.date = o.date; r.dateKind = o.date_kind === 'report' ? 'report' : 'sample'; } r.impression = o.impression; r.text = r.clean = '';
      r.items = o.items.map(i => ({ ...blankItem, name: i.name, value: i.value, unit: unitLabel(i.unit) || i.unit, flag: i.flag, rangeText: i.range, page: (r.mode === 'image' ? r.pick[i.page - 1] : findPage(r.texts, i)) || 0, test: matchTest(i.name) || '', conf: i.confidence, id: uuid(), readAs: i.value })); start();
    } catch (e) { if (R() !== r) return; r.stage = 'send'; A.render(); toast(e.message, true); }
  });

  // ---------------------------------------------------------------- review
  // Everything is decided on this page. Only editing opens a pop-up.
  const complete = i => !!(i.name && i.value), valued = i => html`<span class="num"><b>${i.value || 'No value'}</b> <small>${i.unit}</small></span>`;
  // What still stands between the person and saving: the message, and a way to get there. Null when the report can be saved.
  function blocked(r) {
    const left = r.items.filter(i => !i.st), to = s => () => { const e = $(s); e?.scrollIntoView({ block: 'center' }); (e?.matches('input') ? e : e?.querySelector('button'))?.focus({ preventScroll: true }); };
    if (!isDate(r.date)) return { text: 'Enter the date printed on the report', act: 'Enter the date', go: to('[data-v=date]') };
    if (left.length) return { text: `${plural(left.length, 'value')} still to approve or leave out`, act: 'Show the next one', go: to(`#v-${left[0].id}`) };
    return r.items.some(i => i.st === 'ok') ? null : { text: 'Approve at least one value to save', act: '', go() { } };
  }
  const itemRow = (i, r) => { const o = asResult(i, r), n = labName(o) || 'New value'; return html`<li id="v-${i.id}" class="${i.st || (i.conf === 'low' ? 'low' : '')} ${r.look === i.id ? 'look' : ''}"><div class="val"><span class="sp"><b>${n}</b>${o.test && n.toLowerCase() !== i.name.toLowerCase() ? html`<small>Printed as “${i.name}”</small>` : ''}<small>${i.rangeText ? `Range ${i.rangeText}` : 'No range read'}</small>${!i.st && i.conf === 'low' ? html`<small class="w">${i.warn?.length ? i.warn.join('. ') : 'Wellthy is not sure it read this right'}. Please compare it with the page.</small>` : ''}</span>${flagChip(flagOf(o))}${valued(i)}</div>
    <div class="do">${i.page ? html`<button class="lnk" data-a="repsee" data-v="${i.id}" aria-label="See ${n} on page ${i.page}">${icon('eye', 16)} Page ${i.page}</button>` : ''}<button class="lnk" data-a="repitem" data-v="${i.id}" aria-label="Edit ${n}">${icon('edit', 16)} Edit</button><span class="sp"></span>${i.st ? html`<span class="chip ${i.st === 'ok' ? 'good' : ''}">${i.st === 'ok' ? 'Approved' : 'Left out'}</span><button class="lnk" data-a="repundo" data-v="${i.id}" aria-label="Undo for ${n}">Undo</button>` : html`<button class="lnk" data-a="repskip" data-v="${i.id}" aria-label="Leave out ${n}">Leave out</button>${complete(i) ? html`<button class="btn sm" data-a="repok" data-v="${i.id}" aria-label="Approve ${n}">Approve</button>` : ''}`}</div></li>`; };
  const values = r => {
    const ok = r.items.filter(i => i.st === 'ok').length, sure = r.items.filter(i => !i.st && i.conf === 'high').length, todo = blocked(r);
    return html`${isDate(r.date) ? '' : html`<div class="note warn"><b>The report date is missing.</b> Enter the date printed on the report. It is needed to save.</div>`}
      <section class="card"><div class="row wrap"><h2 class="sp">${plural(r.items.length, 'value')}</h2>${sure ? html`<button class="btn sec" data-a="repall">${icon('check')} Approve ${sure === 1 ? 'the sure one' : `the ${sure} sure ones`}</button>` : ''}</div>
        <ul class="list rev">${r.items.map(i => itemRow(i, r))}</ul><button class="lnk" data-a="repitem" data-v="">${icon('add', 16)} Add a value that was missed</button></section>
      ${r.impression ? html`<section class="card"><h2>Written impression</h2><label class="f"><span class="vh">Impression</span><textarea rows="3" data-c="repset" data-v="impression">${r.impression}</textarea></label></section>` : ''}
      <p class="mut">Wellthy saves the values and not the file, so keep the original report yourself. A doctor or insurer may ask for it. Until you save, this stays as a draft until ${nice(r.until || addDays(today(), 7))}.</p>
      <div class="bar"><small class="sp" role="status">${todo ? todo.text : 'Everything is checked'}. ${todo?.act ? html`<button class="lnk" data-a="repnext">${todo.act}</button>` : ''}</small><button class="btn ${todo ? 'sec' : ''}" data-a="repsave">Save ${ok ? plural(ok, 'value') : ''}</button></div>`;
  };
  // Redraws the values alone, so that the date being typed and the page being looked at stay as they are
  const redraw = () => { const b = $('#vals'), f = document.activeElement?.closest?.('#vals [data-a]')?.dataset; if (!b) return; b.innerHTML = values(R()); if (f) (b.querySelector(`[data-a="${f.a}"][data-v="${f.v}"]`) || (f.v && b.querySelector(`#v-${CSS.escape(f.v)} .do .btn,#v-${CSS.escape(f.v)} .do [data-a=repundo]`)))?.focus({ preventScroll: true }); const l = $('#look'); if (l) l.innerHTML = looking(R()); };
  function looking(r) {
    const i = r.items.find(x => x.id === r.look); if (!i) return '';
    return html`<div class="look1"><span class="sp"><b>${labName(asResult(i, r))}</b> ${valued(i)}</span>${i.st ? html`<span class="chip ${i.st === 'ok' ? 'good' : ''}">${i.st === 'ok' ? 'Approved' : 'Left out'}</span>` : complete(i) ? html`<button class="btn sm" data-a="repok" data-v="${i.id}">Approve</button>` : ''}<button class="lnk" data-a="repitem" data-v="${i.id}">Edit</button><button class="lnk" data-a="replist" data-v="${i.id}">Back to the list</button></div>`;
  }
  const review = r => html`<div class="row wrap"><h1 class="sp">Check the values</h1><button class="btn ghost" data-a="repreject">Reject report</button></div><p>For <b>${A.person().card.name}</b>. Compare each value with the report, then approve it here. “Page” shows where it was read.</p>
    <div class="split"><div><section class="card"><div class="two">${field('Lab', html`<input value="${r.lab}" data-c="repset" data-v="lab" autocomplete="off">`)}${field('Date on the report', html`<input type="date" value="${r.date}" min="1940-01-01" max="${today()}" data-c="repset" data-v="date">`)}</div><div class="row wrap"><label class="ck"><input type="checkbox" data-c="repset" data-v="dateKind" ${r.dateKind === 'report' ? html`checked` : ''}><span>This is the report date. The sample date is not known</span></label>${A.has('sensitive') ? html`<label class="ck"><input type="checkbox" data-c="repset" data-v="s" ${r.s === 'sensitive' ? html`checked` : ''}><span>Keep in the sensitive section</span></label>` : ''}</div></section>
      <div id="vals">${values(r)}</div></div>
      <section class="card page" id="orig"><details open><summary>Original page</summary><div id="look">${looking(r)}</div>${hasPage(r) ? pageBox(r) : html`<p class="mut">Wellthy does not keep the file. Open your copy again to compare.</p><label class="btn ghost">Open the file<input type="file" class="vh" accept="application/pdf,image/jpeg,image/png,image/webp" data-c="repfile" data-v="view"></label>`}</details></section></div>`;
  // Opens the page a value was read from, with its line marked
  const see = id => { const r = R(), i = r.items.find(x => x.id === id); if (!i) return; r.look = id; if (innerWidth < 760) A.state.zoom = true; if (hasPage(r) && i.page) r.page = Math.min(i.page, r.pages); A.render(); const o = $('#orig'), q = o.getBoundingClientRect(); if (q.top < 0 || q.top > innerHeight * 0.6) o.scrollIntoView({ block: 'start' }); if (!hasPage(r)) toast(`Open your copy of the file to see page ${i.page}`); };
  A.on('repsee', see); A.on('replist', id => { const e = $(`#v-${CSS.escape(id)}`); e?.scrollIntoView({ block: 'center' }); e?.querySelector('button')?.focus({ preventScroll: true }); });
  A.on('repnext', () => blocked(R())?.go());
  // Warnings depend on the date and on the other values. An approval stands unless the value turns out to be saved already.
  const recheck = () => { const r = R(), seen = A.recs('result'); for (const i of r.items) { const was = i.warn || []; i.warn = warn(i, r, seen); if (i.warn.length) i.conf = 'low'; if (i.st === 'ok' && i.warn.includes('Already saved') && !was.includes('Already saved')) i.st = ''; } };
  A.on('repset', async (v, el) => {
    const r = R();
    // A date being typed passes through years such as 0002. Those are not a date yet, and must not disturb the typing
    if (v === 'date') { const d = el.value; if (d > today()) toast('That date is in the future', true); r.date = isDate(d) && d >= '1940-01-01' && d <= today() ? d : ''; recheck(); redraw(); return saveDraft(); }
    if (v === 'dateKind') r.dateKind = el.checked ? 'report' : 'sample'; else if (v === 's') { const old = r.draft && A.S.recs.get(r.draft); await chain; r.s = el.checked ? 'sensitive' : 'labs'; if (old) { await A.run(() => A.S.remove(A.S.recs.get(r.draft))); r.draft = null; } } else r[v] = el.value.trim();
    saveDraft();
  });
  const decide = (id, st) => { const i = R().items.find(x => x.id === id); if (!i) return; i.st = st; recheck(); saveDraft(); redraw(); };
  A.on('repok', id => decide(id, 'ok')); A.on('repskip', id => decide(id, 'skip')); A.on('repundo', id => decide(id, ''));
  A.on('repall', () => { R().items.forEach(i => { if (!i.st && i.conf === 'high') i.st = 'ok'; }); saveDraft(); redraw(); });
  A.on('repitem', async id => {
    const r = R(), i = r.items.find(x => x.id === id) || { ...blankItem, id: uuid(), added: true };
    const ok = await dialog({ title: id ? 'Edit this value' : 'Add a value', ok: id ? 'Save and approve' : 'Add', body: html`${i.warn?.length ? html`<div class="note warn">${i.warn.join('. ')}.</div>` : ''}${i.line ? html`<p class="mut">Line on the report${i.page ? `, page ${i.page}` : ''}: <span class="mono">${i.line}</span></p>` : i.page ? html`<p class="mut">Read on page ${i.page}.</p>` : ''}${field('Test, as printed', input('name', i.name, { required: true, list: TESTS.map(t => t.name), focus: !id }))}<div class="two">${field('Value', input('value', i.value, { required: true, focus: !!id }))}${field('Unit', html`<input name="unit" value="${i.unit}" list="dl-ru" autocomplete="off"><datalist id="dl-ru">${unitsFor(i.test).map(u => html`<option value="${u}">`)}</datalist>`)}</div>${field('Lab\'s range, as printed', input('rangeText', i.rangeText))}`,
      submit: (v, f) => { const next = { ...i, ...v, unit: v.unit ? unitLabel(v.unit) || v.unit : '', test: v.name === i.name ? i.test : matchTest(v.name) || '' }, w = warn(next, r).filter(x => !/marks this/.test(x)); if (w.length && f.dataset.ok !== w.join()) { f.dataset.ok = w.join(); throw new Error(w.join('. ') + '. Press the button again if this is right.'); } Object.assign(i, next, { warn: w }); return true; } });
    if (!ok || R() !== r) return; i.st = 'ok'; if (!r.items.includes(i)) r.items.push(i); recheck(); saveDraft(); redraw();
  });
  A.on('repreject', async () => { const r = R(); if (!await ask('Reject this report?', 'Nothing from it will be saved.', 'Reject', true)) return; r.done = true; await chain; const d = r.draft && A.S.recs.get(r.draft); if (d) await A.run(() => A.S.remove(d)); drop(); toast('Nothing was saved'); A.go('home'); });
  A.on('repsave', async () => {
    const r = R(), todo = blocked(r); if (todo) { toast(todo.text, true); todo.go(); return; } if (r.done) return;
    const rid = uuid(), t = new Date().toISOString(), by = A.by(), ok = r.items.filter(i => i.st === 'ok'), base = { p: r.pid, s: r.s, v: 1, by, created: t };
    const out = ok.map(i => { const o = asResult(i, r), corrected = !i.added && i.value !== i.readAs; return { ...o, ...base, id: uuid(), lab: r.lab, dateKind: r.dateKind, report: rid, source: i.added ? 'manual' : r.source, ...(i.page ? { page: i.page } : {}), ...(corrected ? { corrected: true, readAs: i.readAs } : {}) }; });
    r.done = true; await chain; const saved = await A.run(async () => { await A.S.save([{ ...base, type: 'report', id: rid, lab: r.lab, date: r.date, dateKind: r.dateKind, impression: r.impression || '', source: r.source }, ...out]); return true; });
    if (!saved) { r.done = false; return; } const d = r.draft && A.S.recs.get(r.draft); if (d) await A.S.remove(d).catch(() => { }); drop(); toast(`${plural(out.length, 'value')} saved`); A.go('saved/' + rid); await A.offerDone(out);
  });

  // ---------------------------------------------------------------- a saved report, and plain-word explanations
  A.screen('saved', id => {
    const r = A.S.recs.get(id); if (!r) return html`<h1>Report</h1><section class="card empty"><p>This report is no longer in the record.</p></section>`; const l = A.recs('result').filter(x => x.report === id), say = A.recs('explanation').filter(e => e.about === 'report:' + id).sort((a, b) => a.at < b.at ? 1 : -1)[0];
    return html`<button class="lnk back" data-a="go" data-v="records/reports">${icon('back', 18)} Reports</button><h1>${r.lab || 'Lab report'}</h1><p class="mut">${r.dateKind === 'report' ? 'Report' : 'Sample'} date ${nice(r.date)}. ${r.source === 'ai' ? 'Read by AI' : 'Read on the device'}, checked by ${r.by}.</p>
      ${say ? tellBox(A, say) : A.can(r.s) && A.flag('ai') && l.length ? html`<button class="btn ghost" data-a="tell" data-v="report:${id}">${icon('spark')} Explain in plain words</button>` : ''}
      <section class="card"><ul class="list">${l.map(x => html`<li><button class="rowb" data-a="go" data-v="test/${encodeURIComponent(seriesKey(x))}"><span class="sp"><b>${seriesName(x)}</b><small>${rangeText(x) ? `Lab's range ${rangeText(x)}` : 'No range'}${x.page ? ` · page ${x.page} of the report` : ''}</small></span>${flagChip(flagOf(x))}<span class="num"><b>${x.value}</b> <small>${x.unit}</small></span>${icon('next', 18)}</button></li>`)}</ul>${l.length ? '' : html`<p class="mut">Its values were removed.</p>`}</section>${r.impression ? html`<section class="card"><h2>Written impression</h2><p class="pre">${r.impression}</p></section>` : ''}
      ${A.can(r.s) ? html`<button class="lnk bad" data-a="repdel" data-v="${id}">Delete this report and its values</button>` : ''}`;
  });
  A.on('repdel', async id => { const l = A.recs('result').filter(x => x.report === id); if (!await ask('Delete this report?', `The report and its ${plural(l.length, 'value')} will be erased. This cannot be undone.`, 'Delete', true)) return; const e = A.recs('explanation').filter(x => x.about === 'report:' + id); await A.run(() => A.S.remove([...l, ...e, A.S.recs.get(id)]), 'Deleted'); A.go('records/reports'); });
  // Numbers are worked out here. The AI gets facts to put into words, with no names, notes or contact details.
  A.on('tell', async about => {
    if (!await A.aiReady()) return; const [kind, ...x] = about.split(':'), key = x.join(':'), all = A.recs('result').filter(r => r.s !== 'sensitive' || A.S.recs.get(key)?.s === 'sensitive'), ids = [], ref = r => { ids.push(r.id); return 'r' + ids.length; }, fact = r => ({ ref: ref(r), test: seriesName(r), value: r.value, unit: r.unit, lab_range: rangeText(r), outside_lab_range: { H: 'above', L: 'below' }[flagOf(r)] || 'no', date: r.date }); let data;
    if (kind === 'report') data = { report_date: A.S.recs.get(key).date, results: all.filter(r => r.report === key).map(r => { const s = series(all.filter(y => y.date <= r.date), seriesKey(r)), c = s.points.at(-1)?.r === r && change(s); return { ...fact(r), ...(c ? { earlier: { ref: ref(c.from.r), value: c.from.y, unit: s.unit, date: c.from.date }, change: `${c.diff > 0 ? '+' : ''}${c.diff} ${s.unit}` } : {}) }; }) };
    else { const s = series(all, key), c = change(s); if (!c) return toast('There are not enough values to describe', true); const y = s.points.map(p => p.y); data = { test: s.name, unit: s.unit, values: s.points.slice(-24).map(p => ({ ref: ref(p.r), value: p.op + p.y, date: p.date, lab_range: [p.lo, p.hi].filter(v => v != null).join(' to '), outside_lab_range: { H: 'above', L: 'below' }[p.flag] || 'no' })), calculated: { change_since_last: c.diff, change_since_first: Number((y.at(-1) - y[0]).toFixed(2)), lowest: Math.min(...y), highest: Math.max(...y) } }; }
    if (!await dialog({ title: 'Send this to the AI?', ok: 'Send', wide: true, body: html`<p>These facts are sent. No name or contact details are included.</p><pre class="mono sent">${JSON.stringify(data, null, 1).slice(0, 6000)}</pre>`, submit: () => true })) return;
    toast('Writing it. This can take a minute…'); const s = kind === 'report' ? A.S.recs.get(key).s : 'labs', pid = A.pid;
    await A.run(async () => { const o = await A.askAI(kind === 'report' ? 'explain' : 'trend', { data }); const old = A.recs('explanation', pid).filter(e => e.about === about); await A.S.save({ id: uuid(), p: pid, s, type: 'explanation', v: 1, about, date: today(), parts: o.parts.map(p => ({ text: p.text, refs: p.refs.map(q => ids[Number(q.slice(1)) - 1]) })), missing: o.missing, limits: o.limits }); if (old.length) await A.S.remove(old); });
  });

  // A file shared from WhatsApp or Files waits in the phone's own cache until the records are unlocked, then it is removed (REP-08)
  A.takeShared = async () => { try { const c = await caches.open('wellthy-shared'), m = await c.match('file'); if (!m) return; await c.delete('file'); if (Date.now() - Number(m.headers.get('x-at')) > 36e5) return; const f = new File([await m.blob()], 'shared', { type: m.headers.get('content-type') }); A.go('report'); await open(f); } catch (e) { console.warn('shared file', e.message); } };
}
