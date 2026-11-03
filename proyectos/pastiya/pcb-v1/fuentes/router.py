"""Ruteador propio para PastiYa PCB v1 (A* en grilla, 2 capas).

- Grilla de 0,127 mm (paso 2,54 / 20). Estado = (capa, x, y, direccion) para penalizar curvas (salen tramos rectos
  y a 45 grados).
- Capa de arriba (F.Cu) preferida; la de abajo (B.Cu) cuesta 4 veces mas para no cortar el plano de
  masa. Las vias cuestan como 3 mm de pista.
- GND no se rutea: va por los planos de masa (abajo y arriba).
- Separacion objetivo D.CLEARANCE (0,235 mm; el DRC exige 0,2) a todo cobre ajeno, D.EDGE_CLEARANCE al borde, nada
  dentro de la zona de la antena ni de los tornillos.
El resultado se verifica despues con el DRC de KiCad.
"""
import heapq
import math

import numpy as np
import pcbnew

import diseno as D

RES = 0.127          # 2,54 / 20: los pads de paso 2,54 mm y los huecos entre ellos caen en la grilla
EPS = 0.03
NX = int(math.ceil(D.BOARD_W / RES)) + 1
NY = int(math.ceil(D.BOARD_H / RES)) + 1
XS = np.arange(NX) * RES
YS = np.arange(NY) * RES
LAYER_COST = (1.0, 6.0)
VIA_COST = 40.0
TURN_COST = {0: 0.0, 1: 1.5, 2: 4.0}   # 45 y 90 grados; 135 no se permite
DIRS = [(1, 0), (1, -1), (0, -1), (-1, -1), (-1, 0), (-1, 1), (0, 1), (1, 1)]
VIA_R = D.VIA_D / 2


def _window(x0, y0, x1, y1):
    i0 = max(0, int(math.floor(x0 / RES)))
    i1 = min(NX - 1, int(math.ceil(x1 / RES)))
    j0 = max(0, int(math.floor(y0 / RES)))
    j1 = min(NY - 1, int(math.ceil(y1 / RES)))
    if i1 < i0 or j1 < j0:
        return None
    X, Y = np.meshgrid(XS[i0:i1 + 1], YS[j0:j1 + 1])
    return (j0, j1 + 1, i0, i1 + 1), X, Y


def _seg_dist(X, Y, x1, y1, x2, y2):
    dx, dy = x2 - x1, y2 - y1
    L2 = dx * dx + dy * dy
    if L2 < 1e-12:
        return np.hypot(X - x1, Y - y1)
    t = np.clip(((X - x1) * dx + (Y - y1) * dy) / L2, 0.0, 1.0)
    return np.hypot(X - (x1 + t * dx), Y - (y1 + t * dy))


class Obstacle:
    """Cobre (o zona prohibida) con su red: pad, pista, via, agujero, zona."""

    def __init__(self, kind, net, layers, **g):
        self.kind, self.net, self.layers, self.g = kind, net, layers, g

    def bbox(self):
        g = self.g
        if self.kind in ("pad_rect", "pad_oval"):
            return g["cx"] - g["hw"], g["cy"] - g["hh"], g["cx"] + g["hw"], g["cy"] + g["hh"]
        if self.kind in ("pad_circle", "hole", "via", "circle_keepout"):
            return g["cx"] - g["r"], g["cy"] - g["r"], g["cx"] + g["r"], g["cy"] + g["r"]
        if self.kind == "track":
            hw = g["w"] / 2
            return min(g["x1"], g["x2"]) - hw, min(g["y1"], g["y2"]) - hw, max(g["x1"], g["x2"]) + hw, max(g["y1"], g["y2"]) + hw
        if self.kind == "rect_keepout":
            return g["x0"], g["y0"], g["x1"], g["y1"]
        raise ValueError(self.kind)

    def dist(self, X, Y):
        g = self.g
        k = self.kind
        if k == "pad_rect" or k == "rect_keepout":
            if k == "rect_keepout":
                cx, cy = (g["x0"] + g["x1"]) / 2, (g["y0"] + g["y1"]) / 2
                hw, hh = (g["x1"] - g["x0"]) / 2, (g["y1"] - g["y0"]) / 2
            else:
                cx, cy, hw, hh = g["cx"], g["cy"], g["hw"], g["hh"]
            dx = np.maximum(np.abs(X - cx) - hw, 0)
            dy = np.maximum(np.abs(Y - cy) - hh, 0)
            inside = (np.abs(X - cx) <= hw) & (np.abs(Y - cy) <= hh)
            d = np.hypot(dx, dy)
            return np.where(inside, -1.0, d)
        if k in ("pad_circle", "hole", "via", "circle_keepout"):
            return np.hypot(X - g["cx"], Y - g["cy"]) - g["r"]
        if k == "pad_oval":
            cx, cy, hw, hh = g["cx"], g["cy"], g["hw"], g["hh"]
            if hw >= hh:
                r = hh
                return _seg_dist(X, Y, cx - (hw - r), cy, cx + (hw - r), cy) - r
            r = hw
            return _seg_dist(X, Y, cx, cy - (hh - r), cx, cy + (hh - r)) - r
        if k == "track":
            return _seg_dist(X, Y, g["x1"], g["y1"], g["x2"], g["y2"]) - g["w"] / 2
        raise ValueError(k)


