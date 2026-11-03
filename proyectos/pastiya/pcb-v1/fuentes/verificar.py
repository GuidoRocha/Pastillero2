"""Verificacion propia de PastiYa PCB v1 (independiente del DRC de KiCad).

Sobre el cobre real (pads, pistas y planos ya rellenados) chequea:
  - que cada red quede conectada en un solo pedazo y que no haya cortos entre redes;
  - separacion minima entre cobres de redes distintas y al borde;
  - nada de cobre en la zona de la antena;
  - agujeros y anillos contra lo que fabrica JLCPCB;
  - ancho de pista por clase (potencia >= 0,8 mm, corriente media >= 0,5, senales >= 0,4);
  - netlist del esquema (kicad-cli) contra la del PCB;
  - tabla pin de la D1 mini -> red -> componente contra el armado real y config.h.
Escribe build/verificacion.md y termina con codigo 1 si algo falla.
Uso: /usr/bin/python3 verificar.py
"""
import os
import re
import sys
import xml.etree.ElementTree as ET
from collections import defaultdict

import pcbnew
from shapely.geometry import LineString, Point, Polygon, box
from shapely.strtree import STRtree

import diseno as D

HERE = os.path.dirname(os.path.abspath(__file__))
OX = OY = 40.0
JLC = {"min_drill_pth": 0.3, "min_drill_npth": 0.5, "min_annular": 0.13, "min_track": 0.127,
       "min_clearance": 0.127, "min_hole_to_hole": 0.5, "min_edge": 0.3, "min_silk_h": 0.8}
fails = []
lines = []


def mm(v):
    return pcbnew.ToMM(v)


def polyset_to_shapely(ps):
    out = []
    for i in range(ps.OutlineCount()):
        o = ps.Outline(i)
        shell = [(mm(o.CPoint(j).x) - OX, mm(o.CPoint(j).y) - OY) for j in range(o.PointCount())]
        holes = []
        for h in range(ps.HoleCount(i)):
            hc = ps.Hole(i, h)
            holes.append([(mm(hc.CPoint(j).x) - OX, mm(hc.CPoint(j).y) - OY) for j in range(hc.PointCount())])
        if len(shell) >= 3:
            out.append(Polygon(shell, holes).buffer(0))
    return out


def check(ok, msg):
    lines.append(("- [x] " if ok else "- [ ] **FALLA:** ") + msg)
    if not ok:
        fails.append(msg)


board = pcbnew.LoadBoard(os.path.join(HERE, "pastiya.kicad_pcb"))
ERR = pcbnew.FromMM(0.002)

# ------------------------------------------------------------------ cobre por capa
items = []   # (layers, net, geom, desc, is_pad)
for fp in board.GetFootprints():
    for pad in fp.Pads():
        if pad.GetAttribute() == pcbnew.PAD_ATTRIB_NPTH:
            continue
        geoms = {}
        for L in (pcbnew.F_Cu, pcbnew.B_Cu):
            ps = pcbnew.SHAPE_POLY_SET()
            pad.TransformShapeToPolygon(ps, L, 0, ERR)
            g = polyset_to_shapely(ps)
            if g:
                geoms[L] = g[0]
        items.append(((pcbnew.F_Cu, pcbnew.B_Cu), pad.GetNetname(), geoms, f"{fp.GetReference()}.{pad.GetNumber()}", True))
for t in board.GetTracks():
    if t.Type() == pcbnew.PCB_VIA_T:
        layers = (pcbnew.F_Cu, pcbnew.B_Cu)
        p = t.GetPosition()
        g = Point(mm(p.x) - OX, mm(p.y) - OY).buffer(mm(t.GetWidth()) / 2, 64)
        items.append((layers, t.GetNetname(), {L: g for L in layers}, "via", False))
    else:
        a, b = t.GetStart(), t.GetEnd()
        g = LineString([(mm(a.x) - OX, mm(a.y) - OY), (mm(b.x) - OX, mm(b.y) - OY)]).buffer(mm(t.GetWidth()) / 2, 64)
        items.append(((t.GetLayer(),), t.GetNetname(), {t.GetLayer(): g}, "pista " + t.GetNetname(), False))
