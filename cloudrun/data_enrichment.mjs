// ============================================================================
// MODULE D'ENRICHISSEMENT DONNÉES v5.1 — ALPACA NEWS + SEC EDGAR + FINNHUB
// 0 dépendance externe (Node.js 22+ natif) — 100% gratuit (0 EUR)
// - Alpaca News API (Benzinga live, inclus dans les clés Alpaca existantes)
// - SEC EDGAR XBRL API (bilans officiels 10-K/10-Q, cache hebdo GCS)
// - Finnhub Free API (calendrier Earnings + surprises EPS, cache quotidien GCS)
// ============================================================================

const ALPACA_DATA_URL = 'https://data.alpaca.markets';
const SEC_USER_AGENT = process.env.SEC_USER_AGENT || 'PetitGateauTrading/1.0 (quant-research@petitgateautrading.local)';
const FINNHUB_KEY = process.env.FINNHUB_API_KEY || '';
const STATE_GCS_BUCKET = process.env.STATE_GCS_BUCKET || '';

export const FUNDAMENTALS_CACHE_OBJECT = 'state/fundamentals_cache.json';
export const FINNHUB_CACHE_OBJECT = 'state/finnhub_cache.json';

const round = (v, d = 2) => (v === null || v === undefined || Number.isNaN(Number(v))) ? null : Number(Number(v).toFixed(d));
const sleep = (ms) => new Promise(r => setTimeout(r, ms));

// --- Helpers GCS génériques ---
export async function getGcpMetadataToken() {
  try {
    const res = await fetch('http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/token', {
      headers: { 'Metadata-Flavor': 'Google' },
      signal: AbortSignal.timeout(3000)
    });
    if (!res.ok) return null;
    const data = await res.json();
    return data.access_token || null;
  } catch { return null; }
}

export async function loadGcsJson(objectName, token, fallbackVal = null) {
  if (!token || !STATE_GCS_BUCKET) return fallbackVal;
  try {
    const url = `https://storage.googleapis.com/storage/v1/b/${encodeURIComponent(STATE_GCS_BUCKET)}/o/${encodeURIComponent(objectName)}?alt=media`;
    const res = await fetch(url, { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(5000) });
    if (!res.ok) return fallbackVal;
    return await res.json();
  } catch { return fallbackVal; }
}

export async function saveGcsJson(objectName, data, token) {
  if (!token || !STATE_GCS_BUCKET) return false;
  try {
    const url = `https://storage.googleapis.com/upload/storage/v1/b/${encodeURIComponent(STATE_GCS_BUCKET)}/o?uploadType=media&name=${encodeURIComponent(objectName)}`;
    const res = await fetch(url, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
      signal: AbortSignal.timeout(8000)
    });
    return res.ok;
  } catch (e) {
    console.warn(`Sauvegarde GCS (${objectName}) échouée: ${e.message}`);
    return false;
  }
}

// ============================================================================
// 1. ALPACA NEWS API (Benzinga live — inclus gratuitement avec clés Alpaca)
// ============================================================================
export async function fetchAlpacaNewsMap(symbols, alpacaHeaders, { hoursBack = 36, maxPerSymbol = 2, limit = 50 } = {}) {
  const uniqueSyms = [...new Set((symbols || []).filter(Boolean).map(s => String(s).toUpperCase()))];
  if (uniqueSyms.length === 0) return {};

  const startIso = new Date(Date.now() - hoursBack * 3600 * 1000).toISOString();
  const newsMap = {};
  // Batch par paquets de 35 symboles pour rester sous les limites d'URL
  const chunks = [];
  for (let i = 0; i < uniqueSyms.length; i += 35) chunks.push(uniqueSyms.slice(i, i + 35));

  await Promise.all(chunks.map(async (chunk) => {
    try {
      const url = `${ALPACA_DATA_URL}/v1beta1/news?symbols=${encodeURIComponent(chunk.join(','))}&start=${encodeURIComponent(startIso)}&limit=${limit}&sort=desc`;
      const res = await fetch(url, { headers: alpacaHeaders, signal: AbortSignal.timeout(10000) });
      if (!res.ok) return;
      const data = await res.json();
      const articles = Array.isArray(data.news) ? data.news : [];
      for (const art of articles) {
        const headline = String(art.headline || '').replace(/\s+/g, ' ').trim();
        if (!headline) continue;
        const created = String(art.created_at || '').slice(0, 16).replace('T', ' ');
        const artSyms = Array.isArray(art.symbols) ? art.symbols : [];
        for (const s of artSyms) {
          const sym = String(s).toUpperCase();
          if (!chunk.includes(sym)) continue;
          if (!newsMap[sym]) newsMap[sym] = [];
          if (newsMap[sym].length < maxPerSymbol && !newsMap[sym].some(x => x.headline === headline)) {
            newsMap[sym].push({ at: created, source: art.source || 'benzinga', headline: headline.slice(0, 160) });
          }
        }
      }
    } catch (e) {
      console.warn(`Alpaca News erreur (non bloquant): ${e.message}`);
    }
  }));

  return newsMap;
}

