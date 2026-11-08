"""Pruebas del simulador sin red: python test_simulador.py
(las de la revisión del 08/11/2026, una por hallazgo, están aparte en test_revision.py)"""
import contextlib, io, json, os, sqlite3, subprocess, sys, tempfile, time, urllib.error, urllib.request
import datetime as dt
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import okx_publico, backtest, agente, velas, informe_semanal

TMP = tempfile.mkdtemp()
DB = os.path.join(TMP, "okx.sqlite")
VDB = os.path.join(TMP, "velas.sqlite")
ADB = os.path.join(TMP, "agente.sqlite")


def _correr_agente(db, *args):
    """Corre agente.main() con la base `db` y los argumentos dados, sin imprimir. Devuelve las filas de senales."""
    orig = agente.abrir_db; agente.abrir_db = lambda d=None: orig(db); sys.argv = ["agente.py", *args]
    try:
        with contextlib.redirect_stdout(io.StringIO()): agente.main()
    finally:
        agente.abrir_db = orig
    con = sqlite3.connect(db); filas = con.execute("SELECT trader, inst, lado, precio, decision, orden FROM senales ORDER BY rowid").fetchall(); con.close()
    return filas


class _Resp:
    """Respuesta falsa de urlopen: se usa como `with ... as r: r.read()`."""
    def __init__(self, cuerpo): self.cuerpo = json.dumps(cuerpo).encode()
    def read(self): return self.cuerpo
    def __enter__(self): return self
    def __exit__(self, *a): return False


def test_recolector_simulado():
    okx_publico.recolectar(simulado=True, db=DB, dias_sim=180)
    con = sqlite3.connect(DB)
    assert con.execute("SELECT COUNT(DISTINCT fecha) FROM traders").fetchone()[0] >= 6
    assert con.execute("SELECT COUNT(*) FROM posiciones").fetchone()[0] > 1000
    con.close()


def test_backtest_corre_y_no_mira_el_futuro():
    r = backtest.correr(DB, top=10, min_trades=50, riesgo=0.02, capital=65.0)
    assert r["operaciones"] > 100 and r["capital_final"] > 0
    assert 0 <= r["drawdown_max_pct"] <= 100
    # la demora larga tiene que dejar menos operaciones (las cortas ya cerraron cuando llega la señal)
    r2 = backtest.correr(DB, top=10, min_trades=50, demora_min=600)
    assert r2["operaciones"] < r["operaciones"]
    # las operaciones se cuentan por lado y suman el total; con solo_long no hay cortos y son menos
    assert sum(r["operaciones_por_lado"].values()) == r["operaciones"] and r["lados"] == ["long", "short"]
    r3 = backtest.correr(DB, top=10, min_trades=50, solo_long=True)
    assert r3["lados"] == ["long"] and 0 < r3["operaciones"] == r3["operaciones_por_lado"]["long"] < r["operaciones"]
    # reproducible: el ranking simulado no depende de la semilla de hash del proceso
    code = f"import sys; sys.path.insert(0, {os.path.dirname(os.path.abspath(__file__))!r}); import okx_publico; print([t['unique_code'] for t in sorted(okx_publico.traders_simulados(fecha='2026-05-12'), key=lambda t: -t['pnl_ratio_90d'])[:5]])"
    salidas = {subprocess.run([sys.executable, "-c", code], env=dict(os.environ, PYTHONHASHSEED=h), capture_output=True, text=True).stdout.strip() for h in ("0", "7")}
    assert len(salidas) == 1 and "SIM" in salidas.pop()


def _base_minima(nombre, fecha_ranking, posiciones_x=()):
    """Ranking en `fecha_ranking` con X (mejor) e Y. Y abre long el 10/06 a las 12:00 a 60000 y cierra 70 minutos después a 60600 (+1 %)."""
    db = os.path.join(TMP, f"{nombre}.sqlite"); con = okx_publico.abrir(db)
    okx_publico.guardar_traders(con, fecha_ranking, [{"unique_code": "X", "pnl_ratio_90d": 5.0, "trades": 500}, {"unique_code": "Y", "pnl_ratio_90d": 1.0, "trades": 500}, {"unique_code": "Z", "pnl_ratio_90d": 9.0, "trades": 10}])
    a = backtest.ms(dt.date(2026, 6, 10)) + 12 * 3600 * 1000
    okx_publico.guardar_posiciones(con, [{"unique_code": "Y", "inst": "BTC-USDT-SWAP", "lado": "long", "abre_ms": a, "cierra_ms": a + 70 * 60000, "precio_abre": 60000.0, "precio_cierra": 60600.0}, *posiciones_x])
    con.close(); return db


