#!/usr/bin/env python3
# ============================================================================
# DIAGNOSTICS QUANTITATIFS ML4T (OFFLINE) — PetitGateauTrading
# Zéro dépendance externe (Python 3 standard library uniquement).
# Évalue N'IMPORTE QUELLE stratégie backtestée via `backtest/engine.py` :
#  1) Performance & Risque (CAGR, Sharpe, Sortino, Calmar, MaxDD, VaR/CVaR 95%)
#  2) Expositions Marché (Alpha annualisé, Beta vs SPY et QQQ)
#  3) Découpage par Régimes de Volatilité (Low / Mid / High Vol SPY)
#  4) Anti-Surapprentissage : Probabilistic Sharpe (PSR), Deflated Sharpe (DSR),
#     Rank IC Spearman + HAC Newey-West t-stat, CSCV / PBO
# ============================================================================

import itertools
import math


def norm_cdf(x):
    return 0.5 * (1.0 + math.erf(x / math.sqrt(2.0)))


def norm_ppf(p):
    """Approximation Acklam de la fonction quantile normale inverse (<1e-9)."""
    p = min(1.0 - 1e-12, max(1e-12, p))
    a = [-3.969683028665376e+01, 2.209460984245205e+02, -2.759285104469687e+02,
          1.383577518672690e+02, -3.066479806614716e+01, 2.506628277459239e+00]
    b = [-5.447609879822406e+01, 1.615858368580409e+02, -1.556989798598866e+02,
          6.680131188771972e+01, -1.328068155288572e+01]
    c = [-7.784894002430293e-03, -3.223964580411365e-01, -2.400758277161838e+00,
         -2.549732539343734e+00, 4.374664141464968e+00, 2.938163982698783e+00]
    d = [ 7.784695709041462e-03, 3.224671290700398e-01, 2.445134137142996e+00, 3.754408661907416e+00]
    plow, phigh = 0.02425, 1.0 - 0.02425
    if p < plow:
        q = math.sqrt(-2.0 * math.log(p))
        return (((((c[0]*q+c[1])*q+c[2])*q+c[3])*q+c[4])*q+c[5]) / ((((d[0]*q+d[1])*q+d[2])*q+d[3])*q+1.0)
    if p <= phigh:
        q = p - 0.5
        r = q * q
        return (((((a[0]*r+a[1])*r+a[2])*r+a[3])*r+a[4])*r+a[5])*q / (((((b[0]*r+b[1])*r+b[2])*r+b[3])*r+b[4])*r+1.0)
    q = math.sqrt(-2.0 * math.log(1.0 - p))
    return -(((((c[0]*q+c[1])*q+c[2])*q+c[3])*q+c[4])*q+c[5]) / ((((d[0]*q+d[1])*q+d[2])*q+d[3])*q+1.0)


def rank_array(vals):
    n = len(vals)
    order = sorted(range(n), key=lambda i: vals[i])
    ranks = [0.0] * n
    i = 0
    while i < n:
        j = i
        while j + 1 < n and vals[order[j + 1]] == vals[order[i]]:
            j += 1
        avg_r = (i + j) / 2.0 + 1.0
        for k in range(i, j + 1):
            ranks[order[k]] = avg_r
        i = j + 1
    return ranks


def spearman_corr(x, y):
    if len(x) < 10 or len(x) != len(y):
        return None
    rx, ry = rank_array(x), rank_array(y)
    mx, my = sum(rx) / len(rx), sum(ry) / len(ry)
    num = sum((a - mx) * (b - my) for a, b in zip(rx, ry))
    dx = math.sqrt(sum((a - mx) ** 2 for a in rx))
    dy = math.sqrt(sum((b - my) ** 2 for b in ry))
    return 0.0 if (dx == 0 or dy == 0) else num / (dx * dy)


def hac_tstat(series, maxlags=5):
    """Newey-West HAC t-stat pour séries autocorrélées."""
    n = len(series)
    if n < 10:
        return 0.0
    mean = sum(series) / n
    e = [x - mean for x in series]
    lrv = sum(x * x for x in e) / n
    for lag in range(1, min(maxlags + 1, n - 1)):
        w = 1.0 - lag / (maxlags + 1.0)
        cov = sum(e[t] * e[t - lag] for t in range(lag, n)) / n
        lrv += 2.0 * w * cov
    se = math.sqrt(max(1e-12, lrv / n))
    return mean / se


