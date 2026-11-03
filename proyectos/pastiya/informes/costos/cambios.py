# -*- coding: utf-8 -*-
"""Sección C: ahorro por unidad de cada cambio, calculado con el mismo motor (costo variable, $80.000).

    python cambios.py
"""
import copy
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import costos_pastiya as cp  # noqa: E402

PRICE = 80_000
LOTES = (1, 5, 20)


def cv(cfg, u, price=PRICE):
    return cp.costo(u, price, cfg)["variable"]


def ahorro(base_fn, new_fn):
    return {u: cv(base_fn(), u) - cv(new_fn(), u) for u in LOTES}


def hoy():
    return cp.config_hoy()


def un_vendedor():
    c = hoy()
    for i in c["items"]:
        if i["pedido"] == "tienda":
            i["pedido"] = "ml_duaitek"
    c["pedidos_tienda"] = 0
    return c


def carcasa_opt():
    c = hoy()
    c["case_g"], c["print_h"] = 160, 8.5
    return c


def volumen():
    c = hoy()
    c["vol_delta"] = 39_934 - 32_117
    return c


def transferencia():
    return dict(hoy(), cobro=0.0)


def envio_cliente():
    return dict(hoy(), envio_cliente=0)


def pcb_sobre_s1():
    return cp.sol_pcb()


def portapilas_sin_llave(precio_simple):
    c = hoy()
    for i in c["items"]:
        if i["key"] == "porta":
            i["precio"] = precio_simple
    c["items"].append(cp.item("diodo", "Diodo Schottky 1N5819", 300, cp.SUP, "electronica", "tienda", "1", "—", ""))
    c = cp.set_hours(c, sold={1: 2.6, 5: 2.1, 20: 1.7})
    return c


def buzzer_pack(p):
    c = hoy()
    for i in c["items"]:
        if i["key"] == "buzzer":
            i["precio"] = p
    return c


def botones_pack(p3):
    c = hoy()
    for i in c["items"]:
        if i["key"] == "btn":
            i["precio"] = p3
    return c


def fila(nombre, d):
    return f"| {nombre} | " + " | ".join(cp.m(d[u]) for u in LOTES) + " |"


if __name__ == "__main__":
    print("| Cambio (contra el armado de hoy, mismo lote) | 1/mes | 5/mes | 20/mes |")
    print("|---|---:|---:|---:|")
    print(fila("Fabricar en lotes de 5 en vez de 1 (efecto lote, contra 1/mes)",
               {u: cv(hoy(), 1) - cv(hoy(), u) for u in LOTES}))
    print(fila("Placa propia + compra mejor + carcasa optimizada (solución 2)", ahorro(hoy, cp.sol_pcb)))
    print(fila("   de eso, solo la placa propia (sobre la solución 1)", ahorro(cp.sol_comprado_mejor, cp.sol_pcb)))
    print(fila("Envío al cliente a cargo del cliente (o retiro)", ahorro(hoy, envio_cliente)))
    print(fila("Descuento por volumen del relevamiento 28/10 (desde 10/mes, SIN VERIFICAR, sin detalle)", ahorro(hoy, volumen)))
    print(fila("Cobro por transferencia en vez de link a 10 días", ahorro(hoy, transferencia)))
    print(fila("Un solo vendedor para todo (un envío menos)", ahorro(hoy, un_vendedor)))
    print(fila("Carcasa optimizada 230 → 160 g, 12 → 8,5 h (inferencia)", ahorro(hoy, carcasa_opt)))
    print(fila("Pastillero comercial + módulo (sol. 3 contra sol. 1)", ahorro(cp.sol_comprado_mejor, cp.sol_pastillero_comercial)))
    print(fila("ESP32-C3 ensamblada (sol. 6 contra sol. 1)", ahorro(cp.sol_comprado_mejor, cp.sol_esp32c3)))
    for p in (800, 1_200):
        print(fila(f"Buzzer en pack a {cp.m(p)} c/u (fragmentos: packs de 5-10 a $4.000-6.000, SIN VERIFICAR)", ahorro(hoy, lambda p=p: buzzer_pack(p))))
    for p in (290, 380):
        print(fila(f"3 botones de un pack x10 a {cp.m(p)} (fragmentos Candy-HO $956-1.260 x10, SIN VERIFICAR)", ahorro(hoy, lambda p=p: botones_pack(p))))
    for p in (1_000, 1_890, 2_500):
        print(fila(f"Portapilas sin llave a {cp.m(p)} + diodo Schottky + 0,1 h de soldadura", ahorro(hoy, lambda p=p: portapilas_sin_llave(p))))

    # punto de equilibrio de la placa propia: ¿hasta cuánto puede costar puesta en casa cada placa?
    print("\nPrecio máximo puesto por placa para que la placa propia no salga más cara (sobre la solución 1):")
    for u in LOTES:
        s1 = cv(cp.sol_comprado_mejor(), u)
        c = cp.sol_pcb()
        c["import_fn"] = lambda uu: [("placa", 0.0, "")]
        s2_sin_placa = cv(c, u)
        print(f"  lote {u}: hasta {cp.m(s1 - s2_sin_placa)} por placa (hoy la placa perforada cuesta $ 2.844)")
    # break-even del pastillero comercial
    for u in LOTES:
        s1 = cv(cp.sol_comprado_mejor(), u)
        c = cp.sol_pastillero_comercial()
        for i in c["items"]:
            if i["key"] == "pastillero":
                i["precio"] = 0
        print(f"  pastillero comercial, lote {u}: conviene si cuesta menos de {cp.m(s1 - cv(c, u))}")
