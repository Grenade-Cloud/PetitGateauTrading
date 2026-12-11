// ============================================================================
// AUDIT QUOTIDIEN MULTI-PORTEFEUILLES US v6.1 -> DASHBOARDS PNG HD DISCORD
// Google Cloud Run Job (Node.js 22+ + @resvg/resvg-js, 100% autonome, 0€)
// - Noms complets des entreprises partout (graphiques + embeds + analyses)
// - Couleurs distinctes : Stratégies (Corail, Cyan, Émeraude) vs Marché (Blanc S&P 500, Or Nasdaq)
// - Courbes HD lisibles avec marqueurs quotidiens & pastilles de valeurs en bout de courbe
// - Gains en GRAS VERT / Pertes en GRAS ROUGE (PNG + blocs ANSI natifs Discord)
// - Commentaires humains fluides et directs (sans jargon IA robotique)
// ============================================================================

import { Resvg } from '@resvg/resvg-js';
import { refreshSecFundamentalsCache, refreshFinnhubCache, fetchAlpacaNewsMap } from './data_enrichment.mjs';
import { companyName, ANSI, ansiPnl, ansiBold } from './company_names.mjs';
import { refreshMonthlyUniverseIfNeeded, CANDIDATE_POOL_SECTORS } from './universe_manager.mjs';
import { loadUserStrategy } from './strategy_runtime.mjs';
import { generateText, resolveAiConfig } from './llm_provider.mjs';

const USER_STRATEGY = await loadUserStrategy();
const ALPACA_TRADING_URL = process.env.ALPACA_TRADING_URL || 'https://paper-api.alpaca.markets';
const ALPACA_DATA_URL = 'https://data.alpaca.markets';
const FORCE_RUN = process.env.FORCE_RUN === '1' || process.env.FORCE_RUN === 'true';
const REFRESH_FUNDAMENTALS = process.env.REFRESH_FUNDAMENTALS === '1' || process.env.REFRESH_FUNDAMENTALS === 'true';
const REFRESH_UNIVERSE = process.env.REFRESH_UNIVERSE === '1' || process.env.REFRESH_UNIVERSE === 'true';
const REFRESH_ONLY = process.env.REFRESH_ONLY === '1' || process.env.REFRESH_ONLY === 'true';
const STATE_GCS_BUCKET = process.env.STATE_GCS_BUCKET || '';
const QUOTA_STATE_OBJECT = 'state/ai_quota_state.json';

// Palette ultra-contrastée : Stratégies vs Marché (Blanc Pur / Jaune Or)
const COL_MARKET_SPY = '#f8fafc'; // S&P 500 : Blanc pur (pointillé long)
const COL_MARKET_QQQ = '#facc15'; // Nasdaq 100 : Jaune or vif (pointillé court)
const COL_GAIN = '#4ade80';       // Gains : Vert vif gras
const COL_LOSS = '#f87171';       // Pertes : Rouge vif gras

const PORTFOLIO_PROFILES = USER_STRATEGY.portfolios;

const IS_MAIN_AUDIT = Boolean(process.argv[1] && /(?:^|[\\/])audit\.mjs$/.test(process.argv[1]));
const ACTIVE_PORTFOLIOS = PORTFOLIO_PROFILES.filter(p => p.alpacaKey && p.alpacaSecret && p.discordWebhook);
const BENCHMARK_WEBHOOK = process.env.DISCORD_WEBHOOK_BENCHMARK || process.env.DISCORD_WEBHOOK_URL || '';
const LEADERBOARD_URL = (process.env.LEADERBOARD_URL || '').trim().replace(/\/+$/, '');
const LEADERBOARD_TOKEN = (process.env.LEADERBOARD_TOKEN || '').trim();
const LEADERBOARD_NAME = (process.env.LEADERBOARD_NAME || '').trim();
const LEADERBOARD_PORTFOLIO_ID = (process.env.LEADERBOARD_PORTFOLIO_ID || '').trim().toUpperCase();

if (IS_MAIN_AUDIT && ACTIVE_PORTFOLIOS.length === 0) {
  console.error('ERREUR: Aucun portefeuille configuré avec clés Alpaca + webhook Discord.');
  process.exit(1);
}

const SECTORS = {
  NVDA: 'Technologie', AVGO: 'Technologie', MU: 'Technologie', SNDK: 'Technologie',
  ANET: 'Technologie', AMD: 'Technologie', TSM: 'Technologie', MSFT: 'Technologie',
  GOOGL: 'Technologie', AAPL: 'Technologie', META: 'Technologie', AMZN: 'Technologie',
  ORCL: 'Technologie', CRM: 'Technologie', NOW: 'Technologie', ADBE: 'Technologie',
  QCOM: 'Technologie', TXN: 'Technologie', INTU: 'Technologie', PANW: 'Technologie',
  PLTR: 'IA & Data', CRWD: 'IA & Data', SNOW: 'IA & Data', APP: 'IA & Data', IBM: 'IA & Data',
  JPM: 'Finance', V: 'Finance', BAC: 'Finance', SOFI: 'Finance', SCHW: 'Finance',
  MA: 'Finance', GS: 'Finance', MS: 'Finance', BLK: 'Finance', AXP: 'Finance', COIN: 'Finance',
  LLY: 'Santé', UNH: 'Santé', MRNA: 'Santé', GEHC: 'Santé',
  JNJ: 'Santé', ABBV: 'Santé', MRK: 'Santé', TMO: 'Santé', ISRG: 'Santé', VRTX: 'Santé',
  COST: 'Consommation', WMT: 'Consommation', NFLX: 'Consommation', CMG: 'Consommation',
  TSLA: 'Consommation', HD: 'Consommation', MCD: 'Consommation', DIS: 'Consommation',
  UBER: 'Consommation', BKNG: 'Consommation', PG: 'Consommation',
  GE: 'Industrie', ETN: 'Industrie', CAT: 'Industrie', RTX: 'Industrie',
  HON: 'Industrie', LMT: 'Industrie', BA: 'Industrie',
  XOM: 'Énergie', CVX: 'Énergie', COP: 'Énergie', SLB: 'Énergie',
  LIN: 'Matériaux', SHW: 'Matériaux', FCX: 'Matériaux', NEM: 'Matériaux',
  SPY: 'Indices Core', QQQ: 'Indices Core'
};

