#!/bin/bash
# Regenera TODO PastiYa PCB v1 desde diseno.py (KiCad 7 + Python con pcbnew y shapely).
# Uso: ./construir.sh        (tarda ~1 minuto: el ruteo es lo lento)
set -e
cd "$(dirname "$0")"
export KICAD7_FOOTPRINT_DIR=${KICAD7_FOOTPRINT_DIR:-/usr/share/kicad/footprints}
export KICAD7_SYMBOL_DIR=${KICAD7_SYMBOL_DIR:-/usr/share/kicad/symbols}
PY=/usr/bin/python3
mkdir -p build
$PY gen_footprints.py                      # huellas propias (PastiYa.pretty)
$PY gen_sch.py                             # esquema
kicad-cli sch export netlist --format kicadxml -o build/esquema.net.xml pastiya.kicad_sch >/dev/null
$PY gen_pcb.py                             # ubicacion + ruteo (router.py) -> build/ruteada.kicad_pcb
$PY finish.py                              # serigrafia (labels.py) + planos de masa + rellenado
$PY drc.py pastiya.kicad_pcb drc.rpt       # DRC de KiCad
$PY verificar.py                           # chequeo propio -> build/verificacion.md
$PY exportar.py                            # gerbers, zip, BOM, esquema, imagenes
mkdir -p ../verificacion && cp drc.rpt build/verificacion.md ../verificacion/
echo "LISTO"
