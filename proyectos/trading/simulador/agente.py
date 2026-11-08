#!/usr/bin/env python3
"""Agente de simulación en vivo: mira las posiciones abiertas de los traders elegidos (OKX público), analiza cada señal con
Claude Haiku si hay clave (si no, con una regla simple), pide aprobación por Telegram con botones y ejecuta SOLO en la
Testnet de Binance (plata ficticia). Cada señal, análisis, decisión y resultado queda en SQLite.
Protecciones en código:
 - la URL de Binance está fija en la testnet: se acepta únicamente https://testnet.binance.vision (hostname parseado, sin
   usuario, puerto, ruta ni query) y el programa se niega a arrancar con cualquier otra cosa;
 - tope por operación 2 % del capital simulado;
 - pérdida máxima diaria 5 %: como el agente no vende, no hay pérdida realizada; lo que se mide es la pérdida NO realizada de
   lo comprado hoy (USDT gastados menos el valor de ese BTC al último precio), derivada de la tabla senales en cada pasada
   y anotada en estado como perdida_<fecha>;
 - tope de exposición total: no compra si lo gastado acumulado más la operación supera el capital simulado;
 - sin respuesta en 30 minutos, la señal se descarta; si falla la red con Telegram, la señal queda anotada con el error y
   NO se compra, aunque después llegue el Sí.
Los traders a copiar salen de la MISMA consulta que usa el backtest (backtest.elegir: top N con al menos M operaciones).
Uso: python agente.py --simulado --dry-run      (todo simulado, aprueba solo, imprime)
     python agente.py --traders SIM001,SIM002 --telegram   (con TELEGRAM_TOKEN, TELEGRAM_CHAT, BINANCE_TESTNET_KEY, BINANCE_TESTNET_SECRET)"""
import argparse, hashlib, hmac, json, os, sqlite3, sys, time, urllib.parse, urllib.request
import datetime as dt
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import okx_publico, backtest, informe_semanal

HERE = os.path.dirname(os.path.abspath(__file__))
TESTNET_HOST = "testnet.binance.vision"
TESTNET = "https://" + TESTNET_HOST
DB = os.path.join(HERE, "agente.sqlite")


class Binance:
    """Cliente mínimo de Binance Spot. Solo testnet: si la base no es exactamente la testnet, no arranca."""

    def __init__(self, base=TESTNET, key=None, secret=None, dry=False):
        u = urllib.parse.urlparse(str(base))
        # Se compara el hostname PARSEADO, no una subcadena: 'https://testnet.binance.vision@api.binance.com' tiene la testnet
        # como usuario y manda la orden firmada a api.binance.com; 'testnet.binance.vision.atacante.com' y '...?testnet.binance.vision' también pasaban.
        if (u.scheme != "https" or u.hostname != TESTNET_HOST or u.username or u.password or u.port not in (None, 443)
                or u.path.strip("/") or u.query or u.fragment):
            raise SystemExit("Este agente solo opera en la Testnet de Binance (" + TESTNET + "). Base rechazada: " + str(base))
        self.base, self.dry = TESTNET, dry   # fija: precio() y las órdenes salen de acá
        self.key = key or os.environ.get("BINANCE_TESTNET_KEY"); self.secret = secret or os.environ.get("BINANCE_TESTNET_SECRET")

    def _firmado(self, path, params):
        params["timestamp"] = int(time.time() * 1000)
        q = urllib.parse.urlencode(params)
        firma = hmac.new(self.secret.encode(), q.encode(), hashlib.sha256).hexdigest()
        req = urllib.request.Request(self.base + path + "?" + q + "&signature=" + firma, method="POST", headers={"X-MBX-APIKEY": self.key})
        with urllib.request.urlopen(req, timeout=20) as r:
            return json.loads(r.read().decode("utf-8"))

    def precio(self, simbolo="BTCUSDT"):
        with urllib.request.urlopen(self.base + "/api/v3/ticker/price?symbol=" + simbolo, timeout=10) as r:
            return float(json.loads(r.read().decode("utf-8"))["price"])

    def orden_mercado(self, simbolo, lado, usdt):
        if self.dry or not (self.key and self.secret):
            return {"dry": True, "simbolo": simbolo, "lado": lado, "usdt": usdt}
        return self._firmado("/api/v3/order", {"symbol": simbolo, "side": lado, "type": "MARKET", "quoteOrderQty": round(usdt, 2)})