const makeHeaders = (key, secret) => ({ 'APCA-API-KEY-ID': key, 'APCA-API-SECRET-KEY': secret });
const round = (v, d = 2) => Number((Number(v) || 0).toFixed(d));
const fmtNum = (v, d = 2) => {
  const n = round(v, d);
  const parts = (d > 0 ? n.toFixed(d) : String(Math.round(n))).split('.');
  parts[0] = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
  return parts.join('.');
};
const fmtPct = (v) => (v >= 0 ? '+' : '') + round(v, 2) + '%';
const fmtUsd = (v, d = 2) => (v >= 0 ? '+$' : '-$') + fmtNum(Math.abs(v), d);
const fmtDateFr = (iso) => {
  const m = String(iso || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
  return m ? `${m[3]}/${m[2]}` : String(iso || '').slice(5);
};
const escXml = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const clipName = (name, max = 18) => (name.length > max ? name.slice(0, max - 1) + '…' : name);

export function smartTruncate(text, maxLen = 1000) {
  const s = String(text || '').trim();
  if (s.length <= maxLen) return s;
  let cut = s.lastIndexOf('\n', maxLen - 3);
  if (cut < Math.floor(maxLen * 0.6)) cut = s.lastIndexOf('. ', maxLen - 3);
  if (cut < Math.floor(maxLen * 0.6)) cut = s.lastIndexOf(' ', maxLen - 3);
  if (cut < 1) cut = maxLen - 3;
  return s.slice(0, cut).trim() + '...';
}

// Anti-collision verticale pour les pastilles en bout de courbe
function resolvePillPositions(items, minY, maxY, minGap = 24) {
  const sorted = [...items].sort((a, b) => a.rawY - b.rawY).map(it => ({ ...it, y: Math.max(minY, Math.min(maxY, it.rawY)) }));
  for (let i = 1; i < sorted.length; i++) {
    if (sorted[i].y - sorted[i - 1].y < minGap) sorted[i].y = sorted[i - 1].y + minGap;
  }
  if (sorted.length > 0 && sorted[sorted.length - 1].y > maxY) {
    sorted[sorted.length - 1].y = maxY;
    for (let i = sorted.length - 2; i >= 0; i--) {
      if (sorted[i + 1].y - sorted[i].y < minGap) sorted[i].y = sorted[i + 1].y - minGap;
    }
  }
  return sorted;
}

// Sélection propre de 2 à 5 dates sur l'axe X
function buildXAxisTicks(dates, mapX, yPos) {
  if (!dates.length) return '';
  const n = dates.length;
  let idxs;
  if (n <= 5) idxs = dates.map((_, i) => i);
  else idxs = [0, Math.round((n - 1) * 0.25), Math.round((n - 1) * 0.5), Math.round((n - 1) * 0.75), n - 1];
  const uniqueIdxs = [...new Set(idxs)];
  return uniqueIdxs.map((idx, pos) => {
    const x = round(mapX(idx), 1);
    const anchor = pos === 0 ? 'start' : (pos === uniqueIdxs.length - 1 ? 'end' : 'middle');
    return `<text x="${x}" y="${yPos}" fill="#94a3b8" font-size="11.5" font-weight="600" text-anchor="${anchor}">${escXml(fmtDateFr(dates[idx]))}</text>`;
  }).join('');
}

async function fetchJson(url, opts = {}) {
  const res = await fetch(url, opts);
  if (!res.ok) throw new Error(`HTTP ${res.status} on ${url.split('?')[0]}`);
  if (res.status === 204) return {};
  return await res.json();
}

// --- Cache persistant GCS des quotas Gemini 429 ---
async function getGcpMetadataToken() {
  try {
    const res = await fetch('http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/token', {
      headers: { 'Metadata-Flavor': 'Google' }, signal: AbortSignal.timeout(3000)
    });
    if (!res.ok) return null;
    const data = await res.json();
    return data.access_token || null;
  } catch { return null; }
}
async function loadQuotaState(todayPT, token) {
  const fresh = { date: todayPT, exhausted: {} };
  if (!token || !STATE_GCS_BUCKET) return fresh;
  try {
    const url = `https://storage.googleapis.com/storage/v1/b/${encodeURIComponent(STATE_GCS_BUCKET)}/o/${encodeURIComponent(QUOTA_STATE_OBJECT)}?alt=media`;
    const res = await fetch(url, { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(4000) });
    if (!res.ok) return fresh;
    const data = await res.json();
    if (data && data.date === todayPT && data.exhausted && typeof data.exhausted === 'object') return data;
    return fresh;
  } catch { return fresh; }
}
async function saveQuotaState(state, token) {
  if (!token || !STATE_GCS_BUCKET) return;
  try {
    const url = `https://storage.googleapis.com/upload/storage/v1/b/${encodeURIComponent(STATE_GCS_BUCKET)}/o?uploadType=media&name=${encodeURIComponent(QUOTA_STATE_OBJECT)}`;
    await fetch(url, {
      method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(state), signal: AbortSignal.timeout(4000)
    });
  } catch { /* non bloquant */ }
}

function renderSvgToPng(svg, width = 1280) {
  const resvg = new Resvg(svg, {
    fitTo: { mode: 'width', value: width },
    font: { loadSystemFonts: true, defaultFontFamily: 'DejaVu Sans' }
  });
  return resvg.render().asPng();
}

// ============================================================================
// 1. DASHBOARD PNG INDIVIDUEL (1280x860 — Courbes HD + Noms complets + Gras Vert/Rouge)
// ============================================================================
function buildDashboardSvg(data) {
  const W = 1280, H = 860;
  const {
    profile, sessionDate, equity, cash, longMv, shortMv, grossLeverage, netExpPct,
    dailyPnlUsd, dailyPnlPct, mtdPnlUsd, mtdPnlPct, ytdPnlUsd, ytdPnlPct,
    spy, qqq, iwm, vixy, alphaVsSpy, alphaVsQqq, verdictLabel, verdictColor,
    chartSeries, topWinners, topLosers, contribLabel, longsCount, shortsCount, ordersCount
  } = data;

  const colBot = profile.accentColor || '#00d4ff';
  const colPurple = '#a855f7', colMuted = '#94a3b8', colText = '#f1f5f9', colCard = '#131922', colBorder = '#263244';
  const pnlCol = (v) => v >= 0 ? COL_GAIN : COL_LOSS;

  // Zone graphique agrandie avec marge droite dédiée aux pastilles de valeurs
  const cX = 82, cY = 334, cW = 420, cH = 278;
  let allVals = [0];
  for (const pt of chartSeries) { allVals.push(pt.botPct, pt.spyPct, pt.qqqPct); }
  let minV = Math.min(...allVals), maxV = Math.max(...allVals);
  const pad = Math.max(0.45, (maxV - minV) * 0.22);
  minV -= pad; maxV += pad;
  const spanV = (maxV - minV) || 1;
  const mapX = (i) => chartSeries.length <= 1 ? cX + cW / 2 : cX + (i / (chartSeries.length - 1)) * cW;
  const mapY = (v) => cY + cH - ((v - minV) / spanV) * cH;
  const zeroY = mapY(0);

  const botPts = chartSeries.map((p, i) => `${round(mapX(i), 1)},${round(mapY(p.botPct), 1)}`).join(' ');
  const spyPts = chartSeries.map((p, i) => `${round(mapX(i), 1)},${round(mapY(p.spyPct), 1)}`).join(' ');
  const qqqPts = chartSeries.map((p, i) => `${round(mapX(i), 1)},${round(mapY(p.qqqPct), 1)}`).join(' ');
  const botArea = chartSeries.length > 1
    ? `${round(mapX(0), 1)},${round(zeroY, 1)} ${botPts} ${round(mapX(chartSeries.length - 1), 1)},${round(zeroY, 1)}`
    : '';

  // 5 lignes de grille Y nettes
  let gridLines = '';
  for (let g = 0; g <= 4; g++) {
    const val = minV + (spanV * g) / 4;
    const gy = round(mapY(val), 1);
    gridLines += `<line x1="${cX}" y1="${gy}" x2="${cX + cW}" y2="${gy}" stroke="#1f2937" stroke-width="1"/>`;
    gridLines += `<text x="${cX - 10}" y="${gy + 4}" fill="${colMuted}" font-size="11.5" font-weight="600" text-anchor="end">${fmtPct(val)}</text>`;
  }

  // Marqueurs de points sur chaque séance (rend les courbes courtes hyper lisibles)
  let dotsSvg = '';
  const showDots = chartSeries.length <= 22;
  if (showDots) {
    chartSeries.forEach((p, i) => {
      const cx = round(mapX(i), 1);
      dotsSvg += `<circle cx="${cx}" cy="${round(mapY(p.spyPct), 1)}" r="2.8" fill="${COL_MARKET_SPY}"/>`;
      dotsSvg += `<circle cx="${cx}" cy="${round(mapY(p.qqqPct), 1)}" r="2.6" fill="${COL_MARKET_QQQ}"/>`;
      dotsSvg += `<circle cx="${cx}" cy="${round(mapY(p.botPct), 1)}" r="4.0" fill="${colBot}" stroke="#0b1017" stroke-width="1.3"/>`;
    });
  }

  // Pastilles de valeur directe en bout de courbe (à droite du graphique, anti-chevauchement)
  const lastPt = chartSeries[chartSeries.length - 1] || { botPct: 0, spyPct: 0, qqqPct: 0 };
  const pills = resolvePillPositions([
    { label: profile.plainLabel, val: lastPt.botPct, color: colBot, textCol: '#0b1017', solid: true, rawY: mapY(lastPt.botPct) },
    { label: 'S&P 500', val: lastPt.spyPct, color: COL_MARKET_SPY, textCol: COL_MARKET_SPY, solid: false, rawY: mapY(lastPt.spyPct) },
    { label: 'Nasdaq', val: lastPt.qqqPct, color: COL_MARKET_QQQ, textCol: COL_MARKET_QQQ, solid: false, rawY: mapY(lastPt.qqqPct) }
  ], cY + 12, cY + cH - 12, 26);

  const pillX = cX + cW + 10;
  let pillsSvg = '';
  for (const p of pills) {
    const py = round(p.y, 1);
    const fillAttr = p.solid ? `fill="${p.color}"` : `fill="#0f172a" stroke="${p.color}" stroke-width="1.5"`;
    const txtFill = p.solid ? '#0b1017' : p.textCol;
    pillsSvg += `
      <line x1="${cX + cW}" y1="${round(p.rawY, 1)}" x2="${pillX}" y2="${py}" stroke="${p.color}" stroke-width="1.2" stroke-opacity="0.7"/>
      <rect x="${pillX}" y="${py - 11}" width="118" height="22" rx="6" ${fillAttr}/>
      <text x="${pillX + 59}" y="${py + 4}" fill="${txtFill}" font-size="11" font-weight="700" text-anchor="middle">${escXml(p.label)} ${escXml(fmtPct(p.val))}</text>
    `;
  }

  const xTicksSvg = buildXAxisTicks(chartSeries.map(p => p.date), mapX, cY + cH + 24);

  // Panneau droit : Top 5 (+) & Top 5 (-) avec NOMS COMPLETS des entreprises
  const barsList = [
    ...topWinners.slice(0, 5).map(p => ({ ...p, isWin: true })),
    ...topLosers.slice(0, 5).map(p => ({ ...p, isWin: false }))
  ];
  const maxAbsUsd = Math.max(10, ...barsList.map(b => Math.abs(b.valUsd)));
  let barsSvg = '';
  const bStartX = 690, bStartY = 330, rowH = 33, nameW = 162, barMaxW = 165;
  barsList.forEach((b, idx) => {
    const y = bStartY + idx * rowH;
    const isPos = b.valUsd >= 0;
    const w = Math.max(4, Math.round((Math.abs(b.valUsd) / maxAbsUsd) * barMaxW));
    const fill = isPos ? COL_GAIN : COL_LOSS;
    const sideBadge = b.side === 'SHORT' ? 'S' : 'L';
    const sideCol = b.side === 'SHORT' ? colPurple : '#38bdf8';
    const fullName = clipName(companyName(b.sym), 19);
    const sep = (idx === topWinners.slice(0, 5).length && idx > 0)
      ? `<line x1="${bStartX}" y1="${y - 8}" x2="1228" y2="${y - 8}" stroke="#263244" stroke-dasharray="4,4"/>`
      : '';
    barsSvg += sep + `
      <rect x="${bStartX}" y="${y}" width="18" height="19" rx="4" fill="${sideCol}" fill-opacity="0.22"/>
      <text x="${bStartX + 9}" y="${y + 14}" fill="${sideCol}" font-size="11" font-weight="700" text-anchor="middle">${sideBadge}</text>
      <text x="${bStartX + 26}" y="${y + 14}" fill="${colText}" font-size="12.5" font-weight="700">${escXml(fullName)}</text>
      <rect x="${bStartX + 26 + nameW}" y="${y + 4}" width="${barMaxW}" height="12" rx="4" fill="#1e293b"/>
      <rect x="${bStartX + 26 + nameW}" y="${y + 4}" width="${w}" height="12" rx="4" fill="${fill}"/>
      <text x="${bStartX + 26 + nameW + barMaxW + 12}" y="${y + 14}" fill="${fill}" font-size="12.5" font-weight="700">${escXml(fmtUsd(b.valUsd))} (${escXml(fmtPct(b.valPct))})</text>
    `;
  });
  if (barsList.length === 0) {
    barsSvg = `<text x="955" y="485" fill="${colMuted}" font-size="14" text-anchor="middle">Aucune position active</text>`;
  }

  const totalBar = Math.max(1, longMv + shortMv + Math.max(0, cash));
  const barTotalW = 800;
  const wLong = Math.round((longMv / totalBar) * barTotalW);
  const wShort = Math.round((shortMv / totalBar) * barTotalW);
  const wCash = Math.max(0, barTotalW - wLong - wShort);

  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
  <defs>
    <linearGradient id="bgGrad" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#090d14"/>
      <stop offset="100%" stop-color="#111827"/>
    </linearGradient>
    <linearGradient id="botFill" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="${colBot}" stop-opacity="0.26"/>
      <stop offset="100%" stop-color="${colBot}" stop-opacity="0.01"/>
    </linearGradient>
  </defs>
  <style>text { font-family: "DejaVu Sans", sans-serif; }</style>
  <rect width="${W}" height="${H}" fill="url(#bgGrad)" rx="16"/>

  <!-- En-tête -->
  <rect x="30" y="24" width="1220" height="70" rx="12" fill="${colCard}" stroke="${colBorder}" stroke-width="1.2"/>
  <circle cx="58" cy="59" r="10" fill="${colBot}"/>
  <text x="80" y="54" fill="${colText}" font-size="21" font-weight="700">[${escXml(profile.plainLabel)}] BILAN DE SÉANCE US — ${escXml(sessionDate)}</text>
  <text x="80" y="78" fill="${colMuted}" font-size="12.5">${escXml(profile.label)} • Valeur totale $${escXml(fmtNum(equity, 2))} • ${ordersCount} ordre(s) exécuté(s)</text>

  <rect x="795" y="39" width="435" height="40" rx="8" fill="${verdictColor}" fill-opacity="0.18" stroke="${verdictColor}" stroke-width="1.4"/>
  <text x="1012" y="64" fill="${verdictColor}" font-size="14" font-weight="700" text-anchor="middle">${escXml(verdictLabel)}</text>

  <!-- 4 Cartes KPI (gains GRAS VERT / pertes GRAS ROUGE) -->
  <rect x="30" y="110" width="292" height="128" rx="12" fill="${colCard}" stroke="${colBorder}" stroke-width="1.2"/>
  <text x="50" y="136" fill="${colMuted}" font-size="12" font-weight="700">P&amp;L SÉANCE (${escXml(fmtDateFr(sessionDate))})</text>
  <text x="50" y="175" fill="${pnlCol(dailyPnlUsd)}" font-size="29" font-weight="700">${escXml(fmtUsd(dailyPnlUsd))}</text>
  <text x="50" y="203" fill="${pnlCol(dailyPnlPct)}" font-size="17" font-weight="700">${escXml(fmtPct(dailyPnlPct))}</text>
  <text x="50" y="224" fill="${colMuted}" font-size="11.5">S&amp;P 500 <tspan fill="${pnlCol(spy.pct)}" font-weight="700">${escXml(fmtPct(spy.pct))}</tspan> | Nasdaq <tspan fill="${pnlCol(qqq.pct)}" font-weight="700">${escXml(fmtPct(qqq.pct))}</tspan></text>

  <rect x="339" y="110" width="292" height="128" rx="12" fill="${colCard}" stroke="${colBorder}" stroke-width="1.2"/>
  <text x="359" y="136" fill="${colMuted}" font-size="12" font-weight="700">P&amp;L CUMULÉ DU MOIS (MTD)</text>
  <text x="359" y="175" fill="${pnlCol(mtdPnlUsd)}" font-size="29" font-weight="700">${escXml(fmtUsd(mtdPnlUsd))}</text>
  <text x="359" y="203" fill="${pnlCol(mtdPnlPct)}" font-size="17" font-weight="700">${escXml(fmtPct(mtdPnlPct))}</text>
  <text x="359" y="224" fill="${colMuted}" font-size="11.5">Depuis début ${escXml(sessionDate.slice(0, 7))}</text>

  <rect x="648" y="110" width="292" height="128" rx="12" fill="${colCard}" stroke="${colBorder}" stroke-width="1.2"/>
  <text x="668" y="136" fill="${colMuted}" font-size="12" font-weight="700">P&amp;L CUMULÉ ANNÉE (YTD)</text>
  <text x="668" y="175" fill="${pnlCol(ytdPnlUsd)}" font-size="29" font-weight="700">${escXml(fmtUsd(ytdPnlUsd))}</text>
  <text x="668" y="203" fill="${pnlCol(ytdPnlPct)}" font-size="17" font-weight="700">${escXml(fmtPct(ytdPnlPct))}</text>
  <text x="668" y="224" fill="${colMuted}" font-size="11.5">Capital initial $100 000</text>

  <rect x="957" y="110" width="293" height="128" rx="12" fill="${colCard}" stroke="${colBorder}" stroke-width="1.2"/>
  <text x="977" y="136" fill="${colMuted}" font-size="12" font-weight="700">ÉCARTS VS MARCHÉ</text>
  <text x="977" y="168" fill="${pnlCol(alphaVsSpy)}" font-size="18.5" font-weight="700">vs S&amp;P 500 : ${escXml(fmtPct(alphaVsSpy))}</text>
  <text x="977" y="194" fill="${pnlCol(alphaVsQqq)}" font-size="16" font-weight="700">vs Nasdaq : ${escXml(fmtPct(alphaVsQqq))}</text>
  <text x="977" y="222" fill="${colMuted}" font-size="11.5">Russell 2000 <tspan fill="${pnlCol(iwm.pct)}" font-weight="700">${escXml(fmtPct(iwm.pct))}</tspan> | VIX <tspan fill="${pnlCol(-vixy.pct)}" font-weight="700">${escXml(fmtPct(vixy.pct))}</tspan></text>

  <!-- Panneau Gauche : Courbes HD (Bot en couleur vive vs S&P 500 Blanc & Nasdaq Or en pointillés) -->
  <rect x="30" y="254" width="620" height="466" rx="12" fill="${colCard}" stroke="${colBorder}" stroke-width="1.2"/>
  <text x="50" y="284" fill="${colText}" font-size="15.5" font-weight="700">COURBE CUMULÉE : ${escXml(profile.plainLabel)} vs MARCHÉ (%)</text>

  <!-- Légende claire (ligne pleine vs pointillés) -->
  <line x1="50" y1="306" x2="72" y2="306" stroke="${colBot}" stroke-width="3.6"/>
  <text x="78" y="310" fill="${colText}" font-size="12" font-weight="700">${escXml(profile.plainLabel)}</text>
  <line x1="205" y1="306" x2="232" y2="306" stroke="${COL_MARKET_SPY}" stroke-width="2.5" stroke-dasharray="8,4"/>
  <text x="238" y="310" fill="${COL_MARKET_SPY}" font-size="12" font-weight="600">S&amp;P 500 (Marché)</text>
  <line x1="382" y1="306" x2="409" y2="306" stroke="${COL_MARKET_QQQ}" stroke-width="2.2" stroke-dasharray="4,4"/>
  <text x="415" y="310" fill="${COL_MARKET_QQQ}" font-size="12" font-weight="600">Nasdaq 100 (Tech)</text>

  ${gridLines}
  <line x1="${cX}" y1="${round(zeroY, 1)}" x2="${cX + cW}" y2="${round(zeroY, 1)}" stroke="#64748b" stroke-width="1.6" stroke-dasharray="5,4"/>
  ${botArea ? `<polygon points="${botArea}" fill="url(#botFill)"/>` : ''}
  ${chartSeries.length > 1 ? `<polyline points="${qqqPts}" fill="none" stroke="${COL_MARKET_QQQ}" stroke-width="2.2" stroke-dasharray="4,4"/>` : ''}
  ${chartSeries.length > 1 ? `<polyline points="${spyPts}" fill="none" stroke="${COL_MARKET_SPY}" stroke-width="2.6" stroke-dasharray="9,5"/>` : ''}
  ${chartSeries.length > 1 ? `<polyline points="${botPts}" fill="none" stroke="${colBot}" stroke-width="3.6" stroke-linejoin="round" stroke-linecap="round"/>` : ''}
  ${dotsSvg}
  ${pillsSvg}
  ${xTicksSvg}

  <text x="50" y="676" fill="${colMuted}" font-size="12">S&amp;P 500 : $${escXml(fmtNum(spy.px, 2))} (<tspan fill="${pnlCol(spy.pct)}" font-weight="700">${escXml(fmtPct(spy.pct))}</tspan>)  •  Nasdaq 100 : $${escXml(fmtNum(qqq.px, 2))} (<tspan fill="${pnlCol(qqq.pct)}" font-weight="700">${escXml(fmtPct(qqq.pct))}</tspan>)</text>
  <text x="50" y="700" fill="${colMuted}" font-size="11">Courbes alignées en base 0% depuis le ${escXml(fmtDateFr(chartSeries[0]?.date || sessionDate))}</text>

  <!-- Panneau Droit : Top 5 (+) & Top 5 (-) en noms complets -->
  <rect x="668" y="254" width="582" height="466" rx="12" fill="${colCard}" stroke="${colBorder}" stroke-width="1.2"/>
  <text x="690" y="284" fill="${colText}" font-size="15.5" font-weight="700">IMPACT P&amp;L PAR ENTREPRISE — TOP 5 (+) &amp; TOP 5 (-)</text>
  <text x="690" y="305" fill="${colMuted}" font-size="11.5">Base : ${escXml(contribLabel)} • L = Achat (Long) | S = Vente à découvert (Short)</text>
  ${barsSvg}

  <!-- Barre du bas : Exposition & Risque -->
  <rect x="30" y="736" width="1220" height="104" rx="12" fill="${colCard}" stroke="${colBorder}" stroke-width="1.2"/>
  <text x="50" y="764" fill="${colText}" font-size="14" font-weight="700">EXPOSITION &amp; RISQUE DU PORTEFEUILLE</text>
  <text x="1230" y="764" fill="${colText}" font-size="14" font-weight="700" text-anchor="end">Levier brut : ${grossLeverage}x / ${profile.maxGrossLeverage.toFixed(2)}x  •  Exposition nette : ${netExpPct}%</text>

  <rect x="50" y="780" width="${wLong}" height="18" rx="4" fill="${COL_GAIN}"/>
  <rect x="${50 + wLong}" y="780" width="${wShort}" height="18" fill="${colPurple}"/>
  <rect x="${50 + wLong + wShort}" y="780" width="${wCash}" height="18" rx="4" fill="#334155"/>

  <circle cx="58" cy="820" r="5" fill="${COL_GAIN}"/>
  <text x="68" y="824" fill="${colText}" font-size="12.5">Long : $${escXml(fmtNum(longMv, 0))} (${longsCount} pos.)</text>
  <circle cx="305" cy="820" r="5" fill="${colPurple}"/>
  <text x="315" y="824" fill="${colText}" font-size="12.5">Short : $${escXml(fmtNum(shortMv, 0))} (${shortsCount} pos.)</text>
  <circle cx="550" cy="820" r="5" fill="#64748b"/>
  <text x="560" y="824" fill="${colMuted}" font-size="12.5">Cash : $${escXml(fmtNum(cash, 0))}</text>
  <text x="1230" y="824" fill="${colMuted}" font-size="11.5" text-anchor="end">Google Cloud Run v6.1 • Alpaca Paper Trading</text>
</svg>`;
}

// ============================================================================
// 2. DASHBOARD COMPARATIF BENCHMARK (1280x920 — 3 Stratégies vs S&P 500 & Nasdaq 100)
// ============================================================================
function buildComparativeSvg(results, sessionDate, spy, qqq, spyMtdPct, qqqMtdPct, spyBarByDate, qqqBarByDate) {
  const W = 1280, H = 920;
  const colText = '#f1f5f9', colMuted = '#94a3b8', colCard = '#131922', colBorder = '#263244';
  const pnlCol = (v) => v >= 0 ? COL_GAIN : COL_LOSS;

  const dateSet = new Set();
  for (const r of results) for (const pt of r.chartSeries) dateSet.add(pt.date);
  const dates = Array.from(dateSet).sort().slice(-30);
  if (dates.length === 0) dates.push(sessionDate);

  const cX = 82, cY = 172, cW = 975, cH = 232;
  const seriesById = {};
  let allVals = [0];

  const firstSpyPx = dates.map(d => (d === sessionDate && spy.px > 0) ? spy.px : spyBarByDate[d]).find(v => v > 0) || spy.px || 1;
  let lastSpy = firstSpyPx;
  const spySeries = dates.map((d, idx) => {
    const px = (d === sessionDate && spy.px > 0) ? spy.px : spyBarByDate[d];
    if (px > 0) lastSpy = px;
    const pct = idx === 0 ? 0 : round(((lastSpy - firstSpyPx) / firstSpyPx) * 100, 2);
    allVals.push(pct);
    return pct;
  });

  const firstQqqPx = dates.map(d => (d === sessionDate && qqq.px > 0) ? qqq.px : qqqBarByDate[d]).find(v => v > 0) || qqq.px || 1;
  let lastQqq = firstQqqPx;
  const qqqSeries = dates.map((d, idx) => {
    const px = (d === sessionDate && qqq.px > 0) ? qqq.px : qqqBarByDate[d];
    if (px > 0) lastQqq = px;
    const pct = idx === 0 ? 0 : round(((lastQqq - firstQqqPx) / firstQqqPx) * 100, 2);
    allVals.push(pct);
    return pct;
  });

  for (const r of results) {
    const mapByD = {};
    for (const pt of r.chartSeries) mapByD[pt.date] = pt.botPct;
    let lastV = 0;
    seriesById[r.profile.id] = dates.map(d => {
      if (mapByD[d] !== undefined) lastV = mapByD[d];
      allVals.push(lastV);
      return lastV;
    });
  }

  let minV = Math.min(...allVals), maxV = Math.max(...allVals);
  const pad = Math.max(0.45, (maxV - minV) * 0.22);
  minV -= pad; maxV += pad;
  const spanV = (maxV - minV) || 1;
  const mapX = (i) => dates.length <= 1 ? cX + cW / 2 : cX + (i / (dates.length - 1)) * cW;
  const mapY = (v) => cY + cH - ((v - minV) / spanV) * cH;
  const zeroY = mapY(0);

  let gridLines = '';
  for (let g = 0; g <= 4; g++) {
    const val = minV + (spanV * g) / 4;
    const gy = round(mapY(val), 1);
    gridLines += `<line x1="${cX}" y1="${gy}" x2="${cX + cW}" y2="${gy}" stroke="#1f2937" stroke-width="1"/>`;
    gridLines += `<text x="${cX - 10}" y="${gy + 4}" fill="${colMuted}" font-size="11.5" font-weight="600" text-anchor="end">${fmtPct(val)}</text>`;
  }

  const spyPts = spySeries.map((v, i) => `${round(mapX(i), 1)},${round(mapY(v), 1)}`).join(' ');
  const qqqPts = qqqSeries.map((v, i) => `${round(mapX(i), 1)},${round(mapY(v), 1)}`).join(' ');
  let linesSvg = '';
  if (dates.length > 1) {
    linesSvg += `<polyline points="${qqqPts}" fill="none" stroke="${COL_MARKET_QQQ}" stroke-width="2.2" stroke-dasharray="4,4"/>`;
    linesSvg += `<polyline points="${spyPts}" fill="none" stroke="${COL_MARKET_SPY}" stroke-width="2.6" stroke-dasharray="9,5"/>`;
  }

  let dotsSvg = '';
  const showDots = dates.length <= 25;
  if (showDots) {
    dates.forEach((_, i) => {
      const cx = round(mapX(i), 1);
      dotsSvg += `<circle cx="${cx}" cy="${round(mapY(qqqSeries[i]), 1)}" r="2.5" fill="${COL_MARKET_QQQ}"/>`;
      dotsSvg += `<circle cx="${cx}" cy="${round(mapY(spySeries[i]), 1)}" r="2.8" fill="${COL_MARKET_SPY}"/>`;
    });
  }

  let legendSvg = '';
  const pillInputs = [
    { label: 'S&P 500', val: spySeries[spySeries.length - 1] ?? 0, color: COL_MARKET_SPY, solid: false, rawY: mapY(spySeries[spySeries.length - 1] ?? 0) },
    { label: 'Nasdaq 100', val: qqqSeries[qqqSeries.length - 1] ?? 0, color: COL_MARKET_QQQ, solid: false, rawY: mapY(qqqSeries[qqqSeries.length - 1] ?? 0) }
  ];

  results.forEach((r, idx) => {
    const arr = seriesById[r.profile.id];
    const pts = arr.map((v, i) => `${round(mapX(i), 1)},${round(mapY(v), 1)}`).join(' ');
    if (dates.length > 1) linesSvg += `<polyline points="${pts}" fill="none" stroke="${r.profile.accentColor}" stroke-width="3.6" stroke-linejoin="round" stroke-linecap="round"/>`;
    if (showDots) {
      arr.forEach((v, i) => {
        dotsSvg += `<circle cx="${round(mapX(i), 1)}" cy="${round(mapY(v), 1)}" r="4.0" fill="${r.profile.accentColor}" stroke="#0b1017" stroke-width="1.2"/>`;
      });
    }
    const lx = 52 + idx * 175;
    legendSvg += `<line x1="${lx}" y1="150" x2="${lx + 24}" y2="150" stroke="${r.profile.accentColor}" stroke-width="3.6"/><text x="${lx + 30}" y="154" fill="${colText}" font-size="12" font-weight="700">${escXml(r.profile.plainLabel)}</text>`;
    const lastV = arr[arr.length - 1] ?? 0;
    pillInputs.push({ label: r.profile.plainLabel, val: lastV, color: r.profile.accentColor, solid: true, rawY: mapY(lastV) });
  });
  legendSvg += `<line x1="650" y1="150" x2="680" y2="150" stroke="${COL_MARKET_SPY}" stroke-width="2.6" stroke-dasharray="8,4"/><text x="688" y="154" fill="${COL_MARKET_SPY}" font-size="12" font-weight="700">S&amp;P 500 (Marché)</text>`;
  legendSvg += `<line x1="860" y1="150" x2="890" y2="150" stroke="${COL_MARKET_QQQ}" stroke-width="2.2" stroke-dasharray="4,4"/><text x="898" y="154" fill="${COL_MARKET_QQQ}" font-size="12" font-weight="700">Nasdaq 100 (Tech)</text>`;

  const resolvedPills = resolvePillPositions(pillInputs, cY + 11, cY + cH - 11, 26);
  const pillX = cX + cW + 14;
  let pillsSvg = '';
  for (const p of resolvedPills) {
    const py = round(p.y, 1);
    const fillAttr = p.solid ? `fill="${p.color}"` : `fill="#0f172a" stroke="${p.color}" stroke-width="1.6"`;
    const txtFill = p.solid ? '#0b1017' : p.color;
    pillsSvg += `
      <line x1="${cX + cW}" y1="${round(p.rawY, 1)}" x2="${pillX}" y2="${py}" stroke="${p.color}" stroke-width="1.2" stroke-opacity="0.7"/>
      <rect x="${pillX}" y="${py - 11}" width="154" height="22" rx="6" ${fillAttr}/>
      <text x="${pillX + 77}" y="${py + 4}" fill="${txtFill}" font-size="11.5" font-weight="700" text-anchor="middle">${escXml(p.label)} ${escXml(fmtPct(p.val))}</text>
    `;
  }

  const xTicksSvg = buildXAxisTicks(dates, mapX, cY + cH + 24);

  // Barres comparatives (3 Stratégies + S&P 500 + Nasdaq 100)
  function buildCompareBars(items, startX, startY, maxBarW = 215) {
    const maxAbs = Math.max(0.5, ...items.map(it => Math.abs(it.pct)));
    const midX = startX + 132 + maxBarW / 2;
    let out = `<line x1="${midX}" y1="${startY - 6}" x2="${midX}" y2="${startY + items.length * 36 - 8}" stroke="#64748b" stroke-width="1.2" stroke-dasharray="3,3"/>`;
    items.forEach((it, idx) => {
      const y = startY + idx * 36;
      const halfW = maxBarW / 2 - 4;
      const bw = Math.max(4, Math.round((Math.abs(it.pct) / maxAbs) * halfW));
      const bx = it.pct >= 0 ? midX : (midX - bw);
      const valCol = pnlCol(it.pct);
      out += `
        <circle cx="${startX + 8}" cy="${y + 10}" r="5.5" fill="${it.color}"/>
        <text x="${startX + 22}" y="${y + 14}" fill="${it.isMarket ? it.color : colText}" font-size="12.5" font-weight="700">${escXml(it.label)}</text>
        <rect x="${startX + 132}" y="${y + 3}" width="${maxBarW}" height="14" rx="4" fill="#0f172a"/>
        <rect x="${bx}" y="${y + 3}" width="${bw}" height="14" rx="3" fill="${it.color}"/>
        <text x="${startX + 358}" y="${y + 14}" fill="${valCol}" font-size="12.5" font-weight="700">${escXml(fmtPct(it.pct))}${it.sub ? ` (${escXml(it.sub)})` : ''}</text>
      `;
    });
    return out;
  }

  const dailyItems = [
    ...results.map(r => ({ label: r.profile.plainLabel, pct: r.dailyPnlPct, color: r.profile.accentColor, sub: fmtUsd(r.dailyPnlUsd, 0), isMarket: false })),
    { label: 'S&P 500', pct: spy.pct, color: COL_MARKET_SPY, sub: '', isMarket: true },
    { label: 'Nasdaq 100', pct: qqq.pct, color: COL_MARKET_QQQ, sub: '', isMarket: true }
  ];
  const mtdItems = [
    ...results.map(r => ({ label: r.profile.plainLabel, pct: r.mtdPnlPct, color: r.profile.accentColor, sub: fmtUsd(r.mtdPnlUsd, 0), isMarket: false })),
    { label: 'S&P 500', pct: spyMtdPct, color: COL_MARKET_SPY, sub: '', isMarket: true },
    { label: 'Nasdaq 100', pct: qqqMtdPct, color: COL_MARKET_QQQ, sub: '', isMarket: true }
  ];

  // Tableau Classement détaillé
  const ranked = [...results].sort((a, b) => (b.mtdPnlPct - a.mtdPnlPct) || (b.dailyPnlPct - a.dailyPnlPct));
  let rowsSvg = '';
  ranked.forEach((r, idx) => {
    const ry = 762 + idx * 45;
    const medal = idx === 0 ? '#1' : (idx === 1 ? '#2' : '#3');
    const alphaMtd = round(r.mtdPnlPct - spyMtdPct, 2);
    rowsSvg += `
      <rect x="46" y="${ry - 24}" width="1188" height="37" rx="8" fill="#0f172a"/>
      <text x="64" y="${ry - 1}" fill="${r.profile.accentColor}" font-size="14" font-weight="700">${medal}  ${escXml(r.profile.plainLabel)}</text>
      <text x="245" y="${ry - 1}" fill="${colText}" font-size="13.5" font-weight="700">$${escXml(fmtNum(r.equity, 0))}</text>
      <text x="375" y="${ry - 1}" fill="${pnlCol(r.dailyPnlPct)}" font-size="13.5" font-weight="700">${escXml(fmtPct(r.dailyPnlPct))}</text>
      <text x="485" y="${ry - 1}" fill="${pnlCol(r.alphaVsSpy)}" font-size="13" font-weight="700">${escXml(fmtPct(r.alphaVsSpy))}</text>
      <text x="605" y="${ry - 1}" fill="${pnlCol(r.mtdPnlPct)}" font-size="13.5" font-weight="700">${escXml(fmtPct(r.mtdPnlPct))} (${escXml(fmtUsd(r.mtdPnlUsd, 0))})</text>
      <text x="805" y="${ry - 1}" fill="${pnlCol(alphaMtd)}" font-size="13" font-weight="700">${escXml(fmtPct(alphaMtd))}</text>
      <text x="920" y="${ry - 1}" fill="${pnlCol(r.ytdPnlPct)}" font-size="13.5" font-weight="700">${escXml(fmtPct(r.ytdPnlPct))}</text>
      <text x="1025" y="${ry - 1}" fill="${colMuted}" font-size="12.5">${r.grossLeverage}x | Net ${r.netExpPct}% | ${r.longsCount}L/${r.shortsCount}S</text>
    `;
  });

  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
  <defs>
    <linearGradient id="bgG" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#090d14"/><stop offset="100%" stop-color="#111827"/></linearGradient>
  </defs>
  <style>text { font-family: "DejaVu Sans", sans-serif; }</style>
  <rect width="${W}" height="${H}" fill="url(#bgG)" rx="16"/>

  <rect x="30" y="24" width="1220" height="64" rx="12" fill="${colCard}" stroke="${colBorder}" stroke-width="1.2"/>
  <text x="52" y="54" fill="${colText}" font-size="21" font-weight="700">BENCHMARK COMPARATIF — 3 STRATÉGIES vs MARCHÉ (${escXml(sessionDate)})</text>
  <text x="52" y="77" fill="${colMuted}" font-size="12.5">S&amp;P 500 : Séance <tspan fill="${pnlCol(spy.pct)}" font-weight="700">${escXml(fmtPct(spy.pct))}</tspan> / MTD <tspan fill="${pnlCol(spyMtdPct)}" font-weight="700">${escXml(fmtPct(spyMtdPct))}</tspan>  •  Nasdaq 100 : Séance <tspan fill="${pnlCol(qqq.pct)}" font-weight="700">${escXml(fmtPct(qqq.pct))}</tspan> / MTD <tspan fill="${pnlCol(qqqMtdPct)}" font-weight="700">${escXml(fmtPct(qqqMtdPct))}</tspan></text>

  <!-- Panneau 1 : Courbes cumulées HD -->
  <rect x="30" y="102" width="1220" height="344" rx="12" fill="${colCard}" stroke="${colBorder}" stroke-width="1.2"/>
  <text x="52" y="130" fill="${colText}" font-size="15" font-weight="700">COURBES DE PERFORMANCE CUMULÉE (%) — LIGNES PLEINES = STRATÉGIES | POINTILLÉS = MARCHÉ</text>
  ${legendSvg}
  ${gridLines}
  <line x1="${cX}" y1="${round(zeroY, 1)}" x2="${cX + cW}" y2="${round(zeroY, 1)}" stroke="#64748b" stroke-width="1.6" stroke-dasharray="5,4"/>
  ${linesSvg}
  ${dotsSvg}
  ${pillsSvg}
  ${xTicksSvg}

  <!-- Panneau 2 : Comparatif Séance vs Marché -->
  <rect x="30" y="460" width="600" height="228" rx="12" fill="${colCard}" stroke="${colBorder}" stroke-width="1.2"/>
  <text x="52" y="489" fill="${colText}" font-size="14.5" font-weight="700">P&amp;L SÉANCE (%) — PORTEFEUILLES vs MARCHÉ</text>
  ${buildCompareBars(dailyItems, 52, 506)}

  <!-- Panneau 3 : Comparatif Mensuel MTD vs Marché -->
  <rect x="650" y="460" width="600" height="228" rx="12" fill="${colCard}" stroke="${colBorder}" stroke-width="1.2"/>
  <text x="672" y="489" fill="${colText}" font-size="14.5" font-weight="700">P&amp;L MENSUEL MTD (%) — PORTEFEUILLES vs MARCHÉ</text>
  ${buildCompareBars(mtdItems, 672, 506)}

  <!-- Panneau 4 : Tableau de classement & écarts -->
  <rect x="30" y="702" width="1220" height="200" rx="12" fill="${colCard}" stroke="${colBorder}" stroke-width="1.2"/>
  <text x="64" y="728" fill="${colMuted}" font-size="11.5" font-weight="700">CLASSEMENT</text>
  <text x="245" y="728" fill="${colMuted}" font-size="11.5" font-weight="700">VALEUR</text>
  <text x="375" y="728" fill="${colMuted}" font-size="11.5" font-weight="700">SÉANCE</text>
  <text x="485" y="728" fill="${colMuted}" font-size="11.5" font-weight="700">VS S&amp;P (J)</text>
  <text x="605" y="728" fill="${colMuted}" font-size="11.5" font-weight="700">MENSUEL (MTD)</text>
  <text x="805" y="728" fill="${colMuted}" font-size="11.5" font-weight="700">VS S&amp;P (M)</text>
  <text x="920" y="728" fill="${colMuted}" font-size="11.5" font-weight="700">ANNÉE (YTD)</text>
  <text x="1025" y="728" fill="${colMuted}" font-size="11.5" font-weight="700">EXPOSITION / LEVIER</text>
  ${rowsSvg}
</svg>`;
}

// ============================================================================
// 3. ANALYSES HUMAINES (SANS BOUILLIE IA — NOMS COMPLETS DES ENTREPRISES)
// ============================================================================
async function buildBenchmarkQualitativeAnalysis(results, { sessionDate, spy, qqq, spyMtdPct, qqqMtdPct }, quotaCtx) {
  const sortedDay = [...results].sort((a, b) => b.dailyPnlPct - a.dailyPnlPct);
  const bestDay = sortedDay[0], worstDay = sortedDay[sortedDay.length - 1];
  const spreadDay = round((bestDay?.dailyPnlPct || 0) - (worstDay?.dailyPnlPct || 0), 2);
  const sortedMtd = [...results].sort((a, b) => b.mtdPnlPct - a.mtdPnlPct);
  const bestMtd = sortedMtd[0];

  const deterministicText = [
    `Sur la séance, **${bestDay.profile.plainLabel}** prend la tête (${fmtPct(bestDay.dailyPnlPct)}, soit ${fmtPct(bestDay.alphaVsSpy)} face au S&P 500 à ${fmtPct(spy.pct)}), tandis que **${worstDay.profile.plainLabel}** ferme la marche (${fmtPct(worstDay.dailyPnlPct)}), créant un écart de ${fmtPct(spreadDay)} entre les stratégies.`,
    `En MTD, **${bestMtd.profile.plainLabel}** conserve l'avantage à ${fmtPct(bestMtd.mtdPnlPct)} (contre ${fmtPct(spyMtdPct)} pour le S&P 500 et ${fmtPct(qqqMtdPct)} pour le Nasdaq 100). ` +
      results.map(r => `${r.profile.plainLabel} affiche un levier de ${r.grossLeverage}x (${r.topWinners.slice(0, 2).map(w => companyName(w.sym)).join(' et ') || 'en attente'} en principaux moteurs)`).join(', ') + '.'
  ].join('\n\n');

  if (!resolveAiConfig().enabled) return deterministicText;

  const summaryData = results.map(r => ({
    strategie: r.profile.plainLabel,
    seance_pct: r.dailyPnlPct, seance_usd: r.dailyPnlUsd, ecart_sp500_jour: r.alphaVsSpy,
    mois_mtd_pct: r.mtdPnlPct, mois_mtd_usd: r.mtdPnlUsd, ecart_sp500_mois: round(r.mtdPnlPct - spyMtdPct, 2),
    annee_ytd_pct: r.ytdPnlPct, levier: r.grossLeverage, expo_nette_pct: r.netExpPct,
    longs: r.longsCount, shorts: r.shortsCount,
    long_pnl_usd: r.longPnlUsd, short_pnl_usd: r.shortPnlUsd,
    meilleur_secteur: r.bestSector ? `${r.bestSector.sec} (${fmtUsd(r.bestSector.pnl, 0)})` : 'aucun',
    pire_secteur: r.worstSector ? `${r.worstSector.sec} (${fmtUsd(r.worstSector.pnl, 0)})` : 'aucun',
    moteurs: r.topWinners.slice(0, 2).map(w => `${companyName(w.sym)} (${fmtUsd(w.valUsd, 0)})`),
    freins: r.topLosers.slice(0, 2).map(l => `${companyName(l.sym)} (${fmtUsd(l.valUsd, 0)})`)
  }));

  const stratList = results.map(r => r.profile.plainLabel).join(', ');
  const prompt = `Tu es un gérant de portefeuille rédigeant la note de clôture quotidienne destinée au comité d'investissement.
Écris un commentaire clair, posé, professionnel et naturel en français (2 courts paragraphes fluides, 750 caractères max).
Règles strictes :
- Aucune formule de salutation ni langage familier : c'est un rapport de gestion, pas une conversation amicale.
- Zéro style IA robotique : pas de titre, pas de liste à puces scolaire, pas de clichés.
- Cite uniquement les noms complets des entreprises (jamais les tickers seuls), utilise "S&P 500" / "Nasdaq 100", et tu peux utiliser MTD et YTD naturellement.
- Aucune virgule dans les montants en $ (ex : $1 250).
- Explique de manière concrète et chiffrée : (1) ce qui explique les écarts sur la séance et en MTD entre ${stratList} (100% Cash-Only sans levier ni Short), et (2) leur positionnement face au S&P 500 (séance ${fmtPct(spy.pct)}, MTD ${fmtPct(spyMtdPct)}) et au Nasdaq 100 (séance ${fmtPct(qqq.pct)}, MTD ${fmtPct(qqqMtdPct)}).

Données exactes du ${sessionDate} : ${JSON.stringify(summaryData)}`;

  const aiRes = await generateText({ prompt, temperature: 0.45, quotaCtx, tag: 'BENCHMARK', timeoutMs: 20000 });
  if (aiRes.ok && aiRes.text.length > 50) {
    console.log(`[BENCHMARK] Analyse humaine générée via ${aiRes.model}`);
    return smartTruncate(aiRes.text, 1005);
  }
  console.log('[BENCHMARK] Analyse en mode déterministe (fallback).');
  return deterministicText;
}

async function buildQualitativeAnalysis(ctx, quotaCtx) {
  const {
    profile, dailyPnlUsd, dailyPnlPct, spy, qqq, alphaVsSpy, alphaVsQqq,
    netExpPct, grossLeverage, longPnlUsd, shortPnlUsd,
    bestSector, worstSector, topWinners, topLosers, sessionOrdersCount, contribLabel, newsHighlights
  } = ctx;

  const wNames = topWinners.slice(0, 2).map(p => `${companyName(p.sym)} (${fmtUsd(p.valUsd, 0)})`).join(' et ');
  const lNames = topLosers.slice(0, 2).map(p => `${companyName(p.sym)} (${fmtUsd(p.valUsd, 0)})`).join(' et ');
  const verdictPhrase = alphaVsSpy >= 0.15
    ? `Séance solide pour ${profile.plainLabel}, qui devance le S&P 500 de ${fmtPct(alphaVsSpy)} avec un résultat de ${fmtUsd(dailyPnlUsd)} (${fmtPct(dailyPnlPct)}).`
    : (alphaVsSpy <= -0.15
      ? `Séance en retrait pour ${profile.plainLabel} (${fmtUsd(dailyPnlUsd)}, ${fmtPct(dailyPnlPct)}), soit ${fmtPct(alphaVsSpy)} derrière le S&P 500 (${fmtPct(spy.pct)}).`
      : `Séance dans le sillage du marché pour ${profile.plainLabel} à ${fmtPct(dailyPnlPct)}, proche du S&P 500 (${fmtPct(spy.pct)}).`);
  const detailPhrase = `Avec un levier de ${grossLeverage}x (exposition nette ${netExpPct}%), les achats pèsent ${fmtUsd(longPnlUsd, 0)}` +
    (Math.abs(shortPnlUsd) > 1 ? ` et les ventes à découvert ${fmtUsd(shortPnlUsd, 0)}` : '') +
    (wNames ? `. ${wNames} ont tiré le portefeuille` : '') +
    (lNames ? `, tandis que ${lNames} ont freiné la performance.` : '.');
  const deterministicText = `${verdictPhrase}\n\n${detailPhrase}`;

  if (!resolveAiConfig().enabled) return deterministicText;

  const prompt = `Tu es un gérant de portefeuille rédigeant le commentaire de clôture d'un rapport quotidien.
Écris 2 courts paragraphes fluides (700 caractères max au total) au ton professionnel, humain et direct expliquant pourquoi le portefeuille "${profile.plainLabel}" a surperformé ou sous-performé le marché aujourd'hui, et conclus par 1 phrase sobre sur le point d'attention pour la prochaine séance.
Règles strictes :
- Aucune salutation ni tournure familière : c'est un rapport écrit, pas une discussion informelle.
- Zéro style IA robotique : pas de titre, pas de liste à puces scolaire, pas de clichés.
- Cite uniquement les noms complets des entreprises (jamais les tickers seuls), dis "S&P 500" / "Nasdaq 100", et tu peux employer MTD et YTD naturellement.
- Aucune virgule dans les montants en $.

Données exactes :
- Résultat séance : ${fmtUsd(dailyPnlUsd)} (${fmtPct(dailyPnlPct)}) | S&P 500 : ${fmtPct(spy.pct)} | Nasdaq 100 : ${fmtPct(qqq.pct)} | Écart S&P 500 : ${fmtPct(alphaVsSpy)} | Écart Nasdaq : ${fmtPct(alphaVsQqq)}
- Exposition nette : ${netExpPct}% | Levier : ${grossLeverage}x / ${profile.maxGrossLeverage}x
- Poche Long (${contribLabel}) : ${fmtUsd(longPnlUsd)} | Poche Short : ${fmtUsd(shortPnlUsd)}
- Secteur porteur : ${bestSector ? `${bestSector.sec} (${fmtUsd(bestSector.pnl, 0)})` : 'aucun'} | Secteur en retrait : ${worstSector ? `${worstSector.sec} (${fmtUsd(worstSector.pnl, 0)})` : 'aucun'}
- Meilleures entreprises : ${topWinners.slice(0, 3).map(p => `${companyName(p.sym)} (${p.side === 'SHORT' ? 'Short' : 'Long'}) ${fmtUsd(p.valUsd, 0)} / ${fmtPct(p.valPct)}`).join(', ') || 'aucune'}
- Entreprises qui ont pesé : ${topLosers.slice(0, 3).map(p => `${companyName(p.sym)} (${p.side === 'SHORT' ? 'Short' : 'Long'}) ${fmtUsd(p.valUsd, 0)} / ${fmtPct(p.valPct)}`).join(', ') || 'aucune'}
- Activité : ${sessionOrdersCount} ordre(s) passé(s)
- Actualités du jour : ${newsHighlights || 'Aucune annonce majeure'}`;

  const aiRes = await generateText({ prompt, temperature: 0.45, quotaCtx, tag: profile.id, timeoutMs: 20000 });
  if (aiRes.ok && aiRes.text.length > 40) {
    console.log(`[${profile.id}] Analyse humaine générée via ${aiRes.model}`);
    return smartTruncate(aiRes.text, 1005);
  }
  console.log(`[${profile.id}] Analyse en mode déterministe (fallback).`);
  return deterministicText;
}

// ============================================================================
// 4. AUDIT D'UN PORTEFEUILLE & ENVOI DISCORD (ANSI GRAS VERT / ROUGE + NOMS COMPLETS)
// ============================================================================
async function auditPortfolio(profile, { sessionDate, spy, qqq, iwm, vixy, spyBarByDate, qqqBarByDate }, quotaCtx) {
  const headers = makeHeaders(profile.alpacaKey, profile.alpacaSecret);
  const [account, hist, positionsRaw, ordersRaw] = await Promise.all([
    fetchJson(`${ALPACA_TRADING_URL}/v2/account`, { headers }),
    fetchJson(`${ALPACA_TRADING_URL}/v2/account/portfolio/history?period=1A&timeframe=1D`, { headers }),
    fetchJson(`${ALPACA_TRADING_URL}/v2/positions`, { headers }),
    fetchJson(`${ALPACA_TRADING_URL}/v2/orders?status=filled&limit=200`, { headers })
  ]);

  const positions = Array.isArray(positionsRaw) ? positionsRaw : [];
  const orders = Array.isArray(ordersRaw) ? ordersRaw : [];
  const equity = Number(account.equity || account.portfolio_value || 100000);
  const lastEquity = Number(account.last_equity || equity);
  const cash = Number(account.cash || 0);
  const longMv = Math.abs(Number(account.long_market_value || 0));
  const shortMv = Math.abs(Number(account.short_market_value || 0));
  const grossLeverage = equity > 0 ? round((longMv + shortMv) / equity, 2) : 0;
  const netExpPct = equity > 0 ? round(((longMv - shortMv) / equity) * 100, 1) : 0;

  // Conversion des timestamps Alpaca en date US (America/New_York) :
  // Alpaca horodate la clôture 1D à 20h00 ET (= 01h00 UTC le lendemain -> sans ET, toute la courbe était décalée d'1 jour !)
  const fmtEtDate = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' });
  const histByDate = new Map();
  if (Array.isArray(hist.timestamp) && Array.isArray(hist.equity)) {
    for (let i = 0; i < hist.timestamp.length; i++) {
      const eq = Number(hist.equity[i]);
      if (!Number.isNaN(eq) && eq > 0) {
        const dtEt = fmtEtDate.format(new Date(hist.timestamp[i] * 1000));
        histByDate.set(dtEt, eq);
      }
    }
  }
  const histPts = Array.from(histByDate.entries())
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([date, eq]) => ({ date, equity: eq }));

  let dailyPnlUsd = round(equity - lastEquity, 2);
  let dailyPnlPct = lastEquity > 0 ? round((dailyPnlUsd / lastEquity) * 100, 2) : 0;
  if (Math.abs(dailyPnlUsd) < 0.01 && histPts.length >= 2) {
    let lastIdx = histPts.length - 1;
    if (lastIdx >= 2 && Math.abs(histPts[lastIdx].equity - histPts[lastIdx - 1].equity) < 0.01) lastIdx -= 1;
    const endEq = histPts[lastIdx].equity, prevEq = histPts[lastIdx - 1].equity;
    if (prevEq > 0) { dailyPnlUsd = round(endEq - prevEq, 2); dailyPnlPct = round(((endEq - prevEq) / prevEq) * 100, 2); }
  }

  const curMonthPrefix = sessionDate.slice(0, 7), curYearPrefix = sessionDate.slice(0, 4);
  const prevMonthPts = histPts.filter(p => p.date < `${curMonthPrefix}-01`);
  const prevYearPts = histPts.filter(p => p.date < `${curYearPrefix}-01-01`);
  const mtdBase = prevMonthPts.length > 0 ? prevMonthPts[prevMonthPts.length - 1].equity : 100000;
  const ytdBase = prevYearPts.length > 0 ? prevYearPts[prevYearPts.length - 1].equity : 100000;
  const mtdPnlUsd = round(equity - mtdBase, 2), mtdPnlPct = mtdBase > 0 ? round((mtdPnlUsd / mtdBase) * 100, 2) : 0;
  const ytdPnlUsd = round(equity - ytdBase, 2), ytdPnlPct = ytdBase > 0 ? round((ytdPnlUsd / ytdBase) * 100, 2) : 0;

  // Toujours aligner le point de la séance du jour (sessionDate) sur l'equity live réelle
  // et écarter les jours fériés / non ouvrés sans séance boursière US
  const fullPts = histPts.filter(p => p.date < sessionDate && spyBarByDate[p.date] > 0);
  fullPts.push({ date: sessionDate, equity });

  // Supprimer les jours inactifs plats à $100 000 avant le démarrage réel du compte (garder 1 seul point de départ base 0%)
  let firstActiveIdx = fullPts.findIndex(p => Math.abs(p.equity - 100000) > 1);
  if (firstActiveIdx < 0) firstActiveIdx = Math.max(0, fullPts.length - 2);
  const startIdx = Math.max(0, firstActiveIdx - 1);
  const recentHist = fullPts.slice(startIdx).slice(-30);

  const baseBotEq = recentHist.length > 0 ? recentHist[0].equity : 100000;
  const firstSpyPx = recentHist.map(p => spyBarByDate[p.date]).find(v => v > 0) || spy.px || 1;
  const firstQqqPx = recentHist.map(p => qqqBarByDate[p.date]).find(v => v > 0) || qqq.px || 1;
  let lastKnownSpy = firstSpyPx, lastKnownQqq = firstQqqPx;
  const chartSeries = recentHist.map((p, idx) => {
    const isToday = p.date === sessionDate;
    const spyPx = isToday ? (spy.px || spyBarByDate[p.date] || lastKnownSpy) : (spyBarByDate[p.date] || lastKnownSpy);
    const qqqPx = isToday ? (qqq.px || qqqBarByDate[p.date] || lastKnownQqq) : (qqqBarByDate[p.date] || lastKnownQqq);
    if (spyPx > 0) lastKnownSpy = spyPx;
    if (qqqPx > 0) lastKnownQqq = qqqPx;
    return {
      date: p.date,
      botPct: idx === 0 ? 0 : round(((p.equity - baseBotEq) / baseBotEq) * 100, 2),
      mtdPct: mtdBase > 0 ? round(((p.equity - mtdBase) / mtdBase) * 100, 2) : 0,
      spyPct: idx === 0 ? 0 : round(((lastKnownSpy - firstSpyPx) / firstSpyPx) * 100, 2),
      qqqPct: idx === 0 ? 0 : round(((lastKnownQqq - firstQqqPx) / firstQqqPx) * 100, 2)
    };
  });

  const alphaVsSpy = round(dailyPnlPct - spy.pct, 2), alphaVsQqq = round(dailyPnlPct - qqq.pct, 2);
  let verdictLabel = 'EN LIGNE AVEC LE MARCHÉ', verdictColor = '#38bdf8', embedColor = 3447003;
  if (alphaVsSpy >= 0.15) { verdictLabel = `BAT LE S&P 500 (${fmtPct(alphaVsSpy)})`; verdictColor = COL_GAIN; embedColor = 3066993; }
  else if (alphaVsSpy <= -0.15) { verdictLabel = `EN RETRAIT VS S&P 500 (${fmtPct(alphaVsSpy)})`; verdictColor = COL_LOSS; embedColor = 15158332; }

  // Top 10 ordres en NOMS COMPLETS (date filtrée en heure US America/New_York)
  const sessionOrders = orders
    .filter(o => {
      const ts = o.filled_at || o.updated_at || '';
      if (!ts) return false;
      try { return fmtEtDate.format(new Date(ts)) === sessionDate; } catch { return String(ts).slice(0, 10) === sessionDate; }
    })
    .map(o => {
      const qty = round(Number(o.filled_qty || o.qty || 0), 3), px = round(Number(o.filled_avg_price || 0), 2);
      return { ...o, _qty: qty, _px: px, _val: Math.round(qty * px) };
    })
    .sort((a, b) => b._val - a._val);

  let ordersText = '_Aucun ordre exécuté durant cette séance._';
  if (sessionOrders.length > 0) {
    ordersText = sessionOrders.slice(0, 10).map((o, idx) => {
      const intent = String(o.position_intent || o.side || '').toUpperCase();
      const tag = intent.includes('SHORT') ? '🟣 Short' : (intent.includes('COVER') ? '🔵 Rachat Short' : (o.side === 'buy' ? '🟢 Achat' : '🟠 Vente'));
      return `${idx + 1}. ${tag} **${companyName(o.symbol)}** — **$${fmtNum(o._val, 0)}** (${o._qty} @ $${fmtNum(o._px, 2)})`;
    }).join('\n');
    if (sessionOrders.length > 10) ordersText += `\n_... +${sessionOrders.length - 10} autre(s) ordre(s) plus petits_`;
  }

  // Top 10 clôtures en NOMS COMPLETS + ANSI GRAS VERT / GRAS ROUGE
  const posEntryMap = {}, openStatsBySym = {};
  for (const p of positions) if (p.symbol && Number(p.avg_entry_price) > 0) posEntryMap[p.symbol] = Number(p.avg_entry_price);
  for (const o of orders) {
    const intent = String(o.position_intent || '').toLowerCase();
    const isOpen = intent.includes('open') || (!intent && o.side === 'buy');
    if (!isOpen || !o.symbol) continue;
    const q = Number(o.filled_qty || o.qty || 0), px = Number(o.filled_avg_price || 0);
    if (q <= 0 || px <= 0) continue;
    if (!openStatsBySym[o.symbol]) openStatsBySym[o.symbol] = { qSum: 0, vSum: 0 };
    openStatsBySym[o.symbol].qSum += q; openStatsBySym[o.symbol].vSum += q * px;
  }

  const closingOrders = sessionOrders
    .filter(o => { const intent = String(o.position_intent || '').toLowerCase(); return intent.includes('close') || (!intent && o.side === 'sell'); })
    .map(o => {
      const intent = String(o.position_intent || '').toLowerCase();
      const isShortCover = intent.includes('buy_to_close') || (o.side === 'buy' && intent.includes('close'));
      const entryPx = posEntryMap[o.symbol] || (openStatsBySym[o.symbol]?.qSum > 0 ? openStatsBySym[o.symbol].vSum / openStatsBySym[o.symbol].qSum : 0);
      const pnlUsd = (entryPx > 0 && o._px > 0) ? round((isShortCover ? (entryPx - o._px) : (o._px - entryPx)) * o._qty, 2) : null;
      const pnlPct = (entryPx > 0 && o._px > 0) ? round(((isShortCover ? (entryPx - o._px) : (o._px - entryPx)) / entryPx) * 100, 2) : null;
      return { ...o, _isShortCover: isShortCover, _entryPx: round(entryPx, 2), _pnlUsd: pnlUsd, _pnlPct: pnlPct };
    })
    .sort((a, b) => Math.abs(b._pnlUsd ?? 0) - Math.abs(a._pnlUsd ?? 0) || (b._val - a._val));

  let closuresText = '_Aucune clôture exécutée durant cette séance._';
  if (closingOrders.length > 0) {
    const rows = closingOrders.slice(0, 10).map((o, idx) => {
      const tag = o._isShortCover ? 'Rachat' : 'Vente';
      const cName = clipName(companyName(o.symbol), 18);
      if (o._pnlUsd !== null) {
        const pnlStr = ansiPnl(o._pnlUsd, `${fmtUsd(o._pnlUsd)} (${fmtPct(o._pnlPct)})`);
        return `${idx + 1}. ${tag} ${ansiBold(cName)} : ${pnlStr}`;
      }
      return `${idx + 1}. ${tag} ${ansiBold(cName)} : $${fmtNum(o._val, 0)}`;
    });
    if (closingOrders.length > 10) rows.push(`... +${closingOrders.length - 10} autre(s) clôture(s)`);
    closuresText = '```ansi\n' + rows.join('\n').slice(0, 990) + '\n```';
  }

  const activePos = positions.filter(p => Math.abs(Number(p.market_value || 0)) >= 100);
  const hasIntraday = activePos.some(p => Math.abs(Number(p.unrealized_intraday_pl || 0)) > 0.01);
  const mappedPos = activePos.map(p => ({
    sym: p.symbol, side: String(p.side || '').toUpperCase(), secteur: SECTORS[p.symbol] || 'Autre',
    valUsd: round(Number(hasIntraday ? p.unrealized_intraday_pl : p.unrealized_pl) || 0, 2),
    valPct: round((Number(hasIntraday ? p.unrealized_intraday_plpc : p.unrealized_plpc) || 0) * 100, 2)
  }));
  const topWinners = mappedPos.filter(p => p.valUsd >= 0).sort((a, b) => b.valUsd - a.valUsd).slice(0, 5);
  const topLosers = mappedPos.filter(p => p.valUsd < 0).sort((a, b) => a.valUsd - b.valUsd).slice(0, 5);
  const contribLabel = hasIntraday ? 'P&L Séance (intraday)' : 'P&L Latent Total';
  const longsCount = activePos.filter(p => p.side === 'long').length;
  const shortsCount = activePos.filter(p => p.side === 'short').length;

  const longPnlUsd = round(mappedPos.filter(p => p.side === 'LONG').reduce((a, b) => a + b.valUsd, 0), 2);
  const shortPnlUsd = round(mappedPos.filter(p => p.side === 'SHORT').reduce((a, b) => a + b.valUsd, 0), 2);
  const secPnlMap = {};
  for (const p of mappedPos) secPnlMap[p.secteur] = round((secPnlMap[p.secteur] || 0) + p.valUsd, 2);
  const secSorted = Object.entries(secPnlMap).map(([sec, pnl]) => ({ sec, pnl })).sort((a, b) => b.pnl - a.pnl);

  const moverSyms = [...topWinners.slice(0, 3), ...topLosers.slice(0, 3)].map(p => p.sym);
  const moverNews = moverSyms.length > 0 ? await fetchAlpacaNewsMap(moverSyms, headers, { hoursBack: 28, maxPerSymbol: 1, limit: 25 }) : {};
  const newsHighlights = Object.entries(moverNews).map(([s, arr]) => `${companyName(s)}: ${arr[0]?.headline || ''}`).join(' | ').slice(0, 480);

  const qualitativeText = await buildQualitativeAnalysis({
    profile, dailyPnlUsd, dailyPnlPct, spy, qqq, alphaVsSpy, alphaVsQqq,
    netExpPct, grossLeverage, longPnlUsd, shortPnlUsd,
    bestSector: secSorted[0] || null, worstSector: secSorted[secSorted.length - 1] || null,
    topWinners, topLosers, sessionOrdersCount: sessionOrders.length, contribLabel, newsHighlights
  }, quotaCtx);

  const svg = buildDashboardSvg({
    profile, sessionDate, equity, cash, longMv, shortMv, grossLeverage, netExpPct,
    dailyPnlUsd, dailyPnlPct, mtdPnlUsd, mtdPnlPct, ytdPnlUsd, ytdPnlPct,
    spy, qqq, iwm, vixy, alphaVsSpy, alphaVsQqq, verdictLabel, verdictColor,
    chartSeries, topWinners, topLosers, contribLabel, longsCount, shortsCount,
    ordersCount: sessionOrders.length
  });
  const pngBuffer = renderSvgToPng(svg, 1280);

  // Résumé KPI en bloc ANSI natif Discord (GRAS VERT / GRAS ROUGE, termes MTD / YTD)
  const kpiAnsi = '```ansi\n' +
    `Séance : ${ansiPnl(dailyPnlUsd, `${fmtUsd(dailyPnlUsd)} (${fmtPct(dailyPnlPct)})`)}   |   vs S&P 500 : ${ansiPnl(alphaVsSpy, fmtPct(alphaVsSpy))}\n` +
    `MTD    : ${ansiPnl(mtdPnlUsd, `${fmtUsd(mtdPnlUsd)} (${fmtPct(mtdPnlPct)})`)}   |   YTD        : ${ansiPnl(ytdPnlUsd, `${fmtUsd(ytdPnlUsd)} (${fmtPct(ytdPnlPct)})`)}\n` +
    '```';

  // Suivi qualité d'exécution des ordres Limit (taux de remplissage & écart moyen vs limite)
  const recentAllOrders = await fetchJson(`${ALPACA_TRADING_URL}/v2/orders?status=all&limit=60`, { headers }).catch(() => []);
  const limitOrders7d = (Array.isArray(recentAllOrders) ? recentAllOrders : []).filter(o => String(o.type || '') === 'limit');
  const limitFilled = limitOrders7d.filter(o => String(o.status || '') === 'filled');
  const limitFillRatePct = limitOrders7d.length > 0 ? round((limitFilled.length / limitOrders7d.length) * 100, 1) : null;
  const avgSlipVsLimitBps = limitFilled.length > 0
    ? round(limitFilled.reduce((acc, o) => {
        const lp = Number(o.limit_price || 0), fp = Number(o.filled_avg_price || 0);
        return lp > 0 && fp > 0 ? acc + ((fp - lp) / lp) * 10000 : acc;
      }, 0) / limitFilled.length, 1)
    : null;
  const execQualityNote = limitFillRatePct !== null
    ? ` • Ordres Limit: ${limitFilled.length}/${limitOrders7d.length} (${limitFillRatePct}%, ${avgSlipVsLimitBps >= 0 ? '+' : ''}${avgSlipVsLimitBps} bps/lim)`
    : '';

  const payload = {
    username: `Bilan Séance — ${profile.shortLabel}`,
    embeds: [{
      title: `📊 [${profile.shortLabel}] Bilan de séance US — ${sessionDate}`,
      description: kpiAnsi,
      color: embedColor,
      image: { url: 'attachment://dashboard.png' },
      fields: [
        { name: '💬 Le point du gérant', value: smartTruncate(qualitativeText, 1010), inline: false },
        { name: `⚡ Top 10 ordres à plus fort impact (${Math.min(10, sessionOrders.length)} / ${sessionOrders.length})`, value: smartTruncate(ordersText, 1010), inline: false },
        { name: `💰 Top 10 clôtures par impact P&L (${Math.min(10, closingOrders.length)} / ${closingOrders.length})`, value: closuresText.slice(0, 1020), inline: false }
      ],
      footer: { text: `${profile.label} • Cloud Run v7.0${execQualityNote}` },
      timestamp: new Date().toISOString()
    }]
  };

  const form = new FormData();
  form.append('payload_json', JSON.stringify(payload));
  form.append('files[0]', new Blob([pngBuffer], { type: 'image/png' }), 'dashboard.png');
  const res = await fetch(profile.discordWebhook, { method: 'POST', body: form });
  if (!res.ok) throw new Error(`Discord HTTP ${res.status}: ${(await res.text().catch(() => '')).slice(0, 200)}`);

  console.log(`[${profile.id}] Dashboard envoyé (${pngBuffer.length} octets) : Séance=${fmtPct(dailyPnlPct)}, MTD=${fmtPct(mtdPnlPct)}, YTD=${fmtPct(ytdPnlPct)}, Alpha=${fmtPct(alphaVsSpy)}.`);
  console.log(`[${profile.id}] Courbe (${chartSeries.length} pts) : ` + chartSeries.map(p => `${p.date}(bot=${fmtPct(p.botPct)},spy=${fmtPct(p.spyPct)},qqq=${fmtPct(p.qqqPct)})`).join(' | '));
  return {
    profile, equity, dailyPnlUsd, dailyPnlPct, mtdPnlUsd, mtdPnlPct, ytdPnlPct, alphaVsSpy,
    grossLeverage, netExpPct, longsCount, shortsCount, longPnlUsd, shortPnlUsd,
    bestSector: secSorted[0] || null, worstSector: secSorted[secSorted.length - 1] || null,
    topWinners, topLosers, chartSeries
  };
}

