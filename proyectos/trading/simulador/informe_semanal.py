#!/usr/bin/env python3
"""Informe semanal del agente. Lee agente.sqlite (la base que escribe agente.py) y arma un texto con: señales recibidas,
aprobadas, rechazadas, sin respuesta y descartadas en los últimos 7 días; órdenes en la Testnet (de la semana y el
acumulado); la ganancia neta estimada al último precio, con 0,1 % de comisión por lado; y dos referencias de bitcoin sin
operar: una desde la primera compra (comparable con la ganancia acumulada) y otra de los últimos N días del informe.
Si están TELEGRAM_TOKEN y TELEGRAM_CHAT lo manda por Telegram; si no, lo imprime. No opera ni toca ninguna cuenta: solo lee la base.
El último precio sale, en este orden, de: --precio, el ticker público de Binance (velas.py, sin clave), la última vela
guardada en velas.sqlite. Si no hay ninguno, lo dice y no estima.
Uso: python informe_semanal.py                     (7 días; manda por Telegram si hay claves, si no imprime)
     python informe_semanal.py --dias 30 --imprimir (siempre imprime, aunque haya claves)
     python informe_semanal.py --precio 70000       (fuerza el precio de la estimación)
     python informe_semanal.py --json               (además imprime los números crudos)"""
import argparse, json, os, sqlite3, sys, urllib.parse, urllib.request
import datetime as dt
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import velas

HERE = os.path.dirname(os.path.abspath(__file__))
DB = os.path.join(HERE, "agente.sqlite")
FEE_PCT = 0.1   # comisión por lado, la misma del backtest y del prompt


def num(x, dec=2):
    """Número en castellano: 12.345,67."""
    if x is None: return "—"
    s = f"{x:,.{dec}f}"
    return s.replace(",", "X").replace(".", ",").replace("X", ".")


def leer_senales(db, desde=None, hasta=None):
    """Filas de la tabla senales entre desde y hasta (las dos incluidas), como diccionarios. Sin fechas, todas."""
    if not os.path.exists(db): return []
    con = sqlite3.connect(db); con.row_factory = sqlite3.Row
    if not con.execute("SELECT name FROM sqlite_master WHERE type='table' AND name='senales'").fetchone():
        con.close(); return []
    q, args = "SELECT * FROM senales", []
    if desde and hasta:
        q += " WHERE fecha>=? AND fecha<=?"; args = [desde.isoformat(timespec="seconds"), hasta.isoformat(timespec="seconds")]
    filas = [dict(r) for r in con.execute(q + " ORDER BY fecha", args)]
    con.close(); return filas


def clasificar(senales):
    """Cuenta por decisión. 'aprobada' es la que dijiste Sí; 'no' la que rechazaste; 'sin_respuesta' se venció a los 30 min;
    'descartada: ...' la frenó una regla (short, pérdida diaria, exposición total); 'error ...' falló la orden o la red."""
    c = {"recibidas": len(senales), "aprobadas": 0, "rechazadas": 0, "sin_respuesta": 0, "descartadas": 0, "errores": 0, "otras": 0}
    for s in senales:
        d = s.get("decision") or ""
        if d == "aprobada": c["aprobadas"] += 1
        elif d == "no": c["rechazadas"] += 1
        elif d == "sin_respuesta": c["sin_respuesta"] += 1
        elif d.startswith("descartada"): c["descartadas"] += 1
        elif d.startswith("error"): c["errores"] += 1
        else: c["otras"] += 1
    riesgos = [s["riesgo"] for s in senales if s.get("riesgo") is not None]
    c["riesgo_promedio"] = round(sum(riesgos) / len(riesgos), 1) if riesgos else None
    return c


def ordenes(senales):
    """Una entrada por orden guardada: cuánto USDT se gastó, cuánto BTC se compró, a qué precio y si fue dry-run o Testnet."""
    out = []
    for s in senales:
        if not s.get("orden"): continue
        try: o = json.loads(s["orden"])
        except Exception: continue
        precio_senal = float(s.get("precio") or 0)
        if o.get("dry"):
            usdt = float(o.get("usdt") or 0); btc = usdt / precio_senal if precio_senal else 0.0
            out.append({"fecha": s["fecha"], "tipo": "dry-run", "usdt": usdt, "btc": btc, "precio": precio_senal})
        else:   # respuesta real de la Testnet (orden MARKET): executedQty en BTC, cummulativeQuoteQty en USDT
            usdt = float(o.get("cummulativeQuoteQty") or 0); btc = float(o.get("executedQty") or 0)
            if not btc and usdt and precio_senal: btc = usdt / precio_senal
            out.append({"fecha": s["fecha"], "tipo": "testnet", "usdt": usdt, "btc": btc, "precio": usdt / btc if btc else precio_senal, "id": o.get("orderId")})
    return out