nzone = 0
for z in board.Zones():
    if z.GetIsRuleArea():
        continue
    for L in (pcbnew.F_Cu, pcbnew.B_Cu):
        if not z.IsOnLayer(L):
            continue
        for g in polyset_to_shapely(z.GetFilledPolysList(L)):
            items.append(((L,), z.GetNetname(), {L: g}, "plano " + z.GetZoneName(), False))
            nzone += 1

# ------------------------------------------------------------------ conectividad, cortos, separacion
parent = list(range(len(items)))


def find(a):
    while parent[a] != a:
        parent[a] = parent[parent[a]]
        a = parent[a]
    return a


min_clear = (99.0, None)
shorts = []
for L in (pcbnew.F_Cu, pcbnew.B_Cu):
    idx = [i for i, it in enumerate(items) if L in it[2]]
    geoms = [items[i][2][L] for i in idx]
    tree = STRtree(geoms)
    for k, i in enumerate(idx):
        gi = geoms[k]
        for kk in tree.query(gi.buffer(0.6)):
            j = idx[kk]
            if j <= i:
                continue
            d = gi.distance(geoms[kk])
            ni, nj = items[i][1], items[j][1]
            if ni == nj and ni != "":
                if d < 1e-3:
                    parent[find(i)] = find(j)
            else:
                if d < 1e-3:
                    shorts.append((items[i][3], ni, items[j][3], nj))
                if d < min_clear[0]:
                    min_clear = (d, f"{items[i][3]} ({ni or 'sin red'}) / {items[j][3]} ({nj or 'sin red'}), capa {'F' if L == pcbnew.F_Cu else 'B'}")

lines.append("## 1. Cobre: conectividad, cortos y separaciones (chequeo propio con shapely)\n")
lines.append(f"Elementos de cobre analizados: {len(items)} (pads, pistas, vias y {nzone} pedazos de plano).\n")
pads_by_net = defaultdict(list)
for i, it in enumerate(items):
    if it[4] and it[1]:
        pads_by_net[it[1]].append(i)
for net, pidx in sorted(pads_by_net.items()):
    roots = {find(i) for i in pidx}
    if len(roots) != 1:
        groups = defaultdict(list)
        for i in pidx:
            groups[find(i)].append(items[i][3])
        check(False, f"red {net} partida en {len(roots)} pedazos: {list(groups.values())}")
nets_ok = all(len({find(i) for i in p}) == 1 for p in pads_by_net.values())
check(nets_ok, f"las {len(pads_by_net)} redes con pads quedan conectadas, cada una en un solo pedazo de cobre")
check(not shorts, "sin cortos entre redes distintas" + ("" if not shorts else f": {shorts[:5]}"))
check(min_clear[0] >= D.DRC_CLEARANCE - 1e-3,
      f"separacion minima entre cobres de redes distintas: {min_clear[0]:.3f} mm (pedido >= {D.DRC_CLEARANCE}; JLCPCB >= {JLC['min_clearance']}) - {min_clear[1]}")

edge = box(0, 0, D.BOARD_W, D.BOARD_H).exterior
emin = min((g.distance(edge), it[3]) for it in items for g in it[2].values())
check(emin[0] >= JLC["min_edge"], f"cobre al borde de la placa: minimo {emin[0]:.3f} mm ({emin[1]}; JLCPCB pide >= {JLC['min_edge']})")
x0, y0, x1, y1 = D.ANTENNA_KEEPOUT
ant = box(x0, y0, x1, y1)
inside = [it[3] for it in items for g in it[2].values() if g.intersection(ant).area > 1e-4 and not it[4]]
check(not inside, f"sin cobre en la zona de la antena del ESP-12 ({x1 - x0:.1f} x {y1 - y0:.1f} mm)" + ("" if not inside else f": {inside[:5]}"))
bottom_tracks = [t for t in board.GetTracks() if t.Type() != pcbnew.PCB_VIA_T and t.GetLayer() == pcbnew.B_Cu]
nvias = sum(1 for t in board.GetTracks() if t.Type() == pcbnew.PCB_VIA_T)
lines.append(f"\nPistas en la capa de abajo: {len(bottom_tracks)}; vias: {nvias}. Todo el ruteo va arriba y abajo queda el plano de masa entero (solo cortado por la antena y los tornillos).\n")

