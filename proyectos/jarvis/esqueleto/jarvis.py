#!/usr/bin/env python3
"""Jarvis etapa 1, esqueleto probado: un asistente por Telegram con memoria en SQLite, herramientas enchufables
(agenda, mail, cobros) con versiones simuladas, listas de autonomía (hace solo / avisa / pregunta) y cerebro
intercambiable: Claude por API si hay clave, o un cerebro de reglas para probar sin gastar.
Uso: python jarvis.py --consola            (hablar por teclado, sin Telegram)
     python jarvis.py --telegram           (con TELEGRAM_TOKEN; opcional ANTHROPIC_API_KEY)
     python jarvis.py --prueba             (corre los diez mensajes de prueba de AUTONOMIA.md y muestra qué hizo)"""
import argparse, datetime as dt, json, os, re, sqlite3, sys, time, urllib.parse, urllib.request
import yaml

HERE = os.path.dirname(os.path.abspath(__file__))
DB = os.path.join(HERE, "memoria.sqlite")


# ---------------- memoria ----------------
class Memoria:
    def __init__(self, path=DB):
        self.con = sqlite3.connect(path)
        self.con.executescript("""
        CREATE TABLE IF NOT EXISTS hechos (fecha TEXT, clave TEXT, valor TEXT);
        CREATE TABLE IF NOT EXISTS mensajes (fecha TEXT, quien TEXT, texto TEXT);
        CREATE TABLE IF NOT EXISTS acciones (fecha TEXT, herramienta TEXT, accion TEXT, nivel TEXT, resultado TEXT);
        """)

    def recordar(self, clave, valor):
        self.con.execute("INSERT INTO hechos VALUES (?,?,?)", (dt.datetime.now().isoformat(timespec="seconds"), clave.lower().strip(), valor.strip())); self.con.commit()

    def buscar(self, texto):
        palabras = [p for p in re.findall(r"\w+", texto.lower()) if len(p) > 3]
        if not palabras: return []
        q = " OR ".join("clave LIKE ? OR valor LIKE ?" for _ in palabras)
        args = []
        for p in palabras: args += [f"%{p}%", f"%{p}%"]
        return self.con.execute(f"SELECT fecha, clave, valor FROM hechos WHERE {q} ORDER BY fecha DESC LIMIT 8", args).fetchall()

    def todo(self):
        return self.con.execute("SELECT fecha, clave, valor FROM hechos ORDER BY fecha DESC LIMIT 50").fetchall()

    def mensaje(self, quien, texto):
        self.con.execute("INSERT INTO mensajes VALUES (?,?,?)", (dt.datetime.now().isoformat(timespec="seconds"), quien, texto)); self.con.commit()

    def ultimos(self, n=12):
        return self.con.execute("SELECT quien, texto FROM mensajes ORDER BY rowid DESC LIMIT ?", (n,)).fetchall()[::-1]

    def accion(self, herramienta, accion, nivel, resultado):
        self.con.execute("INSERT INTO acciones VALUES (?,?,?,?,?)", (dt.datetime.now().isoformat(timespec="seconds"), herramienta, accion, nivel, resultado)); self.con.commit()


# ---------------- herramientas (versiones simuladas; las reales van en herramientas_reales.py) ----------------
class Herramientas:
    """Cada herramienta devuelve texto. Las versiones reales (Gmail, Google Calendar, Mercado Pago, Groq Whisper)
    se enchufan reemplazando estos métodos; la interfaz no cambia."""

    def __init__(self, datos_dir=None):
        self.dir = datos_dir or os.path.join(HERE, "datos_prueba")

    def _leer(self, nombre):
        p = os.path.join(self.dir, nombre)
        return json.load(open(p, encoding="utf-8")) if os.path.exists(p) else []

    def agenda(self, dia="hoy"):
        eventos = self._leer("agenda.json")
        hoy = dt.date.today(); objetivo = hoy + dt.timedelta(days=1) if dia == "mañana" else hoy
        lista = [e for e in eventos if e.get("fecha") in (objetivo.isoformat(), dia)]
        if not lista: return f"No tenés nada agendado {dia}."
        return f"Agenda de {dia}: " + "; ".join(f"{e['hora']} {e['titulo']}" for e in sorted(lista, key=lambda x: x["hora"]))

    def mails(self):
        ms = [m for m in self._leer("mails.json") if not m.get("leido")]
        if not ms: return "No hay mails sin leer."
        return f"{len(ms)} mails sin leer: " + "; ".join(f"{m['de']}: {m['asunto']}" for m in ms[:5])

    def cobros(self):
        cs = self._leer("cobros.json")
        if not cs: return "Sin cobros nuevos en Mercado Pago."
        total = sum(c["monto"] for c in cs)
        return f"{len(cs)} cobros por ARS {total:,.0f}: ".replace(",", ".") + "; ".join(f"{c['de']} ARS {c['monto']:,.0f}".replace(",", ".") for c in cs)

    def transcribir(self, ruta_audio):
        return "(transcripción simulada del audio)"

    def mandar_mensaje(self, a, texto):
        return f"(simulado) mensaje a {a}: {texto}"

    def pagar(self, a, monto):
        return f"(simulado) pago de ARS {monto} a {a}"


