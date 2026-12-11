// ============================================================================
// CLASSEMENT PARTAGÉ DISCORD (OPTION 1 — PUSH OPT-IN EN POURCENTAGES)
// Service Google Cloud Run (Node.js 22+ + @resvg/resvg-js, 0 €/mois)
//
// Confidentialité stricte :
//   - Aucune clé Alpaca n'est jamais partagée ni stockée ici.
//   - Aucun montant en dollars ($), aucune position, aucun code de stratégie.
//   - Chaque participant pousse uniquement ses pourcentages (Jour, MTD, YTD, MaxDD)
//     via son propre job `audit.mjs` à 22h15 (Paris), authentifié par son jeton.
//   - À 22h25 (Paris), Cloud Scheduler appelle POST /publish pour générer
//     le podium + graphique PNG comparatif (Base %) et poster sur Discord.
// ============================================================================

import crypto from 'node:crypto';
import http from 'node:http';
import { Resvg } from '@resvg/resvg-js';
import { ansiPnl, ansiBold } from './company_names.mjs';

const PORT = Number(process.env.PORT || 8080);
const STATE_GCS_BUCKET = process.env.STATE_GCS_BUCKET || '';
const LEADERBOARD_STATE_OBJECT = process.env.LEADERBOARD_STATE_OBJECT || 'state/leaderboard_state.json';
const LEADERBOARD_DISCORD_WEBHOOK = process.env.LEADERBOARD_DISCORD_WEBHOOK || process.env.DISCORD_WEBHOOK_BENCHMARK || '';
const LEADERBOARD_TOKENS_RAW = process.env.LEADERBOARD_TOKENS || '';
const LEADERBOARD_GROUP_TOKEN = (process.env.LEADERBOARD_GROUP_TOKEN || '').trim();
const LEADERBOARD_PUBLISH_SECRET = process.env.LEADERBOARD_PUBLISH_SECRET || '';
const LEADERBOARD_TITLE = process.env.LEADERBOARD_TITLE || 'Classement Partagé PetitGateauTrading';

const IS_MAIN_LEADERBOARD = Boolean(process.argv[1] && /(?:^|[\\/])leaderboard\.mjs$/.test(process.argv[1]));

const PALETTE = [
  '#38bdf8', '#fb7185', '#34d399', '#a78bfa', '#fb923c',
  '#2dd4bf', '#f472b6', '#60a5fa', '#a3e635', '#e879f9'
];
const COL_MARKET_SPY = '#f8fafc';
const COL_MARKET_QQQ = '#facc15';
const COL_GAIN = '#4ade80';
const COL_LOSS = '#f87171';

const round = (v, d = 2) => Number((Number(v) || 0).toFixed(d));
const clamp = (v, min, max, fb = 0) => {
  const n = Number(v);
  if (!Number.isFinite(n)) return fb;
  return Math.min(max, Math.max(min, n));
};
const fmtPct = (v) => (Number(v) >= 0 ? '+' : '') + round(v, 2) + '%';
const fmtDateFr = (iso) => {
  const m = String(iso || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
  return m ? `${m[3]}/${m[2]}` : String(iso || '').slice(5);
};
const escXml = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const clip = (s, max = 18) => (String(s || '').length > max ? String(s).slice(0, max - 1) + '…' : String(s || ''));

function timingSafeEqualStr(a, b) {
  const ba = Buffer.from(String(a || ''), 'utf8');
  const bb = Buffer.from(String(b || ''), 'utf8');
  if (ba.length === 0 || ba.length !== bb.length) return false;
  return crypto.timingSafeEqual(ba, bb);
}

/**
 * Parse `LEADERBOARD_TOKENS` au format "alice:token1,bob:token2" (ou JSON {"alice":"token1"}).
 * Retourne une Map<participantId, token>.
 */
export function parseTokensMap(raw) {
  const map = new Map();
  const s = String(raw || '').trim();
  if (!s) return map;
  if (s.startsWith('{')) {
    try {
      const obj = JSON.parse(s);
      for (const [k, v] of Object.entries(obj)) {
        const id = String(k || '').trim().toLowerCase().replace(/[^a-z0-9_-]/g, '');
        const tok = String(v || '').trim();
        if (id && tok) map.set(id, tok);
      }
      return map;
    } catch { /* fallback CSV */ }
  }
  for (const part of s.split(/[,;\n]+/)) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    const idx = trimmed.indexOf(':');
    if (idx <= 0) continue;
    const id = trimmed.slice(0, idx).trim().toLowerCase().replace(/[^a-z0-9_-]/g, '');
    const tok = trimmed.slice(idx + 1).trim();
    if (id && tok) map.set(id, tok);
  }
  return map;
}

/**
 * Vérifie un jeton Bearer contre la Map des participants en temps constant.
 * Retourne l'identifiant du participant ou null.
 */
export function authenticateToken(token, tokensMap) {
  const clean = String(token || '').trim();
  if (!clean || !(tokensMap instanceof Map) || tokensMap.size === 0) return null;
  let matchedId = null;
  for (const [id, expected] of tokensMap.entries()) {
    if (timingSafeEqualStr(clean, expected)) matchedId = id;
  }
  return matchedId;
}

export function slugifyPseudo(raw) {
  const s = String(raw || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 28);
  return s;
}

/**
 * Vérifie un jeton Bearer contre les jetons individuels OU le jeton de groupe opt-in.
 * Retourne { id, mode: 'individual' | 'group' } ou null.
 */
export function authenticateRequest(token, tokensMap, groupToken = '', rawDisplayName = '') {
  const individualId = authenticateToken(token, tokensMap);
  if (individualId) return { id: individualId, mode: 'individual' };

  const cleanGroup = String(groupToken || '').trim();
  if (cleanGroup && timingSafeEqualStr(String(token || '').trim(), cleanGroup)) {
    const slug = slugifyPseudo(rawDisplayName);
    if (!slug || slug.length < 2) {
      return { error: 'Un pseudo (displayName, min. 2 caractères) est obligatoire pour participer au classement.', status: 400 };
    }
    if (tokensMap instanceof Map && tokensMap.has(slug)) {
      return { error: `Le pseudo "${slug}" est déjà réservé par un jeton individuel.`, status: 403 };
    }
    return { id: slug, mode: 'group' };
  }
  return null;
}

/**
 * Liste blanche stricte anti-fuite : ne conserve QUE des pourcentages et métadonnées publiques.
 * Tout champ sensible (equity, cash, positions, apiKey, secret, orders...) est ignoré.
 */
