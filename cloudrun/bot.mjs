// ============================================================================
// PETIT GATEAU TRADING — ORCHESTRATEUR QUANTITATIF & MULTI-IA (100% AGNOSTIQUE)
// Google Cloud Run Job (Node.js 22+, 0 dépendance npm sur le moteur trading)
//
// Ce fichier NE contient AUCUNE stratégie prédéfinie : il fournit toutes les
// sources de données, les indicateurs, l'adaptateur Multi-IA et les garde-fous
// de sécurité, puis exécute VOTRE fonction `evaluateStrategy(ctx)` définie
// dans `strategy/my_strategy.mjs`.
// ============================================================================

import {
  fetchAlpacaNewsMap,
  loadEnrichmentCaches,
  refreshFinnhubCache,
  getGcpMetadataToken,
  loadGcsJson,
  saveGcsJson
} from './data_enrichment.mjs';
import { companyName, ansiPnl, ansiBold } from './company_names.mjs';
import {
  validateMarketData,
  evaluateKillSwitch,
  defaultKillSwitchState,
  sanitizeNewsList,
  sendCriticalDiscordAlert,
  configureRiskThresholds,
  KILL_SWITCH_OBJECT
} from './risk_guard.mjs';
import { loadActiveUniverse } from './universe_manager.mjs';
import * as indicators from './indicators.mjs';
import { loadUserStrategy } from './strategy_runtime.mjs';
import { generateDecisionJson, generateText, resolveAiConfig } from './llm_provider.mjs';

const ALPACA_TRADING_URL = process.env.ALPACA_TRADING_URL || 'https://paper-api.alpaca.markets';
const ALPACA_DATA_URL = 'https://data.alpaca.markets';
const FORCE_RUN = process.env.FORCE_RUN === '1' || process.env.FORCE_RUN === 'true';
const DRY_RUN = process.env.DRY_RUN === '1' || process.env.DRY_RUN === 'true';

const QUOTA_STATE_OBJECT = 'state/ai_quota_state.json';
const STRATEGY_STATE_OBJECT = 'state/strategy_state.json';
const DIGEST_STATE_OBJECT = 'state/hourly_digest_state.json';
const JOURNAL_PREFIX = 'state/journal_';
const DIGEST_INTERVAL_MS = 55 * 60 * 1000;
const CASH_SAFETY_MULT = 0.98; // Réserve technique 2% anti-slippage -> jamais de cash négatif

export const MACRO_SYMBOLS = ['SPY', 'QQQ', 'IWM', 'VIXY', 'TLT', 'HYG', 'SMH', 'GLD'];

const round = indicators.round;
const makeAlpacaHeaders = (key, secret) => ({
  'APCA-API-KEY-ID': key,
  'APCA-API-SECRET-KEY': secret,
  'Content-Type': 'application/json'
});

async function fetchJson(url, opts = {}, retries = 3, timeoutMs = 20000) {
  let lastErr;
  for (let i = 0; i < retries; i++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(url, { ...opts, signal: controller.signal });
      clearTimeout(timer);
      if (!res.ok) {
        const txt = await res.text().catch(() => '');
        const err = new Error(`HTTP ${res.status} on ${url.split('?')[0]}: ${txt.slice(0, 200)}`);
        err.status = res.status;
        if (res.status === 400 || res.status === 401 || res.status === 403 || res.status === 404 || res.status === 429) {
          err.noRetry = true;
          throw err;
        }
        throw err;
      }
      if (res.status === 204) return {};
      return await res.json();
    } catch (e) {
      clearTimeout(timer);
      lastErr = e;
      if (e.noRetry || i === retries - 1) throw e;
      await new Promise(r => setTimeout(r, 700 * (i + 1)));
    }
  }
  throw lastErr;
}

function getNowET() {
  const now = new Date();
  const date = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' }).format(now);
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'America/New_York', hour: '2-digit', minute: '2-digit', hour12: false
  }).formatToParts(now);
  const hh = Number(parts.find(p => p.type === 'hour')?.value || 0);
  const mm = Number(parts.find(p => p.type === 'minute')?.value || 0);
  return { date, minutesSinceMidnight: hh * 60 + mm, iso: now.toISOString() };
}

