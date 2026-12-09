// ============================================================================
// AGENT STRATÉGIE IA DISCORD v5.1 (GEMINI CONVERSATIONNEL + DONNÉES AUGMENTÉES)
// Google Cloud Run Service (Node.js 22+, 0 dépendance externe, scale-to-zero 0€)
// - Mémoire conversationnelle multi-tours par salon Discord (stockée sur GCS)
// - Contexte augmenté en temps réel :
//   * Alpaca live (Equity, P&L Séance/MTD/YTD, Positions, Ordres, Snapshots)
//   * Alpaca News API (actualités Benzinga 36h sur les positions & titres cités)
//   * SEC EDGAR XBRL (bilans officiels 10-K/10-Q : CA YoY, EPS, Marges, FCF, Dette)
//   * Finnhub Free (calendrier Earnings 14j + consensus analystes)
//   * Journal quotidien des décisions & rejets garde-fous des bots
//   * Architecture complète des 3 stratégies pour débattre & optimiser ensemble
// - Commandes : /ask <question>, /brief, /status, /reset
// ============================================================================

import http from 'node:http';
import https from 'node:https';
import crypto from 'node:crypto';
import {
  getGcpMetadataToken,
  loadGcsJson,
  saveGcsJson,
  fetchAlpacaNewsMap,
  loadEnrichmentCaches
} from './data_enrichment.mjs';
import { COMPANY_NAMES, companyName, ansiPnl, ansiBold } from './company_names.mjs';
import { KILL_SWITCH_OBJECT, defaultKillSwitchState, unlockKillSwitch, sanitizeNewsList } from './risk_guard.mjs';
import { UNIVERSE_STATE_OBJECT } from './universe_manager.mjs';
import { loadUserStrategy } from './strategy_runtime.mjs';
import { generateText, resolveAiConfig } from './llm_provider.mjs';

const USER_STRATEGY = await loadUserStrategy();
const PORT = Number(process.env.PORT || 8080);
const DISCORD_APP_ID = process.env.DISCORD_APP_ID || '';
const DISCORD_PUBLIC_KEY = process.env.DISCORD_PUBLIC_KEY || '';
const INTERNAL_SECRET = process.env.DISCORD_INTERNAL_SECRET || crypto.randomBytes(32).toString('hex');
const ALPACA_TRADING_URL = process.env.ALPACA_TRADING_URL || 'https://paper-api.alpaca.markets';
const ALPACA_DATA_URL = 'https://data.alpaca.markets';
const QUOTA_STATE_OBJECT = 'state/ai_quota_state.json';

const PORTFOLIOS = Object.fromEntries(
  USER_STRATEGY.portfolios.map(p => [
    p.id,
    {
      id: p.id,
      label: p.label,
      shortLabel: p.shortLabel,
      key: p.alpacaKey,
      secret: p.alpacaSecret,
      channelId: p.discordChannelId || ''
    }
  ])
);

const UNIVERSE_72 = new Set([
  'NVDA','AVGO','MU','SNDK','ANET','AMD','TSM','MSFT','GOOGL','AAPL','META','AMZN',
  'ORCL','CRM','NOW','ADBE','QCOM','TXN','INTU','PANW',
  'PLTR','CRWD','SNOW','APP','IBM',
  'JPM','V','BAC','SOFI','SCHW','MA','GS','MS','BLK','AXP','COIN',
  'LLY','UNH','MRNA','GEHC','JNJ','ABBV','MRK','TMO','ISRG','VRTX',
  'COST','WMT','NFLX','CMG','TSLA','HD','MCD','DIS','UBER','BKNG','PG',
  'GE','ETN','CAT','RTX','HON','LMT','BA',
  'XOM','CVX','COP','SLB',
  'LIN','SHW','FCX','NEM',
  'SPY','QQQ','IWM','VIXY','TLT','HYG','SMH','GLD',
  ...(USER_STRATEGY.universe?.customSymbols || [])
]);

const STRATEGY_BLUEPRINT = `PetitGateauTrading — Stratégie "${USER_STRATEGY.meta.name}" (auteur: ${USER_STRATEGY.meta.author}). Description : ${USER_STRATEGY.meta.description}. Verrous communs : 100% Cash-Only (levier max 1.00x, 0% Short), Data Guard pré-trade, Kill Switch GCS (YELLOW ${USER_STRATEGY.riskGuard.yellowDrawdownPct}%, HALT ${USER_STRATEGY.riskGuard.maxDailyLossPct}%/j ou ${USER_STRATEGY.riskGuard.maxDrawdownHaltPct}% HWM), ordres d'achat Limit marktables.`;