async function main() {
  const yearStart = `${new Date().getUTCFullYear() - 1}-12-20`;
  const dataHeaders = makeHeaders(ACTIVE_PORTFOLIOS[0].alpacaKey, ACTIVE_PORTFOLIOS[0].alpacaSecret);
  const todayPT = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Los_Angeles' }).format(new Date());

  const endSipIso = new Date(Date.now() - 20 * 60 * 1000).toISOString();
  const [snaps, benchBarsResp, gcpToken] = await Promise.all([
    fetchJson(`${ALPACA_DATA_URL}/v2/stocks/snapshots?symbols=SPY,QQQ,IWM,VIXY&feed=iex`, { headers: dataHeaders }),
    fetchJson(`${ALPACA_DATA_URL}/v2/stocks/bars?symbols=SPY,QQQ&timeframe=1Day&start=${yearStart}&end=${encodeURIComponent(endSipIso)}&limit=600&feed=sip&adjustment=split&sort=asc`, { headers: dataHeaders })
      .catch(() => fetchJson(`${ALPACA_DATA_URL}/v2/stocks/bars?symbols=SPY,QQQ&timeframe=1Day&start=${yearStart}&limit=600&feed=iex&adjustment=split&sort=asc`, { headers: dataHeaders })),
    getGcpMetadataToken()
  ]);

  // Renouvellement mensuel automatique des 72 actions (1er jour ouvré du mois ou REFRESH_UNIVERSE=1)
  const heldAcrossBots = [];
  for (const p of ACTIVE_PORTFOLIOS) {
    try {
      const pos = await fetchJson(`${ALPACA_TRADING_URL}/v2/positions`, { headers: makeHeaders(p.alpacaKey, p.alpacaSecret) });
      for (const x of (Array.isArray(pos) ? pos : [])) {
        if (x?.symbol) heldAcrossBots.push(String(x.symbol).toUpperCase());
      }
    } catch { /* non bloquant */ }
  }
  const uniRes = await refreshMonthlyUniverseIfNeeded({
    alpacaHeaders: dataHeaders,
    heldSymbols: heldAcrossBots,
    gcpToken,
    force: REFRESH_UNIVERSE
  });
  const allUniverse = (Array.isArray(uniRes?.state?.symbols) && uniRes.state.symbols.length >= 60)
    ? uniRes.state.symbols
    : Object.keys(SECTORS).filter(s => s !== 'SPY' && s !== 'QQQ');
  if (uniRes.refreshed) {
    const added = uniRes.state?.diff?.added || [];
    const removed = uniRes.state?.diff?.removed || [];
    console.log(`[UNIVERS MENSUEL] Reconstitution ${uniRes.state.month} : ${allUniverse.length} actions (+${added.length} entrées: ${added.join(',') || 'aucune'} | -${removed.length} sorties: ${removed.join(',') || 'aucune'}).`);
    if (BENCHMARK_WEBHOOK && !REFRESH_ONLY && (added.length > 0 || removed.length > 0)) {
      await fetch(BENCHMARK_WEBHOOK, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          username: 'Univers Dynamique 72 US',
          embeds: [{
            title: `🔄 Mise à jour mensuelle de l'univers (${uniRes.state.month}) — 72 actions US`,
            description: `Reconstitution automatique par liquidité (ADV20 ≥ $150M/j, Prix ≥ $15, quotas sectoriels, positions détenues protégées).`,
            color: 3447003,
            fields: [
              { name: `🟢 Entrées (${added.length})`, value: added.length ? added.map(s => `${companyName(s)} (${s})`).join(', ') : 'Aucune', inline: false },
              { name: `🔴 Sorties (${removed.length})`, value: removed.length ? removed.map(s => `${companyName(s)} (${s})`).join(', ') : 'Aucune', inline: false }
            ],
            footer: { text: 'ML4T Define Universe • Cloud Run v6.5' },
            timestamp: new Date().toISOString()
          }]
        })
      }).catch(() => {});
    }
  }

  // Maintenance automatique des caches comptables SEC EDGAR (hebdo) & Earnings Finnhub (quotidien)
  await Promise.all([
    refreshSecFundamentalsCache(allUniverse, gcpToken, { force: REFRESH_FUNDAMENTALS || uniRes.refreshed }),
    refreshFinnhubCache(allUniverse, gcpToken, { force: REFRESH_FUNDAMENTALS || uniRes.refreshed })
  ]);
  if (REFRESH_ONLY) {
    console.log('Mode REFRESH_ONLY terminé (caches SEC EDGAR & Finnhub rafraîchis sans envoi Discord).');
    return;
  }

  function benchPct(sym) {
    const s = snaps[sym];
    if (!s) return { pct: 0, px: 0, date: '' };
    const px = Number(s.dailyBar?.c || s.latestTrade?.p || 0);
    const prev = Number(s.prevDailyBar?.c || 0);
    return { pct: prev > 0 ? round(((px - prev) / prev) * 100, 2) : 0, px: round(px, 2), date: String(s.dailyBar?.t || '').slice(0, 10) };
  }

  const spy = benchPct('SPY'), qqq = benchPct('QQQ'), iwm = benchPct('IWM'), vixy = benchPct('VIXY');
  const sessionDate = spy.date || new Date().toISOString().slice(0, 10);
  const todayET = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' }).format(new Date());

  if (!FORCE_RUN && spy.date && spy.date !== todayET) {
    console.log(`Jour férié US détecté (dernière séance=${spy.date}, todayET=${todayET}). Audit ignoré.`);
    return;
  }

  const spyBarByDate = {}, qqqBarByDate = {};
  const spyBarsArr = benchBarsResp?.bars?.SPY || [];
  const qqqBarsArr = benchBarsResp?.bars?.QQQ || [];
  for (const b of spyBarsArr) spyBarByDate[String(b.t || '').slice(0, 10)] = Number(b.c);
  for (const b of qqqBarsArr) qqqBarByDate[String(b.t || '').slice(0, 10)] = Number(b.c);

  const curMonthStart = `${sessionDate.slice(0, 7)}-01`;
  const spyPrevMonthBars = spyBarsArr.filter(b => String(b.t || '').slice(0, 10) < curMonthStart);
  const spyMtdBasePx = spyPrevMonthBars.length > 0 ? Number(spyPrevMonthBars[spyPrevMonthBars.length - 1].c) : (spyBarsArr[0]?.c || spy.px || 1);
  const spyMtdPct = spyMtdBasePx > 0 ? round((((spy.px || spyMtdBasePx) - spyMtdBasePx) / spyMtdBasePx) * 100, 2) : 0;

  const qqqPrevMonthBars = qqqBarsArr.filter(b => String(b.t || '').slice(0, 10) < curMonthStart);
  const qqqMtdBasePx = qqqPrevMonthBars.length > 0 ? Number(qqqPrevMonthBars[qqqPrevMonthBars.length - 1].c) : (qqqBarsArr[0]?.c || qqq.px || 1);
  const qqqMtdPct = qqqMtdBasePx > 0 ? round((((qqq.px || qqqMtdBasePx) - qqqMtdBasePx) / qqqMtdBasePx) * 100, 2) : 0;

  const quotaCtx = { todayPT, token: gcpToken, state: await loadQuotaState(todayPT, gcpToken), dirty: false };
  const results = [];

  for (const profile of ACTIVE_PORTFOLIOS) {
    try {
      const r = await auditPortfolio(profile, { sessionDate, spy, qqq, iwm, vixy, spyBarByDate, qqqBarByDate }, quotaCtx);
      results.push(r);
    } catch (e) {
      console.error(`[${profile.id}] ERREUR AUDIT:`, e.message || e);
    }
  }

  // Dashboard comparatif si >= 2 stratégies actives
  if (results.length >= 2 && BENCHMARK_WEBHOOK) {
    const compSvg = buildComparativeSvg(results, sessionDate, spy, qqq, spyMtdPct, qqqMtdPct, spyBarByDate, qqqBarByDate);
    const compPng = renderSvgToPng(compSvg, 1280);
    const benchmarkAnalysis = await buildBenchmarkQualitativeAnalysis(results, { sessionDate, spy, qqq, spyMtdPct, qqqMtdPct }, quotaCtx);
    const ranked = [...results].sort((a, b) => (b.mtdPnlPct - a.mtdPnlPct) || (b.dailyPnlPct - a.dailyPnlPct));

    const marketAnsi = '```ansi\n' +
      `S&P 500    : Séance ${ansiPnl(spy.pct, fmtPct(spy.pct))}   |   MTD ${ansiPnl(spyMtdPct, fmtPct(spyMtdPct))}\n` +
      `Nasdaq 100 : Séance ${ansiPnl(qqq.pct, fmtPct(qqq.pct))}   |   MTD ${ansiPnl(qqqMtdPct, fmtPct(qqqMtdPct))}\n` +
      '```';

    const rankAnsi = '```ansi\n' + ranked.map((r, idx) => {
      const alphaM = round(r.mtdPnlPct - spyMtdPct, 2);
      const nameCol = r.profile.plainLabel.padEnd(10, ' ');
      return `#${idx + 1} ${ansiBold(nameCol)} | Séance ${ansiPnl(r.dailyPnlPct, `${fmtPct(r.dailyPnlPct)} (${fmtUsd(r.dailyPnlUsd, 0)})`)} [vs S&P ${ansiPnl(r.alphaVsSpy, fmtPct(r.alphaVsSpy))}]\n` +
        `              | MTD ${ansiPnl(r.mtdPnlPct, fmtPct(r.mtdPnlPct))} [vs S&P ${ansiPnl(alphaM, fmtPct(alphaM))}]  •  YTD ${ansiPnl(r.ytdPnlPct, fmtPct(r.ytdPnlPct))}  •  Levier ${r.grossLeverage}x`;
    }).join('\n') + '\n```';

    const form = new FormData();
    form.append('payload_json', JSON.stringify({
      username: 'PetitGateauTrading — Benchmark',
      embeds: [{
        title: `🏆 Comparatif des ${results.length} Stratégies face au Marché — ${sessionDate}`,
        description: marketAnsi,
        color: 15844367,
        image: { url: 'attachment://benchmark.png' },
        fields: [
          { name: '📊 Classement & écarts face au S&P 500', value: rankAnsi.slice(0, 1020), inline: false },
          { name: '💬 Analyse comparative', value: smartTruncate(benchmarkAnalysis, 1010), inline: false }
        ],
        footer: { text: `PetitGateauTrading (${results.length} Stratégies 100% Cash-Only) • Google Cloud Run` },
        timestamp: new Date().toISOString()
      }]
    }));
    form.append('files[0]', new Blob([compPng], { type: 'image/png' }), 'benchmark.png');
    const res = await fetch(BENCHMARK_WEBHOOK, { method: 'POST', body: form });
    if (!res.ok) console.warn(`Benchmark Discord HTTP ${res.status}`);
    else console.log(`Dashboard comparatif envoyé (${compPng.length} octets) pour ${results.length} stratégies.`);
  }

  // Envoi opt-in vers le classement partagé entre amis (pourcentages uniquement, 0 $ ni clé)
  const benchmarkCurve = buildBenchmarkCurve(spyBarsArr, qqqBarsArr, { sessionDate, spy, qqq, spyMtdPct, qqqMtdPct });
  await submitToSharedLeaderboard(results, { sessionDate, spy, qqq, spyMtdPct, qqqMtdPct, benchmarkCurve, gcpToken });

  if (quotaCtx.dirty) await saveQuotaState(quotaCtx.state, quotaCtx.token);
}

