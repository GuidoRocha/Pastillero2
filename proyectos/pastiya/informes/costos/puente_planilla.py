# -*- coding: utf-8 -*-
"""Puente error por error: del costo variable de la planilla (modelo-financiero.py) al costo real.

    python puente_planilla.py
"""
import copy
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import costos_pastiya as cp  # noqa: E402

PRICE = 80_000
PLANILLA = dict(MAT_RETAIL=39_934, MAT_VOL=32_117, LABOR_H=2.0, LABOR_RATE=6_000, PAY_FEE=0.0429 * 1.21,
                DELIVERY=3_000, WARRANTY=0.03)


def planilla_cv(u):
    mat = PLANILLA["MAT_VOL"] if u >= 10 else PLANILLA["MAT_RETAIL"]
    return (mat + PLANILLA["LABOR_H"] * PLANILLA["LABOR_RATE"] + PLANILLA["PAY_FEE"] * PRICE
            + PLANILLA["DELIVERY"] + PLANILLA["WARRANTY"] * PRICE)


def line(c, startswith):
    return sum(x for _, n, x, _ in c["lineas"] if n.startswith(startswith))


def puente(u):
    c = cp.costo(u, PRICE)
    hrs = c["horas"]
    rate = cp.v("rate")
    pasos = []
    if u >= 10:
        pasos.append(("Sacar el descuento 'por volumen' que no tiene detalle ni verificación (MAT_VOL)",
                      PLANILLA["MAT_RETAIL"] - PLANILLA["MAT_VOL"]))
    pasos += [
        ("D1 mini: $7.442 → $9.247,07 (precio verificado por el dueño)", 9_247.07 - 7_442),
        ("Resistencias: 4 → 5 (las que lleva el armado real)", 222 / 4),
        ("Carcasa: $8.200 sin cuenta → filamento + fallas + energía + amortización y mantenimiento de la impresora",
         line(c, "Carcasa") - 8_200),
        ("Consumibles extra, etiqueta con QR y embalaje de envío (no estaban)", 600 + 300 + 800),
        ("Envío de las compras (no estaba)", line(c, "Envío de las compras")),
        ("Merma de componentes (no estaba)", line(c, "Merma")),
        ("Amortización de herramientas (estaba solo en la inversión)", line(c, "Amortización de herramientas")),
        (f"Horas: 2,0 → {cp.fh(hrs)} h (a $6.000)", (hrs - 2.0) * 6_000),
        (f"Valor hora: $6.000 → {cp.m(rate)} (costo de contratar, no sueldo básico)", hrs * (rate - 6_000)),
        ("Envío al cliente: $3.000 → $6.500", cp.v("envio_cliente") - 3_000),
        ("Impuesto a los débitos y créditos (no estaba)", line(c, "Impuesto a los débitos")),
        ("Garantía: 3 % del precio → reposición real", line(c, "Garantía") - 0.03 * PRICE),
    ]
    base = planilla_cv(u)
    return base, pasos, c["variable"]


if __name__ == "__main__":
    for u in (1, 5, 20):
        base, pasos, real = puente(u)
        print(f"\n### Lote de {u} por mes: planilla {cp.m(base)} → real {cp.m(real)} ({(real / base - 1) * 100:+.0f} %)\n")
        print("| Error u omisión | Impacto en el costo por unidad |")
        print("|---|---:|")
        acc = base
        for n, x in pasos:
            acc += x
            print(f"| {n} | {('+' if x >= 0 else '')}{cp.m(x)} |")
        print(f"| **Suma** | **{cp.m(acc)}** (motor: {cp.m(real)}) |")

    # sensibilidad de la mano de obra
    print("\n### Sensibilidad (costo variable por unidad, $80.000)\n")
    print("| Caso | 1/mes | 5/mes | 20/mes |")
    print("|---|---:|---:|---:|")
    casos = [("Base ($ 8.000/h, horas de la tabla)", {}, None),
             ("Valor hora de la planilla ($ 6.000/h)", {}, 6_000),
             ("Medio Oficial UOM sin cargas ($ 5.447/h)", {}, 5_447)]
    for name, _, rate in casos:
        print(f"| {name} | " + " | ".join(cp.m(cp.costo(u, PRICE, None, rate)["variable"]) for u in (1, 5, 20)) + " |")
    cfg = cp.config_hoy()
    for k in cfg["hours"]:
        cfg["hours"][k] = {kk: vv * 0.75 for kk, vv in cfg["hours"][k].items()}
    cfg["lot_hours"] = {kk: vv * 0.75 for kk, vv in cfg["lot_hours"].items()}
    print("| Horas −25 % (armador con práctica) | " + " | ".join(cp.m(cp.costo(u, PRICE, cfg)["variable"]) for u in (1, 5, 20)) + " |")
    cfg2 = copy.deepcopy(cfg)
    print("| Horas −25 % y $ 6.000/h | " + " | ".join(cp.m(cp.costo(u, PRICE, cfg2, 6_000)["variable"]) for u in (1, 5, 20)) + " |")
    c = cp.config_hoy()
    for i in c["items"]:
        if i["fuente"] == cp.REL:
            i["precio"] *= 9_247.07 / 7_442
    print("| Si todo lo 'relevamiento 28/10' estuviera 24 % abajo, como la D1 mini | "
          + " | ".join(cp.m(cp.costo(u, PRICE, c)["variable"]) for u in (1, 5, 20)) + " |")