// Clé publique Ed25519 (format DER SPKI = préfixe ASN.1 12 octets + 32 octets bruts)
const ED25519_PUB_KEY = DISCORD_PUBLIC_KEY
  ? crypto.createPublicKey({
      key: Buffer.concat([Buffer.from('302a300506032b6570032100', 'hex'), Buffer.from(DISCORD_PUBLIC_KEY, 'hex')]),
      format: 'der',
      type: 'spki'
    })
  : null;

function verifyDiscordSignature(rawBody, signature, timestamp) {
  if (!ED25519_PUB_KEY || !signature || !timestamp) return false;
  const tsNum = Number(timestamp);
  if (!Number.isFinite(tsNum) || Math.abs(Date.now() / 1000 - tsNum) > 300) return false;
  try {
    return crypto.verify(null, Buffer.from(timestamp + rawBody), ED25519_PUB_KEY, Buffer.from(signature, 'hex'));
  } catch { return false; }
}

const round = (v, d = 2) => Number((Number(v) || 0).toFixed(d));
const fmtNum = (v, d = 2) => {
  const n = round(v, d);
  const parts = (d > 0 ? n.toFixed(d) : String(Math.round(n))).split('.');
  parts[0] = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
  return parts.join('.');
};
const fmtPct = (v) => (v >= 0 ? '+' : '') + round(v, 2) + '%';
const fmtUsd = (v, d = 2) => (v >= 0 ? '+$' : '-$') + fmtNum(Math.abs(v), d);

async function fetchJson(url, opts = {}, timeoutMs = 15000) {
  const res = await fetch(url, { ...opts, signal: AbortSignal.timeout(timeoutMs) });
  if (!res.ok) {
    const err = new Error(`HTTP ${res.status} on ${url.split('?')[0]}`);
    err.status = res.status;
    throw err;
  }
  if (res.status === 204) return {};
  return await res.json();
}

function getRefHeaders() {
  const ref = Object.values(PORTFOLIOS).find(p => p.key && p.secret);
  return ref ? { 'APCA-API-KEY-ID': ref.key, 'APCA-API-SECRET-KEY': ref.secret } : null;
}

// Détecte les tickers OU noms complets d'entreprises mentionnés dans une question (ex: Nvidia, Apple, NVDA, Eli Lilly...)
function extractMentionedTickers(text) {
  const raw = String(text || '');
  const upper = raw.toUpperCase();
  const found = [];
  const matches = upper.match(/\b[A-Z]{2,5}\b/g) || [];
  for (const m of matches) {
    if (UNIVERSE_72.has(m) && !found.includes(m)) found.push(m);
  }
  const lower = raw.toLowerCase();
  for (const [sym, full] of Object.entries(COMPANY_NAMES)) {
    const clean = full.toLowerCase().replace(/\s*\([^)]*\)/g, '').trim();
    if (clean.length >= 4 && lower.includes(clean) && !found.includes(sym)) found.push(sym);
  }
  return found.slice(0, 6);
}