# ---------------- autonomía ----------------
def cargar_autonomia(path=None):
    with open(path or os.path.join(HERE, "autonomia.yaml"), encoding="utf-8") as f:
        return yaml.safe_load(f)


def nivel_de(accion, aut):
    for nivel in ("hace_solo", "avisa", "pregunta"):
        if accion in aut.get(nivel, []): return nivel
    return "pregunta"  # lo desconocido siempre pregunta


# ---------------- cerebro ----------------
INTENCIONES = [
    ("agenda_manana", r"\b(mañana|manana)\b.*\b(tengo|agenda|turno)|\bagenda\b.*\bmañana\b|qué tengo mañana|que tengo manana"),
    ("agenda_hoy", r"\b(hoy)\b.*\b(tengo|agenda)|\bagenda\b|qué tengo hoy"),
    ("mails", r"\bmail|correo|gmail\b"),
    ("cobros", r"\bcobro|cobré|pago.*lleg|mercado ?pago|plata.*entr"),
    ("recordar", r"^(acordate|record[aá]|anot[aá])\b"),
    ("preguntar_memoria", r"\b(te acord[aá]s|qu[eé] te dije|qu[eé] te cont[eé]|cu[aá]l era|cómo se llama|como se llama)\b"),
    ("mandar", r"\b(mand[aá]le|escribile|decile)\b"),
    ("pagar", r"\b(pag[aá]le|transfer[ií]|pag[aá])\b"),
]


class CerebroReglas:
    """Sin clave de API: reconoce intenciones con expresiones regulares. Sirve para probar el flujo entero sin gastar."""

    def pensar(self, texto, contexto):
        t = texto.lower().strip()
        for nombre, patron in INTENCIONES:
            if re.search(patron, t):
                return nombre, t
        return "charla", t


class CerebroClaude:
    """Con ANTHROPIC_API_KEY: Haiku 5.5 clasifica la intención y redacta; Sonnet 5.5 solo si la pregunta es compleja."""

    def __init__(self, modelo="claude-haiku-5-5"):
        self.key = os.environ["ANTHROPIC_API_KEY"]; self.modelo = modelo

    def _llamar(self, sistema, mensajes, max_tokens=300):
        cuerpo = json.dumps({"model": self.modelo, "max_tokens": max_tokens, "system": sistema, "messages": mensajes}).encode()
        req = urllib.request.Request("https://api.anthropic.com/v1/messages", data=cuerpo, headers={"x-api-key": self.key, "anthropic-version": "2023-06-01", "content-type": "application/json"})
        with urllib.request.urlopen(req, timeout=40) as r:
            return json.loads(r.read().decode("utf-8"))["content"][0]["text"]

    def pensar(self, texto, contexto):
        sistema = ("Sos Jarvis, el asistente personal de Adriel. Respondé en castellano rioplatense, corto. Primero clasificá la intención en una de: "
                   "agenda_hoy, agenda_manana, mails, cobros, recordar, preguntar_memoria, mandar, pagar, charla. Devolvé SOLO JSON: {\"intencion\": ..., \"respuesta\": ...}. "
                   "Memoria relevante: " + json.dumps(contexto.get("memoria", []), ensure_ascii=False))
        out = self._llamar(sistema, [{"role": "user", "content": texto}])
        try:
            d = json.loads(out[out.index("{"):out.rindex("}") + 1]); return d.get("intencion", "charla"), d.get("respuesta", "")
        except Exception:
            return "charla", out


