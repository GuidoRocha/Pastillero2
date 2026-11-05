"""Costo de la electrónica por pastillero (ARS con IVA), comprando en Argentina o importando.

Todos los precios salen de fragmentos de buscador del 05/11/2026 (SIN VERIFICAR) salvo la D1 mini de
Duaitek en MercadoLibre, que vio el dueño el 03/11/2026. Las estimaciones propias están marcadas EST.
"""
import math

USD = 1560  # dólar oficial BNA, El Economista 02/11/2026 (fragmento)
LOTS = (1, 5, 20, 100)


def packs(n_needed, pack, price):
    """Costo de comprar lo necesario en packs enteros."""
    return math.ceil(n_needed / pack) * price


def per_unit(total, n):
    return total / n


# ---------- precios locales (por pieza o por pack) ----------
def d1(n):  # Candy-HO $7.442; 11-20 -8 %; 31-70 -15 %; TodoMicro $7.743 / 10+ $7.565 / 100+ $7.031
    return {1: 7442, 5: 7442, 20: 6846.64, 100: 6325.70}[n]


def lcd(n):  # TodoMicro $4.784,13; 10+ $4.674,15; 30+ $4.564,17; 100+ $4.344,21
    return {1: 4784.13, 5: 4784.13, 20: 4674.15, 100: 4344.21}[n]


def buzzer(n):  # SBT-1205 pack x5 a $6.999 (captura más baja; otras $8.819 y $15.599)
    return per_unit(packs(n, 5, 6999), n)


def led(n):  # relev. 28/10 $304 (PatagoniaTec); 20 y 100: EST
    return {1: 304, 5: 304, 20: 200, 100: 150}[n]


def q2222(n, q=1):  # Candy-HO $185 la unidad (captura); pack x10 $585
    if n * q < 3:
        return 185 * q
    return per_unit(packs(n * q, 10, 585), n)


def res_pack_price(npacks):  # Candy-HO pack x10 $390; 11-20 -8 %; 31-70 -15 %
    if npacks >= 31:
        return 390 * 0.85
    if npacks >= 11:
        return 390 * 0.92
    return 390


def resistors(n, values):
    """values: lista de cantidades por pastillero para cada valor distinto."""
    np_ = sum(math.ceil(n * v / 10) for v in values)
    return np_ * res_pack_price(np_) / n


def buttons(n):  # Candy-HO pack x10 $1.565; 11-20 packs $1.439,80
    np_ = math.ceil(3 * n / 10)
    price = 1439.80 if np_ >= 11 else 1565
    return np_ * price / n


def perfboard(n):  # Candy-HO $2.630; 11-20 -8 %; 31-70 -15 %
    return {1: 2630, 5: 2630, 20: 2630 * 0.92, 100: 2630 * 0.85}[n]


def holder_switch(n):  # relev. 28/10 $2.990; pack x10 $29.900 (sin descuento)
    return 2990


def holder_plain(n):  # MLA-726586889 $2.650 (fragmento)
    return 2650


CONSUMABLES_NOW = 1533  # relev. 28/10 (cables, termo, estaño, tornillos)
CONSUMABLES_V2 = 900    # supuesto del informe del 03/11


def batteries(n):  # 3 pilas: blister x4 Disco $10.999 -> $2.750; blister x14 / caja x40 ~$1.200-1.225
    return 3 * {1: 2750, 5: 1200, 20: 1225, 100: 1225}[n]


def shell(n, grams=230, kg_price=18000, waste=0.10):  # Printalot Plast.Ar $18.000
    return grams / 1000 * kg_price * (1 + waste)


BOX = 749  # relev. 28/10


def now_local(n):
    items = {
        "D1 mini": d1(n), "LCD 16x2 I2C": lcd(n), "Buzzer activo 12 mm": buzzer(n), "LED RGB": led(n),
        "2N2222A": q2222(n), "5 resistencias": resistors(n, [2, 1, 1, 1]), "3 pulsadores": buttons(n),
        "Placa perforada": perfboard(n), "Portapilas con llave": holder_switch(n), "Cables y consumibles": CONSUMABLES_NOW,
    }
    return items