def test_backtest_eleccion_meses_y_modelo_de_entrada():
    # elegir(): la misma consulta para el backtest y el agente; Z tiene 9.0 de rendimiento pero 10 operaciones y queda afuera
    db = _base_minima("minima", "2026-05-31"); con = sqlite3.connect(db)
    assert backtest.ultimo_ranking(con) == "2026-05-31" and backtest.ultimo_ranking(con, dt.date(2026, 5, 31)) is None
    assert backtest.elegir(con, "2026-05-31", top=2, min_trades=100) == ["X", "Y"] and backtest.elegir(con, "2026-05-31", top=5, min_trades=1) == ["Z", "X", "Y"]
    assert backtest.elegir(con, None) == []; con.close()
    # el primer mes medido es el que sigue al primer ranking, aunque el ranking caiga el 31 (antes se salteaba junio entero)
    assert backtest.mes_siguiente(dt.date(2026, 5, 31)) == dt.date(2026, 6, 1) and backtest.mes_siguiente(dt.date(2026, 12, 31)) == dt.date(2027, 1, 1)
    r = backtest.correr(db, top=2, min_trades=100, capital=100.0, riesgo=1.0, fee_pct=0.0, slippage_pct=0.0, velas_db=None)
    assert r["operaciones"] == 1 and r["periodo"]["desde"] == "2026-06-01"
    # modelo de entrada: el copiador entra 35 de los 70 minutos después de abrir; se acredita la mitad del +1 % = 0,5 %, no el 1 %
    assert r["retorno_pct"] == 0.5 and "35 min" in r["modelo_entrada"]
    # X fue elegido y no tiene ninguna posición guardada: se cuenta, y con más del 20 % de elegidos sin datos el veredicto lo dice
    assert r["elegidos_total"] == 2 and r["elegidos_sin_posiciones"] == 1 and "faltan datos de 1 de 2 elegidos" in r["veredicto"]
    assert "faltan datos" not in backtest.veredicto(1.0, {"disponible": True, "retorno_neto_pct": 0.5}, sin_posiciones=1, elegidos_total=20)
    assert r["veredicto"].startswith("Sin referencia de bitcoin: ") and ". Resultado sesgado" in r["veredicto"]
    # la demora que supera la duración deja la operación afuera, igual que antes
    assert backtest.correr(db, top=2, min_trades=100, demora_min=70, velas_db=None)["operaciones"] == 0


def test_comisiones_pesan():
    r_sin = backtest.correr(DB, top=10, min_trades=50, fee_pct=0.0, slippage_pct=0.0)
    r_con = backtest.correr(DB, top=10, min_trades=50, fee_pct=0.1, slippage_pct=0.05)
    assert r_con["capital_final"] < r_sin["capital_final"]


def test_binance_solo_testnet():
    # se compara el hostname parseado: ni producción, ni la testnet como usuario de otra URL, ni subdominios ajenos, ni en la query
    for base in ("https://api.binance.com", "https://testnet.binance.vision@api.binance.com", "https://testnet.binance.vision.atacante.com",
                 "https://api.binance.com/?testnet.binance.vision", "http://testnet.binance.vision", "https://testnet.binance.vision:8443", "https://u:p@testnet.binance.vision"):
        try:
            agente.Binance(base=base, key="k", secret="s"); assert False, "debería rechazar " + base
        except SystemExit:
            pass
    b = agente.Binance(dry=True)
    assert b.orden_mercado("BTCUSDT", "BUY", 20)["dry"] is True
    # la testnet se acepta en cualquier forma equivalente y la base queda fija: precio() y las órdenes salen de ahí
    for base in ("https://testnet.binance.vision", "https://TESTNET.binance.vision/", "https://testnet.binance.vision:443"):
        assert agente.Binance(base=base, dry=True).base == agente.TESTNET


