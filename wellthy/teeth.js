// Draws teeth: the whole mouth seen from above, and one tooth from the side. Only presentation attributes and classes, because the page allows no inline styles.
import { raw, esc } from './ui.js';
import { TEETH, isUpper, toothName, toothShape, stateText } from './dental.js';

// Real tooth sizes in millimetres, front to back: width along the jaw, then depth
const SIZE = {
  adult: { up: [[8.5, 7.2], [6.7, 6.6], [7.6, 8], [7.2, 9], [7, 9], [10.2, 11], [9.7, 11], [8.6, 10]], low: [[5.8, 6.2], [6.1, 6.4], [6.9, 7.6], [7.1, 8], [7.3, 8.6], [11, 10.4], [10.4, 10.2], [9.6, 9.4]], a: 25, b: 34, k: 5.3 },
  baby: { up: [[6.8, 5.6], [5.6, 5.4], [6.8, 6.6], [7.6, 8.6], [9, 9.6]], low: [[4.9, 4.8], [5.2, 5], [6.1, 6], [8, 7.6], [9.8, 9]], a: 18, b: 21, k: 7.1 },
};
const f1 = n => Number(n.toFixed(1));
// Places each tooth of one side along the jaw: half an ellipse that runs straight at the back
function along(sizes, a, b) {
  const pts = []; let len = 0, x = 0, y = 0;
  for (let i = 0; i <= 900; i++) { const t = i / 600 * Math.PI / 2, nx = t < Math.PI / 2 ? a * Math.sin(t) : a, ny = t < Math.PI / 2 ? b * (1 - Math.cos(t)) : b + (i - 600) * 0.1; if (i) len += Math.hypot(nx - x, ny - y); x = nx; y = ny; pts.push([len, x, y]); }
  let at = 0; return sizes.map(([w, d]) => { const mid = at + w / 2; at += w; const i = pts.findIndex(p => p[0] >= mid), p = pts[i], q = pts[Math.min(i + 3, pts.length - 1)]; return { x: p[1], y: p[2], w, d, turn: Math.atan2(q[2] - p[2], q[1] - p[1]) * 180 / Math.PI }; });
}
// Outline seen from above, centred on 0,0. The cheek side is up (negative y).
function outline(shape, w, d) {
  const x = f1(w / 2), y = f1(d / 2), c = (a, b) => `${f1(a * x)} ${f1(b * y)}`;
  if (shape === 'incisor') return `M${c(-.96, -.3)}C${c(-.8, -1.08)} ${c(.8, -1.08)} ${c(.96, -.3)}C${c(1.02, .35)} ${c(.5, 1)} ${c(0, 1)}C${c(-.5, 1)} ${c(-1.02, .35)} ${c(-.96, -.3)}Z`;
  if (shape === 'canine') return `M${c(-.96, 0)}C${c(-.9, -.6)} ${c(-.4, -1.02)} ${c(0, -1.02)}C${c(.4, -1.02)} ${c(.9, -.6)} ${c(.96, 0)}C${c(.9, .6)} ${c(.45, 1)} ${c(0, 1)}C${c(-.45, 1)} ${c(-.9, .6)} ${c(-.96, 0)}Z`;
  if (shape === 'premolar') return `M${c(-.95, -.15)}C${c(-1, -.8)} ${c(-.5, -1)} ${c(0, -1)}C${c(.5, -1)} ${c(1, -.8)} ${c(.95, -.15)}C${c(.88, .1)} ${c(.95, .3)} ${c(.88, .5)}C${c(.75, .9)} ${c(.4, 1)} ${c(0, 1)}C${c(-.4, 1)} ${c(-.75, .9)} ${c(-.88, .5)}C${c(-.95, .3)} ${c(-.88, .1)} ${c(-.95, -.15)}Z`;
  return `M${c(-.9, -.6)}C${c(-.85, -1.02)} ${c(-.3, -1.04)} ${c(0, -.92)}C${c(.3, -1.04)} ${c(.85, -1.02)} ${c(.9, -.6)}C${c(1.02, -.3)} ${c(.92, -.1)} ${c(.94, .05)}C${c(1.02, .3)} ${c(.95, .85)} ${c(.62, .96)}C${c(.35, 1.04)} ${c(.15, .94)} ${c(0, .92)}C${c(-.15, .94)} ${c(-.35, 1.04)} ${c(-.62, .96)}C${c(-.95, .85)} ${c(-1.02, .3)} ${c(-.94, .05)}C${c(-.92, -.1)} ${c(-1.02, -.3)} ${c(-.9, -.6)}Z`;
}
// Grooves on the biting surface, kept near the edge so the number stays easy to read
function grooves(shape, w, d) {
  const x = w / 2, y = d / 2, p = (...n) => n.map((v, i) => f1(v * (i % 2 ? y : x))).join(' ');
  if (shape === 'incisor') return `M${p(-.6, -.42)}Q${p(0, -.8, .6, -.42)}`;
  if (shape === 'canine') return `M${p(-.5, -.45)}L${p(0, -.72)}L${p(.5, -.45)}`;
  if (shape === 'premolar') return `M${p(-.55, -.55)}Q${p(0, -.8, .55, -.55)}M${p(-.45, .62)}Q${p(0, .82, .45, .62)}`;
  return `M${p(0, -.86)}L${p(0, -.55)}M${p(0, .86)}L${p(0, .58)}M${p(-.88, 0)}L${p(-.62, 0)}M${p(.88, 0)}L${p(.62, 0)}`;
}
const SIGN = { problem: '<path d="M0-3.200V.6M0 3.100v.1"/>', planned: '<path d="M0-3v3.200l2.200 1.400"/>', treated: '<path d="M-2.800.2l2 2 3.600-4"/>', ok: '<path d="M-2.800.2l2 2 3.600-4"/>', gone: '<path d="M-2.200-2.200l4.400 4.400M2.200-2.200l-4.400 4.400"/>' };
export const sign = tone => raw(`<svg class="tsign t-${tone || 'none'}" width="18" height="18" viewBox="-8 -8 16 16" aria-hidden="true"><circle class="tb" r="7"/>${tone ? `<g class="tg">${SIGN[tone]}</g>` : ''}</svg>`);