// ============================================================================
// 2. SEC EDGAR XBRL API (Bilans officiels 10-K/10-Q — 100% gratuit, sans clé)
// ============================================================================
function extractFactSeries(factsObj, namespaces, tagNames, unitCandidates = ['USD']) {
  for (const ns of namespaces) {
    const nsObj = factsObj?.[ns];
    if (!nsObj) continue;
    for (const tag of tagNames) {
      const concept = nsObj[tag];
      if (!concept?.units) continue;
      for (const u of unitCandidates) {
        const arr = concept.units[u];
        if (Array.isArray(arr) && arr.length > 0) return arr;
      }
    }
  }
  return [];
}

function getLatestFlowMetrics(entries) {
  if (!entries || entries.length === 0) return { latest: null, prevYear: null, yoyPct: null, form: null, end: null };
  // Garder les périodes ~trimestrielles (70-115j) ou annuelles (340-390j) sur 10-Q / 10-K / 20-F
  const valid = entries
    .filter(e => ['10-Q', '10-K', '20-F'].includes(e.form) && e.start && e.end && typeof e.val === 'number')
    .map(e => {
      const days = Math.round((Date.parse(e.end) - Date.parse(e.start)) / 86400000);
      return { ...e, _days: days, _endMs: Date.parse(e.end) };
    })
    .filter(e => (e._days >= 70 && e._days <= 115) || (e._days >= 340 && e._days <= 390));

  if (valid.length === 0) return { latest: null, prevYear: null, yoyPct: null, form: null, end: null };

  // Préférer les données trimestrielles récentes ; sinon annuelles (20-F ex: TSM)
  const quarterly = valid.filter(e => e._days <= 115).sort((a, b) => b._endMs - a._endMs || (b.filed || '').localeCompare(a.filed || ''));
  const annual = valid.filter(e => e._days >= 340).sort((a, b) => b._endMs - a._endMs || (b.filed || '').localeCompare(a.filed || ''));
  const pool = quarterly.length >= 2 ? quarterly : annual;
  if (pool.length === 0) return { latest: null, prevYear: null, yoyPct: null, form: null, end: null };

  // Dédupliquer par date de fin de période (garder le dépôt le plus récent)
  const byEnd = new Map();
  for (const e of pool) {
    if (!byEnd.has(e.end)) byEnd.set(e.end, e);
  }
  const dedup = Array.from(byEnd.values()).sort((a, b) => b._endMs - a._endMs);
  const latest = dedup[0];
  // Trouver la période comparable ~1 an plus tôt (330 à 400 jours avant)
  const prevYear = dedup.find(e => {
    const diffDays = (latest._endMs - e._endMs) / 86400000;
    return diffDays >= 330 && diffDays <= 405;
  });

  let yoyPct = null;
  if (prevYear && Math.abs(prevYear.val) > 0) {
    yoyPct = round(((latest.val - prevYear.val) / Math.abs(prevYear.val)) * 100, 1);
  }
  return { latest: latest.val, prevYear: prevYear?.val ?? null, yoyPct, form: latest.form, end: latest.end };
}

function getLatestInstantValue(entries) {
  if (!entries || entries.length === 0) return null;
  const valid = entries
    .filter(e => ['10-Q', '10-K', '20-F'].includes(e.form) && e.end && typeof e.val === 'number')
    .sort((a, b) => Date.parse(b.end) - Date.parse(a.end) || (b.filed || '').localeCompare(a.filed || ''));
  return valid[0]?.val ?? null;
}

