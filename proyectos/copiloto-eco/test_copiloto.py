"""Pruebas del copiloto sin auto ni voz: python -m pytest -q  (o python test_copiloto.py)."""
import os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from copiloto import Reglas, Viaje, cargar_reglas
from simulador import Lectura, simular

CFG = cargar_reglas(os.path.join(os.path.dirname(os.path.abspath(__file__)), "reglas.yaml"))


def serie(puntos):
    """puntos: lista de (t, rpm, velocidad, acelerador)."""
    return [Lectura(t, rpm, v, a, 30, 85, 5) for t, rpm, v, a in puntos]


def avisos_de(puntos):
    r = Reglas(CFG); return [r.evaluar(l) for l in serie(puntos)]


def test_subir_cambio():
    av = avisos_de([(0, 1500, 30, 30), (1, 2200, 35, 30), (2, 2700, 40, 30)])
    assert "subir_cambio" in av


def test_no_sube_con_mucha_carga():
    av = avisos_de([(0, 1500, 30, 90), (1, 2200, 35, 90), (2, 2700, 40, 90)])
    assert "subir_cambio" not in av


def test_bajar_cambio():
    av = avisos_de([(0, 1500, 40, 20), (1, 1100, 38, 80), (2, 1000, 36, 85)])
    assert "bajar_cambio" in av


def test_brusco():
    av = avisos_de([(0, 1500, 20, 10), (0.5, 1800, 22, 70)])
    assert "brusco" in av


def test_rodar():
    av = avisos_de([(0, 2000, 60, 25), (1, 1900, 60, 0)])
    assert "rodar" in av


def test_ralenti():
    pts = [(t, 850, 0, 0) for t in range(0, 70)]
    assert "ralenti" in avisos_de(pts)


def test_no_repite_seguido():
    pts = [(t, 2800, 40 + t, 30) for t in range(0, 6)]
    av = avisos_de(pts)
    assert av.count("subir_cambio") == 1


def test_perfiles_simulados():
    def resumen(perfil):
        r = Reglas(CFG); v = Viaje(CFG)
        for lec in simular(perfil, 240, 3):
            v.registrar(lec, r.evaluar(lec))
        return v.resumen()
    ef, br = resumen("eficiente"), resumen("brusco")
    assert ef["nota"] > br["nota"], (ef, br)
    assert ef["distancia_km"] > 0.5 and br["litros_cada_100km_estimado"] is not None


if __name__ == "__main__":
    import inspect
    fallas = 0
    for n, f in list(globals().items()):
        if n.startswith("test_") and inspect.isfunction(f):
            try: f(); print("ok ", n)
            except AssertionError as e: fallas += 1; print("FALLA", n, e)
    sys.exit(1 if fallas else 0)
