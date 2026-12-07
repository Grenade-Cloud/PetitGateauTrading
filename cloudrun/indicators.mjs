// ============================================================================
// BOÎTE À OUTILS D'INDICATEURS QUANTITATIFS — PetitGateauTrading
// Fonctions mathématiques pures (0 dépendance npm, 0 stratégie prédéfinie).
// Utilisable librement depuis `strategy/my_strategy.mjs` !
// ============================================================================

export const round = (v, d = 2) => (v === null || v === undefined || Number.isNaN(Number(v))) ? null : Number(Number(v).toFixed(d));

export function sma(values, period) {
  if (!Array.isArray(values) || values.length < period || period <= 0) return null;
  let sum = 0;
  for (let i = values.length - period; i < values.length; i++) sum += Number(values[i]);
  return sum / period;
}

export function ema(values, period) {
  if (!Array.isArray(values) || values.length < period || period <= 0) return null;
  const k = 2 / (period + 1);
  let e = sma(values.slice(0, period), period);
  for (let i = period; i < values.length; i++) {
    e = Number(values[i]) * k + e * (1 - k);
  }
  return e;
}

export function rsi(closes, period = 14) {
  if (!Array.isArray(closes) || closes.length < period + 1) return null;
  let gains = 0;
  let losses = 0;
  for (let i = 1; i <= period; i++) {
    const diff = Number(closes[i]) - Number(closes[i - 1]);
    if (diff >= 0) gains += diff;
    else losses -= diff;
  }
  let avgGain = gains / period;
  let avgLoss = losses / period;
  for (let i = period + 1; i < closes.length; i++) {
    const diff = Number(closes[i]) - Number(closes[i - 1]);
    avgGain = (avgGain * (period - 1) + (diff > 0 ? diff : 0)) / period;
    avgLoss = (avgLoss * (period - 1) + (diff < 0 ? -diff : 0)) / period;
  }
  if (avgLoss === 0) return 100;
  const rs = avgGain / avgLoss;
  return 100 - 100 / (1 + rs);
}

export function atr(bars, period = 14) {
  if (!Array.isArray(bars) || bars.length < period + 1) return null;
  const trs = [];
  for (let i = 1; i < bars.length; i++) {
    const h = Number(bars[i].h);
    const l = Number(bars[i].l);
    const pc = Number(bars[i - 1].c);
    trs.push(Math.max(h - l, Math.abs(h - pc), Math.abs(l - pc)));
  }
  if (trs.length < period) return null;
  let val = trs.slice(0, period).reduce((a, b) => a + b, 0) / period;
  for (let i = period; i < trs.length; i++) {
    val = (val * (period - 1) + trs[i]) / period;
  }
  return val;
}

export function annualizedVol(closes, period = 21) {
  if (!Array.isArray(closes) || closes.length < period + 1) return null;
  const rets = [];
  for (let i = closes.length - period; i < closes.length; i++) {
    const prev = Number(closes[i - 1]);
    const cur = Number(closes[i]);
    if (prev > 0 && cur > 0) rets.push(Math.log(cur / prev));
  }
  if (rets.length < 5) return null;
  const mean = rets.reduce((a, b) => a + b, 0) / rets.length;
  const variance = rets.reduce((a, r) => a + (r - mean) ** 2, 0) / Math.max(1, rets.length - 1);
  return Math.sqrt(variance * 252);
}

export function momentumPct(closes, lookback, skipRecent = 0) {
  if (!Array.isArray(closes)) return null;
  const endIdx = closes.length - 1 - skipRecent;
  const startIdx = endIdx - lookback;
  if (startIdx < 0 || endIdx < 0 || endIdx >= closes.length) return null;
  const startVal = Number(closes[startIdx]);
  const endVal = Number(closes[endIdx]);
  if (startVal <= 0) return null;
  return ((endVal - startVal) / startVal) * 100;
}

