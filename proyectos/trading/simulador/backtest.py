"""Backtest de 'copiar a los mejores': cada mes elige a los N primeros del ranking por rendimiento de 90 días con al
menos M operaciones, usando SOLO datos anteriores a ese mes, y copia sus operaciones cerradas del mes siguiente con un
tamaño fijo, comisiones, retraso de señal y demora de aprobación. Compara contra tener bitcoin sin operar.
Uso: python backtest.py [--db okx.sqlite] [--top 20] [--min-trades 100] [--riesgo 0.02] [--capital 65] [--demora-min 30]"""
import argparse, math, os, sqlite3, sys
import datetime as dt

HERE = os.path.dirname(os.path.abspath(__file__))


def meses(desde, hasta):
    m = dt.date(desde.year, desde.month, 1)
    while m < hasta:
        sig = dt.date(m.year + (m.month // 12), m.month % 12 + 1, 1)
        yield m, sig
        m = sig


def ms(d):
    return int(dt.datetime.combine(d, dt.time()).timestamp() * 1000)


def correr(db, top=20, min_trades=100, riesgo=0.02, capital=65.0, fee_pct=0.1, retraso_min=5, demora_min=30, slippage_pct=0.05):
    con = sqlite3.connect(db)
    fechas = [r[0] for r in con.execute("SELECT DISTINCT fecha FROM traders ORDER BY fecha")]
    if not fechas:
        raise SystemExit("No hay rankings en la base: corré okx_publico.py primero")
    primera = dt.date.fromisoformat(fechas[0]); ultima_pos = con.execute("SELECT MAX(cierra_ms) FROM posiciones").fetchone()[0]
    fin = dt.datetime.fromtimestamp(ultima_pos / 1000).date() if ultima_pos else dt.date.today()
    equity = capital; curva = []; trades = []; pico = capital; dd_max = 0.0
    for m0, m1 in meses(primera + dt.timedelta(days=31), fin):
        # ranking disponible ANTES del mes: el último con fecha < m0
        f = con.execute("SELECT MAX(fecha) FROM traders WHERE fecha < ?", (m0.isoformat(),)).fetchone()[0]
        if not f: continue
        elegidos = [r[0] for r in con.execute("SELECT unique_code FROM traders WHERE fecha=? AND trades>=? ORDER BY pnl_ratio_90d DESC LIMIT ?", (f, min_trades, top))]
        if not elegidos: continue
        q = f"SELECT unique_code, lado, abre_ms, cierra_ms, precio_abre, precio_cierra, apalancamiento FROM posiciones WHERE unique_code IN ({','.join('?' * len(elegidos))}) AND abre_ms>=? AND abre_ms<? AND cierra_ms IS NOT NULL ORDER BY abre_ms"
        for uc, lado, a, c, pa, pc, lev in con.execute(q, (*elegidos, ms(m0), ms(m1))):
            if not pa or not pc: continue
            dur_min = (c - a) / 60000
            if dur_min <= retraso_min + demora_min:   # la señal llega tarde: la operación ya cerró
                continue
            ret = (pc / pa - 1) * (1 if lado == "long" else -1)
            ret -= 2 * fee_pct / 100 + slippage_pct / 100  # comisiones de ida y vuelta y deslizamiento; sin apalancamiento (spot)
            pnl = equity * riesgo * ret
            equity += pnl; pico = max(pico, equity); dd_max = max(dd_max, (pico - equity) / pico)
            trades.append({"mes": m0.isoformat(), "trader": uc, "lado": lado, "ret_pct": round(ret * 100, 3), "pnl": round(pnl, 4)})
        curva.append((m1.isoformat(), round(equity, 2)))
    con.close()
    ganadoras = sum(1 for t in trades if t["pnl"] > 0)
    return {"capital_inicial": capital, "capital_final": round(equity, 2), "retorno_pct": round((equity / capital - 1) * 100, 2), "operaciones": len(trades),
            "acierto_pct": round(100 * ganadoras / len(trades), 1) if trades else None, "drawdown_max_pct": round(dd_max * 100, 2), "curva": curva,
            "advertencia": "Menos de 100 operaciones: el resultado es ruido." if len(trades) < 100 else None}


def btc_hold(db=None, desde=None, hasta=None, precios=None):
    """Referencia: comprar bitcoin y no tocar. precios: lista [(fecha_iso, precio)] (Binance klines públicos en la versión real)."""
    if not precios or len(precios) < 2:
        return None
    return round((precios[-1][1] / precios[0][1] - 1) * 100, 2)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--db", default=os.path.join(HERE, "okx.sqlite")); ap.add_argument("--top", type=int, default=20); ap.add_argument("--min-trades", type=int, default=100)
    ap.add_argument("--riesgo", type=float, default=0.02); ap.add_argument("--capital", type=float, default=65.0); ap.add_argument("--demora-min", type=int, default=30)
    a = ap.parse_args()
    r = correr(a.db, a.top, a.min_trades, a.riesgo, a.capital, demora_min=a.demora_min)
    import json; print(json.dumps(r, ensure_ascii=False, indent=1))


if __name__ == "__main__":
    main()