async function fetchHistoricalDailyBars(symbolsCsv, startDate, headers) {
  // Décalage de 20 min pour le flux SIP gratuit Alpaca
  const endSipIso = new Date(Date.now() - 20 * 60 * 1000).toISOString();
  try {
    return await fetchJson(
      `${ALPACA_DATA_URL}/v2/stocks/bars?symbols=${symbolsCsv}&timeframe=1Day&start=${startDate}&end=${encodeURIComponent(endSipIso)}&limit=10000&feed=sip&adjustment=split&sort=asc`,
      { headers }, 2, 25000
    );
  } catch (e) {
    console.warn(`Fallback barres 1Day IEX suite erreur SIP (${e.message})`);
    return await fetchJson(
      `${ALPACA_DATA_URL}/v2/stocks/bars?symbols=${symbolsCsv}&timeframe=1Day&start=${startDate}&limit=10000&feed=iex&adjustment=split&sort=asc`,
      { headers }, 3, 25000
    );
  }
}

// --- Validation dure & non contournable des ordres retournés par evaluateStrategy ---
export function validateOrders(rawDecision, ctx) {
  const profile = ctx.profile;
  const account = ctx.account;
  const positions = ctx.positions || [];
  const openOrders = ctx.openOrders || [];
  const killSwitch = ctx.killSwitch || { level: 'GREEN', blockNewEntries: false, sizeMultiplier: 1.0 };
  const indicatorsMap = ctx.indicators || {};
  const macroBarometers = ctx.macro?.barometers || {};
  const nowET = ctx.nowET || { minutesSinceMidnight: 600 };

  const ordersInput = Array.isArray(rawDecision?.orders) ? rawDecision.orders : [];
  const validOrders = [];
  const rejectedOrders = [];

  const eqRaw = Number(account.equity ?? 100000);
  const equity = Math.max(1, Number.isFinite(eqRaw) ? eqRaw : 100000);
  const posBySym = new Map(positions.map(p => [p.symbol, p]));
  const openOrderSyms = new Set(openOrders.map(o => String(o.symbol || '').toUpperCase()));
  const seenSyms = new Set();

  let currentPosCount = positions.length;
  const slippageMult = 1 + (Number(profile.buyLimitSlippageBps ?? 30) / 10000);
  const minNotional = Number(profile.minOrderNotional || 500);
  const maxSingleUsd = equity * (Number(profile.maxSinglePositionPct || 25) / 100);
  const maxOrders = Number(profile.maxOrdersPerCycle || 10);
  const beforeOpenWindow = !FORCE_RUN && nowET.minutesSinceMidnight < Number(profile.minOpenMinutesET || 585);

  const getPrice = (sym) => {
    const px = Number(
      indicatorsMap[sym]?.price
      || macroBarometers[sym]?.price
      || posBySym.get(sym)?.currentPrice
      || 0
    );
    return Number.isFinite(px) && px > 0 ? px : 0;
  };

  let openBuyNotional = 0;
  for (const o of openOrders) {
    if (String(o?.side || '').toLowerCase() === 'buy') {
      const ordNotional = Number(o.notional);
      if (Number.isFinite(ordNotional) && ordNotional > 0) {
        openBuyNotional += ordNotional;
      } else {
        const remQty = Number(o.qty ?? 0) - Number(o.filled_qty ?? 0);
        const ordPx = Number(o.limit_price ?? o.stop_price ?? getPrice(String(o.symbol || '').toUpperCase()));
        if (Number.isFinite(remQty) && remQty > 0 && Number.isFinite(ordPx) && ordPx > 0) {
          openBuyNotional += remQty * ordPx;
        }
      }
    }
  }
  const cashRaw = Number(account.cash ?? 0);
  let cashAvailable = Math.max(0, (Number.isFinite(cashRaw) ? cashRaw : 0) * CASH_SAFETY_MULT - openBuyNotional);
  const longMarketValue = Number.isFinite(Number(account.longMarketValue))
    ? Number(account.longMarketValue)
    : positions.reduce((s, p) => s + Math.max(0, Number(p.marketValue || 0)), 0);
  const maxGrossLeverage = Number.isFinite(Number(profile.maxGrossLeverage)) && Number(profile.maxGrossLeverage) > 0
    ? Number(profile.maxGrossLeverage)
    : 1.0;
  const maxGrossUsd = equity * maxGrossLeverage;
  let newBuyNotional = 0;

  // 1. Traiter d'abord les ventes (SELL_ALL / SELL_PARTIAL) pour libérer slots et cash
  const sortedOrders = [
    ...ordersInput.filter(o => String(o?.action || '').toUpperCase().startsWith('SELL')),
    ...ordersInput.filter(o => !String(o?.action || '').toUpperCase().startsWith('SELL'))
  ];

  for (const ord of sortedOrders) {
    if (validOrders.length >= maxOrders) {
      rejectedOrders.push(`Plafond maxOrdersPerCycle (${maxOrders}) atteint`);
      break;
    }
    const action = String(ord?.action || '').toUpperCase().trim();
    const symbol = String(ord?.symbol || '').toUpperCase().trim();
    if (!symbol || !/^[A-Z.]{1,6}$/.test(symbol)) {
      rejectedOrders.push(`Symbole invalide: "${symbol}"`);
      continue;
    }
    if (seenSyms.has(symbol)) {
      rejectedOrders.push(`${action} ${symbol}: doublon dans le même cycle`);
      continue;
    }
    if (openOrderSyms.has(symbol)) {
      rejectedOrders.push(`${action} ${symbol}: ordre Alpaca déjà ouvert sur ce titre`);
      continue;
    }

    // Interdiction absolue de vente à découvert (Short)
    if (action === 'SHORT' || action === 'SELL_SHORT') {
      rejectedOrders.push(`${action} ${symbol}: interdit (verrou 100% Cash-Only)`);
      continue;
    }

    if (action === 'SELL_ALL' || action === 'SELL_PARTIAL') {
      const pos = posBySym.get(symbol);
      const availQty = pos ? Number(pos.qtyAvailable ?? pos.qty) : 0;
      if (!pos || !Number.isFinite(availQty) || availQty <= 0) {
        rejectedOrders.push(`${action} ${symbol}: aucune position détenue`);
        continue;
      }
      let pct = 100;
      if (action === 'SELL_PARTIAL') {
        const rawPct = ord.sell_pct === undefined ? 50 : Number(ord.sell_pct);
        if (!Number.isFinite(rawPct) || rawPct <= 0) {
          rejectedOrders.push(`${action} ${symbol}: sell_pct invalide (${ord.sell_pct})`);
          continue;
        }
        pct = Math.min(100, Math.max(10, rawPct));
      }
      const isFull = pct >= 99;
      const sellQty = isFull ? availQty : Math.min(availQty, Math.max(1, Math.floor(availQty * (pct / 100))));
      const px = getPrice(symbol) || Number(pos.currentPrice || 0);
      const estNotional = round(sellQty * px, 2) || 0;

      seenSyms.add(symbol);
      if (isFull || sellQty >= availQty) currentPosCount = Math.max(0, currentPosCount - 1);
      validOrders.push({
        action: 'SELL',
        symbol,
        alpaca_side: 'sell',
        alpaca_qty: String(isFull ? availQty : sellQty),
        alpaca_order_type: 'market',
        notional: estNotional,
        strategy: String(ord.strategy || 'USER_STRATEGY'),
        reason: String(ord.reason || `${action} ${symbol}`)
      });
      continue;
    }

    if (action === 'BUY') {
      if (killSwitch.blockNewEntries) {
        rejectedOrders.push(`BUY ${symbol}: bloqué par Kill Switch (${killSwitch.level}: ${killSwitch.reason || 'HALT'})`);
        continue;
      }
      if (beforeOpenWindow) {
        rejectedOrders.push(`BUY ${symbol}: avant fenêtre d'ouverture autorisée (${profile.minOpenMinutesET} min ET)`);
        continue;
      }
      const existingPos = posBySym.get(symbol);
      const existingVal = existingPos ? Number(existingPos.marketValue || 0) : 0;
      if (!existingPos && currentPosCount >= Number(profile.maxPositions || 15)) {
        rejectedOrders.push(`BUY ${symbol}: plafond maxPositions (${profile.maxPositions}) atteint`);
        continue;
      }
      const px = getPrice(symbol);
      if (px <= 0) {
        rejectedOrders.push(`BUY ${symbol}: prix live indisponible`);
        continue;
      }

      const reqNotional = Number(ord.notional);
      if (!Number.isFinite(reqNotional) || reqNotional <= 0) {
        rejectedOrders.push(`BUY ${symbol}: notional invalide (${ord.notional})`);
        continue;
      }
      const rawNotional = reqNotional * Number(killSwitch.sizeMultiplier ?? 1.0);
      const remainingHeadroom = Math.max(0, maxSingleUsd - existingVal);
      const leverageHeadroom = Math.max(0, maxGrossUsd - (longMarketValue + openBuyNotional + newBuyNotional));
      const allowedNotional = Math.min(rawNotional, remainingHeadroom, cashAvailable, leverageHeadroom);
      const limitPx = round(px * slippageMult, 2);
      const intQty = limitPx > 0 ? Math.floor(allowedNotional / limitPx) : 0;
      const finalNotional = round(intQty * limitPx, 2) || 0;

      if (intQty < 1 || finalNotional < minNotional) {
        rejectedOrders.push(`BUY ${symbol}: montant insuffisant ($${finalNotional} < min $${minNotional}, cash dispo $${Math.round(cashAvailable)})`);
        continue;
      }

      seenSyms.add(symbol);
      if (!existingPos) currentPosCount++;
      cashAvailable = Math.max(0, cashAvailable - finalNotional);
      newBuyNotional += finalNotional;
      validOrders.push({
        action: 'BUY',
        symbol,
        alpaca_side: 'buy',
        alpaca_qty: String(intQty),
        alpaca_order_type: 'limit',
        alpaca_limit_price: String(limitPx),
        notional: finalNotional,
        strategy: String(ord.strategy || 'USER_STRATEGY'),
        reason: String(ord.reason || `BUY ${symbol}`)
      });
      continue;
    }

    rejectedOrders.push(`Action inconnue ignorée : "${action}" sur ${symbol}`);
  }

  return { validOrders, rejectedOrders };
}