export function donchian(bars, lookback = 20) {
  if (!Array.isArray(bars) || bars.length < lookback) return { high: null, low: null };
  const slice = bars.slice(-lookback);
  let high = -Infinity;
  let low = Infinity;
  for (const b of slice) {
    if (Number(b.h) > high) high = Number(b.h);
    if (Number(b.l) < low) low = Number(b.l);
  }
  return { high: Number.isFinite(high) ? high : null, low: Number.isFinite(low) ? low : null };
}

export function obvTrend(bars, lookback = 20) {
  if (!Array.isArray(bars) || bars.length < lookback + 2) return 'NEUTRAL';
  let obv = 0;
  const series = [0];
  for (let i = 1; i < bars.length; i++) {
    const c = Number(bars[i].c);
    const pc = Number(bars[i - 1].c);
    const v = Number(bars[i].v || 0);
    if (c > pc) obv += v;
    else if (c < pc) obv -= v;
    series.push(obv);
  }
  const cur = series[series.length - 1];
  const avg = sma(series, lookback);
  if (avg === null) return 'NEUTRAL';
  if (cur > avg * 1.02) return 'ACCUMULATION';
  if (cur < avg * 0.98) return 'DISTRIBUTION';
  return 'NEUTRAL';
}

export function betaAlpha(stockCloses, benchCloses, lookback = 60) {
  const n = Math.min(stockCloses?.length || 0, benchCloses?.length || 0);
  if (n < lookback + 1) return { beta: null, alphaAnnPct: null };
  const rs = [];
  const rb = [];
  for (let i = 0; i < lookback; i++) {
    const si = stockCloses.length - lookback + i;
    const bi = benchCloses.length - lookback + i;
    const sp = Number(stockCloses[si - 1]);
    const sc = Number(stockCloses[si]);
    const bp = Number(benchCloses[bi - 1]);
    const bc = Number(benchCloses[bi]);
    if (sp > 0 && bp > 0) {
      rs.push((sc - sp) / sp);
      rb.push((bc - bp) / bp);
    }
  }
  if (rs.length < 20) return { beta: null, alphaAnnPct: null };
  const ms = rs.reduce((a, b) => a + b, 0) / rs.length;
  const mb = rb.reduce((a, b) => a + b, 0) / rb.length;
  let cov = 0;
  let varB = 0;
  for (let i = 0; i < rs.length; i++) {
    cov += (rs[i] - ms) * (rb[i] - mb);
    varB += (rb[i] - mb) ** 2;
  }
  if (varB <= 1e-12) return { beta: null, alphaAnnPct: null };
  const beta = cov / varB;
  const alphaDaily = ms - beta * mb;
  return { beta: round(beta, 2), alphaAnnPct: round(alphaDaily * 252 * 100, 2) };
}

