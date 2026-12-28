// Records: results, one test over time, history, allergies, vaccinations, home readings and saved reports.
import { html, icon, flagChip, plural } from './ui.js';
import { GROUPS, TEST } from './catalog.js';
import { latestBySeries, series, change, nice, flagOf, seriesKey, seriesName, rangeText, today } from './health.js';
import { chartBox, drawChart } from './chart.js';
import { KINDS, READ } from './forms.js';
import { tellBox } from './report-ui.js';

const TABS = [['results', 'Results', 'labs'], ['history', 'History', 'core'], ['allergies', 'Allergies', 'core'], ['dental', 'Dental', 'core'], ['vaccinations', 'Vaccinations', 'core'], ['readings', 'Home readings', 'lifestyle'], ['reports', 'Reports', 'labs'], ['notes', 'Notes', 'core']];
const lock = r => r.s === 'sensitive' ? html`<span class="chip lockc">${icon('lock', 12)} Sensitive</span>` : '';
const row = (r, A, sub, right) => html`<li><button class="rowb" data-a="${A.can(r.s) ? 'edit' : 'noop'}" data-v="${r.id}"><span class="sp"><b>${KINDS[r.type].name(r)}</b><small>${sub}</small></span>${lock(r)}${right || ''}${A.can(r.s) ? icon('next', 18) : ''}</button></li>`;
const empty = (A, text, kind, label) => html`<section class="card empty"><p>${text}</p>${A.can() ? html`<button class="btn" data-a="new" data-v="${kind}">${icon('add')} ${label}</button>` : ''}</section>`;
const newer = (a, b) => (a.date || '') < (b.date || '') ? 1 : -1;
export const readText = r => r.kind === 'bp' ? `${r.value}/${r.value2} ${r.unit}` : `${r.value} ${r.unit}`;

