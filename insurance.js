// Insurance & Benefits: pure logic. Kept apart from net worth, snapshots and Zakat on purpose:
// a policy is a record to document and hand over, never an asset or liability.
export const TYPES = [
  { id: 'term', name: 'Term life', hint: 'Pays the sum assured to nominees on death.' },
  { id: 'whole', name: 'Whole life / endowment', hint: 'Life cover with a maturity or savings element.' },
  { id: 'health', name: 'Health with death cover', hint: 'Health policy that also pays on death.' },
  { id: 'accident', name: 'Personal accident', hint: 'Pays on accidental death or disability.' },
  { id: 'bundled', name: 'Bundled cover', hint: 'Comes free with a bank account, card or loan.' },
  { id: 'group', name: 'Employer group cover', hint: 'Cover from your employer. Usually ends when you leave.' },
  { id: 'other', name: 'Other', hint: 'Anything else with a payout to your family.' },
];
export const BUNDLE_SOURCES = ['Bank account', 'Debit card', 'Credit card', 'Home loan', 'Vehicle loan', 'Other'];
export const FREQ = [['none', 'No premium (free or bundled)'], ['single', 'Single premium (paid once)'], ['monthly', 'Monthly'], ['quarterly', 'Every 3 months'], ['half', 'Every 6 months'], ['yearly', 'Yearly']];
export const FREQ_PER_YEAR = { none: 0, single: 0, monthly: 12, quarterly: 4, half: 2, yearly: 1 };
export const type = id => TYPES.find(t => t.id === id) || TYPES[TYPES.length - 1];

// "How to claim" starter steps, editable per policy.
export function defaultChecklist(typeId) {
  const base = ['Keep the original policy document and nominee ID proofs together', 'Tell the insurer in writing as soon as possible (helpline or branch)'];
  const by = {
    term: ['Death certificate and nominee KYC', 'Claim form and cancelled cheque of the nominee', 'Hospital or police papers if the death was not natural'],
    whole: ['Death certificate and nominee KYC', 'Claim form and cancelled cheque of the nominee', 'Original policy bond'],
    health: ['Claim intimation within the insurer’s time limit', 'Death certificate and hospital discharge or death summary', 'Nominee KYC and claim form'],
    accident: ['FIR or police report, and post-mortem report if asked', 'Death certificate and nominee KYC', 'Claim form'],
    bundled: ['Check the conditions still hold (for example card used in the last 90 days)', 'Ask the bank or card issuer for the claim form', 'Death certificate, nominee KYC and account or card statements'],
    group: ['Contact the employer HR and the insurer', 'Death certificate, nominee KYC and employment proof', 'Claim form'],
    other: ['Death certificate and nominee KYC', 'Claim form from the provider'],
  };
  return [...base, ...(by[typeId] || by.other)].map(t => ({ t, done: false }));
}

export const dayNum = iso => Math.floor(Date.parse(iso + 'T00:00:00Z') / 864e5);
export const daysUntil = (iso, today) => (iso ? dayNum(iso) - dayNum(today) : null);

// Each premium due date moves forward by its frequency when "premium paid" is pressed.
export function addMonths(iso, n) {
  const [y, m, d] = iso.split('-').map(Number), t = new Date(Date.UTC(y, m - 1 + n, 1)), last = new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth() + 1, 0)).getUTCDate();
  t.setUTCDate(Math.min(d, last)); return t.toISOString().slice(0, 10);
}
export const nextDueAfter = (iso, freq) => ({ monthly: 1, quarterly: 3, half: 6, yearly: 12 }[freq] ? addMonths(iso, { monthly: 1, quarterly: 3, half: 6, yearly: 12 }[freq]) : '');

export const isExpired = (p, today) => !!p.expiry && p.expiry < today;
export const annualPremium = p => (FREQ_PER_YEAR[p.freq] || 0) * (p.premium || 0);