export function buildBenchmarkCurve(spyBarsArr = [], qqqBarsArr = [], {
  sessionDate = '',
  spy = {},
  qqq = {},
  spyMtdPct = 0,
  qqqMtdPct = 0
} = {}) {
  const toSortedMap = (arr) => {
    const map = new Map();
    for (const b of (Array.isArray(arr) ? arr : [])) {
      const d = String(b?.t || '').slice(0, 10);
      const c = Number(b?.c);
      if (/^\d{4}-\d{2}-\d{2}$/.test(d) && Number.isFinite(c) && c > 0) map.set(d, c);
    }
    return [...map.entries()].sort((a, b) => a[0].localeCompare(b[0]));
  };

  const computeStats = (sortedEntries) => {
    const stats = new Map();
    for (let i = 0; i < sortedEntries.length; i++) {
      const [d, close] = sortedEntries[i];
      const monthStart = `${d.slice(0, 7)}-01`;
      let baseClose = null;
      for (let j = i - 1; j >= 0; j--) {
        if (sortedEntries[j][0] < monthStart) {
          baseClose = sortedEntries[j][1];
          break;
        }
      }
      if (!(baseClose > 0)) {
        const firstInMonth = sortedEntries.find(([dt]) => dt.slice(0, 7) === d.slice(0, 7));
        baseClose = firstInMonth ? firstInMonth[1] : close;
      }
      const prevClose = i > 0 ? sortedEntries[i - 1][1] : 0;
      stats.set(d, {
        mtdPct: baseClose > 0 ? round(((close - baseClose) / baseClose) * 100, 2) : 0,
        dayPct: prevClose > 0 ? round(((close - prevClose) / prevClose) * 100, 2) : 0
      });
    }
    return stats;
  };

  const spySorted = toSortedMap(spyBarsArr);
  const qqqSorted = toSortedMap(qqqBarsArr);
  const spyStats = computeStats(spySorted);
  const qqqStats = computeStats(qqqSorted);

  const dateSet = new Set([...spyStats.keys(), ...qqqStats.keys()]);
  if (sessionDate) dateSet.add(sessionDate);
  const dates = [...dateSet]
    .filter(d => !sessionDate || d <= sessionDate)
    .sort()
    .slice(-45);

  return dates.map(d => {
    const isSession = Boolean(sessionDate && d === sessionDate);
    const s = spyStats.get(d);
    const q = qqqStats.get(d);
    return {
      date: d,
      spyDayPct: isSession ? round(spy?.pct ?? s?.dayPct ?? 0, 2) : round(s?.dayPct ?? 0, 2),
      spyMtdPct: isSession ? round(spyMtdPct ?? s?.mtdPct ?? 0, 2) : round(s?.mtdPct ?? 0, 2),
      qqqDayPct: isSession ? round(qqq?.pct ?? q?.dayPct ?? 0, 2) : round(q?.dayPct ?? 0, 2),
      qqqMtdPct: isSession ? round(qqqMtdPct ?? q?.mtdPct ?? 0, 2) : round(q?.mtdPct ?? 0, 2)
    };
  });
}