def abrir_db(db=DB):
    con = sqlite3.connect(db)
    con.execute("CREATE TABLE IF NOT EXISTS senales (fecha TEXT, trader TEXT, inst TEXT, lado TEXT, precio REAL, analisis TEXT, riesgo INTEGER, decision TEXT, orden TEXT)")
    con.execute("CREATE TABLE IF NOT EXISTS estado (clave TEXT PRIMARY KEY, valor TEXT)")
    con.commit(); return con


def estado(con, clave, valor=None):
    """Lee (valor=None) o guarda un valor de la tabla estado. Devuelve el texto guardado o None."""
    if valor is not None:
        con.execute("INSERT OR REPLACE INTO estado VALUES (?,?)", (clave, str(valor))); con.commit()
    fila = con.execute("SELECT valor FROM estado WHERE clave=?", (clave,)).fetchone()
    return fila[0] if fila else None


def clave_senal(trader, inst, lado, precio):
    """Identifica una posición del trader. La MISMA función para lo leído de la base y para la señal nueva: repr(float) coincide tras
    la ida y vuelta por SQLite (antes se comparaba CAST(precio AS TEXT) de SQL con str(precio) de Python: '65010.0' contra
    '65010', y al reiniciar el agente volvía a aprobar y comprar las mismas señales)."""
    return f"{trader}|{inst}|{lado}|{float(precio or 0)!r}"


def comprado(con, desde_iso=None):
    """(USDT gastados, BTC comprados) según las órdenes anotadas en senales desde `desde_iso` (todas si None). Mismo parseo que el
    informe semanal: dry-run al precio de la señal; Testnet con cummulativeQuoteQty y executedQty."""
    q, args = "SELECT fecha, precio, orden FROM senales WHERE orden IS NOT NULL", []
    if desde_iso: q += " AND fecha>=?"; args.append(desde_iso)
    ords = informe_semanal.ordenes([{"fecha": f, "precio": p, "orden": o} for f, p, o in con.execute(q, args)])
    return sum(o["usdt"] for o in ords), sum(o["btc"] for o in ords)


def precio_btc(bnc, senales=()):
    """Precio de BTC para valuar lo comprado hoy. Ticker público de la Testnet (sin clave); en dry-run o sin red, el de la última
    señal de BTC-USDT que llegó (en --simulado es un número inventado); si no hay ninguno, None y no se puede medir."""
    if not bnc.dry:
        try: return bnc.precio("BTCUSDT")
        except Exception as e: print(f"[red] sin ticker de la Testnet ({type(e).__name__}); valúo con el precio de la última señal")
    btc = [float(s["precio"]) for s in senales if str(s.get("inst", "")).startswith("BTC-USDT") and s.get("precio")]
    return btc[-1] if btc else None


def perdida_del_dia(con, hoy, precio):
    """Pérdida NO realizada de las compras de hoy (USDT gastados menos lo que vale hoy ese BTC); 0 si van ganando. Se anota en
    estado como perdida_<hoy>. Con precio None no se puede medir y devuelve None."""
    if not precio: return None
    gastado, btc = comprado(con, hoy)
    perdida = max(0.0, gastado - btc * precio)
    estado(con, "perdida_" + hoy, f"{perdida:.4f}")
    return perdida


