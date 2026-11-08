"""Pruebas del simulador sin red: python test_simulador.py"""
import json, os, sqlite3, sys, tempfile, time
import datetime as dt
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import okx_publico, backtest, agente, velas, informe_semanal

TMP = tempfile.mkdtemp()
DB = os.path.join(TMP, "okx.sqlite")
VDB = os.path.join(TMP, "velas.sqlite")
ADB = os.path.join(TMP, "agente.sqlite")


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


def test_comisiones_pesan():
    r_sin = backtest.correr(DB, top=10, min_trades=50, fee_pct=0.0, slippage_pct=0.0)
    r_con = backtest.correr(DB, top=10, min_trades=50, fee_pct=0.1, slippage_pct=0.05)
    assert r_con["capital_final"] < r_sin["capital_final"]


def test_binance_solo_testnet():
    try:
        agente.Binance(base="https://api.binance.com"); assert False, "debería rechazar producción"
    except SystemExit:
        pass
    b = agente.Binance(dry=True)
    assert b.orden_mercado("BTCUSDT", "BUY", 20)["dry"] is True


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
    for frase in ("Señales recibidas: 6", "aprobadas (Sí): 2", "rechazadas (No): 1", "sin respuesta a los 30 min: 1", "70.000,00 USDT", "Testnet", "Ganancia neta estimada", "0,1 %"):
        assert frase in texto, frase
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
