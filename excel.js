// Excel import/export. Client-side only; ExcelJS is vendored (vendor/exceljs.min.js) and loaded on first use.
import { ALL, OWNERS, CURRENCIES, PURITY, spec } from './catalog.js';
import { toMinor } from './calc.js';
const SHEET = 'Worthy data', INFO = 'Instructions', LISTS = 'Lists', LAST = 1000;
export const COLS = ['Category', 'Sub-type', 'Name', 'Amount (₹ or currency below)', 'Currency', 'Quantity or grams', 'Price per unit, or purity', 'Owner', 'Share %', 'Notes'];
const W = [26, 34, 28, 22, 10, 18, 22, 10, 9, 28];
let lib = null;
export function loadLib() {
  if (globalThis.ExcelJS) return Promise.resolve(globalThis.ExcelJS);
  return lib ||= new Promise((res, rej) => { const s = document.createElement('script'); s.src = 'vendor/exceljs.min.js'; s.onload = () => res(globalThis.ExcelJS); s.onerror = () => { lib = null; rej(new Error('Could not load the Excel library')); }; document.head.appendChild(s); });
}
const col = n => String.fromCharCode(64 + n);
const cats = () => ALL.filter(c => c.kind);
const catInfo = (c, subs) => ({ cat: c.cat, subs: c.subs });
const keep = s => String(s ?? '').trim().toLowerCase().replace(/\s+/g, ' ');

