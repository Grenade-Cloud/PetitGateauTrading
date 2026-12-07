#!/usr/bin/env python3
# ============================================================================
# MON BACKTEST PERSONNEL — PetitGateauTrading (Canevas vierge)
# ============================================================================
# Demandez à votre IA de traduire votre stratégie dans la fonction
# `my_strategy(day_ctx)` ci-dessous, puis exécutez :
#     python3 backtest/my_strategy_backtest.py
# ============================================================================

import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import engine
import ml4t_diagnostics as diag


def my_strategy(day_ctx):
    """
    Appelée à la clôture de chaque séance historique (strictement sans look-ahead).
    Les ordres retournés ici sont exécutés à l'ouverture du lendemain matin !

    Contenu de `day_ctx` :
      - day_ctx['date']      : 'YYYY-MM-DD'
      - day_ctx['cash']      : cash disponible ($)
      - day_ctx['equity']    : valeur totale du portefeuille ($)
      - day_ctx['positions'] : { sym: { qty, avg_entry, entry_date, price, market_value, pl_pct } }
      - day_ctx['history']   : { sym: [{ 'd', 'o', 'h', 'l', 'c', 'v' }, ...] } (jusqu'à aujourd'hui inclus)
      - day_ctx['prices']    : { sym: close_du_jour }
      - day_ctx['sectors']   : { sym: 'Technologie' | ... }
      - day_ctx['state']     : dict persistant libre entre les jours

    Indicateurs disponibles dans `engine` :
      engine.sma(closes, n), engine.ema(closes, n), engine.rsi(closes, n),
      engine.atr(bars, n), engine.annualized_vol(closes, n), engine.momentum_pct(closes, n)

    Format de retour : liste d'ordres :
      - {'action': 'BUY', 'symbol': 'AAPL', 'notional': 10000, 'stop_loss_pct': 8.0, 'reason': '...'}
      - {'action': 'SELL_ALL', 'symbol': 'AAPL', 'reason': '...'}
      - {'action': 'SELL_PARTIAL', 'symbol': 'AAPL', 'sell_pct': 50, 'reason': '...'}
    """
    # PAR DÉFAUT : MODE OBSERVATION (0 ORDRE — 100% CASH)
    # Remplacez le corps de cette fonction par votre stratégie !
    return []


if __name__ == '__main__':
    # 1. Télécharge (1 seule fois) et met en cache 5+ ans de données Alpaca SIP
    bars = engine.fetch_historical_bars(start_date='2021-01-01')

    # 2. Lance le backtest 100% Cash-Only avec frais réalistes (16 bps A/R)
    result = engine.run_backtest(
        bars_by_sym=bars,
        strategy_fn=my_strategy,
        start_date='2021-12-01',
        initial_capital=100000.0,
        fee_rate=0.0008
    )

    # 3. Affiche le rapport institutionnel complet ML4T
    report = diag.compute_full_diagnostics(result, n_trials=1)
    diag.print_diagnostics_report(report, title="BACKTEST — MA STRATÉGIE PERSONNELLE")
