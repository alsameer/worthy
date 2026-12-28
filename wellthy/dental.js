// Dental rules with no screen: tooth numbers and names, what each tooth's state is, aligner progress and costs. Tested in tests/dental.test.js.
import { addDays, daysBetween, isDate, today, alignerNext, alignerTrays } from './health.js';

// --- teeth: the two-digit FDI numbers dentists in India and most countries write ---
// First digit: quarter of the mouth (1-4 adult, 5-8 baby teeth). Second digit: counted from the front.
const QUARTER = ['upper right', 'upper left', 'lower left', 'lower right'];
const ADULT = ['central incisor', 'lateral incisor', 'canine', 'first premolar', 'second premolar', 'first molar', 'second molar', 'wisdom tooth'], BABY = ['front incisor', 'side incisor', 'canine', 'first molar', 'second molar'];
const run = (q, n) => Array.from({ length: n }, (_, i) => `${q}${i + 1}`);
export const TEETH = { adult: [1, 2, 3, 4].flatMap(q => run(q, 8)), baby: [5, 6, 7, 8].flatMap(q => run(q, 5)) };
const KNOWN = new Set([...TEETH.adult, ...TEETH.baby]);
export const isTooth = t => KNOWN.has(String(t));
export const isBaby = t => Number(t) > 50;
export const isUpper = t => [1, 2, 5, 6].includes(Number(String(t)[0]));
export const toothName = t => { if (!isTooth(t)) return String(t); const q = Number(t[0]), n = Number(t[1]) - 1, s = `${QUARTER[(q - 1) % 4]} ${isBaby(t) ? 'baby ' + BABY[n] : ADULT[n]}`; return s[0].toUpperCase() + s.slice(1); };
// What the tooth looks like, for drawing
export const toothShape = t => { const n = Number(String(t)[1]); return n < 3 ? 'incisor' : n === 3 ? 'canine' : isBaby(t) || n > 5 ? 'molar' : 'premolar'; };

// --- marks: what can be true of a tooth ---
export const MARKS = {
  ok: ['Healthy', 'ok'],
  cavity: ['Cavity', 'problem'], pain: ['Painful', 'problem'], sensitive: ['Sensitive', 'problem'], chipped: ['Chipped or cracked', 'problem'], loose: ['Loose', 'problem'], gum: ['Gum problem', 'problem'], impacted: ['Impacted', 'problem'], watch: ['Dentist is watching it', 'problem'],
  filled: ['Filled', 'treated'], rct: ['Root canal done', 'treated'], crown: ['Crown', 'treated'], bridge: ['Bridge', 'treated'], veneer: ['Veneer', 'treated'], implant: ['Implant', 'treated'], sealed: ['Sealant', 'treated'],
  missing: ['Missing or removed', 'gone'], unerupted: ['Not grown yet', 'gone'],
};
export const GROUPS = [['Problems', 'problem'], ['Work done', 'treated'], ['Not there', 'gone']];
const ORDER = Object.keys(MARKS);

// --- treatments: what a finished one adds to its teeth, and what it settles ---
const E = (add, clear = []) => ({ add, clear: ['ok', ...clear] });
export const EFFECT = {
  'Filling': E('filled', ['cavity', 'chipped']), 'Root canal': E('rct', ['cavity', 'pain']), 'Crown': E('crown', ['cavity', 'chipped']), 'Bridge': E('bridge'), 'Veneer': E('veneer', ['chipped']), 'Sealant': E('sealed'),
  'Extraction': E('missing', ['all']), 'Implant': E('implant', ['all']),
};
export const TREATMENTS = ['Check-up', 'Cleaning', 'Filling', 'Root canal', 'Crown', 'Bridge', 'Veneer', 'Extraction', 'Implant', 'Gum treatment', 'Braces', 'Denture', 'Night guard', 'Whitening', 'Sealant', 'Fluoride', 'X-ray', 'Emergency visit', 'Other'];
export const STATUS = ['Done', 'In progress', 'Planned'];

const later = (a, b) => (a.date || '') < (b.date || '') ? -1 : (a.date || '') > (b.date || '') ? 1 : (a.stamp || a.created || '') < (b.stamp || b.created || '') ? -1 : 1;
// Two devices can each start a record for the same tooth. The later one counts.
export const toothRecord = (recs, t) => recs.filter(r => r.type === 'tooth' && r.tooth === t).sort(later).at(-1);
export const treatmentsOf = (recs, t) => recs.filter(r => r.type === 'dental' && (r.teeth || []).includes(t)).sort((a, b) => later(b, a));

