// Finds the medicines in the text of a prescription. Rules only: no screen, no network. It copies what is printed and never fills in
// a strength or a timing that is not there. Anything doubtful is marked, so that a person looks at it.
import { findDate, readReport } from './extract.js';
import { today, addDays, addMonths, isDate } from './health.js';

export const CLOCK = { morning: '08:00', noon: '14:00', evening: '18:00', night: '20:00', bed: '22:00' };
const FORMS = [['Tablet', 'tab(?:let)?s?'], ['Capsule', 'cap(?:sule)?s?'], ['Syrup', 'syp|syr(?:up)?|susp(?:ension)?|oral\\s+solution|liquid|linctus'], ['Injection', 'inj(?:ection)?s?|insulin'], ['Inhaler', 'inhalers?|rotacaps?|respules?|nasal\\s+spray|spray|neb(?:uli[sz]ation)?'],
  ['Drops', '(?:eye|ear|nasal|e/?d)\\s*/?\\s*drops?|drops?|e/d'], ['Cream', 'cream|oint(?:ment)?|gel|lotion|shampoo|soap|face\\s*wash'], ['Patch', 'patch(?:es)?'], ['Powder', 'powder|sachets?|granules']];
const FORM = FORMS.map(f => f[1]).join('|'), formOf = s => FORMS.find(([, r]) => new RegExp(`^(?:${r})$`, 'i').test(s.trim()))?.[0] || '';
const NUM = '(?:\\(?[\\dlI|]{1,2}\\s*[.):\\]]+\\s*|\\d{1,2}\\s+|[•*>-]\\s*)?', LEAD = new RegExp(`^(?:r\\s*x\\b[.:]?\\s*)?${NUM}(?:(${FORM})\\b[.:)]*|([tc])\\.)\\s*[-:]?\\s*`, 'i'), BULLET = new RegExp(`^(?:r\\s*x\\b[.:]?\\s*)?${NUM}`, 'i');
const END_FORM = new RegExp(`\\s*\\(?\\b(${FORM})\\b[.)]*$`, 'i');
// Headings and details that are not medicines. They also end the medicine above them.
const OTHER = /^\W*(?:dr\b|name\b|patient|pt\b|age\b|sex\b|gender|date\b|dob\b|address|ph(?:one)?\b|mob|tel\b|e-?mail|reg\b|regd|uhid|mrn|op\b|ip\b|id\b|bp\b|b\.p|pulse|pr\b|weight|wt\b|height|ht\b|temp|spo2|bmi|vitals?|diagnos|c\/o|k\/c\/o|h\/o|o\/e|chief|complain|symptom|allerg|history|known\b|advice|adv\b|advised|investigation|tests?\b|labs?\b|follow|f\/u|review|next\s+visit|revisit|signature|sign\b|clinic|hospital|timings?\s*:?\s*\d{1,2}(?::\d\d)?\s*(?:am|pm)|mon\b|sunday|consult|charts?\b|page\b|powered|note\s*:|this\s+(?:is|prescription)|not\s+valid|substitut|diet\b|drink|avoid|exercise)/i;
const HEAD = /^\W*(?:r\s*x|medicines?(?:\s+name)?|medications?|drugs?(?:\s+name)?|prescription|s\.?\s*no\.?|sr\.?\s*no|#)\b[^\d]*$/i, SAYS = /^\W*(?:take|to be taken|apply|use|instil+|inhale|give|timings?|dos(?:e|age)|freq(?:uency)?|duration|composition|contains|instructions?|remarks?|notes?|for)\b[\s:-]*/i;
const STRENGTH = /(?<![\d.\-])\d[\d,]*(?:\.\d+)?(?:\s*(?:mg|mcg|µg|ug|g|gm)?\s*[/+]\s*\d+(?:\.\d+)?)*\s*(?:mg|mcg|µg|ug|gms?|g|iu|i\.u\.?|lakh\s+units|k(?:\s*iu)?|%)(?:\s*(?:\/|per)\s*\d*\s*(?:ml|g|dose|puff))?(?![a-z\d])/i;
const S = '(\\d{1,2}(?:\\.\\d)?|½|1\\/2|[oOlI|])', SEP = '\\s*[-+_~]{1,3}\\s*', SLOTS = new RegExp(`(?<![\\d\\w/.\\-])${S}${SEP}${S}${SEP}${S}(?:${SEP}${S})?(?![\\d\\w/]|\\s*[-/]\\s*\\d)`);
const N = '(\\d+(?:\\.\\d+)?|½|1\\/2|half|one|two)', AMOUNT = new RegExp(`(?<![\\d./-])${N}\\s*(?:x\\s*)?(tab(?:let)?s?|cap(?:sule)?s?|ml|tsp|tea\\s*spoons?|puffs?|drops?|units?|sachets?)\\b`, 'i');
const LONG = /(?:\b(?:x|for|since)\s*)?\b(\d{1,3})\s*\/?\s*(days?|weeks?|wks?|months?|mths?)\b(?!\s*(?:later|back|ago))/i;
const WORD = { half: 0.5, one: 1, two: 2, '½': 0.5, '1/2': 0.5 }, num = s => WORD[String(s).toLowerCase()] ?? Number(s), show = n => n === 0.5 ? '½' : String(n);
const COUNT = [[4, /\b(?:q\.?i\.?d|qds|four\s+times|4\s+times|every\s+6\s*h(?:ou)?rs?|6\s*hourly|q6h)\b/i], [3, /\b(?:t\.?d\.?s|t\.?i\.?d|thrice|three\s+times|3\s+times|every\s+8\s*h(?:ou)?rs?|8\s*hourly|q8h)\b/i], [2, /\b(?:b\.?d|b\.?i\.?d|b\.?d\.?s|twice|two\s+times|2\s+times|every\s+12\s*h(?:ou)?rs?|12\s*hourly|q12h)\b/i], [1, /\b(?:o\.?d|q\.?d|once(?:\s+(?:a|per|in\s+a))?\s*(?:day|daily)|once|one\s+time\s+a\s+day)\b/i]];
const BY_COUNT = { 1: ['morning'], 2: ['morning', 'night'], 3: ['morning', 'noon', 'night'], 4: ['08:00', '12:00', '16:00', '20:00'] };
const PARTS = [['morning', /(?:(\d|½)\s*(?:tab\w*|cap\w*)?\s*(?:in\s+the\s+|at\s+|every\s+)?)?\b(?:mornings?|breakfast|a\.?m)\b/i], ['noon', /(?:(\d|½)\s*(?:tab\w*|cap\w*)?\s*(?:in\s+the\s+|at\s+)?)?\b(?:afternoons?|noon|lunch)\b/i], ['evening', /(?:(\d|½)\s*(?:tab\w*|cap\w*)?\s*(?:in\s+the\s+|at\s+)?)?\bevenings?\b/i], ['night', /(?:(\d|½)\s*(?:tab\w*|cap\w*)?\s*(?:at\s+|every\s+)?)?\b(?:nights?|dinner)\b/i], ['bed', /\b(?:h\.?s|bed\s*time|before\s+(?:sleep|bed))\b/i]];
const RHYTHM = [['needed', /\b(?:s\.?o\.?s|p\.?r\.?n|(?:as|if|when|whenever)(?:\s+and\s+when)?\s+(?:needed|required|necessary)|if\s+(?:fever|pain|there\s+is)|(?:for|when|in\s+case\s+of)\s+(?:fever|pain))\b/i], ['alternate', /\b(?:alternate\s+days?|every\s+other\s+day|e\.?o\.?d|on\s+alternate)\b/i], ['weekly', /\b(?:once\s+(?:a|in\s+a|per|every)?\s*week(?:ly)?|weekly(?:\s+once)?|every\s+week|1\s*\/\s*week)\b/i]];
const ODD = /\b(?:month(?:ly)?\s+once|once\s+(?:a|in\s+a|every|per)?\s*month(?:ly)?|monthly|(?:twice|thrice|\d\s+times)\s+(?:a|per|in\s+a)\s+week|every\s+\d+\s+(?:days|weeks)|once\s+in\s+\d+\s+days|taper\w*|then\s+(?:reduce|stop|\d))\b/i;
const FOOD = [['Empty stomach', /\bempty\s+stomach\b/i], ['Before food', /\b(?:before\s+(?:food|meals?|breakfast|lunch|dinner|eating)|a\.?c\.?|b\/f|bbf)\b/i], ['After food', /\b(?:after\s+(?:food|meals?|breakfast|lunch|dinner|eating)|p\.?c\.?|a\/f)\b/i], ['With food', /\bwith\s+(?:food|meals?|breakfast|lunch|dinner)\b/i]];
const KINDS_OF = /^(?:sr|xr|er|mr|cr|pr|ds|dt|la|xl|ls|sp|dsr|forte|plus|duo|retard|kit|lb)\b\.?/i, TOTAL = /\(?\s*(?:tot(?:al)?|qty|quantity)\b\s*[.:]*\s*\d+\s*(?:tab\w*|cap\w*|nos?|strips?|bottles?)?\s*\.?\)?/ig;

const tidy = s => String(s).replace(/[–—−]/g, '-').replace(/×/g, 'x').replace(/[“”]/g, '"').replace(/(^|\s)[|\]\[_]+(?=\s|$)/g, '$1').replace(/ {2,}/g, ' ').replace(/ *\t[\t ]*/g, '\t').trim();

// One medicine from its own line and the lines under it that say how to take it
function readOne(first, more) {
  const lead = first.match(LEAD), body = first.replace(lead ? LEAD : BULLET, '').replace(TOTAL, ' '), all = [body, ...more].join(' \t ').replace(TOTAL, ' '), low = [];
  let form = lead ? (lead[2] ? { t: 'Tablet', c: 'Capsule' }[lead[2].toLowerCase()] : formOf(lead[1])) : '';
  // the name is everything before the first thing that is not a name
  const cut = Math.min(...[STRENGTH, SLOTS, LONG, AMOUNT, ...COUNT.map(c => c[1]), ...PARTS.map(p => p[1]), ...RHYTHM.map(r => r[1]), ...FOOD.map(f => f[1]), ODD, /\t/, /\s[([]/, /\s-\s/].map(r => body.search(r)).map(i => i < 0 ? 1e9 : i));
  let name = body.slice(0, cut).replace(/[\s,:;\-_.*|]+$/, ''), strength = '', tail = ''; const st = body.match(STRENGTH) || more.filter(l => !/composition|contains|^\(/i.test(l)).map(l => l.match(STRENGTH)).find(Boolean);
  if (st) { strength = st[0].replace(/\s+/g, ' ').replace(/(\d)\s*(k|%)$/i, '$1$2').replace(/(\d)([a-zµ])/i, '$1 $2').replace(/ k$/i, 'K').trim(); if (st.index === cut) tail = (body.slice(cut + st[0].length).trim().match(KINDS_OF) || [''])[0]; }
  const ef = name.match(END_FORM); if (ef && ef.index > 2) { form ||= formOf(ef[1]); name = name.slice(0, ef.index).replace(/[\s,\-(]+$/, ''); } if (tail) name += ' ' + tail;
  if (!form) form = formOf((all.match(new RegExp(`\\b(${FORM})\\b`, 'i')) || ['', ''])[1]);
  const g = all.match(/(?:composition|contains)\s*:?\s*([^\t]{3,120})/i) || body.match(/[([]([a-z][^)\]]{3,80})[)\]]/i) || more.map(l => l.match(/^[([]([a-z][^)\]]{3,80})[)\]]/i)).find(Boolean), generic = g && ![AMOUNT, SLOTS, LONG, ...FOOD.map(f => f[1]), ...PARTS.map(p => p[1])].some(r => r.test(g[1])) ? g[1].trim() : '';

  // when and how much
  let rest = all; const slots = rest.match(SLOTS), long = rest.match(LONG), freq = RHYTHM.find(([, r]) => r.test(rest))?.[0] || 'daily', food = FOOD.find(([, r]) => r.test(rest))?.[0] || '';
  if (long) rest = rest.replace(long[0], ' '); const amounts = [...rest.matchAll(new RegExp(AMOUNT.source, 'gi'))].filter(a => !(/ml/i.test(a[2]) && num(a[1]) > 30)), after = slots && rest.slice(slots.index + slots[0].length).match(/^\s*(units?|iu|ml|puffs?|drops?)\b/i), am = amounts[0] || (after && [after[0], 1, after[1].replace(/^iu$/i, 'unit')]);
  const unit = am ? am[2].toLowerCase().replace(/s$/, '').replace(/^tab(let)?$/, 'tablet').replace(/^cap(sule)?$/, 'capsule').replace(/^tea\s*spoon$/, 'tsp') : { Tablet: 'tablet', Capsule: 'capsule', Inhaler: 'puff', Injection: 'injection', Powder: 'sachet' }[form] || 'dose';
  const say = n => `${show(n)} ${unit}${n > 1 && !/^(ml|tsp)$/.test(unit) ? 's' : ''}`, one = am ? num(am[1]) : 1; let times = [];
  if (slots) {
    const v = slots.slice(1).filter(x => x != null); if (v.some(x => /^[oOlI|]$/.test(x))) low.push('Check the timing: some digits were hard to tell from letters'); const n = v.map(x => /^o$/i.test(x) ? 0 : /^[lI|]$/.test(x) ? 1 : num(x)), names = n.length === 4 ? ['morning', 'noon', 'evening', 'bed'] : ['morning', 'noon', 'night'];
    if (Math.max(...n) > 4 && !/^(unit|ml|injection)$/.test(unit)) low.push('The amounts look unusual'); times = n.map((x, i) => x && { t: CLOCK[names[i]], dose: say(n.every(y => y <= 1) && x === 1 ? one : x) }).filter(Boolean); if (!times.length) low.push('Check the timing');
  } else {
    const counts = COUNT.filter(([, r]) => r.test(rest)).map(c => c[0]), named = PARTS.map(([k, r]) => [k, rest.match(r)]).filter(x => x[1]), c = counts[0]; if (counts.length > 1 && !(counts.length === 2 && counts[1] === 1 && !/\bo\.?d\b/i.test(rest))) low.push('More than one timing was read');
    if (named.length && (!c || c === named.length)) times = named.map(([k, m]) => ({ t: CLOCK[k], dose: say(m[1] && !am ? num(m[1]) : one) }));
    else if (c) { times = BY_COUNT[c].map(k => ({ t: CLOCK[k] || k, dose: say(one) })); if (named.length && !(c === 1 || food)) low.push('More than one timing was read'); }
    else if (freq !== 'daily' || (am && /\b(?:daily|every\s*day|stat)\b/i.test(rest))) times = [{ t: CLOCK.morning, dose: say(one) }];
    if (c === 1 && named.length > 1) low.push('More than one timing was read');
  }
  if (!am && /^(Syrup|Drops|Injection)$/.test(form) && !(slots && slots.slice(1).some(x => num(x) > 1))) low.push('The amount for each time was not read');
  if (freq === 'needed') times = [{ t: '', dose: times[0]?.dose || say(one) }];
  if (ODD.test(all)) { low.push('This timing cannot be kept in the list as printed. Set it yourself'); if (!slots) times = []; }
  if (!times.length && !low.length) low.push('No timing was read');
  const days = long && [Number(long[1]), long[2][0].toLowerCase()], stat = /\bstat\b/i.test(rest);
  return { brand: name, generic, strength, form: form || 'Tablet', freq, food, times, days: stat && !days ? [1, 'd'] : days || null, warn: [...low, ...(form ? [] : ['Check the form: tablet, syrup or other'])] };
}

const letters = s => (s.match(/[a-z]/gi) || []).length;
// lines: [{ text, page, box, words: [{ text, conf }] }]. Words with a conf come from a picture.
export function readPrescription(lines, on = today()) {
  lines = lines.map(l => ({ ...l, text: tidy(l.text) })).filter(l => l.text); const text = lines.map(l => l.text).join('\n'), out = { patient: readReport(text).patient, doctor: '', date: '', items: [], missed: false }; let cur = null, room = 0;
  for (const l of lines) { const m = l.text.match(/(?:^|\t|\b(?:doctor|consultant|by)\s*:?\s*)(dr\.?\s*[a-z][a-z. ]{2,40})/i); if (m) { out.doctor = m[1].split(/\s+(?:mbbs|md|ms|dnb|reg)\b/i)[0].replace(/^dr\.?\s*/i, 'Dr. ').trim(); break; } }
  const dates = lines.map(l => { const m = l.text.match(/\bdate\b[^]*$/i), birth = /birth|dob/i.test(l.text), next = /follow|review|next|valid|visit\s+on/i.test(l.text); return { d: next || (birth && !m) ? '' : findDate(m && !/date\s+of\s+birth/i.test(m[0]) ? m[0] : birth ? '' : l.text), w: m ? 2 : 1 }; }).filter(x => isDate(x.d) && x.d <= on), strong = dates.filter(x => x.w === 2), dated = strong[0] || dates[0]; if (dated) out.date = dated.d;
  out.mixed = new Set(strong.map(x => x.d)).size > 1;
  for (const l of lines) {
    const t = l.text, lead = LEAD.test(t); if (!lead && (OTHER.test(t) || HEAD.test(t))) { cur = null; continue; }
    const bare = t.replace(BULLET, ''), says = SAYS.test(bare), slot = SLOTS.test(t), numbered = /^\(?\d{1,2}\s*[.)]/.test(t), o = readOne(t, []), ok = letters(o.brand) >= 3 && o.brand.length <= 60 && o.brand.split(' ').length <= 7 && !/^(?:and|then|after|before|with|total|daily)\b/i.test(o.brand);
    const starts = ok && !says && !/^[([]/.test(bare) && (lead || slot || (numbered && [STRENGTH, AMOUNT, ...COUNT.map(c => c[1]), new RegExp(`\\b(?:${FORM})\\b`, 'i')].some(r => r.test(t))) || (STRENGTH.test(t) && COUNT.some(c => c[1].test(t))) || (END_FORM.test(t.split('\t')[numbered ? 0 : 0]) && STRENGTH.test(t)));
    if (starts) { cur = { first: t, more: [], no: Number((t.match(/^\(?(\d{1,2})\s*[.)\]:]/) || [])[1]) || 0, page: l.page, boxes: [l.box], words: [...l.words || []] }; out.items.push(cur); room = 4; continue; }
    if (numbered && !says && !slot && letters(bare) > 3) { cur = null; if (STRENGTH.test(t)) out.missed = true; continue; }
    if (!cur && slot) out.missed = true;
    if (cur && room-- > 0 && (says || slot || /^[([]/.test(bare) || [LONG, AMOUNT, ...COUNT.map(c => c[1]), ...RHYTHM.map(r => r[1]), ...FOOD.map(f => f[1]), ...PARTS.map(p => p[1])].some(r => r.test(t)))) { cur.more.push(t); cur.words.push(...l.words || []); if (cur.page === l.page) cur.boxes.push(l.box); }
  }
  // more numbers than medicines means that one was not read
  if (out.items.some((c, i) => c.no > i + 1 && c.no > out.items.slice(0, i + 1).filter(x => x.page === c.page).length)) out.missed = true;
  out.items = out.items.map(c => {
    const o = readOne(c.first, c.more), poor = c.words.filter(w => w.conf != null && w.conf < 70 && /[a-z\d]/i.test(w.text)).map(w => w.text), b = c.boxes.filter(Boolean);
    if (poor.length) o.warn.unshift(`Hard to read: “${poor.slice(0, 4).join(' ')}”`);
    // a second timing, course or strength under one name may belong to a medicine whose name was not read
    const under = c.more.filter(m => !/composition|contains|^\(/i.test(m)), twice = r => [c.first, ...under].filter(m => r.test(m)).length > 1; if (twice(SLOTS) || twice(LONG) || twice(STRENGTH) || (under.some(m => STRENGTH.test(m)) && !STRENGTH.test(c.first))) o.warn.push('Lines from another medicine may be mixed in');
    return { ...o, line: [c.first, ...c.more].join(' ').replace(/\t/g, '  '), page: c.page, box: b.length ? [Math.min(...b.map(x => x[0])), Math.min(...b.map(x => x[1])), Math.max(...b.map(x => x[2])), Math.max(...b.map(x => x[3]))] : null, conf: c.words.length ? c.words.reduce((a, w) => a + (w.conf ?? 100), 0) / c.words.length : 100 };
  }).filter(o => o.conf >= 45);
  return out;
}
// The last day of a course of 5 days, 2 weeks or 1 month
export const courseEnd = (start, days) => !days || !days[0] ? '' : days[1] === 'm' ? addDays(addMonths(start, days[0]), -1) : addDays(start, days[0] * (days[1] === 'w' ? 7 : 1) - 1);

// Words with their places -> lines, with a tab where there was a column gap
export function joinWords(words, page) {
  const w = words.filter(x => x.text.trim()); if (!w.length) return null; let text = '', end = null; const h = w.map(x => x.box[3] - x.box[1]).sort((a, b) => a - b)[w.length >> 1], wide = w.reduce((a, x) => a + (x.box[2] - x.box[0]), 0) / Math.max(1, w.reduce((a, x) => a + x.text.length, 0));
  for (const x of w) { text += (end == null ? '' : x.box[0] - end > wide * 3.2 ? '\t' : ' ') + x.text; end = x.box[2]; }
  return { text, page, h, words: w, box: [Math.min(...w.map(x => x.box[0])), Math.min(...w.map(x => x.box[1])), Math.max(...w.map(x => x.box[2])), Math.max(...w.map(x => x.box[3]))] };
}
// The reader sees a table as separate columns, and a photo is never quite straight. This puts the words back into rows by where they are.
// `lines` are the reader's own lines, which tell how far the page leans.
export function wordRows(lines) {
  const lean = lines.filter(l => l.length > 2).map(l => { const a = l[0].box, b = l.at(-1).box, dx = b[0] - a[0]; return dx > .12 ? { y: (a[1] + b[1]) / 2, s: ((b[1] + b[3]) - (a[1] + a[3])) / 2 / dx } : null; }).filter(Boolean), mid = a => a.sort((x, y) => x - y)[a.length >> 1] || 0;
  const slope = y => mid([...lean].sort((a, b) => Math.abs(a.y - y) - Math.abs(b.y - y)).slice(0, 5).map(l => l.s)), good = w => /[a-z\d½+-]/i.test(w.text) && !(w.conf < 60 && !/\d/.test(w.text) && w.text.length < 3) && !(w.conf < 60 && w.text.length < 3 && (w.box[0] < .04 || w.box[2] > .96));
  // words that the reader saw side by side stay together; a wide gap may be a jump to another row
  const tall = mid(lines.flat().filter(good).map(w => w.box[3] - w.box[1])), runs = [], rows = []; for (const l of lines) { let run = null; for (const w of l.filter(good)) { if (w.box[3] - w.box[1] > tall * 4) continue; if (run && w.box[0] - run.at(-1).box[2] < .03 && w.box[0] > run.at(-1).box[0]) run.push(w); else runs.push(run = [w]); } }
  const mean = r => r.reduce((a, w) => a + (w.box[1] + w.box[3]) / 2, 0) / r.length, midX = r => (r[0].box[0] + r.at(-1).box[2]) / 2;
  for (const run of runs.sort((a, b) => a[0].box[0] - b[0].box[0])) {
    const y = mean(run), x = midX(run); let best = null, near = tall * .6;
    for (const r of rows) { const p = r.at(-1), py = mean(p), d = Math.abs(y - (py + slope(py) * (x - midX(p)))); if (d < near && run[0].box[0] > p.at(-1).box[2] - .01) { near = d; best = r; } }
    best ? best.push(run) : rows.push([run]);
  }
  const top = r => mean(r[0]) - slope(mean(r[0])) * midX(r[0]); return rows.sort((a, b) => top(a) - top(b)).map(r => r.flat());
}
// pdf.js text items of one page -> the same lines
export function pdfLines(items, width, height, page) {
  const rows = []; for (const i of items) { if (!i.str?.trim()) continue; const h = Math.abs(i.transform[3]) || i.height || 10, x = i.transform[4], y = i.transform[5]; let r = rows.find(r => Math.abs(r.y - y) < Math.min(h, r.h) * .45); if (!r) rows.push(r = { y, h, c: [] }); r.c.push({ text: i.str, box: [x / width, 1 - (y + h) / height, (x + i.width) / width, 1 - (y - h * .25) / height] }); }
  return rows.sort((a, b) => b.y - a.y).map(r => { const c = r.c.sort((a, b) => a.box[0] - b.box[0]), out = []; for (const w of c) { const p = out.at(-1); if (p && w.box[0] - p.box[2] < r.h * .12 / width) { p.text += w.text; p.box[2] = w.box[2]; } else out.push({ ...w, box: [...w.box] }); } return joinWords(out, page); }).filter(Boolean);
}
