#!/usr/bin/env python3
"""Asesor de cartera: tres avisos por día por Telegram, aviso del aporte y resumen semanal. SOLO LECTURA: no opera.

Uso:
  python asesor.py --foto cartera_ejemplo.json --aviso apertura --simulado        # prueba sin claves, imprime
  python asesor.py --foto cartera_ejemplo.json --aviso aporte --monto 40000 --simulado
  python asesor.py --iol --aviso cierre --telegram                                   # con IOL_USER, IOL_PASS, TELEGRAM_TOKEN, TELEGRAM_CHAT
  python asesor.py --iol --loop --telegram                                           # queda corriendo y manda a las horas de reglas.yaml
"""
import argparse, datetime as dt, json, os, sqlite3, sys, time
import urllib.request, urllib.parse
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from motor import Analisis, cargar_reglas, cargar_cartera, texto_apertura, texto_mediodia, texto_cierre, texto_aporte, texto_semanal
import fuentes

HERE = os.path.dirname(os.path.abspath(__file__))
DB = os.path.join(HERE, "registro.sqlite")


def registrar(tipo, texto, cartera):
    con = sqlite3.connect(DB)
    con.execute("CREATE TABLE IF NOT EXISTS avisos (fecha TEXT, tipo TEXT, texto TEXT, total REAL, respuesta TEXT)")
    con.execute("INSERT INTO avisos VALUES (?,?,?,?,NULL)", (dt.datetime.now().isoformat(timespec="seconds"), tipo, texto, float(cartera.get("total", 0))))
    con.commit(); con.close()


def enviar_telegram(texto, botones=None):
    token, chat = os.environ.get("TELEGRAM_TOKEN"), os.environ.get("TELEGRAM_CHAT")
    if not (token and chat):
        print("[telegram] faltan TELEGRAM_TOKEN o TELEGRAM_CHAT; imprimo:\n" + texto); return
    datos = {"chat_id": chat, "text": texto}
    if botones:
        datos["reply_markup"] = json.dumps({"inline_keyboard": [[{"text": b, "callback_data": b} for b in botones]]})
    req = urllib.request.Request(f"https://api.telegram.org/bot{token}/sendMessage", data=urllib.parse.urlencode(datos).encode())
    with urllib.request.urlopen(req, timeout=20) as r:
        r.read()


def armar_mercado(an, simulado):
    m = {}
    try:
        d = fuentes.dolar(simulado); m.update(d)
        if d.get("mep"): an.c["dolar_mep"] = d["mep"]
    except Exception as e:
        print("[dolar] sin dato:", e)
    try:
        var = fuentes.mercado_eeuu([p["simbolo"] for p in an.c["posiciones"] if p.get("tipo") == "CEDEAR"], simulado)
        m["variaciones"] = var; m["sp500_var_pct"] = var.get("SPY")
    except Exception as e:
        print("[eeuu] sin dato:", e)
    m["ny_abre"] = fuentes.ny_abre_hora_ar()
    return m


def generar(aviso, an, simulado, monto=None):
    m = armar_mercado(an, simulado)
    if aviso == "apertura": return texto_apertura(an, m), None
    if aviso == "mediodia": return texto_mediodia(an, m), None
    if aviso == "cierre": return texto_cierre(an, m), None
    if aviso == "aporte": return texto_aporte(an, monto or 40000), ["Sí, hacelo así", "No, lo dejo en el fondo"]
    if aviso == "semanal": return texto_semanal(an), None
    if aviso == "inicial":
        inc = an.incumplimientos()
        t = ["Informe inicial. Reglas incumplidas hoy:"] + [f"  - {i['texto']}" for i in inc] if inc else ["Informe inicial: todas las reglas en orden."]
        t.append("Plan: nada se vende; los aportes van primero a liquidez hasta el 10 % y después al bloque más lejos de su objetivo. Costo de ese plan: cero comisiones de venta.")
        return "\n".join(t), None
    raise SystemExit("aviso desconocido")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--reglas", default=os.path.join(HERE, "reglas.yaml"))
    ap.add_argument("--foto", help="cartera en JSON (ver cartera_ejemplo.json)")
    ap.add_argument("--iol", action="store_true", help="leer la cartera de la API de IOL (solo lectura)")
    ap.add_argument("--aviso", choices=["apertura", "mediodia", "cierre", "aporte", "semanal", "inicial"])
    ap.add_argument("--monto", type=float); ap.add_argument("--simulado", action="store_true", help="dólar y mercado simulados")
    ap.add_argument("--telegram", action="store_true"); ap.add_argument("--loop", action="store_true")
    args = ap.parse_args()
    reglas = cargar_reglas(args.reglas)

    def cartera_actual():
        if args.iol: return fuentes.IOL().a_cartera()
        return cargar_cartera(args.foto or os.path.join(HERE, "cartera_ejemplo.json"))

    def correr(aviso, monto=None):
        c = cartera_actual(); an = Analisis(c, reglas)
        texto, botones = generar(aviso, an, args.simulado, monto)
        registrar(aviso, texto, c)
        if args.telegram: enviar_telegram(texto, botones)
        else: print(texto)

    if not args.loop:
        correr(args.aviso or "inicial", args.monto); return
    horarios = reglas["horarios_ar"]; hechos = set()
    print("[loop] esperando las horas", horarios)
    while True:
        ahora = dt.datetime.now(); hm = ahora.strftime("%H:%M"); dia = ahora.date().isoformat()
        if ahora.weekday() < 5:
            for nombre in ("apertura", "mediodia", "cierre"):
                if hm == horarios[nombre] and (dia, nombre) not in hechos:
                    correr(nombre); hechos.add((dia, nombre))
                    if nombre == "cierre" and ahora.weekday() == 4: correr("semanal")
        time.sleep(20)


if __name__ == "__main__":
    main()
