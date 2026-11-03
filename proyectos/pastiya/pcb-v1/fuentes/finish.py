"""Terminacion de la placa: planos de masa, serigrafia y rellenado de zonas."""
import pcbnew

import diseno as D

OX = OY = 40.0


def mm(v):
    return pcbnew.FromMM(v)


def gnd_zone(board, netinfo, layer, clearance, priority=0):
    z = pcbnew.ZONE(board)
    z.SetLayer(layer)
    z.SetNet(netinfo["GND"])
    z.SetZoneName("GND " + ("abajo" if layer == pcbnew.B_Cu else "arriba"))
    z.SetLocalClearance(mm(clearance))
    z.SetMinThickness(mm(0.3))
    z.SetThermalReliefGap(mm(0.5))
    z.SetThermalReliefSpokeWidth(mm(0.5))
    z.SetPadConnection(pcbnew.ZONE_CONNECTION_THERMAL)
    z.SetIslandRemovalMode(pcbnew.ISLAND_REMOVAL_MODE_ALWAYS)
    z.SetAssignedPriority(priority)
    o = z.Outline()
    o.NewOutline()
    m = 0.0
    for x, y in ((m, m), (D.BOARD_W - m, m), (D.BOARD_W - m, D.BOARD_H - m), (m, D.BOARD_H - m)):
        o.Append(mm(OX + x), mm(OY + y))
    board.Add(z)
    return z


def finish_board(path):
    """Carga la placa ruteada (con su proyecto), agrega serigrafia y planos, rellena y guarda."""
    import gen_pcb
    import labels
    import os
    import shutil
    routed = os.path.join(os.path.dirname(path), "build", "ruteada.kicad_pcb")
    if os.path.exists(routed):   # arrancar siempre de la placa ruteada sin serigrafia ni planos
        shutil.copyfile(routed, path)
    board = pcbnew.LoadBoard(path)
    netinfo = {n: board.FindNet(n) for n in D.nets()}
    labels.add_labels(board, gen_pcb.P, gen_pcb.add_text, gen_pcb.add_segment)
    gnd_zone(board, netinfo, pcbnew.B_Cu, 0.3)
    gnd_zone(board, netinfo, pcbnew.F_Cu, 0.4)
    filler = pcbnew.ZONE_FILLER(board)
    filler.Fill(board.Zones())
    board.Save(path)
    print("terminada", path)


if __name__ == "__main__":
    import sys
    import gen_pcb
    finish_board(sys.argv[1] if len(sys.argv) > 1 else gen_pcb.PCB_PATH)
