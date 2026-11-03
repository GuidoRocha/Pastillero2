"""Genera pastiya.kicad_pcb a partir de diseno.py (y rutea con router.py).

Uso:  /usr/bin/python3 gen_pcb.py [--no-route]
Necesita KiCad 7 (modulo pcbnew del Python del sistema).
"""
import json
import math
import os
import sys

import pcbnew

import diseno as D

HERE = os.path.dirname(os.path.abspath(__file__))
KICAD_FP = "/usr/share/kicad/footprints"
PROJECT = "pastiya"
PCB_PATH = os.path.join(HERE, PROJECT + ".kicad_pcb")
os.makedirs(os.path.join(HERE, "build"), exist_ok=True)
OX, OY = 40.0, 40.0   # la placa se dibuja desde (40, 40) mm en la hoja


def mm(v):
    return pcbnew.FromMM(v)


def P(x, y):
    """Punto de la placa (coordenadas locales de diseno.py) -> VECTOR2I de KiCad."""
    return pcbnew.VECTOR2I(mm(OX + x), mm(OY + y))


def load_fp(fpid):
    lib, name = fpid.split(":")
    path = os.path.join(HERE, lib + ".pretty") if lib == "PastiYa" else os.path.join(KICAD_FP, lib + ".pretty")
    fp = pcbnew.FootprintLoad(path, name)
    if fp is None:
        raise RuntimeError("no encuentro la huella " + fpid)
    fp.SetFPID(pcbnew.LIB_ID(lib, name))
    return fp


def add_segment(board, x1, y1, x2, y2, layer, w):
    s = pcbnew.PCB_SHAPE(board)
    s.SetShape(pcbnew.SHAPE_T_SEGMENT)
    s.SetStart(P(x1, y1))
    s.SetEnd(P(x2, y2))
    s.SetLayer(layer)
    s.SetWidth(mm(w))
    board.Add(s)
    return s


def add_arc(board, cx, cy, r, a0, a1, layer, w):
    """Arco de centro (cx, cy) desde el angulo a0 a a1 (grados, Y hacia abajo)."""
    def pt(a):
        return P(cx + r * math.cos(math.radians(a)), cy + r * math.sin(math.radians(a)))
    s = pcbnew.PCB_SHAPE(board)
    s.SetShape(pcbnew.SHAPE_T_ARC)
    s.SetArcGeometry(pt(a0), pt((a0 + a1) / 2), pt(a1))
    s.SetLayer(layer)
    s.SetWidth(mm(w))
    board.Add(s)


def add_text(board, txt, x, y, size=1.0, layer=pcbnew.F_SilkS, angle=0, thick=None, justify="center", bold=False):
    t = pcbnew.PCB_TEXT(board)
    t.SetText(txt)
    t.SetPosition(P(x, y))
    t.SetLayer(layer)
    t.SetTextSize(pcbnew.VECTOR2I(mm(size), mm(size)))
    t.SetTextThickness(mm(thick if thick else max(0.15, size * 0.15)))
    if bold:
        t.SetBold(True)
    t.SetTextAngleDegrees(angle)
    t.SetHorizJustify({"left": pcbnew.GR_TEXT_H_ALIGN_LEFT, "right": pcbnew.GR_TEXT_H_ALIGN_RIGHT,
                       "center": pcbnew.GR_TEXT_H_ALIGN_CENTER}[justify])
    if layer == pcbnew.B_SilkS:
        t.SetMirrored(True)
    board.Add(t)
    return t


def outline(board):
    W, H, r = D.BOARD_W, D.BOARD_H, D.CORNER_R
    e = pcbnew.Edge_Cuts
    add_segment(board, r, 0, W - r, 0, e, 0.1)
    add_segment(board, W, r, W, H - r, e, 0.1)
    add_segment(board, W - r, H, r, H, e, 0.1)
    add_segment(board, 0, H - r, 0, r, e, 0.1)
    add_arc(board, r, r, r, 180, 270, e, 0.1)
    add_arc(board, W - r, r, r, 270, 360, e, 0.1)
    add_arc(board, W - r, H - r, r, 0, 90, e, 0.1)
    add_arc(board, r, H - r, r, 90, 180, e, 0.1)