function parseSecCompanyFacts(factsJson) {
  const facts = factsJson?.facts || {};
  const ns = ['us-gaap', 'ifrs-full'];

  const rev = getLatestFlowMetrics(extractFactSeries(facts, ns, [
    'RevenueFromContractWithCustomerExcludingAssessedTax',
    'Revenues',
    'SalesRevenueNet',
    'RevenueFromContractWithCustomerIncludingAssessedTax',
    'Revenue'
  ]));
  const opInc = getLatestFlowMetrics(extractFactSeries(facts, ns, [
    'OperatingIncomeLoss',
    'ProfitLossFromOperatingActivities'
  ]));
  const netInc = getLatestFlowMetrics(extractFactSeries(facts, ns, [
    'NetIncomeLoss',
    'ProfitLoss'
  ]));
  const eps = getLatestFlowMetrics(extractFactSeries(facts, ns, [
    'EarningsPerShareDiluted',
    'DilutedEarningsLossPerShare'
  ], ['USD/shares', 'USD / shares']));

  const ocf = getLatestFlowMetrics(extractFactSeries(facts, ns, [
    'NetCashProvidedByUsedInOperatingActivities',
    'CashFlowsFromUsedInOperatingActivities'
  ]));
  const capex = getLatestFlowMetrics(extractFactSeries(facts, ns, [
    'PaymentsToAcquirePropertyPlantAndEquipment',
    'PurchaseOfPropertyPlantAndEquipmentClassifiedAsInvestingActivities'
  ]));

  const cash = getLatestInstantValue(extractFactSeries(facts, ns, [
    'CashAndCashEquivalentsAtCarryingValue',
    'CashCashEquivalentsAndShortTermInvestments',
    'CashAndCashEquivalents'
  ]));
  const debt = getLatestInstantValue(extractFactSeries(facts, ns, [
    'LongTermDebtNoncurrent',
    'LongTermDebt',
    'LongTermDebtAndCapitalLeaseObligations',
    'NoncurrentFinancialLiabilities'
  ]));
  const equity = getLatestInstantValue(extractFactSeries(facts, ns, [
    'StockholdersEquity',
    'StockholdersEquityIncludingPortionAttributableToNoncontrollingInterest',
    'Equity'
  ]));

  const opMarginPct = (rev.latest && rev.latest > 0 && opInc.latest !== null) ? round((opInc.latest / rev.latest) * 100, 1) : null;
  const netMarginPct = (rev.latest && rev.latest > 0 && netInc.latest !== null) ? round((netInc.latest / rev.latest) * 100, 1) : null;
  const fcfUsd = (ocf.latest !== null) ? (ocf.latest - Math.abs(capex.latest || 0)) : null;
  const debtToEquity = (debt !== null && equity && equity > 0) ? round(debt / equity, 2) : null;

  return {
    period_end: rev.end || netInc.end || null,
    form: rev.form || netInc.form || null,
    rev_b: rev.latest !== null ? round(rev.latest / 1e9, 2) : null,
    rev_yoy_pct: rev.yoyPct,
    eps_latest: eps.latest !== null ? round(eps.latest, 2) : null,
    eps_yoy_pct: eps.yoyPct,
    op_margin_pct: opMarginPct,
    net_margin_pct: netMarginPct,
    fcf_b: fcfUsd !== null ? round(fcfUsd / 1e9, 2) : null,
    cash_b: cash !== null ? round(cash / 1e9, 2) : null,
    debt_b: debt !== null ? round(debt / 1e9, 2) : null,
    debt_to_equity: debtToEquity
  };
}

