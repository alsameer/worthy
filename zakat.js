// Zakat logic: pure functions only (no DOM), so they can be unit tested with `node --test`.
import { itemValue, metalRate } from './calc.js';

export const SILVER_NISAB_G = 612.36, GOLD_NISAB_G = 87.48;
export const SCHOOLS = { hanafi: 'Hanafi', shafii: "Shafi'i", maliki: 'Maliki', hanbali: 'Hanbali', custom: 'Custom' };
// Rules a school preset sets. Everything can still be changed one by one.
export const PRESETS = {
  hanafi: { jewellery: 'zakatable', insurance: 'include', retirement: 'include' },
  shafii: { jewellery: 'exempt', insurance: 'exclude', retirement: 'include' },
  maliki: { jewellery: 'exempt', insurance: 'exclude', retirement: 'include' },
  hanbali: { jewellery: 'exempt', insurance: 'exclude', retirement: 'include' },
};
export const DEFAULT_RULES = () => ({ school: 'hanafi', nisab: 'silver', deduction: 'twelve', investPct: 100, rate: 'lunar', ...PRESETS.hanafi });
export const DEFAULT_ZAKAT_SETTINGS = () => ({ enabled: false, ...DEFAULT_RULES() });
export const rateFor = rules => rules.rate === 'solar' ? 2.5775 : 2.5;

export const INTEREST = 'Interest to give away';
const INVEST_CATS = ['Equity', 'Mutual funds and ETFs'];
const BUSINESS_100 = ['Business / partnership stake', 'Proprietorship capital', 'Money lent to others', 'Rent / security deposit paid', 'Advance paid', 'Tax refund due'];

// Default zakatable percentage (0-100) of an asset under the given rules, plus a short reason.
export function defaultPct(it, rules) {
  const { cat, sub } = it;
  if (cat === INTEREST) return [0, 'Not Zakat: interest is given away, not kept'];
  if (cat === 'Cash and bank' || cat === 'Deposits' || cat === 'Bonds and fixed income') return [100, 'Counted in full'];
  if (cat === 'Retirement') return rules.retirement === 'include' ? [100, 'Counted (change in rules if you pay on withdrawal)'] : [0, 'Excluded by your rules'];
  if (INVEST_CATS.includes(cat)) return sub === 'ESOP / RSU (unvested, optional)' ? [0, 'Unvested, not yet owned'] : [rules.investPct, rules.investPct === 100 ? 'Market value' : 'Zakatable-assets share of holding'];
  if (cat === 'Gold and precious metals') {
    if (sub === 'Gold jewellery' || sub === 'Silver jewellery / articles') return rules.jewellery === 'zakatable' ? [100, 'Jewellery counted in your school'] : [0, 'Jewellery for personal use exempt in your school'];
    return [100, 'Counted at market value'];
  }
  if (cat === 'Gems and jewellery (non-metal)') return [0, 'Exempt unless held for trade'];
  if (cat === 'Real estate') return sub === 'REITs' || sub === 'InvITs' ? [rules.investPct, 'Units like shares'] : [0, 'Exempt unless held for sale (set a percentage to include)'];
  if (cat === 'Insurance with cash value') return rules.insurance === 'include' ? [100, 'Surrender value counted (scholars differ)'] : [0, 'Excluded (scholars differ)'];
  if (cat === 'Business and receivables') return BUSINESS_100.includes(sub) ? [100, 'Counted if expected back'] : [0, ''];
  if (cat === 'Alternatives and collectibles') return sub === 'Cryptocurrency' ? [100, 'Treated as trade wealth'] : [0, 'Exempt unless held for trade'];
  return [0, 'Exempt (personal use)'];
}

const FULL_DEBT = ['Personal and consumer credit', 'Personal dues and other', 'Business borrowing', 'Secured against assets'];
// Default amount of a liability deducted (paise) and a reason.
export function defaultDeduct(it, v, rules) {
  if (rules.deduction === 'none') return [0, 'Not deducting debts'];
  if (rules.deduction === 'full') return [v, 'Full outstanding'];
  if (FULL_DEBT.includes(it.cat)) return [v, 'Due within a year'];
  const emi = Math.round((parseFloat(it.emi) || 0) * 100);
  return emi ? [Math.min(v, emi * 12), 'Next 12 instalments'] : [0, 'Add the EMI to deduct 12 months'];
}

export function nisabValue(rules, rates) {
  const m = rules.nisab === 'gold' ? 'gold' : 'silver';
  return Math.round((m === 'gold' ? GOLD_NISAB_G : SILVER_NISAB_G) * metalRate(rates, m) * 100);
}