def test_agente_no_repite_senales_al_reiniciar():
    # la clave es la misma función para lo leído de la base y para la señal nueva: int, float largo y 1e21 coinciden tras SQLite
    con = sqlite3.connect(":memory:"); con.execute("CREATE TABLE t (p REAL)")
    for p in (65010, 65432.12345678901, 1e21, 0.1 + 0.2):
        con.execute("DELETE FROM t"); con.execute("INSERT INTO t VALUES (?)", (p,))
        assert agente.clave_senal("T", "I", "long", p) == agente.clave_senal("T", "I", "long", con.execute("SELECT p FROM t").fetchone()[0])
    assert agente.clave_senal("T", "I", "long", 1.0) != agente.clave_senal("T", "I", "short", 1.0)
    # dos corridas sobre la misma base (= reinicio): mismas señales, ninguna se vuelve a aprobar ni a comprar
    db = os.path.join(TMP, "a-reinicio.sqlite")
    antes = _correr_agente(db, "--simulado", "--dry-run", "--ciclos", "2", "--espera", "0")
    despues = _correr_agente(db, "--simulado", "--dry-run", "--ciclos", "2", "--espera", "0")
    assert len(antes) == 4 and despues == antes and sum(1 for f in antes if f[4] == "aprobada") == 2
    assert all(f[4].startswith("descartada: en spot") for f in antes if f[2] == "short")


def test_agente_perdida_diaria_y_exposicion():
    hoy = dt.datetime.now().isoformat(timespec="seconds")
    # compré hoy 20 USDT a 100000 (0,0002 BTC); la señal simulada valúa BTC a 65010: pérdida no realizada 7 USDT >= 5 % de 100
    db = os.path.join(TMP, "a-perdida.sqlite"); con = agente.abrir_db(db)
    con.execute("INSERT INTO senales VALUES (?,?,?,?,?,?,?,?,?)", (hoy, "SIM099", "BTC-USDT-SWAP", "long", 100000.0, "a", 2, "aprobada", json.dumps({"dry": True, "usdt": 20.0}))); con.commit(); con.close()
    filas = _correr_agente(db, "--simulado", "--dry-run", "--ciclos", "1", "--espera", "0", "--capital", "100")
    nuevas = [f for f in filas if f[0] != "SIM099"]
    assert len(nuevas) == 2 and all(f[4].startswith("descartada: pérdida máxima diaria") and f[5] is None for f in nuevas), nuevas
    con = sqlite3.connect(db); perdida = float(con.execute("SELECT valor FROM estado WHERE clave=?", ("perdida_" + hoy[:10],)).fetchone()[0]); con.close()
    assert abs(perdida - (20 - 0.0002 * 65010)) < 0.01
    # exposición total: con 99 de 100 USDT ya comprometidos (sin pérdida), la compra de 2 no entra
    db = os.path.join(TMP, "a-expo.sqlite"); con = agente.abrir_db(db)
    con.execute("INSERT INTO senales VALUES (?,?,?,?,?,?,?,?,?)", (hoy, "SIM098", "BTC-USDT-SWAP", "long", 65010.0, "a", 2, "aprobada", json.dumps({"dry": True, "usdt": 99.0}))); con.commit(); con.close()
    filas = _correr_agente(db, "--simulado", "--dry-run", "--ciclos", "1", "--espera", "0", "--capital", "100")
    nuevas = [f for f in filas if f[0] != "SIM098"]
    assert len(nuevas) == 2 and all(f[4].startswith("descartada: exposición total") for f in nuevas), nuevas
    # sin nada comprado: se aprueba, y la pérdida del día queda anotada en 0
    filas = _correr_agente(os.path.join(TMP, "a-limpia.sqlite"), "--simulado", "--dry-run", "--ciclos", "1", "--espera", "0", "--capital", "100")
    assert [f[4] for f in filas] == ["aprobada", "aprobada"] and json.loads(filas[0][5])["usdt"] == 2.0
    con = sqlite3.connect(os.path.join(TMP, "a-limpia.sqlite")); assert con.execute("SELECT valor FROM estado WHERE clave LIKE 'perdida_%'").fetchone()[0] == "0.0000"; con.close()