export async function refreshSecFundamentalsCache(symbols, gcpToken, { force = false, maxAgeDays = 7 } = {}) {
  const existing = await loadGcsJson(FUNDAMENTALS_CACHE_OBJECT, gcpToken, null);
  const ageDays = existing?.updated_at ? (Date.now() - Date.parse(existing.updated_at)) / 86400000 : 999;
  if (!force && existing?.data && ageDays < maxAgeDays && Object.keys(existing.data).length >= 50) {
    return existing;
  }

  console.log(`[SEC EDGAR] Rafraîchissement des données comptables pour ${symbols.length} entreprises...`);
  let cikMap = {};
  try {
    const res = await fetch('https://www.sec.gov/files/company_tickers.json', {
      headers: { 'User-Agent': SEC_USER_AGENT, 'Accept-Encoding': 'gzip, deflate' },
      signal: AbortSignal.timeout(15000)
    });
    if (res.ok) {
      const raw = await res.json();
      for (const item of Object.values(raw)) {
        if (item?.ticker && item?.cik_str) {
          cikMap[String(item.ticker).toUpperCase()] = String(item.cik_str).padStart(10, '0');
        }
      }
    }
  } catch (e) {
    console.warn(`[SEC EDGAR] Impossible de charger company_tickers.json: ${e.message}`);
    return existing || { updated_at: null, data: {} };
  }

  const outData = { ...(existing?.data || {}) };
  let okCount = 0;
  // SEC EDGAR autorise max 10 req/sec -> on traite par lots de 4 avec pause 450ms (~6-8 req/sec)
  for (let i = 0; i < symbols.length; i += 4) {
    const batch = symbols.slice(i, i + 4);
    await Promise.all(batch.map(async (sym) => {
      const cik = cikMap[sym];
      if (!cik) return;
      try {
        const url = `https://data.sec.gov/api/xbrl/companyfacts/CIK${cik}.json`;
        const res = await fetch(url, {
          headers: { 'User-Agent': SEC_USER_AGENT, 'Accept-Encoding': 'gzip, deflate' },
          signal: AbortSignal.timeout(15000)
        });
        if (!res.ok) return;
        const json = await res.json();
        const parsed = parseSecCompanyFacts(json);
        if (parsed.period_end || parsed.rev_b !== null || parsed.net_margin_pct !== null) {
          outData[sym] = parsed;
          okCount++;
        }
      } catch { /* non bloquant */ }
    }));
    if (i + 4 < symbols.length) await sleep(450);
  }

  const cacheObj = { updated_at: new Date().toISOString(), count: Object.keys(outData).length, data: outData };
  await saveGcsJson(FUNDAMENTALS_CACHE_OBJECT, cacheObj, gcpToken);
  console.log(`[SEC EDGAR] Cache comptable mis à jour : ${okCount}/${symbols.length} entreprises rafraîchies (total=${cacheObj.count}).`);
  return cacheObj;
}

