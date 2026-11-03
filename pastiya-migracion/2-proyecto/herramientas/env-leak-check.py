# Busca si algún valor del .env aparece en los archivos a subir. Imprime solo nombres de variables, nunca valores.
import os, sys, pathlib
env_path, root = sys.argv[1], pathlib.Path(sys.argv[2])
vals = {}
for line in open(env_path, encoding='utf-8', errors='replace'):
    line = line.strip()
    if not line or line.startswith('#') or '=' not in line: continue
    k, v = line.split('=', 1)
    v = v.strip().strip('"').strip("'")
    if len(v) >= 6 and v.lower() not in ('true', 'false', 'production', 'development', 'telegram', 'gemini', 'groq'):
        vals[k.strip()] = v
files = [p for p in root.rglob('*') if p.is_file() and 'node_modules' not in p.parts]
hits = 0
for p in files:
    data = p.read_bytes().decode('utf-8', errors='replace') + p.read_bytes().decode('cp1252', errors='replace')
    for k, v in vals.items():
        if v in data:
            hits += 1
            print(f'APARECE el valor de {k} en {p.relative_to(root)}')
print(f'revisadas {len(vals)} variables con valor en {len(files)} archivos; coincidencias: {hits}')
