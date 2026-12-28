import test from 'node:test';
import assert from 'node:assert/strict';
import * as D from '../dental.js';
import { attention, reminderDates } from '../health.js';

const T = o => ({ type: 'dental', status: 'Done', teeth: ['16'], stamp: '', ...o }), own = o => ({ type: 'tooth', tooth: '16', on: [], off: [], stamp: '', ...o });
const marks = (...r) => D.toothState(r, '16').marks;

test('32 adult and 20 baby teeth, each with its own name', () => {
  assert.equal(D.TEETH.adult.length, 32); assert.equal(D.TEETH.baby.length, 20); const all = [...D.TEETH.adult, ...D.TEETH.baby]; assert.equal(new Set(all.map(D.toothName)).size, 52);
  assert.equal(D.toothName('16'), 'Upper right first molar'); assert.equal(D.toothName('33'), 'Lower left canine'); assert.equal(D.toothName('48'), 'Lower right wisdom tooth'); assert.equal(D.toothName('75'), 'Lower left baby second molar');
  for (const t of ['19', '56', '00', '91', '1', '']) assert.equal(D.isTooth(t), false, t);
});
test('finished treatments mark the tooth, planned ones do not', () => {
  assert.deepEqual(marks(T({ kind: 'Filling', date: '2026-01-01' })), ['filled']); assert.deepEqual(marks(T({ kind: 'Cleaning', date: '2026-01-01' })), []);
  const s = D.toothState([T({ kind: 'Crown', status: 'Planned', date: '' })], '16'); assert.deepEqual(s.marks, []); assert.equal(s.tone, 'planned'); assert.equal(D.stateText(s), 'Crown planned');
  assert.equal(D.toothState([T({ kind: 'Filling', date: '2026-01-01' })], '17').tone, '');
});
test('a filling settles an earlier cavity but not a later one', () => {
  const cavity = own({ on: ['cavity'], date: '2026-02-01' });
  assert.deepEqual(marks(cavity, T({ kind: 'Filling', date: '2026-03-01' })), ['filled']); assert.deepEqual(marks(cavity, T({ kind: 'Filling', date: '2026-01-01' })), ['cavity', 'filled']);
  assert.deepEqual(marks({ ...cavity, stamp: '2026-02-01T09' }, T({ kind: 'Filling', date: '2026-02-01', stamp: '2026-02-01T10' })), ['filled']);
});
test('an extraction replaces everything before it, an implant replaces the gap, a bridge covers it', () => {
  const l = [T({ kind: 'Root canal', date: '2020-01-01' }), T({ kind: 'Crown', date: '2020-02-01' }), T({ kind: 'Extraction', date: '2024-01-01' })];
  assert.deepEqual(marks(...l.slice(0, 2)), ['rct', 'crown']); assert.deepEqual(marks(...l), ['missing']); assert.deepEqual(marks(...l, T({ kind: 'Implant', date: '2025-01-01' })), ['implant']);
  const b = D.toothState([...l, T({ kind: 'Bridge', date: '2025-01-01' })], '16'); assert.deepEqual(b.marks, ['bridge', 'missing']); assert.equal(b.tone, 'treated');
});
test('only the difference from the treatments is stored, so deleting a wrong one undoes its mark', () => {
  const f = T({ kind: 'Filling', date: '2026-01-01' }), o = D.ownMarks([f], '16', ['filled', 'sensitive']); assert.deepEqual(o, { on: ['sensitive'], off: [] });
  assert.deepEqual(marks(own({ ...o, date: '2026-02-01' })), ['sensitive']); const p = D.ownMarks([f], '16', []); assert.deepEqual(p, { on: [], off: ['filled'] }); assert.deepEqual(marks(f, own({ ...p, date: '2026-02-01' })), []);
  assert.throws(() => D.ownMarks([], '16', ['ok', 'cavity']), /healthy/); assert.throws(() => D.ownMarks([], '16', ['missing', 'filled']), /missing/); assert.deepEqual(D.ownMarks([], '16', ['missing', 'bridge']).on, ['missing', 'bridge']);
});
test('two devices with a record for the same tooth: the later one counts', () => assert.deepEqual(marks(own({ on: ['pain'], date: '2026-01-01' }), own({ on: ['loose'], date: '2026-01-05' })), ['loose']));

const set = { type: 'aligner', id: 'a', status: 'Active', total: 24, days: 14, log: [{ what: 'tray', n: 6, date: '2026-06-01' }, { what: 'attachment', date: '2026-06-20' }, { what: 'tray', n: 7, date: '2026-06-15' }] };
test('aligners: the current one, the next change and the expected end', () => {
  const s = D.alignerState(set, '2026-06-20'); assert.equal(s.n, 7); assert.equal(s.day, 6); assert.equal(s.next, '2026-06-29'); assert.equal(s.late, false); assert.equal(s.finish, '2027-02-22');
  assert.equal(D.alignerState(set, '2026-06-30').late, true); const done = D.alignerState({ ...set, status: 'Finished' }, '2026-06-30'); assert.equal(done.next, null); assert.equal(done.pct, 100); assert.equal(D.alignerState({ ...set, log: [] }).n, 0);
  // Told to go back to an earlier one on the same day it was changed
  assert.equal(D.alignerState({ ...set, log: [...set.log, { what: 'tray', n: 6, date: '2026-06-15' }] }).n, 6);
});
test('aligner changes are checked', () => {
  D.checkTray(set, 8, '2026-06-20', '2026-06-20'); for (const [n, d] of [[25, '2026-06-20'], [0, '2026-06-20'], [7.5, '2026-06-20'], [8, '2026-06-21'], [8, ''], [7, '2026-06-15']]) assert.throws(() => D.checkTray(set, n, d, '2026-06-20'), `${n} ${d}`);
});
test('an aligner change shows on Home and in the reminder dates, and stops when paused', () => {
  assert.equal(attention([set], '2026-06-25').length, 0); const [a] = attention([set], '2026-06-28'); assert.equal(a.title, 'Change to aligner 8'); assert.equal(a.late, false); assert.equal(attention([set], '2026-07-02')[0].late, true);
  assert.deepEqual(reminderDates([set], 3, '2026-06-20'), ['2026-06-26']); assert.deepEqual(reminderDates([{ ...set, status: 'Paused' }], 3, '2026-06-20'), []);
  assert.equal(attention([{ ...set, total: 7 }], '2026-06-28')[0].title, 'Last aligner is complete');
});
test('costs: this year, all time, still to pay and planned, by currency', () => {
  assert.equal(D.amount('₹1,20,000'), 120000); assert.equal(D.amount(''), null); assert.equal(D.amount('0'), 0); assert.throws(() => D.amount('abc')); assert.throws(() => D.amount('-5'));
  const c = D.costs([T({ cost: 5000, paid: 2000, date: '2026-02-01' }), T({ cost: 3000, date: '2025-02-01' }), T({ cost: 9000, status: 'Planned', date: '' }), { ...set, cost: 200000, paid: 50000, start: '2026-01-01' }, T({ cost: 100, cur: 'USD', date: '2026-01-01' })], '2026-06-01');
  assert.deepEqual(c, [{ cur: 'INR', total: 208000, year: 205000, due: 153000, planned: 9000 }, { cur: 'USD', total: 100, year: 100, due: 0, planned: 0 }]);
  assert.equal(D.unpaid({ cost: 100 }), null); assert.equal(D.unpaid({ cost: 100, paid: 30, insured: 50 }), 20); assert.equal(D.money(120000), '₹1,20,000');
});
