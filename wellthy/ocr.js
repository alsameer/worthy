// Reads the words in a picture, on the device. The reader (Tesseract, about 7 MB) is fetched from this site the first time it is needed.
// The picture never leaves the page.
const at = f => new URL('./vendor/tesseract/' + f, import.meta.url).href;
let worker, step = () => { };
const start = () => worker ||= import('./vendor/tesseract/tesseract.esm.min.js').then(async ({ default: T }) => {
  const w = await T.createWorker('eng', 1, { workerPath: at('worker.min.js'), corePath: at('tesseract-core-simd-lstm.wasm.js'), langPath: at('').replace(/\/$/, ''), workerBlobURL: false, cacheMethod: 'none', logger: m => { if (m.status === 'recognizing text') step(m.progress); }, errorHandler: e => console.warn('reader', e) });
  await w.setParameters({ tessedit_pageseg_mode: '4', preserve_interword_spaces: '1' }); return w;
}).catch(e => { worker = null; console.warn('reader', e); throw new Error('The part of Wellthy that reads pictures could not be loaded. Check your connection and try again.'); });

// Paints out the lines of a table, which otherwise make the reader skip whole cells. A line is long and thin; letters are not.
function rules(d, w, h) {
  const n = w * h, dark = new Uint8Array(n), out = new Uint8Array(n), far = Math.round(w / 32), thin = Math.max(6, Math.round(w / 200)); for (let i = 0; i < n; i++) dark[i] = d[i * 4] < 150 ? 1 : 0;
  const scan = (lines, len, step, side) => { for (let a = 0; a < lines; a++) for (let b = 0, i = a * side; b < len;) { if (!dark[i]) { b++; i += step; continue; } let e = b, j = i; while (e < len && dark[j]) { e++; j += step; }
    if (e - b >= far) for (let k = i; k !== j; k += step) { let t = 1; for (let q = k - side; t <= thin && q >= 0 && dark[q]; q -= side) t++; for (let q = k + side; t <= thin && q < n && dark[q]; q += side) t++; if (t <= thin) out[k] = 1; } b = e; i = j; } };
  scan(h, w, 1, w); scan(w, h, w, 1);
  for (let i = 0; i < n; i++) if (out[i]) for (const k of [i, i - 1, i + 1, i - w, i + w]) if (k >= 0 && k < n) d[k * 4] = d[k * 4 + 1] = d[k * 4 + 2] = 255;
}
// Evens out shadows and pale ink: each dot is compared with the paper around it
export function clean(src) {
  const { width: w, height: h } = src, c = document.createElement('canvas'), g = c.getContext('2d', { willReadFrequently: true }), s = document.createElement('canvas'), k = s.getContext('2d'); c.width = w; c.height = h;
  s.width = Math.max(1, Math.round(w / 40)); s.height = Math.max(1, Math.round(h / 40)); k.imageSmoothingQuality = 'high'; k.drawImage(src, 0, 0, s.width, s.height);
  g.imageSmoothingQuality = 'high'; g.drawImage(s, 0, 0, w, h); const paper = g.getImageData(0, 0, w, h).data; g.drawImage(src, 0, 0); const img = g.getImageData(0, 0, w, h), d = img.data;
  for (let i = 0; i < d.length; i += 4) { const a = d[i] * .3 + d[i + 1] * .59 + d[i + 2] * .11, b = paper[i] * .3 + paper[i + 1] * .59 + paper[i + 2] * .11, v = Math.max(0, Math.min(255, (a / Math.max(b, 1) - .45) * 464)); d[i] = d[i + 1] = d[i + 2] = v; }
  rules(d, w, h); g.putImageData(img, 0, 0); return c;
}
// canvas -> [{ text, conf, box }] for each word, grouped in lines. Boxes are fractions of the page.
export async function readPicture(canvas, onStep = () => { }) {
  const w = await start(); step = onStep; const { data } = await w.recognize(clean(canvas), {}, { blocks: true, text: false }), out = [];
  for (const b of data.blocks || []) for (const p of b.paragraphs) for (const l of p.lines) out.push(l.words.map(x => ({ text: x.text, conf: x.confidence, box: [x.bbox.x0 / canvas.width, x.bbox.y0 / canvas.height, x.bbox.x1 / canvas.width, x.bbox.y1 / canvas.height] })));
  return out;
}
export const stopReader = () => { const w = worker; worker = null; w?.then(x => x.terminate()).catch(() => { }); };