export function sanitizeSubmission(raw, participantId) {
  if (!raw || typeof raw !== 'object') throw new Error('Payload JSON invalide.');
  const date = String(raw.date || '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    throw new Error('Champ "date" invalide (format attendu YYYY-MM-DD).');
  }

  const displayName = String(raw.displayName || participantId).replace(/[\r\n\t<>`]/g, '').trim().slice(0, 24) || participantId;
  const botName = String(raw.botName || 'Mon Bot').replace(/[\r\n\t<>`]/g, '').trim().slice(0, 28) || 'Mon Bot';
  const accentColor = /^#[0-9a-fA-F]{6}$/.test(String(raw.accentColor || '')) ? String(raw.accentColor) : '';
  const mode = String(raw.mode || 'PAPER').toUpperCase() === 'LIVE' ? 'LIVE' : 'PAPER';
  const ksRaw = String(raw.killSwitch || 'GREEN').toUpperCase();
  const killSwitch = ['GREEN', 'YELLOW', 'HALT'].includes(ksRaw) ? ksRaw : 'GREEN';

  const dayPct = round(clamp(raw.dayPct, -50, 50, 0), 2);
  const mtdPct = round(clamp(raw.mtdPct, -95, 500, 0), 2);
  const ytdPct = round(clamp(raw.ytdPct, -95, 2000, mtdPct), 2);
  const maxDdPct = round(clamp(raw.maxDdPct, -95, 0, 0), 2);

  const benchmark = {};
  if (Number.isFinite(Number(raw.spyDayPct))) benchmark.spyDayPct = round(clamp(raw.spyDayPct, -30, 30, 0), 2);
  if (Number.isFinite(Number(raw.spyMtdPct))) benchmark.spyMtdPct = round(clamp(raw.spyMtdPct, -80, 200, 0), 2);
  if (Number.isFinite(Number(raw.qqqDayPct))) benchmark.qqqDayPct = round(clamp(raw.qqqDayPct, -30, 30, 0), 2);
  if (Number.isFinite(Number(raw.qqqMtdPct))) benchmark.qqqMtdPct = round(clamp(raw.qqqMtdPct, -80, 200, 0), 2);

  // Courbe MTD optionnelle (uniquement paires { date, pct }, max 45 points)
  const curve = [];
  if (Array.isArray(raw.curve)) {
    for (const pt of raw.curve.slice(-45)) {
      const d = String(pt?.date || '').trim();
      if (/^\d{4}-\d{2}-\d{2}$/.test(d) && Number.isFinite(Number(pt?.pct))) {
        curve.push({ date: d, pct: round(clamp(pt.pct, -95, 500, 0), 2) });
      }
    }
  }

  // Historique optionnel des benchmarks S&P 500 / Nasdaq 100 (max 45 points)
  const benchmarkCurve = [];
  if (Array.isArray(raw.benchmarkCurve)) {
    for (const pt of raw.benchmarkCurve.slice(-45)) {
      const d = String(pt?.date || '').trim();
      if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) continue;
      const entry = { date: d };
      let hasField = false;
      if (Number.isFinite(Number(pt?.spyMtdPct))) { entry.spyMtdPct = round(clamp(pt.spyMtdPct, -80, 200, 0), 2); hasField = true; }
      if (Number.isFinite(Number(pt?.qqqMtdPct))) { entry.qqqMtdPct = round(clamp(pt.qqqMtdPct, -80, 200, 0), 2); hasField = true; }
      if (Number.isFinite(Number(pt?.spyDayPct))) { entry.spyDayPct = round(clamp(pt.spyDayPct, -30, 30, 0), 2); hasField = true; }
      if (Number.isFinite(Number(pt?.qqqDayPct))) { entry.qqqDayPct = round(clamp(pt.qqqDayPct, -30, 30, 0), 2); hasField = true; }
      if (hasField) benchmarkCurve.push(entry);
    }
  }

  return {
    id: participantId,
    date,
    displayName,
    botName,
    accentColor,
    mode,
    killSwitch,
    dayPct,
    mtdPct,
    ytdPct,
    maxDdPct,
    benchmark,
    curve,
    benchmarkCurve
  };
}

export function defaultLeaderboardState() {
  return {
    updatedAt: null,
    lastPublishedDate: null,
    benchmarks: {},
    participants: {}
  };
}

export function upsertParticipantScore(state, sub) {
  if (!state || typeof state !== 'object') state = defaultLeaderboardState();
  if (!state.participants) state.participants = {};
  if (!state.benchmarks) state.benchmarks = {};

  const existing = state.participants[sub.id] || {};
  const existingCount = Object.keys(state.participants).length;
  const color = sub.accentColor || existing.accentColor || PALETTE[existingCount % PALETTE.length];

  const history = { ...(existing.history || {}) };
  for (const pt of (sub.curve || [])) {
    history[pt.date] = { ...(history[pt.date] || {}), mtdPct: pt.pct };
  }
  history[sub.date] = {
    dayPct: sub.dayPct,
    mtdPct: sub.mtdPct,
    ytdPct: sub.ytdPct
  };

  // Garde les 90 dernières dates pour garder l'état GCS léger
  const sortedDates = Object.keys(history).sort();
  if (sortedDates.length > 90) {
    for (const oldDate of sortedDates.slice(0, sortedDates.length - 90)) {
      delete history[oldDate];
    }
  }

  state.participants[sub.id] = {
    id: sub.id,
    displayName: sub.displayName,
    botName: sub.botName,
    accentColor: color,
    mode: sub.mode,
    killSwitch: sub.killSwitch,
    lastDate: sub.date,
    dayPct: sub.dayPct,
    mtdPct: sub.mtdPct,
    ytdPct: sub.ytdPct,
    maxDdPct: sub.maxDdPct,
    history
  };

  const hasBenchmarkCurve = Array.isArray(sub.benchmarkCurve) && sub.benchmarkCurve.length > 0;
  if (hasBenchmarkCurve) {
    for (const pt of sub.benchmarkCurve) {
      if (!pt?.date) continue;
      const fields = {};
      if (Number.isFinite(Number(pt.spyMtdPct))) fields.spyMtdPct = Number(pt.spyMtdPct);
      if (Number.isFinite(Number(pt.qqqMtdPct))) fields.qqqMtdPct = Number(pt.qqqMtdPct);
      if (Number.isFinite(Number(pt.spyDayPct))) fields.spyDayPct = Number(pt.spyDayPct);
      if (Number.isFinite(Number(pt.qqqDayPct))) fields.qqqDayPct = Number(pt.qqqDayPct);
      if (Object.keys(fields).length > 0) {
        state.benchmarks[pt.date] = {
          ...(state.benchmarks[pt.date] || {}),
          ...fields
        };
      }
    }
  }

  if (Object.keys(sub.benchmark || {}).length > 0) {
    state.benchmarks[sub.date] = {
      ...(state.benchmarks[sub.date] || {}),
      ...sub.benchmark
    };
  }

  if (hasBenchmarkCurve || Object.keys(sub.benchmark || {}).length > 0) {
    const bDates = Object.keys(state.benchmarks).sort();
    if (bDates.length > 90) {
      for (const oldDate of bDates.slice(0, bDates.length - 90)) delete state.benchmarks[oldDate];
    }
  }

  state.updatedAt = new Date().toISOString();
  return state;
}

