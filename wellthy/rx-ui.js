// Medicines from a prescription: pick a photo or PDF, read it on the device, check the list beside the page, add it.
// The file never leaves this page and is dropped when the person leaves the screen.
import { html, icon, dialog, field, input, check, toast, plural, $ } from './ui.js';
import { readPrescription, joinWords, wordRows, pdfLines, courseEnd } from './prescribe.js';
import { nameFits, nice, today, isDate, isCurrent, scheduleText } from './health.js';
import { readPicture, stopReader } from './ocr.js';
import { uuid } from './store.js';

const MAX_FILE = 25e6, MAX_PAGES = 10, WIDE = 2000;
let pdfjs; const loadPdf = async () => { if (!pdfjs) { pdfjs = await import('./vendor/pdfjs/pdf.min.mjs'); pdfjs.GlobalWorkerOptions.workerSrc = new URL('./vendor/pdfjs/pdf.worker.min.mjs', import.meta.url).href; } return pdfjs; };
const title = m => [m.brand || m.generic, m.strength].filter(Boolean).join(' '), plain = s => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '');

export default function (A) {
  const R = () => A.state.rx;
  A.dropRx = () => { const r = R(); if (!r) return; r.pdfs.forEach(p => p.destroy()); r.pages.forEach(p => p.bmp?.close()); stopReader(); A.state.rx = null; };

  // ---------------------------------------------------------------- opening and reading
  async function openPdf(file, r) {
    const lib = await loadPdf(), task = lib.getDocument({ data: new Uint8Array(await file.arrayBuffer()), wasmUrl: new URL('./vendor/pdfjs/wasm/', import.meta.url).href }); let gaveUp = false;
    task.onPassword = async (give, why) => { const v = await dialog({ title: 'This file has a password', ok: 'Open', body: html`<p>${why === 2 ? 'That password did not open it. ' : ''}The password stays on this device.</p>${field('File password', input('pw', '', { type: 'password', required: true, focus: true }))}`, submit: x => x.pw }); if (v) give(v); else { gaveUp = true; task.destroy(); } };
    let pdf; try { pdf = await task.promise; } catch { throw new Error(gaveUp ? '' : 'This PDF could not be opened. It may be damaged.'); }
    r.pdfs.push(task); if (r.pages.length + pdf.numPages > MAX_PAGES) throw new Error(`Choose up to ${MAX_PAGES} pages at a time.`);
    for (let i = 1; i <= pdf.numPages; i++) r.pages.push({ pdf: await pdf.getPage(i) });
  }
  async function draw(p) {
    if (p.canvas) return p.canvas; const c = document.createElement('canvas');
    if (p.pdf) { const v = p.pdf.getViewport({ scale: WIDE / p.pdf.getViewport({ scale: 1 }).width }); c.width = v.width; c.height = v.height; await p.pdf.render({ canvas: c, viewport: v }).promise; }
    else { const s = Math.min(2, WIDE / p.bmp.width); c.width = p.bmp.width * s; c.height = p.bmp.height * s; const g = c.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(p.bmp, 0, 0, c.width, c.height); }
    return p.canvas = c;
  }
  // Text in the PDF itself is exact, so it is used when there is any. Otherwise the page is read as a picture.
  async function linesOf(p, n, step) {
    if (p.pdf) { const v = p.pdf.getViewport({ scale: 1 }), l = pdfLines((await p.pdf.getTextContent()).items, v.width, v.height, n); if (l.reduce((a, x) => a + x.text.length, 0) > 60) return l; }
    return wordRows(await readPicture(await draw(p), step)).map(w => joinWords(w, n)).filter(Boolean);
  }
  async function open(files) {
    if (!files.length) return; const okType = f => f.type === 'application/pdf' || /\.pdf$/i.test(f.name) || /^image\/(jpeg|png|webp)$/.test(f.type);
    if (files.some(f => !okType(f))) return toast('Choose PDF, JPG or PNG files', true); if (files.some(f => f.size > MAX_FILE)) return toast('A file is larger than 25 MB', true); if (files.length > MAX_PAGES) return toast(`Choose up to ${MAX_PAGES} pages at a time`, true);
    A.dropRx(); const r = A.state.rx = { stage: 'busy', pid: A.pid, pages: [], pdfs: [], items: [], page: 1 }, on = () => R() === r, say = t => { r.busy = t; const b = $('#rxbusy'); if (b && on()) b.textContent = t; }; A.render();
    try {
      for (const f of files) if (/^image\//.test(f.type)) r.pages.push({ bmp: await createImageBitmap(f, { imageOrientation: 'from-image' }).catch(() => { throw new Error('This picture could not be opened.'); }) }); else await openPdf(f, r);
      const lines = []; for (const [i, p] of r.pages.entries()) { const part = r.pages.length > 1 ? `page ${i + 1} of ${r.pages.length}` : 'the page'; say(`Reading ${part}…`); lines.push(...await linesOf(p, i + 1, x => say(`Reading ${part}: ${Math.round(x * 100)}%`))); if (!on()) return; }
      const o = readPrescription(lines); Object.assign(r, { patient: o.patient, doctor: o.doctor, date: o.date || today(), dated: !!o.date, missed: o.missed, mixed: o.mixed, fits: nameFits(o.patient, A.person().card.name), stage: 'review' });
      r.items = o.items.map(i => { const w = [...i.warn, ...listed(i)]; return { ...i, id: uuid(), warn: w, on: !w.length }; });
    } catch (e) { if (!on()) return; console.warn('prescription', e.message); A.dropRx(); if (e.message) toast(e.message, true); }
    stopReader(); A.render();
  }
  const listed = i => { const m = A.recs('medicine').find(m => (isCurrent(m) || m.start === R().date) && plain(i.brand) && [m.brand, m.generic].some(n => plain(n) === plain(i.brand))); return !m ? [] : [plain(m.strength) === plain(i.strength) || !i.strength || !m.strength ? 'Already in the list' : `Already in the list as ${title(m)}. If the dose changed, open that one and use “Change dose”`]; };
  A.on('rxfile', (v, el) => { const f = [...el.files]; el.value = ''; open(f); });

  // ---------------------------------------------------------------- the list, beside the page
  const entry = (i, r) => { const start = i.start || r.date; return { brand: i.brand, generic: i.generic || '', form: i.form, strength: i.strength || '', freq: i.freq, food: i.food || '', times: i.times, start, end: i.end ?? courseEnd(start, i.days), doctor: i.doctor ?? r.doctor, reason: i.reason || '', route: i.route || '', qty: i.qty || '', bought: i.bought || '', notes: i.notes || '' }; };
  const pageBox = r => {
    A.after(async () => {
      const b = $('#rxpg'), n = r.page, hit = r.items.find(i => i.id === r.look); if (!b) return;
      try {
        const src = await draw(r.pages[n - 1]); if ($('#rxpg') !== b || r.page !== n) return; const c = document.createElement('canvas'), g = c.getContext('2d'); c.width = src.width; c.height = src.height; g.drawImage(src, 0, 0); c.setAttribute('role', 'img'); c.setAttribute('aria-label', `Page ${n} of the prescription`);
        if (hit?.box && hit.page === n) { const [x, y, X, Y] = hit.box, m = 12; g.fillStyle = 'rgba(227,180,80,.25)'; g.strokeStyle = '#B45309'; g.lineWidth = 5; const q = [x * c.width - m, y * c.height - m, (X - x) * c.width + 2 * m, (Y - y) * c.height + 2 * m]; g.fillRect(...q); g.strokeRect(...q); }
        b.replaceChildren(c); if (hit?.box && hit.page === n) b.scrollTop = hit.box[1] * c.clientHeight - b.clientHeight / 3; if (r.jump) { r.jump = false; b.closest('.page').scrollIntoView({ block: 'nearest' }); }
      } catch (e) { console.warn('page', e.message); }
    });
    return html`${r.pages.length > 1 ? html`<div class="pgn"><button class="ib" data-a="rxpage" data-v="-1" aria-label="Previous page" ${r.page > 1 ? '' : html`disabled`}>${icon('back', 18)}</button><span>Page ${r.page} of ${r.pages.length}</span><button class="ib" data-a="rxpage" data-v="1" aria-label="Next page" ${r.page < r.pages.length ? '' : html`disabled`}>${icon('next', 18)}</button></div>` : ''}<div id="rxpg" class="pgv ${r.zoom ? 'zoom' : ''}"></div><button class="lnk" data-a="rxzoom">${r.zoom ? 'Fit to width' : 'Zoom in'}</button>`;
  };
  A.on('rxpage', v => { const r = R(); r.page += Number(v); r.look = null; A.render(); }); A.on('rxzoom', () => { R().zoom = !R().zoom; A.render(); });
  A.on('rxsee', id => { const r = R(), i = r.items.find(x => x.id === id); r.look = id; r.page = i.page; r.jump = true; A.render(); });

  A.screen('prescription', () => {
    let r = R(); if (r && r.pid !== A.pid) { A.dropRx(); r = null; } const back = html`<button class="lnk back" data-a="go" data-v="medicines">${icon('back', 18)} Medicines</button>`;
    if (!A.flag('medicines')) return html`<h1>Scan a prescription</h1><p>This part of Wellthy is switched off.</p>`; if (!A.can('medicines')) return html`${back}<h1>Scan a prescription</h1><section class="card empty"><p>You can view this record, but not add medicines to it.</p></section>`;
    if (!r) return html`${back}<h1>Scan a prescription</h1><section class="card"><p>For <b>${A.person().card.name}</b>. ${A.S.people.length > 1 ? html`<button class="lnk" data-a="people">Change person</button>` : ''}</p><label class="drop">${icon('report', 30)}<b>Choose photos or a PDF</b><small>PDF, JPG or PNG. Up to ${MAX_PAGES} pages</small><input type="file" class="vh" multiple accept="application/pdf,image/jpeg,image/png,image/webp" data-c="rxfile"></label><p class="calm">${icon('lock', 18)} The prescription is read on this device. It is not uploaded or kept.</p></section>
      <p class="mut">Works with printed prescriptions in English. Handwriting cannot be read yet. For a photo, lay the page flat in good light and fill the frame. The first photo takes longer, because Wellthy downloads its reader (about 7 MB).</p>`;
    if (r.stage === 'busy') return html`<h1>Reading the prescription</h1><section class="card empty"><span class="spin" aria-hidden="true"></span><p role="status" id="rxbusy">${r.busy || 'Opening it…'}</p><button class="btn ghost" data-a="go" data-v="medicines">Cancel</button></section>`;
    const p = A.person(), n = r.items.filter(i => i.on).length, off = r.items.length - n;
    return html`${back}<h1>${r.items.length ? `${plural(r.items.length, 'medicine')} found` : 'No medicines could be read'}</h1>
      ${r.fits === false ? html`<div class="note bad" role="alert"><b>Is this ${p.card.name}'s prescription?</b><p>It says “${r.patient}”. Nothing has been saved.</p><label class="ck"><input type="checkbox" data-c="rxown" ${r.own ? html`checked` : ''}><span>Yes, it is for ${p.card.name}</span></label></div>` : ''}
      <div class="split"><div>${r.items.length ? html`<p>For <b>${p.card.name}</b>. Compare each one with the page, then add them. Ticked ones are added.</p>${r.mixed ? html`<div class="note warn">These pages have different dates. If they are separate prescriptions, <button class="lnk" data-a="rxagain">scan them one at a time</button>, because every course here starts from the date below.</div>` : ''}${r.missed ? html`<div class="note warn">A part that looks like another medicine could not be read. Please check that none is missing.</div>` : ''}` : html`<section class="card"><p>It may be handwritten, blurred or not in English. Handwriting cannot be read yet. You can add the medicines yourself while you look at the page.</p><button class="btn" data-a="rxedit" data-v="">${icon('add')} Add a medicine</button> <button class="btn ghost" data-a="rxagain">Try another photo</button></section>`}
        ${r.items.length ? html`<section class="card"><div class="two">${field('Doctor', html`<input value="${r.doctor}" data-c="rxset" data-v="doctor" autocomplete="off">`)}${field('Prescription date', html`<input type="date" value="${r.date}" max="${today()}" data-c="rxset" data-v="date">`, r.dated ? 'Courses start from this date' : 'No date was read, so this is today. Courses start from it')}</div></section>
        <section class="card"><ul class="list rev rx">${r.items.map(i => { const m = entry(i, r), over = m.end && m.end < today(); return html`<li class="${i.warn.length ? 'low' : ''}"><label class="ck"><input type="checkbox" data-c="rxtick" data-v="${i.id}" ${i.on ? html`checked` : ''} aria-label="Add ${title(m)}"></label><div class="sp"><b>${title(m)}</b><small>${[m.form, scheduleText(m) || 'No timing', m.food].filter(Boolean).join(' · ')}</small><small>${m.end ? `${nice(m.start)} to ${nice(m.end)}${over ? '. This course has ended, so it goes under Past' : ''}` : `From ${nice(m.start)}, no end date`}</small>${i.warn.length ? html`<small class="w">${i.warn.join('. ')}</small>` : ''}<div class="row wrap">${i.page ? html`<button class="lnk" data-a="rxsee" data-v="${i.id}">${icon('eye', 16)} ${r.pages.length > 1 ? `See on page ${i.page}` : 'See on the page'}</button>` : ''}<button class="lnk" data-a="rxedit" data-v="${i.id}">${icon('edit', 16)} Edit</button></div></div></li>`; })}</ul><button class="lnk" data-a="rxedit" data-v="">${icon('add', 16)} Add one that was missed</button></section>
        <p class="mut">Clock times are filled in from the prescription's morning, noon and night: ${'8:00, 14:00 and 20:00'}. Use Edit to change them.</p>
        <div class="bar"><small class="sp">${off ? `${plural(off, 'medicine')} not ticked. ` : ''}Keep the prescription itself. Wellthy does not store it.</small><button class="btn" data-a="rxsave" ${n ? '' : html`disabled`}>Add ${n ? plural(n, 'medicine') : ''}</button></div>` : ''}</div>
      <section class="card page">${pageBox(r)}</section></div>`;
  });
  A.on('rxagain', () => { A.dropRx(); A.render(); }); A.on('rxown', (v, el) => { R().own = el.checked; });
  A.on('rxtick', (id, el) => { R().items.find(i => i.id === id).on = el.checked; A.render(); });
  A.on('rxset', (v, el) => { const r = R(); if (v === 'date' && (!isDate(el.value) || el.value > today())) { toast('Enter a date that is not in the future', true); return A.render(); } r[v] = el.value.trim(); if (v === 'date') r.dated = true; A.render(); });
  A.on('rxedit', async id => {
    const r = R(), i = r.items.find(x => x.id === id) || { id: uuid(), brand: '', form: 'Tablet', freq: 'daily', times: [], warn: [] }, m = entry(i, r);
    await A.editMed({ ...m, line: i.line, times: m.times.length ? m.times : [{ t: '', dose: '' }], ...(i.s ? { s: i.s } : {}) }, v => { if (R() !== r) return; Object.assign(i, v, { on: true, warn: [] }); if (!r.items.includes(i)) r.items.push(i); }); if (R() === r) A.render();
  });
  A.on('rxsave', async () => {
    const r = R(), l = r.items.filter(i => i.on); if (r.fits === false && !r.own) { toast(`First confirm that this prescription is for ${A.person().card.name}`, true); return $('[data-c=rxown]')?.focus(); } if (r.saving) return; r.saving = true;
    const by = A.by(), created = new Date().toISOString(), out = l.map(i => { const m = entry(i, r); return { ...m, since: m.start, type: 'medicine', v: 1, id: uuid(), p: r.pid, s: i.s || 'medicines', by, created, source: i.line ? 'prescription' : 'manual' }; });
    if (!await A.run(async () => { await A.S.save(out); return true; })) { r.saving = false; return; } A.dropRx(); toast(`${plural(out.length, 'medicine')} added`); A.go('medicines');
  });
}