def analizar(senal):
    """Análisis corto. Con ANTHROPIC_API_KEY usa Haiku 5.5; sin clave, una regla: riesgo alto si el trader tiene pocas operaciones o apalancamiento alto."""
    key = os.environ.get("ANTHROPIC_API_KEY")
    if key:
        try:
            cuerpo = json.dumps({"model": "claude-haiku-5-5", "max_tokens": 200, "messages": [{"role": "user", "content": f"Señal de copy trading: {json.dumps(senal)}. En dos líneas en castellano: contexto y un riesgo de 1 a 5 (formato 'RIESGO: n'). No recomiendes comprar ni vender."}]}).encode()
            req = urllib.request.Request("https://api.anthropic.com/v1/messages", data=cuerpo, headers={"x-api-key": key, "anthropic-version": "2023-06-01", "content-type": "application/json"})
            with urllib.request.urlopen(req, timeout=30) as r:
                texto = json.loads(r.read().decode("utf-8"))["content"][0]["text"]
            riesgo = int(next((c for c in texto.split("RIESGO:")[-1] if c.isdigit()), "3"))
            return texto.strip(), riesgo
        except Exception as e:
            return f"(sin análisis: {e})", 3
    riesgo = 2 + (1 if senal.get("apalancamiento", 1) > 3 else 0) + (1 if senal.get("trades", 100) < 100 else 0) + (1 if senal.get("lado") == "short" else 0)
    return f"Regla simple: {senal['trader']} abrió {senal['lado']} en {senal['inst']} con apalancamiento {senal.get('apalancamiento', 1)}. En spot solo se copian los long.", min(5, riesgo)


def _telegram(token, metodo, datos=None, timeout=30):
    url = f"https://api.telegram.org/bot{token}/{metodo}"
    req = urllib.request.Request(url, data=urllib.parse.urlencode(datos).encode()) if datos else url
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return json.loads(r.read().decode("utf-8"))


def pedir_aprobacion(texto, telegram, timeout_s=1800, dry=False, con=None):
    """Manda el mensaje con botones y espera la respuesta por getUpdates. En dry-run aprueba al toque.
    Devuelve 'si', 'no', 'sin_respuesta' o 'error de red: ...'. Si falla el envío, no se compra; si el mensaje salió pero no se
    pudo leer la respuesta (tres fallas seguidas), tampoco: queda anotado y el Sí tardío se ignora (el callback es de otro mensaje).
    El offset de getUpdates se guarda en estado para no releer callbacks viejos al reiniciar."""
    if dry or not telegram:
        print("[aprobación simulada] SÍ\n" + texto); return "si"
    token, chat = os.environ.get("TELEGRAM_TOKEN"), os.environ.get("TELEGRAM_CHAT")
    datos = {"chat_id": chat, "text": texto, "reply_markup": json.dumps({"inline_keyboard": [[{"text": "Sí", "callback_data": "si"}, {"text": "No", "callback_data": "no"}]]})}
    try:
        msg = _telegram(token, "sendMessage", datos, timeout=20)["result"]["message_id"]
    except Exception as e:
        return f"error de red: no se pudo mandar el aviso ({type(e).__name__})"
    offset = estado(con, "telegram_offset") if con else None
    fin = time.time() + timeout_s; errores = 0
    while time.time() < fin:
        try:
            ups = _telegram(token, "getUpdates", {"timeout": 20, **({"offset": offset} if offset else {})}).get("result", [])
            errores = 0
        except Exception as e:
            errores += 1
            if errores >= 3:
                return f"error de red: sin respuesta leída ({type(e).__name__}); no se compra aunque después llegue el Sí"
            time.sleep(5); continue
        for u in ups:
            offset = u["update_id"] + 1
            if con: estado(con, "telegram_offset", offset)
            cb = u.get("callback_query")
            if cb and cb.get("message", {}).get("message_id") == msg:
                return cb.get("data")
    return "sin_respuesta"