async function fetchPortfolioContext(p) {
  if (!p || !p.key || !p.secret) return null;
  const headers = { 'APCA-API-KEY-ID': p.key, 'APCA-API-SECRET-KEY': p.secret };
  const [account, hist, positionsRaw, ordersRaw] = await Promise.all([
    fetchJson(`${ALPACA_TRADING_URL}/v2/account`, { headers }),
    fetchJson(`${ALPACA_TRADING_URL}/v2/account/portfolio/history?period=3M&timeframe=1D`, { headers }).catch(() => ({})),
    fetchJson(`${ALPACA_TRADING_URL}/v2/positions`, { headers }),
    fetchJson(`${ALPACA_TRADING_URL}/v2/orders?status=filled&limit=30`, { headers })
  ]);

  const equity = Number(account.equity || account.portfolio_value || 100000);
  const lastEquity = Number(account.last_equity || equity);
  const longMv = Math.abs(Number(account.long_market_value || 0));
  const shortMv = Math.abs(Number(account.short_market_value || 0));
  const cash = Number(account.cash || 0);
  const leverage = equity > 0 ? round((longMv + shortMv) / equity, 2) : 0;
  const netExpPct = equity > 0 ? round(((longMv - shortMv) / equity) * 100, 1) : 0;

  // Calcul Séance, MTD et YTD depuis l'historique Alpaca (en date America/New_York pour éviter le décalage UTC +1j)
  const fmtEt = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' });
  const histByDate = new Map();
  if (Array.isArray(hist.timestamp) && Array.isArray(hist.equity)) {
    for (let i = 0; i < hist.timestamp.length; i++) {
      const eq = Number(hist.equity[i]);
      if (!Number.isNaN(eq) && eq > 0) histByDate.set(fmtEt.format(new Date(hist.timestamp[i] * 1000)), eq);
    }
  }
  const histPts = Array.from(histByDate.entries()).sort((a, b) => a[0].localeCompare(b[0])).map(([date, eq]) => ({ date, equity: eq }));
  let dailyPnlUsd = round(equity - lastEquity, 2);
  let dailyPnlPct = lastEquity > 0 ? round((dailyPnlUsd / lastEquity) * 100, 2) : 0;
  if (Math.abs(dailyPnlUsd) < 0.01 && histPts.length >= 2) {
    let idx = histPts.length - 1;
    if (idx >= 2 && Math.abs(histPts[idx].equity - histPts[idx - 1].equity) < 0.01) idx--;
    if (histPts[idx - 1].equity > 0) {
      dailyPnlUsd = round(histPts[idx].equity - histPts[idx - 1].equity, 2);
      dailyPnlPct = round((dailyPnlUsd / histPts[idx - 1].equity) * 100, 2);
    }
  }
  const curMonth = fmtEt.format(new Date()).slice(0, 7);
  const prevMonthPts = histPts.filter(pt => pt.date < `${curMonth}-01`);
  const mtdBase = prevMonthPts.length > 0 ? prevMonthPts[prevMonthPts.length - 1].equity : 100000;
  const mtdPnlPct = mtdBase > 0 ? round(((equity - mtdBase) / mtdBase) * 100, 2) : 0;
  const ytdPnlPct = round(((equity - 100000) / 100000) * 100, 2);

  const positions = (Array.isArray(positionsRaw) ? positionsRaw : [])
    .filter(x => Math.abs(Number(x.market_value || 0)) >= 100)
    .map(x => ({
      symbol: x.symbol,
      side: x.side,
      mv_usd: Math.round(Math.abs(Number(x.market_value || 0))),
      poids_pct: round((Math.abs(Number(x.market_value || 0)) / equity) * 100, 1),
      entry: round(x.avg_entry_price, 2),
      price: round(x.current_price, 2),
      pl_usd: round(x.unrealized_pl, 2),
      pl_pct: round(Number(x.unrealized_plpc || 0) * 100, 2),
      intraday_pl_usd: round(x.unrealized_intraday_pl, 2)
    }))
    .sort((a, b) => Math.abs(b.pl_usd) - Math.abs(a.pl_usd));

  const recentOrders = (Array.isArray(ordersRaw) ? ordersRaw : []).slice(0, 15).map(o => ({
    at: String(o.filled_at || o.updated_at || '').slice(0, 16).replace('T', ' '),
    intent: o.position_intent || o.side,
    symbol: o.symbol,
    qty: round(o.filled_qty || o.qty, 3),
    price: round(o.filled_avg_price, 2),
    val_usd: Math.round(Number(o.filled_qty || o.qty || 0) * Number(o.filled_avg_price || 0))
  }));

  return {
    id: p.id, label: p.label,
    equity: round(equity, 2), cash: round(cash, 2),
    daily_pnl_usd: dailyPnlUsd, daily_pnl_pct: dailyPnlPct,
    mtd_pnl_pct: mtdPnlPct, ytd_pnl_pct: ytdPnlPct,
    long_mv_usd: Math.round(longMv), short_mv_usd: Math.round(shortMv),
    levier_brut: leverage, expo_nette_pct: netExpPct,
    nb_positions: positions.length,
    positions: positions.slice(0, 25),
    recent_orders: recentOrders
  };
}

async function fetchLiveSnapshots(symbols) {
  const headers = getRefHeaders();
  const unique = [...new Set(symbols.filter(Boolean))];
  if (!headers || unique.length === 0) return {};
  try {
    const snaps = await fetchJson(`${ALPACA_DATA_URL}/v2/stocks/snapshots?symbols=${encodeURIComponent(unique.join(','))}&feed=iex`, { headers });
    const out = {};
    for (const sym of unique) {
      const s = snaps[sym];
      if (!s) continue;
      const px = Number(s.latestTrade?.p || s.dailyBar?.c || 0);
      const prev = Number(s.prevDailyBar?.c || 0);
      const vwap = Number(s.dailyBar?.vw || 0);
      out[sym] = {
        px: round(px, 2),
        var_jour_pct: prev > 0 ? round(((px - prev) / prev) * 100, 2) : 0,
        vwap: vwap > 0 ? round(vwap, 2) : null
      };
    }
    return out;
  } catch { return {}; }
}

