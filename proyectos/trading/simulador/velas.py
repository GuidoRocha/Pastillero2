#!/usr/bin/env python3
"""Velas diarias de BTCUSDT para el simulador. Dos fuentes:
 - reales: el endpoint PÚBLICO de klines de Binance (GET /api/v3/klines, sin cuenta ni clave, solo lectura);
 - simuladas (--simulado): un paseo aleatorio con pinta de bitcoin, para probar sin red.
Se guardan en SQLite (velas.sqlite) y de ahí salen la referencia "tener bitcoin sin operar" del backtest y el precio del
informe semanal. Este archivo SOLO LEE precios: no firma nada, no manda órdenes, no usa claves. El agente sigue atado a
la Testnet.
Por defecto usa data-api.binance.vision, el dominio de Binance que sirve únicamente datos de mercado (ahí no se pueden
mandar órdenes ni con clave). Si no responde desde tu país, probá --base https://api.binance.com.
Uso: python velas.py                           baja (o completa) las velas desde 2020 hasta ayer
     python velas.py --desde 2024-01-01         baja desde esa fecha
     python velas.py --simulado --dias 400      genera 400 días simulados que terminan hoy (sin red)
     python velas.py --precio                   imprime el último precio del ticker público (no guarda nada)
     python velas.py --info                     cuántas velas hay, de qué fechas y de qué origen"""
import argparse, json, math, os, random, sqlite3, sys, time, urllib.parse, urllib.request
import datetime as dt

HERE = os.path.dirname(os.path.abspath(__file__))
BASE = "https://data-api.binance.vision"   # solo datos de mercado; alternativa: https://api.binance.com
DB = os.path.join(HERE, "velas.sqlite")
SIMBOLO = "BTCUSDT"
DIA_MS = 86_400_000


def _get(path, params=None, base=BASE):
    url = base + path + ("?" + urllib.parse.urlencode(params) if params else "")
    req = urllib.request.Request(url, headers={"User-Agent": "copiloto-sim/0.1"})
    with urllib.request.urlopen(req, timeout=20) as r:
        return json.loads(r.read().decode("utf-8"))


def _fecha(x):
    """Acepta date, datetime o texto ISO y devuelve date."""
    if isinstance(x, dt.datetime): return x.date()
    if isinstance(x, dt.date): return x
    return dt.date.fromisoformat(str(x)[:10])


def _ms(d):
    """Medianoche UTC de esa fecha en milisegundos (las velas diarias de Binance abren a las 00:00 UTC)."""
    return int(dt.datetime.combine(_fecha(d), dt.time(), tzinfo=dt.timezone.utc).timestamp() * 1000)


# ---------- base ----------
def abrir(db=DB):
    con = sqlite3.connect(db)
    con.execute("CREATE TABLE IF NOT EXISTS velas (simbolo TEXT, fecha TEXT, abre_ms INTEGER, apertura REAL, maximo REAL, minimo REAL, cierre REAL, volumen REAL, origen TEXT, PRIMARY KEY (simbolo, fecha))")
    con.commit(); return con


def guardar(con, filas):
    con.executemany("INSERT OR REPLACE INTO velas VALUES (?,?,?,?,?,?,?,?,?)", filas)
    con.commit()


def precios(desde, hasta, simbolo=SIMBOLO, db=DB):
    """[(fecha_iso, cierre)] de las velas guardadas entre desde y hasta (incluidas), en orden de fecha. Sin base: []."""
    if not os.path.exists(db): return []
    con = sqlite3.connect(db)
    filas = con.execute("SELECT fecha, cierre FROM velas WHERE simbolo=? AND fecha>=? AND fecha<=? ORDER BY fecha",
                        (simbolo, _fecha(desde).isoformat(), _fecha(hasta).isoformat())).fetchall()
    con.close(); return [(f, float(c)) for f, c in filas]


def ultimo_cierre(simbolo=SIMBOLO, db=DB):
    """(fecha_iso, cierre) de la última vela guardada, o None."""
    if not os.path.exists(db): return None
    con = sqlite3.connect(db)
    fila = con.execute("SELECT fecha, cierre FROM velas WHERE simbolo=? ORDER BY fecha DESC LIMIT 1", (simbolo,)).fetchone()
    con.close(); return (fila[0], float(fila[1])) if fila else None


