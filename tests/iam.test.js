import test from 'node:test';
import assert from 'node:assert/strict';
import * as I from '../iam.js';
import { Vault } from '../vault.js';

const base = { enabled: true, remind_days: 180, notice_days: 30, access_days: 30, last_active_at: '2026-01-01T00:00:00Z' };
const at = d => new Date(d).getTime();
test('timeline adds the three periods one after another', () => {
  const t = I.timeline(base);
  assert.equal(t.remind.toISOString().slice(0, 10), '2026-06-30'); assert.equal(t.notice.toISOString().slice(0, 10), '2026-07-30'); assert.equal(t.access.toISOString().slice(0, 10), '2026-08-29');
});
test('stage moves active -> reminded -> noticed -> open, and is off when disabled', () => {
  assert.equal(I.stage({ ...base, enabled: false }, at('2026-12-01')), 'off');
  assert.equal(I.stage(base, at('2026-03-01')), 'active');
  assert.equal(I.stage(base, at('2026-07-05')), 'reminded');
  assert.equal(I.stage({ ...base, notice_sent_at: '2026-07-30T01:00:00Z' }, at('2026-08-10')), 'noticed');
  assert.equal(I.stage({ ...base, notice_sent_at: '2026-07-30T01:00:00Z' }, at('2026-08-30')), 'open');
});
test('access never opens before a notice has actually been sent, even if the dates have passed', () => {
  assert.notEqual(I.stage(base, at('2027-06-01')), 'open');
});
test('a late notice delays access by the full access period', () => {
  assert.equal(I.stage({ ...base, notice_sent_at: '2026-09-01T00:00:00Z' }, at('2026-09-15')), 'noticed');
  assert.equal(I.stage({ ...base, notice_sent_at: '2026-09-01T00:00:00Z' }, at('2026-10-02')), 'open');
});
test('durations: months and weeks convert and validate (2 weeks to 24 months)', () => {
  assert.equal(I.toDays(6, 'months'), 180); assert.equal(I.toDays(2, 'weeks'), 14);
  assert.equal(I.label(180), '6 months'); assert.equal(I.label(30), '1 month'); assert.equal(I.label(14), '2 weeks');
  assert.equal(I.validate({ remind_days: 180, notice_days: 30, access_days: 30 }), '');
  assert.match(I.validate({ remind_days: 7, notice_days: 30, access_days: 30 }), /Reminder/);
  assert.match(I.validate({ remind_days: 180, notice_days: 30, access_days: 800 }), /Access/);
});
test('contact can open the data only with release key AND access code, and never needs the owner key', async () => {
  const { blob } = await Vault.newCloudKey('owner-pass');
  const secret = await Vault.seal({ name: 'Dec 2026', items: [{ amount: 12345 }] });
  const rk = Vault.newReleaseKey(), code = Vault.newAccessCode();
  assert.match(code, /^[A-Z2-9]{4}(-[A-Z2-9]{4}){3}$/);
  const sealed = await Vault.sealKeyFor(rk, code);
  Vault.lock();                                           // the contact's browser has no key of its own
  const open = await Vault.openInherited(sealed, rk, code.toLowerCase().replace(/-/g, ' '));   // typing style does not matter
  assert.equal((await open(secret)).items[0].amount, 12345);
  await assert.rejects(Vault.openInherited(sealed, rk, 'AAAA-AAAA-AAAA-AAAA'));      // wrong code
  await assert.rejects(Vault.openInherited(sealed, Vault.newReleaseKey(), code));    // wrong release key (server alone is not enough)
});
