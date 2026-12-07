// ============================================================================
// GESTIONNAIRE D'UNIVERS DYNAMIQUE MENSUEL v6.5 (ml4t-define-universe)
// Reconstitue automatiquement la liste des 72 grandes capitalisations US
// 1 fois par mois (1er jour ouvré du mois dans audit.mjs ou REFRESH_UNIVERSE=1) :
//  - Pool élargi de ~115 valeurs liquides US (S&P 100 / Nasdaq 100 / leaders)
//  - Critères objectifs anti-snooping : Prix >= $15, actif/tradable, ADV20 >= $150M/j
//  - Conservation OBLIGATOIRE de toute position actuellement ouverte en portefeuille
//  - Équilibre sectoriel garanti (Breadth 72 actions toujours représentative)
//  - Stockage versionné sur GCS (state/universe_active.json) + fallback statique sûr
// ============================================================================

import { loadGcsJson, saveGcsJson } from './data_enrichment.mjs';

export const UNIVERSE_STATE_OBJECT = 'state/universe_active.json';
export const TARGET_UNIVERSE_SIZE = 72;

// Liste statique de secours (100% garantie si GCS vide ou indisponible)
export const DEFAULT_SYMBOLS_72 = [
  'NVDA','AVGO','MU','SNDK','ANET','AMD','TSM','MSFT','GOOGL','AAPL','META','AMZN',
  'ORCL','CRM','NOW','ADBE','QCOM','TXN','INTU','PANW',
  'PLTR','CRWD','SNOW','APP','IBM',
  'JPM','V','BAC','SOFI','SCHW','MA','GS','MS','BLK','AXP','COIN',
  'LLY','UNH','MRNA','GEHC','JNJ','ABBV','MRK','TMO','ISRG','VRTX',
  'COST','WMT','NFLX','CMG','TSLA','HD','MCD','DIS','UBER','BKNG','PG',
  'GE','ETN','CAT','RTX','HON','LMT','BA',
  'XOM','CVX','COP','SLB',
  'LIN','SHW','FCX','NEM'
];

// Pool élargi (~115 grandes capitalisations US liquides) avec cartographie sectorielle
export const CANDIDATE_POOL_SECTORS = {
  // Technologie (30)
  NVDA:'Technologie', AVGO:'Technologie', MU:'Technologie', SNDK:'Technologie', ANET:'Technologie',
  AMD:'Technologie', TSM:'Technologie', MSFT:'Technologie', GOOGL:'Technologie', AAPL:'Technologie',
  META:'Technologie', AMZN:'Technologie', ORCL:'Technologie', CRM:'Technologie', NOW:'Technologie',
  ADBE:'Technologie', QCOM:'Technologie', TXN:'Technologie', INTU:'Technologie', PANW:'Technologie',
  ASML:'Technologie', KLAC:'Technologie', LRCX:'Technologie', AMAT:'Technologie', SNPS:'Technologie',
  CDNS:'Technologie', FTNT:'Technologie', ARM:'Technologie', CSCO:'Technologie', INTC:'Technologie',
  // IA / Data / Cloud (10)
  PLTR:'IA/Data', CRWD:'IA/Data', SNOW:'IA/Data', APP:'IA/Data', IBM:'IA/Data',
  DDOG:'IA/Data', NET:'IA/Data', SHOP:'IA/Data', DELL:'IA/Data', SMCI:'IA/Data',
  // Finance (17)
  JPM:'Finance', V:'Finance', BAC:'Finance', SOFI:'Finance', SCHW:'Finance', MA:'Finance',
  GS:'Finance', MS:'Finance', BLK:'Finance', AXP:'Finance', COIN:'Finance',
  WFC:'Finance', C:'Finance', PGR:'Finance', BX:'Finance', KKR:'Finance', SPGI:'Finance',
  // Santé (15)
  LLY:'Sante', UNH:'Sante', MRNA:'Sante', GEHC:'Sante', JNJ:'Sante', ABBV:'Sante',
  MRK:'Sante', TMO:'Sante', ISRG:'Sante', VRTX:'Sante', AMGN:'Sante', GILD:'Sante',
  REGN:'Sante', SYK:'Sante', BSX:'Sante',
  // Consommation (17)
  COST:'Consommation', WMT:'Consommation', NFLX:'Consommation', CMG:'Consommation', TSLA:'Consommation',
  HD:'Consommation', MCD:'Consommation', DIS:'Consommation', UBER:'Consommation', BKNG:'Consommation',
  PG:'Consommation', LOW:'Consommation', TJX:'Consommation', KO:'Consommation', PEP:'Consommation',
  ABNB:'Consommation', NKE:'Consommation',
  // Industriel & Énergie Électrique IA (12)
  GE:'Industriel', ETN:'Industriel', CAT:'Industriel', RTX:'Industriel', HON:'Industriel',
  LMT:'Industriel', BA:'Industriel', DE:'Industriel', UNP:'Industriel', GEV:'Industriel',
  CEG:'Industriel', VST:'Industriel',
  // Énergie (8)
  XOM:'Energie', CVX:'Energie', COP:'Energie', SLB:'Energie',
  EOG:'Energie', MPC:'Energie', PSX:'Energie', OXY:'Energie',
  // Chimie & Matériaux (7)
  LIN:'Chimie', SHW:'Chimie', FCX:'Chimie', NEM:'Chimie',
  APD:'Chimie', ECL:'Chimie', NUE:'Chimie',
  // Core ETFs
  SPY:'Indice Core', QQQ:'Indice Core', GLD:'Indice Core'
};

