"""Corre el DRC de KiCad 7 sobre la placa y resume el informe."""
import re, sys
import os
os.environ.setdefault("KICAD7_FOOTPRINT_DIR", "/usr/share/kicad/footprints")
os.environ.setdefault("KICAD7_SYMBOL_DIR", "/usr/share/kicad/symbols")
import pcbnew
path = sys.argv[1] if len(sys.argv) > 1 else "pastiya.kicad_pcb"
out = sys.argv[2] if len(sys.argv) > 2 else "drc.rpt"
b = pcbnew.LoadBoard(path)
ok = pcbnew.WriteDRCReport(b, out, pcbnew.EDA_UNITS_MILLIMETRES, True)
txt = open(out).read()
print("informe:", out, "ok" if ok else "FALLO")
for m in re.finditer(r"\*\* Found (\d+) (.*?) \*\*", txt):
    print("  ", m.group(1), m.group(2))
kinds = re.findall(r"^\[(\w+)\]: (.*)$", txt, re.M)
from collections import Counter
for (k, msg), n in Counter((k, re.sub(r'[\d.]+ ?mm', 'N mm', msg)) for k, msg in kinds).most_common():
    print(f"   {n:3d} x [{k}] {msg}")