def test_agente_sobrevive_a_la_red_y_no_compra_sin_leer_la_respuesta():
    urlopen, sleep, get = urllib.request.urlopen, agente.time.sleep, okx_publico._get
    os.environ["TELEGRAM_TOKEN"] = "000:relleno-no-es-clave"; os.environ["TELEGRAM_CHAT"] = "1"
    llamadas = []
    def falso(req, timeout=None):
        url = req.full_url if hasattr(req, "full_url") else req; llamadas.append(url.split("/")[-1].split("?")[0])
        if "binance" in url: raise urllib.error.URLError("sin red a Binance")
        if url.endswith("sendMessage"): return _Resp({"ok": True, "result": {"message_id": 77}})
        raise urllib.error.URLError("Telegram caído al leer")
    try:
        urllib.request.urlopen = falso; agente.time.sleep = lambda s: None
        # OKX no responde: el bucle sigue, no se anota nada (no hubo señal)
        okx_publico._get = lambda path, params=None: (_ for _ in ()).throw(urllib.error.URLError("OKX caído"))
        assert _correr_agente(os.path.join(TMP, "a-okx.sqlite"), "--traders", "X", "--telegram", "--ciclos", "1", "--espera", "0") == []
        # el mensaje salió pero getUpdates falla tres veces: queda anotado el error y NO se compra
        filas = _correr_agente(os.path.join(TMP, "a-tg.sqlite"), "--simulado", "--telegram", "--ciclos", "1", "--espera", "0")
        assert len(filas) == 2 and all(f[4].startswith("error de red: sin respuesta leída") and f[5] is None for f in filas), filas
        assert llamadas.count("sendMessage") == 2 and llamadas.count("getUpdates") == 6
        # si ni siquiera se pudo mandar, también queda anotado
        urllib.request.urlopen = lambda req, timeout=None: (_ for _ in ()).throw(urllib.error.URLError("todo caído"))
        filas = _correr_agente(os.path.join(TMP, "a-tg2.sqlite"), "--simulado", "--telegram", "--ciclos", "1", "--espera", "0")
        assert len(filas) == 2 and all(f[4].startswith("error de red: no se pudo mandar") for f in filas)
        # con respuesta: 'si' o 'no' según el botón del MISMO mensaje, y el offset queda guardado en estado para no releer callbacks viejos
        def con_respuesta(data):
            def f(req, timeout=None):
                url = req.full_url if hasattr(req, "full_url") else req
                if url.endswith("sendMessage"): return _Resp({"ok": True, "result": {"message_id": 77}})
                return _Resp({"ok": True, "result": [{"update_id": 40, "callback_query": {"data": "si", "message": {"message_id": 11}}}, {"update_id": 41, "callback_query": {"data": data, "message": {"message_id": 77}}}]})
            return f
        con = agente.abrir_db(os.path.join(TMP, "a-offset.sqlite"))
        urllib.request.urlopen = con_respuesta("no"); assert agente.pedir_aprobacion("hola", True, con=con) == "no"
        assert agente.estado(con, "telegram_offset") == "42"
        urllib.request.urlopen = con_respuesta("si"); assert agente.pedir_aprobacion("hola", True, con=con) == "si"; con.close()
    finally:
        urllib.request.urlopen, agente.time.sleep, okx_publico._get = urlopen, sleep, get
        os.environ.pop("TELEGRAM_TOKEN", None); os.environ.pop("TELEGRAM_CHAT", None)


