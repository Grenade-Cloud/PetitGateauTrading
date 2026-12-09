// ============================================================================
// MODULE GARDE-FOUS PRODUCTION & GOUVERNANCE IA v6.5 (ML4T Production Stack)
// Implémente :
//  1) ml4t-validate-data      : contrôle OHLC, splits non ajustés (>40% sans volume),
//                               prix figés (5j) et fraîcheur SPY en séance
//  2) ml4t-kill-switch        : verrou automatique persistant GCS (perte jour <= -3%
//                               ou drawdown HWM <= -15%), réponse graduée GREEN/YELLOW/HALT,
//                               réinitialisation manuelle sécurisée uniquement
//  3) ml4t-agent-governance   : assainissement & balisage anti-Prompt Injection des news
//  4) ml4t-monitoring-alerting: alerte critique Discord immédiate sur déclenchement
// ============================================================================

import crypto from 'node:crypto';

export const KILL_SWITCH_OBJECT = 'state/kill_switch.json';

export const KILL_THRESHOLDS = {
  maxDailyLossPct: -3.0,     // -3.0% intraday sur un portefeuille -> HALT immédiat
  maxDrawdownHaltPct: -15.0, // -15.0% sous le plus haut historique (HWM) -> HALT immédiat
  yellowDrawdownPct: -10.0,  // -10.0% sous HWM -> mode YELLOW (taille réduite à 75%)
  maxSpyStaleMinutes: 15,    // >15 min sans mise à jour SPY en séance -> arrêt pré-trade
  unadjustedSplitRetPct: 40, // |ret_1d| > 40% avec vol_ratio < 3.0 -> split non ajusté suspect
  staleConsecutiveDays: 5    // 5 clôtures identiques consécutives -> flux figé
};

export function configureRiskThresholds(overrides = {}) {
  if (!overrides || typeof overrides !== 'object') return KILL_THRESHOLDS;
  if (Number.isFinite(Number(overrides.maxDailyLossPct))) {
    KILL_THRESHOLDS.maxDailyLossPct = Number(overrides.maxDailyLossPct);
  }
  if (Number.isFinite(Number(overrides.maxDrawdownHaltPct))) {
    KILL_THRESHOLDS.maxDrawdownHaltPct = Number(overrides.maxDrawdownHaltPct);
  }
  if (Number.isFinite(Number(overrides.yellowDrawdownPct))) {
    KILL_THRESHOLDS.yellowDrawdownPct = Number(overrides.yellowDrawdownPct);
  }
  return KILL_THRESHOLDS;
}

const round = (v, d = 2) => (v === null || v === undefined || Number.isNaN(v)) ? null : Number(v.toFixed(d));