// Plafonds & planchers sectoriels pour garantir une Breadth équilibrée sur 72 actions
const SECTOR_QUOTAS = {
  Technologie:  { min: 16, max: 22 },
  'IA/Data':    { min: 4,  max: 7  },
  Finance:      { min: 9,  max: 12 },
  Sante:        { min: 8,  max: 12 },
  Consommation: { min: 9,  max: 12 },
  Industriel:   { min: 6,  max: 9  },
  Energie:      { min: 4,  max: 6  },
  Chimie:       { min: 4,  max: 6  }
};

export async function loadActiveUniverse(gcpToken, universeConfig = null) {
  if (universeConfig?.mode === 'custom' && Array.isArray(universeConfig.customSymbols) && universeConfig.customSymbols.length >= 10) {
    const sectors = { ...CANDIDATE_POOL_SECTORS };
    for (const s of universeConfig.customSymbols) {
      if (!sectors[s]) sectors[s] = 'Autre';
    }
    return {
      symbols: [...universeConfig.customSymbols],
      sectors,
      month: 'custom',
      source: 'STRATEGY_CUSTOM'
    };
  }
  const saved = await loadGcsJson(UNIVERSE_STATE_OBJECT, gcpToken, null);
  if (saved && Array.isArray(saved.symbols) && saved.symbols.length >= 60 && saved.symbols.length <= 74) {
    const sectors = { ...CANDIDATE_POOL_SECTORS, ...(saved.sectors || {}) };
    return {
      symbols: saved.symbols,
      sectors,
      month: saved.month || 'cached',
      source: 'GCS_DYNAMIC'
    };
  }
  return {
    symbols: [...DEFAULT_SYMBOLS_72],
    sectors: { ...CANDIDATE_POOL_SECTORS },
    month: 'static',
    source: 'STATIC_DEFAULT'
  };
}

// Sélection déterministe Point-in-Time des 72 actions les plus liquides (ADV20, prix >= $15, quotas sectoriels, conservation positions)
export function selectUniverse72({ metricsBySym = {}, heldSymbols = [], minPrice = 15.0, minAdvUsd = 150_000_000, minDays = 15 }) {
  const heldSet = new Set((heldSymbols || []).map(s => String(s || '').toUpperCase()).filter(s => CANDIDATE_POOL_SECTORS[s] && CANDIDATE_POOL_SECTORS[s] !== 'Indice Core'));
  const eligible = [];

  for (const [sym, sec] of Object.entries(CANDIDATE_POOL_SECTORS)) {
    if (sec === 'Indice Core') continue;
    const m = metricsBySym[sym];
    const isHeld = heldSet.has(sym);
    if (!isHeld) {
      if (!m || !m.tradable) continue;
      if (Number(m.price || 0) < minPrice) continue;
      if (Number(m.adv20_usd || 0) < minAdvUsd) continue;
      if (Number(m.days || 0) < minDays) continue;
    }
    eligible.push({
      symbol: sym,
      sector: sec,
      adv20: Number(m?.adv20_usd || 0),
      price: Number(m?.price || 0),
      isHeld
    });
  }

  eligible.sort((a, b) => (b.isHeld - a.isHeld) || (b.adv20 - a.adv20));

  const selected = [];
  const selectedSet = new Set();
  const secCounts = {};

  const tryAdd = (item, ignoreMax = false) => {
    if (selectedSet.has(item.symbol) || selected.length >= TARGET_UNIVERSE_SIZE) return false;
    const q = SECTOR_QUOTAS[item.sector] || { min: 0, max: 12 };
    const cur = secCounts[item.sector] || 0;
    if (!ignoreMax && cur >= q.max) return false;
    selected.push(item.symbol);
    selectedSet.add(item.symbol);
    secCounts[item.sector] = cur + 1;
    return true;
  };

  // Passe 1 : Verrouiller 100% des positions actuellement détenues (ne jamais rendre orpheline une ligne ouverte)
  for (const item of eligible) {
    if (item.isHeld) tryAdd(item, true);
  }

  // Passe 2 : Garantir les planchers sectoriels (Breadth représentative de toute l'économie US)
  for (const [sec, q] of Object.entries(SECTOR_QUOTAS)) {
    const inSec = eligible.filter(x => x.sector === sec && !selectedSet.has(x.symbol)).sort((a, b) => b.adv20 - a.adv20);
    for (const item of inSec) {
      if ((secCounts[sec] || 0) >= q.min) break;
      tryAdd(item, false);
    }
  }

  // Passe 3 : Compléter jusqu'à 72 par plus fort Dollar-Volume 20j en respectant les plafonds sectoriels
  const remaining = eligible.filter(x => !selectedSet.has(x.symbol)).sort((a, b) => b.adv20 - a.adv20);
  for (const item of remaining) {
    if (selected.length >= TARGET_UNIVERSE_SIZE) break;
    tryAdd(item, false);
  }

  // Passe 4 (sécurité) : si < 72 (ex: données partielles), compléter avec DEFAULT_SYMBOLS_72
  if (selected.length < TARGET_UNIVERSE_SIZE) {
    for (const s of DEFAULT_SYMBOLS_72) {
      if (selected.length >= TARGET_UNIVERSE_SIZE) break;
      if (!selectedSet.has(s)) {
        selected.push(s);
        selectedSet.add(s);
      }
    }
  }

  return { symbols: selected.slice(0, TARGET_UNIVERSE_SIZE), sectorCounts: secCounts };
}

