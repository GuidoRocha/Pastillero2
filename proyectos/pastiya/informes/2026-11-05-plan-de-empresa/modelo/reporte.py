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

def sensibilidad(e="Base", mdl="hibrido"):
    casos = []
    def corre(nombre, cambios):
        backup = {k: copy.deepcopy(getattr(M, k)) for k in cambios}
        for k, v in cambios.items(): setattr(M, k, v)
        r = M.resumen(e, mdl)
        for k, v in backup.items(): setattr(M, k, v)
        casos.append((nombre, r["van_16"], r["recupero_meses"], r["caja_minima"], r["resultado_ano1"] + r["resultado_ano2"]))
    corre("Base", {})
    corre("Precio $99.000 en vez de $119.000", {"PRECIO_UNICO": 99000, "PRECIO_FUNDADOR": 89000})
    corre("Precio $129.000", {"PRECIO_UNICO": 129000})
    corre("Ventas −30 %", {"ESCENARIOS": {**M.ESCENARIOS, e: [round(u * 0.7) for u in M.ESCENARIOS[e]]}})
    corre("Plan WhatsApp a $6.900 en vez de $7.900", {"ABONO_WA": 6900})
    corre("WhatsApp con dos avisos por toma, como esta el codigo hoy", {"WA_POR_CLIENTE": 2 * M.TOMAS_POR_DIA * 30 * M.AVISO_WA + 300})
    corre("Todas las familias eligen WhatsApp", {"PARTE_WHATSAPP": 1.0})
    corre("Bajas del plan WhatsApp 6 % por mes", {"BAJA_MENSUAL": 0.06})
    corre("Vende un tercero al 10 %", {"COMISION_VENDEDOR": 0.10})
    b = copy.deepcopy(M.BOM_ACTUAL)
    b["D1 mini (ESP8266, CH340)"] = (9247, ""); b["LCD 16x2 con modulo I2C"] = (6930, ""); b["Buzzer activo 5 V"] = (3881, ""); b["Pulsadores 6x6 (3)"] = (882, "")
    corre("Todo en MercadoLibre (D1 $9.247, LCD $6.930, buzzer $3.881)", {"BOM_ACTUAL": b})
    v2 = copy.deepcopy(M.BOM_V2_CAMBIOS)
    v2["JST-XH: 7 conectores y cables crimpados en casa"] = (6861, "")
    corre("Placa propia con cables JST comprados armados", {"BOM_V2_CAMBIOS": v2})
    corre("La placa propia llega 6 meses tarde (mes 13)", {"MES_V2": 13})
    corre("Armado 50 % mas lento (pago por unidad +50 %)", {"PAGO_POR_UNIDAD": {"actual": 30000, "v2": 18000}})
    corre("Renovacion de Telegram 30 %", {"TASA_RENOVACION": 0.3})
    corre("ENACOM cuesta $250.000", {"ENACOM": 250000})
    corre("Servidor en Vultr ($19.000)", {"FIJOS": {**M.FIJOS, "Servidor en la nube": (19000, "")}})
    corre("Venta con sena del 50 % un mes antes", {"SENA": 0.5})
    corre("Garantia 10 % en vez de 5 %", {"GARANTIA_TASA": 0.10})
    corre("Devoluciones 5 % en vez de 2 %", {"DEVOLUCION_TASA": 0.05})
    corre("Siempre lotes de 5", {"LOTE_MINIMO": 5})
    b2 = copy.deepcopy(M.BOM_ACTUAL); b2["Impresion de la carcasa"] = (14000, "")
    v22 = copy.deepcopy(M.BOM_V2_CAMBIOS); v22["Impresion de la carcasa"] = (10000, "")
    corre("Impresion en un taller a $2.000 la hora", {"BOM_ACTUAL": b2, "BOM_V2_CAMBIOS": v22})
    corre("Cobro con link de Mercado Pago (5,19 %)", {"COBRO": 0.0519})
    corre("Venta por MercadoLibre: 17,5 % mas envio", {"COMISION_VENDEDOR": 0.175, "ENVIO_CLIENTE": 6500})
    return casos

if __name__ == "__main__":
    print("## Costo por unidad")
    for v in ("actual", "v2"):
        for lote in (5, 10, 20):
            cv = M.costo_variable(v, lote, M.PRECIO_UNICO)
            print(v, lote, {k: pesos(x) for k, x in cv.items()})
    print("\n## Materiales (actual)")
    for k, (p, f) in M.bom("actual").items(): print(f"| {k} | {pesos(p)} | {f} |")
    print("\n## Inversion")
    inv, items, _, _ = M.simular("Base", "unico")
    for k, v in items.items(): print(f"| {k} | {pesos(v)} |")
    print("total", pesos(inv))
    for e in M.ESCENARIOS:
        for mdl in ("hibrido", "unico", "abono"):
            inv, out, flujo = anual(e, mdl)
            r = M.resumen(e, mdl)
            tm = r['tir_mensual'] if r['tir_mensual'] is not None else float('nan'); ta = r['tirm_anual'] if r['tirm_anual'] is not None else float('nan')
            print(f"\n## {e} {mdl}: VAN16 {pesos(r['van_16'])} TIRm {tm:.3f} TIRM {ta:.2f} rec {r['recupero_meses']} cajamin {pesos(r['caja_minima'])}")
            for o in out: print({k: (pesos(v) if k not in ('ano', 'unidades', 'activos_fin') else round(v)) for k, v in o.items()})
            for s in M.socios(e, mdl): print('  socios', {k: (pesos(v) if k not in ('ano', 'unidades') else v) for k, v in s.items()})
    print("\n## Sensibilidad (Base, hibrido)")
    for c in sensibilidad("Base", "hibrido"): print(f"| {c[0]} | {pesos(c[1])} | {c[2] and round(c[2],1)} | {pesos(c[3])} | {pesos(c[4])} |")
    print("\n## Valor de las familias con plan WhatsApp al mes 24 (no entra en el VAN)")
    for e in M.ESCENARIOS:
        inv, items, flujo, filas = M.simular(e, "hibrido")
        act = filas[-1]["activos_wa"]
        r = (1 + M.TASA_REAL_ANUAL) ** (1/12) - 1
        neto_mes = M.ABONO_WA * (1 - M.COBRO - M.DEB_CRED) - M.IA_POR_CLIENTE - M.WA_POR_CLIENTE
        va = sum(neto_mes * (1 - M.BAJA_MENSUAL) ** t / (1 + r) ** t for t in range(1, 37))
        print(e, round(act), pesos(act * va), "descontado al mes 0:", pesos(act * va / (1 + r) ** 24))
    print("\n## Caja acumulada (hibrido)")
    for e in M.ESCENARIOS:
        print(e, [round(x) for x in caja(M.simular(e, "hibrido")[2])])
