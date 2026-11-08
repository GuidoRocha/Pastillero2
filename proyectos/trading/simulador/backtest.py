"""Backtest de 'copiar a los mejores': cada mes elige a los N primeros del ranking por rendimiento de 90 días con al
menos M operaciones, usando SOLO datos anteriores a ese mes, y copia sus operaciones cerradas del mes siguiente con un
tamaño fijo, comisiones, retraso de señal y demora de aprobación. Compara contra tener bitcoin sin operar en el mismo
período (velas de velas.sqlite, reales o simuladas) y da un veredicto: le ganó o no, neto de comisiones.
Modelo de entrada: el copiador recién puede comprar retraso+demora minutos después de que el trader abrió, a un precio que
no conocemos (no hay velas intradía). Se acredita solo la fracción del movimiento posterior a ese momento, proporcional
al tiempo que falta hasta el cierre (es la esperanza si el camino entre abrir y cerrar es un puente aleatorio).
`--solo-long` mide lo mismo que hace el agente (spot: solo se copian long); sin la opción, cuenta también los cortos.
Uso: python backtest.py [--db okx.sqlite] [--velas velas.sqlite] [--top 20] [--min-trades 100] [--riesgo 0.02] [--capital 65] [--demora-min 30] [--solo-long]"""
import argparse, math, os, sqlite3, sys
import datetime as dt
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import velas

HERE = os.path.dirname(os.path.abspath(__file__))
VELAS_DB = velas.DB
LADOS = ("long", "short")


