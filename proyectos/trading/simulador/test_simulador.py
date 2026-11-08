"""Pruebas del simulador sin red: python test_simulador.py"""
import os, sqlite3, sys, tempfile
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import okx_publico, backtest, agente

TMP = tempfile.mkdtemp()
DB = os.path.join(TMP, "okx.sqlite")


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


if __name__ == "__main__":
    import inspect
    fallas = 0
    for n, f in list(globals().items()):
        if n.startswith("test_") and inspect.isfunction(f):
            try: f(); print("ok ", n)
            except AssertionError as e: fallas += 1; print("FALLA", n, e)
    sys.exit(1 if fallas else 0)
