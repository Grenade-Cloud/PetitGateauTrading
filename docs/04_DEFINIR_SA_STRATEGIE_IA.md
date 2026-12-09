# Étape 4 : concevoir et backtester votre stratégie avec votre IA

Aucune stratégie n'est prédéfinie dans PetitGateauTrading. Le moteur technique (Alpaca, SEC EDGAR, Finnhub, indicateurs, adaptateur multi-IA, garde-fous, Cloud Run, Discord, backtest Python) est prêt : vous partez d'une feuille blanche pour définir vos propres règles avec l'IA de votre choix.

## 1. Co-créer votre stratégie avec votre IA

Trois méthodes sont disponibles selon votre préférence.

### Option A : dans l'Atelier IA Interactif (recommandé)

1. Ouvrez [`Guide_Interactif_PetitGateauTrading.html`](../Guide_Interactif_PetitGateauTrading.html) dans votre navigateur (ou utilisez la version en ligne) et allez à l'Étape 4.
2. Le fournisseur IA choisi à l'Étape 2 (Gemini, Groq, Mistral, OpenAI, Claude, OpenRouter, DeepSeek...) se connecte directement à l'Atelier.
3. Si vous le souhaitez, cochez une ou plusieurs pistes de départ (*Feuille blanche*, *All-Weather Deux-Poches*, *Dual-Engine & Tranchage*, *Qualité SEC EDGAR*, *Rotation Macro & Bouclier*, *Hybride Quant + Comité IA*). Elles sont combinables.
4. Suivez le parcours en 5 phases avec votre IA :
   - Phase 1 (interview guidée) : l'IA cerne votre style avant d'écrire du code.
   - Phase 2 (fiche SPEC et audit ML4T) : revue des frais, des biais et des risques avant de coder.
   - Phase 3 (génération du code) : création de `strategy/my_strategy.mjs` et `backtest/my_strategy_backtest.py`, disponibles dans l'onglet *Code & Notes GitHub* avec vérification de contrat et téléchargement.
   - Phase 4 (audit backtest ML4T) : vous collez votre résultat sur 5 ans pour ajuster sans sur-apprentissage.
   - Phase 5 (notes GitHub) : l'IA prépare les entrées pour `docs/project_notes/` (`decisions.md`, `issues.md`, `bugs.md`) afin de garder l'historique de vos versions dans votre dépôt privé.

### Option B : en mode Studio Local (`node scripts/studio.mjs`)

Dans votre terminal ou dans Google Cloud Shell :

```bash
node scripts/studio.mjs
```

Ouvrez `http://127.0.0.1:4173` (ou *Aperçu sur le Web > port 4173* dans Cloud Shell). La page détecte le Studio Local et active un proxy IA local (sans problème CORS, en réutilisant votre `.env`), l'enregistrement direct de `strategy/my_strategy.mjs` et `backtest/my_strategy_backtest.py` avec sauvegarde `.bak`, ainsi que l'exécution de `selftest.mjs` et du backtest 5 ans depuis l'interface.

### Option C : dans votre IA externe (Antigravity, ChatGPT, Claude.ai, Cursor, Mistral...)

