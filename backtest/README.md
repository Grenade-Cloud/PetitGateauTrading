# 📊 Moteur de Backtest & Diagnostics ML4T (`backtest/`)

Avant de laisser votre stratégie tourner en Paper Trading sur Google Cloud Run, vous pouvez la **tester sur 5 ans d'historique réel** (actions US consolidées Alpaca SIP, ajustées des splits et dividendes) avec **zéro dépendance Python externe** !

---

## Contenu du dossier

| Fichier | Rôle |
|---------|------|
| [`engine.py`](engine.py) | Téléchargement & cache local des barres Alpaca SIP + boîte à outils d'indicateurs + simulateur événementiel **100 % Cash-Only sans look-ahead bias** (signaux clôture J → exécution ouverture J+1, frais 16 bps aller-retour, gestion des stop-loss sur Low intraday) |
| [`ml4t_diagnostics.py`](ml4t_diagnostics.py) | Suite complète de diagnostics quantitatifs : CAGR, Sharpe, Sortino, Calmar, Max Drawdown, VaR/CVaR 95 %, Alpha/Beta vs S&P 500 & Nasdaq 100, performance par régime de volatilité, **Probabilistic Sharpe Ratio (PSR)**, **Deflated Sharpe Ratio (DSR)** et **CSCV / PBO** (probabilité de surapprentissage) |
| [`my_strategy_backtest.py`](my_strategy_backtest.py) | Canevas vierge où coller la version Python de la stratégie conçue avec votre IA |

---

## Comment lancer votre premier backtest (2 minutes)

1. Assurez-vous d'avoir renseigné vos clés Alpaca Paper dans `.env` à la racine du projet.
2. Demandez à votre IA (via [`strategy/PROMPT_CREER_MA_STRATEGIE.md`](../strategy/PROMPT_CREER_MA_STRATEGIE.md)) de remplir `backtest/my_strategy_backtest.py`.
3. Exécutez dans Google Cloud Shell (ou sur votre PC avec Python 3) :

```bash
python3 backtest/my_strategy_backtest.py
```

- **1re exécution (~20 secondes)** : télécharge 5+ ans de données historiques pour les 72 actions + 8 baromètres macro et les met en cache dans `backtest/data/bars_5y_sip.json` (ignoré par Git).
- **Exécutions suivantes (< 1 seconde)** : lit directement le cache local pour itérer instantanément !

> 💡 **Bon réflexe anti-surapprentissage** : si vous testez 10 variantes de paramètres, passez `n_trials=10` dans `compute_full_diagnostics(result, n_trials=10)` pour vérifier que votre **Deflated Sharpe Ratio (DSR)** reste significatif !
