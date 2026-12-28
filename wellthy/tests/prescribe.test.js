import test from 'node:test';
import assert from 'node:assert/strict';
import { readPrescription, courseEnd, pdfLines, wordRows } from '../prescribe.js';

const read = (s, on = '2026-12-28') => readPrescription(s.trim().split('\n').map(text => ({ text, page: 1 })), on), one = s => { const r = read(s); assert.equal(r.items.length, 1, s + ' -> ' + JSON.stringify(r.items.map(i => i.brand))); return r.items[0]; };
const short = i => [i.brand, i.strength, i.form, i.times.map(t => `${t.dose}@${t.t}`).join('+'), i.freq, i.food, (i.days || []).join('')].join(' | ');

test('one-line medicines, as Indian doctors print them', () => {
  for (const [s, want] of [
    ['1. Tab. Metformin 500 mg 1-0-1 x 30 days After food', 'Metformin | 500 mg | Tablet | 1 tablet@08:00+1 tablet@20:00 | daily | After food | 30d'],
    ['TAB AUGMENTIN 625 DUO  1-0-1  5 Days', 'AUGMENTIN 625 DUO |  | Tablet | 1 tablet@08:00+1 tablet@20:00 | daily |  | 5d'],
    ['Cap Omez 20mg OD before breakfast', 'Omez | 20 mg | Capsule | 1 capsule@08:00 | daily | Before food | '],
    ['Syp. Ascoril 5 ml TDS x 5 days', 'Ascoril |  | Syrup | 5 ml@08:00+5 ml@14:00+5 ml@20:00 | daily |  | 5d'],
    ['T. Dolo 650 mg SOS for fever', 'Dolo | 650 mg | Tablet | 1 tablet@ | needed |  | '],
    ['Tab Ecosprin 75mg 0-1-0 pc', 'Ecosprin | 75 mg | Tablet | 1 tablet@14:00 | daily | After food | '],
    ['Cap. Uprise D3 60K once a week x 8 weeks', 'Uprise D3 | 60K | Capsule | 1 capsule@08:00 | weekly |  | 8w'],
    ['Tab Eltroxin 50 mcg 1-0-0 empty stomach', 'Eltroxin | 50 mcg | Tablet | 1 tablet@08:00 | daily | Empty stomach | '],
    ['Tab. Atorva 10 mg HS', 'Atorva | 10 mg | Tablet | 1 tablet@22:00 | daily |  | '],
    ['Inj. Huminsulin 30/70 10-0-8 units before food', 'Huminsulin 30/70 |  | Injection | 10 units@08:00+8 units@20:00 | daily | Before food | '],
    ['Tab Wysolone 5 mg ½-0-½ alternate days', 'Wysolone | 5 mg | Tablet | ½ tablet@08:00+½ tablet@20:00 | alternate |  | '],
    ['Metformin 500mg SR Tablet 1 + 0 + 1', 'Metformin SR | 500 mg | Tablet | 1 tablet@08:00+1 tablet@20:00 | daily |  | '],
    ['Tab Pan 40 mg 1 tablet daily x 2 weeks', 'Pan | 40 mg | Tablet | 1 tablet@08:00 | daily |  | 2w'],
    ['Moxifloxacin eye drops 0.5% 1 drop 4 times a day', 'Moxifloxacin | 0.5% | Drops | 1 drop@08:00+1 drop@12:00+1 drop@16:00+1 drop@20:00 | daily |  | '],
  ]) { const i = one(s); assert.equal(short(i), want); assert.deepEqual(i.warn, [], s); }
});
test('a clinic print-out, with the instructions under each medicine', () => {
  const r = read(`
City Care Clinic
Dr. Asha Menon MBBS, MD (General Medicine)
Reg No: 12345   Mob: 98450 12345
Name: Mr. Ravi Kumar	Age: 52 / M	Date: 12-Dec-2026
BP: 130/80 mmHg	Pulse: 78	Weight: 74 kg
Diagnosis: Type 2 diabetes
Rx
	Medicine	Dosage	Timing - Freq. - Duration
1)	TAB. GLYCOMET GP 1	1 - 0 - 1	Before Food - Daily - 30 Days (Tot: 60 Tab)
	Composition: Metformin 500 MG + Glimepiride 1 MG
2)	CAP. BECOSULES	0 - 1 - 0	After Food - Daily - 30 Days
3)	TAB. AZEE 500 MG	1 Morning	After Food - 3 Days
4)	SYP. GRILINCTUS 100 ML
	Take 10 ml three times a day for 5 days
Advice: Walk 30 minutes a day. Avoid sweets
Tests: HbA1c, Lipid profile
Next visit: 12-Jan-2027`);
  assert.equal(r.patient, 'Mr. Ravi Kumar'); assert.equal(r.doctor, 'Dr. Asha Menon'); assert.equal(r.date, '2026-12-12');
  assert.deepEqual(r.items.map(short), ['GLYCOMET GP 1 |  | Tablet | 1 tablet@08:00+1 tablet@20:00 | daily | Before food | 30d', 'BECOSULES |  | Capsule | 1 capsule@14:00 | daily | After food | 30d', 'AZEE | 500 MG | Tablet | 1 tablet@08:00 | daily | After food | 3d', 'GRILINCTUS |  | Syrup | 10 ml@08:00+10 ml@14:00+10 ml@20:00 | daily |  | 5d']);
  assert.equal(r.items[0].generic, 'Metformin 500 MG + Glimepiride 1 MG'); assert.deepEqual(r.items.map(i => i.warn.length), [0, 0, 0, 0]);
});
test('nothing is made up: a missing or odd timing is left empty and marked', () => {
  let i = one('Tab. Shelcal 500'); assert.deepEqual(i.times, []); assert.match(i.warn.join(), /No timing/);
  i = one('Tab. Risedronate 150 mg once a month'); assert.deepEqual(i.times, []); assert.match(i.warn.join(), /cannot be kept/);
  i = one('Tab. Folitrax 7.5 mg twice a week'); assert.deepEqual(i.times, []); assert.match(i.warn.join(), /cannot be kept/);
  i = one('Tab. Glycomet 500 mg BD TDS'); assert.match(i.warn.join(), /More than one timing/);
  i = one('Tab. Telma 40 mg l-O-O'); assert.match(i.warn.join(), /hard to tell/);
  i = one('Tab. Wysolone 10 mg 1-0-0 x 5 days then reduce'); assert.match(i.warn.join(), /cannot be kept/);
});
test('other lines on a prescription are not taken for medicines', () => {
  assert.deepEqual(read(`Date: 12-10-26\nBP 120/80 mmHg\nTiming: 10 am - 1 pm\nPh: 080-2345-6789\nAllergies: Tab. Penicillin 500 mg\nAdvice: drink 2 litres water daily\nHbA1c 7.2 %\nReview after 5 days\n12-10-2026\nReg 45-2-1\nMon to Sat 9-1`).items.map(i => i.brand), []);
});
test('words the picture reader was unsure of are marked, and scribble is dropped', () => {
  const w = (text, conf) => ({ text, conf }), r = readPrescription([{ text: 'Tab. Telma 40 mg 1-0-0', page: 2, box: [0, .1, 1, .2], words: [w('Tab.', 95), w('Telma', 52), w('40', 96), w('mg', 95), w('1-0-0', 93)] }, { text: 'Tab xqz 1-0-1', words: [w('Tab', 40), w('xqz', 12), w('1-0-1', 30)] }], '2026-12-28');
  assert.equal(r.items.length, 1); assert.match(r.items[0].warn[0], /Hard to read: “Telma”/); assert.equal(r.items[0].page, 2);
});
test('the last day of a course', () => { assert.equal(courseEnd('2026-12-28', [5, 'd']), '2027-01-01'); assert.equal(courseEnd('2026-12-28', [2, 'w']), '2027-01-10'); assert.equal(courseEnd('2026-01-31', [1, 'm']), '2026-02-27'); assert.equal(courseEnd('2026-12-28', null), ''); });
test('PDF text keeps its place on the page', () => { const [l] = pdfLines([{ str: '1-0-1', width: 30, transform: [10, 0, 0, 10, 300, 400] }, { str: 'Tab. Pan', width: 50, transform: [10, 0, 0, 10, 50, 400] }], 600, 800, 3); assert.equal(l.text, 'Tab. Pan\t1-0-1'); assert.equal(l.page, 3); assert.ok(l.box[1] > .48 && l.box[3] < .52); });
test('“Daily” alone does not say how many times a day', () => { const i = one('1) TAB. GLYCOMET GP 1	Before Food - Daily - 30 Days'); assert.deepEqual(i.times, []); assert.match(i.warn.join(), /No timing/); });
test('lines of a medicine whose name was missed do not pass quietly as part of the one above', () => {
  let r = read('1) CAP. BECOSULES\t0-1-0 - 30 Days\n10 MG\t0-0-1 - 10 Days'); assert.match(r.items[0].warn.join(), /another medicine/);
  r = read('1. Tab. Pan 40 mg 1-0-0\n3. Tab. Telma 40 mg 1-0-0'); assert.equal(r.missed, true); r = read('1. Tab. Pan 40 mg 1-0-0\n2. Tab. Telma 40 mg 1-0-0'); assert.equal(r.missed, false); r = read('1-0-1 x 5 days'); assert.equal(r.missed, true);
});
test('a syrup without an amount is marked', () => assert.match(one('Syp. Ascoril TDS').warn.join(), /amount/));
test('columns of a leaning page are put back into rows', () => {
  const w = (text, x, y) => ({ text, conf: 95, box: [x, y + x * .05, x + .08, y + x * .05 + .02] }), rows = wordRows([[w('TAB.', .1, .2), w('PAN', .2, .2), w('40', .3, .2)], [w('CAP.', .1, .25), w('OMEZ', .2, .25), w('20', .3, .25)], [w('1-0-0', .7, .2)], [w('0-0-1', .7, .25)]]);
  assert.deepEqual(rows.map(r => r.map(x => x.text).join(' ')), ['TAB. PAN 40 1-0-0', 'CAP. OMEZ 20 0-0-1']);
});
test('two prescriptions in one go are pointed out, and an unread number is not a missing medicine', () => {
  const a = { text: 'Date: 12/12/2026', page: 1 }, b = { text: 'Date: 20/12/2026', page: 2 }; assert.equal(readPrescription([a, b], '2026-12-28').mixed, true); assert.equal(readPrescription([a, a], '2026-12-28').mixed, false);
  assert.equal(read('Tab. Pan 40 mg 1-0-0\nTab. Telma 40 mg 1-0-0\n3) Cap. Omez 20 mg 1-0-0').missed, false);
});