def obstacles_from_pads(pads):
    obs = []
    for p in pads:
        if p["npth"]:
            obs.append(Obstacle("hole", "", (0, 1), cx=p["x"], cy=p["y"], r=p["drill"] / 2 + 0.05))
            continue
        kind = {"rect": "pad_rect", "oval": "pad_oval", "circle": "pad_circle"}[p["shape"]]
        if kind == "pad_circle":
            o = Obstacle(kind, p["net"], (0, 1), cx=p["x"], cy=p["y"], r=p["w"] / 2)
        else:
            o = Obstacle(kind, p["net"], (0, 1), cx=p["x"], cy=p["y"], hw=p["w"] / 2, hh=p["h"] / 2)
        o.pad = p
        obs.append(o)
    # zonas prohibidas: antena y tornillos (sin cobre de ninguna red)
    x0, y0, x1, y1 = D.ANTENNA_KEEPOUT
    obs.append(Obstacle("rect_keepout", "#keepout", (0, 1), x0=x0, y0=y0, x1=x1, y1=y1))
    for ref in ("H1", "H2", "H3", "H4"):
        hx, hy, _ = D.PLACEMENT[ref]
        obs.append(Obstacle("circle_keepout", "#keepout", (0, 1), cx=hx, cy=hy, r=D.HOLE_KEEPOUT_R))
    return obs


def blocked_masks(obs, net, infl_fn):
    """Mascaras (por capa) de celdas donde NO puede ir el eje de la pista de `net`."""
    masks = [np.zeros((NY, NX), dtype=bool), np.zeros((NY, NX), dtype=bool)]
    for o in obs:
        if o.net == net and o.net != "":
            continue
        infl = infl_fn(o)
        x0, y0, x1, y1 = o.bbox()
        w = _window(x0 - infl - RES, y0 - infl - RES, x1 + infl + RES, y1 + infl + RES)
        if w is None:
            continue
        (j0, j1, i0, i1), X, Y = w
        hit = o.dist(X, Y) < infl - 1e-9
        for L in o.layers:
            masks[L][j0:j1, i0:i1] |= hit
    return masks


def edge_mask(margin):
    X, Y = np.meshgrid(XS, YS)
    return (X < margin) | (Y < margin) | (X > D.BOARD_W - margin) | (Y > D.BOARD_H - margin)


def own_pad_cells(obs, net):
    cells = [np.zeros((NY, NX), dtype=bool), np.zeros((NY, NX), dtype=bool)]
    for o in obs:
        if o.net != net or not hasattr(o, "pad"):
            continue
        x0, y0, x1, y1 = o.bbox()
        w = _window(x0, y0, x1, y1)
        if w is None:
            continue
        (j0, j1, i0, i1), X, Y = w
        inside = o.dist(X, Y) <= 0
        for L in o.layers:
            cells[L][j0:j1, i0:i1] |= inside
    return cells


