// ============================================================================
// RÉFÉRENTIEL NOMS COMPLETS DES 72 ENTREPRISES + HELPERS ANSI COULEURS DISCORD
// ============================================================================

export const COMPANY_NAMES = {
  // Technologie (20)
  NVDA: 'NVIDIA',
  AVGO: 'Broadcom',
  MU: 'Micron',
  SNDK: 'SanDisk',
  ANET: 'Arista Networks',
  AMD: 'AMD',
  TSM: 'TSMC',
  MSFT: 'Microsoft',
  GOOGL: 'Alphabet (Google)',
  AAPL: 'Apple',
  META: 'Meta',
  AMZN: 'Amazon',
  ORCL: 'Oracle',
  CRM: 'Salesforce',
  NOW: 'ServiceNow',
  ADBE: 'Adobe',
  QCOM: 'Qualcomm',
  TXN: 'Texas Instruments',
  INTU: 'Intuit',
  PANW: 'Palo Alto Networks',
  // IA / Data (5)
  PLTR: 'Palantir',
  CRWD: 'CrowdStrike',
  SNOW: 'Snowflake',
  APP: 'AppLovin',
  IBM: 'IBM',
  // Finance (11)
  JPM: 'JPMorgan Chase',
  V: 'Visa',
  BAC: 'Bank of America',
  SOFI: 'SoFi',
  SCHW: 'Charles Schwab',
  MA: 'Mastercard',
  GS: 'Goldman Sachs',
  MS: 'Morgan Stanley',
  BLK: 'BlackRock',
  AXP: 'American Express',
  COIN: 'Coinbase',
  // Santé (10)
  LLY: 'Eli Lilly',
  UNH: 'UnitedHealth',
  MRNA: 'Moderna',
  GEHC: 'GE HealthCare',
  JNJ: 'Johnson & Johnson',
  ABBV: 'AbbVie',
  MRK: 'Merck',
  TMO: 'Thermo Fisher',
  ISRG: 'Intuitive Surgical',
  VRTX: 'Vertex Pharma',
  // Consommation (11)
  COST: 'Costco',
  WMT: 'Walmart',
  NFLX: 'Netflix',
  CMG: 'Chipotle',
  TSLA: 'Tesla',
  HD: 'Home Depot',
  MCD: "McDonald's",
  DIS: 'Disney',
  UBER: 'Uber',
  BKNG: 'Booking',
  PG: 'Procter & Gamble',
  // Industriel (7)
  GE: 'GE Aerospace',
  ETN: 'Eaton',
  CAT: 'Caterpillar',
  RTX: 'RTX (Raytheon)',
  HON: 'Honeywell',
  LMT: 'Lockheed Martin',
  BA: 'Boeing',
  // Énergie (4)
  XOM: 'ExxonMobil',
  CVX: 'Chevron',
  COP: 'ConocoPhillips',
  SLB: 'SLB',
  // Chimie / Matériaux (4)
  LIN: 'Linde',
  SHW: 'Sherwin-Williams',
  FCX: 'Freeport-McMoRan',
  NEM: 'Newmont',
  // Pool élargi renouvellement mensuel automatique (S&P 100 / Nasdaq 100)
  ASML: 'ASML', KLAC: 'KLA Corp', LRCX: 'Lam Research', AMAT: 'Applied Materials',
  SNPS: 'Synopsys', CDNS: 'Cadence Design', FTNT: 'Fortinet', ARM: 'Arm Holdings',
  CSCO: 'Cisco', INTC: 'Intel', DDOG: 'Datadog', NET: 'Cloudflare', SHOP: 'Shopify',
  DELL: 'Dell Technologies', SMCI: 'Super Micro Computer',
  WFC: 'Wells Fargo', C: 'Citigroup', PGR: 'Progressive', BX: 'Blackstone', KKR: 'KKR', SPGI: 'S&P Global',
  AMGN: 'Amgen', GILD: 'Gilead Sciences', REGN: 'Regeneron', SYK: 'Stryker', BSX: 'Boston Scientific',
  LOW: "Lowe's", TJX: 'TJX Companies', KO: 'Coca-Cola', PEP: 'PepsiCo', ABNB: 'Airbnb', NKE: 'Nike',
  DE: 'Deere & Co', UNP: 'Union Pacific', GEV: 'GE Vernova', CEG: 'Constellation Energy', VST: 'Vistra',
  EOG: 'EOG Resources', MPC: 'Marathon Petroleum', PSX: 'Phillips 66', OXY: 'Occidental Petroleum',
  APD: 'Air Products', ECL: 'Ecolab', NUE: 'Nucor',
  // Indices & Référentiels Macro
  SPY: 'S&P 500',
  QQQ: 'Nasdaq 100',
  IWM: 'Russell 2000',
  VIXY: 'Volatilité VIX',
  TLT: 'Obligations US 20+ ans (TLT)',
  HYG: 'Crédit High Yield US (HYG)',
  SMH: 'Semi-conducteurs (SMH)',
  GLD: 'Or (GLD)'
};

export function companyName(sym) {
  const key = String(sym || '').toUpperCase().trim();
  return COMPANY_NAMES[key] || key;
}

// --- Helpers ANSI natifs Discord (Gras Vert pour gains, Gras Rouge pour pertes) ---
export const ANSI = {
  reset: '\u001b[0m',
  boldWhite: '\u001b[1;37m',
  boldGreen: '\u001b[1;32m',
  boldRed: '\u001b[1;31m',
  boldCyan: '\u001b[1;36m',
  boldYellow: '\u001b[1;33m',
  boldPurple: '\u001b[1;35m',
  gray: '\u001b[0;30m'
};

export function ansiPnl(val, text) {
  const col = Number(val) >= 0 ? ANSI.boldGreen : ANSI.boldRed;
  return `${col}${text}${ANSI.reset}`;
}

export function ansiBold(text) {
  return `${ANSI.boldWhite}${text}${ANSI.reset}`;
}