async function callGeminiConversational(systemInstruction, historyTurns, userMessage, gcpToken) {
  const aiCfg = resolveAiConfig();
  if (!aiCfg.enabled) {
    return { text: '⚠️ Aucune clé API IA configurée sur Cloud Run (définissez GEMINI_API_KEY, GROQ_API_KEY, MISTRAL_API_KEY, OPENAI_API_KEY ou ANTHROPIC_API_KEY).', model: 'none' };
  }
  const todayPT = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Los_Angeles' }).format(new Date());
  let quotaState = await loadGcsJson(QUOTA_STATE_OBJECT, gcpToken, null);
  if (!quotaState || quotaState.date !== todayPT || !quotaState.exhausted) quotaState = { date: todayPT, exhausted: {} };
  const quotaCtx = { todayPT, token: gcpToken, state: quotaState, dirty: false };

  const res = await generateText({
    prompt: userMessage,
    systemInstruction,
    historyTurns,
    temperature: 0.35,
    quotaCtx,
    tag: 'DISCORD_QA',
    timeoutMs: 45000
  });
  if (quotaCtx.dirty) await saveGcsJson(QUOTA_STATE_OBJECT, quotaCtx.state, gcpToken);
  if (res.ok && res.text) {
    return { text: res.text, model: res.model };
  }
  return { text: `⚠️ Tous les modèles IA (${aiCfg.provider}) sont temporairement indisponibles ou en quota atteint. Réessaie dans quelques minutes.`, model: 'fallback' };
}

async function sendFollowUpMessage(interactionToken, payload) {
  const url = `https://discord.com/api/v10/webhooks/${DISCORD_APP_ID}/${interactionToken}`;
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'User-Agent': 'DiscordBot (https://github.com/PetitGateauTrading, 1.0)'
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(12000)
    });
    if (!res.ok) {
      console.error(`Discord follow-up POST HTTP ${res.status}: ${(await res.text().catch(() => '')).slice(0, 200)}`);
    }
  } catch (e) {
    console.error(`Discord follow-up POST exception: ${e.message}`);
  }
}

export function splitMarkdownChunks(text, maxLen = 3800) {
  const clean = String(text || '').trim();
  if (clean.length <= maxLen) return [clean];
  const chunks = [];
  let rest = clean;
  while (rest.length > maxLen) {
    let idx = rest.lastIndexOf('\n\n', maxLen);
    if (idx < Math.floor(maxLen * 0.5)) idx = rest.lastIndexOf('\n', maxLen);
    if (idx < Math.floor(maxLen * 0.5)) idx = rest.lastIndexOf('. ', maxLen);
    if (idx < Math.floor(maxLen * 0.5)) idx = rest.lastIndexOf(' ', maxLen);
    if (idx < 1) idx = maxLen;
    chunks.push(rest.slice(0, idx).trim());
    rest = rest.slice(idx).trim();
  }
  if (rest.length > 0) chunks.push(rest);
  return chunks;
}

async function editOriginalResponse(interactionToken, payload) {
  const url = `https://discord.com/api/v10/webhooks/${DISCORD_APP_ID}/${interactionToken}/messages/@original`;
  try {
    const res = await fetch(url, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        'User-Agent': 'DiscordBot (https://github.com/PetitGateauTrading, 1.0)'
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(12000)
    });
    if (!res.ok) {
      console.error(`Discord follow-up HTTP ${res.status}: ${(await res.text().catch(() => '')).slice(0, 200)}`);
    }
  } catch (e) {
    console.error(`Discord follow-up exception: ${e.message}`);
  }
}

function resolveChannelScope(channelId) {
  const all = Object.values(PORTFOLIOS);
  if (channelId) {
    const matched = all.find(p => p.channelId && p.channelId === channelId);
    if (matched) {
      return { mode: 'SINGLE', portfolioIds: [matched.id], title: matched.shortLabel || matched.id };
    }
  }
  if (all.length === 1) {
    return { mode: 'SINGLE', portfolioIds: [all[0].id], title: all[0].shortLabel || all[0].id };
  }
  return { mode: 'BENCHMARK', portfolioIds: all.map(p => p.id), title: `🏆 BENCHMARK (${all.length} Stratégies)` };
}