def compute_factor_ic_report(scores_by_date, fwd_returns_by_date, maxlags=5):
    """
    Évalue le pouvoir prédictif d'un facteur cross-sectionnel via Rank IC (Spearman)
    et Newey-West HAC t-stat.
    scores_by_date      : dict { date: { symbol: score } }
    fwd_returns_by_date : dict { date: { symbol: forward_return } }
    """
    common_dates = sorted(set(scores_by_date.keys()) & set(fwd_returns_by_date.keys()))
    ic_series = []
    for d in common_dates:
        s_map = scores_by_date.get(d) or {}
        r_map = fwd_returns_by_date.get(d) or {}
        syms = [s for s in s_map if s in r_map and s_map[s] is not None and r_map[s] is not None]
        if len(syms) < 10:
            continue
        ic = spearman_corr([float(s_map[s]) for s in syms], [float(r_map[s]) for s in syms])
        if ic is not None:
            ic_series.append(ic)
    if len(ic_series) < 5:
        return None
    mean_ic = sum(ic_series) / len(ic_series)
    std_ic = math.sqrt(sum((x - mean_ic) ** 2 for x in ic_series) / max(1, len(ic_series) - 1))
    ic_ir = (mean_ic / std_ic) if std_ic > 1e-12 else 0.0
    t_stat = hac_tstat(ic_series, maxlags=maxlags)
    pos_pct = (sum(1 for x in ic_series if x > 0) / len(ic_series)) * 100.0
    return {
        'n_dates': len(ic_series),
        'mean_ic': round(mean_ic, 4),
        'std_ic': round(std_ic, 4),
        'ic_ir': round(ic_ir, 3),
        'hac_tstat': round(t_stat, 2),
        'positive_ic_pct': round(pos_pct, 1)
    }


def deflated_sharpe_ratio(observed_sr_daily, n_trials, sr_std_daily, n_obs, skew=0.0, kurtosis=3.0):
    """Deflated Sharpe Ratio (Bailey & López de Prado) + Probabilistic Sharpe Ratio."""
    euler = 0.5772156649
    if n_trials <= 1 or sr_std_daily <= 0:
        e_max_sr = 0.0
    else:
        e_max_sr = sr_std_daily * (
            (1.0 - euler) * norm_ppf(1.0 - 1.0 / n_trials)
            + euler * norm_ppf(1.0 - 1.0 / (n_trials * math.e))
        )
    sr_se = math.sqrt(max(1e-12, (1.0 - skew * observed_sr_daily + ((kurtosis - 1.0) / 4.0) * (observed_sr_daily ** 2)) / max(1, n_obs - 1)))
    z = (observed_sr_daily - e_max_sr) / sr_se
    return {
        'dsr_prob': round(norm_cdf(z), 4),
        'psr_prob': round(norm_cdf(observed_sr_daily / sr_se), 4),
        'e_max_sr_ann': round(e_max_sr * math.sqrt(252.0), 3)
    }