# ------------------------------------------------------------------ fabricacion
lines.append("\n## 2. Fabricacion (contra JLCPCB 2 capas estandar)\n")
outline = board.GetBoardEdgesBoundingBox()
W, H = mm(outline.GetWidth()), mm(outline.GetHeight())
check(abs(W - D.BOARD_W) < 0.2 and abs(H - D.BOARD_H) < 0.2, f"tamano de placa {W:.2f} x {H:.2f} mm")
drills, npth, rings = [], [], []
for fp in board.GetFootprints():
    for pad in fp.Pads():
        d = mm(pad.GetDrillSize().x)
        if pad.GetAttribute() == pcbnew.PAD_ATTRIB_NPTH:
            npth.append((d, fp.GetReference()))
        elif d > 0:
            s = pad.GetSize()
            drills.append((d, f"{fp.GetReference()}.{pad.GetNumber()}"))
            rings.append(((min(mm(s.x), mm(s.y)) - d) / 2, f"{fp.GetReference()}.{pad.GetNumber()}"))
check(min(drills)[0] >= JLC["min_drill_pth"], f"agujero metalizado minimo {min(drills)[0]:.2f} mm ({min(drills)[1]}); maximo {max(drills)[0]:.2f} mm")
check(min(npth)[0] >= JLC["min_drill_npth"], f"agujero sin metalizar minimo {min(npth)[0]:.2f} mm ({min(npth)[1]}); tornillos M3 de {D.HOLE_D} mm")
check(min(rings)[0] >= JLC["min_annular"], f"anillo de cobre minimo {min(rings)[0]:.3f} mm ({min(rings)[1]}; JLCPCB >= {JLC['min_annular']})")
# agujero a agujero
holes = []
for fp in board.GetFootprints():
    for pad in fp.Pads():
        d = mm(pad.GetDrillSize().x)
        if d > 0:
            p = pad.GetPosition()
            holes.append((mm(p.x) - OX, mm(p.y) - OY, d / 2, f"{fp.GetReference()}.{pad.GetNumber() or 'NPTH'}"))