def test_recolector_pagina_el_historial_y_sigue_a_los_que_cayeron():
    get = okx_publico._get; pedidos = []
    def falso(path, params=None):
        pedidos.append(dict(params or {}))
        n = 100 if "after" not in params else 50   # primera página llena, segunda corta
        base = 1000 if "after" not in params else 500
        return [{"subPosId": str(base - i), "instId": "BTC-USDT-SWAP", "posSide": "long", "openTime": str(1_700_000_000_000 + i), "closeTime": str(1_700_000_600_000 + i),
                 "openAvgPx": "60000", "closeAvgPx": "60600", "lever": "2", "pnlRatio": "0.01"} for i in range(n)]
    try:
        okx_publico._get = falso
        h = okx_publico.historial_real("T1", limite=300)
        assert len(h) == 150 and len(pedidos) == 2 and "after" not in pedidos[0] and pedidos[1]["after"] == "901" and pedidos[1]["limit"] == 100
        assert h[0]["precio_cierra"] == 60600.0 and h[0]["cierra_ms"] == 1_700_000_600_000
        pedidos.clear(); assert len(okx_publico.historial_real("T1", limite=100)) == 100 and len(pedidos) == 1   # el límite corta sin pedir de más
    finally:
        okx_publico._get = get
    # a_seguir: top 40 de hoy + los que ya tienen posiciones guardadas y figuraron en un ranking de los últimos 90 días
    db = os.path.join(TMP, "okx-seguir.sqlite"); con = okx_publico.abrir(db); hoy = dt.date(2026, 11, 8)
    ranking = [{"unique_code": f"R{i:02d}", "pnl_ratio_90d": 1.0 - i / 100, "trades": 200} for i in range(60)]
    okx_publico.guardar_traders(con, hoy.isoformat(), ranking)
    okx_publico.guardar_traders(con, (hoy - dt.timedelta(days=40)).isoformat(), [{"unique_code": "CAYO", "pnl_ratio_90d": 3.0, "trades": 300}])
    okx_publico.guardar_traders(con, (hoy - dt.timedelta(days=120)).isoformat(), [{"unique_code": "VIEJO", "pnl_ratio_90d": 3.0, "trades": 300}])
    okx_publico.guardar_posiciones(con, [{"unique_code": uc, "inst": "BTC-USDT-SWAP", "lado": "long", "abre_ms": 1, "cierra_ms": 2, "precio_abre": 1.0, "precio_cierra": 1.0} for uc in ("CAYO", "VIEJO", "R05")])
    seguir = okx_publico.a_seguir(con, ranking, hoy); con.close()
    assert seguir[:40] == [f"R{i:02d}" for i in range(40)] and "CAYO" in seguir and "VIEJO" not in seguir and len(seguir) == 41


def test_analisis_sin_clave():
    os.environ.pop("ANTHROPIC_API_KEY", None)
    texto, riesgo = agente.analizar({"trader": "SIM001", "inst": "BTC-USDT-SWAP", "lado": "long", "apalancamiento": 5, "trades": 40})
    assert 1 <= riesgo <= 5 and "SIM001" in texto


def test_velas_simuladas():
    assert velas.recolectar(simulado=True, db=VDB, dias_sim=400, semilla=7) == 400
    hoy = dt.date.today()
    serie = velas.precios(hoy - dt.timedelta(days=30), hoy, db=VDB)
    assert len(serie) == 31 and serie[-1][0] == hoy.isoformat() and serie == sorted(serie) and all(p > 0 for _, p in serie)
    # con pinta de bitcoin: ningún día pasa el tope de ±25 % y muy pocos pasan el 15 %
    todo = velas.precios(hoy - dt.timedelta(days=399), hoy, db=VDB)
    rets = [abs(b[1] / a[1] - 1) for a, b in zip(todo, todo[1:])]
    assert len(todo) == 400 and max(rets) <= 0.29 and sum(1 for x in rets if x > 0.15) < len(rets) * 0.02
    # máximo y mínimo encierran a la apertura y al cierre
    con = sqlite3.connect(VDB)
    assert con.execute("SELECT COUNT(*) FROM velas WHERE maximo < MAX(apertura, cierre) OR minimo > MIN(apertura, cierre)").fetchone()[0] == 0
    con.close()
    # misma semilla, misma serie; otra semilla, otra serie
    assert velas.velas_simuladas(20, semilla=7)[-1][6] == velas.velas_simuladas(20, semilla=7)[-1][6]
    assert velas.velas_simuladas(20, semilla=7)[-1][6] != velas.velas_simuladas(20, semilla=8)[-1][6]
    assert velas.info(VDB)["origen"] == "simulado" and velas.ultimo_cierre(db=VDB)[0] == hoy.isoformat()
    assert velas.precios("2000-01-01", "2000-12-31", db=VDB) == [] and velas.precios("2000-01-01", "2000-12-31", db=os.path.join(TMP, "no.sqlite")) == []