async function base(x, withData, rows = []) {
  const wb = new x.Workbook(); wb.creator = 'Worthy'; wb.created = new Date();
  // Instructions
  const ins = wb.addWorksheet(INFO, { properties: { tabColor: { argb: 'FFE3B450' } } });
  ins.getColumn(1).width = 26; ins.getColumn(2).width = 80;
  const lines = [['Worthy: net worth data sheet', ''], ['', ''],
    ['What to do', 'Fill one row per asset or liability in the “Worthy data” sheet, then in Worthy choose Settings → Import from Excel.'],
    ['Category and Sub-type', 'Pick from the dropdowns. The category decides whether the row is an asset or a liability.'],
    ['Amount', 'Current value (assets) or outstanding amount (liabilities), as a plain number, for example 420000. No commas needed.'],
    ['Currency', 'Leave blank for rupees (INR). Pick another currency if the Amount is in it. Worthy converts using its rates.'],
    ['Shares, funds, bonds', 'Instead of Amount, you can enter Quantity and Price per unit. Worthy multiplies them.'],
    ['Gold, silver, platinum', 'Enter weight in grams under “Quantity or grams”, and purity under “Price per unit, or purity”, for example 22K for gold or 999 for silver. Worthy values it at its metal rate. Leave Amount empty.'],
    ['Owner and Share %', 'Optional. Owner is Self, Spouse, Joint, Child or Parent (default Self). Share % is your part of the item (default 100).'],
    ['Examples', 'Rows ending in “(example)” are ignored on import. Delete or overwrite them.'],
    ['Not carried in this sheet', 'Interest rate, EMI, dates and institution are not part of the sheet. Add them in the app after import if you want them.'],
    ['Privacy', 'This file is plain, unencrypted data. Keep it somewhere safe and delete it after import.']];
  lines.forEach((l, i) => { const r = ins.addRow(l); r.getCell(1).font = { bold: true, color: { argb: 'FF06392A' } }; r.alignment = { vertical: 'top', wrapped: true }; r.getCell(2).alignment = { wrapText: true, vertical: 'top' }; });
  ins.getCell('A1').font = { bold: true, size: 16, color: { argb: 'FF006845' } };
  ins.addRow([]); ins.getRow(14).values = ['Exported version', rows.meta?.name || '']; ins.getRow(15).values = ['As of', rows.meta?.asOf || ''];
  ins.getRow(14).getCell(1).font = ins.getRow(15).getCell(1).font = { bold: true, color: { argb: 'FF556070' } };
  // Lists (hidden)
  const ls = wb.addWorksheet(LISTS, { state: 'veryHidden' });
  const C = cats();
  ls.getCell('A1').value = 'Categories'; C.forEach((c, i) => ls.getCell(i + 2, 1).value = c.cat);
  C.forEach((c, i) => { const cc = i + 3; ls.getCell(1, cc).value = c.cat; c.subs.forEach((s, j) => ls.getCell(j + 2, cc).value = s); wb.definedNames.add(`'${LISTS}'!$${colName(cc)}$2:$${colName(cc)}$${c.subs.length + 1}`, 'Sub_' + (i + 1)); });
  ls.getCell('B1').value = 'Currency'; CURRENCIES.forEach((c, i) => ls.getCell(i + 2, 2).value = c);
  const oc = C.length + 3; ls.getCell(1, oc).value = 'Owners'; OWNERS.forEach((o, i) => ls.getCell(i + 2, oc).value = o);
  // Data
  const ws = wb.addWorksheet(SHEET, { views: [{ state: 'frozen', ySplit: 1 }] });
  ws.columns = COLS.map((h, i) => ({ header: h, width: W[i] }));
  const hr = ws.getRow(1); hr.height = 32; hr.eachCell(c => { c.font = { bold: true, color: { argb: 'FFFFFFFF' } }; c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF06392A' } }; c.alignment = { vertical: 'middle', wrapText: true }; });
  [1, 2, 3].forEach(i => hr.getCell(i).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF006845' } });
  for (const r of rows) { const row = ws.addRow(r.cells); if (r.example) row.font = { italic: true, color: { argb: 'FF7A8794' } }; }
  ws.getColumn(4).numFmt = '#,##0.00'; ws.getColumn(6).numFmt = '#,##0.####'; ws.getColumn(9).numFmt = '0.##';
  const catRange = `'${LISTS}'!$A$2:$A$${C.length + 1}`;
  for (let r = 2; r <= LAST; r++) {
    ws.getCell(r, 1).dataValidation = { type: 'list', allowBlank: true, formulae: [catRange], showErrorMessage: true, errorTitle: 'Category', error: 'Pick a category from the list.' };
    ws.getCell(r, 2).dataValidation = { type: 'list', allowBlank: true, formulae: [`INDIRECT("Sub_"&MATCH($A${r},${catRange},0))`], showErrorMessage: true, errorTitle: 'Sub-type', error: 'Pick a category first, then a sub-type from the list.' };
    ws.getCell(r, 4).dataValidation = { type: 'decimal', operator: 'greaterThanOrEqual', allowBlank: true, formulae: [0], showErrorMessage: true, error: 'Enter a number, 0 or more.' };
    ws.getCell(r, 5).dataValidation = { type: 'list', allowBlank: true, formulae: [`'${LISTS}'!$B$2:$B$${CURRENCIES.length + 1}`] };
    ws.getCell(r, 6).dataValidation = { type: 'decimal', operator: 'greaterThanOrEqual', allowBlank: true, formulae: [0], showErrorMessage: true, error: 'Enter a number, 0 or more.' };
    ws.getCell(r, 8).dataValidation = { type: 'list', allowBlank: true, formulae: [`'${LISTS}'!$${colName(oc)}$2:$${colName(oc)}$${OWNERS.length + 1}`] };
    ws.getCell(r, 9).dataValidation = { type: 'decimal', operator: 'between', allowBlank: true, formulae: [0, 100], showErrorMessage: true, error: 'Enter a percentage from 0 to 100.' };
  }
  ws.orderNo = 0; ins.orderNo = 1; ls.orderNo = 2; wb.views = [{ activeTab: 0 }]; return wb;
}
function colName(n) { let s = ''; while (n > 0) { const m = (n - 1) % 26; s = String.fromCharCode(65 + m) + s; n = Math.floor((n - 1) / 26); } return s; }

export async function buildTemplate() {
  const x = await loadLib();
  const rows = [
    { example: true, cells: ['Cash and bank', 'Savings account', 'HDFC savings (example)', 420000, '', '', '', 'Self', 100, ''] },
    { example: true, cells: ['Mutual funds and ETFs', 'Index fund', 'Nifty 50 index fund (example)', '', '', 1250.5, 182.4, 'Self', 100, ''] },
    { example: true, cells: ['Gold and precious metals', 'Gold jewellery', 'Wedding jewellery (example)', '', '', 120, '22K', 'Spouse', 100, ''] },
    { example: true, cells: ['Home and property loans', 'Home loan', 'SBI home loan (example)', 7430000, '', '', '', 'Self', 100, ''] }];
  const wb = await base(x, true, rows); return writeBuf(wb);
}
export async function exportVersion(v) {
  const x = await loadLib();
  const rows = v.items.map(i => {
    const sp = spec(i.kind, i.cat, i.sub) || {}, m = i.method || sp.method;
    let amt = '', q = '', p = '';
    if (m === 'metal') { q = i.grams || 0; p = i.purity || ''; } else if (m === 'units') { q = i.units || 0; p = (i.price || 0) / 100; } else amt = (i.amount || 0) / 100;
    return { cells: [i.cat, i.sub, i.name || i.sub, amt, m === 'metal' ? '' : (i.cur && i.cur !== 'INR' ? i.cur : ''), q, p, i.owner && i.owner !== 'Self' ? i.owner : '', i.share != null && i.share !== 100 ? i.share : '', i.notes || ''] };
  });
  rows.meta = { name: v.name, asOf: v.asOf };
  return writeBuf(await base(x, true, rows));
}
async function writeBuf(wb) {
  const buf = await wb.xlsx.writeBuffer();
  return new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
}

const num = v => { if (v === '' || v == null) return null; const n = typeof v === 'number' ? v : parseFloat(String(v).replace(/[₹,\s]/g, '')); return Number.isFinite(n) ? n : NaN; };
const txt = v => { if (v == null) return ''; if (typeof v === 'object') return String(v.text ?? v.result ?? (v.richText ? v.richText.map(t => t.text).join('') : '') ?? '').trim(); return String(v).trim(); };
export async function parseWorkbook(arrayBuffer, uid) {
  const x = await loadLib(); const wb = new x.Workbook();
  try { await wb.xlsx.load(arrayBuffer); } catch { throw new Error('This does not look like an .xlsx file. Use the Worthy template or an export from Worthy.'); }
  const ws = wb.getWorksheet(SHEET) || wb.worksheets.find(s => s.state === 'visible' && s.name !== INFO);
  if (!ws) throw new Error('The sheet “Worthy data” was not found.');
  const head = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map(i => keep(txt(ws.getRow(1).getCell(i).value)));
  if (head[0] !== 'category' || head[2] !== 'name') throw new Error('The columns do not match the Worthy template. Download the template again and copy your rows into it.');
  const info = wb.getWorksheet(INFO); const meta = { name: info ? txt(info.getRow(14).getCell(2).value) : '', asOf: info ? txt(info.getRow(15).getCell(2).value) : '' };
  const C = cats(), items = [], errors = [], warnings = []; let skipped = 0;
  ws.eachRow({ includeEmpty: false }, (row, n) => {
    if (n === 1) return;
    const g = i => row.getCell(i).value; const cells = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map(i => g(i));
    if (cells.every(v => txt(v) === '')) return;
    const name0 = txt(cells[2]); if (/\(example\)$/i.test(name0)) { skipped++; return; }
    const err = m => errors.push(`Row ${n}: ${m}`);
    const cat = C.find(c => keep(c.cat) === keep(txt(cells[0])));
    if (!cat) return err(txt(cells[0]) ? `Category “${txt(cells[0])}” is not in the list. Pick it from the dropdown.` : 'Category is empty.');
    const sub = cat.subs.find(s => keep(s) === keep(txt(cells[1])));
    if (!sub) return err(txt(cells[1]) ? `Sub-type “${txt(cells[1])}” is not valid for ${cat.cat}. Pick it from the dropdown.` : 'Sub-type is empty.');
    const sp = spec(cat.kind, cat.cat, sub);
    let amount = num(cells[3]), cur = txt(cells[4]).toUpperCase() || 'INR', q = num(cells[5]), p = cells[6];
    const owner = OWNERS.find(o => keep(o) === keep(txt(cells[7]))) || (txt(cells[7]) ? null : 'Self');
    if (!owner) return err(`Owner “${txt(cells[7])}” must be one of ${OWNERS.join(', ')}.`);
    let share = num(cells[8]); if (share == null) share = 100;
    if (Number.isNaN(share) || share < 0 || share > 100) return err('Share % must be a number from 0 to 100.');
    if (!CURRENCIES.includes(cur)) return err(`Currency “${cur}” is not supported. Use one of ${CURRENCIES.join(', ')}.`);
    if (Number.isNaN(amount) || Number.isNaN(q) || (amount != null && amount < 0) || (q != null && q < 0)) return err('Amount and Quantity must be numbers, 0 or more.');
    const it = { id: uid(), kind: cat.kind, cat: cat.cat, sub, name: name0 || sub, inst: '', owner, share, cur, method: sp.method, liq: sp.liq, notes: txt(cells[9]), maturity: '' };
    if (sp.method === 'metal') {
      if (!q) return err(`${sub} needs the weight in grams under “Quantity or grams”.`);
      const list = PURITY[sp.metal], ps = txt(p).toUpperCase().replace(/\s/g, '') || list[0][0];
      const pu = list.find(x => x[0].toUpperCase() === ps); if (!pu) return err(`Purity “${txt(p)}” is not valid for ${sp.metal}. Use ${list.map(x => x[0]).join(', ')}.`);
      Object.assign(it, { metal: sp.metal, grams: q, purity: pu[0], cur: 'INR' });
    } else if (sp.method === 'units') {
      const price = num(p);
      if (q != null && price != null && !Number.isNaN(price)) Object.assign(it, { units: q, price: toMinor(price) });
      else if (amount != null) Object.assign(it, { units: 1, price: toMinor(amount) });
      else return err('Enter either Amount, or both Quantity and Price per unit.');
    } else {
      if (amount == null) return err('Amount is empty.');
      it.amount = toMinor(amount);
    }
    items.push(it);
  });
  if (!items.length && !errors.length) errors.push(skipped ? `Only the ${skipped} example row${skipped > 1 ? 's were' : ' was'} found, and examples are skipped. Replace them with your own, or delete “(example)” from the name.` : 'No data rows found. Fill rows below the header in the “Worthy data” sheet.');
  return { items, errors, warnings, meta };
}
