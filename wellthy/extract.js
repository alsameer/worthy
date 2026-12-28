// Reads a lab report's text on the device, and removes personal details before anything is offered to AI. No network here.
import { matchTest, KNOWN_UNITS, normUnit, TEST, toMain, unitLabel } from './catalog.js';
import { parseRange, parseValue, isDate } from './health.js';

// pdf.js text items -> lines, with a tab where the page had a column gap, and where each line sits on the page
export function pageLines(items) {
  const rows = [];
  for (const it of items) {
    if (!it.str?.trim()) continue; const x = it.transform[4], y = it.transform[5], h = Math.abs(it.transform[3]) || it.height || 10;
    let row = rows.find(r => Math.abs(r.y - y) < Math.min(h, r.h) * 0.45); if (!row) rows.push(row = { y, h, c: [] }); row.c.push({ x, w: it.width, s: it.str, h });
  }
  return rows.sort((a, b) => b.y - a.y).map(r => { let out = '', end = null; for (const c of r.c.sort((a, b) => a.x - b.x)) { const gap = end == null ? 0 : c.x - end; out += (end == null ? '' : gap > c.h * 0.9 ? '\t' : gap > c.h * 0.12 ? ' ' : '') + c.s; end = c.x + c.w; } return { text: out.replace(/ *\t */g, '\t').trim(), y: r.y, h: r.h }; });
}
export const itemsToLines = items => pageLines(items).map(l => l.text);
export const shownLine = l => l.replace(/ {3,}/g, '\t').trim().replace(/\t/g, '   ');      // a line as it is kept with a value
// The page a value was printed on: the page with its exact line, else the first with its name and value on one line. 0 when not found.
export function findPage(pages, item) {
  const lines = pages.map(p => p.split('\n').map(shownLine)), has = f => lines.findIndex(l => l.some(f)) + 1, low = s => String(s || '').toLowerCase().replace(/\s+/g, ' ').trim(), n = low(item.name), v = low(item.value);
  return (item.line && has(l => l === item.line)) || (n && v && has(l => { const x = low(l), i = x.indexOf(n); return i >= 0 && x.slice(i + n.length).split(' ').includes(v); })) || 0;
}
const MONTHS = 'jan feb mar apr may jun jul aug sep oct nov dec'.split(' ');
export function findDate(s) {
  let m = String(s).match(/\b(\d{1,2})[\/\-. ](\d{1,2})[\/\-. ](\d{4}|\d{2})\b/), y, mo, d;
  if (m) [d, mo, y] = [m[1], m[2], m[3]]; else if ((m = String(s).match(/\b(\d{4})-(\d{2})-(\d{2})\b/))) [y, mo, d] = m.slice(1);
  else if ((m = String(s).match(/\b(\d{1,2})[\/\-. ]*([a-z]{3})[a-z]*[\/\-., ]*(\d{4}|\d{2})\b/i))) { mo = MONTHS.indexOf(m[2].toLowerCase()) + 1; d = m[1]; y = m[3]; }
  if (!y || !+mo) return ''; if (String(y).length === 2) y = '20' + y; const r = `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`; return isDate(r) ? r : '';
}
const NAME = /(?:patient(?:'s)?\s*name|name\s*of\s*patient|pt\.?\s*name|^name)\s*[:\-]?\s*\t?\s*([^\t|:]{2,60})/i;
const UNIT = /^(?:%|[a-zµμ\d^x×*.\s⁰¹²³⁴-⁹]*\/[a-zµμ\d.^²\/\s³]+|f\s?l|pg|secs?|seconds|ratio|mg%|gm?%|mm\s?1st\s?(?:hr|hour))$/i;
const isUnit = s => KNOWN_UNITS.has(normUnit(s)) && UNIT.test(s.trim()), RANGE = /(?:\d[\d.,]*\s*(?:-|–|—|to)\s*\d[\d.,]*)|(?:(?:<|>|≤|≥)=?\s*\d[\d.,]*)|(?:(?:up\s*to|upto|less than|more than|below|above)\s*\d[\d.,]*)/i;
const QUAL = /^(negative|positive|non[- ]?reactive|reactive|nil|absent|present(?: \(\++\))?|trace|normal|not detected|detected|clear|[o0ab]{1,2}\s*(?:positive|negative))$/i;
const NOT_TEST = /^(page|age|date|sex|gender|ref|reg|sample|collected|received|report|lab|bill|phone|tel|mobile|pin|patient|barcode|uhid|mrn|address|email|printed|registered|method|note|interpretation|comment)/i;

function parseLine(line) {
  const cells = line.split('\t').map(s => s.trim()).filter(Boolean); let name, rest;
  if (cells.length > 1) { name = cells[0]; rest = cells.slice(1); if (/^\d+\.?$/.test(name)) name = rest.shift() || ''; }
  else { const m = line.match(/^(.*?[a-z)\]%])\s*[:\-]?\s+((?:[<>≤≥]=?\s*)?\d[\d,]*(?:\.\d+)?\b.*)$/i); if (!m) return null; name = m[1]; rest = [m[2]]; }
  name = name.replace(/^\d+[.)]\s*/, '').replace(/[:\-*\s]+$/, ''); if (!/[a-z]{1}/i.test(name) || name.length > 70 || NOT_TEST.test(name)) return null;
  // break the remaining cells into value, printed flag, unit and range
  let value = '', unit = '', flag = '', range = '', pool = rest.slice();
  for (let i = 0; i < pool.length; i++) {
    let c = pool[i]; if (!c) continue;
    if (!value) {
      const f = c.match(/^\*?\s*(H|L|HIGH|LOW)\s*\*?$/i); if (f) { flag = f[1][0].toUpperCase(); continue; }
      if (QUAL.test(c)) { value = c; continue; }
      const m = c.match(/^\*?\s*(H|L)?\s*((?:<=?|>=?|≤|≥)?\s*\d[\d,]*(?:\.\d+)?)(?![\d/])\s*(.*)$/); if (!m) { if (i === 0) return null; continue; }
      if (/^\s*(?:-|–|to)\s*\d/i.test(m[3])) return null;       // a range before any value: the value cell is blank
      if (m[1]) flag = m[1]; value = m[2].replace(/\s/g, ''); c = m[3].trim(); if (!c) continue;
    }
    const f = c.match(/^\*?\s*(H|L|HIGH|LOW)\b\s*\*?/i); if (f && !isUnit(c)) { flag = flag || f[1][0].toUpperCase(); c = c.slice(f[0].length).trim(); }
    if (!range) { const r = c.match(RANGE); if (r) { range = r[0]; const before = c.slice(0, r.index).trim(), after = c.slice(r.index + r[0].length).trim(); if (!unit) for (const u of [before, after, before.replace(/\s*[(\[]\s*$/, '')]) if (u && isUnit(u)) { unit = u; break; } continue; } }
    if (!unit && isUnit(c)) unit = c; else if (!unit) { const w = c.split(/\s+/)[0]; if (isUnit(w)) unit = w; }
  }
  return value ? { name, value, unit, flag, rangeText: range } : null;
}

// The date for the label in `line`, when the date is printed below it instead of beside it
const dateBelow = (line, next, label) => { const a = line.split('\t'), b = String(next || '').split('\t'), i = a.findIndex(c => label.test(c)); return a.length === b.length ? findDate(b[i]) : b.length === 1 && b[0].length < 30 ? findDate(b[0]) : ''; };
// Takes the text of each page, or one text
export function readReport(text) {
  const lines = [].concat(text).flatMap((p, i) => String(p).split(/\r?\n/).map(l => ({ l: l.replace(/ {3,}/g, '\t').trim(), page: i + 1 }))).filter(x => x.l), out = { patient: '', lab: '', date: '', items: [] }, seen = new Set(); let best = 0;
  for (const [n, { l, page }] of lines.entries()) {
    if (!out.patient) { const m = l.match(NAME); if (m) out.patient = m[1].replace(/\b(age|sex|gender|dob|uhid|ref|reg|sample)\b.*$/i, '').trim(); }
    if (!out.lab && /\b(diagnostics?|laborator(?:y|ies)|labs?|patholog(?:y|ies)|path ?labs|hospitals?|healthcare|clinic)\b/i.test(l) && l.length < 80 && !/:/.test(l)) out.lab = l.split('\t')[0];
    const w = /collect|sample\s*(?:date|drawn|taken)/i.test(l) ? 3 : /report(?:ed)?\s*(?:on|date|time)|date/i.test(l) && !/birth|dob|print/i.test(l) ? 2 : 0;
    if (w > best) { const m = l.match(/(?:collect|sample|report|date)[^]*$/i), d = findDate(m ? m[0] : l) || dateBelow(l, lines[n + 1]?.l, w === 3 ? /collect|sample/i : /report|date/i); if (d) { out.date = d; best = w; } }
    const p = parseLine(l); if (!p) continue;
    const test = matchTest(p.name); if (!test && !(p.unit && p.rangeText) && !QUAL.test(p.value)) continue;
    if (!test && QUAL.test(p.value) && p.name.split(' ').length > 6) continue;
    const k = (test || p.name.toLowerCase()) + '|' + p.value; if (seen.has(k)) continue; seen.add(k);
    const t = TEST[test], v = parseValue(p.value), m = t && v.num != null ? toMain(test, v.num, p.unit) : null;
    // Sure only when the name, unit and range all make sense together
    const sure = !!(t && v.num != null && m != null && m >= t.lo && m <= t.hi && p.rangeText);
    out.items.push({ ...p, unit: KNOWN_UNITS.has(normUnit(p.unit)) ? unitLabel(p.unit) || p.unit : p.unit, test: test || '', ...parseRange(p.rangeText), conf: sure ? 'high' : 'low', line: shownLine(l), page });
  }
  return out;
}

// Takes out what identifies the person. The result is shown for checking and editing before it is sent.
export function redact(text, names = []) {
  let s = String(text); const found = (s.match(new RegExp(NAME.source, 'im')) || [])[1];
  s = s.split('\n').map(l => l.split('\t').map(c => /^\s*(?:patient(?:'s)?\s*(?:name|id|no)|pt\.?\s*name|name|address|addr|uhid|mrn|mr\s*no|ip\s*no|op\s*no|reg(?:istration|n|\.)?\s*(?:no|id|number)|lab\s*(?:id|no)|visit\s*(?:id|no)|sample\s*(?:id|no)|sid|barcode|bill\s*no|order\s*(?:id|no)|aadhaar|abha|passport|dob|date\s*of\s*birth|ref(?:erred|\.)?\s*(?:by|dr|doctor)|consultant|doctor|phone|mobile|tel|contact|email)\b/i.test(c) ? '[removed]' : c).join('\t')
    .replace(/(\[removed\])\t[^\t]*(?=\t|$)/, (m, a) => /collect|report|result/i.test(m) ? m : a)).join('\n');
  s = s.replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, '[email]').replace(/https?:\/\/\S+/g, '[link]').replace(/(?:\+?91[\s-]?)?\b[6-9]\d{4}[\s-]?\d{5}\b/g, '[phone]').replace(/\b\d{4}[\s-]?\d{4}[\s-]?\d{4}\b/g, '[number]').replace(/\b\d{9,}\b/g, '[number]').replace(/\b(?:dr|mr|mrs|ms|smt|shri)\.?\s+[A-Z][\w.]*(?:\s+[A-Z][\w.]*){0,3}/gi, '[name]');
  const tok = [...new Set([...names, found || ''].flatMap(n => String(n).split(/[^\p{L}\p{M}]+/u)).filter(w => w.length > 2 && !/^(mrs?|miss|master|baby|age|sex|years?|male|female)$/i.test(w)))];
  for (const w of tok) s = s.replace(new RegExp(`(?<![\\p{L}\\p{M}])${w}(?![\\p{L}\\p{M}])`, 'giu'), '[name]');
  return s;
}
