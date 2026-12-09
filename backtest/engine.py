#!/usr/bin/env python3
# ============================================================================
# MOTEUR DE BACKTEST INSTITUTIONNEL (100% AGNOSTIQUE) — PetitGateauTrading
# Zéro dépendance externe (Python 3 standard library uniquement).
#
# Caractéristiques :
#  - Téléchargement & cache local de 5+ ans de barres journalières Alpaca SIP
#    (ajustées splits & dividendes) avec les clés Paper de VOTRE fichier .env
#  - Zéro biais d'anticipation (No Look-Ahead) :
#      * Signaux calculés à la clôture J -> ordres exécutés à l'ouverture J+1
#      * Stop-loss optionnels exécutés en séance sur le Low (ou Open si gap)
#  - Frais de courtage + slippage réalistes (0.08% par ordre = 16 bps A/R)
#  - 100% Cash-Only strict (zéro levier, zéro marge, zéro cash négatif)
# ============================================================================

import datetime
import json
import math
import os
import urllib.parse
import urllib.request
from collections import defaultdict

SYMBOLS_72 = [
    'NVDA','AVGO','MU','SNDK','ANET','AMD','TSM','MSFT','GOOGL','AAPL','META','AMZN',
    'ORCL','CRM','NOW','ADBE','QCOM','TXN','INTU','PANW',
    'PLTR','CRWD','SNOW','APP','IBM',
    'JPM','V','BAC','SOFI','SCHW','MA','GS','MS','BLK','AXP','COIN',
    'LLY','UNH','MRNA','GEHC','JNJ','ABBV','MRK','TMO','ISRG','VRTX',
    'COST','WMT','NFLX','CMG','TSLA','HD','MCD','DIS','UBER','BKNG','PG',
    'GE','ETN','CAT','RTX','HON','LMT','BA',
    'XOM','CVX','COP','SLB',
    'LIN','SHW','FCX','NEM'
]
MACRO_SYMBOLS = ['SPY', 'QQQ', 'IWM', 'VIXY', 'TLT', 'HYG', 'SMH', 'GLD']
ALL_DEFAULT_SYMBOLS = SYMBOLS_72 + MACRO_SYMBOLS

SECTORS = {
    'NVDA':'Technologie','AVGO':'Technologie','MU':'Technologie','SNDK':'Technologie',
    'ANET':'Technologie','AMD':'Technologie','TSM':'Technologie','MSFT':'Technologie',
    'GOOGL':'Technologie','AAPL':'Technologie','META':'Technologie','AMZN':'Technologie',
    'ORCL':'Technologie','CRM':'Technologie','NOW':'Technologie','ADBE':'Technologie',
    'QCOM':'Technologie','TXN':'Technologie','INTU':'Technologie','PANW':'Technologie',
    'PLTR':'IA/Data','CRWD':'IA/Data','SNOW':'IA/Data','APP':'IA/Data','IBM':'IA/Data',
    'JPM':'Finance','V':'Finance','BAC':'Finance','SOFI':'Finance','SCHW':'Finance',
    'MA':'Finance','GS':'Finance','MS':'Finance','BLK':'Finance','AXP':'Finance','COIN':'Finance',
    'LLY':'Sante','UNH':'Sante','MRNA':'Sante','GEHC':'Sante',
    'JNJ':'Sante','ABBV':'Sante','MRK':'Sante','TMO':'Sante','ISRG':'Sante','VRTX':'Sante',
    'COST':'Consommation','WMT':'Consommation','NFLX':'Consommation','CMG':'Consommation',
    'TSLA':'Consommation','HD':'Consommation','MCD':'Consommation','DIS':'Consommation',
    'UBER':'Consommation','BKNG':'Consommation','PG':'Consommation',
    'GE':'Industriel','ETN':'Industriel','CAT':'Industriel','RTX':'Industriel',
    'HON':'Industriel','LMT':'Industriel','BA':'Industriel',
    'XOM':'Energie','CVX':'Energie','COP':'Energie','SLB':'Energie',
    'LIN':'Chimie','SHW':'Chimie','FCX':'Chimie','NEM':'Chimie',
    'SPY':'Indice','QQQ':'Indice','IWM':'Indice','VIXY':'Volatilite',
    'TLT':'Obligations','HYG':'Credit','SMH':'Semiconducteurs','GLD':'Or'
}