def meses(desde, hasta):
    m = dt.date(desde.year, desde.month, 1)
    while m < hasta:
        sig = dt.date(m.year + (m.month // 12), m.month % 12 + 1, 1)
        yield m, sig
        m = sig


def mes_siguiente(fecha):
    """Primer día del mes que sigue a `fecha`: 2026-05-31 -> 2026-06-01, 2026-12-31 -> 2027-01-01."""
    return dt.date(fecha.year + fecha.month // 12, fecha.month % 12 + 1, 1)


def ms(d):
    return int(dt.datetime.combine(d, dt.time()).timestamp() * 1000)


def ultimo_ranking(con, antes_de=None):
    """Fecha (ISO) del último ranking guardado; con `antes_de`, el último con fecha anterior a ese día. None si no hay."""
    if antes_de:
        return con.execute("SELECT MAX(fecha) FROM traders WHERE fecha < ?", (antes_de.isoformat(),)).fetchone()[0]
    return con.execute("SELECT MAX(fecha) FROM traders").fetchone()[0]


def elegir(con, fecha, top=20, min_trades=100):
    """Los `top` primeros del ranking de `fecha` por rendimiento de 90 días con al menos `min_trades` operaciones.
    Es LA consulta de selección: la usan el backtest y el agente, para que midan y copien a los mismos traders."""
    if not fecha:
        return []
    return [r[0] for r in con.execute("SELECT unique_code FROM traders WHERE fecha=? AND trades>=? ORDER BY pnl_ratio_90d DESC LIMIT ?", (fecha, min_trades, top))]


def correr(db, top=20, min_trades=100, riesgo=0.02, capital=65.0, fee_pct=0.1, retraso_min=5, demora_min=30, slippage_pct=0.05, velas_db=VELAS_DB, solo_long=False):
    lados = ("long",) if solo_long else LADOS
    con = sqlite3.connect(db)
    fechas = [r[0] for r in con.execute("SELECT DISTINCT fecha FROM traders ORDER BY fecha")]
    if not fechas:
        raise SystemExit("No hay rankings en la base: corré okx_publico.py primero")
    primera = dt.date.fromisoformat(fechas[0]); ultima_pos = con.execute("SELECT MAX(cierra_ms) FROM posiciones").fetchone()[0]
    fin = dt.datetime.fromtimestamp(ultima_pos / 1000).date() if ultima_pos else dt.date.today()
    equity = capital; curva = []; trades = []; pico = capital; dd_max = 0.0
    inicio_bt = fin_bt = None   # período que de verdad se midió, para comparar contra bitcoin en las mismas fechas
    elegidos_total = sin_posiciones = 0
    espera_min = retraso_min + demora_min   # minutos desde que el trader abre hasta que el copiador puede comprar
    for m0, m1 in meses(mes_siguiente(primera), fin):   # el primer mes medido es el que sigue al primer ranking
        # ranking disponible ANTES del mes: el último con fecha < m0
        elegidos = elegir(con, ultimo_ranking(con, m0), top, min_trades)
        if not elegidos: continue
        inicio_bt = inicio_bt or m0; fin_bt = min(m1, fin)
        elegidos_total += len(elegidos); con_datos = set()
        q = (f"SELECT unique_code, lado, abre_ms, cierra_ms, precio_abre, precio_cierra, apalancamiento FROM posiciones WHERE unique_code IN ({','.join('?' * len(elegidos))}) "
             f"AND lado IN ({','.join('?' * len(lados))}) AND abre_ms>=? AND abre_ms<? AND cierra_ms IS NOT NULL ORDER BY abre_ms")
        for uc, lado, a, c, pa, pc, lev in con.execute(q, (*elegidos, *lados, ms(m0), ms(m1))):
            if not pa or not pc: continue
            con_datos.add(uc)
            dur_min = (c - a) / 60000
            if dur_min <= espera_min:   # la señal llega tarde: la operación ya cerró
                continue
            ret = (pc / pa - 1) * (1 if lado == "long" else -1)
            ret *= 1 - espera_min / dur_min   # solo el movimiento posterior a la entrada posible (puente aleatorio)
            ret -= 2 * fee_pct / 100 + slippage_pct / 100  # comisiones de ida y vuelta y deslizamiento; sin apalancamiento (spot)
            pnl = equity * riesgo * ret
            equity += pnl; pico = max(pico, equity); dd_max = max(dd_max, (pico - equity) / pico)
            trades.append({"mes": m0.isoformat(), "trader": uc, "lado": lado, "ret_pct": round(ret * 100, 3), "pnl": round(pnl, 4)})
        sin_posiciones += len(set(elegidos) - con_datos)
        curva.append((m1.isoformat(), round(equity, 2)))
    con.close()
    ganadoras = sum(1 for t in trades if t["pnl"] > 0)
    r = {"capital_inicial": capital, "capital_final": round(equity, 2), "retorno_pct": round((equity / capital - 1) * 100, 2), "operaciones": len(trades),
         "operaciones_por_lado": {l: sum(1 for t in trades if t["lado"] == l) for l in lados}, "lados": list(lados),
         "acierto_pct": round(100 * ganadoras / len(trades), 1) if trades else None, "drawdown_max_pct": round(dd_max * 100, 2), "curva": curva,
         "elegidos_total": elegidos_total, "elegidos_sin_posiciones": sin_posiciones,
         "modelo_entrada": f"entrada {espera_min} min después de que abre el trader; se acredita la fracción del movimiento posterior a ese momento (sin velas intradía)",
         "advertencia": "Menos de 100 operaciones: el resultado es ruido." if len(trades) < 100 else None}
    r["periodo"] = {"desde": inicio_bt.isoformat() if inicio_bt else None, "hasta": fin_bt.isoformat() if fin_bt else None}
    r["bitcoin"] = referencia_bitcoin(velas_db, inicio_bt, fin_bt, fee_pct)
    r["veredicto"] = veredicto(r["retorno_pct"], r["bitcoin"], sin_posiciones, elegidos_total)
    return r


def btc_hold(db=None, desde=None, hasta=None, precios=None):
    """Retorno % bruto de comprar bitcoin al primer cierre y no tocarlo hasta el último. Con `precios` (lista [(fecha_iso, precio)])
    usa eso; si no, lee las velas guardadas en `db` entre desde y hasta. None si no hay al menos dos precios."""
    if precios is None and db and desde and hasta:
        precios = velas.precios(desde, hasta, db=db)
    if not precios or len(precios) < 2:
        return None
    return round((precios[-1][1] / precios[0][1] - 1) * 100, 2)


def referencia_bitcoin(velas_db, desde, hasta, fee_pct=0.1):
    """Tener bitcoin sin operar en el mismo período del backtest: retorno bruto y neto de comprar una vez y vender una vez
    (fee_pct por lado). Si no hay velas, dice qué correr."""
    if not desde or not hasta:
        return {"disponible": False, "motivo": "el backtest no tuvo ningún mes con ranking y operaciones"}
    serie = velas.precios(desde, hasta, db=velas_db) if velas_db else []
    if len(serie) < 2:
        return {"disponible": False, "motivo": f"sin velas entre {desde} y {hasta} en {velas_db or 'ninguna base'}: corré velas.py (o velas.py --simulado) y volvé a correr"}
    bruto = btc_hold(precios=serie)
    neto = round(((1 + bruto / 100) * (1 - fee_pct / 100) ** 2 - 1) * 100, 2)   # compro con comisión, vendo con comisión
    faltan = (dt.date.fromisoformat(serie[0][0]) - desde).days + (hasta - dt.date.fromisoformat(serie[-1][0])).days
    return {"disponible": True, "desde": serie[0][0], "hasta": serie[-1][0], "dias": len(serie), "precio_inicial": serie[0][1], "precio_final": serie[-1][1],
            "retorno_pct": bruto, "retorno_neto_pct": neto, "origen": velas.info(velas_db)["origen"],
            "cobertura_parcial": faltan > 3, "aviso": f"las velas no cubren {faltan} días del período" if faltan > 3 else None}


def veredicto(retorno_sistema_pct, btc, sin_posiciones=0, elegidos_total=0):
    """Una línea: el sistema (ya neto de comisiones) contra bitcoin neto de comisiones. Si más del 20 % de los elegidos no tiene
    ninguna posición guardada, lo dice: faltan datos (sesgo de supervivencia del recolector) y el número no es confiable."""
    sesgo = f" Resultado sesgado: faltan datos de {sin_posiciones} de {elegidos_total} elegidos (sin posiciones guardadas)." if elegidos_total and sin_posiciones > 0.2 * elegidos_total else ""
    if not btc or not btc.get("disponible"):
        return "Sin referencia de bitcoin: " + (btc or {}).get("motivo", "sin datos") + ("." + sesgo if sesgo else "")
    dif = round(retorno_sistema_pct - btc["retorno_neto_pct"], 2)
    base = f"{retorno_sistema_pct:+.2f} % contra {btc['retorno_neto_pct']:+.2f} % de tener bitcoin sin operar, los dos netos de comisiones ({dif:+.2f} puntos)"
    if dif > 0:
        return f"El sistema LE GANÓ a bitcoin: {base}." + sesgo
    return f"El sistema NO le ganó a bitcoin: {base}. Regla del prompt: así no se pasa a simulación en vivo." + sesgo


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--db", default=os.path.join(HERE, "okx.sqlite")); ap.add_argument("--velas", default=VELAS_DB, help="base de velas de velas.py (reales o simuladas)")
    ap.add_argument("--top", type=int, default=20); ap.add_argument("--min-trades", type=int, default=100)
    ap.add_argument("--riesgo", type=float, default=0.02); ap.add_argument("--capital", type=float, default=65.0); ap.add_argument("--demora-min", type=int, default=30)
    ap.add_argument("--solo-long", action="store_true", help="copiar solo posiciones long, como hace el agente en spot (el veredicto que vale para pasar a vivo)")
    a = ap.parse_args()
    r = correr(a.db, a.top, a.min_trades, a.riesgo, a.capital, demora_min=a.demora_min, velas_db=a.velas, solo_long=a.solo_long)
    import json; print(json.dumps(r, ensure_ascii=False, indent=1))
    print("\nVEREDICTO:", r["veredicto"])


if __name__ == "__main__":
    main()
