// Trend chart for one test: one line in one unit, each lab's own range behind it, and marks where the lab or a medicine changed.
import { html, raw, esc, flagChip } from './ui.js';
import { nice, daysBetween, round } from './health.js';

const ticks = (lo, hi) => { const span = hi - lo || 1, step0 = span / 3, mag = 10 ** Math.floor(Math.log10(step0)), step = [1, 2, 2.5, 5, 10].map(m => m * mag).find(s => s >= step0), out = []; for (let v = Math.ceil(lo / step - 1e-9) * step; v <= hi + step * 1e-6; v += step) out.push(round(v)); return out; };
const short = d => { const [, m, y] = nice(d).split(' '); return `${m} ${y.slice(2)}`; };

export const chartBox = (id, s) => html`<figure class="chart" id="${id}"><div class="plot" tabindex="0" role="group" aria-label="${s.name}: ${s.points.length} values from ${nice(s.points[0].date)} to ${nice(s.points.at(-1).date)}. Use the left and right arrow keys to read each one. The same values are in the table below."></div><div class="tip" role="status" hidden></div></figure>`;

export function drawChart(id, s, { target, events = [] } = {}) {
  const fig = document.getElementById(id); if (!fig) return; const box = fig.querySelector('.plot'), tip = fig.querySelector('.tip'), P = s.points;
  const draw = () => {
    const W = Math.max(280, box.clientWidth), H = 240, L = 44, R = 18, T = events.length ? 30 : 14, B = 28;
    const ys = P.flatMap(p => [p.y, p.lo, p.hi]).concat(target ? [target.lo, target.hi] : []).filter(v => v != null); let lo = Math.min(...ys), hi = Math.max(...ys); const pad = (hi - lo || Math.abs(hi) || 1) * 0.12; lo = Math.max(lo >= 0 ? 0 : -Infinity, lo - pad); hi += pad;
    const d0 = P[0].date, span = Math.max(1, daysBetween(d0, P.at(-1).date)), one = P.length === 1, x = d => one ? (L + W - R) / 2 : L + daysBetween(d0, d) / span * (W - L - R), y = v => T + (hi - v) / (hi - lo) * (H - T - B);
    let g = ticks(lo, hi).map(v => `<line x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}" class="grid"/><text x="${L - 8}" y="${y(v) + 4}" text-anchor="end">${v}</text>`).join('');
    // each lab's range covers the stretch around its own result
    P.forEach((p, i) => { if (p.lo == null && p.hi == null) return; const a = i ? (x(P[i - 1].date) + x(p.date)) / 2 : L, b = i < P.length - 1 ? (x(P[i + 1].date) + x(p.date)) / 2 : W - R, t = y(p.hi ?? hi), u = y(p.lo ?? lo); g += `<rect x="${a}" y="${t}" width="${Math.max(1, b - a)}" height="${Math.max(1, u - t)}" class="range"/>`; });
    for (const [k, l] of [['lo', 'Target from'], ['hi', 'Target to']]) if (target?.[k] != null) g += `<line x1="${L}" x2="${W - R}" y1="${y(target[k])}" y2="${y(target[k])}" class="target"/><text x="${W - R}" y="${y(target[k]) - 5}" text-anchor="end">${l} ${target[k]}</text>`;
    events.filter(e => e.date >= d0 && e.date <= P.at(-1).date).forEach((e, i) => { g += `<line x1="${x(e.date)}" x2="${x(e.date)}" y1="${T - 8}" y2="${H - B}" class="ev"/><circle cx="${x(e.date)}" cy="${T - 14}" r="8" class="evd"/><text x="${x(e.date)}" y="${T - 10}" text-anchor="middle" class="evn">${e.n}</text>`; });
    g += `<path d="${P.map((p, i) => (i ? 'L' : 'M') + x(p.date).toFixed(1) + ' ' + y(p.y).toFixed(1)).join('')}" class="line"/>`;
    g += P.map((p, i) => `<g class="pt${p.flag ? ' out' : ''}" data-i="${i}">${p.flag ? `<path d="M${x(p.date)} ${y(p.y) - 6.5}l6.500 6.500l-6.500 6.500l-6.500-6.500z"/>` : `<circle cx="${x(p.date)}" cy="${y(p.y)}" r="4.500"/>`}</g>`).join('');
    const last = P.at(-1), lx = x(last.date); g += `<text x="${Math.min(lx, W - R)}" y="${Math.max(12, y(last.y) - 12)}" text-anchor="${one ? 'middle' : 'end'}" class="val">${esc(last.op)}${last.y}</text>`;
    const n = one ? 1 : W > 520 ? 4 : 2, seen = new Set(); if (one) g += `<text x="${x(d0)}" y="${H - 8}" text-anchor="middle">${esc(nice(d0))}</text>`; else for (let i = 0; i <= n; i++) { const dd = P[Math.round(i / n * (P.length - 1))].date, t = short(dd), xx = x(dd); if ([...seen].some(v => Math.abs(v - xx) < 56)) continue; seen.add(xx); g += `<text x="${xx}" y="${H - 8}" text-anchor="${xx < L + 20 ? 'start' : xx > W - R - 20 ? 'end' : 'middle'}">${esc(t)}</text>`; }
    box.innerHTML = `<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" aria-hidden="true">${g}<line class="cross" y1="${T}" y2="${H - B}" x1="-9" x2="-9"/></svg>`;
    const show = i => { const p = P[i]; cur = i; box.querySelector('.cross').setAttribute('x1', x(p.date)); box.querySelector('.cross').setAttribute('x2', x(p.date)); tip.hidden = false; tip.innerHTML = html`<b>${p.op}${p.y} ${s.unit}</b> ${flagChip(p.flag)}<span>${nice(p.date)}${p.r.lab ? ' · ' + p.r.lab : ''}</span>${p.converted ? html`<span>Printed as ${p.r.value} ${p.r.unit}</span>` : ''}${p.lo != null || p.hi != null ? html`<span>Lab's range ${p.lo ?? ''}${p.lo != null && p.hi != null ? ' to ' : p.hi != null ? 'up to ' : ' or more'}${p.hi ?? ''}</span>` : ''}`; const w = tip.offsetWidth; tip.style.left = Math.max(0, Math.min(W - w, x(p.date) - w / 2)) + 'px'; };
    const hide = () => { tip.hidden = true; box.querySelector('.cross').setAttribute('x1', -9); box.querySelector('.cross').setAttribute('x2', -9); };
    box.onpointermove = box.onpointerdown = e => { const px = e.clientX - box.getBoundingClientRect().left; let b = 0; P.forEach((p, i) => { if (Math.abs(x(p.date) - px) < Math.abs(x(P[b].date) - px)) b = i; }); show(b); };
    box.onpointerleave = box.onblur = hide; box.onkeydown = e => { const k = { ArrowLeft: -1, ArrowRight: 1 }[e.key]; if (k) { e.preventDefault(); show(Math.max(0, Math.min(P.length - 1, cur == null ? P.length - 1 : cur + k))); } else if (e.key === 'Escape') hide(); };
  };
  let cur = null, w = 0; draw(); new ResizeObserver(() => { if (box.clientWidth !== w) { w = box.clientWidth; draw(); } }).observe(box);
}
export function spark(s) {
  const P = s.points.slice(-8); if (P.length < 2) return ''; const v = P.map(p => p.y), lo = Math.min(...v), hi = Math.max(...v), d = Math.max(1, daysBetween(P[0].date, P.at(-1).date)), at = p => [3 + daysBetween(P[0].date, p.date) / d * 84, 4 + (hi - p.y) / (hi - lo || 1) * 24], e = at(P.at(-1));
  return raw(`<svg class="spark" width="92" height="32" aria-hidden="true"><path d="${P.map((p, i) => (i ? 'L' : 'M') + at(p).map(n => n.toFixed(1)).join(' ')).join('')}"/><circle cx="${e[0]}" cy="${e[1]}" r="3.500"/></svg>`);
}