def info(db=DB, simbolo=SIMBOLO):
    """Resumen de lo guardado: cantidad, primera y última fecha, origen ('binance', 'simulado', 'mezcla' o 'vacío')."""
    if not os.path.exists(db): return {"n": 0, "desde": None, "hasta": None, "origen": "vacío"}
    con = sqlite3.connect(db)
    n, d, h = con.execute("SELECT COUNT(*), MIN(fecha), MAX(fecha) FROM velas WHERE simbolo=?", (simbolo,)).fetchone()
    origenes = [r[0] for r in con.execute("SELECT DISTINCT origen FROM velas WHERE simbolo=?", (simbolo,))]
    con.close()
    return {"n": n, "desde": d, "hasta": h, "origen": "vacío" if not origenes else (origenes[0] if len(origenes) == 1 else "mezcla")}


# ---------- reales ----------
def velas_reales(desde, hasta=None, simbolo=SIMBOLO, base=BASE):
    """Baja velas de 1 día desde `desde` hasta `hasta` (incluida; por defecto hoy) paginando de a 1000, que es el máximo
    del endpoint. Deja afuera la vela del día que todavía no cerró. Devuelve filas listas para guardar()."""
    ahora_ms = int(time.time() * 1000)
    ini = _ms(desde)
    fin = min(ahora_ms, _ms(hasta) + DIA_MS - 1) if hasta else ahora_ms
    out = []
    while ini < fin:
        datos = _get("/api/v3/klines", {"symbol": simbolo, "interval": "1d", "startTime": ini, "endTime": fin, "limit": 1000}, base)
        if not datos: break
        for k in datos:
            # k = [abre_ms, apertura, máximo, mínimo, cierre, volumen, cierra_ms, ...]
            if int(k[6]) > ahora_ms: continue   # la vela de hoy todavía no cerró
            fecha = dt.datetime.fromtimestamp(int(k[0]) / 1000, dt.timezone.utc).date().isoformat()
            out.append((simbolo, fecha, int(k[0]), float(k[1]), float(k[2]), float(k[3]), float(k[4]), float(k[5]), "binance"))
        ini = int(datos[-1][0]) + DIA_MS
        if len(datos) < 1000: break
        time.sleep(0.3)   # el límite público es por peso; una pausa corta alcanza de sobra
    return out


def ultimo_precio(simbolo=SIMBOLO, base=BASE):
    """Último precio del ticker público (sin clave). Necesita red."""
    return float(_get("/api/v3/ticker/price", {"symbol": simbolo}, base)["price"])


# ---------- simuladas ----------
def velas_simuladas(dias=400, semilla=1, hasta=None, precio_inicial=None, simbolo=SIMBOLO):
    """Paseo aleatorio con pinta de bitcoin: deriva diaria chica (0,04 %), volatilidad diaria que cambia por rachas entre
    1,5 y 6 % (en bitcoin real anda en 2 a 4 %), colas gordas (t de Student con 4 grados de libertad, así aparecen días
    de ±10 %) y tope de ±25 % por día. Termina en `hasta` (hoy por defecto). Misma semilla, mismas velas."""
    rng = random.Random(semilla)
    fin = _fecha(hasta) if hasta else dt.date.today()
    inicio = fin - dt.timedelta(days=dias - 1)
    precio = precio_inicial or rng.uniform(40000, 90000)
    sigma_obj = sigma = 0.03
    out = []
    for i in range(dias):
        if i % 30 == 0: sigma_obj = rng.choice([0.015, 0.02, 0.03, 0.045, 0.06])   # cambia de régimen cada 30 días
        sigma = 0.9 * sigma + 0.1 * sigma_obj
        t4 = rng.gauss(0, 1) / math.sqrt(rng.gammavariate(2, 2) / 4)   # t de Student, 4 g.l. (varianza 2)
        r = max(-0.25, min(0.25, 0.0004 + sigma * t4 / math.sqrt(2)))
        apertura = precio; cierre = apertura * math.exp(r)
        maximo = max(apertura, cierre) * (1 + abs(rng.gauss(0, sigma * 0.4)))
        minimo = min(apertura, cierre) * (1 - abs(rng.gauss(0, sigma * 0.4)))
        volumen = rng.lognormvariate(math.log(25000), 0.4) * (1 + 10 * abs(r))
        fecha = inicio + dt.timedelta(days=i)
        out.append((simbolo, fecha.isoformat(), _ms(fecha), round(apertura, 2), round(maximo, 2), round(minimo, 2), round(cierre, 2), round(volumen, 2), "simulado"))
        precio = cierre
    return out


