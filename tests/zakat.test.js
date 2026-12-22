import test from 'node:test';
import assert from 'node:assert/strict';
import { calcZakat, DEFAULT_RULES, PRESETS, checkDates, planStatus, planTotals, nisabValue, addDays, activePlan, dueReminders, hijri } from '../zakat.js';

const rates = { fx: {}, metal: { gold: 12500, silver: 150, platinum: 3300 }, premium: { gold: 0, silver: 0 }, over: {} };
const a = (id, cat, sub, rupees, extra = {}) => ({ id, kind: 'asset', cat, sub, name: id, method: 'manual', amount: rupees * 100, cur: 'INR', share: 100, ...extra });
const l = (id, cat, sub, rupees, extra = {}) => ({ id, kind: 'liability', cat, sub, name: id, method: 'manual', amount: rupees * 100, cur: 'INR', share: 100, ...extra });
const calc = (rules = {}, overrides = {}) => ({ rules: { ...DEFAULT_RULES(), ...rules }, overrides });

test('silver nisab uses 612.36 g at the version rate', () => {
  assert.equal(nisabValue(DEFAULT_RULES(), rates), Math.round(612.36 * 150 * 100));
  assert.equal(nisabValue({ ...DEFAULT_RULES(), nisab: 'gold' }, rates), Math.round(87.48 * 12500 * 100));
});
test('2.5% of net zakatable wealth above nisab; group figures add up', () => {
  const v = { rates, items: [a('c', 'Cash and bank', 'Savings account', 100000), a('g', 'Gold and precious metals', 'Gold coins / bars', 50001), a('h', 'Vehicles', 'Car', 900000), l('cc', 'Personal and consumer credit', 'Credit card outstanding', 10000)] };
  const r = calcZakat(v, calc());
  assert.equal(r.totals.zakatable, 150001 * 100); assert.equal(r.totals.deduct, 10000 * 100);
  assert.equal(r.totals.due, Math.round(140001 * 100 * 0.025));
  assert.equal(r.groups.reduce((s, g) => s + g.zakat, 0), r.totals.due);
});
test('below nisab means nothing due', () => {
  const r = calcZakat({ rates, items: [a('c', 'Cash and bank', 'Savings account', 50000)] }, calc());
  assert.equal(r.totals.above, false); assert.equal(r.totals.due, 0);
});
test('jewellery follows the school preset and can be overridden', () => {
  const v = { rates, items: [a('j', 'Gold and precious metals', 'Gold jewellery', 500000)] };
  assert.equal(calcZakat(v, calc(PRESETS.hanafi)).totals.zakatable, 500000 * 100);
  assert.equal(calcZakat(v, calc(PRESETS.shafii)).totals.zakatable, 0);
  assert.equal(calcZakat(v, calc(PRESETS.shafii, { j: 50 })).totals.zakatable, 250000 * 100);
});
test('EMI loans deduct 12 instalments only, capped at the balance', () => {
  const v = { rates, items: [a('c', 'Cash and bank', 'Savings account', 1000000), l('h', 'Home and property loans', 'Home loan', 4000000, { emi: '30000' }), l('s', 'Vehicle loans', 'Car loan', 100000, { emi: '30000' })] };
  assert.equal(calcZakat(v, calc()).totals.deduct, (360000 + 100000) * 100);
  assert.equal(calcZakat(v, calc({ deduction: 'full' })).totals.deduct, 4100000 * 100);
  assert.equal(calcZakat(v, calc({ deduction: 'none' })).totals.deduct, 0);
});
test('personal property, vehicles and homes are exempt', () => {
  const v = { rates, items: [a('p', 'Real estate', 'Primary home', 9e6), a('v', 'Vehicles', 'Car', 1e6), a('e', 'Personal property', 'Electronics', 1e5)] };
  assert.equal(calcZakat(v, calc()).totals.zakatable, 0);
});

