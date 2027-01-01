import test from 'node:test';
import assert from 'node:assert/strict';
import * as L from '../loans.js';

const ok = { role: 'lender', email: 'Priya@Example.com', amount: '5,000', currency: 'INR', start: '2027-01-01', due: '2027-03-01', note: 'For rent', link: '' };
test('a complete loan is valid', () => assert.equal(L.validateLoan(ok, 'me@x.com'), ''));
test('role, email, amount and currency are required', () => {
  for (const bad of [{ role: 'x' }, { email: 'nope' }, { email: 'me@x.com' }, { amount: '0' }, { amount: 'abc' }, { amount: '-5' }, { currency: 'rs' }, { start: '' }])
    assert.notEqual(L.validateLoan({ ...ok, ...bad }, 'me@x.com'), '', JSON.stringify(bad));
});
test('due date cannot be before the loan date, and the link must be https', () => {
  assert.notEqual(L.validateLoan({ ...ok, due: '2026-12-31' }), '');
  assert.equal(L.validateLoan({ ...ok, link: 'https://drive.google.com/x' }), '');
  for (const l of ['http://a.com', 'javascript:1', 'https://a b']) assert.notEqual(L.validateLoan({ ...ok, link: l }), '', l);
});
test('an instalment plan cannot exceed what is owed', () => {
  assert.equal(L.validatePlan([{ due_on: '2027-02-01', amount: 2500 }, { due_on: '2027-03-01', amount: 2500 }], 5000), '');
  assert.notEqual(L.validatePlan([{ due_on: '2027-02-01', amount: 5000.01 }], 5000), '');
  assert.notEqual(L.validatePlan([{ due_on: '', amount: 10 }], 5000), '');
  assert.notEqual(L.validatePlan([{ due_on: '2027-02-01', amount: 0 }], 5000), '');
});
test('an even plan adds up exactly and handles month ends', () => {
  const p = L.evenPlan(1000, 3, '2027-01-31');
  assert.equal(p.reduce((s, r) => s + Math.round(r.amount * 100), 0), 100000);
  assert.deepEqual(p.map(r => r.due_on), ['2027-01-31', '2027-02-28', '2027-03-31']);
});
const loan = (o) => ({ id: o.id || 'a', role: 'lender', other: 'p@x.com', currency: 'INR', balance: 100, status: 'open', paid: 0, ...o });
test('totals count open undisputed loans only, per currency', () => {
  const t = L.totals([loan({ balance: 100 }), loan({ role: 'borrower', balance: 40 }), loan({ status: 'settled', balance: 0 }), loan({ disputed_by: 'p@x.com', balance: 999 }), loan({ currency: 'USD', balance: 5 })]);
  assert.deepEqual(t, { INR: { owe: 40, owed: 100 }, USD: { owe: 0, owed: 5 } });
});
test('people are grouped with a net balance', () => {
  const g = L.byPerson([loan({ balance: 100 }), loan({ role: 'borrower', balance: 30 }), loan({ other: 'q@x.com', role: 'borrower', balance: 10 })]);
  assert.equal(g.find(p => p.email === 'p@x.com').net.INR, 70);
  assert.equal(g.find(p => p.email === 'q@x.com').net.INR, -10);
});
test('status labels and overdue', () => {
  assert.equal(L.STATUS(loan({ paid: 10 })), 'Part paid'); assert.equal(L.STATUS(loan({ disputed_by: 'x' })), 'Disputed');
  assert.equal(L.isOverdue(loan({ next_due: '2027-01-01' }), '2027-01-02'), true); assert.equal(L.isOverdue(loan({ next_due: '2027-01-02' }), '2027-01-02'), false);
});
