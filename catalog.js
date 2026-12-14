// Asset & liability catalogue. method: manual | units | metal ; fx = may be foreign currency
const A = (cat, liq, method, subs, extra = {}) => ({ kind: 'asset', cat, liq, method, subs, ...extra });
export const CATALOG = [
  A('Cash and bank', 'Liquid', 'manual', ['Cash in hand','Savings account','Current account','Salary account','NRE account','NRO account','FCNR deposit','Foreign bank account','Wallet / prepaid card','Forex card or foreign cash']),
  A('Deposits', 'Within 1 year', 'manual', ['Bank fixed deposit','Recurring deposit','Corporate / NBFC FD','Post Office Time Deposit','Post Office RD','Post Office MIS','National Savings Certificate (NSC)','Kisan Vikas Patra (KVP)','Senior Citizens Savings Scheme (SCSS)','Sukanya Samriddhi (SSY)','Mahila Samman Savings Certificate']),
  A('Retirement', 'Locked in', 'manual', ['EPF','VPF','PPF','NPS Tier I','NPS Tier II','Atal Pension Yojana','Superannuation fund','Gratuity (accrued)','Foreign retirement (401k, IRA, UK pension, other)']),
  A('Equity', 'Liquid', 'units', ['Indian stocks','Foreign stocks','ESOP / RSU (vested)','ESOP / RSU (unvested, optional)','Unlisted / pre-IPO shares','Startup or angel investment','PMS','AIF'], { liqOverride: { 'Unlisted / pre-IPO shares': 'Illiquid', 'Startup or angel investment': 'Illiquid', 'ESOP / RSU (unvested, optional)': 'Locked in', 'AIF': 'Locked in' } }),
  A('Mutual funds and ETFs', 'Liquid', 'units', ['Equity fund','ELSS','Debt fund','Hybrid fund','Index fund','International fund / FoF','Equity ETF','Debt ETF','Liquid fund'], { liqOverride: { 'ELSS': 'Locked in' } }),
  A('Bonds and fixed income', 'Within 1 year', 'units', ['Government securities (G-Sec)','Treasury bills','State development loans','RBI Floating Rate Savings Bonds','Tax-free bonds','Capital gains (54EC) bonds','Corporate bonds / NCDs','P2P lending']),
  A('Gold and precious metals', 'Liquid', 'metal', ['Gold jewellery','Gold coins / bars','Sovereign Gold Bonds (SGB)','Digital gold','Gold ETF / gold fund','Silver jewellery / articles','Silver coins / bars','Silver ETF','Platinum'], {
    subMethod: { 'Gold ETF / gold fund': 'units', 'Silver ETF': 'units' },
    subMetal: { 'Gold jewellery': 'gold', 'Gold coins / bars': 'gold', 'Sovereign Gold Bonds (SGB)': 'gold', 'Digital gold': 'gold', 'Silver jewellery / articles': 'silver', 'Silver coins / bars': 'silver', 'Platinum': 'platinum' },
    liqOverride: { 'Gold jewellery': 'Illiquid', 'Sovereign Gold Bonds (SGB)': 'Locked in' } }),
  A('Gems and jewellery (non-metal)', 'Illiquid', 'manual', ['Diamonds','Precious stones','Making-charge value (optional)']),
  A('Real estate', 'Illiquid', 'manual', ['Primary home','Second home','Rental property','Residential plot','Agricultural land','Commercial property','Under-construction property (amount paid)','REITs','InvITs'], { liqOverride: { 'REITs': 'Liquid', 'InvITs': 'Liquid' } }),
  A('Insurance with cash value', 'Locked in', 'manual', ['ULIP (fund value)','Endowment / money-back (surrender value)','Whole-life policy','Pension / annuity plan']),
  A('Business and receivables', 'Illiquid', 'manual', ['Business / partnership stake','Proprietorship capital','Money lent to others','Rent / security deposit paid','Advance paid','Tax refund due'], { liqOverride: { 'Money lent to others': 'Within 1 year', 'Tax refund due': 'Within 1 year' } }),
  A('Vehicles', 'Illiquid', 'manual', ['Car','Two-wheeler','Commercial vehicle','Other']),
  A('Alternatives and collectibles', 'Illiquid', 'manual', ['Cryptocurrency','Art','Watches','Coins and stamps','Other collectibles'], { liqOverride: { 'Cryptocurrency': 'Liquid' } }),
  A('Personal property', 'Illiquid', 'manual', ['Electronics','Furniture','Appliances','Other'], { offByDefault: true }),
];
const L = (cat, subs, fields) => ({ kind: 'liability', cat, liq: 'Within 1 year', method: 'manual', subs, fields });
export const LIABILITIES = [
  L('Home and property loans', ['Home loan','Top-up loan','Loan against property','Plot loan'], ['rate','emi','end']),
  L('Vehicle loans', ['Car loan','Two-wheeler loan'], ['rate','emi','end']),
  L('Personal and consumer credit', ['Personal loan','Consumer durable loan','Buy now pay later','Credit card outstanding'], ['rate','due']),
  L('Education loans', ['Education loan'], ['rate','emi','end']),
  L('Secured against assets', ['Gold loan','Loan against shares / mutual funds','Loan against FD','Loan against insurance policy','Loan against PPF'], ['rate','linked']),
  L('Business borrowing', ['Business term loan','Overdraft / cash credit','Credit line'], ['rate']),
  L('Personal dues and other', ['Borrowed from family or friends','Tax payable','Unpaid bills','Other'], ['due']),
];
export const ALL = [...CATALOG, ...LIABILITIES];
export const OWNERS = ['Self','Spouse','Joint','Child','Parent'];
export const LIQ = ['Liquid','Within 1 year','Locked in','Illiquid'];
export const CURRENCIES = ['INR','USD','EUR','GBP','AED','SGD','CAD','AUD','JPY','CHF'];
export const PURITY = { gold: [['24K',1],['22K',22/24],['18K',0.75],['14K',14/24]], silver: [['999',1],['925',0.925]], platinum: [['950',0.95]] };
export function spec(kind, cat, sub) {
  const c = ALL.find(x => x.kind === kind && x.cat === cat); if (!c) return null;
  const method = (c.subMethod && c.subMethod[sub]) || c.method;
  return { method, metal: c.subMetal?.[sub], liq: c.liqOverride?.[sub] || c.liq, fields: c.fields || [] };
}
