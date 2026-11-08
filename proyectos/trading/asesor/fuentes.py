"""Fuentes de datos del asesor. Todo lo de IOL es SOLO LECTURA. Cada función tiene un modo simulado para probar sin claves."""
import datetime as dt
import json, os
import urllib.request, urllib.parse

IOL_BASE = "https://api.invertironline.com"


def _get_json(url, headers=None, timeout=15):
    req = urllib.request.Request(url, headers=headers or {})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return json.loads(r.read().decode("utf-8"))


class IOL:
    """Cliente mínimo de la API v2 de IOL, solo endpoints de lectura. Las credenciales vienen de variables de entorno.
    El token se pide con grant_type=password y se renueva con refresh_token. No hay ninguna llamada a /operar."""

    def __init__(self, usuario=None, clave=None):
        self.usuario = usuario or os.environ.get("IOL_USER"); self.clave = clave or os.environ.get("IOL_PASS")
        self.token = None; self.refresh = None; self.vence = None

    def _token(self):
        if self.token and self.vence and dt.datetime.now() < self.vence - dt.timedelta(seconds=60):
            return self.token
        if not (self.usuario and self.clave):
            raise RuntimeError("Faltan IOL_USER e IOL_PASS en el entorno")
        datos = urllib.parse.urlencode({"username": self.usuario, "password": self.clave, "grant_type": "password"}).encode()
        req = urllib.request.Request(IOL_BASE + "/token", data=datos, headers={"Content-Type": "application/x-www-form-urlencoded"})
        with urllib.request.urlopen(req, timeout=20) as r:
            t = json.loads(r.read().decode("utf-8"))
        self.token = t["access_token"]; self.refresh = t.get("refresh_token")
        self.vence = dt.datetime.now() + dt.timedelta(seconds=int(t.get("expires_in", 900)))
        return self.token

    def _h(self):
        return {"Authorization": "Bearer " + self._token()}

    def estado_cuenta(self):
        return _get_json(IOL_BASE + "/api/v2/estadocuenta", self._h())

    def portafolio(self, pais="argentina"):
        return _get_json(IOL_BASE + f"/api/v2/portafolio/{pais}", self._h())

    def cotizacion(self, simbolo, mercado="bCBA"):
        return _get_json(IOL_BASE + f"/api/v2/{mercado}/Titulos/{simbolo}/Cotizacion", self._h())

    def a_cartera(self):
        """Convierte la respuesta de IOL al formato de cartera_ejemplo.json."""
        p = self.portafolio(); e = self.estado_cuenta()
        posiciones = []
        for a in p.get("activos", []):
            t = a.get("titulo", {})
            posiciones.append({"simbolo": t.get("simbolo"), "descripcion": t.get("descripcion"), "tipo": t.get("tipo"),
                               "valorizado": float(a.get("valorizado", 0)), "rendimiento_pct": float(a.get("gananciaPorcentaje", 0) or 0),
                               "cantidad": a.get("cantidad"), "precio_promedio": a.get("ppc")})
        saldo = 0.0
        for c in e.get("cuentas", []):
            if c.get("moneda", "").lower().startswith("peso"):
                saldo += float(c.get("disponible", 0) or 0)
        total = sum(x["valorizado"] for x in posiciones) + saldo
        return {"fecha": dt.date.today().isoformat(), "moneda": "ARS", "dolar_mep": None, "posiciones": posiciones, "saldo_pesos": saldo, "total": total, "variacion_dia_ars": sum(float(a.get("variacionDiaria", 0) or 0) for a in p.get("activos", []))}


def dolar(simulado=False):
    """Dólar MEP y CCL desde dolarapi.com (gratis). Simulado para pruebas."""
    if simulado:
        return {"mep": 1450.0, "ccl": 1480.0, "mep_var_pct": 0.3}
    d = _get_json("https://dolarapi.com/v1/dolares")
    out = {}
    for x in d:
        if x.get("casa") == "bolsa": out["mep"] = float(x["venta"])
        if x.get("casa") == "contadoconliqui": out["ccl"] = float(x["venta"])
    return out


def mercado_eeuu(simbolos, simulado=False):
    """Variación diaria de los subyacentes. Con yfinance si está instalado; simulado para pruebas."""
    if simulado:
        return {"SPY": -0.4, "KO": 0.8, "PEP": 1.2, "PG": 0.3, "O": -2.3}
    try:
        import yfinance as yf
    except ImportError:
        return {}
    out = {}
    for s in simbolos:
        try:
            h = yf.Ticker(s).history(period="5d")["Close"]
            if len(h) >= 2: out[s] = float((h.iloc[-1] / h.iloc[-2] - 1) * 100)
        except Exception:
            pass
    return out


def ny_abre_hora_ar(fecha=None):
    """Nueva York abre 9:30 ET; Argentina es UTC-3 fijo. Con horario de verano de EE. UU. (marzo a noviembre) son las 10:30; sin él, 11:30."""
    f = fecha or dt.date.today()
    # DST EE. UU.: segundo domingo de marzo a primer domingo de noviembre
    def nth_sunday(y, m, n):
        d = dt.date(y, m, 1); d += dt.timedelta(days=(6 - d.weekday()) % 7); return d + dt.timedelta(days=7 * (n - 1))
    inicio, fin = nth_sunday(f.year, 3, 2), nth_sunday(f.year, 11, 1)
    return "10:30" if inicio <= f < fin else "11:30"