export function resolveSessionDate(state, requestedDate = null) {
  if (requestedDate && /^\d{4}-\d{2}-\d{2}$/.test(requestedDate)) return requestedDate;
  const dates = [
    ...Object.values(state?.participants || {}).map(p => p.lastDate).filter(Boolean),
    ...Object.keys(state?.benchmarks || {})
  ].sort();
  return dates.length > 0 ? dates[dates.length - 1] : new Date().toISOString().slice(0, 10);
}

/**
 * Classe les participants par MTD % (puis perf jour %), en signalant les bots en pause.
 */
export function rankParticipants(state, sessionDate = null) {
  const refDate = resolveSessionDate(state, sessionDate);
  const list = Object.values(state?.participants || {}).map(p => {
    const isPaused = Boolean(p.lastDate && p.lastDate < refDate);
    return {
      ...p,
      isPaused,
      effectiveDayPct: isPaused ? 0 : p.dayPct
    };
  });
  list.sort((a, b) =>
    (b.mtdPct - a.mtdPct) ||
    (b.effectiveDayPct - a.effectiveDayPct) ||
    (b.ytdPct - a.ytdPct) ||
    a.displayName.localeCompare(b.displayName)
  );
  return { sessionDate: refDate, ranked: list };
}

function resolvePillPositions(items, minY, maxY, minGap = 22) {
  const sorted = [...items]
    .sort((a, b) => a.rawY - b.rawY)
    .map(it => ({ ...it, y: Math.max(minY, Math.min(maxY, it.rawY)) }));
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

function collectMonthDates(state, refDate) {
  const monthPrefix = refDate.slice(0, 7);
  const allDatesSet = new Set();
  for (const p of Object.values(state?.participants || {})) {
    for (const d of Object.keys(p?.history || {})) {
      if (d.startsWith(monthPrefix) && d <= refDate) allDatesSet.add(d);
    }
  }
  for (const d of Object.keys(state?.benchmarks || {})) {
    if (d.startsWith(monthPrefix) && d <= refDate) allDatesSet.add(d);
  }
  allDatesSet.add(refDate);
  return [...allDatesSet].sort();
}

/**
 * Complète automatiquement l'historique mensuel SPY/QQQ manquant via Yahoo Finance
 * sans jamais écraser les valeurs déjà transmises par les bots Alpaca.
 */
export async function backfillBenchmarksForMonth(state, refDate, fetcher = fetch) {
  if (!state || typeof state !== 'object' || !/^\d{4}-\d{2}-\d{2}$/.test(String(refDate || ''))) {
    return { updated: false, fetched: false, filledDates: 0 };
  }
  if (!state.benchmarks) state.benchmarks = {};

  const monthPrefix = refDate.slice(0, 7);
  const dates = collectMonthDates(state, refDate);
  const refBench = state.benchmarks[refDate] || {};
  const needsFill =
    dates.some(d => !Number.isFinite(Number(state.benchmarks[d]?.spyMtdPct)) || !Number.isFinite(Number(state.benchmarks[d]?.qqqMtdPct))) ||
    !Number.isFinite(Number(refBench.spyDayPct)) ||
    !Number.isFinite(Number(refBench.qqqDayPct));

  if (!needsFill) return { updated: false, fetched: false, filledDates: 0 };

  const fmtEt = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' });
  const symbols = [
    { sym: 'SPY', mtdKey: 'spyMtdPct', dayKey: 'spyDayPct' },
    { sym: 'QQQ', mtdKey: 'qqqMtdPct', dayKey: 'qqqDayPct' }
  ];

  const fetchSymbolBars = async (sym) => {
    const url = `https://query1.finance.yahoo.com/v8/finance/chart/${sym}?range=3mo&interval=1d`;
    const res = await fetcher(url, {
      headers: { 'User-Agent': 'Mozilla/5.0', Accept: 'application/json' },
      signal: AbortSignal.timeout(6000)
    });
    if (!res?.ok) throw new Error(`HTTP ${res?.status ?? 'ERR'} on ${sym}`);
    const data = await res.json();
    const result = data?.chart?.result?.[0];
    const ts = Array.isArray(result?.timestamp) ? result.timestamp : [];
    const closes = Array.isArray(result?.indicators?.quote?.[0]?.close) ? result.indicators.quote[0].close : [];
    const byDate = new Map();
    for (let i = 0; i < ts.length; i++) {
      const c = Number(closes[i]);
      if (!Number.isFinite(c) || c <= 0) continue;
      const d = fmtEt.format(new Date(ts[i] * 1000));
      byDate.set(d, c);
    }
    return [...byDate.entries()].sort((a, b) => a[0].localeCompare(b[0]));
  };

  let filledDates = 0;
  const filledDateSet = new Set();
  const results = await Promise.allSettled(symbols.map(s => fetchSymbolBars(s.sym)));

  results.forEach((r, idx) => {
    const { sym, mtdKey, dayKey } = symbols[idx];
    if (r.status !== 'fulfilled') {
      console.warn(`[LEADERBOARD] Backfill ${sym} ignoré : ${r.reason?.message || r.reason}`);
      return;
    }
    const bars = r.value;
    if (!bars.length) return;

    const monthStart = `${monthPrefix}-01`;
    const prevMonthBars = bars.filter(([d]) => d < monthStart);
    const monthBars = bars.filter(([d]) => d.startsWith(monthPrefix) && d <= refDate);
    if (!monthBars.length) return;

    const baseClose = prevMonthBars.length > 0 ? prevMonthBars[prevMonthBars.length - 1][1] : monthBars[0][1];
    if (!(baseClose > 0)) return;

    for (let i = 0; i < bars.length; i++) {
      const [d, close] = bars[i];
      if (!d.startsWith(monthPrefix) || d > refDate) continue;
      const prevClose = i > 0 ? bars[i - 1][1] : 0;
      const mtdPct = round(((close - baseClose) / baseClose) * 100, 2);
      const dayPct = prevClose > 0 ? round(((close - prevClose) / prevClose) * 100, 2) : 0;

      const cur = state.benchmarks[d] ? { ...state.benchmarks[d] } : {};
      let changed = false;
      if (!Number.isFinite(Number(cur[mtdKey]))) {
        cur[mtdKey] = mtdPct;
        changed = true;
      }
      if (!Number.isFinite(Number(cur[dayKey]))) {
        cur[dayKey] = dayPct;
        changed = true;
      }
      if (changed) {
        state.benchmarks[d] = cur;
        filledDateSet.add(d);
      }
    }
  });

  filledDates = filledDateSet.size;
  if (filledDates > 0) {
    const bDates = Object.keys(state.benchmarks).sort();
    if (bDates.length > 90) {
      for (const oldDate of bDates.slice(0, bDates.length - 90)) delete state.benchmarks[oldDate];
    }
  }

  return { updated: filledDates > 0, fetched: true, filledDates };
}

/**
 * Génère un tableau de bord SVG HD : Bandeau Day-to-Day + Podium Top 3 + Courbes comparatives MTD (%).
 */
export function buildLeaderboardSvg(state, sessionDate = null, title = LEADERBOARD_TITLE) {
  const { sessionDate: refDate, ranked } = rankParticipants(state, sessionDate);
  const bench = state?.benchmarks?.[refDate] || {};
  const spyMtd = Number.isFinite(Number(bench.spyMtdPct)) ? Number(bench.spyMtdPct) : null;
  const qqqMtd = Number.isFinite(Number(bench.qqqMtdPct)) ? Number(bench.qqqMtdPct) : null;
  const spyDay = Number.isFinite(Number(bench.spyDayPct)) ? Number(bench.spyDayPct) : null;
  const qqqDay = Number.isFinite(Number(bench.qqqDayPct)) ? Number(bench.qqqDayPct) : null;

  const W = 1280;
  const podiumColors = ['#facc15', '#cbd5e1', '#fb923c'];
  const podiumLabels = ['#1 LEADER', '#2 DEUXIÈME', '#3 TROISIÈME'];

  // Bandeau Day-to-Day en haut (tous les participants actifs/en pause + S&P 500 + Nasdaq 100)
  const dayItems = [
    ...ranked.slice(0, 10)
      .map((p, idx) => ({
        label: p.displayName,
        val: p.effectiveDayPct,
        color: p.accentColor || PALETTE[idx % PALETTE.length],
        isPaused: p.isPaused,
        isMarket: false
      }))
      .sort((a, b) => ((a.isPaused ? 1 : 0) - (b.isPaused ? 1 : 0)) || (b.val - a.val)),
    ...(spyDay !== null ? [{ label: 'S&P 500', val: spyDay, color: COL_MARKET_SPY, isPaused: false, isMarket: true }] : []),
    ...(qqqDay !== null ? [{ label: 'Nasdaq 100', val: qqqDay, color: COL_MARKET_QQQ, isPaused: false, isMarket: true }] : [])
  ];

  const stripY = 86;
  let stripH = 0;
  let dayStripSvg = '';
  if (dayItems.length > 0) {
    const cols = dayItems.length <= 6 ? dayItems.length : Math.ceil(dayItems.length / 2);
    const rows = Math.ceil(dayItems.length / cols);
    const gapX = 10, gapY = 8, chipH = 32, innerW = 1176;
    const chipW = Math.floor((innerW - (cols - 1) * gapX) / cols);
    stripH = 34 + rows * chipH + (rows - 1) * gapY + 12;
    const maxChars = Math.max(8, Math.floor((chipW - 88) / 6.8));

    const chipsSvg = dayItems.map((it, idx) => {
      const colIdx = idx % cols;
      const rowIdx = Math.floor(idx / cols);
      const cx = 52 + colIdx * (chipW + gapX);
      const cy = stripY + 34 + rowIdx * (chipH + gapY);
      const strokeAttr = it.isMarket
        ? `stroke="${it.color}" stroke-width="1.2" stroke-dasharray="4,3"`
        : `stroke="#263244" stroke-width="1"`;
      const valText = it.isPaused ? 'PAUSE' : fmtPct(it.val);
      const valFill = it.isPaused ? '#64748b' : (it.val >= 0 ? COL_GAIN : COL_LOSS);
      return `
        <rect x="${cx}" y="${cy}" width="${chipW}" height="${chipH}" rx="8" fill="#111827" ${strokeAttr}/>
        <circle cx="${cx + 12}" cy="${cy + 16}" r="4" fill="${it.color}"/>
        <text x="${cx + 22}" y="${cy + 20.5}" fill="#f8fafc" font-size="11.5" font-weight="600">${escXml(clip(it.label, maxChars))}</text>
        <text x="${cx + chipW - 10}" y="${cy + 20.5}" fill="${valFill}" font-size="12.5" font-weight="700" text-anchor="end">${escXml(valText)}</text>
      `;
    }).join('');

    dayStripSvg = `
      <rect x="36" y="${stripY}" width="1208" height="${stripH}" rx="14" fill="#0f172a" stroke="#1e293b" stroke-width="1.2"/>
      <text x="52" y="${stripY + 22}" fill="#cbd5e1" font-size="11.5" font-weight="700" letter-spacing="0.6">DAY-TO-DAY — SÉANCE DU ${escXml(fmtDateFr(refDate))}</text>
      ${chipsSvg}
    `;
  }

  const podiumY = stripH > 0 ? stripY + stripH + 14 : 96;
  const chartBoxY = podiumY + 142;
  const chartBoxH = 454;
  const H = chartBoxY + chartBoxH + 22;

  const podiumCards = ranked.slice(0, 3).map((p, i) => {
    const cx = 36 + i * 408;
    const cy = podiumY;
    const cw = 392, ch = 128;
    const mtdCol = p.mtdPct >= 0 ? COL_GAIN : COL_LOSS;
    const dayCol = p.effectiveDayPct >= 0 ? COL_GAIN : COL_LOSS;
    const pauseTag = p.isPaused ? ' · EN PAUSE' : '';
    return `
      <rect x="${cx}" y="${cy}" width="${cw}" height="${ch}" rx="16" fill="#111827" stroke="${podiumColors[i]}" stroke-width="1.6"/>
      <rect x="${cx}" y="${cy}" width="6" height="${ch}" rx="3" fill="${p.accentColor || podiumColors[i]}"/>
      <text x="${cx + 22}" y="${cy + 28}" fill="${podiumColors[i]}" font-size="12" font-weight="700" letter-spacing="0.8">${podiumLabels[i]}${escXml(pauseTag)}</text>
      <text x="${cx + cw - 18}" y="${cy + 28}" fill="#94a3b8" font-size="11.5" font-weight="600" text-anchor="end">${escXml(p.mode)} · ${escXml(p.killSwitch)}</text>
      <text x="${cx + 22}" y="${cy + 56}" fill="#f8fafc" font-size="21" font-weight="700">${escXml(clip(p.displayName, 20))}</text>
      <text x="${cx + 22}" y="${cy + 76}" fill="#94a3b8" font-size="13">${escXml(clip(p.botName, 28))}</text>
      <text x="${cx + 22}" y="${cy + 109}" fill="${mtdCol}" font-size="24" font-weight="700">MTD ${escXml(fmtPct(p.mtdPct))}</text>
      <text x="${cx + cw - 18}" y="${cy + 101}" fill="${dayCol}" font-size="13.5" font-weight="700" text-anchor="end">Jour ${escXml(fmtPct(p.effectiveDayPct))}</text>
      <text x="${cx + cw - 18}" y="${cy + 118}" fill="#94a3b8" font-size="11.5" text-anchor="end">MaxDD ${escXml(fmtPct(p.maxDdPct))}</text>
    `;
  }).join('');

  // Zone graphique comparative (courbes MTD % des participants + S&P 500 + Nasdaq 100)
  const gx = 74, gy = chartBoxY + 34, gw = 968, gh = 382;
  const monthPrefix = refDate.slice(0, 7);
  const allDatesSet = new Set();
  for (const p of ranked.slice(0, 10)) {
    for (const d of Object.keys(p.history || {})) {
      if (d.startsWith(monthPrefix) && d <= refDate) allDatesSet.add(d);
    }
  }
  for (const d of Object.keys(state?.benchmarks || {})) {
    if (d.startsWith(monthPrefix) && d <= refDate) allDatesSet.add(d);
  }
  if (allDatesSet.size === 0) allDatesSet.add(refDate);
  const dates = [...allDatesSet].sort();

  const seriesList = ranked.slice(0, 10).map((p, idx) => {
    let lastVal = null;
    const vals = dates.map(d => {
      const h = p.history?.[d];
      if (h && Number.isFinite(Number(h.mtdPct))) lastVal = Number(h.mtdPct);
      else if (d === refDate && lastVal === null) lastVal = p.mtdPct;
      return lastVal;
    });
    return {
      label: clip(p.displayName, 16),
      color: p.accentColor || PALETTE[idx % PALETTE.length],
      vals,
      last: p.mtdPct,
      dashed: false
    };
  });

  const hasAnySpy = spyMtd !== null || dates.some(d => Number.isFinite(Number(state?.benchmarks?.[d]?.spyMtdPct)));
  if (hasAnySpy) {
    let lastSpy = null;
    const vals = dates.map(d => {
      const v = state?.benchmarks?.[d]?.spyMtdPct;
      if (Number.isFinite(Number(v))) lastSpy = Number(v);
      return lastSpy;
    });
    const lastValidSpy = spyMtd !== null ? spyMtd : lastSpy;
    if (lastValidSpy !== null) {
      seriesList.push({ label: 'S&P 500', color: COL_MARKET_SPY, vals, last: lastValidSpy, dashed: '8,5' });
    }
  }
  const hasAnyQqq = qqqMtd !== null || dates.some(d => Number.isFinite(Number(state?.benchmarks?.[d]?.qqqMtdPct)));
  if (hasAnyQqq) {
    let lastQqq = null;
    const vals = dates.map(d => {
      const v = state?.benchmarks?.[d]?.qqqMtdPct;
      if (Number.isFinite(Number(v))) lastQqq = Number(v);
      return lastQqq;
    });
    const lastValidQqq = qqqMtd !== null ? qqqMtd : lastQqq;
    if (lastValidQqq !== null) {
      seriesList.push({ label: 'Nasdaq 100', color: COL_MARKET_QQQ, vals, last: lastValidQqq, dashed: '4,4' });
    }
  }

  const allVals = [0];
  for (const s of seriesList) {
    for (const v of s.vals) if (v !== null && Number.isFinite(v)) allVals.push(v);
  }
  let minV = Math.min(...allVals);
  let maxV = Math.max(...allVals);
  const pad = Math.max(1.2, (maxV - minV) * 0.14);
  minV = round(minV - pad, 1);
  maxV = round(maxV + pad, 1);
  if (maxV - minV < 2) { minV -= 1; maxV += 1; }

  const mapX = (i) => dates.length <= 1 ? gx + gw / 2 : gx + (i / (dates.length - 1)) * gw;
  const mapY = (v) => gy + gh - ((v - minV) / (maxV - minV)) * gh;

  // Grille horizontale + ligne 0%
  const gridLines = [];
  for (let k = 0; k <= 4; k++) {
    const v = minV + ((maxV - minV) * k) / 4;
    const y = round(mapY(v), 1);
    gridLines.push(`<line x1="${gx}" y1="${y}" x2="${gx + gw}" y2="${y}" stroke="#1e293b" stroke-width="1"/>`);
    gridLines.push(`<text x="${gx - 10}" y="${y + 4}" fill="#94a3b8" font-size="11.5" text-anchor="end">${escXml(fmtPct(v))}</text>`);
  }
  const yZero = round(mapY(0), 1);
  gridLines.push(`<line x1="${gx}" y1="${yZero}" x2="${gx + gw}" y2="${yZero}" stroke="#475569" stroke-width="1.4" stroke-dasharray="4,4"/>`);

  // Dates axe X (max 5 repères)
  const tickIdxs = dates.length <= 5
    ? dates.map((_, i) => i)
    : [...new Set([0, Math.round((dates.length - 1) * 0.25), Math.round((dates.length - 1) * 0.5), Math.round((dates.length - 1) * 0.75), dates.length - 1])];
  const xTicks = tickIdxs.map((idx, pos) => {
    const x = round(mapX(idx), 1);
    const anchor = pos === 0 ? 'start' : (pos === tickIdxs.length - 1 ? 'end' : 'middle');
    return `<text x="${x}" y="${gy + gh + 22}" fill="#94a3b8" font-size="11.5" font-weight="600" text-anchor="${anchor}">${escXml(fmtDateFr(dates[idx]))}</text>`;
  }).join('');

  // Tracés des courbes + pastilles anti-collision à droite
  const pathsSvg = [];
  const rawPills = [];
  for (const s of seriesList) {
    const pts = [];
    s.vals.forEach((v, i) => {
      if (v !== null && Number.isFinite(v)) pts.push({ x: round(mapX(i), 1), y: round(mapY(v), 1), v });
    });
    if (pts.length >= 2) {
      const dStr = pts.map((p, idx) => `${idx === 0 ? 'M' : 'L'}${p.x},${p.y}`).join(' ');
      const dashAttr = s.dashed ? ` stroke-dasharray="${s.dashed}"` : '';
      pathsSvg.push(`<path d="${dStr}" fill="none" stroke="${s.color}" stroke-width="${s.dashed ? 2.2 : 3}" stroke-linecap="round" stroke-linejoin="round"${dashAttr}/>`);
    }
    if (pts.length >= 1) {
      const lastPt = pts[pts.length - 1];
      pathsSvg.push(`<circle cx="${lastPt.x}" cy="${lastPt.y}" r="${s.dashed ? 3.5 : 4.5}" fill="${s.color}" stroke="#0b1120" stroke-width="1.5"/>`);
      rawPills.push({ rawY: lastPt.y, label: s.label, val: s.last, color: s.color });
    }
  }

  const pills = resolvePillPositions(rawPills, gy + 12, gy + gh - 12, 24);
  const pillsSvg = pills.map(p => {
    const px = gx + gw + 12;
    const py = round(p.y - 10, 1);
    return `
      <rect x="${px}" y="${py}" width="196" height="21" rx="6" fill="#111827" stroke="${p.color}" stroke-width="1.2"/>
      <circle cx="${px + 11}" cy="${round(p.y + 0.5, 1)}" r="4" fill="${p.color}"/>
      <text x="${px + 21}" y="${round(p.y + 4.5, 1)}" fill="#f8fafc" font-size="11.5" font-weight="600">${escXml(p.label)}</text>
      <text x="${px + 188}" y="${round(p.y + 4.5, 1)}" fill="${p.val >= 0 ? COL_GAIN : COL_LOSS}" font-size="11.5" font-weight="700" text-anchor="end">${escXml(fmtPct(p.val))}</text>
    `;
  }).join('');

  const pctCol = (v) => (Number(v) >= 0 ? COL_GAIN : COL_LOSS);
  const benchHeaderLines = [];
  if (spyMtd !== null || spyDay !== null) {
    const jourPart = spyDay !== null ? `Jour <tspan fill="${pctCol(spyDay)}" font-weight="700">${escXml(fmtPct(spyDay))}</tspan>` : '';
    const mtdPart = spyMtd !== null ? `MTD <tspan fill="${pctCol(spyMtd)}" font-weight="700">${escXml(fmtPct(spyMtd))}</tspan>` : '';
    benchHeaderLines.push(`<text x="${W - 36}" y="40" fill="#cbd5e1" font-size="13" font-weight="600" text-anchor="end">S&amp;P 500 : ${[jourPart, mtdPart].filter(Boolean).join('  |  ')}</text>`);
  }
  if (qqqMtd !== null || qqqDay !== null) {
    const jourPart = qqqDay !== null ? `Jour <tspan fill="${pctCol(qqqDay)}" font-weight="700">${escXml(fmtPct(qqqDay))}</tspan>` : '';
    const mtdPart = qqqMtd !== null ? `MTD <tspan fill="${pctCol(qqqMtd)}" font-weight="700">${escXml(fmtPct(qqqMtd))}</tspan>` : '';
    benchHeaderLines.push(`<text x="${W - 36}" y="62" fill="#cbd5e1" font-size="13" font-weight="600" text-anchor="end">Nasdaq 100 : ${[jourPart, mtdPart].filter(Boolean).join('  |  ')}</text>`);
  }

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
  <rect width="${W}" height="${H}" fill="#0b1120"/>
  <text x="36" y="42" fill="#f8fafc" font-size="24" font-weight="700">${escXml(title)}</text>
  <text x="36" y="66" fill="#94a3b8" font-size="13">Séance du ${escXml(refDate)}   •   ${ranked.length} participant(s)   •   Comparaison en % uniquement (0 montant en $)</text>
  ${benchHeaderLines.join('\n  ')}
  ${dayStripSvg}
  ${podiumCards}
  <rect x="36" y="${chartBoxY}" width="${W - 72}" height="${chartBoxH}" rx="18" fill="#0f172a" stroke="#1e293b" stroke-width="1.2"/>
  <text x="56" y="${chartBoxY + 24}" fill="#cbd5e1" font-size="13.5" font-weight="700">Courbe comparative du mois en cours (MTD %)</text>
  <text x="${W - 56}" y="${chartBoxY + 24}" fill="#64748b" font-size="11.5" font-weight="600" text-anchor="end">Trait plein = Stratégies • Pointillés = S&amp;P 500 &amp; Nasdaq 100</text>
  ${gridLines.join('')}
  ${xTicks}
  ${pathsSvg.join('')}
  ${pillsSvg}
</svg>`;
}

export function renderLeaderboardPng(svg, width = 1280) {
  const resvg = new Resvg(svg, {
    fitTo: { mode: 'width', value: width },
    font: { loadSystemFonts: true, defaultFontFamily: 'DejaVu Sans' }
  });
  return resvg.render().asPng();
}

function joinAnsiLines(lines, maxChars = 990) {
  const kept = [];
  let len = 0;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const addLen = line.length + (kept.length > 0 ? 1 : 0);
    if (len + addLen > maxChars - (i < lines.length - 1 ? 4 : 0)) {
      if (kept.length > 0) kept.push('...');
      break;
    }
    kept.push(line);
    len += addLen;
  }
  return '```ansi\n' + kept.join('\n') + '\n```';
}

export function formatLeaderboardDtdAnsi(state, sessionDate = null) {
  const { sessionDate: refDate, ranked } = rankParticipants(state, sessionDate);
  const bench = state?.benchmarks?.[refDate] || {};
  const spyDay = Number.isFinite(Number(bench.spyDayPct)) ? Number(bench.spyDayPct) : null;
  const qqqDay = Number.isFinite(Number(bench.qqqDayPct)) ? Number(bench.qqqDayPct) : null;
  if (ranked.length === 0) return '```text\nAucun participant enregistré pour le moment.\n```';

  const lines = [];
  const benchParts = [];
  if (spyDay !== null) benchParts.push(`S&P 500 ${ansiPnl(spyDay, fmtPct(spyDay))}`);
  if (qqqDay !== null) benchParts.push(`Nasdaq 100 ${ansiPnl(qqqDay, fmtPct(qqqDay))}`);
  if (benchParts.length > 0) {
    lines.push(`Marché DTD : ${benchParts.join('  |  ')}`);
    lines.push('──────────────────────────────────────────────');
  }

  const daySorted = [...ranked].sort(
    (a, b) => ((a.isPaused ? 1 : 0) - (b.isPaused ? 1 : 0)) || (b.effectiveDayPct - a.effectiveDayPct) || a.displayName.localeCompare(b.displayName)
  );
  daySorted.forEach((p, idx) => {
    const rankStr = (p.isPaused ? '--' : `#${idx + 1}`).padEnd(3, ' ');
    const nameStr = clip(p.displayName, 14).padEnd(14, ' ');
    if (p.isPaused) {
      lines.push(`${rankStr} ${ansiBold(nameStr)} | DTD   PAUSE`);
      return;
    }
    const dayStr = ansiPnl(p.effectiveDayPct, fmtPct(p.effectiveDayPct).padStart(7, ' '));
    const vsSpy = spyDay !== null ? ` | vs S&P ${ansiPnl(p.effectiveDayPct - spyDay, fmtPct(p.effectiveDayPct - spyDay).padStart(7, ' '))}` : '';
    const ksTag = p.killSwitch !== 'GREEN' ? ` [${p.killSwitch}]` : '';
    lines.push(`${rankStr} ${ansiBold(nameStr)} | DTD ${dayStr}${vsSpy}${ksTag}`);
  });
  return joinAnsiLines(lines, 990);
}

