"""Pruebas del asesor con la cartera real del 07/11 y datos simulados: python test_asesor.py"""
import os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from motor import Analisis, cargar_reglas, cargar_cartera, texto_aporte, texto_cierre
from fuentes import ny_abre_hora_ar
import datetime as dt

HERE = os.path.dirname(os.path.abspath(__file__))
R = cargar_reglas(os.path.join(HERE, "reglas.yaml"))
C = cargar_cartera(os.path.join(HERE, "cartera_ejemplo.json"))
AN = Analisis(C, R)


def test_pesos():
    assert abs(AN.peso("YM34O") - 30.3) < 0.1
    assert abs(AN.peso_bloque("consumo_masivo") - 38.1) < 0.1
    assert abs(AN.peso_bloque("liquidez") - 3.6) < 0.1


def test_incumplimientos():
    reglas = {i["regla"] + ":" + i["quien"] for i in AN.incumplimientos()}
    assert "tope_emisor:YPF" in reglas
    assert "liquidez:liquidez" in reglas
    assert "tope_sector:consumo_masivo" not in reglas  # 38,1 % está bajo el tope de 40


def test_costo():
    c = AN.costo_ida_vuelta(200000)
    assert 2400 < 2 * c["por_lado"] - 2 * 200000 * 0.0008 < 2440   # comisión 0,5 % + IVA por lado = 1.210 cada lado
    assert c["ventaja_minima_pct"] > c["pct"]


def test_aporte_va_a_liquidez_primero():
    pasos = AN.recomendar_aporte(40000)
    assert pasos[0]["destino"].startswith("liquidez")
    assert sum(p["monto"] for p in pasos) == 40000


def test_aporte_grande_sigue_al_bloque_mas_lejos():
    pasos = AN.recomendar_aporte(60000)
    destinos = " ".join(p["destino"] for p in pasos)
    assert "liquidez" in destinos
    assert "YPF" not in destinos and "YM34O" not in destinos  # nunca al emisor sobre su objetivo


def test_unidad_cara_espera():
    pasos = AN.recomendar_aporte(60000, precios_unidad={"SPY": 80000, "KO": 70000, "PEP": 70000, "PG": 70000, "O": 70000})
    assert any("esperar" in p["destino"] for p in pasos)


def test_textos():
    t = texto_aporte(AN, 40000); assert "Llegaron ARS 40.000" in t and "Alternativa" in t
    t2 = texto_cierre(AN, {"sp500_var_pct": -0.4, "mep_var_pct": 0.3}); assert "no operar" in t2


def test_horario_ny():
    assert ny_abre_hora_ar(dt.date(2026, 11, 8)) == "11:30"
    assert ny_abre_hora_ar(2026 and dt.date(2026, 7, 1)) == "10:30"


if __name__ == "__main__":
    import inspect
    fallas = 0
    for n, f in list(globals().items()):
        if n.startswith("test_") and inspect.isfunction(f):
            try: f(); print("ok ", n)
            except AssertionError as e: fallas += 1; print("FALLA", n, e)
    sys.exit(1 if fallas else 0)
