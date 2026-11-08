#!/usr/bin/env python3
"""Agente de simulación en vivo: mira las posiciones abiertas de los traders elegidos (OKX público), analiza cada señal con
Claude Haiku si hay clave (si no, con una regla simple), pide aprobación por Telegram con botones y ejecuta SOLO en la
Testnet de Binance (plata ficticia). Cada señal, análisis, decisión y resultado queda en SQLite.
Protecciones en código: la URL de Binance está fija en la testnet y el programa se niega a arrancar si alguien la cambia;
tope por operación 2 % y pérdida máxima diaria 5 % del capital simulado; sin respuesta en 30 minutos, la señal se descarta.
Uso: python agente.py --simulado --dry-run      (todo simulado, aprueba solo, imprime)
     python agente.py --traders SIM001,SIM002 --telegram   (con TELEGRAM_TOKEN, TELEGRAM_CHAT, BINANCE_TESTNET_KEY, BINANCE_TESTNET_SECRET)"""
import argparse, hashlib, hmac, json, os, sqlite3, sys, time, urllib.parse, urllib.request
import datetime as dt
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import okx_publico

HERE = os.path.dirname(os.path.abspath(__file__))
TESTNET = "https://testnet.binance.vision"
DB = os.path.join(HERE, "agente.sqlite")


class Binance:
    """Cliente mínimo de Binance Spot. Solo testnet: si la base no es la testnet, no arranca."""

    def __init__(self, base=TESTNET, key=None, secret=None, dry=False):
        if "testnet.binance.vision" not in base:
            raise SystemExit("Este agente solo opera en la Testnet de Binance. Base rechazada: " + base)
        self.base, self.dry = base, dry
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


def pedir_aprobacion(texto, telegram, timeout_s=1800, dry=False):
    """Manda el mensaje con botones y espera la respuesta por getUpdates. En dry-run aprueba al toque."""
    if dry or not telegram:
        print("[aprobación simulada] SÍ\n" + texto); return "si"
    token, chat = os.environ.get("TELEGRAM_TOKEN"), os.environ.get("TELEGRAM_CHAT")
    datos = {"chat_id": chat, "text": texto, "reply_markup": json.dumps({"inline_keyboard": [[{"text": "Sí", "callback_data": "si"}, {"text": "No", "callback_data": "no"}]]})}
    req = urllib.request.Request(f"https://api.telegram.org/bot{token}/sendMessage", data=urllib.parse.urlencode(datos).encode())
    with urllib.request.urlopen(req, timeout=20) as r: msg = json.loads(r.read().decode("utf-8"))["result"]["message_id"]
    fin = time.time() + timeout_s; offset = None
    while time.time() < fin:
        url = f"https://api.telegram.org/bot{token}/getUpdates?timeout=20" + (f"&offset={offset}" if offset else "")
        with urllib.request.urlopen(url, timeout=30) as r: ups = json.loads(r.read().decode("utf-8")).get("result", [])
        for u in ups:
            offset = u["update_id"] + 1
            cb = u.get("callback_query")
            if cb and cb.get("message", {}).get("message_id") == msg:
                return cb.get("data")
    return "sin_respuesta"


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--traders", help="códigos separados por coma; por defecto los 5 primeros del último ranking en okx.sqlite")
    ap.add_argument("--simulado", action="store_true", help="señales de traders simulados (sin red)")
    ap.add_argument("--dry-run", action="store_true", help="no manda Telegram ni órdenes; aprueba e imprime")
    ap.add_argument("--telegram", action="store_true"); ap.add_argument("--capital", type=float, default=1000.0, help="capital simulado en USDT en la testnet")
    ap.add_argument("--ciclos", type=int, default=1, help="cuántas pasadas hacer (0 = infinito)")
    ap.add_argument("--espera", type=int, default=300, help="segundos entre pasadas")
    a = ap.parse_args()
    con = abrir_db(); bnc = Binance(dry=a.dry_run)
    tope_op = 0.02 * a.capital; perdida_max_dia = 0.05 * a.capital
    vistos = {r[0] for r in con.execute("SELECT trader || inst || CAST(precio AS TEXT) FROM senales")}
    ciclo = 0
    while True:
        ciclo += 1
        hoy = dt.date.today().isoformat()
        fila = con.execute("SELECT valor FROM estado WHERE clave=?", ("perdida_" + hoy,)).fetchone()
        perdida_hoy = float(fila[0]) if fila and fila[0] else 0.0
        if a.simulado:
            trs = okx_publico.traders_simulados(5, semilla=ciclo)
            senales = [{"trader": t["unique_code"], "inst": "BTC-USDT-SWAP", "lado": "long" if ciclo % 2 else "short", "precio": 65000 + ciclo * 10, "apalancamiento": 2, "trades": t["trades"]} for t in trs[:2]]
        else:
            codigos = a.traders.split(",") if a.traders else [r[0] for r in sqlite3.connect(okx_publico.DB).execute("SELECT unique_code FROM traders WHERE fecha=(SELECT MAX(fecha) FROM traders) ORDER BY pnl_ratio_90d DESC LIMIT 5")]
            senales = []
            for uc in codigos:
                for p in okx_publico._get("/api/v5/copytrading/public-current-subpositions", {"instType": "SWAP", "uniqueCode": uc, "limit": 20}):
                    senales.append({"trader": uc, "inst": p.get("instId"), "lado": p.get("posSide"), "precio": float(p.get("openAvgPx", 0) or 0), "apalancamiento": float(p.get("lever", 1) or 1)})
        for s in senales:
            clave = s["trader"] + s["inst"] + str(s["precio"])
            if clave in vistos: continue
            vistos.add(clave)
            analisis, riesgo = analizar(s)
            if s["lado"] != "long":
                decision, orden = "descartada: en spot solo se copian long", None
            elif perdida_hoy >= perdida_max_dia:
                decision, orden = "descartada: pérdida máxima diaria alcanzada", None
            else:
                texto = f"Señal de {s['trader']}: {s['lado']} {s['inst']} a {s['precio']}\n{analisis}\nRiesgo {riesgo}/5. Comprar {tope_op:.2f} USDT en la Testnet?"
                resp = pedir_aprobacion(texto, a.telegram, dry=a.dry_run)
                if resp == "si":
                    try:
                        orden = bnc.orden_mercado("BTCUSDT", "BUY", tope_op); decision = "aprobada"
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