# ---------- versión 2 (placa propia) ----------
def jlcpcb_board(n):
    """Placa importada de JLCPCB. Pedido 5 / 30 / 100 (EST, como el informe del 03/11).
    USD placa + envío + gestión, + IVA 21 %. 20 pastilleros: se piden 30 y se prorratea por placa."""
    q = 5 if n <= 5 else (30 if n <= 30 else 100)
    board = {5: 2, 30: 9, 100: 25}[q]
    ship = {5: 20, 30: 25, 100: 35}[q]
    gest = 10
    return (board + ship + gest) * 1.21 * USD / q


def jst_local(n):
    """Headers B2B-XH-A $350 (Electrocomponentes) x5 + B3B y B4B (EST $400 y $450)
    + cables: 2 p $349 (lote 10 a $3.490) x5, 3 p $1.016 (par a $2.032), 4 p EST $1.500."""
    headers = 5 * 350 + 400 + 450
    cables = 5 * 349 + 1016 + 1500
    return headers + cables


def v2_local(n):
    items = {
        "D1 mini": d1(n), "LCD 16x2 I2C": lcd(n), "Buzzer activo 12 mm": buzzer(n), "LED RGB": led(n),
        "2 transistores 2N2222A (o BC337)": q2222(n, 2), "7 resistencias": resistors(n, [2, 2, 1, 1, 1]),
        "3 pulsadores": buttons(n), "Portapilas sin llave": holder_plain(n),
        "1N5819 (EST $150)": 150, "1N4148 (EST $100)": 100, "470 uF (Electrocomponentes $166)": 166,
        "Llave SS12D00 (pack x5 $2.760)": per_unit(packs(n, 5, 2760), n),
        "JST-XH con cables armados": jst_local(n),
        "Tira hembra 1x40 (Candy-HO $1.640, 1 cada 2)": per_unit(packs(n, 2, 1640), n),
        "Tira macho + 2 jumpers (EST)": 300, "4 tornillos M3 + separadores (EST)": 500,
        "Placa JLCPCB puesta": jlcpcb_board(n), "Cables y consumibles": CONSUMABLES_V2,
    }
    return items


# ---------- importando (AliExpress / LCSC), en USD FOB por pastillero ----------
ALI_NOW = {  # fragmentos de buscador (SIN VERIFICAR)
    "D1 mini": 2.00, "LCD 16x2 I2C": 1.80, "Buzzer": 0.12, "LED RGB": 0.05, "2N2222A": 0.01,
    "5 resistencias": 0.01, "3 pulsadores": 0.18, "Placa perforada": 0.11, "Portapilas con llave": 0.90,
}
ALI_V2_EXTRA = {  # LCSC / AliExpress, EST con los precios del buscador
    "segundo transistor": 0.01, "2 resistencias más": 0.01, "1N5819": 0.03, "1N4148": 0.02, "470 uF": 0.05,
    "SS12D00": 0.05, "JST-XH: 7 headers + 7 cables precrimpados (EST)": 1.50, "tiras y jumpers": 0.10,
    "Placa 70x50 (JLCPCB 100 u: US$ 25)": 0.25,
}


def import_cost(fob_unit_usd, n, local_extra_ars):
    """Devuelve (ARS por pastillero, canal)."""
    fob = fob_unit_usd * n
    if n <= 5:
        # pequeños envíos: 2 envíos (máx. 3 iguales por envío), dentro de la franquicia USD 400 FOB.
        freight = 3 * 2
        cif = fob + freight
        cost = cif * 1.21 + 20 * 2  # IVA 21 % + gestión del courier ~USD 20 por envío (EST)
        canal = "courier pequeños envíos (2 envíos, franquicia)"
    elif n <= 20:
        # courier comercial: sin franquicia; derechos EST 10 %, TE 3 %, IVA 21 %, gestión USD 50
        freight = 30
        cif = fob + freight
        die = 0.10 * cif
        te = min(0.03 * cif, 180)
        cost = cif + die + te + 0.21 * (cif + die + te) + 50
        canal = "courier comercial (sin franquicia)"
    else:
        # régimen general con despachante: flete aéreo EST USD 80, despachante y gastos EST USD 250
        freight = 80
        cif = fob + freight
        die = 0.10 * cif
        te = min(0.03 * cif, 180)
        cost = cif + die + te + 0.21 * (cif + die + te) + 250
        canal = "régimen general con despachante"
    return cost * USD / n + local_extra_ars, canal