def test_velas_formato_binance():
    """Sin red: el parseo del formato klines de Binance (lista de listas) con una respuesta falsa."""
    hoy = dt.date.today(); ahora_ms = int(time.time() * 1000)
    def k(fecha, o, h, l, c, v, cerrada=True):
        a = velas._ms(fecha); return [a, str(o), str(h), str(l), str(c), str(v), a + velas.DIA_MS - 1 if cerrada else ahora_ms + 10**7, "0", 0, "0", "0", "0"]
    falsa = [k(hoy - dt.timedelta(days=3), 60000, 61000, 59000, 60500, 1000), k(hoy - dt.timedelta(days=2), 60500, 62000, 60000, 61800, 1100),
             k(hoy - dt.timedelta(days=1), 61800, 62500, 61000, 61200, 900), k(hoy, 61200, 61500, 61000, 61300, 100, cerrada=False)]
    original = velas._get; pedidos = []
    velas._get = lambda path, params=None, base=None: (pedidos.append((path, params)) or falsa)
    try:
        db = os.path.join(TMP, "reales.sqlite")
        assert velas.recolectar(simulado=False, db=db, desde=hoy - dt.timedelta(days=3)) == 3   # la de hoy, sin cerrar, queda afuera
        assert pedidos[0][0] == "/api/v3/klines" and pedidos[0][1]["interval"] == "1d" and pedidos[0][1]["symbol"] == "BTCUSDT"
        assert velas.info(db)["origen"] == "binance"
        assert velas.precios(hoy - dt.timedelta(days=2), hoy, db=db) == [((hoy - dt.timedelta(days=2)).isoformat(), 61800.0), ((hoy - dt.timedelta(days=1)).isoformat(), 61200.0)]
        try: velas.recolectar(simulado=True, db=db); assert False, "no debe pisar velas reales con simuladas"
        except SystemExit: pass
        velas._get = lambda path, params=None, base=None: {"symbol": "BTCUSDT", "price": "64321.50"}
        assert velas.ultimo_precio() == 64321.5
    finally:
        velas._get = original


def test_referencia_bitcoin():
    r = backtest.correr(DB, top=10, min_trades=50, velas_db=VDB)
    b = r["bitcoin"]
    assert b["disponible"] and b["origen"] == "simulado" and b["dias"] > 100 and not b["cobertura_parcial"]
    assert b["retorno_neto_pct"] < b["retorno_pct"]            # comprar y vender una vez cuesta
    assert r["periodo"]["desde"] <= b["desde"] and b["hasta"] <= r["periodo"]["hasta"]   # mismas fechas que el backtest
    gano = r["retorno_pct"] > b["retorno_neto_pct"]
    assert ("LE GANÓ" in r["veredicto"]) == gano and ("NO le ganó" in r["veredicto"]) == (not gano)
    assert backtest.btc_hold(precios=[("2024-01-01", 100.0), ("2024-01-02", 110.0)]) == 10.0
    assert backtest.btc_hold(precios=[("2024-01-01", 100.0)]) is None
    assert backtest.btc_hold(db=VDB, desde=dt.date.today() - dt.timedelta(days=10), hasta=dt.date.today()) is not None
    # sin velas: lo dice, no se rompe, y el backtest da lo mismo
    r2 = backtest.correr(DB, top=10, min_trades=50, velas_db=os.path.join(TMP, "no-existe.sqlite"))
    assert r2["bitcoin"]["disponible"] is False and "velas.py" in r2["veredicto"] and r2["retorno_pct"] == r["retorno_pct"]


