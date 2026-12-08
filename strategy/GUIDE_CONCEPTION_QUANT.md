# 🧭 Guide de Conception Quant & Grandes Lignes — PetitGateauTrading

Ce guide rassemble **les grandes lignes d'orientation, les archétypes créatifs et les leçons empiriques ML4T** pour vous aider (vous et votre IA) à concevoir **votre propre stratégie boursière** robuste, sans tomber dans les pièges classiques du trading algorithmique.

> 🎯 **Philosophie :** aucune stratégie n'est imposée. Vous êtes libre d'inventer, de mixer ou de partir d'une feuille blanche — ces repères servent uniquement de boussole pour que votre idée survive à la réalité des marchés.

---

## 1. Six Grandes Pistes d'Inspiration (à mixer librement)

| # | Archétype | Idée centrale | Ressources clés du kit | Cadence typique |
|:-:|-----------|---------------|------------------------|-----------------|
| **1** | ✨ **Feuille blanche** | Votre intuition personnelle, règle originale ou combinaison inédite. | Toutes (`ctx.*`) | Libre |
| **2** | 🛡️ **All-Weather Deux-Poches (Core / Satellite)** | Un socle défensif multi-actifs (ex. `SPY` + `QQQ` + `GLD`) rééquilibré rarement + une poche satellite d'actions leaders au-dessus de leur tendance long terme. | `macro.barometers`, `indicators`, `SMA200`, `RS Rating` | Trimestrielle (socle) + Hebdo/Swing (satellite) |
| **3** | 🚀 **Dual-Engine Momentum & Tranchage** | Un moteur ETFs macro (momentum absolu & relatif) + une poche actions multi-facteurs (Momentum + Qualité de tendance + faible volatilité), avec rééquilibrage progressif par tranches hebdomadaires pour lisser le timing. | `mom_12m_1m_pct`, `perf_63d/126d`, `vol63_ann_pct`, `ctx.state` | Hebdomadaire (tranchée) |
| **4** | 🏛️ **Qualité & Fondamentaux SEC EDGAR** | Filtrer d'abord les entreprises réellement solides (croissance CA/EPS, marges opérationnelles, Free Cash Flow positif, dette maîtrisée) puis ne rentrer que lorsque la tendance technique confirme. | `fundamentalsMap`, `earningsMap`, `above_sma200` | Mensuelle / Hebdomadaire |
| **5** | 🧭 **Rotation Macro & Bouclier Volatilité** | 100 % ETFs liquides (`SPY`, `QQQ`, `IWM`, `SMH`, `TLT`, `HYG`, `GLD`), exposition modulée par la volatilité réalisée (`VIXY`, `vol21`) et le `Breadth` du marché, refuge Or / Obligations / Cash en Bear Market. | `macro.barometers`, `breadth_sma50/200_pct` | Hebdomadaire / Mensuelle |
| **6** | 🤖 **Hybride Quant + Jugement IA en Séance** | Pré-sélection mathématique stricte (Top candidats), puis appel à votre API IA (`ctx.ai`) pour analyser les actualités Benzinga 36h et le calendrier Earnings Finnhub (rôle de *veto*, de *re-ranking* ou de comité de conviction), avec **fallback quantitatif obligatoire** si l'API est indisponible. | `indicators`, `newsMap`, `earningsMap`, `ctx.ai` | Swing / Hebdomadaire |

---

## 2. Les 7 Leçons Empiriques à Injecter dans Votre Conception

Ces enseignements proviennent de backtests multi-régimes (2021–2026) et d'audits ML4T (*Machine Learning for Trading*) sur marchés US :