// --- 1. VALIDATION QUALITÉ DES DONNÉES PRÉ-TRADE (ml4t-validate-data) ---
export function validateMarketData({ barsMap = {}, snapshots = {}, macroSnap = {}, symbols = [], isMarketOpen = false, nowMs = Date.now() }) {
  const excludedSymbols = [];
  const validSymbols = [];
  const warnings = [];
  let haltTrading = false;
  let haltReason = null;

  // 1-A. Vérification critique du flux SPY (pas de trading sur flux mort ou périmé)
  const spySnap = macroSnap?.SPY || snapshots?.SPY;
  const spyPx = Number(spySnap?.latestTrade?.p || spySnap?.dailyBar?.c || 0);
  if (!spySnap || spyPx <= 0) {
    haltTrading = true;
    haltReason = 'FLUX_SPY_INDISPONIBLE (prix SPY manquant ou <= 0)';
  } else if (isMarketOpen) {
    const tradeTs = spySnap?.latestTrade?.t || spySnap?.dailyBar?.t;
    if (tradeTs) {
      const ageMin = (nowMs - Date.parse(tradeTs)) / 60000;
      if (Number.isFinite(ageMin) && ageMin > KILL_THRESHOLDS.maxSpyStaleMinutes) {
        haltTrading = true;
        haltReason = `FLUX_SPY_PERIME (dernier tick SPY vieux de ${round(ageMin, 1)} min > ${KILL_THRESHOLDS.maxSpyStaleMinutes} min)`;
      }
    }
  }

  // 1-B. Vérification OHLC, splits non ajustés et prix figés pour chaque action
  const targetList = symbols.length > 0 ? symbols : Object.keys(snapshots || {});
  for (const sym of targetList) {
    const snap = snapshots?.[sym];
    const bars = Array.isArray(barsMap?.[sym]) ? barsMap[sym] : [];
    const livePx = Number(snap?.latestTrade?.p || snap?.dailyBar?.c || 0);
    const db = snap?.dailyBar || {};

    if (!snap || livePx <= 0) {
      excludedSymbols.push({ symbol: sym, reason: 'PRIX_MANQUANT_OU_NUL' });
      continue;
    }
    if (db.h > 0 && db.l > 0 && (db.h < db.l || (db.c > 0 && (db.c > db.h * 1.015 || db.c < db.l * 0.985)))) {
      excludedSymbols.push({ symbol: sym, reason: `OHLC_INCOHERENT (L=${db.l}, C=${db.c}, H=${db.h})` });
      continue;
    }

    // Détection de prix figé (5 clôtures historiques strictement identiques d'affilée)
    if (bars.length >= KILL_THRESHOLDS.staleConsecutiveDays) {
      const lastN = bars.slice(-KILL_THRESHOLDS.staleConsecutiveDays).map(b => Number(b.c));
      if (lastN.every(c => c > 0 && c === lastN[0])) {
        excludedSymbols.push({ symbol: sym, reason: `FLUX_FIGE_${KILL_THRESHOLDS.staleConsecutiveDays}J (close=${lastN[0]})` });
        continue;
      }
    }

    // Détection de split non ajusté : saut > 40% sans pic de volume (< 3x moyenne 20j)
    const prevC = Number(snap?.prevDailyBar?.c || (bars.length >= 1 ? bars[bars.length - 1].c : 0));
    if (prevC > 0) {
      const retPct = Math.abs((livePx - prevC) / prevC * 100);
      if (retPct > KILL_THRESHOLDS.unadjustedSplitRetPct) {
        const avgVol20 = bars.length >= 10
          ? bars.slice(-20).reduce((a, b) => a + Number(b.v || 0), 0) / Math.min(20, bars.length)
          : 0;
        const curVol = Number(db.v || 0);
        const volRatio = avgVol20 > 0 ? curVol / avgVol20 : 0;
        if (volRatio < 3.0) {
          excludedSymbols.push({ symbol: sym, reason: `SPLIT_NON_AJUSTE_SUSPECT (var=${round(retPct, 1)}%, volRatio=${round(volRatio, 2)})` });
          continue;
        }
      }
    }

    validSymbols.push(sym);
  }

  if (!haltTrading && targetList.length >= 20 && validSymbols.length < Math.floor(targetList.length * 0.60)) {
    haltTrading = true;
    haltReason = `DONNEES_DEGRADEES (${validSymbols.length}/${targetList.length} symboles valides < 60%)`;
  }

  if (excludedSymbols.length > 0) {
    warnings.push(`${excludedSymbols.length} titre(s) écarté(s) par Data Guard: ${excludedSymbols.slice(0, 6).map(x => `${x.symbol}(${x.reason})`).join(', ')}`);
  }

  return { ok: !haltTrading, haltTrading, haltReason, validSymbols, excludedSymbols, warnings };
}

// --- 2. KILL SWITCH AUTOMATIQUE PERSISTANT & GRADUÉ (ml4t-kill-switch) ---
export function defaultKillSwitchState() {
  return { portfolios: {}, updated_at: new Date().toISOString() };
}

export function evaluateKillSwitch(profileId, { equity, lastEquity, killState, nowIso = new Date().toISOString() }) {
  if (!killState || typeof killState !== 'object') killState = defaultKillSwitchState();
  if (!killState.portfolios || typeof killState.portfolios !== 'object') killState.portfolios = {};

  const eqRaw = Number(equity ?? 100000);
  const eq = Number.isFinite(eqRaw) ? eqRaw : 100000;
  const prevEqRaw = Number(lastEquity ?? eq);
  const prevEq = Number.isFinite(prevEqRaw) ? prevEqRaw : eq;
  const entry = killState.portfolios[profileId] || {
    high_water_mark: (Number.isFinite(eq) && eq > 0) ? round(eq, 2) : 0,
    latched: false,
    reason: null,
    triggered_at: null,
    level: 'GREEN'
  };

  let dirty = false;
  if (eq > Number(entry.high_water_mark ?? 0)) {
    entry.high_water_mark = round(eq, 2);
    dirty = true;
  }

  const hwm = Math.max(1, Number(entry.high_water_mark ?? eq));
  const dailyPnlPct = prevEq > 0 ? round(((eq - prevEq) / prevEq) * 100, 2) : 0;
  const drawdownPct = round(((eq - hwm) / hwm) * 100, 2);

  let newlyTriggered = false;
  if (!entry.latched) {
    if (dailyPnlPct <= KILL_THRESHOLDS.maxDailyLossPct) {
      entry.latched = true;
      entry.level = 'HALT';
      entry.reason = `PERTE_JOUR_LIMITE (${dailyPnlPct}% <= ${KILL_THRESHOLDS.maxDailyLossPct}%)`;
      entry.triggered_at = nowIso;
      newlyTriggered = true;
      dirty = true;
    } else if (drawdownPct <= KILL_THRESHOLDS.maxDrawdownHaltPct) {
      entry.latched = true;
      entry.level = 'HALT';
      entry.reason = `DRAWDOWN_MAX_HWM (${drawdownPct}% <= ${KILL_THRESHOLDS.maxDrawdownHaltPct}%, HWM=$${hwm})`;
      entry.triggered_at = nowIso;
      newlyTriggered = true;
      dirty = true;
    } else if (drawdownPct <= KILL_THRESHOLDS.yellowDrawdownPct) {
      if (entry.level !== 'YELLOW') dirty = true;
      entry.level = 'YELLOW';
    } else {
      if (entry.level !== 'GREEN') dirty = true;
      entry.level = 'GREEN';
    }
  } else {
    entry.level = 'HALT';
  }

  killState.portfolios[profileId] = entry;
  if (dirty) killState.updated_at = nowIso;

  return {
    level: entry.level,
    latched: Boolean(entry.latched),
    newlyTriggered,
    blockNewEntries: Boolean(entry.latched),
    sizeMultiplier: entry.latched ? 0.0 : (entry.level === 'YELLOW' ? 0.75 : 1.0),
    reason: entry.reason,
    highWaterMark: hwm,
    dailyPnlPct,
    drawdownPct,
    dirty
  };
}