def load_dotenv(env_path=None):
    """Charge automatiquement les variables du fichier .env à la racine du dépôt."""
    if env_path is None:
        env_path = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '.env'))
    if not os.path.exists(env_path):
        return
    with open(env_path, 'r', encoding='utf-8') as f:
        for raw in f:
            line = raw.strip()
            if not line or line.startswith('#') or '=' not in line:
                continue
            k, v = line.split('=', 1)
            k = k.strip()
            v = v.strip().strip('"').strip("'")
            if k and not os.environ.get(k):
                os.environ[k] = v


def fetch_historical_bars(
    api_key=None,
    api_secret=None,
    symbols=None,
    start_date='2021-01-01',
    end_date=None,
    cache_path=None,
    force_refresh=False
):
    """Télécharge et met en cache localement les barres journalières ajustées depuis Alpaca."""
    load_dotenv()
    api_key = api_key or os.environ.get('ALPACA_API_KEY_ID', '')
    api_secret = api_secret or os.environ.get('ALPACA_API_SECRET_KEY', '')
    symbols = list(dict.fromkeys(symbols or ALL_DEFAULT_SYMBOLS))
    if cache_path is None:
        cache_path = os.path.abspath(os.path.join(os.path.dirname(__file__), 'data', 'bars_5y_sip.json'))

    if not force_refresh and os.path.exists(cache_path):
        try:
            with open(cache_path, 'r', encoding='utf-8') as f:
                cached = json.load(f)
            meta = cached.get('_meta') if isinstance(cached, dict) else None
            bars = cached.get('bars') if isinstance(cached, dict) else None
            if (
                isinstance(meta, dict)
                and isinstance(bars, dict)
                and meta.get('adjustment') == 'all'
                and meta.get('start_date') == start_date
                and set(symbols).issubset(set(meta.get('symbols', [])))
                and len(bars) > 0
            ):
                print(f"[CACHE] Chargement des barres historiques depuis {cache_path}")
                return {s: bars[s] for s in symbols if s in bars}
        except Exception:
            pass

    if not api_key or not api_secret:
        raise RuntimeError(
            "Clés Alpaca manquantes ! Renseignez ALPACA_API_KEY_ID et ALPACA_API_SECRET_KEY dans .env."
        )

    if end_date is None:
        end_dt = datetime.datetime.now(datetime.timezone.utc) - datetime.timedelta(minutes=25)
        end_date = end_dt.strftime('%Y-%m-%dT%H:%M:%SZ')

    print(f"[ALPACA] Téléchargement des barres 1Day ({len(symbols)} symboles, depuis {start_date})...")
    headers = {'APCA-API-KEY-ID': api_key, 'APCA-API-SECRET-KEY': api_secret}
    bars_by_sym = defaultdict(list)
    had_error = False

    for i in range(0, len(symbols), 5):
        chunk = symbols[i:i + 5]
        for feed in ('sip', 'iex'):
            try:
                page_token = None
                chunk_bars = defaultdict(list)
                while True:
                    params = {
                        'symbols': ','.join(chunk),
                        'timeframe': '1Day',
                        'start': start_date,
                        'end': end_date,
                        'limit': '10000',
                        'feed': feed,
                        'adjustment': 'all',
                        'sort': 'asc'
                    }
                    if page_token:
                        params['page_token'] = page_token
                    url = 'https://data.alpaca.markets/v2/stocks/bars?' + urllib.parse.urlencode(params)
                    req = urllib.request.Request(url, headers=headers)
                    with urllib.request.urlopen(req, timeout=30) as resp:
                        data = json.loads(resp.read().decode('utf-8'))
                    for s, arr in (data.get('bars') or {}).items():
                        for b in arr:
                            chunk_bars[s].append({
                                'd': b['t'][:10],
                                'o': float(b['o']),
                                'h': float(b['h']),
                                'l': float(b['l']),
                                'c': float(b['c']),
                                'v': float(b.get('v') or 0)
                            })
                    page_token = data.get('next_page_token')
                    if not page_token:
                        break
                for s, arr in chunk_bars.items():
                    bars_by_sym[s].extend(arr)
                break
            except Exception as e:
                if feed == 'iex':
                    had_error = True
                    print(f"[WARN] Échec lot {chunk}: {e}")

    if not had_error and bars_by_sym:
        os.makedirs(os.path.dirname(cache_path), exist_ok=True)
        payload = {
            '_meta': {
                'symbols': symbols,
                'start_date': start_date,
                'adjustment': 'all'
            },
            'bars': dict(bars_by_sym)
        }
        with open(cache_path, 'w', encoding='utf-8') as f:
            json.dump(payload, f)
        print(f"[OK] {len(bars_by_sym)} symboles sauvegardés dans {cache_path}")
    elif had_error:
        print("[WARN] Erreur(s) de téléchargement détectée(s) : cache local non écrasé.")
    return dict(bars_by_sym)


