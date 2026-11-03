"""Chequeo rapido de ubicacion: courtyards que se pisan y fuera de la placa."""
import pcbnew, sys
import diseno as D
b = pcbnew.LoadBoard(sys.argv[1] if len(sys.argv) > 1 else "pastiya.kicad_pcb")
OX = OY = 40.0
boxes = {}
for fp in b.GetFootprints():
    fp.BuildCourtyardCaches()
    poly = fp.GetCourtyard(pcbnew.F_CrtYd)
    if poly.OutlineCount() == 0:
        continue
    bb = poly.BBox()
    boxes[fp.GetReference()] = (poly, [pcbnew.ToMM(v) for v in (bb.GetLeft() - pcbnew.FromMM(OX), bb.GetTop() - pcbnew.FromMM(OY), bb.GetRight() - pcbnew.FromMM(OX), bb.GetBottom() - pcbnew.FromMM(OY))])
refs = sorted(boxes)
bad = 0
for i, a in enumerate(refs):
    for c in refs[i + 1:]:
        pa, pc = boxes[a][0], boxes[c][0]
        if pa.Collide(pc) if hasattr(pa, "Collide") else False:
            pass
        inter = pa.CloneDropTriangulation() if hasattr(pa, "CloneDropTriangulation") else pcbnew.SHAPE_POLY_SET(pa)
        inter.BooleanIntersection(pc, pcbnew.SHAPE_POLY_SET.PM_FAST)
        if inter.OutlineCount() and inter.Area() > 1e6 * 0.0001:
            print("SE PISAN", a, c, round(inter.Area() / 1e12, 3), "mm2"); bad += 1
for r, (_, (x0, y0, x1, y1)) in boxes.items():
    if x0 < -0.01 or y0 < -0.01 or x1 > D.BOARD_W + 0.01 or y1 > D.BOARD_H + 0.01:
        print("FUERA", r, [round(v, 2) for v in (x0, y0, x1, y1)])
print("superposiciones:", bad)