// Plays the finished treatments and the person's own entry in date order, so a filling settles an earlier cavity but not a later one.
function play(events) {
  const s = new Set();
  for (const e of events.sort(later)) {
    if (e.type === 'tooth') { for (const m of e.off || []) s.delete(m); for (const m of e.on || []) s.add(m); if ((e.on || []).length && !e.on.includes('ok')) s.delete('ok'); continue; }
    const f = EFFECT[e.kind]; if (!f) continue; if (f.clear.includes('all')) s.clear(); else for (const m of f.clear) s.delete(m); s.add(f.add);
  }
  return ORDER.filter(m => s.has(m));
}
const finished = (recs, t) => treatmentsOf(recs, t).filter(r => r.status === 'Done');
export function toothState(recs, t) {
  const own = toothRecord(recs, t), marks = play([...finished(recs, t), ...(own ? [own] : [])]), planned = treatmentsOf(recs, t).filter(r => r.status !== 'Done');
  const has = tone => marks.some(m => MARKS[m][1] === tone);
  return { marks, planned, own, tone: has('problem') ? 'problem' : planned.length ? 'planned' : has('treated') ? 'treated' : has('gone') ? 'gone' : has('ok') ? 'ok' : '' };
}
export const TONE = { problem: 'Needs care', planned: 'Treatment planned', treated: 'Treated', gone: 'Missing or not grown', ok: 'Healthy', '': 'Nothing recorded' };
export const stateText = s => [...s.marks.map(m => MARKS[m][0]), ...s.planned.map(p => `${p.kind} ${p.status.toLowerCase()}`)].join(', ') || TONE[''];
// The person ticks what is true now. Only the difference from what the treatments already say is stored, so deleting a wrong treatment also undoes its mark.
export function ownMarks(recs, t, chosen) {
  const base = play(finished(recs, t));
  if (chosen.includes('ok') && chosen.some(m => m === 'missing' || MARKS[m][1] === 'problem')) throw new Error('A tooth cannot be healthy and have a problem. Untick one of them.');
  if (chosen.includes('missing') && chosen.some(m => !['missing', 'bridge'].includes(m))) throw new Error('A missing tooth can only also have a bridge. Untick the others.');
  return { on: chosen.filter(m => !base.includes(m)), off: base.filter(m => !chosen.includes(m)) };
}

// --- aligners ---
export function alignerState(a, on = today()) {
  const trays = alignerTrays(a), last = trays.at(-1) || null, active = a.status === 'Active', total = a.total, days = a.days;
  if (!last) return { trays, n: 0, total, active, next: null, finish: null, day: 0, late: false, isLast: false, pct: 0 };
  const next = alignerNext(a), day = Math.max(1, daysBetween(last.date, on) + 1);
  return { trays, n: last.n, since: last.date, total, active, day, next, late: !!next && next < on, isLast: last.n >= total, finish: active ? addDays(last.date, (total - last.n + 1) * days) : null, pct: Math.round((a.status === 'Finished' ? 1 : Math.min(1, last.n / total)) * 100) };
}
export function checkTray(a, n, date, on = today()) {
  if (!Number.isInteger(n) || n < 1) throw new Error('Enter the aligner number as a whole number.');
  if (n > a.total) throw new Error(`This set has ${a.total} aligners. If your dentist added more, change the number in the set first.`);
  if (!isDate(date) || date > on) throw new Error('Enter the date you changed it, not a future date.');
  if (a.log?.some(x => x.what === 'tray' && x.n === n && x.date === date)) throw new Error('This change is already saved.');
}

// --- money ---
export const amount = v => { const s = String(v ?? '').replace(/[,\s₹$€£]/g, ''); if (!s) return null; const n = Number(s); if (!(n >= 0) || n > 1e9) throw new Error('Enter costs as numbers.'); return Math.round(n * 100) / 100; };
export const money = (n, cur = 'INR') => { const o = { style: 'currency', currency: cur, minimumFractionDigits: n % 1 ? 2 : 0, maximumFractionDigits: 2 }; try { return new Intl.NumberFormat(cur === 'INR' ? 'en-IN' : 'en', o).format(n); } catch { return `${n} ${cur}`; } };
// Still to pay is only known once something has been entered as paid
export const unpaid = r => r.cost != null && (r.paid != null || r.insured != null) ? Math.max(0, Math.round((r.cost - (r.paid || 0) - (r.insured || 0)) * 100) / 100) : null;
export function costs(recs, on = today()) {
  const by = {}; for (const r of recs) {
    if (r.cost == null || !['dental', 'aligner'].includes(r.type)) continue; const c = by[r.cur || 'INR'] ||= { cur: r.cur || 'INR', total: 0, year: 0, due: 0, planned: 0 };
    if (r.type === 'dental' && r.status === 'Planned') { c.planned += r.cost; continue; }
    c.total += r.cost; if ((r.date || r.start || '').slice(0, 4) === on.slice(0, 4)) c.year += r.cost; c.due += unpaid(r) || 0;
  }
  return Object.values(by);
}
export const isDentalVisit = a => a.type === 'appointment' && (a.dental || /\b(dent|orthodont|teeth|tooth)/i.test(`${a.who} ${a.reason}`));