def compute_cscv_pbo(variant_returns_matrix, n_blocks=8, embargo=5):
    """
    Combinatorial Symmetric Cross-Validation (CSCV) -> Probability of Backtest Overfitting (PBO).
    variant_returns_matrix : dict { nom_variante: [ret_jour_1, ret_jour_2, ...] }
    """
    names = list(variant_returns_matrix.keys())
    if len(names) < 2:
        return None
    T = min(len(variant_returns_matrix[k]) for k in names)
    block_size = T // n_blocks
    if block_size < 20:
        return None

    blocks = [(i * block_size, (i + 1) * block_size) for i in range(n_blocks)]
    half = n_blocks // 2
    logits = []
    overfit_count = 0

    def sharpe_of(vals):
        if len(vals) < 10:
            return 0.0
        m = sum(vals) / len(vals)
        s = math.sqrt(sum((x - m) ** 2 for x in vals) / max(1, len(vals) - 1))
        return (m / s) * math.sqrt(252.0) if s > 1e-12 else 0.0

    for is_idx in itertools.combinations(range(n_blocks), half):
        is_set = set(is_idx)
        oos_idx = [i for i in range(n_blocks) if i not in is_set]
        oos_set = set(oos_idx)
        is_scores, oos_scores = {}, {}
        for name in names:
            arr = variant_returns_matrix[name]
            is_vals = []
            for bi in is_idx:
                a, b = blocks[bi]
                start = min(b, a + embargo) if (bi - 1) in oos_set else a
                end = max(start, b - embargo) if (bi + 1) in oos_set else b
                is_vals.extend(arr[start:end])
            oos_vals = []
            for bi in oos_idx:
                a, b = blocks[bi]
                oos_vals.extend(arr[a:b])
            is_scores[name] = sharpe_of(is_vals)
            oos_scores[name] = sharpe_of(oos_vals)

        best_is = max(names, key=lambda n: is_scores[n])
        oos_ranks = rank_array([oos_scores[n] for n in names])
        w = oos_ranks[names.index(best_is)] / (len(names) + 1.0)
        if w < 0.5:
            overfit_count += 1
        logits.append(math.log(w / (1.0 - w)))

    return {
        'pbo': round(overfit_count / max(1, len(logits)), 4),
        'n_combinations': len(logits),
        'median_logit': round(sorted(logits)[len(logits) // 2], 3) if logits else 0.0
    }


def _alpha_beta(rets, bench):
    n = min(len(rets), len(bench))
    if n < 20:
        return 0.0, 0.0
    r, b = rets[:n], bench[:n]
    mr, mb = sum(r) / n, sum(b) / n
    cov = sum((r[i] - mr) * (b[i] - mb) for i in range(n)) / n
    var_b = sum((b[i] - mb) ** 2 for i in range(n)) / n
    beta = cov / var_b if var_b > 1e-12 else 0.0
    alpha_ann = (mr - beta * mb) * 252.0 * 100.0
    return round(alpha_ann, 2), round(beta, 2)


def compute_full_diagnostics(result, n_trials=1, sr_std_ann=0.25):
    rets = result.get('daily_returns', [])
    spy_rets = result.get('spy_returns', [])
    qqq_rets = result.get('qqq_returns', [])
    curve = result.get('equity_curve', [])
    n = len(rets)
    if n < 20 or not curve:
        raise ValueError("Historique insuffisant (< 20 séances) pour calculer les diagnostics.")

    init_eq = float(result['initial_capital'])
    final_eq = float(result['final_equity'])
    years = n / 252.0
    total_ret_pct = ((final_eq - init_eq) / init_eq) * 100.0
    if final_eq <= 0:
        cagr_pct = -100.0
    elif years > 0 and init_eq > 0:
        cagr_pct = (((final_eq / init_eq) ** (1.0 / years)) - 1.0) * 100.0
    else:
        cagr_pct = 0.0

    mean_r = sum(rets) / n
    std_r = math.sqrt(sum((x - mean_r) ** 2 for x in rets) / max(1, n - 1))
    vol_ann_pct = std_r * math.sqrt(252.0) * 100.0
    sr_daily = mean_r / std_r if std_r > 1e-12 else 0.0
    sharpe = sr_daily * math.sqrt(252.0)

    downside = [min(0.0, x) for x in rets]
    down_std = math.sqrt(sum(x * x for x in downside) / max(1, n - 1))
    sortino = (mean_r / down_std) * math.sqrt(252.0) if down_std > 1e-12 else 0.0

    # Max Drawdown & Underwater Duration
    peak = init_eq
    max_dd = 0.0
    cur_uw = 0
    max_uw = 0
    for pt in curve:
        eq = pt['equity']
        if eq >= peak:
            peak = eq
            cur_uw = 0
        else:
            dd = (eq - peak) / peak
            if dd < max_dd:
                max_dd = dd
            cur_uw += 1
            if cur_uw > max_uw:
                max_uw = cur_uw
    max_dd_pct = max_dd * 100.0
    calmar = (cagr_pct / abs(max_dd_pct)) if max_dd_pct < -0.01 else 0.0

    # Moments & VaR/CVaR 95%
    s_sorted = sorted(rets)
    idx5 = max(0, int(0.05 * n) - 1)
    var95_pct = s_sorted[idx5] * 100.0
    cvar95_pct = (sum(s_sorted[:idx5 + 1]) / (idx5 + 1)) * 100.0
    skew = (sum((x - mean_r) ** 3 for x in rets) / n) / (std_r ** 3) if std_r > 1e-12 else 0.0
    kurt = (sum((x - mean_r) ** 4 for x in rets) / n) / (std_r ** 4) if std_r > 1e-12 else 3.0

    # Alpha / Beta
    alpha_spy, beta_spy = _alpha_beta(rets, spy_rets)
    alpha_qqq, beta_qqq = _alpha_beta(rets, qqq_rets)

    # Benchmarks cumulés
    spy_tot = (math.prod(1.0 + x for x in spy_rets) - 1.0) * 100.0 if spy_rets else 0.0
    qqq_tot = (math.prod(1.0 + x for x in qqq_rets) - 1.0) * 100.0 if qqq_rets else 0.0

    # Découpage par terciles de volatilité SPY (21j)
    regimes = {'low_vol': [], 'mid_vol': [], 'high_vol': []}
    if len(spy_rets) == n and n > 30:
        vols = []
        for i in range(21, n):
            sl = spy_rets[i - 21:i]
            m = sum(sl) / 21.0
            v = math.sqrt(sum((x - m) ** 2 for x in sl) / 20.0) * math.sqrt(252.0)
            vols.append((i, v))
        sv = sorted(v for _, v in vols)
        t1, t2 = sv[len(sv) // 3], sv[(2 * len(sv)) // 3]
        for i, v in vols:
            bucket = 'low_vol' if v <= t1 else ('mid_vol' if v <= t2 else 'high_vol')
            regimes[bucket].append(rets[i])

    regime_stats = {}
    for k, arr in regimes.items():
        if len(arr) >= 10:
            m = sum(arr) / len(arr)
            s = math.sqrt(sum((x - m) ** 2 for x in arr) / max(1, len(arr) - 1))
            regime_stats[k] = {
                'days': len(arr),
                'ann_ret_pct': round(m * 252.0 * 100.0, 2),
                'sharpe': round((m / s) * math.sqrt(252.0), 2) if s > 1e-12 else 0.0
            }

    dsr = deflated_sharpe_ratio(sr_daily, n_trials, sr_std_ann / math.sqrt(252.0), n, skew, kurt)

    # Métriques d'exécution, coûts & qualité des trades
    trades = result.get('trades', [])
    avg_eq = sum(pt['equity'] for pt in curve) / len(curve) if curve else init_eq
    total_notional = sum(abs(float(t.get('qty', 0)) * float(t.get('price', 0))) for t in trades)
    turnover_ann_pct = ((total_notional / 2.0) / (avg_eq * years)) * 100.0 if (avg_eq > 0 and years > 0) else 0.0
    total_fees_usd = sum(
        float(t['fee']) if 'fee' in t else abs(float(t.get('qty', 0)) * float(t.get('price', 0))) * 0.0008
        for t in trades
    )
    total_fees_bps = (total_fees_usd / avg_eq) * 10000.0 if avg_eq > 0 else 0.0
    invested_pcts = [((pt['equity'] - pt['cash']) / pt['equity']) * 100.0 for pt in curve if pt.get('equity', 0) > 0]
    avg_invested_pct = sum(invested_pcts) / len(invested_pcts) if invested_pcts else 0.0
    closed_trades = [t for t in trades if str(t.get('action', '')).upper() in ('SELL', 'STOP_LOSS')]
    wins = [float(t.get('pnl', 0.0)) for t in closed_trades if float(t.get('pnl', 0.0)) > 0]
    losses = [abs(float(t.get('pnl', 0.0))) for t in closed_trades if float(t.get('pnl', 0.0)) < 0]
    hit_rate_pct = (len(wins) / len(closed_trades)) * 100.0 if closed_trades else 0.0
    gross_profit = sum(wins)
    gross_loss = sum(losses)
    profit_factor = (gross_profit / gross_loss) if gross_loss > 1e-12 else (99.99 if gross_profit > 0 else 0.0)

    return {
        'days': n,
        'start_date': curve[0]['date'],
        'end_date': curve[-1]['date'],
        'total_return_pct': round(total_ret_pct, 2),
        'spy_return_pct': round(spy_tot, 2),
        'qqq_return_pct': round(qqq_tot, 2),
        'cagr_pct': round(cagr_pct, 2),
        'vol_ann_pct': round(vol_ann_pct, 2),
        'sharpe': round(sharpe, 2),
        'sortino': round(sortino, 2),
        'calmar': round(calmar, 2),
        'max_drawdown_pct': round(max_dd_pct, 2),
        'max_underwater_days': max_uw,
        'var_95_daily_pct': round(var95_pct, 2),
        'cvar_95_daily_pct': round(cvar95_pct, 2),
        'skew': round(skew, 2),
        'kurtosis': round(kurt, 2),
        'alpha_vs_spy_ann_pct': alpha_spy,
        'beta_vs_spy': beta_spy,
        'alpha_vs_qqq_ann_pct': alpha_qqq,
        'beta_vs_qqq': beta_qqq,
        'n_trades': len(trades),
        'turnover_ann_pct': round(turnover_ann_pct, 1),
        'total_fees_usd': round(total_fees_usd, 2),
        'total_fees_bps': round(total_fees_bps, 1),
        'avg_invested_pct': round(avg_invested_pct, 1),
        'hit_rate_pct': round(hit_rate_pct, 1),
        'profit_factor': round(profit_factor, 2),
        'psr_prob': dsr['psr_prob'],
        'dsr_prob': dsr['dsr_prob'],
        'e_max_sr_ann': dsr['e_max_sr_ann'],
        'n_trials': n_trials,
        'sr_std_ann': sr_std_ann,
        'regimes': regime_stats
    }


def print_diagnostics_report(diag, title="RAPPORT DIAGNOSTIC ML4T"):
    print("\n" + "=" * 66)
    print(f"  {title}")
    print(f"  Période : {diag['start_date']} -> {diag['end_date']} ({diag['days']} séances)")
    print("=" * 66)
    print(f"  Rendement total   : {diag['total_return_pct']:+.2f}%   (SPY: {diag['spy_return_pct']:+.2f}% | QQQ: {diag['qqq_return_pct']:+.2f}%)")
    print(f"  CAGR annualisé    : {diag['cagr_pct']:+.2f}%   | Volatilité ann. : {diag['vol_ann_pct']:.2f}%")
    print(f"  Sharpe / Sortino  : {diag['sharpe']:.2f} / {diag['sortino']:.2f}   | Calmar : {diag['calmar']:.2f}")
    print(f"  Max Drawdown      : {diag['max_drawdown_pct']:.2f}%   | Max Underwater : {diag['max_underwater_days']} séances")
    print(f"  VaR / CVaR 95% j. : {diag['var_95_daily_pct']:.2f}% / {diag['cvar_95_daily_pct']:.2f}%   | Trades : {diag['n_trades']}")
    print(f"  Turnover ann.     : {diag.get('turnover_ann_pct', 0.0):.1f}%   | Investi moy.   : {diag.get('avg_invested_pct', 0.0):.1f}%")
    print(f"  Frais totaux      : ${diag.get('total_fees_usd', 0.0):,.2f} ({diag.get('total_fees_bps', 0.0):.1f} bps eq. moy.)")
    print(f"  Hit Rate / PF     : {diag.get('hit_rate_pct', 0.0):.1f}% / {diag.get('profit_factor', 0.0):.2f}")
    print(f"  vs S&P 500 (SPY)  : Alpha {diag['alpha_vs_spy_ann_pct']:+.2f}%/an | Beta {diag['beta_vs_spy']:.2f}")
    print(f"  vs Nasdaq (QQQ)   : Alpha {diag['alpha_vs_qqq_ann_pct']:+.2f}%/an | Beta {diag['beta_vs_qqq']:.2f}")
    print(f"  PSR / DSR prob.   : {diag['psr_prob']*100:.1f}% / {diag['dsr_prob']*100:.1f}%   | E[max SR] : {diag.get('e_max_sr_ann', 0.0):.3f}")
    if diag.get('n_trials', 1) > 1 and abs(diag.get('sr_std_ann', 0.25) - 0.25) < 1e-9:
        print(f"  [Note DSR] n_trials={diag['n_trials']} avec sr_std_ann=0.25 par défaut (passez l'écart-type empirique de vos essais si disponible).")
    if diag.get('regimes'):
        print("  --- Par régime de volatilité SPY ---")
        for k, v in diag['regimes'].items():
            print(f"    {k:<10} : {v['days']:3d}j | Ret ann. {v['ann_ret_pct']:+6.2f}% | Sharpe {v['sharpe']:+.2f}")
    print("=" * 66 + "\n")