def test_informe_con_base_de_ejemplo():
    con = agente.abrir_db(ADB)
    ahora = dt.datetime(2026, 11, 8, 12, 0, 0)
    f = lambda d, h=10: (ahora - dt.timedelta(days=d, hours=h)).isoformat(timespec="seconds")
    orden_testnet = {"symbol": "BTCUSDT", "orderId": 123, "status": "FILLED", "executedQty": "0.00030000", "cummulativeQuoteQty": "19.50000000",
                     "fills": [{"price": "65000.0", "qty": "0.0003", "commission": "0.0000003", "commissionAsset": "BTC"}]}
    filas = [(f(1), "SIM001", "BTC-USDT-SWAP", "long", 65000.0, "a", 2, "aprobada", json.dumps({"dry": True, "simbolo": "BTCUSDT", "lado": "BUY", "usdt": 20.0})),
             (f(2), "SIM002", "BTC-USDT-SWAP", "long", 66000.0, "a", 3, "aprobada", json.dumps(orden_testnet)),
             (f(3), "SIM003", "BTC-USDT-SWAP", "long", 64000.0, "a", 4, "no", None),
             (f(4), "SIM004", "BTC-USDT-SWAP", "long", 64500.0, "a", 1, "sin_respuesta", None),
             (f(5), "SIM005", "BTC-USDT-SWAP", "short", 64800.0, "a", 3, "descartada: en spot solo se copian long", None),
             (f(5, 11), "SIM006", "BTC-USDT-SWAP", "long", 64900.0, "a", 2, "error al ordenar: timeout", None),
             (f(30), "SIM007", "BTC-USDT-SWAP", "long", 60000.0, "a", 2, "aprobada", json.dumps({"dry": True, "usdt": 20.0}))]   # vieja: fuera de la semana, cuenta en el acumulado
    con.executemany("INSERT INTO senales VALUES (?,?,?,?,?,?,?,?,?)", filas); con.commit(); con.close()
    texto, d = informe_semanal.armar(ADB, dias=7, precio_actual=70000.0, ahora=ahora, velas_db=VDB, red=False)
    assert d["senales"] == {"recibidas": 6, "aprobadas": 2, "rechazadas": 1, "sin_respuesta": 1, "descartadas": 1, "errores": 1, "otras": 0, "riesgo_promedio": 2.5}
    o = d["ordenes_periodo"]
    assert o["ordenes"] == 2 and o["testnet"] == 1 and o["dry_run"] == 1 and o["gastado_usdt"] == 39.5
    btc = 20 / 65000 + 0.0003; valor = btc * 70000; neta = valor - 39.5 - 39.5 * 0.001 - valor * 0.001
    assert abs(o["valor_usdt"] - valor) < 0.01 and abs(o["neta_usdt"] - neta) < 0.01
    assert d["acumulado"]["ordenes"] == 3 and d["acumulado"]["gastado_usdt"] == 59.5
    for frase in ("Señales recibidas: 6", "aprobadas (Sí): 2", "rechazadas (No): 1", "sin respuesta a los 30 min: 1", "70.000,00 USDT", "Testnet", "Ganancia neta estimada", "0,1 %",
                  "Bitcoin sin operar desde la primera compra (" + (ahora - dt.timedelta(days=30, hours=10)).date().isoformat(), "Bitcoin sin operar en los últimos 7 días"):
        assert frase in texto, frase
    assert "mismo período" not in texto
    # bitcoin se compara desde la primera compra (hace 30 días), no solo en los 7 días del informe
    assert d["primera_compra"] == (ahora - dt.timedelta(days=30, hours=10)).date().isoformat()
    serie = velas.precios(d["primera_compra"], ahora.date(), db=VDB)
    assert d["bitcoin_acumulado_pct"] == round((serie[-1][1] / serie[0][1] - 1) * 100, 2) and d["bitcoin_acumulado_pct"] != d["bitcoin_pct"]
    # sin precio a mano y sin red: usa la última vela guardada
    _, d2 = informe_semanal.armar(ADB, dias=7, ahora=ahora, velas_db=VDB, red=False)
    assert d2["precio"] == velas.ultimo_cierre(db=VDB)[1] and "última vela" in d2["fuente_precio"]
    # sin precio por ningún lado: no estima, pero no se rompe
    texto3, d3 = informe_semanal.armar(ADB, dias=7, ahora=ahora, velas_db=os.path.join(TMP, "nada.sqlite"), red=False)
    assert d3["precio"] is None and d3["acumulado"]["neta_usdt"] is None and "no lo pude conseguir" in texto3
    # período sin señales y base inexistente
    texto4, d4 = informe_semanal.armar(ADB, dias=7, precio_actual=70000.0, ahora=ahora - dt.timedelta(days=200), velas_db=VDB, red=False)
    assert d4["senales"]["recibidas"] == 0 and "No hubo ninguna señal" in texto4
    texto5, _ = informe_semanal.armar(os.path.join(TMP, "no-hay.sqlite"), precio_actual=70000.0, ahora=ahora, velas_db=VDB, red=False)
    assert "todavía no corrió" in texto5
    # sin claves de Telegram no manda nada
    os.environ.pop("TELEGRAM_TOKEN", None); os.environ.pop("TELEGRAM_CHAT", None)
    assert informe_semanal.enviar_telegram("hola") is False


if __name__ == "__main__":
    import inspect
    fallas = 0
    for n, f in list(globals().items()):
        if n.startswith("test_") and inspect.isfunction(f):
            try: f(); print("ok ", n)
            except AssertionError as e: fallas += 1; print("FALLA", n, e)
    sys.exit(1 if fallas else 0)