def rule_area(board, pts, name):
    z = pcbnew.ZONE(board)
    z.SetIsRuleArea(True)
    z.SetDoNotAllowTracks(True)
    z.SetDoNotAllowVias(True)
    z.SetDoNotAllowCopperPour(True)
    z.SetDoNotAllowPads(False)
    z.SetDoNotAllowFootprints(False)
    ls = pcbnew.LSET()
    ls.AddLayer(pcbnew.F_Cu)
    ls.AddLayer(pcbnew.B_Cu)
    z.SetLayerSet(ls)
    z.SetZoneName(name)
    o = z.Outline()
    o.NewOutline()
    for x, y in pts:
        o.Append(mm(OX + x), mm(OY + y))
    board.Add(z)
    return z


def circle_pts(cx, cy, r, n=24):
    return [(cx + r * math.cos(2 * math.pi * i / n), cy + r * math.sin(2 * math.pi * i / n)) for i in range(n)]


def build_board():
    board = pcbnew.BOARD()
    ds = board.GetDesignSettings()
    ds.SetCopperLayerCount(2)
    ds.SetBoardThickness(mm(1.6))

    # redes
    netinfo = {}
    for name in sorted(D.nets()):
        ni = pcbnew.NETINFO_ITEM(board, name)
        board.Add(ni)
        netinfo[name] = ni

    # huellas
    for ref, (sym, value, fpid, pins, desc, mount) in D.COMPONENTS.items():
        fp = load_fp(fpid)
        fp.SetReference(ref)
        fp.SetValue(value)
        x, y, rot = D.placement(ref)
        fp.SetPosition(P(x, y))
        fp.SetOrientationDegrees(rot)
        if not mount:
            fp.SetAttributes(fp.GetAttributes() | pcbnew.FP_EXCLUDE_FROM_BOM | pcbnew.FP_EXCLUDE_FROM_POS_FILES)
        for pad in fp.Pads():
            net = pins.get(pad.GetNumber())
            if net:
                pad.SetNet(netinfo[net])
        board.Add(fp)

    outline(board)
    x0, y0, x1, y1 = D.ANTENNA_KEEPOUT
    rule_area(board, [(x0, y0), (x1, y0), (x1, y1), (x0, y1)], "antena ESP8266: sin cobre")
    for ref in ("H1", "H2", "H3", "H4"):
        hx, hy, _ = D.PLACEMENT[ref]
        rule_area(board, circle_pts(hx, hy, D.HOLE_KEEPOUT_R), "tornillo " + ref)
    return board, netinfo


def fp_by_ref(board):
    return {fp.GetReference(): fp for fp in board.GetFootprints()}


def pad_records(board):
    """Lista de pads con geometria en coordenadas de placa (mm)."""
    out = []
    for fp in board.GetFootprints():
        for pad in fp.Pads():
            pos = pad.GetPosition()
            sz = pad.GetSize()
            ang = pad.GetOrientationDegrees() % 180
            w, h = pcbnew.ToMM(sz.x), pcbnew.ToMM(sz.y)
            if abs(ang - 90) < 1:
                w, h = h, w
            shape = pad.GetShape()
            kind = {pcbnew.PAD_SHAPE_CIRCLE: "circle", pcbnew.PAD_SHAPE_OVAL: "oval"}.get(shape, "rect")
            drill = pcbnew.ToMM(pad.GetDrillSize().x)
            npth = pad.GetAttribute() == pcbnew.PAD_ATTRIB_NPTH
            out.append({
                "ref": fp.GetReference(), "pin": pad.GetNumber(), "net": pad.GetNetname(),
                "x": pcbnew.ToMM(pos.x) - OX, "y": pcbnew.ToMM(pos.y) - OY,
                "w": w, "h": h, "shape": kind, "drill": drill, "npth": npth,
            })
    return out


def pad_xy(board):
    """(ref, pin) -> (x, y) en coordenadas de placa."""
    return {(r["ref"], r["pin"]): (r["x"], r["y"]) for r in pad_records(board)}


