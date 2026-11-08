#!/usr/bin/env python3
"""Convierte un fragmento de página (lo que se publica como Artifact) en un HTML completo para abrir desde el disco o subir a un hosting.
Uso: python3 envolver.py bodegon-demo.html  ->  dist/bodegon-demo.html"""
import os, sys
CABEZA = """<!doctype html>
<html lang="es-AR">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<style>:root{color-scheme:light;padding-top:env(safe-area-inset-top,0px);padding-bottom:env(safe-area-inset-bottom,0px)}body{margin:0;font:14px system-ui,sans-serif}img{max-width:100%}[hidden]{display:none!important}</style>
</head>
<body>
"""
PIE = "\n</body>\n</html>\n"
for ruta in sys.argv[1:]:
    frag = open(ruta, encoding="utf-8").read()
    os.makedirs("dist", exist_ok=True)
    salida = os.path.join("dist", os.path.basename(ruta))
    open(salida, "w", encoding="utf-8").write(CABEZA + frag + PIE)
    print(ruta, "->", salida)
