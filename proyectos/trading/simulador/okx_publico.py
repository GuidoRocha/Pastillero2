"""Recolector de los endpoints PÚBLICOS de copy trading de OKX (sin cuenta ni clave) y modo simulado para probar sin red.
Guarda en SQLite el ranking de lead traders y sus posiciones (abiertas e históricas) para el backtest.
Endpoints (documentación OKX v5, sección Copy Trading): /api/v5/copytrading/public-lead-traders,
/api/v5/copytrading/public-current-subpositions?uniqueCode=..., /api/v5/copytrading/public-subpositions-history?uniqueCode=...
Límite público: 5 pedidos cada 2 segundos por IP. Los datos públicos llegan con unos 5 minutos de retraso."""
import json, os, random, sqlite3, sys, time, urllib.parse, urllib.request
import datetime as dt

HERE = os.path.dirname(os.path.abspath(__file__))
BASE = "https://www.okx.com"
DB = os.path.join(HERE, "okx.sqlite")


def _get(path, params=None):
    url = BASE + path + ("?" + urllib.parse.urlencode(params) if params else "")
    with urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": "copiloto-sim/0.1"}), timeout=20) as r:
        d = json.loads(r.read().decode("utf-8"))
    if str(d.get("code")) != "0":
        raise RuntimeError(f"OKX {d.get('code')}: {d.get('msg')}")
    time.sleep(0.45)  # 5 pedidos cada 2 s
    return d.get("data", [])


def abrir(db=DB):
    con = sqlite3.connect(db)
    con.executescript("""
    CREATE TABLE IF NOT EXISTS traders (fecha TEXT, unique_code TEXT, nombre TEXT, pnl_ratio_90d REAL, win_ratio REAL, trades INTEGER, aum REAL, seguidores INTEGER, PRIMARY KEY (fecha, unique_code));
    CREATE TABLE IF NOT EXISTS posiciones (unique_code TEXT, inst TEXT, lado TEXT, abre_ms INTEGER, cierra_ms INTEGER, precio_abre REAL, precio_cierra REAL, apalancamiento REAL, pnl_ratio REAL, PRIMARY KEY (unique_code, inst, abre_ms));
    """)
    return con


def guardar_traders(con, fecha, lista):
    con.executemany("INSERT OR REPLACE INTO traders VALUES (?,?,?,?,?,?,?,?)",
                    [(fecha, t["unique_code"], t.get("nombre", ""), t.get("pnl_ratio_90d", 0), t.get("win_ratio", 0), t.get("trades", 0), t.get("aum", 0), t.get("seguidores", 0)) for t in lista])
    con.commit()


def guardar_posiciones(con, lista):
    con.executemany("INSERT OR REPLACE INTO posiciones VALUES (?,?,?,?,?,?,?,?,?)",
                    [(p["unique_code"], p["inst"], p["lado"], p["abre_ms"], p.get("cierra_ms"), p["precio_abre"], p.get("precio_cierra"), p.get("apalancamiento", 1), p.get("pnl_ratio")) for p in lista])
    con.commit()