def astar(free, via_free, starts, targets, goal_xy):
    """free[L]: bytearray NX*NY (1 = se puede). starts: [(L, i, j)]. targets[L]: bytearray."""
    N = NX * NY
    INF = float("inf")
    best = {}
    gx, gy = goal_xy
    heap = []
    for (L, i, j) in starts:
        s = ((L * N + j * NX + i) * 9) + 8
        best[s] = 0.0
        h = _h(i, j, gx, gy)
        heapq.heappush(heap, (h, 0.0, L, i, j, 8, None))
    parent = {}
    while heap:
        f, g, L, i, j, d, par = heapq.heappop(heap)
        key = ((L * N + j * NX + i) * 9) + d
        if best.get(key, INF) < g - 1e-9:
            continue
        if key in parent:
            continue
        parent[key] = par
        idx = j * NX + i
        if targets[L][idx]:
            # reconstruir
            path = []
            k = key
            while k is not None:
                st = k // 9
                Lk = st // N
                rem = st % N
                path.append((Lk, rem % NX, rem // NX))
                k = parent[k]
            path.reverse()
            return path
        lc = LAYER_COST[L]
        for nd, (dx, dy) in enumerate(DIRS):
            if d != 8:
                turn = min((nd - d) % 8, (d - nd) % 8)
                if turn > 2:
                    continue
                tc = TURN_COST[turn]
            else:
                tc = 0.0
            ni, nj = i + dx, j + dy
            if ni < 0 or nj < 0 or ni >= NX or nj >= NY:
                continue
            nidx = nj * NX + ni
            if not free[L][nidx]:
                continue
            if dx and dy:
                # no cortar esquinas entre dos celdas bloqueadas
                if not free[L][j * NX + ni] and not free[L][nj * NX + i]:
                    continue
                step = 1.41421356 * lc
            else:
                step = lc
            ng = g + step + tc
            nkey = ((L * N + nidx) * 9) + nd
            if ng < best.get(nkey, INF) - 1e-9:
                best[nkey] = ng
                heapq.heappush(heap, (ng + _h(ni, nj, gx, gy), ng, L, ni, nj, nd, key))
        # via
        if via_free[idx]:
            OL = 1 - L
            if free[OL][idx]:
                nkey = ((OL * N + idx) * 9) + 8
                ng = g + VIA_COST
                if ng < best.get(nkey, INF) - 1e-9:
                    best[nkey] = ng
                    heapq.heappush(heap, (ng + _h(i, j, gx, gy), ng, OL, i, j, 8, key))
    return None


def _h(i, j, gx, gy):
    dx = abs(i - gx)
    dy = abs(j - gy)
    return (dx + dy) + (1.41421356 - 2) * min(dx, dy)


def simplify(path):
    """Celdas -> [(capa, [(x, y), ...])] y lista de vias (x, y)."""
    runs = []
    vias = []
    cur_layer = path[0][0]
    pts = [path[0][1:]]
    for (L, i, j) in path[1:]:
        if L != cur_layer:
            vias.append((i, j))
            runs.append((cur_layer, pts))
            cur_layer = L
            pts = [(i, j)]
            continue
        pts.append((i, j))
    runs.append((cur_layer, pts))
    out = []
    for L, cells in runs:
        if len(cells) == 1:
            out.append((L, [cells[0]]))
            continue
        verts = [cells[0]]
        for a, b, c in zip(cells, cells[1:], cells[2:]):
            if (b[0] - a[0], b[1] - a[1]) != (c[0] - b[0], c[1] - b[1]):
                verts.append(b)
        verts.append(cells[-1])
        out.append((L, verts))
    return out, vias


def net_order():
    nets = D.nets()
    routed = [n for n in nets if n != "GND" and len(nets[n]) >= 2]
    # Primero la entrada de pilas (local), despues las senales de la franja de abajo (LCD y LED)
    # y el resto, y el riel de +5V al final: asi va por el borde y no corta SDA/SCL ni el LED.
    pri = {"BAT_IN": 0, "BAT_SW": 1, "D2_SDA": 2, "D1_SCL": 3, "LED_BLUE": 4, "LED_GREEN": 5,
           "D4_BLUE": 6, "D3_GREEN": 7, "Q2_BASE": 8, "LCD_GND": 9,
           "Q1_COLL": 40, "Q1_BASE": 41, "BUZ_NEG": 42, "BUZ_POS": 43, "+5V": 99}
    def key(n):
        return (pri.get(n, 30 if n in D.MID_NETS else 20), n)
    return sorted(routed, key=key)


def route_board(board, netinfo, pads, P, verbose=True):
    obs = obstacles_from_pads(pads)
    pad_by = {(p["ref"], p["pin"]): p for p in pads}
    results = {}
    failed = []
    for net in net_order():
        w = D.net_width(net)
        infl_track = D.CLEARANCE + w / 2 + EPS

        def infl_fn(o):
            if o.kind == "hole":
                return 0.3 + w / 2 + EPS
            if o.net == "#keepout":
                return w / 2 + EPS
            return infl_track
        masks = blocked_masks(obs, net, infl_fn)
        em = edge_mask(D.EDGE_CLEARANCE + w / 2 + EPS)
        own = own_pad_cells(obs, net)
        free = []
        for L in (0, 1):
            m = (~masks[L] & ~em) | own[L]
            free.append(bytearray(m.astype(np.uint8).ravel().tobytes()))

        def infl_via(o):
            if o.kind == "hole":
                return 0.5 + VIA_R + EPS
            if o.net == "#keepout":
                return VIA_R + EPS
            return D.CLEARANCE + VIA_R + EPS
        vm = blocked_masks(obs, net, infl_via)
        vfree = ~(vm[0] | vm[1] | edge_mask(D.EDGE_CLEARANCE + VIA_R + EPS))
        # nada de vias dentro de pads propios
        vown = own_pad_cells(obs, net)
        vfree &= ~(vown[0] | vown[1])
        via_free = bytearray(vfree.astype(np.uint8).ravel().tobytes())

        members = [pad_by[m] for m in D.nets()[net] if m in pad_by]
        # orden: empezar por el pad mas al oeste y sumar el mas cercano al arbol
        members.sort(key=lambda p: (p["x"], p["y"]))
        tree_pads = [members[0]]
        rest = members[1:]
        tree = [bytearray(NX * NY), bytearray(NX * NY)]

        def mark_pad(p):
            gi, gj = int(round(p["x"] / RES)), int(round(p["y"] / RES))
            for o in obs:
                if getattr(o, "pad", None) is p:
                    x0, y0, x1, y1 = o.bbox()
                    wnd = _window(x0, y0, x1, y1)
                    (j0, j1, i0, i1), X, Y = wnd
                    inside = o.dist(X, Y) <= -min(0.15, w / 4)
                    for jj in range(j0, j1):
                        for ii in range(i0, i1):
                            if inside[jj - j0, ii - i0]:
                                for L in (0, 1):
                                    tree[L][jj * NX + ii] = 1
            for L in (0, 1):
                tree[L][gj * NX + gi] = 1
        mark_pad(members[0])
        segs = []
        vias_all = []
        ok = True
        while rest:
            # pad pendiente mas cercano a algun pad ya conectado
            rest.sort(key=lambda p: min(math.hypot(p["x"] - q["x"], p["y"] - q["y"]) for q in tree_pads))
            p = rest.pop(0)
            q = min(tree_pads, key=lambda q: math.hypot(p["x"] - q["x"], p["y"] - q["y"]))
            si, sj = int(round(p["x"] / RES)), int(round(p["y"] / RES))
            starts = [(L, si, sj) for L in (0, 1) if free[L][sj * NX + si]]
            goal = (int(round(q["x"] / RES)), int(round(q["y"] / RES)))
            path = astar(free, via_free, starts, tree, goal)
            if path is None:
                ok = False
                failed.append((net, p["ref"] + "." + p["pin"]))
                if verbose:
                    print("  NO RUTEA", net, p["ref"], p["pin"])
                continue
            runs, vias = simplify(path)
            # extremo final: si termina dentro de un pad del arbol, cerrar al centro de ese pad
            end_L, end_i, end_j = path[-1]
            end_pad = None
            for t in tree_pads:
                o = [o for o in obs if getattr(o, "pad", None) is t][0]
                if o.dist(np.array([[end_i * RES]]), np.array([[end_j * RES]]))[0, 0] <= 0:
                    end_pad = t
            for k, (L, verts) in enumerate(runs):
                pts = [(i * RES, j * RES) for i, j in verts]
                if k == 0:
                    pts = [(p["x"], p["y"])] + pts
                if k == len(runs) - 1 and end_pad is not None:
                    pts = pts + [(end_pad["x"], end_pad["y"])]
                for (x1, y1), (x2, y2) in zip(pts, pts[1:]):
                    if abs(x1 - x2) < 1e-6 and abs(y1 - y2) < 1e-6:
                        continue
                    segs.append((L, x1, y1, x2, y2))
            for (i, j) in vias:
                vias_all.append((i * RES, j * RES))
            for (L, i, j) in path:
                tree[L][j * NX + i] = 1
            for (i, j) in vias:
                for L in (0, 1):
                    tree[L][j * NX + i] = 1
            tree_pads.append(p)
            mark_pad(p)
        # registrar como obstaculo para las redes siguientes
        for (L, x1, y1, x2, y2) in segs:
            obs.append(Obstacle("track", net, (L,), x1=x1, y1=y1, x2=x2, y2=y2, w=w))
        for (x, y) in vias_all:
            obs.append(Obstacle("via", net, (0, 1), cx=x, cy=y, r=VIA_R))
        results[net] = (segs, vias_all, w)
        if verbose:
            nb = sum(1 for s in segs if s[0] == 1)
            print(f"  {net:10s} w={w} tramos={len(segs)} abajo={nb} vias={len(vias_all)} {'OK' if ok else 'INCOMPLETA'}")
    # pasar a KiCad
    for net, (segs, vias, w) in results.items():
        for (L, x1, y1, x2, y2) in segs:
            t = pcbnew.PCB_TRACK(board)
            t.SetStart(P(x1, y1))
            t.SetEnd(P(x2, y2))
            t.SetWidth(pcbnew.FromMM(w))
            t.SetLayer(pcbnew.F_Cu if L == 0 else pcbnew.B_Cu)
            t.SetNet(netinfo[net])
            board.Add(t)
        for (x, y) in vias:
            v = pcbnew.PCB_VIA(board)
            v.SetPosition(P(x, y))
            v.SetWidth(pcbnew.FromMM(D.VIA_D))
            v.SetDrill(pcbnew.FromMM(D.VIA_DRILL))
            v.SetViaType(pcbnew.VIATYPE_THROUGH)
            v.SetNet(netinfo[net])
            board.Add(v)
    return results, failed
