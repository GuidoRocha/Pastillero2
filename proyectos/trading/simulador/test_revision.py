"""Pruebas de la revisión de código del 08/11/2026 (revisor en la nube; trading-10 agregada por el verificador). Una por hallazgo,
cada una afirma el comportamiento CORRECTO: fallaban sobre el código de esa mañana y pasan desde que se aplicaron los arreglos
(misma fecha). Quedan como regresión: si alguna vuelve a fallar, volvió el error que documenta.
Corren sin red y sobre bases temporales: python test_revision.py"""
import contextlib, io, json, os, sqlite3, subprocess, sys, tempfile, urllib.error, urllib.request
import datetime as dt
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import okx_publico, backtest, agente, velas, informe_semanal

HERE = os.path.dirname(os.path.abspath(__file__))
TMP = tempfile.mkdtemp()


def _agente_en(db):
    """Hace que abrir_db() del agente use una base temporal (el default queda fijado al definir la función)."""
    orig = agente.abrir_db
    agente.abrir_db = lambda d=None: orig(db)
    return orig


def _correr_agente(*args):
    sys.argv = ["agente.py", *args]
    with contextlib.redirect_stdout(io.StringIO()):
        agente.main()


def test_trading_1_binance_rechaza_cualquier_host_que_no_sea_la_testnet():
    """El guardia es `"testnet.binance.vision" in base`: una URL con userinfo pasa y la orden firmada va a api.binance.com."""
    for base in ("https://testnet.binance.vision@api.binance.com", "https://testnet.binance.vision.atacante.com", "https://api.binance.com/?testnet.binance.vision"):
        try:
            agente.Binance(base=base, key="k", secret="s")
            assert False, f"aceptó {base}; el host real es {urllib.parse.urlparse(base).hostname}"
        except SystemExit:
            pass


def test_trading_2_perdida_diaria_se_registra():
    """La tabla estado se lee (perdida_<hoy>) pero nunca se escribe: el tope de pérdida diaria del 5 % no puede activarse."""
    db = os.path.join(TMP, "a2.sqlite"); orig = _agente_en(db)
    try:
        _correr_agente("--simulado", "--dry-run", "--ciclos", "1", "--espera", "0")
    finally:
        agente.abrir_db = orig
    con = sqlite3.connect(db)
    filas = con.execute("SELECT * FROM estado WHERE clave LIKE 'perdida_%'").fetchall(); con.close()
    assert filas, "después de operar, estado no tiene ninguna fila perdida_<fecha>: la protección es código muerto"


def test_trading_3_no_repite_senales_al_reiniciar():
    """`vistos` se arma con CAST(precio AS TEXT) en SQL y la clave nueva con str(precio) en Python: para 65010 (int) o floats de
    más de 15 dígitos no coinciden y la misma señal se vuelve a aprobar y comprar después de un reinicio."""
    db = os.path.join(TMP, "a3.sqlite"); orig = _agente_en(db)
    try:
        _correr_agente("--simulado", "--dry-run", "--ciclos", "2", "--espera", "0")
        con = sqlite3.connect(db); antes = con.execute("SELECT COUNT(*) FROM senales WHERE decision='aprobada'").fetchone()[0]; con.close()
        _correr_agente("--simulado", "--dry-run", "--ciclos", "2", "--espera", "0")   # "reinicio": mismas señales
        con = sqlite3.connect(db); despues = con.execute("SELECT COUNT(*) FROM senales WHERE decision='aprobada'").fetchone()[0]
        repetidas = con.execute("SELECT COUNT(*) FROM (SELECT 1 FROM senales GROUP BY trader, inst, lado, precio HAVING COUNT(*)>1)").fetchone()[0]; con.close()
    finally:
        agente.abrir_db = orig
    assert despues == antes and repetidas == 0, f"aprobadas antes={antes} después={despues}, claves repetidas={repetidas}"