export function formatLeaderboardMtdAnsi(state, sessionDate = null) {
  const { sessionDate: refDate, ranked } = rankParticipants(state, sessionDate);
  const bench = state?.benchmarks?.[refDate] || {};
  const spyMtd = Number.isFinite(Number(bench.spyMtdPct)) ? Number(bench.spyMtdPct) : null;
  const qqqMtd = Number.isFinite(Number(bench.qqqMtdPct)) ? Number(bench.qqqMtdPct) : null;
  if (ranked.length === 0) return '```text\nAucun participant enregistré pour le moment.\n```';

  const lines = [];
  const benchParts = [];
  if (spyMtd !== null) benchParts.push(`S&P 500 ${ansiPnl(spyMtd, fmtPct(spyMtd))}`);
  if (qqqMtd !== null) benchParts.push(`Nasdaq 100 ${ansiPnl(qqqMtd, fmtPct(qqqMtd))}`);
  if (benchParts.length > 0) {
    lines.push(`Marché MTD : ${benchParts.join('  |  ')}`);
    lines.push('──────────────────────────────────────────────');
  }

  ranked.forEach((p, idx) => {
    const rankStr = `#${idx + 1}`.padEnd(3, ' ');
    const nameStr = clip(p.displayName, 14).padEnd(14, ' ');
    const mtdStr = ansiPnl(p.mtdPct, fmtPct(p.mtdPct).padStart(7, ' '));
    const vsSpy = spyMtd !== null ? ` | vs S&P ${ansiPnl(p.mtdPct - spyMtd, fmtPct(p.mtdPct - spyMtd).padStart(7, ' '))}` : '';
    const status = p.isPaused ? ' (pause)' : (p.killSwitch !== 'GREEN' ? ` [${p.killSwitch}]` : '');
    lines.push(`${rankStr} ${ansiBold(nameStr)} | MTD ${mtdStr}${vsSpy} | DD ${fmtPct(p.maxDdPct)}${status}`);
  });
  return joinAnsiLines(lines, 990);
}

