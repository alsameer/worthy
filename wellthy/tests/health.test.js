import test from 'node:test';
import assert from 'node:assert/strict';
import * as H from '../health.js';
import { TESTS, matchTest, toMain, normUnit } from '../catalog.js';
import { readReport, redact, findDate, itemsToLines, findPage } from '../extract.js';

const R = (o, id = Math.random() + '') => ({ id, ...H.makeResult(o) });

test('every LOINC code has a valid check digit and is used once', () => {
  for (const t of TESTS) {
    const [n, c] = t.loinc.split('-'); let s = 0; [...n].reverse().forEach((d, i) => { let x = +d; if (i % 2 === 0) { x *= 2; if (x > 9) x -= 9; } s += x; });
    assert.equal((10 - s % 10) % 10, +c, t.key + ' ' + t.loinc);
  }
  assert.equal(new Set(TESTS.map(t => t.loinc)).size, TESTS.length);
});
test('names from different labs meet in one test', () => {
  for (const [n, k] of [['HbA1c', 'hba1c'], ['Glycated Haemoglobin', 'hba1c'], ['GLYCOSYLATED HEMOGLOBIN (HbA1c)', 'hba1c'], ['Cholesterol - HDL', 'hdl'], ['S. Creatinine', 'creatinine'], ['SGPT (ALT)', 'alt'], ['TSH - Ultrasensitive', 'tsh'], ['Haemoglobin', 'hb'], ['Total WBC Count', 'wbc'], ['Blood Urea Nitrogen (BUN)', 'bun'], ['Blood Urea', 'urea'], ['25-OH Vitamin D (Total)', 'vitd'], ['Chol/HDL Ratio', 'cholratio']]) assert.equal(matchTest(n), k, n);
});
test('look-alike names are not merged', () => {
  for (const n of ['Haemoglobin F', 'Urine creatinine', 'Creatinine, urine', 'Free PSA', 'Glucose, urine', 'Albumin urine', 'Something else']) assert.equal(matchTest(n), null, n);
  assert.notEqual(matchTest('MCHC'), matchTest('MCH')); assert.notEqual(matchTest('Non-HDL Cholesterol'), matchTest('HDL Cholesterol'));
});
test('units convert to the main unit, and unknown units do not', () => {
  const near = (a, b, e = 0.02) => assert.ok(Math.abs(a - b) <= Math.abs(b) * e, a + ' vs ' + b);
  near(toMain('glucose_f', 7, 'mmol/L'), 126); near(toMain('hba1c', 53, 'mmol/mol'), 7); near(toMain('creatinine', 88.4, 'µmol/L'), 1); near(toMain('plt', 2.5, 'lakhs/cumm'), 250); near(toMain('plt', 250000, '/cumm'), 250);
  near(toMain('wbc', 7800, 'cells/cu.mm'), 7.8); near(toMain('chol', 5.2, 'mmol/l'), 201); near(toMain('trig', 1.7, 'mmol/L'), 150.6); near(toMain('vitd', 75, 'nmol/L'), 30); near(toMain('b12', 148, 'pmol/L'), 200.5); near(toMain('ft4', 15, 'pmol/L'), 1.17); near(toMain('hb', 135, 'g/L'), 13.5); near(toMain('t3', 1.2, 'ng/mL'), 120);
  assert.equal(toMain('tsh', 2.5, 'mIU/L'), 2.5); assert.equal(toMain('tsh', 2.5, 'µIU/mL'), 2.5); assert.equal(toMain('hb', 13, 'mmol/L'), null); assert.equal(toMain('glucose_f', 100, ''), null);
  for (const u of ['10^3/µL', '10³/uL', 'x10^3/uL', 'thou/µL', '10^3/cumm', 'K/uL']) assert.equal(normUnit(u), '10^3/ul', u);
});
test('text results stay text, and comparisons keep their sign', () => {
  assert.deepEqual(H.parseValue('Negative'), { raw: 'Negative', num: null, op: '' }); assert.deepEqual(H.parseValue('<0.5'), { raw: '<0.5', num: 0.5, op: '<' }); assert.equal(H.parseValue('1,20,000').num, 120000); assert.equal(H.parseValue('12/80').num, null);
});
test('high and low come only from the lab range', () => {
  assert.equal(H.flagOf(R({ name: 'HbA1c', value: '7.2', unit: '%', rangeText: '4.0 - 5.6' })), 'H'); assert.equal(H.flagOf(R({ name: 'HbA1c', value: '7.2', unit: '%' })), ''); assert.equal(H.flagOf(R({ name: 'X', value: '30', rangeText: '> 40' })), 'L'); assert.equal(H.flagOf(R({ name: 'X', value: '<0.5', rangeText: '0.5 - 4' })), 'L'); assert.equal(H.flagOf(R({ name: 'X', value: '5.6', rangeText: 'up to 5.6' })), '');
});
test('two labs with different units make one chart, with originals kept (AC-07)', () => {
  const s = H.series([R({ name: 'Glucose Fasting', value: '126', unit: 'mg/dL', date: '2026-01-01', rangeText: '70-100' }), R({ name: 'FBS', value: '6.0', unit: 'mmol/L', date: '2026-06-01', rangeText: '3.9-5.5' }), R({ name: 'FBS', value: 'Haemolysed', date: '2026-07-01' })], 'glucose_f');
  assert.equal(s.points.length, 2); assert.equal(s.points[1].y, 108); assert.equal(s.points[1].r.value, '6.0'); assert.ok(s.points[1].converted); assert.equal(s.points[1].hi, 99.1); assert.equal(s.other.length, 1); assert.equal(H.change(s).diff, -18);
});
test('warnings before saving, including duplicates in another unit', () => {
  const a = R({ name: 'FBS', value: '126', unit: 'mg/dL', date: '2026-01-01' });
  assert.ok(H.checkResult(R({ name: 'Fasting glucose', value: '6.99', unit: 'mmol/L', date: '2026-01-01' }), [a], '2026-12-01').includes('Already saved'));
  assert.ok(H.checkResult(R({ name: 'HbA1c', value: '72', unit: '%', date: '2026-01-01' }), [], '2026-12-01').some(w => /decimal/.test(w)));
  assert.ok(H.checkResult(R({ name: 'HbA1c', value: '7', unit: '%', date: '2027-01-01' }), [], '2026-12-01').some(w => /future/.test(w)));
  assert.deepEqual(H.checkResult(R({ name: 'HbA1c', value: '7', unit: '%', date: '2026-01-01' }), [], '2026-12-01'), []);
});
test('a correction keeps the earlier value and the reason', () => {
  const a = R({ name: 'HbA1c', value: '72', unit: '%', date: '2026-01-01' }), b = H.edited(a, { ...a, value: '7.2' }, 'Typing mistake', 'me');
  assert.equal(b.value, '7.2'); assert.deepEqual(b.hist[0].prev, { value: '72' }); assert.equal(b.hist[0].reason, 'Typing mistake'); assert.equal(H.edited(a, { ...a }, '', 'me'), a);
});
test('dates: month ends, leap years and ages', () => {
  assert.equal(H.addMonths('2026-01-31', 1), '2026-02-28'); assert.equal(H.addMonths('2027-11-30', 3), '2028-02-29'); assert.equal(H.addMonths('2026-12-15', 1), '2027-01-15'); assert.equal(H.addDays('2026-12-31', 1), '2027-01-01'); assert.equal(H.age('2000-12-26', '2026-12-25'), 25); assert.equal(H.isDate('2026-02-30'), false);
});
test('a dose change keeps the earlier dose on the timeline (AC-09)', () => {
  const m = { type: 'medicine', brand: 'Metformin', strength: '500 mg', freq: 'daily', times: [{ t: '08:00', dose: '1 tablet' }], start: '2026-01-01' }, n = H.changeDose(m, { strength: '1000 mg' }, '2026-06-01', 'HbA1c');
  assert.equal(n.strength, '1000 mg'); assert.equal(n.courses[0].strength, '500 mg'); assert.equal(n.courses[0].to, '2026-05-31'); assert.equal(n.since, '2026-06-01'); assert.equal(n.start, '2026-01-01');
});
test('refill dates follow the dose and the days', () => {
  const m = { freq: 'daily', times: [{ t: '08:00', dose: '1 tablet' }, { t: '20:00', dose: '½ tablet' }], qty: 30, bought: '2026-06-01' };
  assert.equal(H.perDay(m), 1.5); assert.equal(H.runsOut(m), '2026-06-21'); assert.equal(H.runsOut({ ...m, freq: 'alternate' }), '2026-07-11'); assert.equal(H.runsOut({ ...m, freq: 'needed' }), null);
  assert.equal(H.dosesOn({ freq: 'alternate', times: [{ t: '08:00' }], start: '2026-06-01' }, '2026-06-02').length, 0); assert.equal(H.dosesOn({ freq: 'alternate', times: [{ t: '08:00' }], start: '2026-06-01' }, '2026-06-03').length, 1);
});
test('a test falls due from its last result (AC-10)', () => {
  const s = { type: 'schedule', name: 'HbA1c', test: 'hba1c', every: 3, unit: 'months', next: '2026-02-01', from: '2026-01-01' };
  assert.equal(H.dueDate(s, []), '2026-02-01'); assert.equal(H.dueDate(s, [R({ name: 'HbA1c', value: '7', date: '2025-06-01' })]), '2026-02-01'); assert.equal(H.dueDate(s, [R({ name: 'HbA1c', value: '7', date: '2026-02-10' })]), '2026-05-10'); assert.equal(H.dueDate({ ...s, next: '', last: '2026-01-31' }, []), '2026-04-30');
});
test('attention puts late things first, and reminder dates carry nothing but dates', () => {
  const recs = [R({ name: 'LDL', value: '160', unit: 'mg/dL', rangeText: '<100', date: '2026-05-01' }), { id: 's', type: 'schedule', name: 'HbA1c', every: 3, unit: 'months', last: '2026-02-01' }, { id: 'a', type: 'appointment', who: 'Dr A', date: '2026-06-10' }, { id: 'v', type: 'vaccination', name: 'Influenza', date: '2025-06-20', next: '2026-06-20' }];
  const a = H.attention(recs, '2026-06-01'); assert.deepEqual(a.map(x => x.k), ['schedule', 'appointment', 'vaccination', 'result']); assert.ok(a[0].late);
  assert.deepEqual(H.reminderDates(recs, 3, '2026-06-01'), ['2026-06-07', '2026-06-17']);
});
test('names on reports: initials, order and titles', () => {
  assert.equal(H.nameFits('Mr. RAVI KUMAR S', 'Ravi Kumar'), true); assert.equal(H.nameFits('S Ravi', 'Ravi Shankar'), true); assert.equal(H.nameFits('Mrs. Anita Rao', 'Ravi Rao'), false); assert.equal(H.nameFits('', 'Ravi'), null); assert.equal(H.nameFits('R K', 'Ravi Kumar'), false);
});