// version = { items, rates }; calc = { rules, overrides: {itemId: pct} }. Returns group rows, debts and totals (all paise).
export function calcZakat(version, calc) {
  const rules = calc.rules, ov = calc.overrides || {}, groups = new Map(), debts = [];
  let zakatable = 0, deduct = 0, giveAway = 0;
  for (const it of version.items) {
    const v = itemValue(it, version.rates);
    if (it.kind === 'asset') {
      const [dp, why] = defaultPct(it, rules), over = ov[it.id] != null, pct = over ? ov[it.id] : dp;
      const z = Math.round(v * pct / 100); zakatable += z;
      if (!groups.has(it.cat)) groups.set(it.cat, { cat: it.cat, value: 0, zakatable: 0, items: [] });
      const g = groups.get(it.cat); g.value += v; g.zakatable += z;
      const row = { id: it.id, name: it.name || it.sub, sub: it.sub, value: v, pct, over, why, zakatable: z };
      if (it.cat === INTEREST) { const gk = 'give:' + it.id, gp = ov[gk] != null ? ov[gk] : 100; Object.assign(row, { interest: true, givePct: gp, giveOver: ov[gk] != null, give: Math.round(v * gp / 100) }); giveAway += row.give; }
      g.items.push(row);
    } else {
      const [dd, why] = defaultDeduct(it, v, rules), over = ov[it.id] != null, d = over ? Math.round(v * ov[it.id] / 100) : dd;
      deduct += d; debts.push({ id: it.id, name: it.name || it.sub, cat: it.cat, value: v, deduct: d, over, why, pct: over ? ov[it.id] : (v ? Math.round(dd / v * 100) : 0) });
    }
  }
  const net = Math.max(0, zakatable - deduct), nisab = nisabValue(rules, version.rates), above = net >= nisab && net > 0;
  const due = above ? Math.round(net * rateFor(rules) / 100) : 0;
  // Spread the Zakat over groups in proportion to each group's zakatable value, so group figures add up to the total.
  const rows = [...groups.values()].map(g => ({ ...g, zakat: above && zakatable ? Math.round(due * g.zakatable / zakatable) : 0 }));
  const sumRows = rows.reduce((a, r) => a + r.zakat, 0);
  if (rows.length && sumRows !== due) { const big = rows.reduce((a, r) => r.zakatable > a.zakatable ? r : a, rows[0]); big.zakat += due - sumRows; }
  // Each item's Zakat is its share of its group's Zakat (items add up to the group figure).
  rows.forEach(g => { let s = 0; g.items.forEach(i => { i.zakat = g.zakatable ? Math.round(g.zakat * i.zakatable / g.zakatable) : 0; s += i.zakat; }); if (g.items.length && s !== g.zakat) { const b = g.items.reduce((a, i) => i.zakatable > a.zakatable ? i : a, g.items[0]); b.zakat += g.zakat - s; } });
  return { groups: rows, debts, totals: { zakatable, deduct, net, nisab, above, due, giveAway, rate: rateFor(rules) } };
}

/* ---------- Distribution plans ---------- */
// Purposes. counts:false = tracked separately and never reduces the Zakat balance.
export const PURPOSES = [
  { id: 'poor', name: 'Poor and needy people', badge: 'Eligible', hint: 'Not your own parents, grandparents, children or spouse.', counts: true },
  { id: 'medical', name: 'Medical support for the needy', badge: 'Eligible', hint: 'Paid to the needy patient, or directly to the hospital on their behalf.', counts: true },
  { id: 'marriage', name: 'Marriage of needy people', badge: 'Eligible', hint: 'For a person who cannot afford the marriage costs.', counts: true },
  { id: 'education', name: 'Education of needy students', badge: 'Eligible', hint: 'Fees and supplies for students from needy families.', counts: true },
  { id: 'debt', name: 'Debt relief', badge: 'Eligible', hint: 'For people in genuine debt who cannot repay it.', counts: true },
  { id: 'orphanage', name: 'Orphanage', badge: 'Conditions apply', hint: 'Allowed when the orphans are needy and the institution receives it on their behalf. Not for buildings or running costs.', counts: true },
  { id: 'other', name: 'Other eligible category', badge: 'Conditions apply', hint: 'Zakat collectors, new Muslims, freeing captives, travellers, in the way of Allah. Check the conditions.', counts: true },
  { id: 'mosque', name: 'Mosque', badge: 'Scholars differ', hint: 'Most scholars do not allow Zakat for building or maintaining a mosque. Consider Sadaqah instead.', counts: true },
  { id: 'interest', name: 'Interest give-away', badge: 'Not Zakat', hint: 'Interest income given away in full, without expecting reward. Tracked against the interest amount in your calculation, never against Zakat.', counts: false },
  { id: 'sadaqah', name: 'Sadaqah (voluntary)', badge: 'Not Zakat', hint: 'Voluntary charity. Tracked separately and does not reduce your Zakat.', counts: false },
];
export const purpose = id => PURPOSES.find(p => p.id === id) || PURPOSES[0];
export const VIA = ['Cash', 'Bank transfer', 'UPI', 'Card', 'Cheque', 'Other'];