export function formatLeaderboardAnsi(state, sessionDate = null) {
  return formatLeaderboardMtdAnsi(state, sessionDate);
}

// --- Persistance GCS (avec fallback mémoire pour exécution locale) ---
let memoryState = defaultLeaderboardState();

async function getGcpMetadataToken() {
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

async function loadState() {
  if (!STATE_GCS_BUCKET) return memoryState;
  const token = await getGcpMetadataToken();
  if (!token) return memoryState;
  try {
    const url = `https://storage.googleapis.com/storage/v1/b/${encodeURIComponent(STATE_GCS_BUCKET)}/o/${encodeURIComponent(LEADERBOARD_STATE_OBJECT)}?alt=media`;
    const res = await fetch(url, { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(5000) });
    if (!res.ok) return memoryState;
    const data = await res.json();
    if (data && typeof data === 'object' && data.participants) {
      memoryState = data;
      return data;
    }
  } catch { /* fallback mémoire */ }
  return memoryState;
}

async function saveState(state) {
  memoryState = state;
  if (!STATE_GCS_BUCKET) return;
  const token = await getGcpMetadataToken();
  if (!token) return;
  const url = `https://storage.googleapis.com/upload/storage/v1/b/${encodeURIComponent(STATE_GCS_BUCKET)}/o?uploadType=media&name=${encodeURIComponent(LEADERBOARD_STATE_OBJECT)}`;
  const res = await fetch(url, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(state),
    signal: AbortSignal.timeout(5000)
  });
  if (!res.ok) throw new Error(`GCS write HTTP ${res.status}`);
}

