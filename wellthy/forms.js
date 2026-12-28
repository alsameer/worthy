// Adding and changing entries. One form engine, one description per kind of entry.
import { html, icon, dialog, field, input, select, area, check, checks, ask, toast } from './ui.js';
import { TESTS, TEST, VACCINES, matchTest, unitsFor, unitLabel } from './catalog.js';
import { today, isDate, nice, makeResult, checkResult, edited, seriesName, latestBySeries } from './health.js';
import { uuid } from './store.js';

const SEV = [['', 'Not set'], 'Mild', 'Moderate', 'Severe'];
const day = (n, v, o = {}) => input(n, v, { type: 'date', ...o });
export const KINDS = {
  condition: { title: 'Condition', s: 'core', name: r => r.name, body: (r, A) => html`${field('Condition', input('name', r.name, { required: true, focus: true, list: ['Type 2 diabetes', 'High blood pressure', 'High cholesterol', 'Asthma', 'Hypothyroidism', 'Heart disease', 'Kidney disease', 'Migraine', 'Arthritis', 'PCOS', 'Anaemia'] }))}
    <div class="two">${field('Date found', day('date', r.date, { max: today() }))}${field('Status', select('status', r.status || 'Active', ['Active', 'Controlled', 'Resolved']))}</div><div class="two">${field('Severity', select('severity', r.severity, SEV))}${field('Doctor', input('doctor', r.doctor))}</div>${field('Notes', area('notes', r.notes))}
    ${links(r, A)}` },
  allergy: { title: 'Allergy', s: 'core', name: r => r.name, body: r => html`${field('Allergic to', input('name', r.name, { required: true, focus: true, list: ['None known', 'Penicillin', 'Sulfa medicines', 'Aspirin', 'Ibuprofen', 'Peanuts', 'Milk', 'Eggs', 'Shellfish', 'Dust', 'Pollen', 'Latex', 'Bee stings'] }), 'If there are none, write “None known”. That is useful to a doctor too.')}<div class="two">${field('Reaction', input('reaction', r.reaction, { ph: 'e.g. rash, swelling' }))}${field('Severity', select('severity', r.severity, SEV))}</div>${field('Notes', area('notes', r.notes, '', 2))}` },
  event: { title: 'Past event', s: 'core', name: r => r.name, body: r => html`${field('Type', select('kind', r.kind, ['Surgery', 'Hospital stay', 'Injury', 'Pregnancy', 'Family history', 'Other']))}${field('What happened', input('name', r.name, { required: true, focus: true, ph: 'e.g. Appendix removed, or Father: heart attack at 60' }))}<div class="two">${field('Date', day('date', r.date, { max: today() }))}${field('Hospital or doctor', input('place', r.place))}</div>${field('Notes', area('notes', r.notes))}` },
  vaccination: { title: 'Vaccination', s: 'core', name: r => r.name, body: r => html`${field('Vaccine', input('name', r.name, { required: true, focus: true, list: VACCINES }))}<div class="two">${field('Date given', day('date', r.date || today(), { max: today(), required: true }))}${field('Dose', input('dose', r.dose, { ph: 'e.g. 2nd, booster' }))}</div><div class="two">${field('Next dose due', day('next', r.next))}${field('Batch number', input('batch', r.batch))}</div>${field('Given at', input('place', r.place))}` },
  note: { title: 'Note', s: 'core', name: r => r.title || nice(r.date), body: r => html`${field('Title', input('title', r.title, { focus: true }))}${field('Date', day('date', r.date || today()))}${field('Note', area('text', r.text, '', 6))}` },
  reading: { title: 'Home reading', s: 'lifestyle', name: r => READ[r.kind]?.[0], body: r => html`${field('Reading', html`<select name="kind" data-c="readkind">${Object.entries(READ).map(([k, [l]]) => html`<option value="${k}" ${r.kind === k ? html`selected` : ''}>${l}</option>`)}</select>`)}<div id="rdval">${readFields(r)}</div><div class="two">${field('Date', day('date', r.date || today(), { max: today(), required: true }))}${field('Time', input('time', r.time ?? new Date().toTimeString().slice(0, 5), { type: 'time' }))}</div>${field('Notes', input('notes', r.notes))}` },
  appointment: { title: 'Appointment', s: 'core', name: r => r.who, body: r => html`${field('With', input('who', r.who, { required: true, focus: true, ph: 'Doctor, clinic or lab' }))}<div class="two">${field('Date', day('date', r.date, { required: true }))}${field('Time', input('time', r.time, { type: 'time' }))}</div>${field('Where', input('where', r.where))}${field('Reason', input('reason', r.reason))}${field('Questions to ask', area('questions', r.questions, 'One on each line', 4))}` },
  schedule: { title: 'Repeat test', s: 'labs', name: r => r.name, body: r => html`${field('Test', input('name', r.name, { required: true, focus: true, list: TESTS.map(t => t.name).concat('Blood pressure check', 'Eye check', 'Dental check', 'Mammogram', 'Cervical screening', 'ECG') }))}<fieldset class="inl"><legend>Repeat every</legend>${input('every', r.every || 3, { mode: 'numeric' })}${select('unit', r.unit || 'months', ['days', 'weeks', 'months', 'years'])}</fieldset>
    <div class="two">${field('Last done', day('last', r.last, { max: today() }), 'Saved results count too')}${field('Or first due on', day('next', r.next))}</div>${field('Advised by', input('doctor', r.doctor, { ph: 'Doctor, or your own choice' }))}` },
  target: { title: 'Own target', s: 'labs', name: r => r.name, body: r => html`<p>For ${r.name}, in ${r.unit || 'the unit shown on the chart'}. Wellthy never suggests a target. Use the one your doctor gave you.</p><div class="two">${field('From', input('lo', r.lo, { mode: 'decimal', focus: true }))}${field('To', input('hi', r.hi, { mode: 'decimal' }))}</div>${field('Doctor\'s note', input('note', r.note))}` },
  result: { title: 'Test result', s: 'labs', name: r => seriesName(r), body: r => html`${field('Test', input('name', r.name, { required: true, focus: !r.name, list: TESTS.map(t => t.name) }), 'Not in the list? Type any name.')}<div class="two">${field('Value', input('value', r.value, { required: true, focus: !!r.name, ph: 'e.g. 7.2, <0.5 or Negative' }))}${field('Unit', html`<input name="unit" value="${r.unit || ''}" list="dl-unit" autocomplete="off"><datalist id="dl-unit">${unitsFor(r.test || matchTest(r.name)).map(u => html`<option value="${u}">`)}</datalist>`)}</div>
    <div class="two">${field('Lab\'s range', input('rangeText', r.rangeText, { ph: 'e.g. 4.0 - 5.6' }), 'As printed on the report')}${field('Date', day('date', r.date || today(), { max: today(), required: true }))}</div><div class="two">${field('Lab', input('lab', r.lab))}${field('This date is the', select('dateKind', r.dateKind || 'sample', [['sample', 'Sample date'], ['report', 'Report date']]))}</div>
    ${r.rev ? field('Why are you changing it?', input('_reason', '', { ph: 'e.g. typing mistake' }), 'The earlier value is kept with this reason') : ''}` },
  scan: { title: 'Scan or heart report', s: 'labs', name: r => [r.study, r.part].filter(Boolean).join(', '), body: r => html`<div class="two">${field('Type', input('study', r.study, { required: true, focus: true, list: ['X-ray', 'Ultrasound', 'CT scan', 'MRI', 'ECG', 'Echo', 'Mammogram', 'DEXA', 'Endoscopy'] }))}${field('Body part', input('part', r.part))}</div><div class="two">${field('Date', day('date', r.date || today(), { max: today(), required: true }))}${field('Lab or hospital', input('lab', r.lab))}</div>${field('Written impression', area('impression', r.impression, 'Copy the conclusion printed on the report', 5), 'Wellthy keeps the words, not the images')}` },
};
export const READ = { weight: ['Weight', 'kg'], height: ['Height', 'cm'], bp: ['Blood pressure', 'mmHg'], glucose: ['Glucose', 'mg/dL'], pulse: ['Heart rate', 'per minute'], temp: ['Temperature', '°F'], spo2: ['Oxygen level', '%'] };
const CTX = { glucose: ['Fasting', 'Before food', 'After food', 'Bedtime', 'Random'], bp: ['Resting', 'After activity', 'Left arm', 'Right arm'], pulse: ['Resting', 'After activity'] };
const readFields = r => { const k = r.kind || 'weight', u = k === 'glucose' ? ['mg/dL', 'mmol/L'] : k === 'weight' ? ['kg', 'lb'] : k === 'temp' ? ['°F', '°C'] : null;
  return html`<div class="two">${k === 'bp' ? html`${field('Upper', input('value', r.value, { mode: 'numeric', required: true }))}${field('Lower', input('value2', r.value2, { mode: 'numeric', required: true }))}` : html`${field('Value', input('value', r.value, { mode: 'decimal', required: true }))}${u ? field('Unit', select('unit', r.unit, u)) : field('Unit', html`<input value="${READ[k][1]}" disabled>`)}`}</div>${CTX[k] ? field('When', select('context', r.context, [['', 'Not set'], ...CTX[k]])) : ''}`; };
