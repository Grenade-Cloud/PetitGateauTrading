# Moteur de backtest et diagnostics ML4T (`backtest/`)

Avant de laisser votre stratégie tourner en Paper Trading sur Google Cloud Run, vous pouvez la tester sur 5 ans d'historique réel (actions US consolidées Alpaca SIP, ajustées des splits et dividendes) sans aucune dépendance Python externe.

## Contenu du dossier

| Fichier | Rôle |
|---------|------|
| [`engine.py`](engine.py) | Téléchargement et cache local des barres Alpaca SIP, boîte à outils d'indicateurs et simulateur événementiel 100 % Cash-Only sans biais d'anticipation (signaux à la clôture J, exécution à l'ouverture J+1, frais 16 bps aller-retour, gestion des stop-loss sur Low intraday) |
| [`ml4t_diagnostics.py`](ml4t_diagnostics.py) | Diagnostics quantitatifs : CAGR, Sharpe, Sortino, Calmar, Max Drawdown, VaR/CVaR 95 %, Alpha/Beta face au S&P 500 et au Nasdaq 100, performance par régime de volatilité, Probabilistic Sharpe Ratio (PSR), Deflated Sharpe Ratio (DSR) et CSCV / PBO (probabilité de surapprentissage) |
| [`my_strategy_backtest.py`](my_strategy_backtest.py) | Canevas vierge où placer la version Python de la stratégie conçue avec votre IA |

## Lancer votre premier backtest (2 minutes)

1. Vérifiez que vos clés Alpaca Paper sont renseignées dans `.env` à la racine du projet.
2. Demandez à votre IA (via [`strategy/PROMPT_CREER_MA_STRATEGIE.md`](../strategy/PROMPT_CREER_MA_STRATEGIE.md)) de remplir `backtest/my_strategy_backtest.py`.
3. Exécutez dans Google Cloud Shell ou sur votre PC avec Python 3 :

```bash
python3 backtest/my_strategy_backtest.py
```

La première exécution dure environ 20 secondes : elle télécharge plus de 5 ans de données pour les 72 actions et les 8 baromètres macro, puis les met en cache dans `backtest/data/bars_5y_sip.json` (ignoré par Git). Les exécutions suivantes lisent directement ce cache local et prennent moins d'une seconde.

> Si vous testez 10 variantes de paramètres, passez `n_trials=10` dans `compute_full_diagnostics(result, n_trials=10)` pour vérifier que le Deflated Sharpe Ratio (DSR) reste significatif.