def test_trading_4_backtest_puede_medir_solo_long_como_opera_el_agente():
    """El backtest acredita ganancias de shorts (la mitad de las operaciones simuladas) y el agente solo copia long: el veredicto
    que habilita la simulación en vivo mide otra estrategia. Tiene que poder correrse con los mismos lados que el agente."""
    db = os.path.join(TMP, "okx4.sqlite"); okx_publico.recolectar(simulado=True, db=db, dias_sim=180)
    todo = backtest.correr(db, top=10, min_trades=50, velas_db=None)
    solo = backtest.correr(db, top=10, min_trades=50, velas_db=None, solo_long=True)
    assert 0 < solo["operaciones"] < todo["operaciones"]


def _base_minima(fecha_ranking):
    """Ranking en `fecha_ranking` con X (mejor, sin posiciones) e Y; Y abre long el 10/06 a 60000 y cierra 40 min después a 60600."""
    db = os.path.join(TMP, f"okx-{fecha_ranking}.sqlite")
    if os.path.exists(db): os.remove(db)
    con = okx_publico.abrir(db)
    okx_publico.guardar_traders(con, fecha_ranking, [{"unique_code": "X", "pnl_ratio_90d": 5.0, "trades": 500}, {"unique_code": "Y", "pnl_ratio_90d": 1.0, "trades": 500}])
    a = backtest.ms(dt.date(2026, 6, 10)) + 12 * 3600 * 1000
    okx_publico.guardar_posiciones(con, [{"unique_code": "Y", "inst": "BTC-USDT-SWAP", "lado": "long", "abre_ms": a, "cierra_ms": a + 40 * 60000, "precio_abre": 60000.0, "precio_cierra": 60600.0}])
    con.close(); return db


def test_trading_5_no_saltea_el_mes_siguiente_al_primer_ranking():
    """meses(primera + 31 días, fin): con el primer ranking el 31/05 el primer mes medido es julio y junio se pierde entero,
    aunque el ranking del 31/05 es anterior a junio y sirve para elegir."""
    r = backtest.correr(_base_minima("2026-05-31"), top=2, min_trades=100, capital=100.0, riesgo=1.0, fee_pct=0.0, slippage_pct=0.0, velas_db=None)
    assert r["operaciones"] == 1 and r["periodo"]["desde"] == "2026-06-01", r


def test_trading_6_elegidos_sin_posiciones_quedan_a_la_vista():
    """X es el primero del ranking y no tiene ninguna posición en el mes (en el recolector real pasa cuando cae del top 40: el
    historial solo se baja para tr[:40] del ranking de HOY). El resultado tiene que decir cuántos elegidos no aportaron datos."""
    r = backtest.correr(_base_minima("2026-05-15"), top=2, min_trades=100, capital=100.0, riesgo=1.0, fee_pct=0.0, slippage_pct=0.0, velas_db=None)
    assert r["operaciones"] == 1
    assert r.get("elegidos_sin_posiciones") == 1, "el backtest no cuenta ni avisa los elegidos sin operaciones guardadas (sesgo de supervivencia del recolector)"


def test_trading_7_informe_compara_bitcoin_en_el_periodo_de_la_posicion():
    """La ganancia neta mostrada es el ACUMULADO desde la primera compra, pero 'Bitcoin sin operar en el mismo período' se calcula
    sobre los últimos N días del informe. Con una sola compra de hace 60 días, compara +133 % acumulado contra 7 días de bitcoin."""
    vdb = os.path.join(TMP, "velas7.sqlite"); velas.recolectar(simulado=True, db=vdb, dias_sim=400, semilla=7)
    adb = os.path.join(TMP, "a7.sqlite"); con = agente.abrir_db(adb)
    ahora = dt.datetime(2026, 11, 8, 12, 0, 0); hace60 = (ahora - dt.timedelta(days=60)).isoformat(timespec="seconds")
    con.execute("INSERT INTO senales VALUES (?,?,?,?,?,?,?,?,?)", (hace60, "SIM001", "BTC-USDT-SWAP", "long", 30000.0, "a", 2, "aprobada", json.dumps({"dry": True, "usdt": 20.0})))
    con.commit(); con.close()
    texto, d = informe_semanal.armar(adb, dias=7, precio_actual=70000.0, ahora=ahora, velas_db=vdb, red=False)
    assert d.get("bitcoin_acumulado_pct") is not None, "falta bitcoin desde la primera compra (2026-09-09) para comparar con la ganancia acumulada"
    assert "mismo período" not in texto or d["bitcoin_pct"] is None or d["acumulado"]["ordenes"] == d["ordenes_periodo"]["ordenes"]