function links(r, A) {
  const m = A.recs('medicine').map(x => ['m:' + x.id, [x.brand || x.generic, x.strength].filter(Boolean).join(' ')]), t = [...latestBySeries(A.recs('result')).entries()].map(([k, x]) => ['t:' + k, seriesName(x)]);
  return m.length + t.length ? html`<details><summary>Linked medicines and tests</summary>${checks('links', [...m, ...t], r.links || [])}</details>` : '';
}
const SENSITIVE_OK = new Set(['condition', 'event', 'result', 'note', 'appointment', 'scan', 'vaccination', 'medicine', 'reading']);
export const sensitiveBox = (A, type, r) => A.has('sensitive') && SENSITIVE_OK.has(type) ? check('_sens', 'Keep in the sensitive section', r.s === 'sensitive', 'For mental, sexual or reproductive health, or anything private. Never shared unless you choose it by name.') : '';

const CLEAN = {
  result(v, r, A) {
    const same = v.rangeText === (r.rangeText || '') && v.name === r.name, o = makeResult({ ...r, ...v, test: v.name === r.name ? r.test : '', ...(same ? {} : { lo: null, hi: null, flag: '' }), source: r.source || 'manual', unit: v.unit ? unitLabel(v.unit) || v.unit : '' });
    if (r.rev && v.value !== r.value) { o.flag = ''; if (r.source !== 'manual') o.corrected = true; } o.name = v.name; return o;
  },
  reading(v) { const n = Number(v.value), n2 = Number(v.value2); if (!(n > 0) || (v.kind === 'bp' && !(n2 > 0))) throw new Error('Please enter a number.'); if (v.kind === 'bp' && n2 >= n) throw new Error('The upper number should be larger than the lower one.'); return { ...v, unit: v.unit || READ[v.kind][1] }; },
  schedule(v, r, A) { const n = Number(v.every); if (!(n > 0) || n > 1000 || n % 1) throw new Error('Enter how often as a whole number.'); const test = matchTest(v.name) || ''; if (!v.last && !v.next && !A.recs('result').some(x => x.test === test && test)) throw new Error('Enter when it was last done, or when it is first due.'); return { ...r, ...v, every: n, test, name: TEST[test]?.name || v.name, from: r.from || today() }; },
  target(v, r) { const g = x => x === '' ? null : Number(x), lo = g(v.lo), hi = g(v.hi); if ((lo == null && hi == null) || Number.isNaN(lo) || Number.isNaN(hi) || (lo != null && hi != null && lo > hi)) throw new Error('Enter a lower limit, an upper limit, or both.'); return { ...r, ...v, lo, hi }; },
};