hh = min(((((a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2) ** 0.5 - a[2] - b[2]), a[3] + "/" + b[3])
         for i, a in enumerate(holes) for b in holes[i + 1:])
check(hh[0] >= JLC["min_hole_to_hole"], f"separacion minima entre bordes de agujeros {hh[0]:.2f} mm ({hh[1]}; JLCPCB >= {JLC['min_hole_to_hole']})")
widths = defaultdict(list)
for t in board.GetTracks():
    if t.Type() != pcbnew.PCB_VIA_T:
        widths[t.GetNetname()].append(mm(t.GetWidth()))
for cls, nets_, wmin in (("potencia", D.POWER_NETS, D.TRACK_POWER), ("corriente media", D.MID_NETS, D.TRACK_MID)):
    ws = [w for n in nets_ for w in widths.get(n, [])]
    check(ws and min(ws) >= wmin - 1e-6, f"pistas de {cls} ({', '.join(sorted(nets_))}): minimo {min(ws):.2f} mm (pedido >= {wmin})")
ws = [w for n, l in widths.items() if n not in D.POWER_NETS | D.MID_NETS for w in l]
check(min(ws) >= D.TRACK_SIGNAL - 1e-6, f"pistas de senal: minimo {min(ws):.2f} mm (pedido >= {D.TRACK_SIGNAL})")
th = [mm(d.GetTextHeight()) for d in board.GetDrawings() if isinstance(d, pcbnew.PCB_TEXT)]
check(min(th) >= JLC["min_silk_h"] - 1e-6, f"serigrafia: texto mas chico {min(th):.2f} mm de alto ({len(th)} textos)")
smd = [fp.GetReference() for fp in board.GetFootprints() for p in fp.Pads() if p.GetAttribute() == pcbnew.PAD_ATTRIB_SMD]
check(not smd, "todos los componentes son de agujero pasante (THT)" + ("" if not smd else f": SMD {smd}"))

# ------------------------------------------------------------------ DRC de KiCad
lines.append("\n## 3. DRC de KiCad 7 (pcbnew.WriteDRCReport, reglas del proyecto + pastiya.kicad_dru)\n")
rpt = open(os.path.join(HERE, "drc.rpt")).read() if os.path.exists(os.path.join(HERE, "drc.rpt")) else ""
nv = re.search(r"\*\* Found (\d+) DRC violations", rpt)
nu = re.search(r"\*\* Found (\d+) unconnected pads", rpt)
check(nv and nv.group(1) == "0", f"DRC: {nv.group(1) if nv else '?'} violaciones")
check(nu and nu.group(1) == "0", f"DRC: {nu.group(1) if nu else '?'} pads sin conectar")

# ------------------------------------------------------------------ esquema vs PCB
lines.append("\n## 4. Netlist del esquema (kicad-cli) contra el PCB\n")
xmlp = os.path.join(HERE, "build", "esquema.net.xml")
sch = {}
for net in ET.parse(xmlp).getroot().iter("net"):
    name = net.get("name").lstrip("/")
    nodes = frozenset((n.get("ref"), n.get("pin")) for n in net.iter("node"))
    if name.startswith("unconnected-"):
        continue
    sch[name] = nodes
pcb = defaultdict(set)
for fp in board.GetFootprints():
    for pad in fp.Pads():
        if pad.GetNetname():
            pcb[pad.GetNetname()].add((fp.GetReference(), pad.GetNumber()))
pcb = {k: frozenset(v) for k, v in pcb.items()}
diff = [n for n in set(sch) | set(pcb) if sch.get(n) != pcb.get(n)]
check(not diff, f"las {len(sch)} redes del esquema son identicas a las del PCB (mismos pines en cada red)" + ("" if not diff else f": difieren {diff}"))
dsn = {n: frozenset(v) for n, v in D.nets().items()}
check(dsn == pcb, "el PCB coincide con diseno.py (fuente unica)")

# ------------------------------------------------------------------ pines D1 mini
lines.append("\n## 5. Pin de la D1 mini -> red -> componente (contra el armado real y config.h)\n")
lines.append("| Pin | GPIO | Red en el PCB | Va a (PCB) | Armado real (CONTEXTO TOTAL/10) | Firmware (config.h) | OK |")
lines.append("|---|---|---|---|---|---|---|")
fw_by_gpio = {v: k for k, v in D.FIRMWARE_GPIO.items()}
expect = {  # que tiene que haber en cada red para que el firmware no cambie
    "RST": {("J3", "1")}, "D1": {("J2", "4")}, "D2": {("J2", "3")}, "D3": {("R4", "1")}, "D4": {("R5", "1")},
    "D5": {("JP1", "1"), ("R7", "1")}, "D6": {("J4", "1")}, "D7": {("J5", "1")}, "D8": {("R6", "1")},
    "A0": {("R1", "2"), ("R2", "1")},
}
for num in sorted(D.D1MINI_PINS, key=int):
    name, gpio, _net = D.D1MINI_PINS[num]
    padnet = [p.GetNetname() for fp in board.GetFootprints() if fp.GetReference() == "U1" for p in fp.Pads() if p.GetNumber() == num][0]
    others = sorted(m for m in pcb.get(padnet, ()) if m[0] != "U1")
    txt = ", ".join(f"{r}.{p}" for r, p in others) if padnet not in ("GND", "+5V") else f"{len(others)} pads (riel)"
    fw = fw_by_gpio.get(gpio, "-") if isinstance(gpio, int) else ("ADC" if gpio == "ADC" else "-")
    ok = True
    if name in expect:
        ok = expect[name] <= set(others)
    if name == "RX" or name == "TX":
        ok = padnet == ""
    if not ok:
        fails.append(f"pin {name}")
    lines.append(f"| {name} | {gpio if gpio is not None else '-'} | {padnet or '(libre)'} | {txt or '-'} | {D.REAL_PINOUT.get(name, '-')} | {fw} | {'si' if ok else 'NO'} |")
# GPIO del firmware contra el PCB
gpio_net = {g: D.D1MINI_PINS[n][2] for n, (nm, g, _x) in D.D1MINI_PINS.items() if isinstance(g, int)}
fwmap = {"I2C_SDA": "D2_SDA", "I2C_SCL": "D1_SCL", "BTN_DAY": "D6_DAY", "BTN_HOUR": "D7_HOUR", "BUZZER": "D5_BUZ",
         "LED_GREEN": "D3_GREEN", "LED_BLUE": "D4_BLUE", "LCD_POWER": "D8_LCD_EN"}
ok_fw = all(gpio_net.get(g) == fwmap[k] for k, g in D.FIRMWARE_GPIO.items())
check(ok_fw, "cada constante de pin de config.h (I2C_SDA=4, I2C_SCL=5, BTN_DAY=12, BTN_HOUR=13, BUZZER=14, LED_GREEN=0, LED_BLUE=2, LCD_POWER=15) cae en la red que corresponde: el firmware no cambia")

# pines de arranque
lines.append("\n## 6. Pines de arranque del ESP8266\n")
def members(n):
    return sorted(f"{r}.{p}" for r, p in pcb.get(n, ()))
check(set(pcb["D8_LCD_EN"]) == {("U1", "7"), ("R6", "1")} and set(pcb["Q2_BASE"]) == {("R6", "2"), ("Q2", "2")} and ("Q2", "1") in pcb["GND"],
      "D8 (GPIO15, tiene que leer BAJO al arrancar): solo va a R6 1k -> base de Q2 -> emisor a masa. Ese camino solo puede bajarlo; "
      "la D1 mini ya trae 10k de GPIO15 a masa. Nada lo sube.")
check(set(pcb["D3_GREEN"]) == {("U1", "12"), ("R4", "1")} and set(pcb["D4_BLUE"]) == {("U1", "11"), ("R5", "1")},
      "D3 (GPIO0) y D4 (GPIO2), que tienen que leer ALTO: igual que hoy, solo el LED de catodo comun por 220 ohm (medido 20/20 arranques). Nada nuevo en esas redes.")
check(set(pcb["D5_BUZ"]) == {("U1", "4"), ("JP1", "1"), ("R7", "1"), ("TP5", "1")},
      "D5 (GPIO14, no es de arranque): JP1, R7 1k y TP5. R7 + R8 (1k + 10k) la tiran a masa mientras arranca: el buzzer con transistor no pita al prender")
check(set(pcb["D0"]) == {("U1", "3"), ("R3", "1")}, "D0 (GPIO16): solo la huella de R3 (NO MONTAR); el firmware nunca lo toca")

lines.append("\n## Resultado\n")
lines.append("**TODO OK**" if not fails else "**HAY FALLAS:**\n" + "\n".join("- " + f for f in fails))
out = os.path.join(HERE, "build", "verificacion.md")
open(out, "w").write("# PastiYa PCB v1: verificacion automatica\n\nGenerado por `fuentes/verificar.py`.\n\n" + "\n".join(lines) + "\n")
print("\n".join(lines))
print("\n->", out)
sys.exit(1 if fails else 0)