async function handleSlashCommand(interaction) {
  const cmdName = interaction.data?.name;
  const channelId = String(interaction.channel_id || 'global');
  const scope = resolveChannelScope(channelId);
  const todayET = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' }).format(new Date());
  const chatHistoryKey = `state/chat_history_${channelId}.json`;

  try {
    const gcpToken = await getGcpMetadataToken();

    // 1. /reset -> efface la mémoire conversationnelle du salon
    if (cmdName === 'reset') {
      await saveGcsJson(chatHistoryKey, { updated_at: new Date().toISOString(), turns: [] }, gcpToken);
      await editOriginalResponse(interaction.token, {
        embeds: [{
          title: `🧹 [${scope.title}] Mémoire réinitialisée`,
          description: 'La conversation dans ce salon repart à zéro. Pose-moi une nouvelle question stratégique avec `/ask` ou lance `/brief` !',
          color: 3447003
        }]
      });
      return;
    }

    // 1-B. /unlock -> déverrouillage manuel sécurisé du Kill Switch (ml4t-kill-switch)
    if (cmdName === 'unlock') {
      const targetId = String(interaction.data?.options?.find(o => o.name === 'profil')?.value || 'ALL').toUpperCase();
      const code = String(interaction.data?.options?.find(o => o.name === 'code')?.value || '');
      const expected = process.env.KILL_SWITCH_RESET_CODE || '';
      const ksState = await loadGcsJson(KILL_SWITCH_OBJECT, gcpToken, defaultKillSwitchState());
      const resUnlock = unlockKillSwitch(ksState, targetId, code, expected);
      if (resUnlock.ok) {
        await saveGcsJson(KILL_SWITCH_OBJECT, ksState, gcpToken);
        await editOriginalResponse(interaction.token, {
          embeds: [{ title: `🔓 Kill Switch réinitialisé (${resUnlock.unlocked.join(', ')})`, description: 'Les ouvertures d’ordres sont de nouveau autorisées dès le prochain cycle.', color: 3066993 }]
        });
      } else {
        await editOriginalResponse(interaction.token, {
          embeds: [{ title: '🔒 Déverrouillage refusé', description: resUnlock.error, color: 15158332 }]
        });
      }
      return;
    }

    const question = cmdName === 'brief'
      ? `Fais-moi un briefing stratégique complet et augmenté de ${scope.title} : 1) Bilan chiffré (Séance/MTD/YTD vs marché), 2) Catalyseurs news & risques bilans/earnings détectés sur nos positions, 3) Analyse des décisions/rejets récents, 4) 2 pistes d'ajustement stratégique concrètes à discuter ensemble.`
      : (interaction.data?.options?.find(o => o.name === 'question')?.value || 'Fais-moi un point stratégique complet.');

    const mentionedTickers = extractMentionedTickers(question);

    const [enrichment, journal, chatState, ksState, uniState, ...portfolioData] = await Promise.all([
      loadEnrichmentCaches(gcpToken),
      loadGcsJson(`state/journal_${todayET}.json`, gcpToken, { date: todayET, entries: {} }),
      loadGcsJson(chatHistoryKey, gcpToken, { turns: [] }),
      loadGcsJson(KILL_SWITCH_OBJECT, gcpToken, defaultKillSwitchState()),
      loadGcsJson(UNIVERSE_STATE_OBJECT, gcpToken, null),
      ...scope.portfolioIds.map(id => fetchPortfolioContext(PORTFOLIOS[id]))
    ]);
    const validPortfolios = portfolioData.filter(Boolean);

    // Collecter les symboles d'intérêt : top positions + tickers cités dans la question
    const activeSyms = [];
    for (const p of validPortfolios) {
      for (const pos of p.positions.slice(0, 10)) {
        if (!activeSyms.includes(pos.symbol)) activeSyms.push(pos.symbol);
      }
    }
    const focusSyms = [...new Set([...mentionedTickers, ...activeSyms])].slice(0, 20);
    const refHeaders = getRefHeaders();

    const [liveSnapshots, liveNews] = await Promise.all([
      fetchLiveSnapshots(['SPY', 'QQQ', 'IWM', 'VIXY', ...mentionedTickers]),
      refHeaders ? fetchAlpacaNewsMap(focusSyms, refHeaders, { hoursBack: 36, maxPerSymbol: 2, limit: 40 }) : Promise.resolve({})
    ]);

    // 2. /status -> snapshot chiffré rapide en noms complets + ANSI gras vert/rouge
    if (cmdName === 'status') {
      const fields = validPortfolios.map(p => {
        const topW = p.positions.filter(x => x.pl_usd >= 0).slice(0, 3).map(x => `${companyName(x.symbol)} ${ansiPnl(x.pl_usd, fmtUsd(x.pl_usd, 0))}`).join(', ') || 'aucune';
        const topL = p.positions.filter(x => x.pl_usd < 0).slice(0, 3).map(x => `${companyName(x.symbol)} ${ansiPnl(x.pl_usd, fmtUsd(x.pl_usd, 0))}`).join(', ') || 'aucune';
        const soonEarnings = p.positions
          .map(x => enrichment.earningsMap[x.symbol] ? `${companyName(x.symbol)} (${enrichment.earningsMap[x.symbol].date})` : null)
          .filter(Boolean).slice(0, 3);
        const earnLine = soonEarnings.length ? `\nRésultats <14j : ${soonEarnings.join(', ')}` : '';
        const ks = ksState?.portfolios?.[p.id];
        const ksTag = ks?.latched ? `🚨 HALT (${ks.reason})` : (ks?.level === 'YELLOW' ? '🟡 YELLOW (0.75x)' : '🟢 GREEN');
        const box = '```ansi\n' +
          `Equity : ${ansiBold('$' + fmtNum(p.equity, 2))} | Séance : ${ansiPnl(p.daily_pnl_usd, `${fmtUsd(p.daily_pnl_usd)} (${fmtPct(p.daily_pnl_pct)})`)}\n` +
          `MTD    : ${ansiPnl(p.mtd_pnl_pct, fmtPct(p.mtd_pnl_pct))} | YTD : ${ansiPnl(p.ytd_pnl_pct, fmtPct(p.ytd_pnl_pct))} | Levier ${p.levier_brut}x (Net ${p.expo_nette_pct}%)\n` +
          `Cash   : $${fmtNum(p.cash, 0)} (${p.nb_positions} pos.) | KillSwitch : ${ksTag}\n` +
          `Top +  : ${topW}\n` +
          `Top -  : ${topL}${earnLine}\n` +
          '```';
        return { name: `${p.label}`, value: box.slice(0, 1020), inline: false };
      });
      const mktAnsi = '```ansi\n' +
        `S&P 500 ${ansiPnl(liveSnapshots.SPY?.var_jour_pct || 0, fmtPct(liveSnapshots.SPY?.var_jour_pct || 0))}  •  ` +
        `Nasdaq 100 ${ansiPnl(liveSnapshots.QQQ?.var_jour_pct || 0, fmtPct(liveSnapshots.QQQ?.var_jour_pct || 0))}  •  ` +
        `Russell 2000 ${ansiPnl(liveSnapshots.IWM?.var_jour_pct || 0, fmtPct(liveSnapshots.IWM?.var_jour_pct || 0))}  •  ` +
        `VIX ${ansiPnl(-(liveSnapshots.VIXY?.var_jour_pct || 0), fmtPct(liveSnapshots.VIXY?.var_jour_pct || 0))}\n` +
        '```';
      await editOriginalResponse(interaction.token, {
        embeds: [{
          title: `📊 Statut en direct — ${scope.title}`,
          description: mktAnsi,
          color: 3447003,
          fields,
          footer: { text: `Bot Trading v6.3 (100% Cash-Only) • Bilans SEC (${Object.keys(enrichment.fundamentalsMap).length}) • Résultats (${Object.keys(enrichment.earningsMap).length})` },
          timestamp: new Date().toISOString()
        }]
      });
      return;
    }

    // 3. /ask & /brief -> Agent Stratégie IA Conversationnel augmenté
    const relevantJournal = {};
    for (const id of scope.portfolioIds) relevantJournal[id] = (journal?.entries?.[id] || []).slice(-6);

    const augmentedIntel = {};
    for (const sym of focusSyms) {
      const info = { entreprise: companyName(sym) };
      if (liveSnapshots[sym]) info.prix_live = liveSnapshots[sym];
      if (enrichment.fundamentalsMap[sym]) info.sec_bilan = enrichment.fundamentalsMap[sym];
      if (enrichment.earningsMap[sym]) info.earnings = enrichment.earningsMap[sym];
      if (enrichment.recsMap[sym]) info.consensus = enrichment.recsMap[sym];
      if (liveNews[sym]?.length) {
        const cleanNews = sanitizeNewsList(liveNews[sym].map(n => ({ date: n.at, headline: n.headline })));
        if (cleanNews.length) info.news_36h = cleanNews;
      }
      if (Object.keys(info).length > 1) augmentedIntel[companyName(sym)] = info;
    }

    const namedPortfolios = validPortfolios.map(p => ({
      ...p,
      positions: p.positions.map(pos => ({ ...pos, entreprise: companyName(pos.symbol) })),
      recent_orders: p.recent_orders.map(o => ({ ...o, entreprise: companyName(o.symbol) }))
    }));

    const systemInstruction = `Tu es un gérant quantitatif senior qui répond à l'investisseur dans le salon Discord "${scope.title}".
Règles de style (IMPORTANT) :
- Ton professionnel, clair, posé et humain : aucune salutation ("Salut", "Bonjour") ni langage familier ; et zéro "bouillie IA" (bannis "il convient de noter", "dans un contexte de", "force est de constater", "structurellement", "en somme").
- Cite TOUJOURS les noms complets des entreprises (ex : NVIDIA, Apple, Microsoft, Eli Lilly, Eaton, Palantir — jamais les tickers seuls), dis "S&P 500" / "Nasdaq 100", et emploie naturellement les termes MTD et YTD.
- Aucune virgule dans les montants en $ (ex : $101 250.40). Mets en **gras** les chiffres importants (gains, pertes, écarts).
- Croise concrètement le portefeuille live, les actualités récentes, les bilans comptables SEC EDGAR et le calendrier des résultats pour donner un avis argumenté et proposer des ajustements précis quand on discute stratégie.
- Ne invente JAMAIS un chiffre absent des données ci-dessous.

=== ARCHITECTURE COMPLÈTE DES 3 STRATÉGIES ===
${STRATEGY_BLUEPRINT}

=== MARCHÉ EN DIRECT (${todayET}) ===
${JSON.stringify({ 'S&P 500': liveSnapshots.SPY, 'Nasdaq 100': liveSnapshots.QQQ, 'Russell 2000': liveSnapshots.IWM, 'Volatilité VIX': liveSnapshots.VIXY })}

=== PORTEFEUILLE(S) LIVE (ALPACA) ===
${JSON.stringify(namedPortfolios)}

=== DONNÉES AUGMENTÉES (NEWS 36H + BILANS SEC EDGAR + RÉSULTATS + CONSENSUS) ===
${JSON.stringify(augmentedIntel)}

=== CALENDRIER RÉSULTATS (14 PROCHAINS JOURS — FINNHUB) ===
${JSON.stringify(Object.fromEntries(Object.entries(enrichment.earningsMap).map(([s, v]) => [companyName(s), v])))}

=== JOURNAL DES DÉCISIONS & REJETS DU JOUR (${todayET}) ===
${JSON.stringify(relevantJournal)}`;

    const historyTurns = Array.isArray(chatState?.turns) ? chatState.turns.slice(-10) : [];
    const { text: answer, model } = await callGeminiConversational(systemInstruction, historyTurns, question, gcpToken);

    // Sauvegarder la mémoire conversationnelle (max 12 tours = 6 échanges)
    const nextTurns = [
      ...historyTurns,
      { role: 'user', text: question.slice(0, 600) },
      { role: 'model', text: answer.slice(0, 1800) }
    ].slice(-12);
    await saveGcsJson(chatHistoryKey, { updated_at: new Date().toISOString(), turns: nextTurns }, gcpToken);

    const headerLabel = cmdName === 'brief' ? `🧠 [${scope.title}] Briefing Stratégique IA` : `🤖 [${scope.title}] Stratège IA`;
    const fullDesc = cmdName === 'brief'
      ? answer
      : `> **Toi :** ${question.slice(0, 260)}\n\n${answer}`;

    const footerObj = { text: `${model} • Mémoire ${Math.floor(nextTurns.length / 2)}/6 échanges • Alpaca + News + SEC EDGAR${Object.keys(enrichment.earningsMap).length ? ' + Finnhub' : ''} • /reset pour nouveau sujet` };
    const embedCol = cmdName === 'brief' ? 10181046 : 3066993;

    // Découpage propre sans aucune troncature (multi-chunks <= 3800 chars, follow-up Discord si > 5600 chars)
    const chunks = splitMarkdownChunks(fullDesc, 3800);
    if (chunks.length === 1) {
      await editOriginalResponse(interaction.token, {
        embeds: [{ title: headerLabel, description: chunks[0], color: embedCol, footer: footerObj, timestamp: new Date().toISOString() }]
      });
    } else if (chunks.length === 2 && (chunks[0].length + chunks[1].length) <= 5500) {
      await editOriginalResponse(interaction.token, {
        embeds: [
          { title: headerLabel, description: chunks[0], color: embedCol },
          { description: chunks[1], color: embedCol, footer: footerObj, timestamp: new Date().toISOString() }
        ]
      });
    } else {
      await editOriginalResponse(interaction.token, {
        embeds: [{ title: `${headerLabel} (1/${chunks.length})`, description: chunks[0], color: embedCol }]
      });
      for (let i = 1; i < chunks.length; i++) {
        const isLast = i === chunks.length - 1;
        await sendFollowUpMessage(interaction.token, {
          embeds: [{
            title: `${headerLabel} (${i + 1}/${chunks.length})`,
            description: chunks[i],
            color: embedCol,
            ...(isLast ? { footer: footerObj, timestamp: new Date().toISOString() } : {})
          }]
        });
      }
    }
  } catch (e) {
    console.error('Erreur traitement commande Discord:', e);
    await editOriginalResponse(interaction.token, {
      content: `❌ Erreur lors de l'analyse : \`${String(e.message || e).slice(0, 200)}\``
    });
  }
}