// states: Map of tooth number to toothState(). pick: whether the teeth can be pressed.
export function mouth(states, set = 'adult', { pick = true, sel = '' } = {}) {
  const Z = SIZE[set], half = set === 'adult' ? 8 : 5, W = 360, k = Z.k, up = along(Z.up, Z.a, Z.b), low = along(Z.low, Z.a * .96, Z.b * .97), top = 32;
  const upH = (up.at(-1).y + up.at(-1).w / 2) * k, lowTop = top + upH + 34, H = lowTop + (low.at(-1).y + low.at(-1).w / 2) * k + 32;
  const draw = t => {
    const q = Math.floor(t / 10), i = t % 10 - 1, u = isUpper(t), p = (u ? up : low)[i], left = [1, 4, 5, 8].includes(q) ? -1 : 1;      // the right side of the mouth is drawn on the left
    const x = W / 2 + left * p.x * k, y = u ? top + p.y * k : H - 32 - p.y * k, rot = (u ? 1 : -1) * left * p.turn + (u ? 0 : 180), sh = toothShape(t), w = p.w * k - 2.5, d = p.d * k, s = states.get(t) || { marks: [], planned: [], tone: '' };
    const r = rot * Math.PI / 180, bx = x + Math.sin(r) * d * .5, by = y - Math.cos(r) * d * .5, has = m => s.marks.includes(m), gone = has('missing') || has('unerupted');
    const work = has('crown') || has('bridge') || has('veneer') ? `<path class="tcap" d="${outline(sh, w * .76, d * .76)}"/>` : has('filled') || has('sealed') ? `<ellipse class="tfill" rx="${f1(w * .3)}" ry="${f1(d * .27)}"/>` : has('implant') ? `<circle class="tcap" r="${f1(Math.min(w, d) * .34)}"/>` : '';
    return `<g class="tooth t-${s.tone || 'none'}${gone ? ' tout' : ''}${sel === t ? ' tsel' : ''}" ${pick ? `role="button" tabindex="0" data-a="tooth" data-v="${t}" aria-label="${esc(`${toothName(t)}, ${t}. ${stateText(s)}`)}"` : ''}>${pick ? `<title>${esc(`${toothName(t)}: ${stateText(s)}`)}</title>` : ''}<g transform="translate(${f1(x)} ${f1(y)}) rotate(${f1(rot)})"><path class="tw" d="${outline(sh, w, d)}"/>${gone ? '' : `<path class="tl" d="${grooves(sh, w, d)}"/>${work}`}</g><text x="${f1(x)}" y="${f1(y + 4)}" text-anchor="middle">${t}</text>${s.tone ? `<g transform="translate(${f1(bx)} ${f1(by)})"><circle class="tb" r="7"/><g class="tg">${SIGN[s.tone]}</g></g>` : ''}</g>`;
  };
  // Reading order: along the top from the right side of the mouth, then along the bottom
  const quarters = set === 'adult' ? [1, 2, 4, 3] : [5, 6, 8, 7], order = quarters.flatMap((q, i) => { const l = TEETH[set].filter(t => Number(t[0]) === q); return i % 2 ? l : l.reverse(); }), upMid = f1(top + upH * .6), lowMid = f1(lowTop + (H - lowTop - 32) * .46);
  return raw(`<svg class="mouth" viewBox="0 0 ${W} ${f1(H)}" role="${pick ? 'group' : 'img'}" aria-label="Chart of ${half * 4} ${set === 'adult' ? 'adult' : 'baby'} teeth, seen the way a dentist faces the person">
    <g class="tcap2" text-anchor="middle"><text x="180" y="${upMid}">Upper</text><text x="180" y="${lowMid}">Lower</text><text x="24" y="${f1(lowTop - 13)}" text-anchor="start">Right side</text><text x="${W - 24}" y="${f1(lowTop - 13)}" text-anchor="end">Left side</text></g>${order.map(draw).join('')}</svg>`);
}