export function buildLeaderboardPayload(result, {
  sessionDate,
  spy = {},
  qqq = {},
  spyMtdPct = 0,
  qqqMtdPct = 0,
  benchmarkCurve = [],
  killSwitchLevel = 'GREEN',
  tradingUrl = ALPACA_TRADING_URL,
  displayName = '',
  botName = ''
} = {}) {
  const series = Array.isArray(result?.chartSeries) ? result.chartSeries : [];
  let peak = 100;
  let maxDdPct = 0;
  const curve = [];
  for (const pt of series) {
    const ddPct = Number.isFinite(Number(pt?.botPct)) ? Number(pt.botPct) : Number(pt?.pct);
    if (Number.isFinite(ddPct)) {
      const eqIdx = 100 * (1 + ddPct / 100);
      if (eqIdx > peak) peak = eqIdx;
      const dd = peak > 0 ? ((eqIdx - peak) / peak) * 100 : 0;
      if (dd < maxDdPct) maxDdPct = dd;
    }
    const curvePct = Number.isFinite(Number(pt?.mtdPct)) ? Number(pt.mtdPct) : Number(pt?.botPct);
    if (pt?.date && Number.isFinite(curvePct)) {
      curve.push({ date: String(pt.date), pct: round(curvePct, 2) });
    }
  }

  return {
    date: String(sessionDate || new Date().toISOString().slice(0, 10)),
    displayName: String(displayName || USER_STRATEGY?.meta?.author || result?.profile?.plainLabel || 'Participant').slice(0, 24),
    botName: String(botName || result?.profile?.plainLabel || USER_STRATEGY?.meta?.name || 'Mon Bot').slice(0, 28),
    accentColor: result?.profile?.accentColor || '#38bdf8',
    mode: String(tradingUrl || '').includes('paper-api') ? 'PAPER' : 'LIVE',
    killSwitch: ['GREEN', 'YELLOW', 'HALT'].includes(String(killSwitchLevel || '').toUpperCase())
      ? String(killSwitchLevel).toUpperCase()
      : 'GREEN',
    dayPct: round(result?.dailyPnlPct || 0, 2),
    mtdPct: round(result?.mtdPnlPct || 0, 2),
    ytdPct: round(result?.ytdPnlPct || 0, 2),
    maxDdPct: round(maxDdPct, 2),
    spyDayPct: round(spy?.pct || 0, 2),
    spyMtdPct: round(spyMtdPct || 0, 2),
    qqqDayPct: round(qqq?.pct || 0, 2),
    qqqMtdPct: round(qqqMtdPct || 0, 2),
    curve: curve.slice(-45),
    benchmarkCurve: Array.isArray(benchmarkCurve) ? benchmarkCurve.slice(-45) : []
  };
}

