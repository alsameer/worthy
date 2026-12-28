// Pure logic: no screen, no network. Everything here is tested in tests/health.test.js.
import { TEST, matchTest, toMain, normUnit, unitLabel } from './catalog.js';

// --- dates are 'YYYY-MM-DD' in the person's own calendar ---
const pad = n => String(n).padStart(2, '0');
export const iso = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const today = () => iso(new Date());
const parts = s => s.split('-').map(Number);
export const isDate = s => { if (!/^\d{4}-\d{2}-\d{2}$/.test(s || '')) return false; const [y, m, d] = parts(s), x = new Date(y, m - 1, d); return x.getFullYear() === y && x.getMonth() === m - 1 && x.getDate() === d; };
export const addDays = (s, n) => { const [y, m, d] = parts(s); return iso(new Date(y, m - 1, d + n)); };
export const addMonths = (s, n) => { const [y, m, d] = parts(s), last = new Date(y, m - 1 + n + 1, 0).getDate(); return iso(new Date(y, m - 1 + n, Math.min(d, last))); };
export const addEvery = (s, n, unit) => unit === 'days' ? addDays(s, n) : unit === 'weeks' ? addDays(s, n * 7) : unit === 'years' ? addMonths(s, n * 12) : addMonths(s, n);
export const daysBetween = (a, b) => { const [y, m, d] = parts(a), [Y, M, D] = parts(b); return Math.round((Date.UTC(Y, M - 1, D) - Date.UTC(y, m - 1, d)) / 864e5); };
export const age = (dob, on = today()) => { if (!isDate(dob)) return null; const [y, m, d] = parts(dob), [Y, M, D] = parts(on); return Y - y - (M < m || (M === m && D < d) ? 1 : 0); };
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const nice = s => { if (!isDate(s)) return s || ''; const [y, m, d] = parts(s); return `${d} ${MON[m - 1]} ${y}`; };
export const when = (s, on = today()) => { const n = daysBetween(on, s); return n === 0 ? 'today' : n === 1 ? 'tomorrow' : n === -1 ? 'yesterday' : n > 0 && n < 60 ? `in ${n} days` : n < 0 && n > -60 ? `${-n} days ago` : nice(s); };

// --- values: "7.2", "<0.5", "1,20,000", "Negative" ---
export function parseValue(text) {
  const raw = String(text ?? '').trim(), m = raw.match(/^(<=|>=|<|>|≤|≥)?\s*(-?\d[\d,]*(?:\.\d+)?|-?\.\d+)$/);
  if (!m) return { raw, num: null, op: '' };
  return { raw, num: Number(m[2].replace(/,/g, '')), op: { '≤': '<=', '≥': '>=' }[m[1]] || m[1] || '' };
}
export function parseRange(text) {
  const s = String(text ?? '').replace(/,/g, '').replace(/[–—]/g, '-').trim(), N = '(\\d+(?:\\.\\d+)?|\\.\\d+)';
  let m = s.match(new RegExp(N + '\\s*(?:-|to)\\s*' + N, 'i')); if (m) return { lo: Number(m[1]), hi: Number(m[2]) };
  m = s.match(new RegExp('(?:<=?|≤|up\\s*to|less than|below|upto)\\s*' + N, 'i')); if (m) return { lo: null, hi: Number(m[1]) };
  m = s.match(new RegExp('(?:>=?|≥|more than|above|greater than)\\s*' + N, 'i')); if (m) return { lo: Number(m[1]), hi: null };
  return { lo: null, hi: null };
}
export const rangeText = r => r.rangeText || (r.lo != null && r.hi != null ? `${r.lo} - ${r.hi}` : r.hi != null ? `up to ${r.hi}` : r.lo != null ? `${r.lo} or more` : '');

// High or low against the range printed by the lab. Never a range of Wellthy's own.
export function flagOf(r) {
  if (r.flag === 'H' || r.flag === 'L') return r.flag;
  const v = parseValue(r.value); if (v.num == null) return '';
  if (r.hi != null && (v.num > r.hi || (v.num === r.hi && v.op === '>'))) return 'H';
  if (r.lo != null && (v.num < r.lo || (v.num === r.lo && v.op === '<'))) return 'L';
  return '';
}