# --- Boîte à outils d'indicateurs purs Python ---
def sma(closes, period):
    if len(closes) < period or period <= 0:
        return None
    return sum(closes[-period:]) / period


def ema(closes, period):
    if len(closes) < period or period <= 0:
        return None
    k = 2.0 / (period + 1.0)
    val = sum(closes[:period]) / period
    for c in closes[period:]:
        val = c * k + val * (1.0 - k)
    return val


def rsi(closes, period=14):
    if len(closes) < period + 1:
        return None
    gains, losses = 0.0, 0.0
    for i in range(1, period + 1):
        d = closes[i] - closes[i - 1]
        if d >= 0:
            gains += d
        else:
            losses -= d
    ag, al = gains / period, losses / period
    for i in range(period + 1, len(closes)):
        d = closes[i] - closes[i - 1]
        ag = (ag * (period - 1) + (d if d > 0 else 0.0)) / period
        al = (al * (period - 1) + (-d if d < 0 else 0.0)) / period
    if ag == 0 and al == 0:
        return 50.0
    if al == 0:
        return 100.0
    return 100.0 - 100.0 / (1.0 + ag / al)


def atr(bars, period=14):
    if len(bars) < period + 1:
        return None
    trs = []
    for i in range(1, len(bars)):
        h, l, pc = bars[i]['h'], bars[i]['l'], bars[i - 1]['c']
        trs.append(max(h - l, abs(h - pc), abs(l - pc)))
    if len(trs) < period:
        return None
    val = sum(trs[:period]) / period
    for tr in trs[period:]:
        val = (val * (period - 1) + tr) / period
    return val


def annualized_vol(closes, period=21):
    if len(closes) < period + 1:
        return None
    rets = [math.log(closes[i] / closes[i - 1]) for i in range(len(closes) - period, len(closes)) if closes[i - 1] > 0 and closes[i] > 0]
    if len(rets) < 5:
        return None
    m = sum(rets) / len(rets)
    var = sum((r - m) ** 2 for r in rets) / max(1, len(rets) - 1)
    return math.sqrt(var * 252.0)


def momentum_pct(closes, lookback, skip_recent=0):
    end_idx = len(closes) - 1 - skip_recent
    start_idx = end_idx - lookback
    if start_idx < 0 or end_idx < 0 or end_idx >= len(closes) or closes[start_idx] <= 0:
        return None
    return ((closes[end_idx] - closes[start_idx]) / closes[start_idx]) * 100.0


def donchian(bars, lookback=20):
    if not bars or len(bars) < lookback or lookback <= 0:
        return {'high': None, 'low': None}
    sl = bars[-lookback:]
    return {
        'high': max(float(b['h']) for b in sl),
        'low': min(float(b['l']) for b in sl)
    }