async function publishToDiscord(state, { force = false, sessionDate = null } = {}) {
  if (!LEADERBOARD_DISCORD_WEBHOOK) throw new Error('LEADERBOARD_DISCORD_WEBHOOK non configuré.');
  const { sessionDate: refDate, ranked } = rankParticipants(state, sessionDate);
  if (ranked.length === 0) return { published: false, reason: 'NO_PARTICIPANTS' };
  if (!force && state.lastPublishedDate === refDate) {
    return { published: false, reason: 'ALREADY_PUBLISHED', sessionDate: refDate };
  }

  await backfillBenchmarksForMonth(state, refDate);

  const svg = buildLeaderboardSvg(state, refDate, LEADERBOARD_TITLE);
  const pngBuffer = renderLeaderboardPng(svg, 1280);
  const dtdAnsi = formatLeaderboardDtdAnsi(state, refDate);
  const mtdAnsi = formatLeaderboardMtdAnsi(state, refDate);
  const subtitle = `_Séance du ${refDate} • ${ranked.length} participant${ranked.length > 1 ? 's' : ''} • Comparaison en % uniquement (0 montant en $)_`;

  const form = new FormData();
  form.append('payload_json', JSON.stringify({
    username: LEADERBOARD_TITLE,
    embeds: [{
      title: `🏆 ${LEADERBOARD_TITLE} — ${refDate}`,
      description: subtitle,
      color: 15844367,
      image: { url: 'attachment://leaderboard.png' },
      fields: [
        { name: `⚡ Effets Day-to-Day (DTD) — Séance du ${fmtDateFr(refDate)}`, value: dtdAnsi, inline: false },
        { name: `📅 Effets Mois en cours (MTD) — Classement (${ranked.length} participant${ranked.length > 1 ? 's' : ''})`, value: mtdAnsi, inline: false }
      ],
      footer: { text: '100 % confidentiel : pourcentages uniquement (aucune clé ni montant en $) • PetitGateauTrading' },
      timestamp: new Date().toISOString()
    }]
  }));
  form.append('files[0]', new Blob([pngBuffer], { type: 'image/png' }), 'leaderboard.png');

  const res = await fetch(LEADERBOARD_DISCORD_WEBHOOK, { method: 'POST', body: form });
  if (!res.ok) throw new Error(`Discord HTTP ${res.status}: ${(await res.text().catch(() => '')).slice(0, 200)}`);

  state.lastPublishedDate = refDate;
  await saveState(state);
  return { published: true, sessionDate: refDate, participantsCount: ranked.length, pngBytes: pngBuffer.length };
}

