# Étape 4 — Concevoir & Backtester VOTRE stratégie avec votre IA

Dans **PetitGateauTrading**, **aucune stratégie n'est prédéfinie**.
Tout le moteur technique (Alpaca, SEC EDGAR, Finnhub, indicateurs, Multi-IA, garde-fous, Cloud Run, Discord, backtest Python) est prêt : vous partez d'une feuille blanche pour créer **votre propre stratégie** avec l'IA de votre choix !

---

## 1. Co-créer votre stratégie avec votre IA (ChatGPT, Claude, Gemini, Mistral…)

1. Ouvrez **[`strategy/PROMPT_CREER_MA_STRATEGIE.md`](../strategy/PROMPT_CREER_MA_STRATEGIE.md)**.
2. Copiez l'intégralité du prompt (le grand bloc de texte).
3. Collez-le dans votre IA préférée.
4. Répondez aux questions qu'elle vous pose sur **votre** style :
   - Horizon d'investissement (court terme, hebdomadaire, mensuel…)
   - Tolérance au risque & drawdown maximal (seuils du Kill Switch)
   - Sources de signaux souhaitées (technique, fondamental SEC, macro ETFs, news/IA, ou hybride)
   - Univers souhaité (l'univers dynamique de 72 grandes capitalisations US ou votre propre liste de tickers)
   - Appel à votre API IA en séance ou logique 100 % mathématique (0 coût IA)
5. Votre IA va vous produire **deux fichiers complets** :
   - **`strategy/my_strategy.mjs`** → votre stratégie pour le bot temps réel (Alpaca Paper / Cloud Run).
   - **`backtest/my_strategy_backtest.py`** → la version backtest pour la tester sur **5 ans d'historique réel** !

---

## 2. Toutes les données & outils accessibles dans `evaluateStrategy(ctx)`

Votre fonction `evaluateStrategy(ctx)` dans [`strategy/my_strategy.mjs`](../strategy/my_strategy.mjs) reçoit automatiquement un objet `ctx` ultra-complet :

| Champ dans `ctx` | Contenu exact |
|------------------|---------------|
| `ctx.account` | `equity`, `lastEquity`, `cash`, `longMarketValue`, `buyingPower` |
| `ctx.positions` | Positions ouvertes (`symbol`, `qty`, `marketValue`, `avgEntryPrice`, `currentPrice`, `unrealizedPlPct`, `weightPct`, `sector`) |
| `ctx.openOrders` / `ctx.recentOrders` | Ordres Alpaca en cours et ordres remplis des 7 derniers jours |
| `ctx.universe` | Liste des tickers surveillés (`symbols`, `sectors`, `source`) |
| `ctx.indicators[sym]` | 30+ indicateurs précalculés : `price`, `perf_1d/5d/20d/63d/126d/252d_pct`, `mom_12m_1m_pct`, `sma20/50/200`, `ema9/21`, `rsi2/14`, `atr14`, `vol21/63_ann_pct`, `rs_rating (1-99)`, `beta_60d`, `alpha_60d_ann_pct`, `donchian20_high/low`, `obv_trend`, `adv20_usd` |
| `ctx.barsMap[sym]` | ~270 séances journalières OHLCV brutes ajustées (Alpaca SIP) |
| `ctx.macro` | Mêmes indicateurs pour les 8 baromètres (`SPY`, `QQQ`, `IWM`, `VIXY`, `TLT`, `HYG`, `SMH`, `GLD`) + `breadth_sma50_pct` & `breadth_sma200_pct` |
| `ctx.newsMap[sym]` | Actualités Benzinga 36h assainies contre la prompt-injection |
| `ctx.fundamentalsMap[sym]` | Bilans officiels **SEC EDGAR** (10-K/10-Q : croissance CA/EPS, marges, FCF, dette) |
| `ctx.earningsMap[sym]` | Calendrier **Finnhub** (prochains Earnings < 14j, `imminent_48h`, surprises EPS, consensus) |
| `ctx.killSwitch` | État en direct (`GREEN`, `YELLOW`, `HALT`, drawdown HWM, perte jour) |
| `ctx.state` | Objet JSON persistant automatiquement sauvegardé sur Google Cloud Storage entre deux cycles |
| `ctx.ai` | `await ctx.ai.generateJson(prompt)` / `await ctx.ai.generateText(prompt)` via votre fournisseur IA |
| `ctx.math` | Fonctions pures (`sma`, `ema`, `rsi`, `atr`, `annualizedVol`, `momentumPct`, `donchian`, `obvTrend`, `betaAlpha`) |

---

## 3. Backtester votre stratégie sur 5 ans AVANT de la déployer

C'est la meilleure pratique quantitative : ne lancez jamais une stratégie à l'aveugle !

```bash
# Dans Cloud Shell ou sur votre PC (Python 3 uniquement, 0 pip install !) :
python3 backtest/my_strategy_backtest.py
```

Le moteur [`backtest/engine.py`](../backtest/engine.py) télécharge 5+ ans de données historiques Alpaca SIP avec vos clés Paper, simule votre stratégie **sans biais d'anticipation** (*signaux clôture J → exécution ouverture J+1*, frais réalistes 16 bps aller-retour), et [`backtest/ml4t_diagnostics.py`](../backtest/ml4t_diagnostics.py) vous affiche :
- Rendement cumulé & CAGR face au **S&P 500 (`SPY`)** et au **Nasdaq 100 (`QQQ`)**
- **Sharpe**, **Sortino**, **Calmar**, **Max Drawdown**, durée sous l'eau (*Underwater*), **VaR / CVaR 95 %**
- **Alpha & Beta**, performance découpée par régime de volatilité (`low_vol` / `mid_vol` / `high_vol`)
- **PSR & Deflated Sharpe Ratio (DSR)** pour détecter tout surapprentissage !

Consultez [`backtest/README.md`](../backtest/README.md) pour les détails.

---

## 4. Valider votre stratégie avant le déploiement Cloud Run

Une fois votre fichier `strategy/my_strategy.mjs` en place, lancez la suite de tests automatiques :

```bash
node cloudrun/selftest.mjs
```

Elle vérifie la syntaxe, les verrous 100 % Cash-Only, le Data Guard, le Kill Switch, le routeur Multi-IA et exécute un appel à blanc (*smoke test*) de votre fonction `evaluateStrategy(ctx)`.

---

✅ **Étape 4 terminée !** Passez à l'[**Étape 5 — Déployer gratuitement sur Google Cloud Run**](05_GOOGLE_CLOUD_RUN_DEPLOIEMENT.md).
