// ============================================================================
// CHARGEUR DE STRATÉGIE UTILISATEUR — PetitGateauTrading
// Charge dynamiquement `strategy/my_strategy.mjs`, valide son contrat,
// impose les garde-fous Cash-Only de sécurité et lie les clés Alpaca / Discord.
// ============================================================================

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const clamp = (v, min, max, fallback) => {
  const n = Number(v);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
};

export function resolveStrategyModulePath(customPath = null, env = process.env) {
  const candidates = [
    customPath,
    env.STRATEGY_MODULE_PATH,
    path.join(__dirname, 'my_strategy.mjs'),
    path.resolve(__dirname, '../strategy/my_strategy.mjs'),
    path.resolve(process.cwd(), 'strategy/my_strategy.mjs'),
    path.resolve(process.cwd(), 'my_strategy.mjs')
  ].filter(Boolean);

  for (const p of candidates) {
    if (fs.existsSync(p)) return p;
  }
  throw new Error(
    `Module strategy/my_strategy.mjs introuvable. Chemins vérifiés : ${candidates.join(', ')}`
  );
}

function bindCredentials(prefix, env = process.env) {
  const p = String(prefix || 'MAIN').trim().toUpperCase();
  if (p === 'MAIN') {
    return {
      alpacaKey: env.ALPACA_API_KEY_ID || env.ALPACA_KEY_MAIN || '',
      alpacaSecret: env.ALPACA_API_SECRET_KEY || env.ALPACA_SECRET_MAIN || '',
      discordWebhook: env.DISCORD_WEBHOOK_MAIN || env.DISCORD_WEBHOOK_URL || '',
      discordChannelId: env.DISCORD_CHANNEL_MAIN || ''
    };
  }
  return {
    alpacaKey: env[`ALPACA_KEY_${p}`] || '',
    alpacaSecret: env[`ALPACA_SECRET_${p}`] || '',
    discordWebhook: env[`DISCORD_WEBHOOK_${p}`] || env.DISCORD_WEBHOOK_URL || '',
    discordChannelId: env[`DISCORD_CHANNEL_${p}`] || ''
  };
}

export function validateStrategyMeta(rawMeta, env = process.env) {
  if (!rawMeta || typeof rawMeta !== 'object') {
    throw new Error('STRATEGY_META manquant ou invalide dans strategy/my_strategy.mjs.');
  }

  const rg = rawMeta.riskGuard || {};
  const maxDailyLossPct = clamp(rg.maxDailyLossPct, -10.0, -0.5, -3.0);
  const maxDrawdownHaltPct = clamp(rg.maxDrawdownHaltPct, -35.0, -3.0, -15.0);
  const yellowDrawdownPct = clamp(
    rg.yellowDrawdownPct,
    maxDrawdownHaltPct + 1.0,
    -1.0,
    Math.max(maxDrawdownHaltPct + 2.0, -10.0)
  );

  const uni = rawMeta.universe || {};
  const universeMode = uni.mode === 'custom' ? 'custom' : 'dynamic_72';
  const customSymbols = Array.isArray(uni.customSymbols)
    ? [...new Set(uni.customSymbols.map(s => String(s || '').trim().toUpperCase()).filter(s => /^[A-Z.]{1,6}$/.test(s)))]
    : [];
  if (universeMode === 'custom' && customSymbols.length < 5) {
    throw new Error('universe.mode="custom" requiert au moins 5 tickers US valides dans customSymbols.');
  }

  const rawPortfolios = Array.isArray(rawMeta.portfolios) && rawMeta.portfolios.length > 0
    ? rawMeta.portfolios
    : [{ id: 'MAIN', envPrefix: 'MAIN', label: 'Mon Portefeuille', shortLabel: 'MON BOT', plainLabel: 'MON BOT' }];

  if (rawPortfolios.length > 5) {
    throw new Error('Maximum 5 portefeuilles autorisés par déploiement.');
  }

  const seenIds = new Set();
  const portfolios = rawPortfolios.map((raw, idx) => {
    const id = String(raw?.id || `BOT_${idx + 1}`).trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '');
    if (!id) throw new Error(`Portefeuille #${idx + 1} : "id" invalide.`);
    if (seenIds.has(id)) throw new Error(`Portefeuille en double : id="${id}".`);
    seenIds.add(id);

    const envPrefix = String(raw?.envPrefix || (idx === 0 ? 'MAIN' : id)).trim().toUpperCase();
    const creds = bindCredentials(envPrefix, env);

    return {
      id,
      envPrefix,
      label: String(raw?.label || `${id} (100% Cash-Only)`),
      shortLabel: String(raw?.shortLabel || id),
      plainLabel: String(raw?.plainLabel || id),
      accentColor: /^#[0-9a-fA-F]{6}$/.test(String(raw?.accentColor || '')) ? raw.accentColor : '#00d4ff',

      // Clés résolues depuis l'environnement (jamais dans le code !)
      alpacaKey: creds.alpacaKey,
      alpacaSecret: creds.alpacaSecret,
      discordWebhook: creds.discordWebhook,
      discordChannelId: creds.discordChannelId,

      // Verrous durs Cash-Only (non contournables)
      allowShort: false,
      maxGrossLeverage: 1.0,
      maxPositions: Math.round(clamp(raw?.maxPositions, 1, 30, 15)),
      maxSinglePositionPct: clamp(raw?.maxSinglePositionPct, 5, 100, 25),
      minOrderNotional: clamp(raw?.minOrderNotional, 100, 10000, 500),
      maxOrdersPerCycle: Math.round(clamp(raw?.maxOrdersPerCycle, 1, 20, 10)),
      minOpenMinutesET: Math.round(clamp(raw?.minOpenMinutesET, 570, 955, 585)),
      buyLimitSlippageBps: Math.round(clamp(raw?.buyLimitSlippageBps, 0, 100, 30))
    };
  });

  return {
    name: String(rawMeta.name || 'Ma Stratégie PetitGateauTrading'),
    author: String(rawMeta.author || 'Utilisateur'),
    description: String(rawMeta.description || 'Stratégie personnalisée en attente de définition.'),
    riskGuard: { maxDailyLossPct, maxDrawdownHaltPct, yellowDrawdownPct },
    universe: { mode: universeMode, customSymbols },
    portfolios
  };
}

export async function loadUserStrategy(customPath = null, env = process.env) {
  const modulePath = resolveStrategyModulePath(customPath, env);
  const mod = await import(pathToFileURL(modulePath).href);
  if (typeof mod.evaluateStrategy !== 'function') {
    throw new Error(`strategy/my_strategy.mjs doit exporter une fonction async evaluateStrategy(ctx).`);
  }
  const meta = validateStrategyMeta(mod.STRATEGY_META, env);
  return {
    modulePath,
    meta,
    portfolios: meta.portfolios,
    riskGuard: meta.riskGuard,
    universe: meta.universe,
    evaluateStrategy: mod.evaluateStrategy
  };
}
