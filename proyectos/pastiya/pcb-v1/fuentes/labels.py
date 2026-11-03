"""Serigrafia de PastiYa PCB v1 (arriba y abajo). Coordenadas de placa en mm (diseno.py).

Arriba: referencia + valor de cada componente, E-B-C de los transistores, nombre y pines de cada
conector, pines de la D1 mini, modo del buzzer, titulo.
Abajo (en espejo, se lee del lado donde se suelda): pines de la D1 mini y de los conectores.
"""
import pcbnew

import diseno as D

TOP, BOT = pcbnew.F_SilkS, pcbnew.B_SilkS
S = 0.9      # alto de texto normal
SP = 0.8     # alto de texto de pines


def add_labels(board, P, add_text, add_segment):
    import gen_pcb
    pp = gen_pcb.pad_xy(board)

    def T(txt, x, y, size=S, angle=0, layer=TOP, justify="center"):
        add_text(board, txt, x, y, size=size, layer=layer, angle=angle, justify=justify)

    # sacar de la serigrafia los textos propios de cada huella (quedan en Fab)
    for fp in board.GetFootprints():
        fp.Reference().SetLayer(pcbnew.F_Fab)
        fp.Value().SetLayer(pcbnew.F_Fab)
        fp.Value().SetVisible(False)

    # ---------------------------------------------------------------- D1 mini
    top = ["3V3", "D8", "D7", "D6", "D5", "D0", "A0", "RST"]
    bot = ["5V", "G", "D4", "D3", "D2", "D1", "RX", "TX"]
    x0 = D.U1_PIN1[0] - 7 * 2.54
    yt, yb = D.U1_PIN1[1], D.U1_PIN1[1] + 22.86
    for k in range(8):
        x = x0 + 2.54 * k
        T(top[k], x, yt + 2.05, SP)
        T(bot[k], x, yb - 2.05, SP)
        # abajo (lado de soldar, en espejo): en el mismo lugar
        T(top[k], x, yt + 2.05, SP, layer=BOT)
        T(bot[k], x, yb - 2.05, SP, layer=BOT)
    T("<USB", 3.2, 31.2, 1.0)
    T("D1 mini", 4.6, 22.0, 1.0, angle=90)
    T("(en zocalo)", 2.6, 22.0, 0.8, angle=90)
    T("ANTENA: SIN COBRE", 31.6, 24.9, 0.9, angle=90)
    T("U1 D1 mini (USB a este lado)", 3.2, 24.9, 0.8, layer=BOT, angle=90)

    # ---------------------------------------------------------------- resistencias
    def r_label(ref, txt=None, size=S):
        (x1, y1), (x2, y2) = pp[(ref, "1")], pp[(ref, "2")]
        cx, cy = (x1 + x2) / 2, (y1 + y2) / 2
        ang = 90 if abs(x1 - x2) < 0.01 else 0
        T(txt or f"{ref} {D.COMPONENTS[ref][1]}", cx, cy, size, angle=ang)
        T(ref, cx, cy, SP, angle=ang, layer=BOT)
    for r in ("R1", "R2", "R4", "R5", "R6", "R7", "R8"):
        r_label(r)
    r_label("R3", "R3 47k", 0.8)
    x1, y1 = pp[("R3", "1")]
    T("NO MONTAR", x1 + 3.81, y1 + 2.0, 0.8)

    # ---------------------------------------------------------------- transistores
    for q, dy in (("Q1", 2.55), ("Q2", 2.5)):
        (xe, ye) = pp[(q, "1")]
        for k, l in enumerate("EBC"):
            T(l, xe + 2.54 * k, ye + dy, 0.8)
    xe, ye = pp[("Q1", "1")]
    T("Q1", xe + 2.54, ye - 1.3, 0.8)
    xe, ye = pp[("Q2", "1")]
    T("Q2", xe - 2.0, ye - 0.6, S)
    T("Q1 y Q2: 2N2222A (E-B-C)", 46.0, 27.1, 0.8)

    # ---------------------------------------------------------------- diodos y capacitor
    xk, yk = pp[("D1", "1")]
    xa, ya = pp[("D1", "2")]
    T("D1 1N5819", (xk + xa) / 2, yk - 2.3, S)
    xk, yk = pp[("D2", "1")]
    xa, ya = pp[("D2", "2")]
    T("D2 1N4148", xa + 1.2, ya - 2.3, 0.8)
    xp, yp = pp[("C1", "1")]
    T("C1 470uF 10V", 49.3, 48.3, S)

    # ---------------------------------------------------------------- conectores
    def jst_names(ref, names, dy, size=SP, layer=TOP):
        for k, n in enumerate(names):
            x, y = pp[(ref, str(k + 1))]
            T(n, x, y + dy, size, layer=layer)
    # botones (arriba)
    for ref, name in (("J5", "HORA"), ("J4", "DIA")):
        (x1, y1), (x2, y2) = pp[(ref, "1")], pp[(ref, "2")]
        T(f"{ref} {name}", (x1 + x2) / 2, y1 + 4.55, S)
        T(name, (x1 + x2) / 2, y1 - 2.25, SP, layer=BOT)
    (x1, y1), (x2, y2) = pp[("J3", "1")], pp[("J3", "2")]
    T("J3 CONFIRMAR", (x1 + x2) / 2 + 0.5, y1 + 4.55, 0.8)
    T("CONFIRMAR", (x1 + x2) / 2, y1 + 2.0, SP, layer=BOT)
    # LCD y LED (abajo de la D1 mini)
    jst_names("J2", ["GND", "VCC", "SDA", "SCL"], 1.75, 0.8)
    jst_names("J6", ["AZ", "VE", "COM"], 1.75, 0.8)
    jst_names("J2", ["GND", "VCC", "SDA", "SCL"], 1.75, 0.8, layer=BOT)
    jst_names("J6", ["AZ", "VE", "COM"], 1.75, 0.8, layer=BOT)
    x1, y1 = pp[("J2", "3")]
    T("J2 LCD", x1 + 1.25, y1 - 3.05, S)
    x1, y1 = pp[("J6", "2")]
    T("J6 LED RGB", x1, y1 - 3.05, S)
    # pilas
    (x1, y1), (x2, y2) = pp[("J1", "1")], pp[("J1", "2")]
    T("+", x1 - 3.1, y1, 1.0)
    T("-", x2 - 3.1, y2, 1.0)
    T("J1 PILAS 3xAA", x1 - 4.4, (y1 + y2) / 2, 0.8, angle=90)
    T("+ PILAS -", x1 - 2.6, (y1 + y2) / 2, 0.8, layer=BOT, angle=90)
    # buzzer con cable
    (x1, y1), (x2, y2) = pp[("J7", "1")], pp[("J7", "2")]
    T("+", x1 + 4.2, y1, 1.0)
    T("-", x2 + 4.2, y2, 1.0)
    T("J7 BUZZER", x1 + 5.6, (y1 + y2) / 2, 0.8, angle=90)
    T("+ BUZZER -", x1 + 2.6, (y1 + y2) / 2, 0.8, layer=BOT, angle=90)
    # buzzer en placa
    xc, yc = pp[("BZ1", "1")]
    xn, yn = pp[("BZ1", "2")]
    T("BZ1", xc, (yc + yn) / 2 - 0.6, S)
    T("(o J7)", xc, (yc + yn) / 2 + 0.8, 0.8)

    # ---------------------------------------------------------------- modo buzzer
    for jp in ("JP1", "JP2"):
        (x1, y1), (x2, y2), (x3, y3) = pp[(jp, "1")], pp[(jp, "2")], pp[(jp, "3")]
        T(jp, x1 - 2.95, y1 - (0.8 if jp == "JP1" else 0.0), 0.8)
    (x1, y1), (x2, y2), (x3, y3) = pp[("JP2", "1")], pp[("JP2", "2")], pp[("JP2", "3")]
    T("D", (x1 + x2) / 2, y1 - 2.05, 0.8)
    T("T", (x2 + x3) / 2, y1 - 2.05, 0.8)
    (x1, y1), (x2, y2), (x3, y3) = pp[("JP1", "1")], pp[("JP1", "2")], pp[("JP1", "3")]
    T("D", (x1 + x2) / 2, y1 + 2.05, 0.8)
    T("T", (x2 + x3) / 2, y1 + 2.05, 0.8)
    T("BUZZER: 2 puentes en D o 2 en T", 47.9, 30.6, 0.8)
    T("D = directo a D5 (como hoy)", 47.9, 32.0, 0.8)
    T("T = con transistor Q1 (suena mas)", 47.9, 33.4, 0.8)

    # ---------------------------------------------------------------- llave
    x1, y1 = pp[("SW1", "1")]
    x3, y3 = pp[("SW1", "3")]
    x2, y2 = pp[("SW1", "2")]
    T("ON", x1 - 3.1, y1 + 3.1, 0.8)
    T("OFF", x3 + 2.7, y3 + 3.1, 0.8)
    T("SW1 LLAVE", x2, y2 + 3.1, 0.8)
    T("LLAVE", x2, y2 + 2.6, SP, layer=BOT)

    # ---------------------------------------------------------------- puntos de prueba
    for tp, dx, dy in (("TP1", 0, 1.9), ("TP3", 0, 1.9), ("TP2", 0, -1.9), ("TP4", -2.4, 0), ("TP5", 0, 1.9)):
        x, y = pp[(tp, "1")]
        T(D.COMPONENTS[tp][1], x + dx, y + dy, SP)
        T(D.COMPONENTS[tp][1], x + dx, y + dy, SP, layer=BOT)

    # ---------------------------------------------------------------- referencias abajo (lado de soldar)
    for q in ("Q1", "Q2"):
        (xe, ye) = pp[(q, "1")]
        for k, letter in enumerate("EBC"):
            T(letter, xe + 2.54 * k, ye + 2.5 if q == "Q2" else ye + 2.55, 0.8, layer=BOT)
        T(q, xe + 2.54, ye - 1.9 if q == "Q2" else ye - 1.6, SP, layer=BOT)
    for ref in ("D1", "C1", "BZ1"):
        (x1, y1), (x2, y2) = pp[(ref, "1")], pp[(ref, "2")]
        T(ref, (x1 + x2) / 2, (y1 + y2) / 2 + (0.0 if ref != "BZ1" else -0.0), SP, layer=BOT)
    (x1, y1), (x2, y2) = pp[("D2", "1")], pp[("D2", "2")]
    T("D2", x1, (y1 + y2) / 2, SP, layer=BOT, angle=90)
    for jp in ("JP1", "JP2"):
        x1, y1 = pp[(jp, "1")]
        T(jp, x1 - 2.95, y1 - (0.8 if jp == "JP1" else 0.0), 0.8, layer=BOT)

    # ---------------------------------------------------------------- titulo
    T("PastiYa PCB v1", 46.0, 23.2, 1.4)
    T("2026-11  70x50 mm", 46.0, 25.3, 0.8)
    T("PastiYa PCB v1 - lado de soldar", 45.5, 24.0, 1.0, layer=BOT)
    T("GND = plano de esta cara", 45.5, 26.0, 0.8, layer=BOT)