1. **Méfiez-vous de la sur-rotation et des frais cachés :**
   - Vendre un ETF ou un leader au moindre soubresaut pour financer un autre titre détruit silencieusement la performance en frais, slippage et fiscalité.
   - *Remède :* privilégiez une **cadence posée** (hebdomadaire, tranchée ou mensuelle), des **bandes de tolérance (deadband)** (ex. ne rééquilibrer que si l'écart dépasse `±4 % à ±6 %`) et un **Rank Buffer** (ex. acheter dans le Top 8, ne vendre que si le titre sort du Top 20).

2. **Protégez-vous du « whipsaw » (stops trop serrés) :**
   - Sur des actions de croissance volatiles, un stop fixe serré (`-4 %` ou `-5 %`) se fait déclencher par le bruit normal avant le vrai mouvement.
   - *Remède :* calibrez les stops sur la volatilité réelle (**`2,5× à 3,5× ATR14`** ou stop catastrophe large `-15 % / -18 %` couplé à une sortie par perte de tendance / rang).

3. **Respectez la tendance & méfiez-vous des faux rebonds :**
   - Acheter sous `SMA200` ou parier sur un rebond en V trop précoce dans un marché nerveux (volatilité moyenne/haute) expose aux « couteaux qui tombent ».
   - *Remède :* exigez une confirmation de tendance (`Prix > SMA200`, `Mom_6m > 0`) ou encadrez tout mean-reversion par un régime macro clair et une taille réduite.

4. **Diversifiez contre « l'effet papillon » :**
   - Un portefeuille ultra-concentré (3 à 5 actions) est très sensible au choix exact des titres et au biais du survivant.
   - *Remède :* visez souvent **8 à 15 lignes** (ou un socle ETFs diversifié) avec un **plafond sectoriel** (ex. `35 % à 45 %` max sur la Technologie) et une pondération ajustée au risque (`1 / volatilité` ou `1 / sqrt(volatilité)`).

5. **Préparez un vrai plan Bear Market :**
   - Un krach peut être brutal (choc journalier) **ou** lent et rampant (comme 2022).
   - *Remède :* combinez la tendance de `SPY` avec le **`Breadth` interne** (`breadth_sma200_pct`) et/ou le ciblage de volatilité pour réduire graduellement l'exposition actions et basculer vers un actif refuge (`GLD`, `TLT` si en tendance haussière) ou du **Cash USD**.

6. **Rigueur scientifique ML4T contre le sur-ajustement (Overfitting) :**
   - **Peu de paramètres :** une bonne stratégie s'explique en 5 phrases claires. Plus vous empilez de seuils magiques, plus le backtest ment.
   - **Zéro Look-Ahead :** décision sur clôture `J` → exécution à l'ouverture `J+1`.
   - **Regardez au-delà du rendement total :** vérifiez le **Sharpe par régime de volatilité** (`low_vol` / `mid_vol` / `high_vol`), le **Max Drawdown**, le **Turnover**, et le **Deflated Sharpe Ratio (DSR)**.
   - **Paper Trading Gate :** validez toujours en Paper Trading réel (**au moins 4 semaines**) avant d'envisager la moindre bascule en capital réel.

7. **Pièges techniques connus dans le code JS/Python :**
   - **Piège JavaScript `0 || fallback` :** ne jamais écrire `breadth || 60` ! Si le marché s'effondre et que `breadth = 0`, `0` est falsy en JS et serait remplacé par `60`. Utilisez toujours l'opérateur **nullish coalescing `??`** (`ctx.macro?.breadth_sma200_pct ?? 60`).
   - **100 % Cash-Only :** le moteur bloque tout levier (`maxGrossLeverage = 1.0`), toute vente à découvert (`allowShort = false`) et conserve un buffer de cash (`2 %`).
   - **Résilience IA :** si votre stratégie appelle `ctx.ai`, prévoyez toujours un **fallback mathématique déterministe** si l'API IA répond en erreur ou timeout.

---

## 3. Méthode de Travail en 5 Phases avec Votre IA (Protocole ML4T + Mémoire GitHub)

1. **Phase 1 — Exploration & Interview :** partagez vos idées, votre horizon et vos envies ; laissez l'IA vous poser des questions ciblées et vulgariser chaque notion avant de coder.
2. **Phase 2 — Fiche d'Architecture (`SPEC`) :** faites rédiger les règles précises en français et demandez à l'IA de **critiquer votre propre stratégie** selon les principes ML4T (frais, biais du survivant, fuite temporelle, scénarios de krach, sur-ajustement).
3. **Phase 3 — Génération Dual (`JS` + `Python`) :** générez `strategy/my_strategy.mjs` et `backtest/my_strategy_backtest.py` en stricte parité logique, puis vérifiez avec `node cloudrun/selftest.mjs`.
4. **Phase 4 — Boucle Audit Backtest ML4T :** lancez `python3 backtest/my_strategy_backtest.py`, collez le rapport dans votre IA, et n'apportez que des ajustements structurels justifiés économiquement (jamais de « courbe-fitting »).
5. **Phase 5 — Carnet de Bord sur GitHub (`docs/project_notes/`) :** archivez automatiquement votre stratégie, vos résultats de backtest et vos retours d'expérience dans `decisions.md`, `issues.md` et `bugs.md` (sans jamais écrire de clés API) pour garder une mémoire vivante à chaque évolution !