1. Ouvrez [`strategy/PROMPT_CREER_MA_STRATEGIE.md`](../strategy/PROMPT_CREER_MA_STRATEGIE.md) (ou l'onglet *Prompt complet* du guide HTML) et consultez si besoin [`strategy/GUIDE_CONCEPTION_QUANT.md`](../strategy/GUIDE_CONCEPTION_QUANT.md).
2. Copiez le prompt et collez-le dans votre IA.
3. Suivez les 4 phases pour obtenir `strategy/my_strategy.mjs` et `backtest/my_strategy_backtest.py`.

## 2. Données et outils accessibles dans `evaluateStrategy(ctx)`

Votre fonction `evaluateStrategy(ctx)` dans [`strategy/my_strategy.mjs`](../strategy/my_strategy.mjs) reçoit un objet `ctx` contenant les champs suivants :

| Champ dans `ctx` | Contenu |
|------------------|---------|
| `ctx.account` | `equity`, `lastEquity`, `cash`, `longMarketValue`, `buyingPower` |
| `ctx.positions` | Positions ouvertes (`symbol`, `qty`, `marketValue`, `avgEntryPrice`, `currentPrice`, `unrealizedPlPct`, `weightPct`, `sector`) |
| `ctx.openOrders` / `ctx.recentOrders` | Ordres Alpaca en cours et ordres remplis des 7 derniers jours |
| `ctx.universe` | Liste des tickers surveillés (`symbols`, `sectors`, `source`) |
| `ctx.indicators[sym]` | Plus de 30 indicateurs précalculés : `price`, `perf_1d/5d/20d/63d/126d/252d_pct`, `mom_12m_1m_pct`, `sma20/50/200`, `ema9/21`, `rsi2/14`, `atr14`, `vol21/63_ann_pct`, `rs_rating (1-99)`, `beta_60d`, `alpha_60d_ann_pct`, `donchian20_high/low`, `obv_trend`, `adv20_usd` |
| `ctx.barsMap[sym]` | ~270 séances journalières OHLCV brutes ajustées (Alpaca SIP) |
| `ctx.macro` | Mêmes indicateurs pour les 8 baromètres (`SPY`, `QQQ`, `IWM`, `VIXY`, `TLT`, `HYG`, `SMH`, `GLD`), plus `breadth_sma50_pct` et `breadth_sma200_pct` |
| `ctx.newsMap[sym]` | Actualités Benzinga 36h filtrées contre l'injection de prompt |
| `ctx.fundamentalsMap[sym]` | Bilans officiels SEC EDGAR (10-K/10-Q : croissance CA/EPS, marges, FCF, dette) |
| `ctx.earningsMap[sym]` | Calendrier Finnhub (prochains Earnings < 14j, `imminent_48h`, surprises EPS, consensus) |
| `ctx.killSwitch` | État en direct (`GREEN`, `YELLOW`, `HALT`, drawdown HWM, perte jour) |
| `ctx.state` | Objet JSON persistant sauvegardé sur Google Cloud Storage entre deux cycles |
| `ctx.ai` | `await ctx.ai.generateJson(prompt)` et `await ctx.ai.generateText(prompt)` via votre fournisseur IA |
| `ctx.math` | Fonctions pures (`sma`, `ema`, `rsi`, `atr`, `annualizedVol`, `momentumPct`, `donchian`, `obvTrend`, `betaAlpha`) |

## 3. Backtester votre stratégie sur 5 ans avant de la déployer

Testez toujours votre logique sur l'historique avant de la mettre en ligne :

```bash
# Dans Cloud Shell ou sur votre PC (Python 3 uniquement, 0 pip install) :
python3 backtest/my_strategy_backtest.py
```

Le moteur [`backtest/engine.py`](../backtest/engine.py) télécharge plus de 5 ans de données historiques Alpaca SIP avec vos clés Paper et simule votre stratégie sans biais d'anticipation (signaux calculés à la clôture J, exécution à l'ouverture J+1, frais simulés à 16 bps aller-retour). [`backtest/ml4t_diagnostics.py`](../backtest/ml4t_diagnostics.py) affiche ensuite :

- le rendement cumulé et le CAGR face au S&P 500 (`SPY`) et au Nasdaq 100 (`QQQ`) ;
- le Sharpe, le Sortino, le Calmar, le Max Drawdown, la durée sous l'eau (*Underwater*) et la VaR / CVaR 95 % ;
- l'Alpha, le Beta et la performance par régime de volatilité (`low_vol`, `mid_vol`, `high_vol`) ;
- le PSR et le Deflated Sharpe Ratio (DSR) pour repérer un éventuel surapprentissage.

Les détails sont documentés dans [`backtest/README.md`](../backtest/README.md).

## 4. Valider votre stratégie avant le déploiement Cloud Run

Une fois `strategy/my_strategy.mjs` en place, lancez les tests automatiques :

```bash
node cloudrun/selftest.mjs
```

Cette suite vérifie la syntaxe, les verrous 100 % Cash-Only, le Data Guard, le Kill Switch, le routeur multi-IA et exécute un appel à blanc (*smoke test*) de votre fonction `evaluateStrategy(ctx)`.

Suite : [Étape 5 : déployer gratuitement sur Google Cloud Run](05_GOOGLE_CLOUD_RUN_DEPLOIEMENT.md).