export default function (A) {
  // Opens the form, checks, saves. `pre` fills in fields that differ from what is saved. Returns the saved entry, or undefined if cancelled.
  A.edit = async (type, rec = {}, pre = {}) => {
    const K = KINDS[type], isNew = !rec.rev, p = rec.p || A.pid; if (!A.can(rec.s || K.s, p)) return toast('You can view this record but not change it', true); let saved;
    await dialog({
      title: (isNew ? 'Add: ' : 'Change: ') + K.title.toLowerCase(), ok: 'Save', body: html`${A.S.people.length > 1 ? html`<p class="for">For <b>${A.person(p).card.name}</b></p>` : ''}${K.body({ ...rec, ...pre }, A)}${sensitiveBox(A, type, rec)}`,
      extra: isNew ? '' : html`<button type="button" class="btn ghost bad" data-a="del" data-v="${rec.id}">Delete</button>`,
      submit: async (v, f) => {
        const sens = v._sens, reason = v._reason; delete v._sens; delete v._reason; for (const k of ['date', 'next', 'last']) if (v[k] && !isDate(v[k])) throw new Error('Please check the date.');
        const s = sens ? 'sensitive' : rec.s && rec.s !== 'sensitive' ? rec.s : K.s; const clean = K.clean || CLEAN[type], more = isNew ? K.more?.(v) || [] : []; let o = clean ? clean({ ...v }, rec, A) : { ...rec, ...v }; o = { ...rec, ...o, type, v: 1, p };
        if (type === 'result') { const w = checkResult(o, A.recs('result', p)); if (w.length && f.dataset.ok !== w.join()) { f.dataset.ok = w.join(); throw new Error(w.join('. ') + '. Press Save again if this is right.'); } }
        if (isNew) { saved = { ...o, id: uuid(), s, by: A.by(), created: new Date().toISOString() }; await A.S.save([saved, ...more.map(x => ({ v: 1, ...x, id: uuid(), p, by: A.by(), created: saved.created }))]); }
        else { const e = edited(rec, o, reason, A.by()); if (s !== rec.s) saved = await A.S.move(e, s); else if (e !== rec) { await A.S.save(e); saved = e; } }
        toast('Saved');
      },
    });
    if (saved && type === 'result') await A.offerDone([saved]); if (saved) await K.saved?.(saved, A); return saved;
  };
  A.on('edit', id => { const r = A.S.recs.get(id); if (r) r.type === 'medicine' ? A.go('medicines/' + id) : A.edit(r.type, r); });
  A.on('new', (v, el) => A.edit(v, el.dataset.name ? { name: el.dataset.name } : {}));
  A.on('readkind', (v, el) => { document.querySelector('#rdval').innerHTML = readFields({ kind: el.value }); });
  A.on('del', async id => { const r = A.S.recs.get(id); if (r && await ask('Delete this?', `“${KINDS[r.type]?.name(r) || r.brand || r.generic || 'This entry'}” will be erased, with its history. This cannot be undone.`, 'Delete', true)) { await A.run(() => A.S.remove(r), 'Deleted'); if (/^#\/(medicines|report|dental\/aligner)\//.test(location.hash)) history.back(); } });
  // A saved result that matches a repeat test offers to mark it done (SCH-06)
  A.offerDone = async results => {
    for (const s of A.recs('schedule')) { const m = s.test && !s.off && results.filter(r => r.test === s.test && r.p === s.p).sort((a, b) => a.date < b.date ? 1 : -1)[0]; if (!m || (s.done || []).some(d => d.date === m.date)) continue;
      if (await ask('Mark the test as done?', `You have a repeat test for ${s.name}. Mark it done on ${nice(m.date)} and set the next date?`, 'Mark as done')) await A.run(() => A.S.save({ ...s, done: [...(s.done || []), { date: m.date, by: A.by() }] }), 'Next date set'); }
  };
  A.addSheet = () => {
    if (!A.pid) return A.go('home'); const p = A.person(); if (!p.canEdit) return toast('You can view this record but not add to it', true);
    const it = [A.flag('reports') && A.has('labs') && ['report', 'Add a report', 'Read values from a PDF or photo', 'report'], A.has('labs') && ['new:result', 'Test result', 'Type one in', 'test'], A.has('lifestyle') && ['new:reading', 'Home reading', 'Weight, blood pressure, glucose', 'reading'], A.flag('medicines') && A.has('medicines') && ['medicine', 'Medicine', 'With dose and times', 'medicines'], A.flag('medicines') && A.has('medicines') && ['prescription', 'Prescription', 'Read medicines from a PDF or photo', 'report'],
      A.has('core') && ['new:condition', 'Condition', '', 'condition'], A.has('core') && ['new:allergy', 'Allergy', '', 'allergy'], A.has('core') && ['new:dental', 'Dental treatment', 'Filling, cleaning, root canal', 'tooth'], A.has('core') && ['new:vaccination', 'Vaccination', '', 'vaccine'], A.has('core') && ['new:event', 'Past event', 'Surgery, hospital stay, family history', 'event'], A.has('labs') && ['new:scan', 'Scan or heart report', 'X-ray, ultrasound, ECG', 'summary'], A.flag('plan') && A.has('core') && ['new:appointment', 'Appointment', '', 'plan'], A.flag('plan') && A.has('labs') && ['new:schedule', 'Repeat test', 'Get reminded', 'bell'], A.has('core') && ['new:note', 'Note', '', 'edit']].filter(Boolean);
    dialog({ title: `Add for ${p.card.name}`, cancel: null, body: html`<div class="tiles">${it.map(([a, t, s, i]) => html`<button type="button" class="tile" data-a="pick" data-v="${a}">${icon(i)}<span><b>${t}</b><small>${s}</small></span></button>`)}</div>` });
  };
  A.on('pick', v => { document.querySelector('#dlg').close(); const [a, k] = v.split(':'); if (a === 'new') A.edit(k); else if (a === 'report' || a === 'prescription') A.go(a); else A.editMed({}); });

  A.on('conflict', async () => {
    const c = A.S.conflicts[0]; if (!c) return; const K = KINDS[c.mine.type], keys = [...new Set([...Object.keys(c.mine), ...Object.keys(c.theirs || {})])].filter(k => !['id', 'p', 's', 'rev', 'at', 'hist', 'v', 'type'].includes(k) && JSON.stringify(c.mine[k]) !== JSON.stringify(c.theirs?.[k])), show = v => typeof v === 'object' && v ? JSON.stringify(v) : v || '(empty)'; let pick;
    await dialog({ title: 'Changed in two places', wide: true, cancel: 'Decide later', body: html`<p>${K?.title || 'Medicine'}: <b>${K?.name(c.mine) || c.mine.brand || ''}</b>. ${c.theirs ? 'Pick the one to keep, or keep both.' : 'It was deleted on another device while you were changing it.'}</p>${c.theirs ? html`<div class="tw"><table><thead><tr><th></th><th>Yours</th><th>Other device</th></tr></thead><tbody>${keys.map(k => html`<tr><th>${k}</th><td>${show(c.mine[k])}</td><td>${show(c.theirs[k])}</td></tr>`)}</tbody></table></div>` : ''}<div class="stack">${(c.theirs ? [['mine', 'Keep mine'], ['theirs', 'Keep the other one'], ['both', 'Keep both']] : [['mine', 'Keep my version'], ['theirs', 'Leave it deleted']]).map(([k, l]) => html`<button type="button" class="btn ghost" data-settle="${k}">${l}</button>`)}</div>`, ready: d => d.querySelectorAll('[data-settle]').forEach(b => { b.onclick = () => { pick = b.dataset.settle; d.close(); }; }) });
    if (pick) await A.run(() => A.S.settle(c, pick), 'Settled');
  });
}
