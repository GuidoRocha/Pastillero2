#!/usr/bin/env python3
"""Paso 2 del prompter: reescribe un pedido a las apuradas en el bloque OBJETIVO / CONTEXTO / LÍMITES / ENTREGA /
LISTO CUANDO / SUPUESTOS / PREGUNTAS antes de mandárselo a Claude Code, desde afuera.
- Con ANTHROPIC_API_KEY usa Haiku 5.5 (centavos por pedido). Sin clave, arma el bloque con reglas: peor, pero útil.
- Con --correr, además lanza `claude -p` con el prompt mejorado y el modelo recomendado.
Uso: python mejorar_prompt.py "arreglá el bot que pierde mensajes"
     python mejorar_prompt.py --correr "escribí el LEEME del copiloto"
     echo "pedido" | python mejorar_prompt.py"""
import argparse, json, os, re, shutil, subprocess, sys, urllib.request

SISTEMA = """Sos un redactor de prompts para Claude Code. Recibís un pedido escrito a las apuradas y devolvés un prompt mejor, nada más.
Reglas: castellano rioplatense con voseo; frases cortas; un solo objetivo por prompt (si hay dos, dos prompts numerados); nombrá archivos y datos exactos si el pedido los da, y si faltan y son necesarios ponelos en PREGUNTAS (máximo dos, solo si bloquean); los LÍMITES son lo que más ahorra (qué no tocar, qué no leer, si puede instalar, si puede hacer commit); ENTREGA dice formato y largo máximo; LISTO CUANDO es verificable.
Devolvé exactamente:
```
OBJETIVO: ...
CONTEXTO: ...
LÍMITES:
- ...
ENTREGA: ...
LISTO CUANDO: ...
SUPUESTOS: ...
PREGUNTAS: ...
```
y debajo una sola línea: `Recomendación: modelo <sonnet | opus | fable> · esfuerzo <low | medium | high> · <directo | plan mode> · <sin subagentes | subagente haiku para leer X>`.
Elegí sonnet/low o medium para cambios chicos, textos y explicaciones; opus/medium para bugs, varios archivos y análisis; fable/high para diseñar algo nuevo o problemas que ya fallaron dos veces; plan mode solo si toca más de tres archivos."""


def con_claude(pedido):
    key = os.environ["ANTHROPIC_API_KEY"]
    cuerpo = json.dumps({"model": "claude-haiku-5-5", "max_tokens": 700, "system": SISTEMA, "messages": [{"role": "user", "content": "PEDIDO:\n" + pedido}]}).encode()
    req = urllib.request.Request("https://api.anthropic.com/v1/messages", data=cuerpo, headers={"x-api-key": key, "anthropic-version": "2023-06-01", "content-type": "application/json"})
    with urllib.request.urlopen(req, timeout=40) as r:
        return json.loads(r.read().decode("utf-8"))["content"][0]["text"]


def con_reglas(pedido):
    p = pedido.strip()
    archivos = re.findall(r"[\w./\\-]+\.(?:py|js|ts|md|json|yaml|yml|html|css|cpp|ino|txt|csv)", p)
    verbos_chicos = re.search(r"\b(explic|renombr|escrib|resum|corrig|cambi[aá] el texto|traduc)", p.lower())
    verbos_medianos = re.search(r"\b(arregl|bug|error|falla|no anda|pierde|analiz|comp[aá]r|calcul)", p.lower())
    verbos_grandes = re.search(r"\b(dise[ñn]|arquitect|desde cero|sistema|agente|plataforma)", p.lower())
    if verbos_grandes: modelo, esfuerzo = "fable", "high"
    elif verbos_medianos: modelo, esfuerzo = "opus", "medium"
    else: modelo, esfuerzo = "sonnet", "low" if verbos_chicos else "medium"
    plan = "plan mode" if len(archivos) > 3 or verbos_grandes else "directo"
    preguntas = "ninguna" if archivos or verbos_chicos else "¿en qué archivo o carpeta está lo que hay que tocar?"
    bloque = f"""```
OBJETIVO: {p[0].upper() + p[1:]}{'' if p.endswith('.') else '.'}
CONTEXTO: {('archivos nombrados: ' + ', '.join(archivos)) if archivos else 'el pedido no nombra archivos; trabajar sobre lo que ya está en el repo sin recorrerlo entero'}
LÍMITES:
- No leer carpetas que no estén relacionadas con el pedido; antes de buscar en el repo, decir en una línea qué se entendió.
- No instalar dependencias ni hacer commit sin preguntar.
- Un solo objetivo; si aparece otro, anotarlo como pendiente.
ENTREGA: el cambio hecho y una explicación de cinco líneas como máximo, en castellano.
LISTO CUANDO: {'la prueba o el comando que confirma el cambio pasa y se muestra su salida' if verbos_medianos else 'el resultado está en el archivo indicado y se muestra el fragmento cambiado'}.
SUPUESTOS: {'ninguno' if archivos else 'que los archivos relevantes son los que el nombre del pedido sugiere'}
PREGUNTAS: {preguntas}
```
Recomendación: modelo {modelo} · esfuerzo {esfuerzo} · {plan} · {'subagente haiku para leer logs o salidas largas' if verbos_medianos else 'sin subagentes'}"""
    return bloque


def main():
    ap = argparse.ArgumentParser(); ap.add_argument("pedido", nargs="*"); ap.add_argument("--correr", action="store_true"); ap.add_argument("--sin-api", action="store_true")
    a = ap.parse_args()
    pedido = " ".join(a.pedido).strip() or sys.stdin.read().strip()
    if not pedido: sys.exit("Falta el pedido.")
    usa_api = bool(os.environ.get("ANTHROPIC_API_KEY")) and not a.sin_api
    salida = con_claude(pedido) if usa_api else con_reglas(pedido)
    print(salida)
    if a.correr:
        m = re.search(r"modelo (\w+)", salida); modelo = m.group(1) if m else "sonnet"
        if not shutil.which("claude"): sys.exit("No encuentro `claude` en el PATH.")
        prompt = salida.split("```")[1] if "```" in salida else salida
        subprocess.run(["claude", "-p", prompt, "--model", modelo])


if __name__ == "__main__":
    main()