// One tooth from the side. Drawn with the roots up, and turned over for lower teeth.
const SIDE = {
  incisor: { root: 'M43 92C41 58 50 18 60 10C70 18 79 58 77 92Z', crown: 'M43 90C50 97 70 97 77 90C84 106 88 134 85 156C76 163 44 163 35 156C32 134 36 106 43 90Z', canal: 'M60 104V22', mid: 126 },
  canine: { root: 'M42 92C40 52 52 10 61 5C70 14 80 54 78 92Z', crown: 'M42 90C50 98 70 98 78 90C88 106 88 130 82 144L61 168L38 144C32 130 32 106 42 90Z', canal: 'M60 106V18', mid: 124 },
  premolar: { root: 'M40 92C37 56 50 18 58 12C62 10 66 14 70 24C78 44 82 66 80 92Z', crown: 'M40 90C50 97 70 97 80 90C91 104 92 128 87 144C82 158 71 160 60 150C49 160 38 158 33 144C28 128 29 104 40 90Z', canal: 'M60 106C60 70 62 44 60 24', mid: 122 },
  molar: { root: 'M28 92C20 62 24 26 33 14C42 18 46 44 51 66C55 50 57 38 61 30C66 38 67 50 70 66C75 44 80 18 89 14C97 26 101 62 93 92Z', crown: 'M28 90C44 98 77 98 93 90C106 104 108 130 102 146C97 158 86 160 80 150C74 161 66 161 60 151C54 161 46 161 40 150C34 160 23 158 18 146C12 130 15 104 28 90Z', canal: 'M44 108C38 74 34 46 34 26M60 104C61 82 61 62 61 44M77 108C83 74 87 46 88 26', mid: 122 },
};
export function sideView(t, s) {
  const S = SIDE[toothShape(t)], has = m => s.marks.includes(m), gone = has('missing') || has('unerupted'), up = isUpper(t), g = [];
  if (has('implant')) g.push('<path class="tcap" d="M52 92L55 22Q60 14 65 22L68 92Z"/><path class="tscrew" d="M50 34L70 30M50 47L70 43M50 60L70 56M50 73L70 69M50 86L70 82"/>'); else g.push(`<path class="tr0" d="${S.root}"/>`);
  if (has('rct') && !has('implant')) g.push(`<path class="tcanal" d="${S.canal}"/>`);
  g.push(`<path class="${has('crown') || has('implant') || has('bridge') || has('veneer') ? 'tcap' : 'tw'}" d="${S.crown}"/>`);
  if (has('filled') || has('sealed')) g.push(`<ellipse class="tfill" cx="60" cy="${S.mid + 16}" rx="13" ry="9"/>`); if (has('cavity')) g.push(`<path class="tcav" d="M42 ${S.mid - 6}c8-7 17-2 17 5s-7 11-14 8-9-9-3-13z"/>`); if (has('chipped')) g.push(`<path class="tcrack" d="M74 ${S.mid - 18}l-6 11 8 5-7 13"/>`);
  return raw(`<svg class="side t-${s.tone || 'none'}${gone ? ' tout' : ''}" viewBox="0 0 120 176" role="img" aria-label="Drawing of the ${esc(toothName(t).toLowerCase())}. ${esc(stateText(s))}"><g ${up ? '' : 'transform="translate(0 176) scale(1 -1)"'}>${g.join('')}</g></svg>`);
}