def write_project():
    """.kicad_pro con clases de red y reglas, y .kicad_dru con reglas propias."""
    pro = {
        "board": {
            "design_settings": {
                "defaults": {"board_outline_line_width": 0.1, "copper_line_width": 0.2,
                             "silk_line_width": 0.15, "silk_text_size_h": 1.0, "silk_text_size_v": 1.0,
                             "silk_text_thickness": 0.15},
                "rules": {
                    "min_clearance": D.DRC_CLEARANCE, "min_track_width": D.TRACK_SIGNAL,
                    "min_via_diameter": D.VIA_D, "min_via_annular_width": 0.15,
                    "min_through_hole_diameter": 0.3, "min_hole_to_hole": 0.5,
                    "min_hole_clearance": 0.25, "min_copper_edge_clearance": 0.5,
                    "min_silk_clearance": 0.0, "min_text_height": 0.8, "min_text_thickness": 0.12,
                    "min_microvia_diameter": 0.2, "min_microvia_drill": 0.1,
                },
                "rule_severities": {"silk_overlap": "warning", "silk_over_copper": "warning",
                                    "silk_edge_clearance": "warning", "lib_footprint_issues": "ignore",
                                    "lib_footprint_mismatch": "ignore", "text_height": "warning",
                                    "text_thickness": "warning"},
            }
        },
        "meta": {"filename": PROJECT + ".kicad_pro", "version": 1},
        "net_settings": {
            "classes": [
                {"name": "Default", "clearance": D.DRC_CLEARANCE, "track_width": D.TRACK_SIGNAL,
                 "via_diameter": D.VIA_D, "via_drill": D.VIA_DRILL, "wire_width": 6, "bus_width": 12,
                 "line_style": 0, "schematic_color": "rgba(0, 0, 0, 0.000)", "pcb_color": "rgba(0, 0, 0, 0.000)",
                 "diff_pair_gap": 0.25, "diff_pair_width": 0.2, "diff_pair_via_gap": 0.25,
                 "microvia_diameter": 0.3, "microvia_drill": 0.1, "priority": 2147483647},
                {"name": "Power", "clearance": D.DRC_CLEARANCE, "track_width": D.TRACK_POWER,
                 "via_diameter": 1.0, "via_drill": 0.5, "wire_width": 6, "bus_width": 12, "line_style": 0,
                 "schematic_color": "rgba(0, 0, 0, 0.000)", "pcb_color": "rgba(0, 0, 0, 0.000)",
                 "diff_pair_gap": 0.25, "diff_pair_width": 0.2, "diff_pair_via_gap": 0.25,
                 "microvia_diameter": 0.3, "microvia_drill": 0.1, "priority": 0},
                {"name": "Medio", "clearance": D.DRC_CLEARANCE, "track_width": D.TRACK_MID,
                 "via_diameter": D.VIA_D, "via_drill": D.VIA_DRILL, "wire_width": 6, "bus_width": 12, "line_style": 0,
                 "schematic_color": "rgba(0, 0, 0, 0.000)", "pcb_color": "rgba(0, 0, 0, 0.000)",
                 "diff_pair_gap": 0.25, "diff_pair_width": 0.2, "diff_pair_via_gap": 0.25,
                 "microvia_diameter": 0.3, "microvia_drill": 0.1, "priority": 1},
            ],
            "meta": {"version": 3},
            "net_colors": None,
            "netclass_assignments": None,
            "netclass_patterns": ([{"netclass": "Power", "pattern": n} for n in sorted(D.POWER_NETS)] +
                                  [{"netclass": "Medio", "pattern": n} for n in sorted(D.MID_NETS)]),
        },
        "pcbnew": {"last_paths": {}, "page_layout_descr_file": ""},
        "sheets": [],
        "text_variables": {"VERSION": "v1"},
    }
    with open(os.path.join(HERE, PROJECT + ".kicad_pro"), "w") as f:
        json.dump(pro, f, indent=2)
    dru = """(version 1)
# Reglas propias de PastiYa PCB v1 (ademas de las del proyecto).
(rule "pistas de potencia >= 0,8 mm"
    (condition "A.NetClass == 'Power'")
    (constraint track_width (min 0.8mm)))
(rule "pistas de corriente media >= 0,5 mm"
    (condition "A.NetClass == 'Medio'")
    (constraint track_width (min 0.5mm)))
(rule "senales >= 0,4 mm"
    (condition "A.Type == 'track'")
    (constraint track_width (min 0.4mm)))
(rule "rayos termicos en el plano de arriba"
    (layer F.Cu)
    (constraint min_resolved_spokes 1))
(rule "anillo minimo JLCPCB"
    (constraint annular_width (min 0.15mm)))
(rule "agujero minimo JLCPCB"
    (constraint hole_size (min 0.3mm)))
"""
    with open(os.path.join(HERE, PROJECT + ".kicad_dru"), "w") as f:
        f.write(dru)


if __name__ == "__main__":
    board, netinfo = build_board()
    if "--no-route" not in sys.argv:
        import router
        res, failed = router.route_board(board, netinfo, pad_records(board), P)
        if failed:
            print("REDES SIN TERMINAR:", failed)
    board.Save(PCB_PATH)
    write_project()   # despues de Save: Save reescribe el .kicad_pro con valores por defecto
    import shutil
    shutil.copyfile(PCB_PATH, os.path.join(HERE, "build", "ruteada.kicad_pcb"))
    print("guardado", PCB_PATH)