export const isLinked = p => !!(p.versionId && p.start && p.end);
export const dayNum = iso => Math.floor(Date.parse(iso + 'T00:00:00Z') / 864e5);
export const addDays = (iso, n) => new Date((dayNum(iso) + n) * 864e5).toISOString().slice(0, 10);

// Rule: dated plans must never overlap (dates inclusive). Returns { error } or { clash } or {}.
export function checkDates(plan, plans) {
  if (!plan.start || !plan.end) return { error: 'Choose a start and end date.' };
  if (plan.end < plan.start) return { error: 'The end date must be on or after the start date.' };
  const clash = plans.find(o => o.id !== plan.id && isLinked(o) && o.start <= plan.end && plan.start <= o.end);
  return clash ? { clash, error: `These dates overlap “${clash.name}” (${clash.start} to ${clash.end}). Only one plan can run at a time.` } : {};
}
export function planStatus(p, todayIso) {
  if (p.closed) return 'Closed';
  if (!isLinked(p)) return 'Draft';
  if (todayIso < p.start) return 'Upcoming';
  if (todayIso > p.end) return 'Ended';
  return 'Active';
}
export const activePlan = (plans, todayIso) => plans.find(p => planStatus(p, todayIso) === 'Active') || null;

// Totals for a plan. due = amount of Zakat to give (from the linked calculation, plus carried-in balance).
export function planTotals(p, due, giveDue = 0) {
  const counts = id => purpose(id).counts;
  const lineOf = id => p.lines.find(l => l.id === id);
  const zPays = p.payments.filter(x => !x.lineId || counts(lineOf(x.lineId)?.purpose));
  const paid = zPays.reduce((a, x) => a + x.amount, 0);
  const planned = p.lines.filter(l => counts(l.purpose)).reduce((a, l) => a + l.planned, 0);
  const other = p.payments.filter(x => x.lineId && !counts(lineOf(x.lineId)?.purpose)).reduce((a, x) => a + x.amount, 0);
  const net = due + (p.carryIn || 0);
  const isInt = id => id === 'interest';
  const interestPaid = p.payments.filter(x => x.lineId && isInt(lineOf(x.lineId)?.purpose)).reduce((a, x) => a + x.amount, 0);
  const interestPlanned = p.lines.filter(l => isInt(l.purpose)).reduce((a, l) => a + l.planned, 0);
  return { net, paid, planned, remaining: net - paid, toPlan: net - planned, other, giveDue, interestPaid, interestPlanned, interestLeft: giveDue - interestPaid, interestToPlan: giveDue - interestPlanned };
}
export function lineStats(p, l) { const paid = p.payments.filter(x => x.lineId === l.id).reduce((a, x) => a + x.amount, 0); return { paid, left: l.planned - paid }; }
export function elapsedPct(p, todayIso) { if (!isLinked(p)) return 0; const a = dayNum(p.start), b = dayNum(p.end), t = dayNum(todayIso); return Math.max(0, Math.min(100, (t - a + 1) / (b - a + 1) * 100)); }
// Lines with a reminder that still have a balance and have been quiet for a week/month.
export function dueReminders(p, todayIso) {
  const out = [];
  for (const l of p.lines) {
    if (!l.remind || l.remind === 'none') continue; const { left } = lineStats(p, l); if (left <= 0) continue;
    const last = p.payments.filter(x => x.lineId === l.id).map(x => x.date).sort().pop() || l.created || p.start || todayIso;
    if (dayNum(todayIso) - dayNum(last) >= (l.remind === 'weekly' ? 7 : 30)) out.push({ line: l, since: last });
  }
  return out;
}
export function hijri(iso) {
  try { return new Intl.DateTimeFormat('en-u-ca-islamic-umalqura', { day: 'numeric', month: 'long', year: 'numeric' }).format(new Date(iso + 'T12:00:00Z')); } catch { return ''; }
}