function dispatchToWorker(host, interaction, onFlushed) {
  const body = JSON.stringify(interaction);
  const workerReq = https.request({
    hostname: host,
    port: 443,
    path: '/_worker',
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Content-Length': Buffer.byteLength(body),
      'x-internal-secret': INTERNAL_SECRET
    }
  }, (workerRes) => { workerRes.resume(); });
  workerReq.on('error', (e) => console.error('Worker dispatch error:', e.message));
  workerReq.end(body, onFlushed);
}

const server = http.createServer((req, res) => {
  if (req.method === 'GET' && req.url === '/health') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ ok: true, version: '6.5' }));
    return;
  }
  if (req.method !== 'POST') {
    res.writeHead(405);
    res.end('Method Not Allowed');
    return;
  }

  const MAX_BODY_BYTES = 200 * 1024;
  let rawBody = '';
  let bodyBytes = 0;
  let bodyTooLarge = false;
  req.on('data', chunk => {
    bodyBytes += chunk.length;
    if (bodyBytes > MAX_BODY_BYTES) {
      if (!bodyTooLarge) {
        bodyTooLarge = true;
        res.writeHead(413, { 'Content-Type': 'text/plain' });
        res.end('Payload Too Large');
        req.destroy();
      }
      return;
    }
    rawBody += chunk;
  });
  req.on('end', async () => {
    if (bodyTooLarge) return;
    if (req.url === '/_worker') {
      const provided = Buffer.from(String(req.headers['x-internal-secret'] || ''), 'utf8');
      const expected = Buffer.from(INTERNAL_SECRET, 'utf8');
      if (provided.length !== expected.length || !crypto.timingSafeEqual(provided, expected)) {
        res.writeHead(403);
        res.end('Forbidden');
        return;
      }
      try {
        const interaction = JSON.parse(rawBody);
        await handleSlashCommand(interaction);
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: true }));
      } catch (e) {
        console.error('Worker error:', e);
        res.writeHead(500);
        res.end('Worker Error');
      }
      return;
    }

    const signature = req.headers['x-signature-ed25519'];
    const timestamp = req.headers['x-signature-timestamp'];
    if (!verifyDiscordSignature(rawBody, signature, timestamp)) {
      res.writeHead(401, { 'Content-Type': 'text/plain' });
      res.end('Invalid request signature');
      return;
    }

    let interaction;
    try { interaction = JSON.parse(rawBody); }
    catch {
      res.writeHead(400);
      res.end('Bad JSON');
      return;
    }

    if (interaction.type === 1) {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ type: 1 }));
      return;
    }

    if (interaction.type === 2) {
      const host = String(req.headers.host || '').split(':')[0];
      let replied = false;
      const sendAck = () => {
        if (replied) return;
        replied = true;
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ type: 5 }));
      };
      setTimeout(sendAck, 1500);
      dispatchToWorker(host, interaction, sendAck);
      return;
    }

    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ type: 4, data: { content: 'Interaction non supportée.' } }));
  });
});

const IS_MAIN_DISCORD_QA = Boolean(process.argv[1] && /(?:^|[\\/])discord_qa\.mjs$/.test(process.argv[1]));
if (IS_MAIN_DISCORD_QA) {
  server.listen(PORT, () => {
    console.log(`Agent Stratégie IA Discord v6.3 en écoute sur le port ${PORT} (App ID: ${DISCORD_APP_ID})`);
  });
}