const plan = (id, start, end, extra = {}) => ({ id, name: id, versionId: 'v1', start, end, lines: [], payments: [], ...extra });
test('overlapping plan dates are rejected, back-to-back is fine', () => {
  const plans = [plan('A', '2027-03-01', '2028-02-20')];
  assert.ok(checkDates(plan('B', '2027-12-01', '2028-06-01'), plans).clash);
  assert.ok(checkDates(plan('B', '2028-02-20', '2028-06-01'), plans).clash, 'inclusive end date');
  assert.deepEqual(checkDates(plan('B', '2028-02-21', '2029-02-10'), plans), {});
  assert.ok(checkDates(plan('B', '2026-01-01', '2027-03-01'), plans).clash);
  assert.ok(checkDates(plan('B', '2027-04-01', '2027-05-01'), plans).clash, 'fully inside');
  assert.ok(checkDates(plan('B', '2026-01-01', '2030-01-01'), plans).clash, 'fully around');
});
test('editing a plan does not clash with itself; closed plans still hold their dates; drafts are ignored', () => {
  const plans = [plan('A', '2027-03-01', '2028-02-20', { closed: true }), plan('D', null, null, { versionId: null })];
  assert.deepEqual(checkDates(plan('A', '2027-03-05', '2028-02-10'), plans), {});
  assert.ok(checkDates(plan('B', '2027-06-01', '2027-07-01'), plans).clash);
  assert.deepEqual(checkDates(plan('B', '2029-01-01', '2029-12-01'), plans), {});
  assert.ok(checkDates(plan('B', '2029-02-01', '2029-01-01'), plans).error);
  assert.ok(checkDates({ id: 'x' }, plans).error);
});
test('status and the single active plan', () => {
  const ps = [plan('A', '2027-03-01', '2028-02-20'), plan('B', '2028-02-21', '2029-02-10'), plan('C', null, null, { versionId: null })];
  assert.equal(planStatus(ps[0], '2027-06-01'), 'Active'); assert.equal(planStatus(ps[1], '2027-06-01'), 'Upcoming');
  assert.equal(planStatus(ps[0], '2028-03-01'), 'Ended'); assert.equal(planStatus(ps[2], '2027-06-01'), 'Draft');
  assert.equal(activePlan(ps, '2028-03-01').id, 'B'); assert.equal(addDays('2027-03-01', 354), '2028-02-18');
});
test('plan totals: sadaqah and interest never reduce the Zakat balance', () => {
  const p = plan('A', '2027-03-01', '2028-02-20', { lines: [{ id: 'l1', purpose: 'orphanage', planned: 20000 }, { id: 'l2', purpose: 'interest', planned: 10000 }], payments: [{ id: 'p1', lineId: 'l1', amount: 4500 }, { id: 'p2', lineId: 'l2', amount: 9500 }, { id: 'p3', lineId: null, amount: 1000 }] });
  const t = planTotals(p, 120000);
  assert.deepEqual([t.net, t.paid, t.planned, t.remaining, t.toPlan, t.other], [120000, 5500, 20000, 114500, 100000, 9500]);
  assert.equal(planTotals({ ...p, carryIn: -500 }, 120000).net, 119500);
});
test('reminders appear only for lines with a balance and a quiet period', () => {
  const p = plan('A', '2027-03-01', '2028-02-20', { lines: [{ id: 'l1', purpose: 'poor', planned: 100, remind: 'monthly', created: '2027-03-01' }, { id: 'l2', purpose: 'poor', planned: 100, remind: 'none' }], payments: [] });
  assert.equal(dueReminders(p, '2027-03-20').length, 0); assert.equal(dueReminders(p, '2027-04-05').length, 1);
});
test('hijri date formats', () => { assert.match(hijri('2027-03-01'), /\d{4}/); });

test('interest is not zakatable, is given away in full by default, and the percentage is editable', () => {
  const v = { rates, items: [a('c', 'Cash and bank', 'Savings account', 200000), a('i', 'Interest to give away', 'Savings account interest', 10000)] };
  const r = calcZakat(v, calc());
  assert.equal(r.totals.zakatable, 200000 * 100); assert.equal(r.totals.due, Math.round(200000 * 100 * 0.025));
  assert.equal(r.totals.giveAway, 10000 * 100);
  const half = calcZakat(v, calc({}, { 'give:i': 40 }));
  assert.equal(half.totals.giveAway, 4000 * 100); assert.equal(half.totals.due, r.totals.due);
});
test('interest give-away is tracked against the interest due, never against Zakat', () => {
  const p = { lines: [{ id: 'l', purpose: 'interest', planned: 6000 }], payments: [{ lineId: 'l', amount: 2500 }] };
  const t = planTotals(p, 50000, 10000);
  assert.deepEqual([t.paid, t.remaining, t.interestPaid, t.interestPlanned, t.interestLeft, t.interestToPlan], [0, 50000, 2500, 6000, 7500, 4000]);
});