async function executeAlpacaOrder(order, headers, { profileId = 'BOT', cycleKey = '' } = {}) {
  const clientOrderId = `pgt_${profileId}_${cycleKey}_${order.symbol}_${order.alpaca_side}`
    .replace(/[^a-zA-Z0-9_-]/g, '')
    .slice(0, 48);
  const payload = {
    symbol: order.symbol,
    qty: order.alpaca_qty,
    side: order.alpaca_side,
    type: order.alpaca_order_type,
    time_in_force: 'day',
    client_order_id: clientOrderId
  };
  if (order.alpaca_order_type === 'limit' && order.alpaca_limit_price) {
    payload.limit_price = order.alpaca_limit_price;
  }
  return await fetchJson(`${ALPACA_TRADING_URL}/v2/orders`, {
    method: 'POST',
    headers,
    body: JSON.stringify(payload)
  }, 1, 15000);
}

async function sendDiscordCycleReport(webhookUrl, { profile, strategyName, account, positions, executed, rejected, summary, dryRun }) {
  if (!webhookUrl) return;
  const dailyPlUsd = round(account.equity - account.lastEquity, 2) || 0;
  const dailyPlPct = account.lastEquity > 0 ? round((dailyPlUsd / account.lastEquity) * 100, 2) : 0;
  const fmtSigned = (n) => `${n >= 0 ? '+' : ''}${n}`;

  const lines = [
    `Equity : ${ansiBold('$' + Math.round(account.equity).toLocaleString('en-US'))} | Séance : ${ansiPnl(dailyPlUsd, `${fmtSigned(dailyPlPct)}% ($${fmtSigned(Math.round(dailyPlUsd))})`)}`,
    `Cash   : $${Math.round(account.cash).toLocaleString('en-US')} | Positions : ${positions.length}/${profile.maxPositions}`
  ];

  const fields = [];
  if (executed.length > 0) {
    const ordText = executed.map(o => {
      const tag = o.action === 'BUY' ? '🟢 BUY' : '🔴 SELL';
      const pxInfo = o.alpaca_limit_price ? ` @ Limit $${o.alpaca_limit_price}` : ' @ Market';
      return `${tag} **${companyName(o.symbol)}** (${o.symbol}) — ${o.alpaca_qty} act. (~$${Math.round(o.notional)})${pxInfo}\n↳ *${String(o.reason || o.strategy).slice(0, 140)}*`;
    }).join('\n');
    fields.push({ name: `${dryRun ? '🧪 Ordres simulés (DRY RUN)' : '⚡ Ordres exécutés'} (${executed.length})`, value: ordText.slice(0, 1020), inline: false });
  }
  if (rejected.length > 0) {
    fields.push({ name: `🛡️ Filtrés par garde-fous (${rejected.length})`, value: rejected.slice(0, 5).map(r => `• ${r}`).join('\n').slice(0, 1020), inline: false });
  }
  if (summary) {
    fields.push({ name: '💬 Synthèse du cycle', value: String(summary).slice(0, 1020), inline: false });
  }

  try {
    await fetch(webhookUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username: `PetitGateauTrading — ${profile.plainLabel}`,
        embeds: [{
          title: `${profile.shortLabel} — ${executed.length > 0 ? `${executed.length} ordre(s)` : 'Point horaire'}`,
          description: '```ansi\n' + lines.join('\n') + '\n```',
          color: executed.length > 0 ? 3066993 : 3447003,
          fields,
          footer: { text: `${strategyName} • 100% Cash-Only${dryRun ? ' • DRY_RUN' : ''}` },
          timestamp: new Date().toISOString()
        }]
      }),
      signal: AbortSignal.timeout(10000)
    });
  } catch (e) {
    console.warn(`[${profile.id}] Envoi Discord échoué (non bloquant): ${e.message}`);
  }
}