def test_trading_8_el_bucle_sobrevive_un_error_de_red():
    """Con --ciclos 0 el agente tiene que seguir vivo si Telegram u OKX fallan; hoy la excepción sale de main() y la señal que
    estaba procesando no queda anotada."""
    db = os.path.join(TMP, "a8.sqlite"); orig = _agente_en(db); urlopen = urllib.request.urlopen
    os.environ["TELEGRAM_TOKEN"] = "000:relleno-no-es-clave"; os.environ["TELEGRAM_CHAT"] = "1"   # relleno: solo para entrar a la rama Telegram
    def caido(req, timeout=None): raise urllib.error.URLError("Telegram caído")
    urllib.request.urlopen = caido
    try:
        try:
            _correr_agente("--simulado", "--telegram", "--ciclos", "1", "--espera", "0")
        except Exception as e:
            assert False, f"main() murió con {type(e).__name__}: {e}"
        con = sqlite3.connect(db); n = con.execute("SELECT COUNT(*) FROM senales").fetchone()[0]; con.close()
        assert n >= 1, "la señal con error de red no quedó registrada"
    finally:
        urllib.request.urlopen = urlopen; agente.abrir_db = orig
        os.environ.pop("TELEGRAM_TOKEN", None); os.environ.pop("TELEGRAM_CHAT", None)


def test_trading_9_ranking_simulado_reproducible():
    """traders_simulados(fecha=...) usa hash(fecha), que cambia con PYTHONHASHSEED: el mismo --simulado da otro ranking y otro
    resultado de backtest en cada corrida (la LEEME cita −12,3 % como si fuera fijo)."""
    code = f"import sys; sys.path.insert(0, {HERE!r}); import okx_publico; print([t['unique_code'] for t in sorted(okx_publico.traders_simulados(fecha='2026-05-12'), key=lambda t: -t['pnl_ratio_90d'])[:5]])"
    salidas = {subprocess.run([sys.executable, "-c", code], env=dict(os.environ, PYTHONHASHSEED=s), capture_output=True, text=True).stdout.strip() for s in ("0", "1", "2")}
    assert len(salidas) == 1, f"top 5 distinto según la semilla de hash del proceso: {salidas}"


def test_trading_10_la_entrada_no_es_el_precio_del_trader():
    """La demora (retraso 5 + aprobación 30 min) solo filtra operaciones cerradas: la que sobrevive se acredita con precio_abre, el
    precio al que entró el trader 35 minutos antes de que el copiador pudiera comprar. Con un movimiento de +1 % en 40 minutos no se
    puede acreditar el 100 %: como mínimo, el modelo tiene que recortar lo que pasó antes de la entrada posible (35/40 del movimiento)."""
    r = backtest.correr(_base_minima("2026-05-15"), top=2, min_trades=100, capital=100.0, riesgo=1.0, fee_pct=0.0, slippage_pct=0.0, velas_db=None)
    assert r["operaciones"] == 1
    assert r["retorno_pct"] < 1.0, f"acreditó {r['retorno_pct']} % de un movimiento de +1,00 % con entrada posible 35 de los 40 minutos después de abrir"


if __name__ == "__main__":
    import inspect
    fallas = 0
    for n, f in list(globals().items()):
        if n.startswith("test_") and inspect.isfunction(f):
            try: f(); print("ok   ", n)
            except AssertionError as e: fallas += 1; print("FALLA", n, "->", str(e)[:200])
            except Exception as e: fallas += 1; print("FALLA", n, "->", type(e).__name__, str(e)[:200])
    print(f"\n{fallas} fallas (hallazgos trading-1 a trading-10: todos arreglados el 08/11/2026)")
    sys.exit(1 if fallas else 0)
