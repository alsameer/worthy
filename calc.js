import { spec, PURITY } from './catalog.js';
export const toMinor = v => Math.round(parseFloat(String(v).replace(/,/g, '')) * 100) || 0;
export const fromMinor = m => (m / 100);
export function fxRate(rates, cur) { return cur === 'INR' || !cur ? 1 : (rates.over?.['fx:' + cur] ?? rates.fx?.[cur] ?? 0); }
export function metalRate(rates, metal) { // INR per gram, pure
  const o = rates.over?.['m:' + metal]; if (o) return o;
  const base = rates.metal?.[metal] || 0; return base * (1 + (rates.premium?.[metal] || 0) / 100);
}
export function purityFactor(metal, label) { const p = (PURITY[metal] || []).find(x => x[0] === label); return p ? p[1] : 1; }
// Value of one item in base-currency paise (before ownership share handled? included)
export function itemValue(it, rates) {
  const s = spec(it.kind, it.cat, it.sub) || { method: 'manual' };
  let v = 0;
  if (it.method === 'metal' || (s.method === 'metal' && it.method == null)) {
    const m = it.metal || s.metal || 'gold';
    v = Math.round((it.grams || 0) * purityFactor(m, it.purity) * metalRate(rates, m) * 100);
  } else {
    const native = (it.method === 'units') ? Math.round((it.units || 0) * (it.price || 0)) : (it.amount || 0);
    v = Math.round(native * fxRate(rates, it.cur));
  }
  return Math.round(v * (it.share ?? 100) / 100);
}
export function totals(items, rates, opts = {}) {
  let a = 0, l = 0;
  for (const it of items) {
    if (it.cat === 'Personal property' && !opts.showPersonal) continue;
    const v = itemValue(it, rates);
    if (it.kind === 'asset') a += v; else l += v;
  }
  return { assets: a, liabilities: l, net: a - l };
}
export function byCategory(items, rates, opts = {}) {
  const m = {};
  for (const it of items) {
    if (it.cat === 'Personal property' && !opts.showPersonal) continue;
    const k = it.kind + '|' + it.cat; m[k] = (m[k] || 0) + itemValue(it, rates);
  }
  return m;
}
const trim = x => x.toFixed(2).replace(/\.?0+$/, '');
export function fmt(minor, o = {}) {
  const sign = minor < 0 ? '-' : ''; const n = Math.abs(minor) / 100;
  if (o.compact) {
    if (o.fmtStyle !== 'intl') {
      if (n >= 1e7) return sign + '₹' + trim(n / 1e7) + ' Cr';
      if (n >= 1e5) return sign + '₹' + trim(n / 1e5) + ' L';
    } else {
      if (n >= 1e9) return sign + '₹' + trim(n / 1e9) + ' B';
      if (n >= 1e6) return sign + '₹' + trim(n / 1e6) + ' M';
    }
  }
  return sign + '₹' + n.toLocaleString(o.fmtStyle === 'intl' ? 'en-US' : 'en-IN', { maximumFractionDigits: 0 });
}