// Total cover counts policies that have not expired. Never mixed into net worth.
export function totals(policies, today) {
  const live = policies.filter(p => !isExpired(p, today));
  const byType = {}; live.forEach(p => { byType[p.type] = (byType[p.type] || 0) + (p.sum || 0); });
  return { cover: live.reduce((a, p) => a + (p.sum || 0), 0), count: live.length, expired: policies.length - live.length, byType, annual: live.reduce((a, p) => a + annualPremium(p), 0), shared: policies.filter(p => p.share).length };
}

// Reminders: premium due within `lead` days (or overdue) and expiry within `expLead` days.
export function reminders(policies, today, lead = 30, expLead = 60) {
  const out = [];
  for (const p of policies) {
    if (isExpired(p, today)) continue;
    const d = daysUntil(p.nextDue, today); if (d != null && p.freq !== 'none' && p.freq !== 'single' && d <= lead) out.push({ p, kind: 'premium', days: d, date: p.nextDue });
    const e = daysUntil(p.expiry, today); if (e != null && e <= expLead) out.push({ p, kind: 'expiry', days: e, date: p.expiry });
  }
  return out.sort((a, b) => a.days - b.days);
}
export const dueText = (days, kind) => (kind === 'premium' ? (days < 0 ? `Premium overdue by ${-days} day${days === -1 ? '' : 's'}` : days === 0 ? 'Premium due today' : `Premium due in ${days} day${days === 1 ? '' : 's'}`) : (days === 0 ? 'Ends today' : `Ends in ${days} day${days === 1 ? '' : 's'}`));

// Nominees are typed one per line: "Name, relation, share %".
export function parseNominees(text) {
  return String(text || '').split('\n').map(l => l.trim()).filter(Boolean).map(l => { const [name, relation = '', share = ''] = l.split(',').map(s => s.trim()); const pct = parseFloat(share); return { name, relation, pct: isNaN(pct) ? null : pct }; });
}
export const nomineesText = ns => (ns || []).map(n => [n.name, n.relation, n.pct != null ? n.pct + '%' : ''].filter((x, i) => x || i < 1).join(', ')).join('\n');
export function nomineeWarning(ns) {
  const pcts = ns.filter(n => n.pct != null); if (!pcts.length) return '';
  const s = pcts.reduce((a, n) => a + n.pct, 0); return Math.abs(s - 100) > 0.01 ? `Nominee shares add up to ${+s.toFixed(2)}%, not 100%.` : '';
}

// Plain-text hand-over for the policies tagged "share with nominee". The on-hold Inactive Account Manager will use the same set.
export function shareSummary(policies, fmtMoney, today) {
  const ps = policies.filter(p => p.share); if (!ps.length) return '';
  return ['Insurance and benefits, as of ' + today, ''].concat(ps.map(p => {
    const l = [`${p.name} (${type(p.type).name})`, `  Insurer: ${p.insurer || '-'}`, `  Policy number: ${p.policyNo || '-'}`, `  Insured: ${p.insured || '-'}`, `  Sum assured: ${fmtMoney(p.sum || 0)}`];
    if (p.type === 'bundled' && (p.source || p.linked)) l.push(`  Comes with: ${[p.source, p.linked].filter(Boolean).join(' · ')}`);
    if (p.conditions) l.push(`  Conditions: ${p.conditions}`);
    if (p.nominees?.length) l.push('  Nominees: ' + p.nominees.map(n => `${n.name}${n.relation ? ' (' + n.relation + ')' : ''}${n.pct != null ? ' ' + n.pct + '%' : ''}`).join('; '));
    if (p.expiry) l.push(`  Ends: ${p.expiry}`);
    if (p.helpline) l.push(`  Claim helpline: ${p.helpline}`);
    if (p.docUrl) l.push(`  Policy document link: ${p.docUrl}`);
    if (p.docLocation) l.push(`  Papers kept at: ${p.docLocation}`);
    if (p.notes) l.push(`  Notes: ${p.notes}`);
    const steps = (p.checklist || []).map(c => `    ${c.done ? '[x]' : '[ ]'} ${c.t}`); if (steps.length) l.push('  How to claim:', ...steps);
    return l.join('\n');
  })).join('\n\n');
}