export function computeSymbolMetrics(bars = [], livePrice = null, spyCloses = []) {
  if (!Array.isArray(bars) || bars.length < 20) return null;
  const closes = bars.map(b => Number(b.c));
  const lastClose = closes[closes.length - 1];
  const price = Number(livePrice) > 0 ? Number(livePrice) : lastClose;
  const closesWithLive = livePrice > 0 ? [...closes.slice(0, -1), price] : closes;

  const sma20 = sma(closesWithLive, 20);
  const sma50 = sma(closesWithLive, 50);
  const sma200 = sma(closesWithLive, 200);
  const ema9 = ema(closesWithLive, 9);
  const ema21 = ema(closesWithLive, 21);
  const rsi2 = rsi(closesWithLive, 2);
  const rsi14 = rsi(closesWithLive, 14);
  const atr14 = atr(bars, 14);
  const vol21 = annualizedVol(closesWithLive, 21);
  const vol63 = annualizedVol(closesWithLive, 63);
  const dc20 = donchian(bars, 20);
  const { beta, alphaAnnPct } = betaAlpha(closesWithLive, spyCloses, 60);

  const high52w = Math.max(...bars.slice(-252).map(b => Number(b.h || b.c)));
  const adv20Usd = bars.slice(-20).reduce((a, b) => a + Number(b.c || 0) * Number(b.v || 0), 0) / Math.min(20, bars.length);

  const perf63 = momentumPct(closesWithLive, 63);
  const spy63 = spyCloses.length > 63 ? momentumPct(spyCloses, 63) : null;

  return {
    price: round(price, 2),
    prev_close: closes.length >= 2 ? round(closes[closes.length - 2], 2) : round(lastClose, 2),
    perf_1d_pct: round(momentumPct(closesWithLive, 1), 2),
    perf_5d_pct: round(momentumPct(closesWithLive, 5), 2),
    perf_20d_pct: round(momentumPct(closesWithLive, 20), 2),
    perf_63d_pct: round(perf63, 2),
    perf_126d_pct: round(momentumPct(closesWithLive, 126), 2),
    perf_252d_pct: round(momentumPct(closesWithLive, 252), 2),
    mom_12m_1m_pct: round(momentumPct(closesWithLive, 231, 21), 2),
    sma20: round(sma20, 2),
    sma50: round(sma50, 2),
    sma200: round(sma200, 2),
    ema9: round(ema9, 2),
    ema21: round(ema21, 2),
    above_sma50: sma50 !== null ? price > sma50 : null,
    above_sma200: sma200 !== null ? price > sma200 : null,
    rsi2: round(rsi2, 1),
    rsi14: round(rsi14, 1),
    atr14: round(atr14, 2),
    atr_pct: atr14 && price > 0 ? round((atr14 / price) * 100, 2) : null,
    vol21_ann_pct: vol21 !== null ? round(vol21 * 100, 1) : null,
    vol63_ann_pct: vol63 !== null ? round(vol63 * 100, 1) : null,
    rs_vs_spy_63d_pct: perf63 !== null && spy63 !== null ? round(perf63 - spy63, 2) : null,
    rs_rating: null, // rempli par computeCrossSectionalRanks
    beta_60d: beta,
    alpha_60d_ann_pct: alphaAnnPct,
    high_52w: round(high52w, 2),
    dist_high_52w_pct: high52w > 0 ? round(((price - high52w) / high52w) * 100, 2) : null,
    donchian20_high: round(dc20.high, 2),
    donchian20_low: round(dc20.low, 2),
    obv_trend: obvTrend(bars, 20),
    adv20_usd: Math.round(adv20Usd),
    bars_count: bars.length
  };
}

export function computeCrossSectionalRanks(metricsMap = {}) {
  const entries = Object.entries(metricsMap)
    .map(([sym, m]) => {
      const score = (Number(m?.perf_63d_pct ?? 0) * 0.4)
        + (Number(m?.perf_126d_pct ?? m?.perf_63d_pct ?? 0) * 0.35)
        + (Number(m?.perf_20d_pct ?? 0) * 0.25);
      return { sym, score };
    })
    .sort((a, b) => a.score - b.score);

  const n = entries.length;
  entries.forEach((e, idx) => {
    const pctRank = n > 1 ? Math.round((idx / (n - 1)) * 98) + 1 : 50;
    if (metricsMap[e.sym]) metricsMap[e.sym].rs_rating = pctRank;
  });
  return metricsMap;
}

export function computeMacroSnapshot(macroSnap = {}, barsMap = {}, metricsMap = {}) {
  const macroSyms = ['SPY', 'QQQ', 'IWM', 'VIXY', 'TLT', 'HYG', 'SMH', 'GLD'];
  const spyCloses = (barsMap.SPY || []).map(b => Number(b.c));
  const barometers = {};
  for (const sym of macroSyms) {
    const livePx = Number(macroSnap?.[sym]?.latestTrade?.p || macroSnap?.[sym]?.dailyBar?.c || 0);
    barometers[sym] = computeSymbolMetrics(barsMap[sym] || [], livePx || null, spyCloses);
  }
  const all = Object.values(metricsMap).filter(Boolean);
  const above50 = all.filter(m => m.above_sma50 === true).length;
  const above200 = all.filter(m => m.above_sma200 === true).length;
  return {
    barometers,
    universe_count: all.length,
    breadth_sma50_pct: all.length > 0 ? round((above50 / all.length) * 100, 1) : null,
    breadth_sma200_pct: all.length > 0 ? round((above200 / all.length) * 100, 1) : null
  };
}
