# -*- coding: utf-8 -*-
"""VAN al 40 % del escenario base con supuestos de mano de obra más optimistas. python sensibilidad_van.py"""
import copy, io, os, runpy, sys, contextlib
here = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, here)
sys.argv = ["modelo-corregido.py", os.path.join(here, "salida-corregida")]
with contextlib.redirect_stdout(io.StringIO()):
    ns = runpy.run_path(os.path.join(here, "modelo-corregido.py"))
cp = ns["cp"]
def menos25(cfg):
    cfg = copy.deepcopy(cfg)
    for k in cfg["hours"]:
        cfg["hours"][k] = {a: b * 0.75 for a, b in cfg["hours"][k].items()}
    cfg["lot_hours"] = {a: b * 0.75 for a, b in cfg["lot_hours"].items()}
    return cfg
casos = [("Armado de hoy, $ 8.000/h", cp.config_hoy(), None),
         ("Armado de hoy, $ 6.000/h", cp.config_hoy(), 6000),
         ("Armado de hoy, horas −25 % y $ 6.000/h", menos25(cp.config_hoy()), 6000),
         ("Solución 1 + transferencia + envío a cargo del cliente, $ 6.000/h", dict(cp.sol_comprado_mejor(), cobro=0.0, envio_cliente=0), 6000),
         ("Solución 2 + transferencia + envío a cargo del cliente, $ 6.000/h", dict(cp.sol_pcb(), cobro=0.0, envio_cliente=0), 6000)]
print("| Caso (escenario base) | VAN 40 % a $ 80.000 | PE a $ 80.000 | VAN 40 % a $ 99.000 | PE a $ 99.000 |")
print("|---|---:|---:|---:|---:|")
for name, cfg, rate in casos:
    out = []
    for price in (80_000, 99_000):
        fl, _, _ = ns["own_model_corr"](ns["SCEN"]["Base"], price=price, cfg=cfg, rate=rate)
        pe = ns["pe_corr"](price, cfg, rate)
        out += [cp.m(ns["npv"](ns["monthly"](0.40), fl)), "no hay" if pe is None else cp.fh(pe)]
    print(f"| {name} | " + " | ".join(out) + " |")
