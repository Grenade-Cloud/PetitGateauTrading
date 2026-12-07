#!/usr/bin/env node
// ============================================================================
// CHECK-UP PRÉ-VOL — PetitGateauTrading
// Vérifie en 5 secondes avant déploiement :
//   1. Validité de strategy/my_strategy.mjs
//   2. Connexion Alpaca (compte Paper, solde, horloge US)
//   3. Connexion de votre fournisseur IA (ping léger)
//   4. Validité de votre Webhook Discord (optionnel : --ping-discord)
// Usage : node scripts/test_local.mjs [--ping-discord]
// ============================================================================

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadUserStrategy } from '../cloudrun/strategy_runtime.mjs';
import { resolveAiConfig, generateText } from '../cloudrun/llm_provider.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');

// Chargement simple de .env s'il existe à la racine
const envPath = path.join(ROOT, '.env');
if (fs.existsSync(envPath)) {
  const lines = fs.readFileSync(envPath, 'utf8').split(/\r?\n/);
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq <= 0) continue;
    const key = line.slice(0, eq).trim();
    let val = line.slice(eq + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    if (!process.env[key]) process.env[key] = val;
  }
  console.log('📄 Fichier .env chargé.');
}

const pingDiscord = process.argv.includes('--ping-discord');
let hasError = false;

console.log('\n=== 1. VALIDATION DE VOTRE MODULE STRATÉGIE ===');
let userStrategy;
try {
  userStrategy = await loadUserStrategy(path.join(ROOT, 'strategy/my_strategy.mjs'), process.env);
  console.log(`✅ Stratégie valide : "${userStrategy.meta.name}" (auteur : ${userStrategy.meta.author})`);
  console.log(`   Portefeuilles : ${userStrategy.portfolios.map(p => p.id).join(', ')}`);
  console.log(`   Kill Switch   : Jour ${userStrategy.riskGuard.maxDailyLossPct}% | YELLOW ${userStrategy.riskGuard.yellowDrawdownPct}% | HALT ${userStrategy.riskGuard.maxDrawdownHaltPct}%`);
} catch (e) {
  console.error(`❌ Erreur strategy/my_strategy.mjs : ${e.message}`);
  process.exit(1);
}

console.log('\n=== 2. TEST CONNEXION ALPACA ===');
const alpacaUrl = process.env.ALPACA_TRADING_URL || 'https://paper-api.alpaca.markets';
if (!alpacaUrl.includes('paper-api')) {
  console.warn('⚠️  ATTENTION : ALPACA_TRADING_URL ne pointe PAS vers paper-api.alpaca.markets !');
}
const activePortfolios = userStrategy.portfolios.filter(p => p.alpacaKey && p.alpacaSecret);
if (activePortfolios.length === 0) {
  console.error('❌ Aucune clé Alpaca trouvée. Vérifiez ALPACA_API_KEY_ID et ALPACA_API_SECRET_KEY dans .env.');
  hasError = true;
} else {
  for (const p of activePortfolios) {
    try {
      const headers = { 'APCA-API-KEY-ID': p.alpacaKey, 'APCA-API-SECRET-KEY': p.alpacaSecret };
      const [accRes, clkRes] = await Promise.all([
        fetch(`${alpacaUrl}/v2/account`, { headers, signal: AbortSignal.timeout(10000) }),
        fetch(`${alpacaUrl}/v2/clock`, { headers, signal: AbortSignal.timeout(10000) })
      ]);
      if (!accRes.ok) throw new Error(`HTTP ${accRes.status} sur /v2/account`);
      const acc = await accRes.json();
      const clk = clkRes.ok ? await clkRes.json() : {};
      console.log(`✅ [${p.id}] Connecté (${alpacaUrl.includes('paper') ? 'PAPER' : 'LIVE'}) | Statut=${acc.status} | Equity=$${Number(acc.equity).toFixed(2)} | Cash=$${Number(acc.cash).toFixed(2)} | Marché US=${clk.is_open ? 'OUVERT' : 'FERMÉ'}`);
    } catch (e) {
      console.error(`❌ [${p.id}] Échec Alpaca : ${e.message}`);
      hasError = true;
    }
  }
}

console.log('\n=== 3. TEST FOURNISSEUR IA ===');
const aiCfg = resolveAiConfig(process.env);
if (!aiCfg.enabled) {
  console.log(`ℹ️  Mode sans IA actif (provider=${aiCfg.provider}). Votre stratégie tournera en 100% mathématique (0 €).`);
} else {
  console.log(`🔎 Fournisseur détecté : ${aiCfg.provider} | Modèles : ${aiCfg.models.join(' -> ')}`);
  const ping = await generateText({
    prompt: 'Réponds uniquement par le mot OK.',
    temperature: 0,
    maxTokens: 20,
    tag: 'CHECK',
    timeoutMs: 15000
  });
  if (ping.ok) {
    console.log(`✅ IA opérationnelle via ${ping.model} (réponse : "${ping.text.slice(0, 40)}")`);
  } else {
    console.error(`❌ Impossible de joindre ${aiCfg.provider}. Vérifiez votre clé API et vos crédits.`);
    hasError = true;
  }
}

console.log('\n=== 4. TEST WEBHOOK DISCORD ===');
const webhooks = [...new Set(activePortfolios.map(p => p.discordWebhook).filter(Boolean))];
if (webhooks.length === 0) {
  console.warn('⚠️  Aucun DISCORD_WEBHOOK_URL renseigné (les alertes Discord seront désactivées).');
} else if (!pingDiscord) {
  console.log(`✅ ${webhooks.length} webhook(s) Discord configuré(s). Lancez avec --ping-discord pour envoyer un message test.`);
} else {
  for (const url of webhooks) {
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          username: 'PetitGateauTrading — Check-Up',
          embeds: [{
            title: '✅ Connexion PetitGateauTrading réussie !',
            description: `Stratégie active : **${userStrategy.meta.name}**\nFournisseur IA : \`${aiCfg.provider}\`\nPrêt pour le déploiement sur Google Cloud Run.`,
            color: 3066993,
            timestamp: new Date().toISOString()
          }]
        }),
        signal: AbortSignal.timeout(10000)
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      console.log('✅ Message test envoyé sur Discord !');
    } catch (e) {
      console.error(`❌ Échec Webhook Discord : ${e.message}`);
      hasError = true;
    }
  }
}

console.log('\n' + (hasError
  ? '🚨 Check-up terminé avec erreur(s) — corrigez les points ❌ avant de déployer.'
  : '🎉 TOUT EST AU VERT ! Vous pouvez lancer ./scripts/deploy_gcp.sh dans Google Cloud Shell.'));
process.exit(hasError ? 1 : 0);