# ---------- real ----------
def traders_reales(limite=100):
    out = []
    for pagina in range(max(1, limite // 20)):
        datos = _get("/api/v5/copytrading/public-lead-traders", {"instType": "SWAP", "sortType": "pnl", "limit": 20, "dataVer": "", "page": pagina + 1})
        for bloque in datos:
            for r in bloque.get("ranks", []):
                out.append({"unique_code": r.get("uniqueCode"), "nombre": r.get("nickName", ""), "pnl_ratio_90d": float(r.get("pnlRatio", 0) or 0),
                            "win_ratio": float(r.get("winRatio", 0) or 0), "trades": int(float(r.get("leadTotalCnt", 0) or 0)), "aum": float(r.get("aum", 0) or 0),
                            "seguidores": int(float(r.get("copyTraderNum", 0) or 0))})
        if not datos: break
    return out[:limite]


def historial_real(unique_code, limite=300):
    """Posiciones cerradas del trader, de la más nueva a la más vieja. El endpoint devuelve como mucho 100 por pedido, así que
    pagina con `after` (subPosId de la última recibida: trae las anteriores) hasta juntar `limite` o quedarse sin datos. Un trader
    muy activo cierra más de 100 por día: sin paginar, entre dos corridas diarias se perdían operaciones."""
    out = []; after = None
    while len(out) < limite:
        params = {"instType": "SWAP", "uniqueCode": unique_code, "limit": min(100, limite - len(out))}
        if after: params["after"] = after
        datos = _get("/api/v5/copytrading/public-subpositions-history", params)
        for p in datos:
            out.append({"unique_code": unique_code, "inst": p.get("instId"), "lado": p.get("posSide"), "abre_ms": int(p.get("openTime", 0)), "cierra_ms": int(p.get("closeTime", 0) or 0) or None,
                        "precio_abre": float(p.get("openAvgPx", 0) or 0), "precio_cierra": float(p.get("closeAvgPx", 0) or 0) or None, "apalancamiento": float(p.get("lever", 1) or 1), "pnl_ratio": float(p.get("pnlRatio", 0) or 0)})
        ultimo = datos[-1].get("subPosId") if datos else None
        if len(datos) < 100 or not ultimo or ultimo == after: break
        after = ultimo
    return out


# ---------- simulado ----------
def traders_simulados(n=60, semilla=1, fecha=None):
    """Ranking simulado del día `fecha` (ISO). Misma semilla y misma fecha, mismo ranking en cualquier proceso: la semilla sale
    del ordinal de la fecha y no de hash(), que Python cambia en cada corrida (PYTHONHASHSEED). Es ruido por diseño: la mayoría
    de los traders no tiene ventaja real."""
    rng = random.Random(semilla + (dt.date.fromisoformat(str(fecha)[:10]).toordinal() % 1000 if fecha else 0))
    out = []
    for i in range(n):
        habilidad = rng.gauss(0, 0.004)  # la mayoría sin ventaja; algunos con suerte reciente
        out.append({"unique_code": f"SIM{i:03d}", "nombre": f"trader_{i}", "pnl_ratio_90d": rng.gauss(0.05, 0.6) + habilidad * 100, "win_ratio": min(0.95, max(0.2, rng.gauss(0.55, 0.12))),
                    "trades": rng.randint(20, 600), "aum": rng.uniform(1000, 500000), "seguidores": rng.randint(0, 3000), "_habilidad": habilidad})
    return out


def historial_simulado(trader, desde_ms, hasta_ms, semilla=1):
    """Operaciones de un trader simulado: un paseo aleatorio por operación con una ventaja diminuta `_habilidad`."""
    rng = random.Random(semilla + int(trader["unique_code"][3:]))
    out = []; t = desde_ms
    hab = trader.get("_habilidad", 0)
    while t < hasta_ms:
        dur = rng.randint(10, 48 * 60) * 60 * 1000   # 10 minutos a 2 días
        precio = rng.uniform(20000, 90000); ret = rng.gauss(hab, 0.02)
        lado = rng.choice(["long", "short"])
        out.append({"unique_code": trader["unique_code"], "inst": "BTC-USDT-SWAP", "lado": lado, "abre_ms": t, "cierra_ms": t + dur, "precio_abre": precio,
                    "precio_cierra": precio * (1 + ret if lado == "long" else 1 - ret), "apalancamiento": rng.choice([1, 2, 3, 5]), "pnl_ratio": ret})
        t += dur + rng.randint(30, 24 * 60) * 60 * 1000
    return out


def a_seguir(con, ranking, hoy, top=40, dias=90):
    """A quién bajarle el historial hoy: los `top` primeros del ranking de hoy MÁS todos los que ya tienen posiciones guardadas y
    figuraron en algún ranking de los últimos `dias` días. Si solo se siguiera al top de hoy, un trader elegido a principio de mes
    que pierde y cae del ranking dejaría de tener sus operaciones perdedoras guardadas: el backtest quedaría condicionado a
    'seguir arriba a fin de mes' (sesgo de supervivencia). En orden: primero el ranking, después los viejos."""
    desde = (hoy - dt.timedelta(days=dias)).isoformat()
    hoy_top = [t["unique_code"] for t in ranking[:top]]
    viejos = [r[0] for r in con.execute("SELECT DISTINCT unique_code FROM posiciones WHERE unique_code IN (SELECT unique_code FROM traders WHERE fecha>=?) ORDER BY unique_code", (desde,))]
    return hoy_top + [uc for uc in viejos if uc not in set(hoy_top)]


def recolectar(simulado=False, db=DB, dias_sim=180):
    con = abrir(db)
    hoy = dt.date.today()
    if simulado:
        inicio = hoy - dt.timedelta(days=dias_sim)
        desde_ms = int(dt.datetime.combine(inicio, dt.time()).timestamp() * 1000); hasta_ms = int(dt.datetime.combine(hoy, dt.time()).timestamp() * 1000)
        for d in range(0, dias_sim, 30):   # un ranking cada 30 días
            fecha = (inicio + dt.timedelta(days=d)).isoformat()
            guardar_traders(con, fecha, traders_simulados(fecha=fecha))
        for tr in traders_simulados():
            guardar_posiciones(con, historial_simulado(tr, desde_ms, hasta_ms))
        print(f"[sim] {dias_sim} días de 60 traders simulados guardados en {db}")
    else:
        tr = traders_reales(100); guardar_traders(con, hoy.isoformat(), tr)
        seguir = a_seguir(con, tr, hoy)
        n = 0
        for uc in seguir:
            try:
                h = historial_real(uc); guardar_posiciones(con, h); n += len(h)
            except Exception as e:
                print("[okx]", uc, e)
        print(f"[okx] {len(tr)} traders en el ranking, historial de {len(seguir)} seguidos, {n} posiciones guardadas en {db}")
    con.close()


if __name__ == "__main__":
    recolectar(simulado="--simulado" in sys.argv)
