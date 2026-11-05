"""Genera las tablas del plan a partir de modelo_plan.py."""
import sys, json, copy, importlib
sys.path.insert(0, __import__('os').path.dirname(__import__('os').path.abspath(__file__)))
import modelo_plan as M

def pesos(x):
    s = f"{abs(round(x)):,}".replace(",", ".")
    return ("−$" if x < 0 else "$") + s

def anual(e, mdl):
    inv, items, flujo, filas = M.simular(e, mdl)
    out = []
    for a, (i0, i1) in enumerate(((0, 12), (12, 24)), start=1):
        fs = filas[i0:i1]
        out.append({"ano": a, "unidades": sum(f["ventas"] for f in fs) + (M.CONVERSION_PILOTO if a == 1 else 0),
                    "ingresos": sum(f["ingreso"] for f in fs), "variables": sum(f["costo_variable"] for f in fs),
                    "fijos": sum(f["fijos"] for f in fs), "resultado": sum(f["neto"] for f in fs),
                    "activos_fin": fs[-1]["activos"]})
    return inv, out, flujo

def caja(flujo):
    acc, out = 0, []
    for f in flujo:
        acc += f; out.append(acc)
    return out

def sensibilidad(e="Base", mdl="unico"):
    casos = []
    def corre(nombre, cambios):
        backup = {k: copy.deepcopy(getattr(M, k)) for k in cambios}
        for k, v in cambios.items(): setattr(M, k, v)
        r = M.resumen(e, mdl)
        for k, v in backup.items(): setattr(M, k, v)
        casos.append((nombre, r["van_16"], r["recupero_meses"], r["caja_minima"]))
    corre("Base", {})
    corre("Precio −10 % ($89.100)", {"PRECIO_UNICO": 89100, "EQUIPO_ABONO": 53100})
    corre("Precio +10 % ($108.900)", {"PRECIO_UNICO": 108900, "EQUIPO_ABONO": 64900})
    corre("Ventas −30 %", {"ESCENARIOS": {**M.ESCENARIOS, e: [round(u * 0.7) for u in M.ESCENARIOS[e]]}})
    b = copy.deepcopy(M.BOM_ACTUAL)
    b["D1 mini (ESP8266, CH340)"] = (9247, ""); b["LCD 16x2 con modulo I2C"] = (6930, ""); b["Buzzer activo 5 V"] = (3881, ""); b["Pulsadores 6x6 (3)"] = (882, "")
    corre("Todo en MercadoLibre (D1 $9.247, LCD $6.930, buzzer $3.881)", {"BOM_ACTUAL": b})
    v2 = copy.deepcopy(M.BOM_V2_CAMBIOS)
    v2["JST-XH: 7 conectores y cables crimpados en casa"] = (6861, "")
    corre("Placa propia con cables JST comprados armados", {"BOM_V2_CAMBIOS": v2})
    corre("La placa propia llega 6 meses tarde (mes 13)", {"MES_V2": 13})
    corre("Armado 50 % más lento (pago por unidad +50 %)", {"PAGO_POR_UNIDAD": {"actual": 30000, "v2": 18000}})
    corre("Comisión del vendedor 15 %", {"COMISION_VENDEDOR": 0.15})
    corre("WhatsApp con un aviso por toma", {"WA_POR_CLIENTE": 3700})
    corre("Renovación del servicio 30 %", {"TASA_RENOVACION": 0.3})
    corre("ENACOM cuesta $250.000", {"ENACOM": 250000})
    corre("Servidor en Vultr ($19.000)", {"FIJOS": {**M.FIJOS, "Servidor en la nube": (19000, "")}})
    corre("Venta con seña del 50 % un mes antes", {"SENA": 0.5})
    corre("Cobro con link de Mercado Pago (5,19 %)", {"COBRO": 0.0519})
    return casos

if __name__ == "__main__":
    print("## Costo por unidad")
    for v in ("actual", "v2"):
        for lote in (5, 20):
            cv = M.costo_variable(v, lote, M.PRECIO_UNICO)
            print(v, lote, {k: pesos(x) for k, x in cv.items()})
    print("\n## Materiales (actual)")
    for k, (p, f) in M.bom("actual").items(): print(f"| {k} | {pesos(p)} | {f} |")
    print("\n## Inversion")
    inv, items, _, _ = M.simular("Base", "unico")
    for k, v in items.items(): print(f"| {k} | {pesos(v)} |")
    print("total", pesos(inv))
    for e in M.ESCENARIOS:
        for mdl in ("unico", "abono"):
            inv, out, flujo = anual(e, mdl)
            r = M.resumen(e, mdl)
            print(f"\n## {e} {mdl}: VAN16 {pesos(r['van_16'])} TIRm {r['tir_mensual']:.3f} TIRM {r['tirm_anual']:.2f} rec {r['recupero_meses']} cajamin {pesos(r['caja_minima'])}")
            for o in out: print({k: (pesos(v) if k not in ('ano', 'unidades', 'activos_fin') else round(v)) for k, v in o.items()})
            for s in M.socios(e, mdl): print('  socios', {k: (pesos(v) if k not in ('ano', 'unidades') else v) for k, v in s.items()})
    print("\n## Sensibilidad (Base, pago unico)")
    for c in sensibilidad("Base", "unico"): print(f"| {c[0]} | {pesos(c[1])} | {c[2] and round(c[2],1)} | {pesos(c[3])} |")
    print("\n## Sensibilidad (Base, abono)")
    for c in sensibilidad("Base", "abono"): print(f"| {c[0]} | {pesos(c[1])} | {c[2] and round(c[2],1)} | {pesos(c[3])} |")
    print("\n## Valor de la cartera de abonos al mes 24 (no entra en el VAN)")
    for e in M.ESCENARIOS:
        inv, items, flujo, filas = M.simular(e, "abono")
        act = filas[-1]["activos"]
        r = (1 + M.TASA_REAL_ANUAL) ** (1/12) - 1
        neto_mes = M.ABONO * (1 - M.COBRO - M.DEB_CRED) - M.IA_POR_CLIENTE - M.PARTE_WHATSAPP * M.WA_POR_CLIENTE
        va = sum(neto_mes * (1 - M.BAJA_MENSUAL) ** t / (1 + r) ** t for t in range(1, 37))
        print(e, round(act), pesos(act * va), "descontado al mes 0:", pesos(act * va / (1 + r) ** 24))
    print("\n## Caja acumulada")
    for e in M.ESCENARIOS:
        print(e, [round(x) for x in caja(M.simular(e, "unico")[2])])