const REPORT = `Sunrise Diagnostics Laboratory
Patient Name : Mr. Ravi Kumar\tUHID : 998877
Age / Sex : 54 Y / Male\tRef. By : Dr. S Menon
Mobile: 98450 12345\tCollected On : 03/11/2026 08:10
Test Name\tResult\tUnit\tBiological Ref. Interval
Glycated Haemoglobin (HbA1c)\t7.2\t%\t4.0 - 5.6
Glucose Fasting\tH 131\tmg/dL\t74 - 106
SGPT (ALT)   42   U/L   < 41
Platelet Count\t2.45\tlakhs/cumm\t1.5 - 4.5
LDL Cholesterol\t\t0 - 100
TSH\t<0.01\tµIU/mL\t0.27 - 4.20
HBsAg\tNon Reactive
Serum Amylase\t65\tU/L\t28 - 100
Page 1 of 2
Contact us: help@sunrise.example`;
test('a digital report is read on the device', () => {
  const r = readReport(REPORT); assert.equal(r.patient, 'Mr. Ravi Kumar'); assert.equal(r.date, '2026-11-03'); assert.match(r.lab, /Sunrise/);
  const by = Object.fromEntries(r.items.map(i => [i.test || i.name, i]));
  assert.deepEqual([by.hba1c.value, by.hba1c.unit, by.hba1c.lo, by.hba1c.hi, by.hba1c.conf], ['7.2', '%', 4, 5.6, 'high']); assert.deepEqual([by.glucose_f.value, by.glucose_f.flag], ['131', 'H']); assert.deepEqual([by.alt.value, by.alt.unit, by.alt.hi], ['42', 'U/L', 41]);
  assert.equal(by.plt.value, '2.45'); assert.equal(by.tsh.value, '<0.01'); assert.equal(by.HBsAg.value, 'Non Reactive'); assert.equal(by.HBsAg.conf, 'low'); assert.equal(by['Serum Amylase'].conf, 'low'); assert.ok(!by.ldl, 'a blank value is not filled from the range'); assert.equal(r.items.length, 7);
});
test('personal details are removed before anything is sent', () => {
  const s = redact(REPORT, ['Ravi Kumar']); for (const x of ['Ravi', 'Kumar', '998877', 'Menon', '98450', 'help@']) assert.ok(!s.includes(x), x + ' is still there:\n' + s);
  for (const x of ['7.2', '4.0 - 5.6', '03/11/2026', 'Platelet Count']) assert.ok(s.includes(x), x + ' was lost');
});
test('dates are read day first', () => { assert.equal(findDate('05-Jan-2026'), '2026-01-05'); assert.equal(findDate('5/1/26'), '2026-01-05'); assert.equal(findDate('2026-01-05'), '2026-01-05'); assert.equal(findDate('45/13/2026'), ''); });
test('page items become lines with columns', () => {
  const it = (s, x, y, w) => ({ str: s, width: w, transform: [10, 0, 0, 10, x, y] });
  assert.deepEqual(itemsToLines([it('7.2', 200, 500.5, 15), it('Hb', 50, 500, 12), it('A1c', 62, 500, 15), it('Next', 50, 480, 20)]), ['HbA1c\t7.2', 'Next']);
});
test('each value remembers its page, and a page can be found again for an older draft', () => {
  const pages = ['Sunrise Labs\nHbA1c\t7.2\t%\t4.0 - 5.6', 'TSH\t2.1\tuIU/mL\t0.4 - 4.2\nHemoglobin\t13.5\tg/dL\t13.0 - 17.0'], r = readReport(pages); assert.deepEqual(r.items.map(i => [i.test, i.page]), [['hba1c', 1], ['tsh', 2], ['hb', 2]]);
  for (const i of r.items) assert.equal(findPage(pages, { ...i, page: undefined }), i.page);
  assert.equal(findPage(pages, { name: 'Hemoglobin', value: '13.5' }), 2); assert.equal(findPage(pages, { name: 'Hemoglobin', value: '3.5' }), 0); assert.equal(findPage([], { name: 'x', value: '1' }), 0);
});
test('a date printed under its label is found', () => {
  assert.equal(readReport('Registered On\tCollected On\tReported On\n01/11/2026\t02/11/2026\t03/11/2026').date, '2026-11-02'); assert.equal(readReport('Sample collected on\n02-Nov-2026 08:30 AM').date, '2026-11-02'); assert.equal(readReport('Report status\nDate of birth 02/11/1980').date, '');
});
