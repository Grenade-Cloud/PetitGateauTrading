# Guide de conception quantitatif : PetitGateauTrading

Ce guide rassemble des pistes d'architecture et des leçons empiriques ML4T pour vous aider, avec votre IA, à concevoir votre propre stratégie boursière tout en évitant les erreurs courantes du trading algorithmique.

Aucune stratégie n'est imposée : vous pouvez partir d'une feuille blanche, inventer vos propres règles ou combiner plusieurs approches.

## 1. Six pistes de départ (combinables)

| # | Archétype | Principe | Ressources du kit | Cadence typique |
|:-:|-----------|----------|-------------------|-----------------|
| 1 | Feuille blanche | Votre intuition personnelle, une règle originale ou une combinaison libre. | Toutes (`ctx.*`) | Libre |
| 2 | All-Weather Deux-Poches (Core / Satellite) | Un socle défensif multi-actifs (ex. `SPY`, `QQQ`, `GLD`) rééquilibré rarement, complété par une poche satellite d'actions leaders au-dessus de leur tendance long terme. | `macro.barometers`, `indicators`, `SMA200`, `RS Rating` | Trimestrielle (socle) + Hebdo/Swing (satellite) |
| 3 | Dual-Engine Momentum et Tranchage | Un moteur ETFs macro (momentum absolu et relatif) associé à une poche actions multi-facteurs (momentum, qualité de tendance, faible volatilité), avec rééquilibrage par tranches hebdomadaires pour lisser le timing. | `mom_12m_1m_pct`, `perf_63d/126d`, `vol63_ann_pct`, `ctx.state` | Hebdomadaire (tranchée) |
| 4 | Qualité et fondamentaux SEC EDGAR | Filtrer d'abord les entreprises solides (croissance CA/EPS, marges opérationnelles, Free Cash Flow positif, dette maîtrisée), puis n'entrer que lorsque la tendance technique confirme. | `fundamentalsMap`, `earningsMap`, `above_sma200` | Mensuelle / Hebdomadaire |
| 5 | Rotation Macro et Bouclier Volatilité | 100 % ETFs liquides (`SPY`, `QQQ`, `IWM`, `SMH`, `TLT`, `HYG`, `GLD`), exposition ajustée selon la volatilité réalisée (`VIXY`, `vol21`) et la largeur du marché (`Breadth`), repli sur Or, Obligations ou Cash en marché baissier. | `macro.barometers`, `breadth_sma50/200_pct` | Hebdomadaire / Mensuelle |
| 6 | Hybride Quant et Comité IA en séance | Pré-sélection mathématique des meilleurs candidats, puis appel à votre API IA (`ctx.ai`) pour lire les actualités Benzinga 36h et le calendrier Earnings Finnhub (veto, reclassement ou conviction), avec logique quantitative de secours si l'API est indisponible. | `indicators`, `newsMap`, `earningsMap`, `ctx.ai` | Swing / Hebdomadaire |

## 2. Sept leçons empiriques issues de backtests (2021-2026)

Ces observations proviennent de backtests multi-régimes et d'audits ML4T (*Machine Learning for Trading*) sur le marché américain.

### 1. Limiter la rotation et les frais cachés