// Results of the same test share a series, whatever the lab called it.
export const seriesKey = r => r.test || 'c:' + String(r.name || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
export const testName = k => TEST[k]?.name;
export const seriesName = r => TEST[r.test]?.name || r.name;
const byDate = (a, b) => a.date < b.date ? -1 : a.date > b.date ? 1 : (a.at || '') < (b.at || '') ? -1 : 1;
export const round = n => { const a = Math.abs(n); return Number(n.toFixed(a >= 100 ? 0 : a >= 10 ? 1 : 2)); };

// One chart per test: every value in one unit, with the original value kept beside it. Values that cannot be converted are listed apart, not guessed.
export function series(results, key) {
  const all = results.filter(r => seriesKey(r) === key).sort(byDate), t = TEST[key], points = [], other = [];
  const unit = t ? t.unit : normUnit(all.filter(r => parseValue(r.value).num != null).at(-1)?.unit);
  const conv = (n, u) => n == null ? null : t ? toMain(key, n, u) : normUnit(u) === unit ? n : null;
  for (const r of all) {
    const v = parseValue(r.value), y = conv(v.num, r.unit);
    if (y == null) { other.push(r); continue; }
    const lo = conv(r.lo, r.unit), hi = conv(r.hi, r.unit);
    points.push({ r, date: r.date, y: round(y), op: v.op, lo: lo == null ? null : round(lo), hi: hi == null ? null : round(hi), flag: flagOf(r), converted: normUnit(r.unit) !== unit });
  }
  return { key, name: t?.name || all.at(-1)?.name || key, unit: unitLabel(unit), points, other, all };
}
export function change(s) {
  const n = s.points.length; if (n < 2) return null; const a = s.points[n - 2], b = s.points[n - 1];
  return { from: a, to: b, diff: round(b.y - a.y), pct: a.y ? Math.round((b.y - a.y) / Math.abs(a.y) * 100) : null };
}
export const latestBySeries = results => { const m = new Map(); for (const r of [...results].sort(byDate)) m.set(seriesKey(r), r); return m; };

// Things a person should look at before saving a value. Wellthy never fixes a value itself.
export function checkResult(r, existing = [], on = today()) {
  const w = [], v = parseValue(r.value), t = TEST[r.test];
  if (!r.value) w.push('No value'); if (!r.date) w.push('No date');
  else if (!isDate(r.date)) w.push('The date is not valid'); else if (r.date > on) w.push('The date is in the future'); else if (r.date < '1940-01-01') w.push('The date looks too old');
  if (t && v.num == null && /\d/.test(v.raw) && /^[\s\d.,oOlIsSB|<>=]+$/.test(v.raw)) w.push('This does not look like a number. Check each digit');
  if (v.num != null && !r.unit && t && t.unit !== 'ratio') w.push('No unit');
  if (t && v.num != null && r.unit) { const m = toMain(r.test, v.num, r.unit); if (m == null) w.push(`“${r.unit}” is not a usual unit for this test`); else if (m < t.lo || m > t.hi) w.push('This value looks out of place. Check the decimal point and unit'); }
  if (r.lo != null && r.hi != null && r.lo > r.hi) w.push('The range is the wrong way round');
  const same = existing.find(e => e.id !== r.id && e.date === r.date && seriesKey(e) === seriesKey(r) && sameValue(e, r)); if (same) w.push('Already saved');
  return w;
}
export function sameValue(a, b) {
  const x = parseValue(a.value), y = parseValue(b.value);
  if (x.num == null || y.num == null) return x.raw.toLowerCase() === y.raw.toLowerCase();
  if (a.test && a.test === b.test) { const p = toMain(a.test, x.num, a.unit), q = toMain(b.test, y.num, b.unit); if (p != null && q != null) return x.op === y.op && Math.abs(p - q) <= Math.abs(p) * 0.005; }
  return x.num === y.num && x.op === y.op && normUnit(a.unit) === normUnit(b.unit);
}
export function makeResult(o) { const { lo, hi } = o.lo != null || o.hi != null ? o : parseRange(o.rangeText); return { type: 'result', v: 1, ...o, test: o.test || matchTest(o.name) || '', lo: lo ?? null, hi: hi ?? null }; }

// An edit keeps what was there before, with the reason.
const META = new Set(['id', 'p', 's', 'rev', 'hist']);
export function edited(old, next, reason, by, at = new Date().toISOString()) {
  const prev = {}; for (const k of new Set([...Object.keys(old), ...Object.keys(next)])) if (!META.has(k) && JSON.stringify(old[k]) !== JSON.stringify(next[k])) prev[k] = old[k] ?? null;
  if (!Object.keys(prev).length) return old;
  return { ...next, hist: [...(old.hist || []), { at, by, reason: reason || '', prev }] };
}

// --- medicines ---
const FREQ = { daily: 1, alternate: 0.5, weekly: 1 / 7 };
const doseNum = d => { const m = String(d || '').match(/^(\d+(?:\.\d+)?|½|1\/2)/); return m ? (m[1] === '½' || m[1] === '1/2' ? 0.5 : Number(m[1])) : 1; };
export const perDay = m => m.freq === 'needed' || !m.times?.length ? 0 : m.times.reduce((a, t) => a + doseNum(t.dose), 0) * (FREQ[m.freq] ?? 1);
export const runsOut = m => { const p = perDay(m); return m.qty && isDate(m.bought) && p ? addDays(m.bought, Math.floor(m.qty / p)) : null; };
export const isCurrent = (m, on = today()) => !m.stopped && (!m.end || m.end >= on);
export const scheduleText = m => m.freq === 'needed' ? `${m.times?.[0]?.dose || ''} as needed`.trim() : `${(m.times || []).map(t => `${t.dose} at ${t.t}`).join(', ')}${m.freq === 'alternate' ? ', alternate days' : m.freq === 'weekly' ? ', once a week' : ''}`;
const COURSE = ['strength', 'form', 'freq', 'times', 'food', 'route', 'doctor', 'reason'];
// A dose change closes the current course and opens a new one. The earlier dose stays on the timeline.
export function changeDose(m, next, from, note) {
  const course = { from: m.since || m.start, to: addDays(from, -1), note: note || '', ...Object.fromEntries(COURSE.map(k => [k, m[k] ?? null])) };
  return { ...m, ...next, since: from, courses: [...(m.courses || []), course] };
}
export const dosesOn = (m, day) => {
  if (!isCurrent(m, day) || (m.start && m.start > day) || m.freq === 'needed') return [];
  if (m.freq === 'alternate' && daysBetween(m.since || m.start || day, day) % 2) return [];
  if (m.freq === 'weekly' && daysBetween(m.since || m.start || day, day) % 7) return [];
  return (m.times || []).map(t => ({ ...t, m }));
};

// --- repeat tests ---
export function dueDate(sc, results = []) {
  const last = [sc.last, ...(sc.done || []).map(d => d.date), ...(sc.test ? results.filter(r => r.test === sc.test).map(r => r.date) : [])].filter(isDate).sort().at(-1);
  if (sc.next && (!last || last < (sc.from || ''))) return sc.next;
  return last ? addEvery(last, sc.every, sc.unit) : sc.next || null;
}

// --- aligners: when the set in use is due to be changed (the rest is in dental.js) ---
export const alignerTrays = a => (a.log || []).map((x, i) => ({ ...x, i })).filter(x => x.what === 'tray').sort((x, y) => x.date < y.date ? -1 : x.date > y.date ? 1 : x.i - y.i);
export const alignerNext = a => { const last = alignerTrays(a).at(-1); return a.status === 'Active' && last && a.days ? addDays(last.date, a.days) : null; };

// --- what needs attention, most urgent first ---
export function attention(recs, on = today()) {
  const by = t => recs.filter(r => r.type === t), out = [], results = by('result');
  for (const d of by('draft')) out.push({ k: 'draft', id: d.id, rank: 0, title: `Finish reviewing ${d.lab || 'a report'}`, sub: `${d.items.length} values waiting. Kept for 7 days` });
  for (const s of by('schedule')) { const d = dueDate(s, results); if (d && !s.off && daysBetween(on, d) <= 14) out.push({ k: 'schedule', id: s.id, date: d, rank: d < on ? 1 : 2, late: d < on, title: s.name, sub: `Test ${d < on ? 'was due' : 'due'} ${when(d, on)}` }); }
  for (const a of by('appointment')) if (a.date >= on && daysBetween(on, a.date) <= 14) out.push({ k: 'appointment', id: a.id, date: a.date, rank: 2, title: a.who || 'Appointment', sub: `Appointment ${when(a.date, on)}${a.time ? ' at ' + a.time : ''}` });
  for (const v of by('vaccination')) if (isDate(v.next) && !by('vaccination').some(x => x.id !== v.id && x.name === v.name && x.date > v.date) && daysBetween(on, v.next) <= 30) out.push({ k: 'vaccination', id: v.id, date: v.next, rank: v.next < on ? 1 : 2, late: v.next < on, title: v.name, sub: `Next dose ${v.next < on ? 'was due' : 'due'} ${when(v.next, on)}` });
  for (const a of by('aligner')) { const d = alignerNext(a), n = alignerTrays(a).at(-1)?.n; if (d && daysBetween(on, d) <= 3) out.push({ k: 'aligner', id: a.id, date: d, rank: d < on ? 1 : 2, late: d < on, title: n < a.total ? `Change to aligner ${n + 1}` : 'Last aligner is complete', sub: `${n < a.total ? '' : 'Ask your dentist what comes next. '}${d < on ? 'Was due' : 'Due'} ${when(d, on)}` }); }
  for (const m of by('medicine')) if (isCurrent(m, on)) {
    const r = runsOut(m), n = [m.brand || m.generic, m.strength].filter(Boolean).join(' ');
    if (r && daysBetween(on, r) <= 7 && (!m.end || r < m.end)) out.push({ k: 'medicine', id: m.id, date: r, rank: r <= on ? 1 : 2, late: r <= on, title: n, sub: r <= on ? 'May have run out. Update when you buy more' : `Runs out ${when(r, on)}` });
    else if (m.end && daysBetween(on, m.end) <= 7) out.push({ k: 'medicine', id: m.id, date: m.end, rank: 3, title: n, sub: `Course ends ${when(m.end, on)}` });
  }
  for (const r of latestBySeries(results).values()) { const f = flagOf(r); if (f && !r.seen && daysBetween(r.date, on) <= 365) out.push({ k: 'result', id: r.id, key: seriesKey(r), date: r.date, rank: 4, flag: f, title: seriesName(r), sub: `Marked ${f === 'H' ? 'high' : 'low'} against the lab's range on ${nice(r.date)}` }); }
  return out.sort((a, b) => a.rank - b.rank || (a.rank === 4 ? (a.date < b.date ? 1 : -1) : (a.date || '') < (b.date || '') ? -1 : 1));
}
// Dates to remind on, with no hint of what they are for. `lead` is how many days ahead.
export function reminderDates(recs, lead = 3, on = today()) {
  const results = recs.filter(r => r.type === 'result'), d = [];
  for (const r of recs) {
    if (r.type === 'schedule' && !r.off) d.push(dueDate(r, results)); if (r.type === 'appointment') d.push(r.date);
    if (r.type === 'vaccination') d.push(r.next); if (r.type === 'aligner') d.push(alignerNext(r)); if (r.type === 'medicine' && isCurrent(r, on)) d.push(runsOut(r));
  }
  return [...new Set(d.filter(isDate).flatMap(x => { const e = addDays(x, -lead); return [e >= on ? e : x]; }).filter(x => x >= on))].sort().slice(0, 500);
}
// What is missing from the record, worked out here and not by AI.
export function missingInfo(recs, person = {}, on = today()) {
  const out = [], res = recs.filter(r => r.type === 'result');
  const noUnit = res.filter(r => parseValue(r.value).num != null && !r.unit && TEST[r.test]?.unit !== 'ratio').length; if (noUnit) out.push(`${noUnit} result${noUnit > 1 ? 's have' : ' has'} no unit`);
  const noRange = res.filter(r => parseValue(r.value).num != null && r.lo == null && r.hi == null).length; if (noRange) out.push(`${noRange} result${noRange > 1 ? 's have' : ' has'} no lab range`);
  for (const s of recs.filter(r => r.type === 'schedule' && !r.off)) { const d = dueDate(s, res); if (d && d < on) out.push(`No recent ${s.name}: it was due ${nice(d)}`); }
  if (!recs.some(r => r.type === 'allergy')) out.push('No allergies recorded, not even “none known”');
  if (!person.blood) out.push('No blood group'); if (!person.contacts?.length) out.push('No emergency contact');
  return out;
}

// --- does the name on the report fit this person? ---
const nameTokens = s => String(s || '').toLowerCase().replace(/\b(mr|mrs|ms|miss|master|baby|dr|shri|smt|kum|prof)\b\.?/g, ' ').replace(/[^\p{L}\p{M} ]+/gu, ' ').split(/\s+/).filter(Boolean);
export function nameFits(report, person) {
  const a = nameTokens(report), b = nameTokens(person); if (!a.length || !b.length) return null;
  const hit = (x, ys) => ys.some(y => y === x || ((x.length === 1 || y.length === 1) && x[0] === y[0]));
  const [s, l] = a.length <= b.length ? [a, b] : [b, a]; const full = s.filter(x => x.length > 1 && l.includes(x)).length;
  return full > 0 && s.every(x => hit(x, l));
}
