// ============================================================================
// MA STRATÉGIE PERSONNELLE — PetitGateauTrading (Canevas vierge)
// ============================================================================
// C'est ICI que vous (et votre IA préférée : ChatGPT, Claude, Gemini, Mistral…)
// allez définir votre propre stratégie de trading !
//
// Par défaut, ce fichier est en mode OBSERVATION (ne passe aucun ordre).
// Pour concevoir votre stratégie de zéro avec votre IA, copiez-collez le prompt
// situé dans : strategy/PROMPT_CREER_MA_STRATEGIE.md
// ============================================================================

export const STRATEGY_META = {
  name: 'Ma Stratégie (À définir)',
  author: 'Mon Prénom',
  description: 'Canevas vierge PetitGateauTrading — aucune règle de trading active tant que vous ne l’avez pas définie avec votre IA.',

  // Garde-fous automatiques du Kill Switch (modifiables dans les bornes sûres)
  riskGuard: {
    maxDailyLossPct: -3.0,     // Pause auto (HALT) si perte séance <= -3%
    maxDrawdownHaltPct: -15.0, // Pause auto (HALT) si drawdown sous plus haut <= -15%
    yellowDrawdownPct: -10.0   // Réduction de taille à 75% si drawdown <= -10%
  },

  // Univers d'actions surveillé :
  // - mode: 'dynamic_72' -> 72 grandes capitalisations US liquides rafraîchies chaque mois
  // - mode: 'custom'     -> votre propre liste de tickers US dans customSymbols (ex: ['AAPL', 'MSFT', ...])
  universe: {
    mode: 'dynamic_72',
    customSymbols: []
  },

  // Un portefeuille par défaut (lié à ALPACA_API_KEY_ID / ALPACA_API_SECRET_KEY)
  // Vous pouvez en ajouter jusqu'à 5 si vous ouvrez plusieurs comptes Paper Alpaca.
  portfolios: [
    {
      id: 'MAIN',
      envPrefix: 'MAIN',
      label: '🧁 MON BOT (100% Cash-Only)',
      shortLabel: '🧁 MON BOT',
      plainLabel: 'MON BOT',
      accentColor: '#00d4ff',
      maxPositions: 12,
      maxSinglePositionPct: 20,  // Max 20% du portefeuille sur une seule ligne
      minOrderNotional: 500,     // Montant minimum d'un ordre ($)
      maxOrdersPerCycle: 6,      // Nombre max d'ordres par cycle de 10 min
      minOpenMinutesET: 585,     // 09h45 heure de New York (15 min après l'ouverture US)
      buyLimitSlippageBps: 30    // Ordres d'achat Limit +0.30% au-dessus du cours live
    }
  ]
};

/**
 * Fonction appelée automatiquement à chaque cycle de marché par `cloudrun/bot.mjs`.
 *
 * @param {object} ctx - Toutes les ressources & données temps réel disponibles :
 *   - ctx.profile          : configuration du portefeuille courant
 *   - ctx.nowET            : { date: 'YYYY-MM-DD', minutesSinceMidnight: number, iso: string }
 *   - ctx.account          : { equity, lastEquity, cash, longMarketValue, buyingPower }
 *   - ctx.positions        : tableau des positions ouvertes Alpaca ({ symbol, qty, marketValue, avgEntryPrice, currentPrice, unrealizedPlPct, weightPct, sector })
 *   - ctx.openOrders       : ordres en cours non encore exécutés sur Alpaca
 *   - ctx.recentOrders     : historique des ordres récents (7 derniers jours)
 *   - ctx.universe         : { symbols: string[], sectors: Record<string, string>, source: string }
 *   - ctx.indicators       : indicateurs précalculés pour chaque action (`price`, `perf_1d_pct`, `perf_5d_pct`, `perf_20d_pct`, `perf_63d_pct`, `perf_126d_pct`, `perf_252d_pct`, `mom_12m_1m_pct`, `sma20`, `sma50`, `sma200`, `ema9`, `ema21`, `above_sma50`, `above_sma200`, `rsi2`, `rsi14`, `atr14`, `atr_pct`, `vol21_ann_pct`, `vol63_ann_pct`, `rs_vs_spy_63d_pct`, `rs_rating`, `beta_60d`, `alpha_60d_ann_pct`, `high_52w`, `dist_high_52w_pct`, `donchian20_high`, `donchian20_low`, `obv_trend`, `adv20_usd`)
 *   - ctx.barsMap          : barres journalières brutes OHLCV (~270 séances SIP ajustées) par symbole
 *   - ctx.macro            : baromètres { SPY, QQQ, IWM, VIXY, TLT, HYG, SMH, GLD } + `breadth_sma50_pct` + `breadth_sma200_pct`
 *   - ctx.newsMap          : actualités Benzinga 36h assainies (anti-prompt injection) par symbole
 *   - ctx.fundamentalsMap  : bilans SEC EDGAR 10-K/10-Q (CA YoY, EPS, marges, FCF, dette) par symbole
 *   - ctx.earningsMap      : calendrier Earnings 14j & surprises EPS Finnhub par symbole
 *   - ctx.killSwitch       : état du Kill Switch ({ level: 'GREEN'|'YELLOW'|'HALT', sizeMultiplier, blockNewEntries, drawdownPct, dailyPnlPct })
 *   - ctx.state            : objet persistant sauvegardé automatiquement sur GCS entre deux cycles (vous pouvez y stocker vos variables)
 *   - ctx.ai               : adaptateur Multi-IA ({ enabled, provider, generateJson(prompt), generateText(prompt, opts) })
 *   - ctx.math             : fonctions pures de `cloudrun/indicators.mjs` (sma, ema, rsi, atr, annualizedVol, momentumPct, donchian, obvTrend, betaAlpha)
 *
 * @returns {Promise<{ market_regime_analysis: string, orders: Array<{ action: 'BUY'|'SELL_ALL'|'SELL_PARTIAL', symbol: string, notional?: number, sell_pct?: number, strategy?: string, reason?: string }> }>}
 */
export async function evaluateStrategy(ctx) {
  // --------------------------------------------------------------------------
  // PAR DÉFAUT : MODE OBSERVATION (0 ORDRE)
  // Remplacez cette fonction par la stratégie conçue avec votre IA !
  // --------------------------------------------------------------------------
  const spy = ctx.macro?.barometers?.SPY;
  const breadth200 = ctx.macro?.breadth_sma200_pct;

  return {
    market_regime_analysis: `Mode observation (aucune stratégie encore codée). SPY=${spy?.price ?? 'N/A'} (${spy?.perf_1d_pct ?? 0}%), Breadth >SMA200=${breadth200 ?? 'N/A'}%, ${ctx.positions.length} position(s), Cash=$${Math.round(ctx.account.cash)}.`,
    orders: []
  };
}