# ---------- recolectar ----------
def recolectar(simulado=False, db=DB, desde="2020-01-01", hasta=None, dias_sim=400, semilla=1, simbolo=SIMBOLO, base=BASE):
    """Guarda velas en la base y devuelve cuántas. Real: sigue desde la última guardada (no vuelve a bajar todo) y borra
    las simuladas que hubiera. Simulado: se niega si la base ya tiene velas reales, para no pisarlas."""
    con = abrir(db)
    if simulado:
        if con.execute("SELECT COUNT(*) FROM velas WHERE simbolo=? AND origen='binance'", (simbolo,)).fetchone()[0]:
            con.close(); raise SystemExit(f"{db} ya tiene velas reales de Binance; para simular usá otro archivo con --db")
        con.execute("DELETE FROM velas WHERE simbolo=?", (simbolo,))
        filas = velas_simuladas(dias_sim, semilla, hasta, simbolo=simbolo)
        guardar(con, filas)
        print(f"[sim] {len(filas)} velas simuladas de {simbolo} ({filas[0][1]} a {filas[-1][1]}) guardadas en {db}")
    else:
        borradas = con.execute("DELETE FROM velas WHERE simbolo=? AND origen='simulado'", (simbolo,)).rowcount
        if borradas: print(f"[binance] borré {borradas} velas simuladas para no mezclarlas con las reales")
        ult = con.execute("SELECT MAX(fecha) FROM velas WHERE simbolo=? AND origen='binance'", (simbolo,)).fetchone()[0]
        if ult and _fecha(ult) > _fecha(desde): desde = ult   # vuelve a pedir la última por si quedó incompleta
        try:
            filas = velas_reales(desde, hasta, simbolo, base)
        except Exception as e:
            con.close()
            raise SystemExit(f"No pude bajar velas de {base}: {e}\nSi es un bloqueo por país o red, probá --base https://api.binance.com o --simulado para seguir sin red.")
        guardar(con, filas)
        print(f"[binance] {len(filas)} velas nuevas de {simbolo} guardadas en {db}; total {info(db, simbolo)['n']}")
    con.close()
    return len(filas)


def main(argv=None):
    ap = argparse.ArgumentParser(description="Velas diarias de BTCUSDT a SQLite (Binance público o simuladas).")
    ap.add_argument("--simulado", action="store_true", help="genera velas simuladas en vez de bajarlas")
    ap.add_argument("--dias", type=int, default=400, help="días simulados (terminan hoy)")
    ap.add_argument("--semilla", type=int, default=1)
    ap.add_argument("--desde", default="2020-01-01", help="primera fecha a bajar (modo real)")
    ap.add_argument("--hasta", default=None, help="última fecha (por defecto hoy)")
    ap.add_argument("--simbolo", default=SIMBOLO); ap.add_argument("--db", default=DB); ap.add_argument("--base", default=BASE)
    ap.add_argument("--precio", action="store_true", help="imprime el último precio del ticker público y sale")
    ap.add_argument("--info", action="store_true", help="muestra qué hay guardado y sale")
    a = ap.parse_args(argv)
    if a.info:
        print(json.dumps(info(a.db, a.simbolo), ensure_ascii=False)); return
    if a.precio:
        print(f"{a.simbolo}: {ultimo_precio(a.simbolo, a.base)}"); return
    recolectar(a.simulado, a.db, a.desde, a.hasta, a.dias, a.semilla, a.simbolo, a.base)


if __name__ == "__main__":
    main()