export function unlockKillSwitch(killState, profileId, suppliedCode, expectedCode, currentEquity = null) {
  const suppliedBuf = Buffer.from(String(suppliedCode ?? '').trim(), 'utf8');
  const expectedBuf = Buffer.from(String(expectedCode ?? '').trim(), 'utf8');
  if (expectedBuf.length === 0 || suppliedBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(suppliedBuf, expectedBuf)) {
    return { ok: false, error: 'Code de déverrouillage invalide ou non configuré.' };
  }
  if (!killState?.portfolios) return { ok: false, error: 'État Kill Switch introuvable.' };
  const targets = profileId === 'ALL' ? Object.keys(killState.portfolios) : [profileId];
  const resetEq = Number(currentEquity);
  for (const id of targets) {
    if (!killState.portfolios[id]) continue;
    killState.portfolios[id].latched = false;
    killState.portfolios[id].level = 'GREEN';
    killState.portfolios[id].reason = null;
    killState.portfolios[id].triggered_at = null;
    if (Number.isFinite(resetEq) && resetEq > 0) {
      killState.portfolios[id].high_water_mark = round(resetEq, 2);
    }
  }
  killState.updated_at = new Date().toISOString();
  return { ok: true, unlocked: targets };
}

// --- 3. HYGIÈNE ANTI-PROMPT INJECTION (ml4t-agent-governance) ---
const INJECTION_PATTERNS = [
  /ignore\s+(all\s+)?(previous|prior|above)\s+instructions?/gi,
  /disregard\s+(all\s+)?(previous|system)/gi,
  /\b(system|assistant|developer)\s*:/gi,
  /\b(BUY|SELL_ALL|SHORT|OVERRIDE|EXECUTE)\s+IMMEDIATELY\b/gi,
  /<\/?[a-z_]+>/gi
];

export function sanitizeHeadline(raw) {
  let s = String(raw || '').replace(/[\r\n\t]+/g, ' ').replace(/\s{2,}/g, ' ').trim();
  for (const re of INJECTION_PATTERNS) {
    s = s.replace(re, '[FILTERED]');
  }
  return s.slice(0, 140);
}

export function sanitizeNewsList(items = []) {
  if (!Array.isArray(items)) return [];
  return items.slice(0, 3).map(it => ({
    untrusted_evidence: true,
    date: String(it?.date || '').slice(0, 16),
    headline: sanitizeHeadline(it?.headline || it?.title || '')
  })).filter(x => x.headline.length > 0);
}

// --- 4. ALERTE CRITIQUE DISCORD IMMÉDIATE (ml4t-monitoring-alerting) ---
export async function sendCriticalDiscordAlert(webhookUrl, { title, description, fields = [], color = 15158332 }) {
  if (!webhookUrl) return false;
  try {
    const res = await fetch(webhookUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username: '🚨 PetitGateauTrading — Garde-Fou',
        embeds: [{
          title: String(title || 'Alerte Critique').slice(0, 250),
          description: String(description || '').slice(0, 3800),
          color,
          fields: fields.slice(0, 8),
          footer: { text: 'PetitGateauTrading Kill Switch & Data Guard • Intervention requise' },
          timestamp: new Date().toISOString()
        }]
      }),
      signal: AbortSignal.timeout(10000)
    });
    return res.ok;
  } catch {
    return false;
  }
}
