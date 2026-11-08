#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Paso 3 del prompter: ¿cuántos tokens gasta cada tarea en Claude Code?

Lee los transcriptos locales de Claude Code (los .jsonl que quedan en
~/.claude/projects/<proyecto>/ ; en Windows, %USERPROFILE%\\.claude\\projects),
agrupa el gasto por sesión y por tarea (cada pedido tuyo abre una tarea hasta
el pedido siguiente) y compara las tareas cuyo pedido venía con el formato del
prompter (empieza con "OBJETIVO:" o contiene "LÍMITES:") contra las que no.

Solo lee campos de uso y metadatos. No imprime ni guarda el texto de los
mensajes, salvo que lo pidas a propósito con --con-texto N.

Uso:
  python medir_tokens.py
  python medir_tokens.py --proyecto Pastillero --desde 2026-11-01
  python medir_tokens.py --carpeta "C:\\Users\\vos\\.claude\\projects" --csv tareas.csv --top 30

Solo usa la biblioteca estándar de Python (3.8 o más nuevo). No instala nada.
"""

import argparse
import bisect
import csv
import json
import re
import statistics
import sys
from collections import Counter
from datetime import datetime, timedelta, timezone
from pathlib import Path

# ---------------------------------------------------------------------------
# Precios de la API, en dólares por millón de tokens:
#   (entrada, salida, caché leída, caché creada 5 min, caché creada 1 h)
# Fuente: tabla oficial de modelos de Anthropic (fechada 2026-10-06) y la regla
# de caché (escribir = 1,25x la entrada a 5 min, 2x a 1 h; leer = 0,1x salvo
# Fable 5.1 0,025x y Opus 5.5 / Sonnet 5.x 0,05x-0,1x). Se cruzó con el
# "cost-state" que Claude Code guarda en el transcripto: coincide al centavo
# en Fable 5.1 y Opus 5.5. Si cambian los precios, cambiá esta tabla.
# OJO: son precios de API. Con suscripción (Pro/Max) no pagás esto; sirve solo
# para comparar tareas entre sí.
# ---------------------------------------------------------------------------
PRECIOS = {
    "claude-fable-5-1": (10.0, 50.0, 0.25, 12.5, 20.0),
    "claude-mythos-5-1": (10.0, 50.0, 0.25, 12.5, 20.0),
    "claude-fable-5": (10.0, 50.0, 1.0, 12.5, 20.0),
    "claude-opus-5-5": (4.0, 20.0, 0.20, 5.0, 8.0),
    "claude-opus-5": (5.0, 25.0, 0.50, 6.25, 10.0),
    # "claude-opus-4" queda solo para Opus 4.5 a 4.8 (5/25). Opus 4.1 y Opus 4 (retirados el 05/08/2026
    # y el 15/06/2026) costaban 15/75: van con prefijos más largos para que ganen la búsqueda.
    "claude-opus-4": (5.0, 25.0, 0.50, 6.25, 10.0),
    "claude-opus-4-1": (15.0, 75.0, 1.5, 18.75, 30.0),
    "claude-opus-4-2025": (15.0, 75.0, 1.5, 18.75, 30.0),
    "claude-sonnet-5-5": (2.0, 10.0, 0.20, 2.5, 4.0),
    "claude-sonnet-5": (2.0, 10.0, 0.20, 2.5, 4.0),
    "claude-sonnet-4": (3.0, 15.0, 0.30, 3.75, 6.0),
    "claude-haiku-5-5": (0.10, 0.50, 0.01, 0.125, 0.20),
    "claude-haiku-4": (1.0, 5.0, 0.10, 1.25, 2.0),
}
# Modo rápido (/fast en Claude Code; en el transcripto, usage.speed == "fast"): cuesta el doble.
# Filas confirmadas en la tabla de Anthropic: Opus 5.5 = 8/40, Opus 5 = 10/50. La caché se supone
# también al doble hasta confirmarla en la página de precios. Cualquier otro modelo con speed == "fast"
# (Opus 4.8 también lo tiene) se cobra al doble de su fila de PRECIOS.
PRECIOS_RAPIDO = {
    "claude-opus-5-5": (8.0, 40.0, 0.40, 10.0, 16.0),
    "claude-opus-5": (10.0, 50.0, 1.0, 12.5, 20.0),
}
PRECIO_BUSQUEDA_WEB = 0.01  # USD por cada búsqueda web hecha por el servidor
_PREFIJOS_PRECIO = sorted(PRECIOS, key=len, reverse=True)
_PREFIJOS_RAPIDO = sorted(PRECIOS_RAPIDO, key=len, reverse=True)

ORIGENES = {"human": "humano", "peer": "otro_agente", "task_notification": "aviso_tarea"}
RE_LIMITES = re.compile(r"L[ÍI]MITES:")
# Claude Code guarda como mensajes "user" sin marca el eco de un comando barra (/model, /clear...), su
# salida, los del modo "!" y el marcador de interrupción. No son pedidos tuyos: no abren tarea.
RE_NO_PEDIDO = re.compile(
    r"^\s*(<(command-name|command-message|command-args|local-command-stdout|local-command-caveat"
    r"|bash-input|bash-stdout|bash-stderr)>|\[Request interrupted by user)")


# ---------------------------------------------------------------------------
# Ayudas chicas
# ---------------------------------------------------------------------------
def precio_de(modelo, rapido=False):
    """Devuelve la tupla de precios del modelo, o None si no lo conocemos. Con rapido=True, la del modo rápido."""
    if not modelo:
        return None
    if rapido:
        for prefijo in _PREFIJOS_RAPIDO:
            if prefijo in modelo:
                return PRECIOS_RAPIDO[prefijo]
    for prefijo in _PREFIJOS_PRECIO:
        if prefijo in modelo:
            p = PRECIOS[prefijo]
            return tuple(x * 2 for x in p) if rapido else p
    return None


def entero(x):
    return int(x) if isinstance(x, (int, float)) else 0


def tomar_uso(usage):
    """Saca de un bloque `usage` solo los números que nos importan. Lo que falte vale 0."""
    cc = usage.get("cache_creation") or {}
    detalles = usage.get("output_tokens_details") or {}
    servidor = usage.get("server_tool_use") or {}
    creada = entero(usage.get("cache_creation_input_tokens"))
    c5 = entero(cc.get("ephemeral_5m_input_tokens"))
    c1 = entero(cc.get("ephemeral_1h_input_tokens"))
    if c5 + c1 == 0 and creada:
        c5 = creada  # versiones viejas no desglosan por duración: asumimos 5 minutos
    return {
        "entrada": entero(usage.get("input_tokens")),
        "salida": entero(usage.get("output_tokens")),
        "pensamiento": entero(detalles.get("thinking_tokens")),
        "cache_leida": entero(usage.get("cache_read_input_tokens")),
        "cache_5m": c5,
        "cache_1h": c1,
        "busquedas": entero(servidor.get("web_search_requests")),
        "rapido": usage.get("speed") == "fast",  # transcriptos viejos no traen speed: estándar
    }


def costo_usd(modelo, u):
    p = precio_de(modelo, u.get("rapido", False))
    if p is None:
        return None
    e, s, lee, c5, c1 = p
    tokens = u["entrada"] * e + u["salida"] * s + u["cache_leida"] * lee + u["cache_5m"] * c5 + u["cache_1h"] * c1
    return tokens / 1e6 + u["busquedas"] * PRECIO_BUSQUEDA_WEB


def parsear_ts(v):
    """Timestamps del transcripto: texto ISO con 'Z' (lo normal) o milisegundos desde 1970."""
    if isinstance(v, (int, float)):
        return datetime.fromtimestamp(v / 1000 if v > 1e11 else v, tz=timezone.utc)
    if isinstance(v, str):
        s = v.strip().replace("Z", "+00:00")
        try:
            dt = datetime.fromisoformat(s)
        except ValueError:
            return None
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
        return dt
    return None


def hora_local(dt):
    return dt.astimezone().strftime("%Y-%m-%d %H:%M") if dt else ""


def parsear_fecha(texto):
    """Acepta 2026-11-01 o 01/11/2026. Devuelve datetime local (sin zona) a las 00:00."""
    for formato in ("%Y-%m-%d", "%d/%m/%Y", "%d-%m-%Y"):
        try:
            return datetime.strptime(texto, formato)
        except ValueError:
            pass
    raise argparse.ArgumentTypeError("fecha no entendida: %r (usá AAAA-MM-DD o DD/MM/AAAA)" % texto)


def texto_del_pedido(content):
    """Junta solo los bloques de texto de un mensaje del usuario. Se usa para medir, no para mostrar."""
    if isinstance(content, str):
        return content
    if isinstance(content, list):
        return "\n".join(b.get("text", "") for b in content if isinstance(b, dict) and b.get("type") == "text")
    return ""


def tiene_imagen(content):
    return isinstance(content, list) and any(isinstance(b, dict) and b.get("type") == "image" for b in content)


def es_resultado_de_herramienta(d, content):
    if "toolUseResult" in d:
        return True
    return (isinstance(content, list) and len(content) > 0
            and all(isinstance(b, dict) and b.get("type") == "tool_result" for b in content))


def viene_del_prompter(texto):
    """El bloque del prompter empieza con OBJETIVO: y trae una línea LÍMITES:."""
    s = texto.lstrip().lstrip("#*_ \t")  # tolera "# OBJETIVO:" o "**OBJETIVO:**"
    return s.startswith("OBJETIVO:") or bool(RE_LIMITES.search(texto))


def origen_de(d):
    to = d.get("turnOrigin")
    if to:
        return ORIGENES.get(to, str(to))
    if d.get("promptSource") == "system":
        return "sistema"
    return "humano"


def miles(n):
    """12345678 -> '12.345.678' (separador de miles a la argentina)."""
    if n is None:
        return "-"
    return "{:,}".format(int(round(n))).replace(",", ".")


def usd(x):
    return "-" if x is None else "{:.2f}".format(x).replace(".", ",")


def recortar(s, largo):
    s = str(s)
    return s if len(s) <= largo else s[: largo - 1] + "~"


def imprimir_tabla(columnas, filas, texto=()):
    """Tabla ASCII simple. `texto` son los índices de columnas alineadas a la izquierda."""
    filas = [[str(c) for c in f] for f in filas]
    anchos = [len(c) for c in columnas]
    for f in filas:
        for i, c in enumerate(f):
            anchos[i] = max(anchos[i], len(c))

    def linea(celdas):
        partes = []
        for i, c in enumerate(celdas):
            partes.append(c.ljust(anchos[i]) if i in texto else c.rjust(anchos[i]))
        return "  ".join(partes).rstrip()

    print(linea(columnas))
    print("  ".join("-" * a for a in anchos))
    for f in filas:
        print(linea(f))


# ---------------------------------------------------------------------------
# La unidad de medida: una tarea
# ---------------------------------------------------------------------------
class Tarea:
    def __init__(self, proyecto, sesion, n, inicio, origen):
        self.proyecto = proyecto
        self.sesion = sesion
        self.n = n
        self.inicio = inicio
        self.fin = inicio
        self.origen = origen
        self.con_prompter = False
        self.palabras = 0
        self.caracteres = 0
        self.pedido_inicio = ""
        self.entrada = self.salida = self.pensamiento = 0
        self.cache_leida = self.cache_5m = self.cache_1h = 0
        self.busquedas = 0
        self.llamadas_api = 0
        self.llamadas_rapidas = 0
        self.llamadas_api_sub = 0
        self.tokens_sub = 0
        self.subagentes = 0
        self.subagentes_por_hora = 0  # de los subagentes, cuántos se atribuyeron por la hora (último recurso)
        self.herramientas = Counter()
        self.herramientas_sub = 0
        self.modelos = Counter()
        self.esfuerzos = Counter()
        self.compactaciones = 0
        self.mensajes_extra = 0  # mensajes de otros agentes o avisos que cayeron dentro de esta tarea
        self.usd = 0.0
        self.sin_precio = set()

    def cargar_pedido(self, texto, con_texto):
        self.con_prompter = viene_del_prompter(texto)
        self.caracteres = len(texto)
        self.palabras = len(texto.split())
        if con_texto:
            self.pedido_inicio = " ".join(texto.split())[:con_texto]

    def tocar(self, ts):
        if ts and (self.fin is None or ts > self.fin):
            self.fin = ts
        if ts and self.inicio is None:
            self.inicio = ts

    def sumar(self, u, modelo, esfuerzo, es_sub):
        self.entrada += u["entrada"]
        self.salida += u["salida"]
        self.pensamiento += u["pensamiento"]
        self.cache_leida += u["cache_leida"]
        self.cache_5m += u["cache_5m"]
        self.cache_1h += u["cache_1h"]
        self.busquedas += u["busquedas"]
        self.llamadas_api += 1
        if u.get("rapido"):
            self.llamadas_rapidas += 1
        self.modelos[modelo] += 1
        if esfuerzo:
            self.esfuerzos[str(esfuerzo)] += 1
        if es_sub:
            self.llamadas_api_sub += 1
            self.tokens_sub += u["entrada"] + u["salida"] + u["cache_leida"] + u["cache_5m"] + u["cache_1h"]
        c = costo_usd(modelo, u)
        if c is None:
            self.sin_precio.add(modelo)
        else:
            self.usd += c

    @property
    def cache_creada(self):
        return self.cache_5m + self.cache_1h

    @property
    def total_tokens(self):
        return self.entrada + self.salida + self.cache_creada + self.cache_leida

    @property
    def sin_cache(self):
        return self.entrada + self.salida

    @property
    def duracion_min(self):
        if self.inicio and self.fin:
            return (self.fin - self.inicio).total_seconds() / 60.0
        return 0.0

    @property
    def llamadas_herramientas(self):
        return sum(self.herramientas.values())

    @property
    def modelo(self):
        if not self.modelos:
            return "-"
        principal = self.modelos.most_common(1)[0][0]
        return principal + ("+%d" % (len(self.modelos) - 1) if len(self.modelos) > 1 else "")

    @property
    def esfuerzo(self):
        return self.esfuerzos.most_common(1)[0][0] if self.esfuerzos else "-"

    @property
    def herramienta_top(self):
        return self.herramientas.most_common(1)[0][0] if self.herramientas else "-"

    @property
    def usd_o_none(self):
        """None si alguna llamada de la tarea no tiene precio: el USD parcial engañaría."""
        return None if self.sin_precio else self.usd


# ---------------------------------------------------------------------------
# Lectura de una sesión (el .jsonl principal más sus subagentes)
# ---------------------------------------------------------------------------
class Sesion:
    def __init__(self, proyecto, archivo):
        self.proyecto = proyecto
        self.archivo = archivo
        self.id = archivo.stem
        self.tareas = []
        self.lineas_malas = 0
        self.usd_claude_code = None  # lo que Claude Code mismo anotó en su último cost-state
        self.archivos_subagentes = 0

    def inicio(self):
        for t in self.tareas:
            if t.inicio:
                return t.inicio
        return None


def leer_sesion(archivo, proyecto, opc):
    ses = Sesion(proyecto, archivo)
    tareas = ses.tareas
    tool_use_a_tarea = {}
    tool_use_nombre = {}
    wf_a_tarea = {}  # runId de un Workflow (wf_...) -> número de la tarea que lo lanzó
    ids_vistos = set()
    bloques_vistos = set()
    actual = None

    def nueva_tarea(ts, origen, texto=None):
        t = Tarea(proyecto, ses.id, len(tareas), ts, origen)
        if texto is not None:
            t.cargar_pedido(texto, opc.con_texto)
        tareas.append(t)
        return t

    def anotar_workflow(d, content):
        """La respuesta de la herramienta Workflow trae el runId (wf_...) de la carpeta donde van a quedar
        sus subagentes, que no tienen toolUseId. Se anota a qué tarea pertenece ese runId."""
        r = d.get("toolUseResult")
        if not isinstance(r, dict) or not isinstance(content, list):
            return
        for b in content:
            if not (isinstance(b, dict) and b.get("type") == "tool_result"):
                continue
            tu = b.get("tool_use_id")
            if tool_use_nombre.get(tu) != "Workflow" or tu not in tool_use_a_tarea:
                continue
            run = r.get("runId")
            if not run and r.get("transcriptDir"):
                run = str(r["transcriptDir"]).replace("\\", "/").rstrip("/").rsplit("/", 1)[-1]
            if run:
                wf_a_tarea[str(run)] = tool_use_a_tarea[tu]

    with archivo.open(encoding="utf-8", errors="replace") as f:
        for linea in f:
            if not linea.strip():
                continue
            try:
                d = json.loads(linea)
            except ValueError:
                ses.lineas_malas += 1
                continue
            if not isinstance(d, dict):
                continue
            tipo = d.get("type")
            if tipo not in ("user", "assistant", "system", "cost-state"):
                continue
            ts = parsear_ts(d.get("timestamp"))

            if tipo == "cost-state":
                if isinstance(d.get("totalCostUSD"), (int, float)):
                    ses.usd_claude_code = float(d["totalCostUSD"])
                continue

            if tipo == "system":
                if d.get("subtype") == "compact_boundary" or d.get("compactMetadata") is not None:
                    if actual is not None:
                        actual.compactaciones += 1
                continue

            m = d.get("message") or {}
            if not isinstance(m, dict):
                continue

            if tipo == "user":
                content = m.get("content")
                if es_resultado_de_herramienta(d, content):
                    if actual is not None:
                        actual.tocar(ts)
                    anotar_workflow(d, content)
                    continue
                if d.get("isMeta") or d.get("isCompactSummary") or d.get("isSidechain"):
                    continue
                texto = texto_del_pedido(content)
                if RE_NO_PEDIDO.match(texto):
                    if actual is not None:
                        actual.tocar(ts)  # es actividad de la tarea abierta (cierra su duración), no un pedido
                    continue
                if not texto.strip() and not tiene_imagen(content):
                    continue
                origen = origen_de(d)
                if origen == "humano" or opc.todas_las_tareas or actual is None:
                    actual = nueva_tarea(ts, origen, texto)
                else:
                    actual.mensajes_extra += 1
                    actual.tocar(ts)
                continue

            # tipo == "assistant"
            if actual is None:
                actual = nueva_tarea(ts, "sin_pedido")
            actual.tocar(ts)
            es_sub = bool(d.get("isSidechain"))
            if es_sub and opc.sin_subagentes:
                continue
            mid = m.get("id") or d.get("requestId") or d.get("uuid")
            contenido = m.get("content") or []
            if isinstance(contenido, list):
                for i, b in enumerate(contenido):
                    if isinstance(b, dict) and b.get("type") == "tool_use":
                        clave = (mid, d.get("apiBlockIndex", i), b.get("id"))
                        if clave in bloques_vistos:
                            continue
                        bloques_vistos.add(clave)
                        actual.herramientas[b.get("name") or "?"] += 1
                        if es_sub:
                            actual.herramientas_sub += 1
                        if b.get("id"):
                            tool_use_a_tarea[b["id"]] = actual.n
                            tool_use_nombre[b["id"]] = b.get("name")
            # Claude Code guarda una línea por bloque de la misma respuesta, con el mismo
            # message.id y el mismo usage: se suma una sola vez.
            if mid in ids_vistos:
                continue
            ids_vistos.add(mid)
            usage = m.get("usage")
            if isinstance(usage, dict):
                actual.sumar(tomar_uso(usage), m.get("model") or d.get("requestedModel") or "?", d.get("effort"), es_sub)

    if not opc.sin_subagentes:
        carpeta = archivo.with_suffix("")
        if carpeta.is_dir():
            leer_subagentes(carpeta, ses, tool_use_a_tarea, ids_vistos, wf_a_tarea)
    return ses


def leer_subagentes(carpeta, ses, tool_use_a_tarea, ids_vistos, wf_a_tarea):
    """Los subagentes (Agent, Workflow, explorador...) quedan en <sesion>/subagents/**/agent-*.jsonl.
    Se atribuyen a la tarea que los lanzó: por el toolUseId del .meta.json; si no lo tiene (los de un
    Workflow), por la carpeta wf_<runId> en la que están; y como último recurso, por la hora."""
    tareas = ses.tareas
    if not tareas:
        return
    con_hora = [t for t in tareas if t.inicio]
    inicios = [t.inicio for t in con_hora]

    def tarea_por_hora(ts):
        if ts is None or not con_hora:
            return tareas[-1]
        i = bisect.bisect_right(inicios, ts) - 1
        return con_hora[max(i, 0)]

    for arch in sorted(carpeta.rglob("agent-*.jsonl")):  # el journal.jsonl de cada Workflow no es un transcripto
        ses.archivos_subagentes += 1
        tarea = None
        meta = arch.with_name(arch.stem + ".meta.json")
        if meta.exists():
            try:
                tu = json.loads(meta.read_text(encoding="utf-8", errors="replace")).get("toolUseId")
                if tu in tool_use_a_tarea:
                    tarea = tareas[tool_use_a_tarea[tu]]
            except (ValueError, OSError):
                pass
        if tarea is None and arch.parent.name in wf_a_tarea:
            tarea = tareas[wf_a_tarea[arch.parent.name]]
        primera_hora = None
        usos = []
        herramientas = Counter()
        bloques_vistos = set()
        with arch.open(encoding="utf-8", errors="replace") as f:
            for linea in f:
                if not linea.strip():
                    continue
                try:
                    d = json.loads(linea)
                except ValueError:
                    ses.lineas_malas += 1
                    continue
                if not isinstance(d, dict):
                    continue
                ts = parsear_ts(d.get("timestamp"))
                if ts and primera_hora is None:
                    primera_hora = ts
                if d.get("type") != "assistant":
                    continue
                m = d.get("message") or {}
                if not isinstance(m, dict):
                    continue
                mid = m.get("id") or d.get("requestId") or d.get("uuid")
                contenido = m.get("content") or []
                if isinstance(contenido, list):
                    for i, b in enumerate(contenido):
                        if isinstance(b, dict) and b.get("type") == "tool_use":
                            clave = (mid, d.get("apiBlockIndex", i), b.get("id"))
                            if clave not in bloques_vistos:
                                bloques_vistos.add(clave)
                                herramientas[b.get("name") or "?"] += 1
                if mid in ids_vistos:
                    continue
                ids_vistos.add(mid)
                usage = m.get("usage")
                if isinstance(usage, dict):
                    usos.append((tomar_uso(usage), m.get("model") or d.get("requestedModel") or "?", d.get("effort")))
        if not usos and not herramientas:
            continue  # un archivo sin ninguna respuesta del modelo no es un subagente que haya gastado algo
        if tarea is None:
            tarea = tarea_por_hora(primera_hora)
            tarea.subagentes_por_hora += 1
        tarea.subagentes += 1
        for u, modelo, esfuerzo in usos:
            tarea.sumar(u, modelo, esfuerzo, es_sub=True)
        tarea.herramientas.update(herramientas)
        tarea.herramientas_sub += sum(herramientas.values())


# ---------------------------------------------------------------------------
# Recorrer la carpeta de proyectos
# ---------------------------------------------------------------------------
def archivos_de_sesion(carpeta_proyecto):
    return sorted(p for p in carpeta_proyecto.glob("*.jsonl") if p.is_file())


def buscar_sesiones(opc):
    carpeta = Path(opc.carpeta).expanduser()
    if not carpeta.is_dir():
        sys.exit("No encuentro la carpeta %s. Pasala con --carpeta." % carpeta)
    if archivos_de_sesion(carpeta):
        proyectos = [carpeta]  # te pasaron directamente la carpeta de un proyecto
    else:
        proyectos = sorted(p for p in carpeta.iterdir() if p.is_dir())
    if opc.proyecto:
        filtro = opc.proyecto.lower()
        proyectos = [p for p in proyectos if filtro in p.name.lower()]
    sesiones = []
    for proy in proyectos:
        for arch in archivos_de_sesion(proy):
            if opc.desde:
                modificado = datetime.fromtimestamp(arch.stat().st_mtime)
                if modificado < opc.desde:
                    continue  # el archivo dejó de escribirse antes de la fecha pedida
            sesiones.append(leer_sesion(arch, proy.name, opc))
    return carpeta, proyectos, sesiones


def filtrar_tareas(sesiones, opc):
    tareas = []
    for s in sesiones:
        for t in s.tareas:
            if opc.desde or opc.hasta:
                if not t.inicio:
                    continue
                local = t.inicio.astimezone().replace(tzinfo=None)
                if opc.desde and local < opc.desde:
                    continue
                if opc.hasta and local >= opc.hasta + timedelta(days=1):
                    continue
            tareas.append(t)
    return tareas


# ---------------------------------------------------------------------------
# Salidas
# ---------------------------------------------------------------------------
COLUMNAS_CSV = [
    "proyecto", "sesion", "tarea", "inicio", "fin", "duracion_min", "origen", "con_prompter",
    "palabras_pedido", "caracteres_pedido", "modelo", "modelos_todos", "esfuerzo",
    "llamadas_api", "llamadas_rapidas", "llamadas_herramientas", "herramienta_mas_usada",
    "subagentes", "subagentes_por_hora", "llamadas_api_sub", "herramientas_sub", "tokens_sub",
    "entrada", "salida", "pensamiento", "cache_creada", "cache_creada_5m", "cache_creada_1h", "cache_leida",
    "total_tokens", "tokens_sin_cache", "busquedas_web", "compactaciones", "mensajes_extra", "usd_api",
]


def fila_csv(t, dec, con_texto):
    def flot(x, nd):
        return ("%.*f" % (nd, x)).replace(".", dec) if x is not None else ""

    fila = [
        t.proyecto, t.sesion[:8], t.n, hora_local(t.inicio), hora_local(t.fin), flot(t.duracion_min, 1),
        t.origen, "si" if t.con_prompter else "no", t.palabras, t.caracteres,
        t.modelo, " ".join("%s=%d" % (m, c) for m, c in t.modelos.most_common()), t.esfuerzo,
        t.llamadas_api, t.llamadas_rapidas, t.llamadas_herramientas, t.herramienta_top,
        t.subagentes, t.subagentes_por_hora, t.llamadas_api_sub, t.herramientas_sub, t.tokens_sub,
        t.entrada, t.salida, t.pensamiento, t.cache_creada, t.cache_5m, t.cache_1h, t.cache_leida,
        t.total_tokens, t.sin_cache, t.busquedas, t.compactaciones, t.mensajes_extra, flot(t.usd_o_none, 4),
    ]
    if con_texto:
        fila.append(t.pedido_inicio)
    return fila


def escribir_csv(ruta, tareas, opc):
    sep, dec = (";", ",") if opc.formato == "es" else (",", ".")
    columnas = COLUMNAS_CSV + (["pedido_inicio"] if opc.con_texto else [])
    with open(ruta, "w", newline="", encoding="utf-8-sig") as f:
        w = csv.writer(f, delimiter=sep)
        w.writerow(columnas)
        for t in tareas:
            w.writerow(fila_csv(t, dec, opc.con_texto))


def resumen_por_sesion(sesiones, tareas):
    por_sesion = {}
    for t in tareas:
        por_sesion.setdefault((t.proyecto, t.sesion), []).append(t)
    usd_cc = {(s.proyecto, s.id): s.usd_claude_code for s in sesiones}
    filas = []
    for (proy, ses), ts in por_sesion.items():
        inicio = min((t.inicio for t in ts if t.inicio), default=None)
        suma = lambda campo: sum(getattr(t, campo) for t in ts)  # noqa: E731
        modelos = Counter()
        for t in ts:
            modelos.update(t.modelos)
        usd_total = sum(t.usd for t in ts)
        filas.append([
            ses[:8], recortar(proy, 28), hora_local(inicio), len(ts), sum(1 for t in ts if t.con_prompter),
            miles(suma("llamadas_api")), miles(suma("llamadas_herramientas")), miles(suma("subagentes")),
            miles(suma("entrada")), miles(suma("salida")), miles(suma("cache_creada")), miles(suma("cache_leida")),
            usd(usd_total), usd(usd_cc.get((proy, ses))),
            recortar(modelos.most_common(1)[0][0] if modelos else "-", 18),
        ])
    columnas = ["sesion", "proyecto", "inicio", "tareas", "c/prompter", "llam.API", "herram.", "subag.",
                "entrada", "salida", "cache creada", "cache leida", "USD API", "USD s/CC", "modelo principal"]
    imprimir_tabla(columnas, filas, texto=(0, 1, 2, 14))


def tabla_tareas_caras(tareas, opc):
    if opc.ordenar == "tokens":
        clave = lambda t: t.total_tokens  # noqa: E731
    elif opc.ordenar == "salida":
        clave = lambda t: t.salida  # noqa: E731
    else:
        clave = lambda t: (t.usd, t.total_tokens)  # noqa: E731
    caras = sorted(tareas, key=clave, reverse=True)[: opc.top]
    filas = []
    for t in caras:
        filas.append([
            t.sesion[:8], t.n, hora_local(t.inicio), t.origen, "si" if t.con_prompter else "no",
            recortar(t.modelo, 20), t.esfuerzo, miles(t.llamadas_api), miles(t.llamadas_herramientas),
            miles(t.subagentes), "%.0f" % t.duracion_min, miles(t.entrada), miles(t.salida),
            miles(t.cache_creada), miles(t.cache_leida), usd(t.usd_o_none),
        ])
    columnas = ["sesion", "tarea", "inicio", "origen", "prompter", "modelo", "esfuerzo", "llam.API", "herram.",
                "subag.", "min", "entrada", "salida", "cache creada", "cache leida", "USD API"]
    imprimir_tabla(columnas, filas, texto=(0, 2, 3, 4, 5, 6))


def comparar_prompter(tareas):
    humanas = [t for t in tareas if t.origen == "humano"]
    con = [t for t in humanas if t.con_prompter]
    sin = [t for t in humanas if not t.con_prompter]
    print("Tareas abiertas por un pedido tuyo: %d. Con prompter: %d. Sin prompter: %d." % (len(humanas), len(con), len(sin)))
    if not con:
        print("Todavía no hay tareas con el formato del prompter (OBJETIVO: / LÍMITES:). Usá /prompt o el paso 2")
        print("un tiempo y volvé a correr esto: ahí la comparación va a tener las dos columnas.")
    if not sin:
        print("No hay tareas sin prompter para comparar.")
    # (nombre, cómo se mide, cómo se muestra, si solo entran las tareas con todos sus modelos con precio)
    metricas = [
        ("tokens totales (con caché)", lambda t: t.total_tokens, miles, False),
        ("tokens sin caché (entrada+salida)", lambda t: t.sin_cache, miles, False),
        ("tokens de salida", lambda t: t.salida, miles, False),
        ("caché creada", lambda t: t.cache_creada, miles, False),
        ("caché leída", lambda t: t.cache_leida, miles, False),
        ("llamadas a la API", lambda t: t.llamadas_api, miles, False),
        ("llamadas a herramientas", lambda t: t.llamadas_herramientas, miles, False),
        ("subagentes lanzados", lambda t: t.subagentes, miles, False),
        ("duración (min)", lambda t: t.duracion_min, lambda x: "-" if x is None else "%.1f" % x, False),
        ("USD a precio de API", lambda t: t.usd, usd, True),
        ("palabras del pedido", lambda t: t.palabras, miles, False),
    ]

    def prom_med(grupo, f):
        if not grupo:
            return None, None
        valores = [f(t) for t in grupo]
        return statistics.mean(valores), statistics.median(valores)

    filas = []
    for nombre, f, fmt, solo_con_precio in metricas:
        gc, gs = con, sin
        if solo_con_precio:
            gc = [t for t in con if not t.sin_precio]
            gs = [t for t in sin if not t.sin_precio]
        pc, mc = prom_med(gc, f)
        ps, ms = prom_med(gs, f)
        filas.append([nombre, fmt(pc), fmt(mc), fmt(ps), fmt(ms)])
    imprimir_tabla(["métrica (por tarea)", "CON prompter: promedio", "mediana", "SIN prompter: promedio", "mediana"],
                   filas, texto=(0,))
    afuera = sum(1 for t in humanas if t.sin_precio)
    if afuera:
        print("La fila de USD deja afuera %d tarea(s) con algún modelo sin precio en PRECIOS (el resto de las filas las incluye)." % afuera)


def imprimir_totales(tareas):
    total = Tarea("", "", 0, None, "")
    modelos = Counter()
    for t in tareas:
        total.entrada += t.entrada
        total.salida += t.salida
        total.pensamiento += t.pensamiento
        total.cache_5m += t.cache_5m
        total.cache_1h += t.cache_1h
        total.cache_leida += t.cache_leida
        total.busquedas += t.busquedas
        total.llamadas_api += t.llamadas_api
        total.llamadas_rapidas += t.llamadas_rapidas
        total.llamadas_api_sub += t.llamadas_api_sub
        total.subagentes += t.subagentes
        total.subagentes_por_hora += t.subagentes_por_hora
        total.herramientas.update(t.herramientas)
        total.usd += t.usd
        total.sin_precio |= t.sin_precio
        modelos.update(t.modelos)
    print("Llamadas a la API: %s (de subagentes: %s). Llamadas a herramientas: %s. Subagentes: %s (atribuidos por hora: %s)." % (
        miles(total.llamadas_api), miles(total.llamadas_api_sub), miles(total.llamadas_herramientas),
        miles(total.subagentes), miles(total.subagentes_por_hora)))
    if total.llamadas_rapidas:
        print("Llamadas en modo rápido (speed=fast, cobradas al doble): %s." % miles(total.llamadas_rapidas))
    print("Tokens: entrada %s | salida %s (de pensamiento %s) | caché creada %s (5 min %s, 1 h %s) | caché leída %s" % (
        miles(total.entrada), miles(total.salida), miles(total.pensamiento), miles(total.cache_creada),
        miles(total.cache_5m), miles(total.cache_1h), miles(total.cache_leida)))
    print("Total con caché: %s tokens. Búsquedas web: %s. USD a precio de API: %s." % (
        miles(total.total_tokens), miles(total.busquedas), usd(total.usd)))
    if modelos:
        print("Llamadas por modelo: " + ", ".join("%s=%s" % (m, miles(c)) for m, c in modelos.most_common()))
    if total.sin_precio:
        print("Modelos sin precio en la tabla (sus dólares no se contaron): " + ", ".join(sorted(total.sin_precio)))


# ---------------------------------------------------------------------------
def main(argv=None):
    ap = argparse.ArgumentParser(
        description="Mide cuántos tokens gastó cada tarea en Claude Code leyendo los transcriptos locales.",
        epilog="Ejemplo: python medir_tokens.py --proyecto Pastillero --desde 2026-11-01 --csv tareas.csv")
    ap.add_argument("--carpeta", default=str(Path.home() / ".claude" / "projects"),
                    help="carpeta de proyectos de Claude Code (default: ~/.claude/projects; en Windows %%USERPROFILE%%\\.claude\\projects)")
    ap.add_argument("--proyecto", default="", help="solo las carpetas de proyecto cuyo nombre contenga este texto")
    ap.add_argument("--desde", type=parsear_fecha, default=None, help="solo tareas desde esta fecha (AAAA-MM-DD o DD/MM/AAAA)")
    ap.add_argument("--hasta", type=parsear_fecha, default=None, help="solo tareas hasta esta fecha inclusive")
    ap.add_argument("--csv", default="tareas_tokens.csv", help="ruta del CSV con todas las tareas (default: tareas_tokens.csv)")
    ap.add_argument("--sin-csv", action="store_true", help="no escribir el CSV")
    ap.add_argument("--formato", choices=("es", "en"), default="es",
                    help="es: CSV con ';' y coma decimal (Excel en castellano). en: ',' y punto decimal (Google Sheets / inglés)")
    ap.add_argument("--top", type=int, default=20, help="cuántas tareas caras mostrar (default 20)")
    ap.add_argument("--ordenar", choices=("usd", "tokens", "salida"), default="usd", help="criterio de 'más caras' (default usd)")
    ap.add_argument("--sin-subagentes", action="store_true", help="no sumar lo que gastaron los subagentes")
    ap.add_argument("--todas-las-tareas", action="store_true",
                    help="que también abran tarea los mensajes de otros agentes y los avisos, no solo los tuyos")
    ap.add_argument("--con-texto", type=int, default=0, metavar="N",
                    help="agregar al CSV los primeros N caracteres de cada pedido (por defecto no se guarda texto)")
    opc = ap.parse_args(argv)

    try:
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    except AttributeError:
        pass

    carpeta, proyectos, sesiones = buscar_sesiones(opc)
    tareas = filtrar_tareas(sesiones, opc)
    malas = sum(s.lineas_malas for s in sesiones)
    subarchivos = sum(s.archivos_subagentes for s in sesiones)

    print("Carpeta: %s" % carpeta)
    print("Proyectos leídos: %d. Sesiones: %d. Archivos de subagentes: %d. Líneas ilegibles: %d." % (
        len(proyectos), len(sesiones), subarchivos, malas))
    if opc.proyecto or opc.desde or opc.hasta:
        print("Filtros: proyecto=%r desde=%s hasta=%s" % (
            opc.proyecto, opc.desde.date() if opc.desde else "-", opc.hasta.date() if opc.hasta else "-"))
    if not tareas:
        print("No hay tareas para mostrar. Si recién instalaste Claude Code, usalo un rato y volvé.")
        return 0
    extra = sum(t.mensajes_extra for t in tareas)
    print("Tareas: %d (abiertas por vos: %d; con prompter: %d; sin pedido inicial: %d). Mensajes de otros agentes o avisos fusionados: %d." % (
        len(tareas), sum(1 for t in tareas if t.origen == "humano"), sum(1 for t in tareas if t.con_prompter),
        sum(1 for t in tareas if t.origen == "sin_pedido"), extra))
    print()
    print("== Totales ==")
    imprimir_totales(tareas)
    print()
    print("== Resumen por sesión ==")
    resumen_por_sesion(sesiones, tareas)
    print()
    print("== Las %d tareas más caras (orden: %s) ==" % (min(opc.top, len(tareas)), opc.ordenar))
    tabla_tareas_caras(tareas, opc)
    print()
    print("== Con prompter vs sin prompter ==")
    comparar_prompter(tareas)
    print()
    if not opc.sin_csv:
        escribir_csv(opc.csv, tareas, opc)
        print("CSV con las %d tareas: %s" % (len(tareas), Path(opc.csv).resolve()))
    print()
    print("AVISO: la columna USD es a precio de API pública (tabla PRECIOS en este archivo). Si usás Claude Code")
    print("con suscripción Pro o Max, no pagás eso: te descuenta del límite del plan. Sirve para comparar tareas")
    print("entre sí y para ver qué pesa (caché, salida, subagentes), no para saber cuánto gastaste en plata.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