def estimar(ords, precio_actual, fee_pct=FEE_PCT):
    """Valor hoy de todo lo comprado menos lo gastado menos comisiones (fee_pct al comprar y fee_pct si vendieras hoy).
    Es una estimación: el agente todavía no vende, así que la posición sigue abierta."""
    gastado = sum(o["usdt"] for o in ords); btc = sum(o["btc"] for o in ords)
    r = {"ordenes": len(ords), "testnet": sum(1 for o in ords if o["tipo"] == "testnet"), "dry_run": sum(1 for o in ords if o["tipo"] == "dry-run"),
         "gastado_usdt": round(gastado, 2), "btc": round(btc, 8), "valor_usdt": None, "comisiones_usdt": None, "neta_usdt": None, "neta_pct": None}
    if precio_actual and ords:
        valor = btc * precio_actual; com = gastado * fee_pct / 100 + valor * fee_pct / 100
        r.update(valor_usdt=round(valor, 2), comisiones_usdt=round(com, 2), neta_usdt=round(valor - gastado - com, 2), neta_pct=round(100 * (valor - gastado - com) / gastado, 2) if gastado else None)
    return r


def precio_para_informe(precio=None, velas_db=velas.DB, red=True):
    """(precio, de dónde salió). Orden: el que le pasás, el ticker público de Binance, la última vela guardada, nada."""
    if precio: return float(precio), "precio dado a mano"
    if red:
        try: return velas.ultimo_precio(), "ticker público de Binance"
        except Exception: pass
    u = velas.ultimo_cierre(db=velas_db)
    if u: return u[1], f"última vela guardada, {u[0]}"
    return None, "sin precio"


def armar(db=DB, dias=7, precio_actual=None, ahora=None, velas_db=velas.DB, red=True, fee_pct=FEE_PCT):
    """Devuelve (texto del informe, diccionario con los números)."""
    ahora = ahora or dt.datetime.now(); desde = ahora - dt.timedelta(days=dias)
    semana = leer_senales(db, desde, ahora); todas = leer_senales(db)
    c = clasificar(semana); ords_sem = ordenes(semana); ords_tot = ordenes(todas)
    precio, fuente = precio_para_informe(precio_actual, velas_db, red)
    est_sem = estimar(ords_sem, precio, fee_pct); est_tot = estimar(ords_tot, precio, fee_pct)
    btc_sem = velas.precios(desde.date(), ahora.date(), db=velas_db) if velas_db else []
    btc_pct = round((btc_sem[-1][1] / btc_sem[0][1] - 1) * 100, 2) if len(btc_sem) >= 2 else None
    # la ganancia acumulada arranca en la primera compra: bitcoin se compara desde esa misma fecha, no desde hace N días
    primera = min(o["fecha"] for o in ords_tot)[:10] if ords_tot else None
    btc_acum = velas.precios(primera, ahora.date(), db=velas_db) if primera and velas_db else []
    btc_acum_pct = round((btc_acum[-1][1] / btc_acum[0][1] - 1) * 100, 2) if len(btc_acum) >= 2 else None

    L = [f"Informe del agente: {desde.strftime('%d/%m')} al {ahora.strftime('%d/%m/%Y')} ({dias} días)"]
    if not os.path.exists(db):
        L.append(f"No encuentro la base {os.path.basename(db)}: el agente todavía no corrió.")
    elif c["recibidas"] == 0:
        L.append("No hubo ninguna señal en estos días. ¿El agente está prendido?")
    else:
        L += [f"Señales recibidas: {c['recibidas']}", f"- aprobadas (Sí): {c['aprobadas']}", f"- rechazadas (No): {c['rechazadas']}",
              f"- sin respuesta a los 30 min: {c['sin_respuesta']}", f"- descartadas por regla (short, pérdida diaria o exposición): {c['descartadas']}"]
        if c["errores"]: L.append(f"- con error al ordenar: {c['errores']}")
        if c["otras"]: L.append(f"- otras: {c['otras']}")
        if c["riesgo_promedio"] is not None: L.append(f"Riesgo promedio de las señales: {num(c['riesgo_promedio'], 1)}/5")
    L.append(f"Órdenes en la Testnet en el período: {est_sem['ordenes']} ({est_sem['testnet']} en la Testnet, {est_sem['dry_run']} dry-run), {num(est_sem['gastado_usdt'])} USDT")
    L.append(f"Acumulado desde el inicio: {est_tot['ordenes']} órdenes, {num(est_tot['gastado_usdt'])} USDT gastados, {num(est_tot['btc'], 6)} BTC")
    if precio is None:
        L.append("Último precio: no lo pude conseguir (sin red y sin velas guardadas); no estimo ganancia.")
    else:
        L.append(f"Último precio: {num(precio)} USDT ({fuente})")
        if est_tot["ordenes"]:
            signo = "+" if est_tot["neta_usdt"] >= 0 else ""
            L.append(f"Valor hoy: {num(est_tot['valor_usdt'])} USDT. Ganancia neta estimada: {signo}{num(est_tot['neta_usdt'])} USDT ({signo}{num(est_tot['neta_pct'])} %), con {num(fee_pct, 1)} % de comisión por lado y la posición todavía abierta.")
            if btc_acum_pct is not None:
                L.append(f"Bitcoin sin operar desde la primera compra ({btc_acum[0][0]} a {btc_acum[-1][0]}): {'+' if btc_acum_pct >= 0 else ''}{num(btc_acum_pct)} %. Esa es la comparación de la ganancia acumulada.")
            elif primera == ahora.date().isoformat():
                L.append("Bitcoin desde la primera compra: fue hoy, todavía no hay tramo que comparar.")
            elif primera:
                L.append(f"Bitcoin desde la primera compra ({primera}): sin velas para ese tramo, corré velas.py.")
    if btc_pct is not None:
        L.append(f"Bitcoin sin operar en los últimos {dias} días: {'+' if btc_pct >= 0 else ''}{num(btc_pct)} % ({btc_sem[0][0]} a {btc_sem[-1][0]})")
    L.append("Todo es simulación en la Testnet de Binance: plata ficticia.")
    datos = {"desde": desde.isoformat(timespec="seconds"), "hasta": ahora.isoformat(timespec="seconds"), "dias": dias, "senales": c, "ordenes_periodo": est_sem,
             "acumulado": est_tot, "precio": precio, "fuente_precio": fuente, "bitcoin_pct": btc_pct,
             "primera_compra": primera, "bitcoin_acumulado_pct": btc_acum_pct}
    return "\n".join(L), datos