export function pruneJournalEntries(entries = [], maxTotal = 25) {
  if (!Array.isArray(entries) || entries.length <= maxTotal) return entries;
  const withOrders = entries.filter(e => (e?.executed?.length || 0) > 0);
  const withoutOrders = entries.filter(e => (e?.executed?.length || 0) === 0);
  const keepQuiet = Math.max(0, maxTotal - withOrders.length);
  return [...withOrders, ...withoutOrders.slice(-keepQuiet)].sort((a, b) => String(a.ts || '').localeCompare(String(b.ts || '')));
}

async function main() {
  const t0 = Date.now();
  const userStrategy = await loadUserStrategy();
  configureRiskThresholds(userStrategy.riskGuard);

  const activePortfolios = userStrategy.portfolios.filter(p => p.alpacaKey && p.alpacaSecret);
  if (activePortfolios.length === 0) {
    console.error('ERREUR: Aucune paire de clés Alpaca configurée (vérifiez ALPACA_API_KEY_ID / ALPACA_API_SECRET_KEY).');
    process.exit(1);
  }

  const dataHeaders = makeAlpacaHeaders(activePortfolios[0].alpacaKey, activePortfolios[0].alpacaSecret);

  // 0. Horloge officielle Bourse US
  const clock = await fetchJson(`${ALPACA_TRADING_URL}/v2/clock`, { headers: dataHeaders });
  if (!clock.is_open && !FORCE_RUN) {
    console.log(`Bourse US fermée (${clock.timestamp}). Prochaine ouverture : ${clock.next_open}. Arrêt propre.`);
    return;
  }

  const nowET = getNowET();
  const todayPT = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Los_Angeles' }).format(new Date());
  const startDate = new Date(Date.now() - 400 * 86400 * 1000).toISOString().slice(0, 10);
  const aiCfg = resolveAiConfig();

  console.log(`Démarrage PetitGateauTrading "${userStrategy.meta.name}" (${activePortfolios.map(p => p.id).join(', ')}, IA=${aiCfg.provider}${DRY_RUN ? ', DRY_RUN' : ''})...`);

  // 1. Chargement des états persistants GCS + univers actif
  const gcpToken = await getGcpMetadataToken();
  const [activeUniverse, quotaRaw, digestRaw, journalRaw, enrichmentCaches, killState, strategyState] = await Promise.all([
    loadActiveUniverse(gcpToken, userStrategy.universe),
    loadGcsJson(QUOTA_STATE_OBJECT, gcpToken, null),
    loadGcsJson(DIGEST_STATE_OBJECT, gcpToken, null),
    loadGcsJson(`${JOURNAL_PREFIX}${nowET.date}.json`, gcpToken, null),
    loadEnrichmentCaches(gcpToken),
    loadGcsJson(KILL_SWITCH_OBJECT, gcpToken, defaultKillSwitchState()),
    loadGcsJson(STRATEGY_STATE_OBJECT, gcpToken, {})
  ]);

  const quotaCtx = {
    todayPT,
    state: (quotaRaw && quotaRaw.date === todayPT && quotaRaw.exhausted) ? quotaRaw : { date: todayPT, exhausted: {}, transient503: {} },
    dirty: false
  };
  const digestState = (digestRaw && digestRaw.date === nowET.date) ? digestRaw : { date: nowET.date, lastSentMs: {} };
  const journalState = (journalRaw && journalRaw.date === nowET.date && journalRaw.entries) ? journalRaw : { date: nowET.date, entries: {} };
  let digestDirty = false;
  let journalDirty = false;
  let killDirty = false;

  const activeSymbols = activeUniverse.symbols;
  const allBarSymbols = [...new Set([...activeSymbols, ...MACRO_SYMBOLS])];
  const barLots = [];
  for (let i = 0; i < allBarSymbols.length; i += 27) {
    barLots.push(allBarSymbols.slice(i, i + 27).join(','));
  }

  // 2. Récupération parallèle de toutes les sources de données marché
  const [snapshots, macroSnap, rawNewsMap, ...barsResults] = await Promise.all([
    fetchJson(`${ALPACA_DATA_URL}/v2/stocks/snapshots?symbols=${activeSymbols.join(',')}&feed=iex`, { headers: dataHeaders }),
    fetchJson(`${ALPACA_DATA_URL}/v2/stocks/snapshots?symbols=${MACRO_SYMBOLS.join(',')}&feed=iex`, { headers: dataHeaders }),
    fetchAlpacaNewsMap(activeSymbols, dataHeaders, { hoursBack: 36, maxPerSymbol: 3, limit: 50 }),
    ...barLots.map(csv => fetchHistoricalDailyBars(csv, startDate, dataHeaders))
  ]);

  if (process.env.FINNHUB_API_KEY && enrichmentCaches.finnhubDate !== nowET.date) {
    const freshFh = await refreshFinnhubCache(activeSymbols, gcpToken, { force: false, includeWeeklyRecs: false });
    enrichmentCaches.earningsMap = freshFh.earnings || {};
  }

  const barsMap = {};
  for (const br of barsResults) Object.assign(barsMap, br?.bars || {});

  // 3. Data Guard pré-trade (fraîcheur SPY, OHLC, splits, prix figés)
  const dataCheck = validateMarketData({
    barsMap, snapshots, macroSnap, symbols: activeSymbols, isMarketOpen: Boolean(clock.is_open)
  });
  if (dataCheck.warnings.length > 0) console.warn(`[DATA_GUARD] ${dataCheck.warnings.join(' | ')}`);
  if (dataCheck.haltTrading) {
    console.error(`[DATA_GUARD] 🚨 ARRÊT CYCLE : ${dataCheck.haltReason}`);
    if (!DRY_RUN) {
      await sendCriticalDiscordAlert(activePortfolios[0].discordWebhook, {
        title: '🚨 DATA GUARD — Cycle suspendu (données invalides/périmées)',
        description: `Aucun ordre n'a été passé sur ce cycle par sécurité.\nMotif : \`${dataCheck.haltReason}\``
      });
    }
    return;
  }

  // 4. Calcul des indicateurs quantitatifs & assainissement anti-prompt injection des news
  const spyCloses = (barsMap.SPY || []).map(b => Number(b.c));
  const metricsMap = {};
  for (const sym of dataCheck.validSymbols) {
    const livePx = Number(snapshots?.[sym]?.latestTrade?.p || snapshots?.[sym]?.dailyBar?.c || 0);
    const m = indicators.computeSymbolMetrics(barsMap[sym] || [], livePx || null, spyCloses);
    if (m) metricsMap[sym] = m;
  }
  indicators.computeCrossSectionalRanks(metricsMap);
  const macro = indicators.computeMacroSnapshot(macroSnap, barsMap, metricsMap);

  const sanitizedNewsMap = {};
  for (const [sym, list] of Object.entries(rawNewsMap || {})) {
    sanitizedNewsMap[sym] = sanitizeNewsList(list);
  }

  console.log(`Données prêtes : ${Object.keys(metricsMap).length}/${activeSymbols.length} actions [${activeUniverse.source}], breadth200=${macro.breadth_sma200_pct}%, SEC=${Object.keys(enrichmentCaches.fundamentalsMap || {}).length}, Earnings=${Object.keys(enrichmentCaches.earningsMap || {}).length} (${Date.now() - t0}ms).`);

  // 5. Exécution pour chaque portefeuille configuré
  const sevenDaysAgo = new Date(Date.now() - 7 * 86400 * 1000).toISOString();

  for (const profile of activePortfolios) {
    try {
      const headers = makeAlpacaHeaders(profile.alpacaKey, profile.alpacaSecret);
      const [accountRaw, positionsRaw, openOrdersRaw, recentOrdersRaw] = await Promise.all([
        fetchJson(`${ALPACA_TRADING_URL}/v2/account`, { headers }),
        fetchJson(`${ALPACA_TRADING_URL}/v2/positions`, { headers }),
        fetchJson(`${ALPACA_TRADING_URL}/v2/orders?status=open&limit=50`, { headers }),
        fetchJson(`${ALPACA_TRADING_URL}/v2/orders?status=all&after=${encodeURIComponent(sevenDaysAgo)}&limit=100`, { headers })
      ]);

      const eqRaw = Number(accountRaw.equity ?? accountRaw.portfolio_value ?? 100000);
      const equity = Number.isFinite(eqRaw) ? eqRaw : 100000;
      const lastEqRaw = Number(accountRaw.last_equity ?? equity);
      const lastEquity = Number.isFinite(lastEqRaw) ? lastEqRaw : equity;
      const account = {
        equity,
        lastEquity,
        cash: Number(accountRaw.cash || 0),
        longMarketValue: Number(accountRaw.long_market_value || 0),
        buyingPower: Number(accountRaw.buying_power || 0)
      };

      const positions = (Array.isArray(positionsRaw) ? positionsRaw : []).map(p => ({
        symbol: String(p.symbol).toUpperCase(),
        qty: Number(p.qty || 0),
        qtyAvailable: Number(p.qty_available ?? p.qty ?? 0),
        marketValue: Number(p.market_value || 0),
        avgEntryPrice: Number(p.avg_entry_price || 0),
        currentPrice: Number(p.current_price || 0),
        unrealizedPlUsd: Number(p.unrealized_pl || 0),
        unrealizedPlPct: round(Number(p.unrealized_plpc || 0) * 100, 2),
        weightPct: equity > 0 ? round((Number(p.market_value || 0) / equity) * 100, 2) : 0,
        sector: activeUniverse.sectors[String(p.symbol).toUpperCase()] || 'Autre'
      }));

      // Kill Switch persistant GCS
      const ks = evaluateKillSwitch(profile.id, { equity, lastEquity, killState });
      if (ks.dirty) killDirty = true;
      if (ks.newlyTriggered && !DRY_RUN) {
        await sendCriticalDiscordAlert(profile.discordWebhook, {
          title: `🚨 KILL SWITCH ACTIVÉ — ${profile.shortLabel} (HALT)`,
          description: `Les nouveaux achats sont suspendus automatiquement.\nMotif : \`${ks.reason}\`\nEquity : $${Math.round(equity)} | Drawdown HWM : ${ks.drawdownPct}% | Jour : ${ks.dailyPnlPct}%`
        });
      }

      if (!strategyState[profile.id] || typeof strategyState[profile.id] !== 'object') {
        strategyState[profile.id] = {};
      }

      // Contexte complet passé à `strategy/my_strategy.mjs`
      const ctx = {
        profile,
        nowET,
        account,
        positions,
        openOrders: Array.isArray(openOrdersRaw) ? openOrdersRaw : [],
        recentOrders: Array.isArray(recentOrdersRaw) ? recentOrdersRaw : [],
        universe: activeUniverse,
        indicators: metricsMap,
        barsMap,
        macro,
        newsMap: sanitizedNewsMap,
        fundamentalsMap: enrichmentCaches.fundamentalsMap || {},
        earningsMap: enrichmentCaches.earningsMap || {},
        killSwitch: ks,
        state: strategyState[profile.id],
        math: indicators,
        ai: {
          enabled: aiCfg.enabled,
          provider: aiCfg.provider,
          generateJson: (prompt, opts = {}) => generateDecisionJson({ prompt, quotaCtx, tag: profile.id, ...opts }),
          generateText: (prompt, opts = {}) => generateText({ prompt, quotaCtx, tag: profile.id, ...opts })
        }
      };

      // Appel de VOTRE stratégie !
      const rawDecision = (await userStrategy.evaluateStrategy(ctx)) || { orders: [] };
      const { validOrders, rejectedOrders } = validateOrders(rawDecision, ctx);

      const cycleKey = `${nowET.date.replace(/-/g, '')}_${Math.floor(nowET.minutesSinceMidnight / 10)}`;
      const executed = [];
      for (const ord of validOrders) {
        if (DRY_RUN) {
          console.log(`[${profile.id}] [DRY_RUN] ${ord.action} ${ord.symbol} qty=${ord.alpaca_qty} (~$${ord.notional}) — ${ord.reason}`);
          executed.push({ ...ord, dry_run: true });
        } else {
          try {
            const resp = await executeAlpacaOrder(ord, headers, { profileId: profile.id, cycleKey });
            console.log(`[${profile.id}] EXÉCUTÉ ${ord.action} ${ord.symbol} qty=${ord.alpaca_qty} id=${resp.id}`);
            executed.push({ ...ord, alpaca_order_id: resp.id });
          } catch (e) {
            console.error(`[${profile.id}] Échec ordre ${ord.action} ${ord.symbol}: ${e.message}`);
            rejectedOrders.push(`Échec exécution ${ord.action} ${ord.symbol}: ${e.message}`);
          }
        }
      }

      // Journal quotidien GCS
      if (!Array.isArray(journalState.entries[profile.id])) journalState.entries[profile.id] = [];
      journalState.entries[profile.id].push({
        ts: nowET.iso,
        equity: round(equity, 2),
        cash: round(account.cash, 2),
        kill_switch: ks.level,
        summary: String(rawDecision.market_regime_analysis || '').slice(0, 400),
        executed: executed.map(o => ({ action: o.action, symbol: o.symbol, qty: o.alpaca_qty, notional: o.notional, strategy: o.strategy })),
        rejected: rejectedOrders.slice(0, 10)
      });
      journalState.entries[profile.id] = pruneJournalEntries(journalState.entries[profile.id], 25);
      journalDirty = true;

      // Notification Discord immédiate si ordres exécutés, ou point horaire sinon
      const lastSent = Number(digestState.lastSentMs?.[profile.id] || 0);
      const shouldSendDigest = executed.length > 0 || (Date.now() - lastSent >= DIGEST_INTERVAL_MS);
      if (shouldSendDigest) {
        await sendDiscordCycleReport(profile.discordWebhook, {
          profile,
          strategyName: userStrategy.meta.name,
          account,
          positions,
          executed,
          rejected: rejectedOrders,
          summary: rawDecision.market_regime_analysis || '',
          dryRun: DRY_RUN
        });
        if (!DRY_RUN) {
          if (!digestState.lastSentMs) digestState.lastSentMs = {};
          digestState.lastSentMs[profile.id] = Date.now();
          digestDirty = true;
        }
      }
    } catch (e) {
      console.error(`[${profile.id}] ERREUR CYCLE:`, e.message || e);
    }
  }

  // 6. Sauvegarde des états GCS modifiés
  const saves = [];
  if (quotaCtx.dirty) saves.push(saveGcsJson(QUOTA_STATE_OBJECT, quotaCtx.state, gcpToken));
  if (digestDirty && !DRY_RUN) saves.push(saveGcsJson(DIGEST_STATE_OBJECT, digestState, gcpToken));
  if (journalDirty && !DRY_RUN) saves.push(saveGcsJson(`${JOURNAL_PREFIX}${nowET.date}.json`, journalState, gcpToken));
  if (killDirty && !DRY_RUN) saves.push(saveGcsJson(KILL_SWITCH_OBJECT, killState, gcpToken));
  if (!DRY_RUN) saves.push(saveGcsJson(STRATEGY_STATE_OBJECT, strategyState, gcpToken));
  if (saves.length) await Promise.all(saves);

  console.log(`Cycle terminé (${activePortfolios.length} portefeuille(s)) en ${Date.now() - t0}ms.`);
}

const IS_MAIN_EXEC = Boolean(process.argv[1] && /(?:^|[\\/])bot\.mjs$/.test(process.argv[1]));
if (IS_MAIN_EXEC) {
  main().catch(err => {
    console.error('ERREUR FATALE:', err);
    process.exit(1);
  });
}