async function loadKillSwitchLevelForLeaderboard(portfolioId, gcpToken) {
  if (!gcpToken || !STATE_GCS_BUCKET) return 'GREEN';
  try {
    const url = `https://storage.googleapis.com/storage/v1/b/${encodeURIComponent(STATE_GCS_BUCKET)}/o/${encodeURIComponent('state/kill_switch.json')}?alt=media`;
    const res = await fetch(url, { headers: { Authorization: `Bearer ${gcpToken}` }, signal: AbortSignal.timeout(3500) });
    if (!res.ok) return 'GREEN';
    const data = await res.json();
    const p = data?.portfolios?.[portfolioId];
    if (p?.latched) return 'HALT';
    return String(p?.lastLevel || 'GREEN').toUpperCase();
  } catch {
    return 'GREEN';
  }
}

async function submitToSharedLeaderboard(results, { sessionDate, spy, qqq, spyMtdPct, qqqMtdPct, benchmarkCurve = [], gcpToken }) {
  if (!LEADERBOARD_URL || !LEADERBOARD_TOKEN || !Array.isArray(results) || results.length === 0) return;
  const target = (LEADERBOARD_PORTFOLIO_ID && results.find(r => r.profile?.id === LEADERBOARD_PORTFOLIO_ID)) || results[0];
  if (!target) return;
  try {
    const ksLevel = await loadKillSwitchLevelForLeaderboard(target.profile?.id || 'MAIN', gcpToken);
    const payload = buildLeaderboardPayload(target, {
      sessionDate,
      spy,
      qqq,
      spyMtdPct,
      qqqMtdPct,
      benchmarkCurve,
      killSwitchLevel: ksLevel,
      tradingUrl: ALPACA_TRADING_URL,
      displayName: LEADERBOARD_NAME,
      botName: target.profile?.plainLabel || USER_STRATEGY?.meta?.name
    });
    const res = await fetch(`${LEADERBOARD_URL}/submit`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${LEADERBOARD_TOKEN}`
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(10000)
    });
    if (!res.ok) {
      const txt = await res.text().catch(() => '');
      console.warn(`[LEADERBOARD] Envoi refusé HTTP ${res.status}: ${txt.slice(0, 160)}`);
    } else {
      console.log(`[LEADERBOARD] Score % envoyé (${payload.displayName} : Jour=${fmtPct(payload.dayPct)}, MTD=${fmtPct(payload.mtdPct)}, MaxDD=${fmtPct(payload.maxDdPct)}).`);
    }
  } catch (e) {
    console.warn(`[LEADERBOARD] Envoi non bloquant échoué : ${e?.message || e}`);
  }
}

if (IS_MAIN_AUDIT) {
  main().catch(err => {
    console.error('ERREUR AUDIT DASHBOARD:', err);
    process.exit(1);
  });
}