def obv_trend(bars, lookback=20):
    if not bars or len(bars) < lookback + 2:
        return 'NEUTRAL'
    obv = 0.0
    series = [0.0]
    for i in range(1, len(bars)):
        c = float(bars[i]['c'])
        pc = float(bars[i - 1]['c'])
        v = float(bars[i].get('v') or 0.0)
        if c > pc:
            obv += v
        elif c < pc:
            obv -= v
        series.append(obv)
    cur = series[-1]
    avg = sma(series, lookback)
    if avg is None:
        return 'NEUTRAL'
    if cur > avg * 1.02:
        return 'ACCUMULATION'
    if cur < avg * 0.98:
        return 'DISTRIBUTION'
    return 'NEUTRAL'


def rs_rating(history_by_sym, symbols=None):
    """Calcule le classement relatif cross-sectionnel (1-99) identique à cloudrun/indicators.mjs."""
    macro_set = set(MACRO_SYMBOLS)
    syms = list(symbols) if symbols is not None else [s for s in history_by_sym if s not in macro_set]
    scored = []
    for sym in syms:
        hist = history_by_sym.get(sym) or []
        if len(hist) < 20:
            continue
        closes = [b['c'] for b in hist]
        p20 = momentum_pct(closes, 20)
        p63 = momentum_pct(closes, 63)
        p126 = momentum_pct(closes, 126)
        p63_val = p63 if p63 is not None else 0.0
        p126_val = p126 if p126 is not None else p63_val
        p20_val = p20 if p20 is not None else 0.0
        score = (p63_val * 0.4) + (p126_val * 0.35) + (p20_val * 0.25)
        scored.append((sym, score))
    scored.sort(key=lambda x: x[1])
    n = len(scored)
    ratings = {}
    for idx, (sym, _) in enumerate(scored):
        ratings[sym] = (round((idx / (n - 1)) * 98) + 1) if n > 1 else 50
    return ratings