Vendre un ETF ou un leader au moindre soubresaut pour acheter un autre titre grignote la performance en frais, slippage et fiscalité. Privilégiez une cadence posée (hebdomadaire, tranchée ou mensuelle), des bandes de tolérance (*deadband*, par exemple ne rééquilibrer que si l'écart dépasse `+-4 % à +-6 %`) et un *Rank Buffer* (acheter dans le Top 8, ne vendre que si le titre sort du Top 20).

### 2. Éviter les stops trop serrés (*whipsaw*)

Sur des actions de croissance volatiles, un stop fixe à `-4 %` ou `-5 %` se déclenche souvent sur le bruit normal du marché avant le vrai mouvement. Calibrez les stops sur la volatilité réelle (`2,5x à 3,5x ATR14`) ou utilisez un stop catastrophe large (`-15 %` à `-18 %`) couplé à une sortie par perte de tendance ou de rang.

### 3. Respecter la tendance et se méfier des faux rebonds

Acheter sous `SMA200` ou parier sur un rebond en V trop tôt dans un marché nerveux (volatilité moyenne ou haute) expose à de lourdes pertes. Exigez une confirmation de tendance (`Prix > SMA200`, `Mom_6m > 0`) ou encadrez tout retour à la moyenne par un régime macro clair et une taille de position réduite.

### 4. Diversifier pour réduire le risque spécifique

Un portefeuille concentré sur 3 à 5 actions dépend trop du choix exact des titres et du biais du survivant. Visez plutôt 8 à 15 lignes (ou un socle d'ETFs) avec un plafond sectoriel (par exemple `35 %` à `45 %` maximum sur la Technologie) et une pondération ajustée au risque (`1 / volatilité` ou `1 / sqrt(volatilité)`).

### 5. Prévoir un plan pour les marchés baissiers

Une baisse peut être brutale ou lente comme en 2022. Combinez la tendance de `SPY` avec la largeur interne (`breadth_sma200_pct`) ou le ciblage de volatilité pour réduire graduellement l'exposition actions et basculer vers un actif refuge (`GLD`, `TLT` si en tendance haussière) ou du Cash USD.

### 6. Appliquer la rigueur ML4T contre le sur-ajustement

- Gardez peu de paramètres : une stratégie lisible tient en 5 phrases. Plus vous empilez de seuils, plus le backtest risque de coller au passé par hasard.
- Respectez l'absence de biais d'anticipation : décision sur la clôture `J`, exécution à l'ouverture `J+1`.
- Ne regardez pas que le rendement total : vérifiez le Sharpe par régime de volatilité (`low_vol`, `mid_vol`, `high_vol`), le Max Drawdown, le Turnover et le Deflated Sharpe Ratio (DSR).
- Validez toujours en Paper Trading réel pendant au moins 4 semaines avant d'envisager l'argent réel.

### 7. Pièges techniques connus dans le code JS/Python

- En JavaScript, n'écrivez jamais `breadth || 60` : si le marché s'effondre et que `breadth = 0`, `0` est considéré comme faux en JS et remplacé par `60`. Utilisez toujours l'opérateur `??` (`ctx.macro?.breadth_sma200_pct ?? 60`).
- Le moteur impose le mode 100 % Cash-Only (`maxGrossLeverage = 1.0`, `allowShort = false`) et conserve un tampon de cash de `2 %`.
- Si votre stratégie appelle `ctx.ai`, prévoyez toujours un comportement mathématique de secours en cas d'erreur ou de timeout de l'API.

## 3. Méthode de travail en 5 phases avec votre IA

1. Phase 1 (exploration et interview) : partagez vos idées, votre horizon et vos contraintes ; laissez l'IA vous poser des questions ciblées et expliquer chaque notion avant de coder.
2. Phase 2 (fiche d'architecture `SPEC`) : faites rédiger les règles précises en français et demandez à l'IA de critiquer votre stratégie selon les critères ML4T (frais, biais du survivant, fuite temporelle, scénarios de baisse, sur-ajustement).
3. Phase 3 (génération JS et Python) : générez `strategy/my_strategy.mjs` et `backtest/my_strategy_backtest.py` avec la même logique, puis vérifiez avec `node cloudrun/selftest.mjs`.
4. Phase 4 (audit du backtest ML4T) : lancez `python3 backtest/my_strategy_backtest.py`, collez le rapport dans votre IA et n'apportez que des ajustements justifiés économiquement.
5. Phase 5 (carnet de bord sur GitHub) : archivez votre stratégie, vos résultats de backtest et vos retours dans `docs/project_notes/` (`decisions.md`, `issues.md`, `bugs.md`), sans jamais y écrire de clés API.