export default function (A) {
  A.on('noop', () => { });
  const any = s => A.has(s) || A.has('sensitive');
  A.screen('records', tab => {
    const tabs = TABS.filter(t => any(t[2])), cur = tabs.find(t => t[0] === tab) || tabs[0]; if (!cur) return html`<h1>Records</h1><section class="card empty"><p>No records sections are shared with you.</p></section>`;
    return html`<h1>Records</h1><div class="seg" role="tablist" aria-label="Record sections">${tabs.map(([k, l]) => html`<button role="tab" aria-selected="${k === cur[0]}" class="${k === cur[0] ? 'on' : ''}" data-a="go" data-v="records/${k}">${l}</button>`)}</div>${VIEW[cur[0]]()}`;
  });
  const VIEW = {
    results() {
      const all = A.recs('result'); if (!all.length) return html`<section class="card empty"><p>No results yet.</p>${A.can('labs') ? html`<div class="stack">${A.flag('reports') ? html`<button class="btn" data-a="go" data-v="report">${icon('report')} Add a report</button>` : ''}<button class="btn ghost" data-a="new" data-v="result">Type in a result</button></div>` : ''}</section>`;
      const q = (A.state.q || '').toLowerCase(), latest = [...latestBySeries(all).entries()].filter(([, r]) => !q || (seriesName(r) + ' ' + r.name).toLowerCase().includes(q)), groups = [...GROUPS, 'Your own tests'].map(g => [g, latest.filter(([, r]) => (TEST[r.test]?.group || 'Your own tests') === g)]).filter(g => g[1].length);
      return html`<div class="row"><label class="search sp"><span class="vh">Find a test</span><input type="search" placeholder="Find a test" value="${A.state.q || ''}" data-c="q"></label>${A.can('labs') ? html`<button class="btn" data-a="new" data-v="result">${icon('add')} Add</button>` : ''}</div>
        ${groups.map(([g, l]) => html`<section class="card"><h2>${g}</h2><ul class="list">${l.sort((a, b) => seriesName(a[1]) < seriesName(b[1]) ? -1 : 1).map(([k, r]) => { const n = all.filter(x => seriesKey(x) === k).length; return html`<li><button class="rowb" data-a="go" data-v="test/${encodeURIComponent(k)}"><span class="sp"><b>${seriesName(r)}</b><small>${nice(r.date)} · ${plural(n, 'value')}</small></span>${lock(r)}${flagChip(flagOf(r))}<span class="num"><b>${r.value}</b> <small>${r.unit}</small></span>${icon('next', 18)}</button></li>`; })}</ul></section>`)}${groups.length ? '' : html`<p class="mut">No test matches “${A.state.q}”.</p>`}`;
    },
    history() {
      const c = A.recs('condition').sort(newer), e = A.recs('event').sort(newer), fam = e.filter(x => x.kind === 'Family history'), past = e.filter(x => x.kind !== 'Family history');
      if (!c.length && !e.length) return html`${empty(A, 'Conditions, surgeries, hospital stays and family history go here.', 'condition', 'Add a condition')}${A.can('core') ? html`<button class="btn ghost" data-a="new" data-v="event">Add a past event</button>` : ''}`;
      const linkNames = r => (r.links || []).map(l => l.startsWith('t:') ? series(A.recs('result'), l.slice(2)).name : (m => m && (m.brand || m.generic))(A.S.recs.get(l.slice(2)))).filter(Boolean);
      return html`${A.can('core') ? html`<div class="row wrap"><button class="btn" data-a="new" data-v="condition">${icon('add')} Condition</button><button class="btn ghost" data-a="new" data-v="event">${icon('add')} Past event</button></div>` : ''}
        ${c.length ? html`<section class="card"><h2>Conditions</h2><ul class="list">${c.map(r => row(r, A, [r.status, r.severity, r.date && 'since ' + nice(r.date), r.doctor, linkNames(r).length && 'linked: ' + linkNames(r).join(', ')].filter(Boolean).join(' · ')))}</ul></section>` : ''}
        ${past.length ? html`<section class="card"><h2>Past events</h2><ul class="list">${past.map(r => row(r, A, [r.kind, nice(r.date), r.place].filter(Boolean).join(' · ')))}</ul></section>` : ''}${fam.length ? html`<section class="card"><h2>Family history</h2><ul class="list">${fam.map(r => row(r, A, r.notes || ''))}</ul></section>` : ''}`;
    },
    allergies() { const l = A.recs('allergy'); return l.length ? html`${A.can('core') ? html`<button class="btn" data-a="new" data-v="allergy">${icon('add')} Allergy</button>` : ''}<section class="card"><ul class="list">${l.map(r => row(r, A, [r.reaction, r.severity].filter(Boolean).join(' · '), r.severity === 'Severe' ? html`<span class="chip warn">Severe</span>` : ''))}</ul></section>` : empty(A, 'Record allergies here, or “None known”. Doctors ask for this first.', 'allergy', 'Add an allergy'); },
    vaccinations() { const l = A.recs('vaccination').sort(newer); return l.length ? html`${A.can('core') ? html`<button class="btn" data-a="new" data-v="vaccination">${icon('add')} Vaccination</button>` : ''}<section class="card"><ul class="list">${l.map(r => row(r, A, [nice(r.date), r.dose, r.place, r.batch && 'batch ' + r.batch].filter(Boolean).join(' · '), r.next && r.next >= today() ? html`<span class="chip">Next ${nice(r.next)}</span>` : ''))}</ul></section>` : empty(A, 'Keep vaccination dates for school, travel and boosters.', 'vaccination', 'Add a vaccination'); },
    readings() {
      const l = A.recs('reading').sort((a, b) => (a.date + a.time) < (b.date + b.time) ? 1 : -1); if (!l.length) return empty(A, 'Log weight, blood pressure, glucose and other readings you take at home.', 'reading', 'Add a reading');
      const kinds = Object.keys(READ).filter(k => l.some(r => r.kind === k));
      return html`${A.can('lifestyle') ? html`<button class="btn" data-a="new" data-v="reading">${icon('add')} Reading</button>` : ''}${kinds.map(k => { const s = readSeries(l, k); A.after(() => s.points.length > 1 && drawChart('c-' + k, s)); return html`<section class="card"><h2>${READ[k][0]}${k === 'bp' ? ' (upper)' : ''}</h2>${s.points.length > 1 ? chartBox('c-' + k, s) : ''}<details ${s.points.length > 1 ? '' : html`open`}><summary>All values</summary><ul class="list">${l.filter(r => r.kind === k).map(r => html`<li><button class="rowb" data-a="edit" data-v="${r.id}"><span class="sp"><b>${readText(r)}</b><small>${[nice(r.date), r.time, r.context, r.notes].filter(Boolean).join(' · ')}</small></span>${lock(r)}</button></li>`)}</ul></details></section>`; })}`;
    },
    reports() {
      const l = [...A.recs('report'), ...A.recs('scan')].sort(newer), d = A.recs('draft');
      return html`${A.can('labs') ? html`<div class="row wrap">${A.flag('reports') ? html`<button class="btn" data-a="go" data-v="report">${icon('report')} Add a report</button>` : ''}<button class="btn ghost" data-a="new" data-v="scan">Scan or heart report</button></div>` : ''}${d.length ? html`<section class="card"><h2>Still being reviewed</h2><ul class="list">${d.map(r => html`<li><button class="rowb" data-a="go" data-v="report/${r.id}"><span class="sp"><b>${r.lab || 'Report'}</b><small>${plural(r.items.length, 'value')} · kept until ${nice(r.until)}</small></span>${icon('next', 18)}</button></li>`)}</ul></section>` : ''}
        ${l.length ? html`<section class="card"><ul class="list">${l.map(r => r.type === 'scan' ? row(r, A, [nice(r.date), r.lab].filter(Boolean).join(' · ')) : html`<li><button class="rowb" data-a="go" data-v="saved/${r.id}"><span class="sp"><b>${r.lab || 'Lab report'}</b><small>${nice(r.date)} · ${plural(A.recs('result').filter(x => x.report === r.id).length, 'value')}</small></span>${icon('next', 18)}</button></li>`)}</ul></section>` : html`<section class="card empty"><p>Reports you review are listed here with their values. Wellthy does not keep the file, so keep your own copy.</p></section>`}`;
    },
    dental: () => A.dentalHome(),
    notes() { const l = A.recs('note').sort(newer); return l.length ? html`${A.can('core') ? html`<button class="btn" data-a="new" data-v="note">${icon('add')} Note</button>` : ''}<section class="card"><ul class="list">${l.map(r => row(r, A, (r.text || '').slice(0, 120)))}</ul></section>` : empty(A, 'Write down anything worth remembering, such as symptoms or advice.', 'note', 'Add a note'); },
  };
  A.on('q', (v, el) => { A.state.q = el.value; A.render(); });
  const readSeries = (l, k) => { const unit = l.find(r => r.kind === k).unit, points = l.filter(r => r.kind === k && r.unit === unit).reverse().map(r => ({ r, date: r.date, y: Number(r.value), op: '', lo: null, hi: null, flag: '' })); return { name: READ[k][0], unit, points }; };

  A.screen('test', key => {
    const all = A.recs('result'), s = series(all, key); if (!s.all.length) return html`<h1>Test</h1><section class="card empty"><p>There are no values for this test.</p></section>`;
    const t = TEST[key], c = change(s), last = s.all.at(-1), target = A.recs('target').find(x => x.key === key), ev = []; let n = 0;
    // things that happened between results. Shown as dates only: Wellthy does not say one caused the other
    s.points.forEach((p, i) => { const q = s.points[i - 1]; if (q && p.r.lab && q.r.lab && p.r.lab.toLowerCase() !== q.r.lab.toLowerCase()) ev.push({ date: p.date, text: `Lab changed from ${q.r.lab} to ${p.r.lab}` }); });
    if (s.points.length > 1) for (const m of A.recs('medicine')) { const nm = m.brand || m.generic, add = (d, x) => d && d >= s.points[0].date && d <= s.points.at(-1).date && ev.push({ date: d, text: x }); add(m.start, `${nm} started`); (m.courses || []).forEach((q, i) => add(m.courses[i + 1]?.from || m.since, `${nm} dose changed`)); if (m.stopped) add(m.stopped, `${nm} stopped`); }
    ev.sort((a, b) => a.date < b.date ? -1 : 1).forEach(e => { e.n = ++n; }); if (s.points.length) A.after(() => drawChart('trend', s, { target, events: ev }));
    const say = A.recs('explanation').filter(e => e.about === 'trend:' + key).sort((a, b) => a.date < b.date ? 1 : -1)[0];
    return html`<button class="lnk back" data-a="go" data-v="records/results">${icon('back', 18)} Results</button><div class="row wrap"><h1 class="sp">${s.name}</h1>${A.can('labs') ? html`<button class="btn" data-a="new" data-v="result" data-name="${s.name}">${icon('add')} Add a value</button>` : ''}</div>
      <section class="card"><div class="row"><span class="sp"><span class="big">${last.value}</span> <small>${last.unit}</small> ${flagChip(flagOf(last))}</span><small>${nice(last.date)}</small></div>${c ? html`<p class="mut">${c.diff === 0 ? 'No change' : `${c.diff > 0 ? 'Up' : 'Down'} ${Math.abs(c.diff)} ${s.unit}`} since ${nice(c.from.date)}${c.pct ? ` (${Math.abs(c.pct)}%)` : ''}</p>` : ''}
        ${s.points.length ? html`${chartBox('trend', s)}<p class="key"><span><i class="k1"></i>Value${s.unit ? ' in ' + s.unit : ''}</span>${s.points.some(p => p.lo != null || p.hi != null) ? html`<span><i class="k2"></i>The lab's own range</span>` : ''}${s.points.some(p => p.flag) ? html`<span><i class="k3"></i>Outside that range</span>` : ''}${target ? html`<span><i class="k4"></i>Own target</span>` : ''}</p>${ev.length ? html`<ol class="evl">${ev.map(e => html`<li value="${e.n}">${e.text}, ${nice(e.date)}</li>`)}</ol><p class="mut">These are dates only. They do not mean one thing caused another.</p>` : ''}` : ''}
        ${A.can('labs') && s.points.length ? html`<div class="row wrap"><button class="lnk" data-a="target" data-v="${key}">${target ? 'Change own target' : 'Set own target'}</button>${A.aiOn() && s.points.length > 1 ? html`<button class="lnk" data-a="tell" data-v="trend:${key}">${icon('spark', 16)} Describe in words</button>` : ''}</div>` : ''}</section>
      ${say ? tellBox(A, say) : ''}
      <section class="card"><h2>All values</h2><div class="tw"><table><thead><tr><th>Date</th><th>As printed</th>${s.points.some(p => p.converted) ? html`<th>In ${s.unit}</th>` : ''}<th>Lab's range</th><th>Lab</th><th><span class="vh">Change</span></th></tr></thead><tbody>${[...s.all].reverse().map(r => { const p = s.points.find(x => x.r === r); return html`<tr><td>${nice(r.date)}</td><td><b>${r.value}</b> ${r.unit} ${flagChip(flagOf(r))}</td>${s.points.some(x => x.converted) ? html`<td>${p ? p.op + p.y : 'Not converted'}</td>` : ''}<td>${rangeText(r) || 'None'}</td><td>${r.lab}${r.name !== s.name ? html`<small>as “${r.name}”</small>` : ''}</td><td class="act">${r.corrected || r.hist?.length ? html`<button class="lnk" data-a="hist" data-v="${r.id}">History</button>` : ''}${A.can(r.s) ? html`<button class="ib" data-a="edit" data-v="${r.id}" aria-label="Change the value of ${nice(r.date)}">${icon('edit', 18)}</button>` : ''}</td></tr>`; })}</tbody></table></div>
      ${t ? html`<p class="mut">Standard code: LOINC ${t.loinc}. ${s.points.some(p => p.converted) ? 'Values from different units are converted so they fit one chart. The printed value is always kept.' : ''}</p>` : ''}${s.other.length ? html`<p class="mut">${plural(s.other.length, 'value is', 'values are')} not on the chart, because ${s.other.length === 1 ? 'it is' : 'they are'} words or in a unit that cannot be converted.</p>` : ''}</section>`;
  });
  A.on('target', key => { const cur = A.recs('target').find(x => x.key === key), s = series(A.recs('result'), key); A.edit('target', cur || { key, name: s.name, unit: s.unit }); });
  A.on('hist', async id => {
    const r = A.S.recs.get(id), { dialog } = await import('./ui.js'), L = { value: 'Value', unit: 'Unit', name: 'Test', date: 'Date', rangeText: 'Range', lab: 'Lab' };
    dialog({ title: 'Earlier versions', cancel: 'Close', body: html`<p>Now: <b>${r.value} ${r.unit}</b>, ${nice(r.date)}. ${{ ai: 'Read by AI', device: 'Read on the device', manual: 'Typed in' }[r.source] || ''}, confirmed by ${r.by || 'you'}.</p><ul class="list">${r.readAs ? html`<li><span class="sp"><b>First read as ${r.readAs}</b><small>Corrected during review</small></span></li>` : ''}${[...(r.hist || [])].reverse().map(h => html`<li><span class="sp"><b>${Object.entries(h.prev).filter(([k]) => L[k]).map(([k, v]) => `${L[k]}: ${v || 'empty'}`).join(', ') || 'Small change'}</b><small>${nice(h.at.slice(0, 10))} · ${h.by}${h.reason ? ` · “${h.reason}”` : ''}</small></span></li>`)}</ul>` });
  });
}
