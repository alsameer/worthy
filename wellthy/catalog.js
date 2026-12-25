// Starter list of tests: names labs use, units, and standard LOINC codes. Custom tests need no change here.
// Row: key | name | group | main unit | LOINC | other names (;) | other units as unit*factor (;) where main = value * factor | plausible low..high in the main unit
const RAW = `
hba1c|HbA1c|Diabetes|%|4548-4|glycated haemoglobin;glycosylated haemoglobin;hba1c glycosylated haemoglobin;hba1c glycated haemoglobin;haemoglobin a1c;a1c;hb a1c|mmol/mol*ifcc|3..20
glucose_f|Glucose, fasting|Diabetes|mg/dl|1558-6|fasting blood sugar;fbs;fasting glucose;glucose fasting plasma;fasting plasma glucose;blood sugar fasting;fasting sugar;blood glucose fasting;fbg|mmol/l*18.016|20..700
glucose_pp|Glucose, after food|Diabetes|mg/dl|1521-4|post prandial blood sugar;ppbs;glucose post prandial;glucose pp;blood sugar pp;blood sugar post prandial;postprandial glucose;glucose postprandial;2 hr pp glucose;pp glucose|mmol/l*18.016|20..900
glucose_r|Glucose, random|Diabetes|mg/dl|2345-7|random blood sugar;rbs;glucose random;blood sugar random;glucose|mmol/l*18.016|20..900
eag|Estimated average glucose|Diabetes|mg/dl|27353-2|eag;average blood glucose;estimated average glucose eag;mean blood glucose|mmol/l*18.016|40..600
creatinine|Creatinine|Kidney|mg/dl|2160-0|creatinine serum;s creatinine;creat|umol/l*0.01131|0.1..25
urea|Urea|Kidney|mg/dl|3091-6|blood urea;urea serum|mmol/l*6.006|3..400
bun|Blood urea nitrogen|Kidney|mg/dl|3094-0|bun;urea nitrogen;blood urea nitrogen bun|mmol/l*2.801|1..200
egfr|eGFR|Kidney|ml/min/1.73m2|98979-8|estimated gfr;estimated glomerular filtration rate;gfr estimated;egfr ckd epi;glomerular filtration rate|ml/min*1|1..200
uric|Uric acid|Kidney|mg/dl|3084-1|uric acid serum;urate|umol/l*0.01681|0.5..25
acr|Albumin to creatinine ratio, urine|Kidney|mg/g|9318-7|urine acr;acr;albumin creatinine ratio;microalbumin creatinine ratio;urine albumin creatinine ratio;microalbumin creatinine ratio urine|mg/mmol*8.84;ug/mg*1|0..10000
microalb|Microalbumin, urine|Kidney|mg/l|14957-5|microalbumin;urine microalbumin;microalbumin urine spot|mg/dl*10|0..5000
sodium|Sodium|Electrolytes|mmol/l|2951-2|na;sodium na;na sodium||90..190
potassium|Potassium|Electrolytes|mmol/l|2823-3|k;potassium k;k potassium||1..10
chloride|Chloride|Electrolytes|mmol/l|2075-0|cl;chlorides;chloride cl||60..150
bicarb|Bicarbonate|Electrolytes|mmol/l|1963-8|hco3;bicarbonate hco3||2..60
calcium|Calcium|Electrolytes|mg/dl|17861-6|calcium total;ca;serum calcium;total calcium|mmol/l*4.008|3..20
phosphorus|Phosphorus|Electrolytes|mg/dl|2777-1|phosphate;inorganic phosphorus;phosphorus inorganic|mmol/l*3.097|0.3..20
magnesium|Magnesium|Electrolytes|mg/dl|19123-9|mg;magnesium mg|mmol/l*2.431|0.3..10
chol|Total cholesterol|Lipids|mg/dl|2093-3|cholesterol;cholesterol total;serum cholesterol|mmol/l*38.67|40..800
hdl|HDL cholesterol|Lipids|mg/dl|2085-9|hdl;hdl c;cholesterol hdl;hdl cholesterol direct;hdl direct|mmol/l*38.67|5..200
ldl|LDL cholesterol|Lipids|mg/dl|2089-1|ldl;ldl c;cholesterol ldl;ldl cholesterol direct;ldl direct;ldl cholesterol calculated;ldl calculated|mmol/l*38.67|5..700
vldl|VLDL cholesterol|Lipids|mg/dl|13458-5|vldl;cholesterol vldl;vldl cholesterol calculated;vldl calculated|mmol/l*38.67|1..300
trig|Triglycerides|Lipids|mg/dl|2571-8|triglyceride;tg;tgl;serum triglycerides|mmol/l*88.57|10..6000
nonhdl|Non-HDL cholesterol|Lipids|mg/dl|43396-1|non hdl;cholesterol non hdl;non hdl c|mmol/l*38.67|10..800
cholratio|Cholesterol to HDL ratio|Lipids|ratio|9830-1|cholesterol hdl ratio;tc hdl ratio;total cholesterol hdl ratio;tc hdl c ratio;chol hdl ratio||0.5..30
apob|Apolipoprotein B|Lipids|mg/dl|1884-6|apo b;apob;apolipoprotein b apo b|g/l*100|10..400
apoa1|Apolipoprotein A1|Lipids|mg/dl|1869-7|apo a1;apoa1;apolipoprotein a 1|g/l*100|10..400
bili_t|Bilirubin, total|Liver|mg/dl|1975-2|total bilirubin;bilirubin;bilirubin total serum|umol/l*0.05848|0..60
bili_d|Bilirubin, direct|Liver|mg/dl|1968-7|direct bilirubin;conjugated bilirubin;bilirubin conjugated;bilirubin direct conjugated|umol/l*0.05848|0..50
bili_i|Bilirubin, indirect|Liver|mg/dl|1971-1|indirect bilirubin;unconjugated bilirubin;bilirubin unconjugated;bilirubin indirect unconjugated|umol/l*0.05848|0..50
alt|ALT (SGPT)|Liver|u/l|1742-6|alt;sgpt;sgpt alt;alanine aminotransferase;alanine transaminase;alt sgpt alanine aminotransferase||1..10000
ast|AST (SGOT)|Liver|u/l|1920-8|ast;sgot;sgot ast;aspartate aminotransferase;aspartate transaminase||1..10000
alp|Alkaline phosphatase|Liver|u/l|6768-6|alp;alkaline phosphatase alp;alk phosphatase||5..5000
ggt|GGT|Liver|u/l|2324-2|gamma gt;ggtp;gamma glutamyl transferase;gamma glutamyl transpeptidase;ggt gamma gt||1..5000
protein|Total protein|Liver|g/dl|2885-2|protein total;total proteins;proteins total|g/l*0.1|2..15
albumin|Albumin|Liver|g/dl|1751-7|albumin serum|g/l*0.1|0.5..8
globulin|Globulin|Liver|g/dl|10834-0|globulin serum;globulins|g/l*0.1|0.5..10
agratio|Albumin to globulin ratio|Liver|ratio|1759-0|a g ratio;albumin globulin ratio;ag ratio||0.1..6
tsh|TSH|Thyroid|uiu/ml|3016-3|thyroid stimulating hormone;tsh ultrasensitive;thyroid stimulating hormone tsh;tsh 3rd generation|miu/l*1;uu/ml*1|0..500
t3|T3, total|Thyroid|ng/dl|3053-6|t3;total t3;triiodothyronine;total triiodothyronine;triiodothyronine total;triiodothyronine t3 total;t3 total triiodothyronine|ng/ml*100;nmol/l*65.1|5..800
t4|T4, total|Thyroid|ug/dl|3026-2|t4;total t4;thyroxine;total thyroxine;thyroxine total;thyroxine t4 total;t4 total thyroxine|nmol/l*0.0777|0.1..40
ft3|Free T3|Thyroid|pg/ml|3051-0|ft3;t3 free;free triiodothyronine;free triiodothyronine ft3|pmol/l*0.651|0.3..40
ft4|Free T4|Thyroid|ng/dl|3024-7|ft4;t4 free;free thyroxine;free thyroxine ft4|pmol/l*0.0777;pg/ml*0.1|0.05..12
hb|Haemoglobin|Blood count|g/dl|718-7|hemoglobin;hb;hgb;haemoglobin hb|g/l*0.1|2..25
rbc|Red blood cells|Blood count|10^6/ul|789-8|rbc;rbc count;red blood cell count;total rbc count;erythrocyte count;red cell count|10^12/l*1|0.5..10
wbc|White blood cells|Blood count|10^3/ul|6690-2|wbc;wbc count;total leucocyte count;total leukocyte count;tlc;white blood cell count;total wbc count;leucocyte count;leukocyte count;total leucocyte count tlc;total count|/ul*0.001;10^9/l*1|0.1..500
plt|Platelets|Blood count|10^3/ul|777-3|platelet count;plt;platelet;platelet count plt|/ul*0.001;10^9/l*1;lakh/ul*100|1..2500
hct|Haematocrit (PCV)|Blood count|%|4544-3|hematocrit;pcv;packed cell volume;hct;haematocrit;hematocrit pcv;packed cell volume pcv||5..75
mcv|MCV|Blood count|fl|787-2|mean corpuscular volume;mean cell volume||40..160
mch|MCH|Blood count|pg|785-6|mean corpuscular haemoglobin;mean cell haemoglobin||10..60
mchc|MCHC|Blood count|g/dl|786-4|mean corpuscular haemoglobin concentration;mean cell haemoglobin concentration|g/l*0.1|15..45
rdw|RDW|Blood count|%|788-0|rdw cv;red cell distribution width;red cell distribution width cv||5..50
mpv|Mean platelet volume|Blood count|fl|32623-1|mpv||3..25
neut|Neutrophils|Blood count|%|770-8|neutrophil;polymorphs;segmented neutrophils||0..100
lymph|Lymphocytes|Blood count|%|736-9|lymphocyte||0..100
mono|Monocytes|Blood count|%|5905-5|monocyte||0..100
eos|Eosinophils|Blood count|%|713-8|eosinophil||0..100
baso|Basophils|Blood count|%|706-2|basophil||0..100
esr|ESR|Blood count|mm/hr|4537-7|erythrocyte sedimentation rate;erythrocyte sedimentation rate esr;esr westergren||0..200
vitd|Vitamin D (25-OH)|Vitamins and iron|ng/ml|62292-8|vitamin d;25 oh vitamin d;25 hydroxy vitamin d;vitamin d 25 hydroxy;vitamin d total;25 hydroxyvitamin d;vitamin d 25 oh total;25 oh vitamin d total;vitamin d3|nmol/l*0.4006|1..400
b12|Vitamin B12|Vitamins and iron|pg/ml|2132-9|b12;cyanocobalamin;vitamin b 12;vitamin b12 cyanocobalamin|pmol/l*1.355;ng/l*1|30..10000
folate|Folate|Vitamins and iron|ng/ml|2284-8|folic acid;vitamin b9;folate folic acid|nmol/l*0.4413|0.3..100
ferritin|Ferritin|Vitamins and iron|ng/ml|2276-4|ferritin serum|ug/l*1|0.5..50000
iron|Iron|Vitamins and iron|ug/dl|2498-4|serum iron;iron serum|umol/l*5.585|3..1000
tibc|TIBC|Vitamins and iron|ug/dl|2500-7|total iron binding capacity;total iron binding capacity tibc|umol/l*5.585|50..1000
tsat|Transferrin saturation|Vitamins and iron|%|2502-3|iron saturation;transferrin saturation index;% transferrin saturation||0..100
crp|C-reactive protein|Heart and inflammation|mg/l|1988-5|crp;c reactive protein;c reactive protein crp|mg/dl*10|0..1000
hscrp|hs-CRP|Heart and inflammation|mg/l|30522-7|high sensitivity crp;hs crp;hscrp;high sensitivity c reactive protein|mg/dl*10|0..500
homocysteine|Homocysteine|Heart and inflammation|umol/l|13965-9|homocysteine total||1..300
lpa|Lipoprotein(a)|Heart and inflammation|mg/dl|10835-7|lipoprotein a;lp a;lpa||0..500
ntprobnp|NT-proBNP|Heart and inflammation|pg/ml|33762-6|nt pro bnp;n terminal pro bnp||1..100000
bnp|BNP|Heart and inflammation|pg/ml|30934-4|brain natriuretic peptide;b type natriuretic peptide||1..50000
ck|Creatine kinase (CPK)|Heart and inflammation|u/l|2157-6|cpk;creatine kinase;creatine phosphokinase;ck total;cpk total||1..200000
ldh|LDH|Heart and inflammation|u/l|2532-0|lactate dehydrogenase;lactate dehydrogenase ldh||20..20000
pt|Prothrombin time|Heart and inflammation|sec|5902-2|prothrombin time pt;pt;pt patient||5..200
inr|INR|Heart and inflammation|ratio|6301-6|pt inr;international normalised ratio;international normalized ratio||0.5..20
psa|PSA|Other|ng/ml|2857-1|prostate specific antigen;psa total;total psa;prostate specific antigen total;prostate specific antigen psa total||0..5000
`;
const LABEL = { 'mg/dl': 'mg/dL', 'mmol/l': 'mmol/L', 'umol/l': 'µmol/L', 'ml/min/1.73m2': 'mL/min/1.73m²', 'ml/min': 'mL/min', 'mg/l': 'mg/L', 'g/l': 'g/L', 'g/dl': 'g/dL', 'u/l': 'U/L', 'uiu/ml': 'µIU/mL', 'miu/l': 'mIU/L', 'uu/ml': 'µU/mL', 'ng/dl': 'ng/dL', 'ng/ml': 'ng/mL', 'nmol/l': 'nmol/L', 'ug/dl': 'µg/dL', 'ug/l': 'µg/L', 'ug/mg': 'µg/mg', 'ng/l': 'ng/L', 'pg/ml': 'pg/mL', 'pmol/l': 'pmol/L', '10^6/ul': '10⁶/µL', '10^3/ul': '10³/µL', '/ul': '/µL', '10^9/l': '10⁹/L', '10^12/l': '10¹²/L', 'lakh/ul': 'lakh/µL', fl: 'fL', 'mm/hr': 'mm/hr', ratio: '' };
// How labs write the same unit. Compared after lower-casing, removing spaces and dots, and turning µ or mc into u.
const SAME = { 'iu/l': 'u/l', 'units/l': 'u/l', 'unit/l': 'u/l', 'meq/l': 'mmol/l', 'mgs/dl': 'mg/dl', 'mg%': 'mg/dl', 'gm/dl': 'g/dl', 'gms/dl': 'g/dl', 'g%': 'g/dl', 'gm%': 'g/dl', 'uiu/ml': 'uiu/ml', 'uiu/ml': 'uiu/ml', 'miu/ml': 'miu/ml', '/cumm': '/ul', 'cells/cumm': '/ul', 'cells/ul': '/ul', '/mm3': '/ul', 'cells/mm3': '/ul', 'cumm': '/ul', 'percu mm': '/ul', '/cmm': '/ul', 'cells/cmm': '/ul', '10^3/cumm': '10^3/ul', '10^3/mm3': '10^3/ul', 'x10^3/ul': '10^3/ul', 'thou/ul': '10^3/ul', 'thousand/ul': '10^3/ul', 'k/ul': '10^3/ul', 'thou/mm3': '10^3/ul', 'thousands/cumm': '10^3/ul', 'x10^3/cumm': '10^3/ul', '10^3/cmm': '10^3/ul', 'x10^9/l': '10^9/l', '10^6/cumm': '10^6/ul', 'x10^6/ul': '10^6/ul', 'mill/cumm': '10^6/ul', 'million/cumm': '10^6/ul', 'million/ul': '10^6/ul', 'mill/ul': '10^6/ul', 'mill/mm3': '10^6/ul', 'millions/cumm': '10^6/ul', '10^6/mm3': '10^6/ul', 'x10^6/cumm': '10^6/ul', 'x10^12/l': '10^12/l', 'lakh/cumm': 'lakh/ul', 'lakhs/cumm': 'lakh/ul', 'lakhs/ul': 'lakh/ul', 'lac/cumm': 'lakh/ul', 'lacs/cumm': 'lakh/ul', 'lakh/cmm': 'lakh/ul', 'lakhs/cmm': 'lakh/ul', 'mm/1sthr': 'mm/hr', 'mm/1sthour': 'mm/hr', 'mm/h': 'mm/hr', 'mm/hour': 'mm/hr', 'mm1sthour': 'mm/hr', 'mm1sthr': 'mm/hr', 'mm/1hr': 'mm/hr', 'ml/min/173m2': 'ml/min/1.73m2', 'ml/min/173sqm': 'ml/min/1.73m2', 'ml/min/173m^2': 'ml/min/1.73m2', 'ml/mt/173m2': 'ml/min/1.73m2', 'mg/gm': 'mg/g', 'mg/gcreat': 'mg/g', 'mg/gmcreat': 'mg/g', 'secs': 'sec', 'seconds': 'sec', 's': 'sec', 'femtolitre': 'fl', 'picogram': 'pg', 'picograms': 'pg', 'percent': '%', 'cu3m': 'fl', 'cu micron': 'fl' };
const SUP = { '⁰': 0, '¹': 1, '²': 2, '³': 3, '⁴': 4, '⁵': 5, '⁶': 6, '⁷': 7, '⁸': 8, '⁹': 9 };
export function normUnit(u) {
  let s = String(u || '').toLowerCase().replace(/([0-9]*)([⁰¹²³⁴-⁹]+)/g, (_, a, x) => a + (a === '10' ? '^' : '') + [...x].map(c => SUP[c]).join(''))
    .replace(/[µμ]/g, 'u').replace(/\bmc(?=g|mol|l)/g, 'u').replace(/[\s.,]/g, '').replace(/×|\*/g, 'x').replace(/10x3|10e3/g, '10^3').replace(/10x6|10e6/g, '10^6').replace(/^x?10(3|6|9|12)\//, '10^$1/');
  s = SAME[s] || s; return s === '-' || s === 'ratio' ? 'ratio' : s;
}
export const unitLabel = u => { const n = normUnit(u); return n in LABEL ? LABEL[n] : String(u || ''); };

const NOISE = new Set(['serum', 'plasma', 'blood', 'level', 'levels', 'test', 's', 'edta', 'whole', 'sr', 'by', 'method', 'value', 'in', 'of', 'the', 'and']);
const nameKey = s => { const t = String(s || '').toLowerCase().replace(/hemo/g, 'haemo').replace(/hema/g, 'haema').replace(/leuko/g, 'leuco').replace(/%/g, ' ').replace(/[^a-z0-9]+/g, ' ').trim().split(' ').filter(w => w && !NOISE.has(w)); return [...new Set(t)].sort().join(' '); };
export const TESTS = RAW.trim().split('\n').map(l => {
  const [key, name, group, unit, loinc, alias, conv, range] = l.split('|'), [lo, hi] = range.split('..').map(Number);
  return { key, name, group, unit, loinc, alias: alias.split(';').filter(Boolean), conv: Object.fromEntries(conv.split(';').filter(Boolean).map(c => { const i = c.lastIndexOf('*'); return [c.slice(0, i), c.slice(i + 1)]; })), lo, hi };
});
export const TEST = Object.fromEntries(TESTS.map(t => [t.key, t]));
export const GROUPS = [...new Set(TESTS.map(t => t.group))];
const IDX = new Map();
for (const t of TESTS) for (const n of [t.name, ...t.alias]) { const k = nameKey(n); if (!IDX.has(k)) IDX.set(k, t.key); }
// Finds the listed test a lab's wording means, or null. Only exact wording (in any order) counts: a wrong match is worse than none.
export function matchTest(name) {
  const s = String(name || ''), bare = s.replace(/\([^)]*\)|\[[^\]]*\]/g, ' '), inside = (s.match(/\(([^)]*)\)/) || [])[1];
  if (/\burine|urinary\b/i.test(s) && !IDX.has(nameKey(s))) return null;
  return IDX.get(nameKey(s)) || IDX.get(nameKey(bare)) || (inside && IDX.get(nameKey(inside)) && nameKey(bare) && IDX.get(nameKey(inside))) || null;
}
// Value in the test's main unit, or null when the unit is not known for this test.
export function toMain(testKey, value, unit) {
  const t = TEST[testKey]; if (!t || value == null || !isFinite(value)) return null;
  const u = normUnit(unit); if (u === t.unit || (t.unit === 'ratio' && !u)) return value;
  const f = t.conv[u]; if (!f) return null;
  return f === 'ifcc' ? value * 0.09148 + 2.152 : value * Number(f);
}
export const unitsFor = k => TEST[k] ? [TEST[k].unit, ...Object.keys(TEST[k].conv)].map(unitLabel) : [];
export const KNOWN_UNITS = new Set([...Object.keys(SAME).filter(u => u !== 's'), ...Object.values(SAME), ...TESTS.flatMap(t => [t.unit, ...Object.keys(t.conv)]), 'iu/ml', 'ng/l', 'miu/ml', 'mg/24hrs', 'u/ml'].map(normUnit));

export const VACCINES = ['BCG', 'Hepatitis B', 'Polio (OPV)', 'Polio (IPV)', 'Pentavalent (DTP, Hep B, Hib)', 'DTP', 'Tdap or Td', 'Rotavirus', 'Pneumococcal (PCV)', 'Pneumococcal (PPSV23)', 'Measles and rubella (MR)', 'MMR', 'Varicella', 'Hepatitis A', 'Typhoid', 'Influenza', 'HPV', 'Meningococcal', 'Japanese encephalitis', 'Rabies', 'Yellow fever', 'Cholera', 'Shingles', 'COVID-19'];