# --- Moteur de simulation événementiel sans biais d'anticipation ---
def run_backtest(
    bars_by_sym,
    strategy_fn,
    start_date='2021-12-01',
    end_date=None,
    initial_capital=100000.0,
    fee_rate=0.0008,
    cash_safety_mult=0.98,
    min_order_usd=500.0
):
    """
    Exécute une simulation historique 100% Cash-Only sans look-ahead bias :
      - Jour T (clôture) -> appelle `strategy_fn(day_ctx)` qui retourne une liste d'ordres
      - Jour T+1 (ouverture) -> exécute les ordres en attente avec frais `fee_rate`
      - Stops de protection optionnels (`stop_loss_pct` sur les positions) vérifiés sur le Low intraday
    """
    spy_bars = bars_by_sym.get('SPY', [])
    if not spy_bars:
        raise ValueError("Barres SPY introuvables dans bars_by_sym.")

    all_dates = [b['d'] for b in spy_bars]
    by_sym_date = {s: {b['d']: b for b in arr} for s, arr in bars_by_sym.items()}
    sym_history = {s: [] for s in bars_by_sym}

    cash = float(initial_capital)
    positions = {}  # sym -> {qty, avg_entry, entry_date, stop_loss_pct}
    pending_orders = []
    trades = []
    equity_curve = []
    daily_returns = []
    spy_returns = []
    qqq_returns = []
    user_state = {}

    prev_equity = float(initial_capital)
    prev_spy = None
    prev_qqq = None

    for day_idx, date in enumerate(all_dates):
        if end_date and date > end_date:
            break

        # Mettre à jour l'historique disponible jusqu'à aujourd'hui
        today_bars = {}
        for s, dmap in by_sym_date.items():
            b = dmap.get(date)
            if b:
                today_bars[s] = b

        # 1. Exécution à l'OUVERTURE de J des ordres décidés à la clôture J-1 (No Look-Ahead)
        if date >= start_date and pending_orders:
            # Ventes d'abord pour libérer le cash (déduplication par symbole sur la séance)
            seen_syms = set()
            sells = [o for o in pending_orders if str(o.get('action', '')).upper().startswith('SELL')]
            buys = [o for o in pending_orders if str(o.get('action', '')).upper() == 'BUY']

            for ord_ in sells:
                sym = str(ord_.get('symbol', '')).upper()
                if not sym or sym in seen_syms:
                    continue
                b = today_bars.get(sym)
                pos = positions.get(sym)
                if not b or b['o'] <= 0 or b.get('v', 0) <= 0 or not pos or pos['qty'] <= 0:
                    continue
                seen_syms.add(sym)
                px = b['o']
                act = str(ord_.get('action', '')).upper()
                pct = 100.0 if act == 'SELL_ALL' else min(100.0, max(10.0, float(ord_.get('sell_pct', 50.0))))
                sell_qty = pos['qty'] if pct >= 99.0 else max(1, int(pos['qty'] * pct / 100.0))
                gross = sell_qty * px
                fee = gross * fee_rate
                cash += gross - fee
                pnl = (px - pos['avg_entry']) * sell_qty - fee
                trades.append({'date': date, 'action': 'SELL', 'symbol': sym, 'qty': sell_qty, 'price': px, 'fee': round(fee, 4), 'pnl': round(pnl, 2), 'reason': ord_.get('reason', '')})
                pos['qty'] -= sell_qty
                if pos['qty'] <= 0:
                    del positions[sym]

            for ord_ in buys:
                sym = str(ord_.get('symbol', '')).upper()
                if not sym or sym in seen_syms:
                    continue
                b = today_bars.get(sym)
                if not b or b['o'] <= 0 or b.get('v', 0) <= 0:
                    continue
                px = b['o']
                max_spend = max(0.0, cash * cash_safety_mult)
                target = min(float(ord_.get('notional', 0.0)), max_spend)
                qty = int(target / (px * (1.0 + fee_rate)))
                notional = qty * px
                if qty < 1 or notional < min_order_usd:
                    continue
                fee = notional * fee_rate
                if notional + fee > cash:
                    continue
                seen_syms.add(sym)
                cash -= (notional + fee)
                eff_px = px * (1.0 + fee_rate)
                if sym in positions:
                    old = positions[sym]
                    tot_q = old['qty'] + qty
                    old['avg_entry'] = (old['avg_entry'] * old['qty'] + eff_px * qty) / tot_q
                    old['qty'] = tot_q
                    if ord_.get('stop_loss_pct'):
                        old['stop_loss_pct'] = float(ord_['stop_loss_pct'])
                else:
                    positions[sym] = {
                        'qty': qty,
                        'avg_entry': eff_px,
                        'entry_date': date,
                        'stop_loss_pct': float(ord_['stop_loss_pct']) if ord_.get('stop_loss_pct') else None
                    }
                trades.append({'date': date, 'action': 'BUY', 'symbol': sym, 'qty': qty, 'price': px, 'fee': round(fee, 4), 'pnl': 0.0, 'reason': ord_.get('reason', '')})
            pending_orders = []

        # 2. Vérification intraday des stop-loss éventuels (sur Low, ou Open si gap baissier)
        if date >= start_date:
            for sym in list(positions.keys()):
                pos = positions[sym]
                sl = pos.get('stop_loss_pct')
                b = today_bars.get(sym)
                if not sl or not b or b['o'] <= 0 or b.get('v', 0) <= 0:
                    continue
                stop_px = pos['avg_entry'] * (1.0 - abs(sl) / 100.0)
                if b['l'] <= stop_px:
                    exec_px = min(b['o'], stop_px)
                    gross = pos['qty'] * exec_px
                    fee = gross * fee_rate
                    cash += gross - fee
                    pnl = (exec_px - pos['avg_entry']) * pos['qty'] - fee
                    trades.append({'date': date, 'action': 'STOP_LOSS', 'symbol': sym, 'qty': pos['qty'], 'price': exec_px, 'fee': round(fee, 4), 'pnl': round(pnl, 2), 'reason': f'Stop -{abs(sl)}%'})
                    del positions[sym]

        # 3. Ajout des barres clôturées à l'historique (strictement jusqu'à clôture J)
        for s, b in today_bars.items():
            sym_history[s].append(b)

        if date < start_date:
            if 'SPY' in today_bars:
                prev_spy = today_bars['SPY']['c']
            if 'QQQ' in today_bars:
                prev_qqq = today_bars['QQQ']['c']
            continue

        # 4. Valorisation en clôture J
        pos_val = 0.0
        prices_close = {}
        for s, b in today_bars.items():
            prices_close[s] = b['c']
        for sym, pos in positions.items():
            px = prices_close.get(sym) or (sym_history[sym][-1]['c'] if sym_history[sym] else pos['avg_entry'])
            pos_val += pos['qty'] * px
        equity = cash + pos_val

        ret = (equity - prev_equity) / prev_equity if prev_equity > 0 else 0.0
        spy_c = prices_close.get('SPY', prev_spy)
        qqq_c = prices_close.get('QQQ', prev_qqq)
        spy_r = (spy_c - prev_spy) / prev_spy if (prev_spy and spy_c) else 0.0
        qqq_r = (qqq_c - prev_qqq) / prev_qqq if (prev_qqq and qqq_c) else 0.0

        equity_curve.append({'date': date, 'equity': round(equity, 2), 'cash': round(cash, 2), 'n_pos': len(positions), 'spy': spy_c, 'qqq': qqq_c})
        daily_returns.append(ret)
        spy_returns.append(spy_r)
        qqq_returns.append(qqq_r)
        prev_equity = equity
        prev_spy = spy_c
        prev_qqq = qqq_c

        # 5. Appel de VOTRE stratégie à la clôture J -> ordres exécutés demain matin J+1
        macro_set = set(MACRO_SYMBOLS)
        barometers = {}
        for m_sym in MACRO_SYMBOLS:
            m_hist = sym_history.get(m_sym)
            if not m_hist:
                continue
            m_closes = [b['c'] for b in m_hist]
            m_px = m_closes[-1]
            m_s50 = sma(m_closes, 50)
            m_s200 = sma(m_closes, 200)
            m_perf1d = momentum_pct(m_closes, 1)
            barometers[m_sym] = {
                'price': round(m_px, 2),
                'perf_1d_pct': round(m_perf1d, 2) if m_perf1d is not None else None,
                'sma50': round(m_s50, 2) if m_s50 is not None else None,
                'sma200': round(m_s200, 2) if m_s200 is not None else None,
                'above_sma200': (m_px > m_s200) if m_s200 is not None else None
            }
        n_univ = 0
        above50 = 0
        above200 = 0
        for s, hist in sym_history.items():
            if s in macro_set or len(hist) < 20:
                continue
            n_univ += 1
            c_list = [b['c'] for b in hist]
            px_s = c_list[-1]
            s50 = sma(c_list, 50)
            s200 = sma(c_list, 200)
            if s50 is not None and px_s > s50:
                above50 += 1
            if s200 is not None and px_s > s200:
                above200 += 1
        macro = {
            'barometers': barometers,
            'breadth_sma50_pct': round((above50 / n_univ) * 100.0, 1) if n_univ > 0 else None,
            'breadth_sma200_pct': round((above200 / n_univ) * 100.0, 1) if n_univ > 0 else None
        }

        pos_snapshot = {
            sym: {
                'qty': p['qty'],
                'avg_entry': p['avg_entry'],
                'entry_date': p['entry_date'],
                'price': prices_close.get(sym, p['avg_entry']),
                'market_value': p['qty'] * prices_close.get(sym, p['avg_entry']),
                'pl_pct': ((prices_close.get(sym, p['avg_entry']) - p['avg_entry']) / p['avg_entry'] * 100.0) if p['avg_entry'] > 0 else 0.0
            }
            for sym, p in positions.items()
        }
        day_ctx = {
            'date': date,
            'day_idx': day_idx,
            'cash': cash,
            'equity': equity,
            'positions': pos_snapshot,
            'history': sym_history,
            'prices': prices_close,
            'sectors': SECTORS,
            'macro': macro,
            'state': user_state
        }
        orders = strategy_fn(day_ctx) or []
        pending_orders = list(orders)

    return {
        'initial_capital': initial_capital,
        'final_equity': equity_curve[-1]['equity'] if equity_curve else initial_capital,
        'equity_curve': equity_curve,
        'daily_returns': daily_returns,
        'spy_returns': spy_returns,
        'qqq_returns': qqq_returns,
        'trades': trades
    }