// Exécuté automatiquement 1x/mois dans audit.mjs (1er jour ouvré du mois ou REFRESH_UNIVERSE=1)
export async function refreshMonthlyUniverseIfNeeded({ alpacaHeaders, heldSymbols = [], gcpToken, force = false }) {
  const currentMonth = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' }).format(new Date()).slice(0, 7);
  const existing = await loadGcsJson(UNIVERSE_STATE_OBJECT, gcpToken, null);
  if (!force && existing && existing.month === currentMonth && Array.isArray(existing.symbols) && existing.symbols.length === TARGET_UNIVERSE_SIZE) {
    return { refreshed: false, state: existing };
  }

  const allCands = Object.keys(CANDIDATE_POOL_SECTORS).filter(s => CANDIDATE_POOL_SECTORS[s] !== 'Indice Core');
  const startDate = new Date(Date.now() - 40 * 86400 * 1000).toISOString().slice(0, 10);
  const endSipIso = new Date(Date.now() - 20 * 60 * 1000).toISOString();

  // 1) Vérifier la tradabilité sur Alpaca (1 appel léger pour actifs US)
  let tradableSet = null;
  try {
    const resA = await fetch('https://paper-api.alpaca.markets/v2/assets?status=active&asset_class=us_equity', {
      headers: alpacaHeaders, signal: AbortSignal.timeout(15000)
    });
    if (resA.ok) {
      const arr = await resA.json();
      tradableSet = new Set(arr.filter(a => a.tradable && a.status === 'active').map(a => String(a.symbol || '').toUpperCase()));
    }
  } catch { /* fallback: considérer le pool comme tradable si l'endpoint assets est lent */ }

  // 2) Récupérer 30j de barres SIP 1Day par lots de 40 pour calculer Prix & ADV20 ($)
  const metricsBySym = {};
  for (let i = 0; i < allCands.length; i += 40) {
    const chunk = allCands.slice(i, i + 40).join(',');
    try {
      const url = `https://data.alpaca.markets/v2/stocks/bars?symbols=${chunk}&timeframe=1Day&start=${startDate}&end=${encodeURIComponent(endSipIso)}&limit=10000&feed=sip&adjustment=split&sort=asc`;
      const res = await fetch(url, { headers: alpacaHeaders, signal: AbortSignal.timeout(20000) });
      if (!res.ok) continue;
      const data = await res.json();
      for (const [sym, bars] of Object.entries(data.bars || {})) {
        if (!Array.isArray(bars) || bars.length === 0) continue;
        const recent = bars.slice(-20);
        const lastC = Number(recent[recent.length - 1]?.c || 0);
        const adv20 = recent.reduce((a, b) => a + Number(b.c || 0) * Number(b.v || 0), 0) / recent.length;
        metricsBySym[sym] = {
          tradable: tradableSet ? tradableSet.has(sym) : true,
          price: lastC,
          adv20_usd: Math.round(adv20),
          days: recent.length
        };
      }
    } catch { /* continuer sur les autres lots */ }
  }

  const prevSymbols = Array.isArray(existing?.symbols) ? existing.symbols : DEFAULT_SYMBOLS_72;
  const { symbols, sectorCounts } = selectUniverse72({ metricsBySym, heldSymbols });
  const prevSet = new Set(prevSymbols);
  const newSet = new Set(symbols);
  const added = symbols.filter(s => !prevSet.has(s));
  const removed = prevSymbols.filter(s => !newSet.has(s));

  const newState = {
    month: currentMonth,
    updated_at: new Date().toISOString(),
    symbols,
    sectors: Object.fromEntries(symbols.map(s => [s, CANDIDATE_POOL_SECTORS[s] || 'Autre'])),
    sector_counts: sectorCounts,
    diff: { added, removed }
  };

  await saveGcsJson(UNIVERSE_STATE_OBJECT, newState, gcpToken);
  return { refreshed: true, state: newState };
}