def main():
    print("ARMADO ACTUAL, comprando en Argentina (ARS por pastillero)")
    for n in LOTS:
        it = now_local(n)
        tot = sum(it.values())
        print(f"  lote {n:>3}: electrónica ${tot:,.0f}  + pilas ${batteries(n):,.0f} + carcasa ${shell(n):,.0f} + caja ${BOX}"
              f"  = ${tot + batteries(n) + shell(n) + BOX:,.0f}")
        if n == 5:
            for k, v in it.items():
                print(f"      {k:<28} ${v:,.0f}")
    print("\nVERSIÓN 2, comprando en Argentina + placa de JLCPCB (ARS por pastillero)")
    for n in LOTS:
        it = v2_local(n)
        tot = sum(it.values())
        print(f"  lote {n:>3}: electrónica ${tot:,.0f}")
        if n in (5, 100):
            for k, v in it.items():
                print(f"      {k:<45} ${v:,.0f}")
    print("\nIMPORTANDO (ARS por pastillero; percepción del 30 % aparte, se recupera)")
    fob_now = sum(ALI_NOW.values())
    fob_v2 = fob_now - ALI_NOW["Placa perforada"] - ALI_NOW["Portapilas con llave"] + 0.70 + sum(ALI_V2_EXTRA.values())
    print(f"  FOB armado actual US$ {fob_now:.2f}; FOB v2 US$ {fob_v2:.2f}")
    for n in (5, 20, 100):
        a, canal = import_cost(fob_now, n, CONSUMABLES_NOW)
        b, _ = import_cost(fob_v2, n, CONSUMABLES_V2 + 500)  # v2: tornillos locales
        loc_a = sum(now_local(n).values())
        loc_b = sum(v2_local(n).values())
        print(f"  lote {n:>3} [{canal}]: actual AR ${loc_a:,.0f} vs importado ${a:,.0f}  |  v2 AR ${loc_b:,.0f} vs importado ${b:,.0f}"
              f"  | percepción 30 % sobre FOB+flete ~${0.30 * fob_now * USD:,.0f}/u")
    # alternativas
    print("\nALTERNATIVAS (diferencia por pastillero, lote 5)")
    print(f"  pilas: blister x4 ${batteries(1):,.0f} vs caja x40 ${batteries(20):,.0f}")
    print(f"  carcasa 230 g Printalot ${shell(5):,.0f}; 160 g ${shell(5, 160):,.0f}; 230 g Hellbot ${shell(5, 230, 13990):,.0f}")
    print(f"  D1 mini ML Duaitek $9.247 vs Candy-HO $7.442 vs TodoMicro $7.743")


if __name__ == "__main__":
    main()


def extra():
    print("\nEXTRA")
    # v2 con JST crimpado propio: kit Candy-HO 230 piezas $1.874 rinde 2 pastilleros (10 juegos de 2 pines / 5) + cable EST $200
    for n in LOTS:
        it = v2_local(n)
        it["JST-XH con cables armados"] = per_unit(packs(n, 2, 1874), n) + 200
        print(f"  v2 con JST crimpado propio, lote {n:>3}: ${sum(it.values()):,.0f}")
    # lote 5 importando, con gestión de USD 5 (postal) a USD 20 (courier) por envío
    fob_now = sum(ALI_NOW.values())
    for g in (5, 20):
        cif = fob_now * 5 + 6
        cost = cif * 1.21 + g * 2
        print(f"  lote 5 importado, gestión USD {g}/envío: ${cost * USD / 5 + CONSUMABLES_NOW:,.0f}")
    # todo por MercadoLibre (D1 y LCD de Duaitek en ML) contra tiendas
    n = 5
    it = now_local(n)
    ml = dict(it, **{"D1 mini": 9247.07, "LCD 16x2 I2C": 6930})
    print(f"  lote 5 con D1 y LCD por ML Duaitek: ${sum(ml.values()):,.0f} (tiendas: ${sum(it.values()):,.0f})")
    # hoy con alternativas baratas (lote 5): pilas caja, carcasa 160 g Hellbot
    print(f"  completo lote 5 con carcasa 160 g Hellbot: ${sum(it.values()) + batteries(20) + shell(5,160,13990) + BOX:,.0f}")


extra()
