// Friends and family loans: pure helpers shared by the screen (loans-ui.js) and the tests. The server re-checks everything (supabase/loans.sql).
export const LIMITS = { note: 300, link: 500, email: 254, plan: 60 };
export const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
const cents = n => Math.round(Number(n) * 100);
export const num = v => { const n = Number(String(v ?? '').replace(/,/g, '').trim()); return Number.isFinite(n) ? n : NaN; };

export function validateLoan(l, me = '') {
  if (l.role !== 'lender' && l.role !== 'borrower') return 'Choose whether you lent or borrowed.';
  const e = String(l.email || '').trim().toLowerCase();
  if (!EMAIL_RE.test(e) || e.length > LIMITS.email) return 'Enter a valid email address.';
  if (me && e === me.toLowerCase()) return 'You cannot record a loan with yourself.';
  const a = num(l.amount); if (!(a > 0) || cents(a) < 1 || a >= 1e12) return 'Enter an amount above zero.';
  if (!/^[A-Z]{3}$/.test(l.currency || '')) return 'Choose a currency.';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(l.start || '')) return 'Choose the date of the loan.';
  if (l.due && (!/^\d{4}-\d{2}-\d{2}$/.test(l.due) || l.due < l.start)) return 'The due date cannot be before the loan date.';
  if ((l.note || '').length > LIMITS.note) return 'Keep the note under 300 characters.';
  const k = (l.link || '').trim(); if (k && (!/^https:\/\/\S+$/i.test(k) || k.length > LIMITS.link)) return 'The link must start with https:// and have no spaces.';
  return '';
}

// Instalments the borrower plans. rows: [{due_on, amount}]; limit = what is still owed.
export function validatePlan(rows, limit) {
  if (rows.length > LIMITS.plan) return 'At most 60 instalments.';
  let t = 0;
  for (const r of rows) {
    const a = num(r.amount); if (!(a > 0)) return 'Each instalment needs an amount above zero.';
    if (!/^\d{4}-\d{2}-\d{2}$/.test(r.due_on || '')) return 'Each instalment needs a date.';
    t += cents(a);
  }
  if (t > cents(limit)) return 'The instalments add up to more than what is still owed.';
  return '';
}
// Split what is owed into n monthly instalments starting on a date (last one takes the rounding).
export function evenPlan(balance, n, first) {
  const total = cents(balance), each = Math.floor(total / n), out = [];
  const d = new Date(first + 'T00:00:00Z');
  for (let i = 0; i < n; i++) {
    const x = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + i, d.getUTCDate()));
    if (x.getUTCDate() !== d.getUTCDate()) x.setUTCDate(0);          // 31 Jan + 1 month -> end of Feb
    out.push({ due_on: x.toISOString().slice(0, 10), amount: (i === n - 1 ? total - each * (n - 1) : each) / 100 });
  }
  return out;
}

// Loans that count towards totals: open, and not disputed. A loan with a disputed payment counts without that payment (the server does this).
export const counts = l => l.status === 'open' && !l.disputed_by && l.shared !== false;
// Totals per currency: { INR: { owe, owed } }
export function totals(loans) {
  const t = {};
  for (const l of loans) if (counts(l)) { const c = t[l.currency] ||= { owe: 0, owed: 0 }; if (l.role === 'borrower') c.owe += cents(l.balance); else c.owed += cents(l.balance); }
  for (const c of Object.values(t)) { c.owe /= 100; c.owed /= 100; }
  return t;
}
// Group by the other person, with a net per currency (positive = they owe you).
export function byPerson(loans) {
  const m = new Map();
  for (const l of loans) {
    const p = m.get(l.other) || { email: l.other, loans: [], net: {}, open: 0 };
    p.loans.push(l);
    if (counts(l)) { p.open++; p.net[l.currency] = ((p.net[l.currency] || 0) * 100 + (l.role === 'lender' ? 1 : -1) * cents(l.balance)) / 100; }
    m.set(l.other, p);
  }
  return [...m.values()].sort((a, b) => b.open - a.open || a.email.localeCompare(b.email));
}
export const STATUS = l => l.disputed_by ? 'Disputed' : l.status === 'settled' ? 'Settled' : l.status === 'written_off' ? 'Written off' : l.paid > 0 ? 'Part paid' : 'Open';
export const isOverdue = (l, today) => l.status === 'open' && !!l.next_due && l.next_due < today;