function sendJson(res, status, obj) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(obj));
}

function readJsonBody(req, maxBytes = 200_000) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', chunk => {
      size += chunk.length;
      if (size > maxBytes) { reject(new Error('Requête trop volumineuse.')); req.destroy(); return; }
      chunks.push(chunk);
    });
    req.on('end', () => {
      try {
        const raw = Buffer.concat(chunks).toString('utf8').trim();
        resolve(raw ? JSON.parse(raw) : {});
      } catch { reject(new Error('JSON invalide.')); }
    });
    req.on('error', reject);
  });
}

function extractBearer(req) {
  const auth = String(req.headers.authorization || '');
  return auth.toLowerCase().startsWith('bearer ') ? auth.slice(7).trim() : '';
}

if (IS_MAIN_LEADERBOARD) {
  const tokensMap = parseTokensMap(LEADERBOARD_TOKENS_RAW);

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url || '/', `http://localhost:${PORT}`);
    try {
      if (req.method === 'GET' && url.pathname === '/health') {
        const st = await loadState();
        sendJson(res, 200, {
          ok: true,
          service: 'petitgateau-leaderboard',
          configuredParticipants: tokensMap.size,
          activeParticipants: Object.keys(st.participants || {}).length,
          lastPublishedDate: st.lastPublishedDate || null
        });
        return;
      }

      if (req.method === 'POST' && url.pathname === '/submit') {
        const bearer = extractBearer(req);
        const body = await readJsonBody(req);
        const authRes = authenticateRequest(bearer, tokensMap, LEADERBOARD_GROUP_TOKEN, body?.displayName);
        if (!authRes) {
          sendJson(res, 401, { ok: false, error: 'Jeton participant invalide ou manquant.' });
          return;
        }
        if (authRes.error) {
          sendJson(res, authRes.status || 400, { ok: false, error: authRes.error });
          return;
        }
        const participantId = authRes.id;
        const clean = sanitizeSubmission(body, participantId);
        const st = await loadState();
        upsertParticipantScore(st, clean);
        await saveState(st);
        console.log(`[LEADERBOARD] Score reçu (${authRes.mode}) pour "${participantId}" (${clean.date}) : Jour=${fmtPct(clean.dayPct)}, MTD=${fmtPct(clean.mtdPct)}, MaxDD=${fmtPct(clean.maxDdPct)}`);
        sendJson(res, 200, { ok: true, id: participantId, date: clean.date, mtdPct: clean.mtdPct, dayPct: clean.dayPct });
        return;
      }

      if (req.method === 'POST' && url.pathname === '/publish') {
        if (LEADERBOARD_PUBLISH_SECRET) {
          const hdr = String(req.headers['x-publish-secret'] || extractBearer(req) || '').trim();
          if (!timingSafeEqualStr(hdr, LEADERBOARD_PUBLISH_SECRET)) {
            sendJson(res, 401, { ok: false, error: 'Secret de publication invalide.' });
            return;
          }
        }
        const body = await readJsonBody(req).catch(() => ({}));
        const force = Boolean(body.force || url.searchParams.get('force') === '1');
        const st = await loadState();
        const result = await publishToDiscord(st, { force, sessionDate: body.date || null });
        console.log(`[LEADERBOARD] Publication Discord :`, JSON.stringify(result));
        sendJson(res, 200, { ok: true, ...result });
        return;
      }

      if (req.method === 'GET' && url.pathname === '/standings') {
        const bearer = extractBearer(req);
        const isParticipant = Boolean(authenticateToken(bearer, tokensMap) || (LEADERBOARD_GROUP_TOKEN && timingSafeEqualStr(bearer, LEADERBOARD_GROUP_TOKEN)));
        const isAdmin = Boolean(LEADERBOARD_PUBLISH_SECRET && timingSafeEqualStr(bearer, LEADERBOARD_PUBLISH_SECRET));
        if (!isParticipant && !isAdmin) {
          sendJson(res, 401, { ok: false, error: 'Authentification requise.' });
          return;
        }
        const st = await loadState();
        const { sessionDate, ranked } = rankParticipants(st);
        sendJson(res, 200, {
          ok: true,
          sessionDate,
          standings: ranked.map((p, idx) => ({
            rank: idx + 1,
            displayName: p.displayName,
            botName: p.botName,
            dayPct: p.effectiveDayPct,
            mtdPct: p.mtdPct,
            ytdPct: p.ytdPct,
            maxDdPct: p.maxDdPct,
            killSwitch: p.killSwitch,
            mode: p.mode,
            isPaused: p.isPaused
          }))
        });
        return;
      }

      sendJson(res, 404, { ok: false, error: 'Route inconnue.' });
    } catch (err) {
      console.error('[LEADERBOARD] ERREUR:', err?.message || err);
      sendJson(res, 500, { ok: false, error: err?.message || String(err) });
    }
  });

  server.listen(PORT, () => {
    console.log(`[LEADERBOARD] Service démarré sur :${PORT} | ${tokensMap.size} jeton(s) participant(s) configuré(s) | Bucket=${STATE_GCS_BUCKET || 'mémoire'}`);
  });
}