def enviar_telegram(texto, token=None, chat=None):
    """Manda el texto al chat. Devuelve True si Telegram contestó ok. Sin token o chat, False."""
    token = token or os.environ.get("TELEGRAM_TOKEN"); chat = chat or os.environ.get("TELEGRAM_CHAT")
    if not (token and chat): return False
    datos = urllib.parse.urlencode({"chat_id": chat, "text": texto}).encode()
    req = urllib.request.Request(f"https://api.telegram.org/bot{token}/sendMessage", data=datos)
    with urllib.request.urlopen(req, timeout=20) as r:
        return bool(json.loads(r.read().decode("utf-8")).get("ok"))


def main(argv=None):
    ap = argparse.ArgumentParser(description="Informe semanal del agente (lee agente.sqlite; Telegram si hay claves, si no imprime).")
    ap.add_argument("--db", default=DB); ap.add_argument("--velas", default=velas.DB); ap.add_argument("--dias", type=int, default=7)
    ap.add_argument("--precio", type=float, default=None, help="precio de BTC para la estimación (si no, ticker público o última vela)")
    ap.add_argument("--imprimir", action="store_true", help="no mandar por Telegram aunque haya claves")
    ap.add_argument("--sin-red", action="store_true", help="no consultar el ticker; usar la última vela guardada")
    ap.add_argument("--json", action="store_true", help="imprimir también los números crudos")
    a = ap.parse_args(argv)
    texto, datos = armar(a.db, a.dias, a.precio, velas_db=a.velas, red=not a.sin_red)
    print(texto)
    if a.json: print(json.dumps(datos, ensure_ascii=False, indent=1))
    if a.imprimir: return texto
    try:
        if enviar_telegram(texto): print("\n[telegram] informe mandado")
        else: print("\n[telegram] sin TELEGRAM_TOKEN o TELEGRAM_CHAT: solo impreso")
    except Exception as e:
        print(f"\n[telegram] no se pudo mandar: {e}")
    return texto


if __name__ == "__main__":
    main()
