import test from 'node:test';
import assert from 'node:assert/strict';
import * as I from '../insurance.js';

const P = (o) => ({ id: 'a', type: 'term', name: 'T', sum: 100000000, freq: 'yearly', premium: 2500000, nextDue: '', expiry: '', ...o });
test('total cover skips expired policies and groups by type', () => {
  const t = I.totals([P({}), P({ type: 'bundled', sum: 500000 }), P({ expiry: '2020-01-01', sum: 999 })], '2026-12-21');
  assert.equal(t.cover, 100500000); assert.equal(t.count, 2); assert.equal(t.expired, 1); assert.equal(t.byType.bundled, 500000);
});
test('annual premium follows frequency', () => {
  assert.equal(I.annualPremium(P({ freq: 'monthly', premium: 100 })), 1200); assert.equal(I.annualPremium(P({ freq: 'single' })), 0); assert.equal(I.annualPremium(P({ freq: 'none' })), 0);
});
test('reminders: premium within 30 days, overdue, expiry within 60, ignores far dates and single premiums', () => {
  const r = I.reminders([P({ id: 'x', nextDue: '2026-12-30' }), P({ id: 'y', nextDue: '2026-12-01' }), P({ id: 'z', nextDue: '2027-06-01' }), P({ id: 'e', expiry: '2027-02-01', freq: 'single' })], '2026-12-21');
  assert.deepEqual(r.map(x => x.p.id + ':' + x.kind), ['y:premium', 'x:premium', 'e:expiry']);
  assert.equal(I.dueText(-20, 'premium'), 'Premium overdue by 20 days');
});
test('next due rolls forward and clamps month end', () => {
  assert.equal(I.nextDueAfter('2026-01-31', 'monthly'), '2026-02-28'); assert.equal(I.nextDueAfter('2026-12-15', 'yearly'), '2027-12-15'); assert.equal(I.nextDueAfter('2026-12-15', 'single'), '');
});
test('nominees parse, round trip and share warning', () => {
  const n = I.parseNominees('Asha, Spouse, 60\nRahul, Son, 40\n\n'); assert.equal(n.length, 2); assert.equal(n[0].pct, 60);
  assert.equal(I.nomineeWarning(n), ''); assert.match(I.nomineeWarning(I.parseNominees('A, x, 50')), /50%/);
  assert.equal(I.nomineesText(n), 'Asha, Spouse, 60%\nRahul, Son, 40%');
});
test('share summary only includes tagged policies', () => {
  const ps = [P({ name: 'Shared', share: true, checklist: I.defaultChecklist('term'), nominees: [{ name: 'Asha', relation: 'Spouse', pct: 100 }] }), P({ name: 'Private' })];
  const s = I.shareSummary(ps, x => '₹' + x / 100, '2026-12-21'); assert.match(s, /Shared/); assert.doesNotMatch(s, /Private/); assert.match(s, /Asha \(Spouse\) 100%/);
  assert.equal(I.shareSummary([P({})], String, 'x'), '');
});