# ---------------- el asistente ----------------
class Jarvis:
    def __init__(self, cerebro=None, herramientas=None, memoria=None, autonomia=None):
        self.mem = memoria or Memoria(); self.h = herramientas or Herramientas(); self.aut = autonomia or cargar_autonomia()
        self.cerebro = cerebro or (CerebroClaude() if os.environ.get("ANTHROPIC_API_KEY") else CerebroReglas())

    def responder(self, texto):
        self.mem.mensaje("adriel", texto)
        contexto = {"memoria": self.mem.buscar(texto), "ultimos": self.mem.ultimos()}
        intencion, extra = self.cerebro.pensar(texto, contexto)
        r = self._actuar(intencion, texto, extra, contexto)
        self.mem.mensaje("jarvis", r)
        return r

    def _actuar(self, intencion, texto, extra, contexto):
        nivel = nivel_de(intencion, self.aut)
        if intencion == "agenda_hoy": res = self.h.agenda("hoy")
        elif intencion == "agenda_manana": res = self.h.agenda("mañana")
        elif intencion == "mails": res = self.h.mails()
        elif intencion == "cobros": res = self.h.cobros()
        elif intencion == "recordar":
            cuerpo = re.sub(r"^(acordate( de)? que|acordate|record[aá]( que)?|anot[aá]( que)?)\s*", "", texto.strip(), flags=re.I)
            clave = " ".join(cuerpo.split()[:4]); self.mem.recordar(clave, cuerpo); res = f"Anotado: {cuerpo}"
        elif intencion == "preguntar_memoria":
            hechos = contexto["memoria"]
            res = ("Me dijiste: " + "; ".join(v for _, _, v in hechos[:3])) if hechos else "No tengo nada anotado sobre eso."
        elif intencion in ("mandar", "pagar"):
            if nivel == "pregunta": res = f"Eso ({intencion}) está en la lista de 'pregunta': ¿lo hago? Respondé 'sí, hacelo' y lo ejecuto."
            elif nivel == "avisa": res = (self.h.mandar_mensaje("?", texto) if intencion == "mandar" else self.h.pagar("?", 0)) + " (te aviso porque está en la lista 'avisa')"
            else: res = self.h.mandar_mensaje("?", texto) if intencion == "mandar" else self.h.pagar("?", 0)
        else:
            res = extra if isinstance(extra, str) and extra and not isinstance(self.cerebro, CerebroReglas) else "Te escucho. Puedo mirar tu agenda, tus mails y tus cobros, anotar cosas y recordarlas."
        self.mem.accion(intencion, texto[:120], nivel, res[:200])
        return res


# ---------------- canales ----------------
def consola(j):
    print("Jarvis (consola). Escribí 'salir' para terminar.")
    while True:
        try: t = input("vos> ").strip()
        except EOFError: break
        if t.lower() in ("salir", "chau"): break
        print("jarvis>", j.responder(t))


def telegram(j):
    token = os.environ["TELEGRAM_TOKEN"]; dueno = os.environ.get("TELEGRAM_CHAT")
    offset = None
    print("[telegram] escuchando")
    while True:
        url = f"https://api.telegram.org/bot{token}/getUpdates?timeout=25" + (f"&offset={offset}" if offset else "")
        try:
            with urllib.request.urlopen(url, timeout=35) as r: ups = json.loads(r.read().decode("utf-8")).get("result", [])
        except Exception as e:
            print("[telegram]", e); time.sleep(5); continue
        for u in ups:
            offset = u["update_id"] + 1
            m = u.get("message") or {}
            chat = str(m.get("chat", {}).get("id"))
            if dueno and chat != dueno:
                continue  # solo le contesta al dueño
            texto = m.get("text") or ("(audio)" if m.get("voice") else "")
            if m.get("voice"): texto = j.h.transcribir(m["voice"].get("file_id"))
            if not texto: continue
            resp = j.responder(texto)
            datos = urllib.parse.urlencode({"chat_id": chat, "text": resp}).encode()
            urllib.request.urlopen(urllib.request.Request(f"https://api.telegram.org/bot{token}/sendMessage", data=datos), timeout=20).read()


PRUEBA = ["¿Qué tengo mañana?", "¿Qué tengo hoy?", "¿Tengo mails?", "¿Me llegó algún cobro?", "Acordate que el pastillero de la abuela es el PB-TKW37M",
          "¿Cuál era el código del pastillero de la abuela?", "Mandale un mensaje a Guido que llego tarde", "Pagale 5000 a Tomi", "Anotá que el examen de física es el 20", "¿Qué te dije del examen?"]


def prueba(j):
    for t in PRUEBA:
        print(f"vos>    {t}\njarvis> {j.responder(t)}\n")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--consola", action="store_true"); ap.add_argument("--telegram", action="store_true"); ap.add_argument("--prueba", action="store_true")
    ap.add_argument("--memoria", default=DB)
    a = ap.parse_args()
    j = Jarvis(memoria=Memoria(a.memoria))
    if a.prueba: prueba(j)
    elif a.telegram: telegram(j)
    else: consola(j)


if __name__ == "__main__":
    main()