def senales_okx(codigos):
    """Posiciones abiertas hoy de cada trader (endpoint público). Lanza si OKX no responde: el que llama decide seguir."""
    out = []
    for uc in codigos:
        for p in okx_publico._get("/api/v5/copytrading/public-current-subpositions", {"instType": "SWAP", "uniqueCode": uc, "limit": 20}):
            out.append({"trader": uc, "inst": p.get("instId"), "lado": p.get("posSide"), "precio": float(p.get("openAvgPx", 0) or 0), "apalancamiento": float(p.get("lever", 1) or 1)})
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--traders", help="códigos separados por coma; por defecto los --top del último ranking en okx.sqlite con al menos --min-trades operaciones (la consulta del backtest)")
    ap.add_argument("--top", type=int, default=5, help="cuántos del último ranking copiar"); ap.add_argument("--min-trades", type=int, default=100, help="mínimo de operaciones del trader, como en el backtest")
    ap.add_argument("--simulado", action="store_true", help="señales de traders simulados (sin red)")
    ap.add_argument("--dry-run", action="store_true", help="no manda Telegram ni órdenes ni consulta precios; aprueba e imprime")
    ap.add_argument("--telegram", action="store_true"); ap.add_argument("--capital", type=float, default=1000.0, help="capital simulado en USDT en la testnet")
    ap.add_argument("--ciclos", type=int, default=1, help="cuántas pasadas hacer (0 = infinito)")
    ap.add_argument("--espera", type=int, default=300, help="segundos entre pasadas")
    a = ap.parse_args()
    con = abrir_db(); bnc = Binance(dry=a.dry_run)
    tope_op = 0.02 * a.capital; perdida_max_dia = 0.05 * a.capital
    vistos = {clave_senal(*r) for r in con.execute("SELECT trader, inst, lado, precio FROM senales")}
    ciclo = 0
    while True:
        ciclo += 1
        hoy = dt.date.today().isoformat()
        if a.simulado:
            trs = okx_publico.traders_simulados(5, semilla=ciclo)
            senales = [{"trader": t["unique_code"], "inst": "BTC-USDT-SWAP", "lado": "long" if ciclo % 2 else "short", "precio": 65000 + ciclo * 10, "apalancamiento": 2, "trades": t["trades"]} for t in trs[:2]]
        else:
            try:
                if a.traders: codigos = a.traders.split(",")
                else:
                    okx = sqlite3.connect(okx_publico.DB); codigos = backtest.elegir(okx, backtest.ultimo_ranking(okx), a.top, a.min_trades); okx.close()
                senales = senales_okx(codigos)
            except Exception as e:   # OKX o la base no respondieron: no hubo señal, nada que anotar; se vuelve a intentar
                print(f"[red] sin señales de OKX ({type(e).__name__}: {e}); pruebo en {a.espera} s"); senales = []
        precio = precio_btc(bnc, senales)
        perdida_hoy = perdida_del_dia(con, hoy, precio)
        if perdida_hoy is None: print("[aviso] sin precio de BTC: no puedo medir la pérdida del día")
        gastado_total, _ = comprado(con)
        for s in senales:
            clave = clave_senal(s["trader"], s["inst"], s["lado"], s["precio"])
            if clave in vistos: continue
            vistos.add(clave)
            analisis, riesgo = analizar(s)
            if s["lado"] != "long":
                decision, orden = "descartada: en spot solo se copian long", None
            elif perdida_hoy is not None and perdida_hoy >= perdida_max_dia:
                decision, orden = f"descartada: pérdida máxima diaria alcanzada ({perdida_hoy:.2f} de {perdida_max_dia:.2f} USDT)", None
            elif gastado_total + tope_op > a.capital:
                decision, orden = f"descartada: exposición total ({gastado_total:.2f} USDT comprometidos de {a.capital:.2f})", None
            else:
                texto = f"Señal de {s['trader']}: {s['lado']} {s['inst']} a {s['precio']}\n{analisis}\nRiesgo {riesgo}/5. Comprar {tope_op:.2f} USDT en la Testnet?"
                resp = pedir_aprobacion(texto, a.telegram, dry=a.dry_run, con=con)
                if resp == "si":
                    try:
                        orden = bnc.orden_mercado("BTCUSDT", "BUY", tope_op); decision = "aprobada"; gastado_total += tope_op
                    except Exception as e:
                        orden, decision = None, f"error al ordenar: {e}"
                else:
                    orden, decision = None, resp
            con.execute("INSERT INTO senales VALUES (?,?,?,?,?,?,?,?,?)", (dt.datetime.now().isoformat(timespec="seconds"), s["trader"], s["inst"], s["lado"], s["precio"], analisis, riesgo, decision, json.dumps(orden) if orden else None))
            con.commit()
            print(f"[{decision}] {s['trader']} {s['lado']} {s['inst']} riesgo {riesgo}")
        if a.ciclos and ciclo >= a.ciclos: break
        time.sleep(a.espera)


if __name__ == "__main__":
    main()
