#!/usr/bin/env python3
"""Arma SUBIDAS.md con título, descripción, hashtags y fuentes de cada video renderizado, para copiar y pegar al subir.
Uso: python3 empaquetar.py carpeta_videos salida.md"""
import glob, os, sys

carpeta, salida = sys.argv[1], sys.argv[2]
videos = sorted(glob.glob(os.path.join(carpeta, "*.mp4")))
partes = ["# Los videos de la noche: qué poner al subir cada uno\n", f"{len(videos)} videos. Subilos como privados, marcá \"contenido alterado o sintético\", y publicá a la misma hora en YouTube y TikTok. La descripción trae las fuentes.\n"]
for v in videos:
    slug = os.path.splitext(os.path.basename(v))[0]
    txt = os.path.join(carpeta, slug + ".txt")
    partes.append(f"\n## {slug}\n")
    if os.path.exists(txt):
        partes.append("```\n" + open(txt, encoding="utf-8").read().strip() + "\n```\n")
    else:
        partes.append("(sin metadatos)\n")
open(salida, "w", encoding="utf-8").write("\n".join(partes))
print(f"{len(videos)} videos -> {salida}")