// ============================================================================
// 3. FINNHUB FREE API (Calendrier Earnings 48h + Consensus Analystes — 60 req/m)
// ============================================================================
export async function refreshFinnhubCache(symbols, gcpToken, { force = false, includeWeeklyRecs = true } = {}) {
  const todayET = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' }).format(new Date());
  const existing = await loadGcsJson(FINNHUB_CACHE_OBJECT, gcpToken, null);
  if (!FINNHUB_KEY) return existing || { date: null, earnings: {}, recs: {}, surprises: {} };
  if (!force && existing?.date === todayET && existing?.earnings && (!includeWeeklyRecs || existing?.surprises)) return existing;

  console.log('[FINNHUB] Rafraîchissement du calendrier Earnings (14 prochains jours)...');
  const symSet = new Set(symbols.map(s => String(s).toUpperCase()));
  const fromDate = todayET;
  const toDate = new Date(Date.now() + 14 * 86400000).toISOString().slice(0, 10);

  const earningsMap = {};
  try {
    const url = `https://finnhub.io/api/v1/calendar/earnings?from=${fromDate}&to=${toDate}&token=${encodeURIComponent(FINNHUB_KEY)}`;
    const res = await fetch(url, { signal: AbortSignal.timeout(12000) });
    if (res.ok) {
      const json = await res.json();
      const list = Array.isArray(json.earningsCalendar) ? json.earningsCalendar : [];
      for (const item of list) {
        const sym = String(item.symbol || '').toUpperCase();
        if (!symSet.has(sym)) continue;
        const dt = String(item.date || '');
        const daysAway = dt ? Math.round((Date.parse(dt) - Date.parse(todayET)) / 86400000) : 99;
        if (!earningsMap[sym] || daysAway < earningsMap[sym].days_away) {
          earningsMap[sym] = {
            date: dt,
            hour: item.hour || 'tbd', // bmo = avant ouverture, amc = après clôture
            eps_estimate: item.epsEstimate ?? null,
            rev_estimate_b: item.revenueEstimate ? round(item.revenueEstimate / 1e9, 2) : null,
            days_away: daysAway,
            imminent_48h: daysAway >= 0 && daysAway <= 2
          };
        }
      }
    }
  } catch (e) {
    console.warn(`[FINNHUB] Erreur calendrier earnings: ${e.message}`);
  }

  // Consensus analystes + Surprises EPS (PEAD) rafraîchis 1x/semaine hors séance (audit.mjs) pour respecter 60 req/min
  let recsMap = existing?.recs || {};
  let surprisesMap = existing?.surprises || {};
  const recsAgeDays = existing?.recs_updated_at ? (Date.now() - Date.parse(existing.recs_updated_at)) / 86400000 : 999;
  let recsUpdatedAt = existing?.recs_updated_at || null;
  if (includeWeeklyRecs && (force || recsAgeDays >= 7 || Object.keys(recsMap).length < 20 || Object.keys(surprisesMap).length < 20)) {
    const nextRecs = { ...recsMap };
    const nextSurprises = { ...surprisesMap };
    for (const sym of symbols) {
      try {
        const [resRec, resSurp] = await Promise.all([
          fetch(`https://finnhub.io/api/v1/stock/recommendation?symbol=${encodeURIComponent(sym)}&token=${encodeURIComponent(FINNHUB_KEY)}`, { signal: AbortSignal.timeout(8000) }),
          fetch(`https://finnhub.io/api/v1/stock/earnings?symbol=${encodeURIComponent(sym)}&limit=2&token=${encodeURIComponent(FINNHUB_KEY)}`, { signal: AbortSignal.timeout(8000) })
        ]);
        if (resRec.ok) {
          const arr = await resRec.json();
          const latest = Array.isArray(arr) ? arr[0] : null;
          if (latest) {
            const total = (latest.strongBuy || 0) + (latest.buy || 0) + (latest.hold || 0) + (latest.sell || 0) + (latest.strongSell || 0);
            const bullPct = total > 0 ? Math.round(((latest.strongBuy + latest.buy) / total) * 100) : null;
            nextRecs[sym] = { period: latest.period, strongBuy: latest.strongBuy, buy: latest.buy, hold: latest.hold, sell: latest.sell + (latest.strongSell || 0), bull_pct: bullPct };
          }
        }
        if (resSurp.ok) {
          const sArr = await resSurp.json();
          const sLatest = Array.isArray(sArr) ? sArr[0] : null;
          if (sLatest && sLatest.surprisePercent !== null && sLatest.surprisePercent !== undefined) {
            nextSurprises[sym] = {
              period: sLatest.period || null,
              actual: round(sLatest.actual, 2),
              estimate: round(sLatest.estimate, 2),
              surprise_pct: round(sLatest.surprisePercent, 2)
            };
          }
        }
      } catch { /* non bloquant */ }
      await sleep(2250); // 2 req / 2.25s = ~53 req/min -> 0 HTTP 429
    }
    recsMap = nextRecs;
    surprisesMap = nextSurprises;
    recsUpdatedAt = new Date().toISOString();
  }

  const cacheObj = { date: todayET, updated_at: new Date().toISOString(), recs_updated_at: recsUpdatedAt, earnings: earningsMap, recs: recsMap, surprises: surprisesMap };
  await saveGcsJson(FINNHUB_CACHE_OBJECT, cacheObj, gcpToken);
  console.log(`[FINNHUB] Cache mis à jour : ${Object.keys(earningsMap).length} earnings (14j), ${Object.keys(recsMap).length} consensus, ${Object.keys(surprisesMap).length} surprises EPS.`);
  return cacheObj;
}

// --- Lecture rapide en séance (bot.mjs / discord_qa.mjs : <100ms depuis GCS) ---
export async function loadEnrichmentCaches(gcpToken) {
  const [fundamentals, finnhub] = await Promise.all([
    loadGcsJson(FUNDAMENTALS_CACHE_OBJECT, gcpToken, { data: {} }),
    loadGcsJson(FINNHUB_CACHE_OBJECT, gcpToken, { earnings: {}, recs: {}, surprises: {} })
  ]);
  return {
    fundamentalsMap: fundamentals?.data || {},
    fundamentalsUpdatedAt: fundamentals?.updated_at || null,
    earningsMap: finnhub?.earnings || {},
    recsMap: finnhub?.recs || {},
    surprisesMap: finnhub?.surprises || {},
    finnhubDate: finnhub?.date || null
  };
}
