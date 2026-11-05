"""PastiYa: modelo financiero del plan de empresa (05/11/2026).

Todo en pesos constantes de noviembre de 2026. Tasa de descuento REAL.
Cada supuesto tiene su fuente o la marca SUPUESTO / A VERIFICAR.
Uso: python modelo_plan.py  -> imprime tablas en markdown.
"""
import json, sys

# ---------------------------------------------------------------- 1. materiales
# (precio por unidad, fuente)
BOM_ACTUAL = {
    # precios por unidad en lotes de 5, de la lista de compras del 05/11 (compras/lista-de-compras.csv)
    "D1 mini (ESP8266, CH340)":            (7442, "Candy-HO $7.442 y TodoMicro $7.743 (CORROBORADO); peor caso VERIFICADO: $9.247 Duaitek en ML, 03/11"),
    "LCD 16x2 con modulo I2C":             (4784, "TodoMicro $4.784 (SIN VERIFICAR); Duaitek ML $6.930"),
    "Buzzer activo 5 V":                   (1400, "SBT-1205 pack x5 en ML $6.999 (SIN VERIFICAR)"),
    "LED RGB 5 mm":                        (304,  "PatagoniaTec (SIN VERIFICAR)"),
    "Transistor 2N2222A":                  (117,  "Candy-HO pack x10 $585 (SIN VERIFICAR)"),
    "Resistencias (5)":                    (312,  "Candy-HO packs x10 (SIN VERIFICAR)"),
    "Pulsadores 6x6 (3)":                  (626,  "Candy-HO x10 $1.565 (SIN VERIFICAR)"),
    "Placa perforada 5x7":                 (2630, "Candy-HO $2.630 y Proto Ptec $2.800 (CORROBORADO)"),
    "Portapilas 3xAA con interruptor":     (2990, "relevamiento 28/10; ML $2.550-2.800 (SIN VERIFICAR)"),
    "Pilas AA (3)":                        (3600, "Duracell x4 en Disco y Exty (CORROBORADO); pack grande en ML"),
    "Carcasa: PLA 230 g + 10 % de fallas": (4554, "PLA $18.000/kg Printalot (SIN VERIFICAR); impresa en la escuela o un taller"),
    "Cables, termocontraible, estano, tornillos": (1533, "relevamiento 28/10"),
    "Caja, guia impresa y etiqueta QR":    (1049, "imprenta $749 (relevamiento 28/10) + etiqueta $300"),
}
# version 2: placa de circuito propia (pcb-v1). La carcasa se redisena igual para atornillar la placa,
# asi que se aprovecha para bajarla a 160 g.
BOM_V2_CAMBIOS = {
    "Placa perforada 5x7":                 (0, "sale"),
    "Transistor 2N2222A":                  (0, "sale (va en la linea de la placa)"),
    "Resistencias (5)":                    (0, "sale (va en la linea de la placa)"),
    "Portapilas 3xAA con interruptor":     (2650, "portapilas sin llave, ML $2.650 (SIN VERIFICAR); la llave va en la placa"),
    "Cables, termocontraible, estano, tornillos": (900, "casi todo el cableado lo reemplaza la placa"),
    "Placa de circuito propia (JLCPCB, pedido de 30)": (2768, "US$ 9 las 30 + DHL ~US$ 27 + IVA, /30 (estimado; cotizar con el zip)"),
    "Componentes de la placa: 2 transistores, 7 resistencias, 1N5819, 1N4148, 470 uF, llave": (1475, "Candy-HO, Electrocomponentes y ML (SIN VERIFICAR)"),
    "JST-XH: 7 conectores y cables crimpados en casa": (1137, "kit Candy-HO de 230 piezas (SIN VERIFICAR); armados salen $6.861"),
    "Zocalo hembra, tira macho, jumpers y 4 tornillos M3": (1784, "Candy-HO y kits M3 (SIN VERIFICAR)"),
    "Carcasa: PLA 230 g + 10 % de fallas": (0, "sale: la reemplaza la de 160 g"),
    "Carcasa optimizada: PLA 160 g + 10 % de fallas": (2462, "PLA Hellbot $13.990/kg (SIN VERIFICAR)"),
}
NO_ELECTRONICA = ("Carcasa: PLA 230 g + 10 % de fallas", "Carcasa optimizada: PLA 160 g + 10 % de fallas",
                  "Caja, guia impresa y etiqueta QR", "Pilas AA (3)")
# packs mas grandes: la electronica baja ~3 % en lotes de 10 y ~6 % en lotes de 20 (lista de compras: 22.138 -> 20.786)
FACTOR_LOTE = {5: 1.0, 10: 0.97, 20: 0.94}
MERMA = 0.05            # 5 % de la electronica se rompe o falla (SUPUESTO; el LED rojo ya vino muerto)
ENVIO_COMPRA = 6500     # un envio pago por lote (tienda chica); MercadoLibre suele ser gratis en compras grandes

def bom(version):
    b = dict(BOM_ACTUAL)
    if version == "v2":
        for k, v in BOM_V2_CAMBIOS.items():
            if v[0] == 0:
                b.pop(k, None)
            else:
                b[k] = v
    return b

def materiales_por_unidad(version, lote):
    b = bom(version)
    f = FACTOR_LOTE.get(lote, 1.0)
    electronica = sum(v[0] for k, v in b.items() if k not in NO_ELECTRONICA) * f
    resto = sum(v[0] for k, v in b.items() if k in NO_ELECTRONICA)
    total = electronica + resto
    merma = electronica * MERMA
    envio = ENVIO_COMPRA / lote
    return total, merma, envio

# ---------------------------------------------------------------- 2. mano de obra directa
# horas por unidad (armado + montaje + firmware y prueba + embalaje)
HORAS = {"actual": 2.5, "v2": 1.5}      # estandar con practica: soldar, montar, cargar firmware, probar y embalar
                                        # (analisis del 28/10: 2,0 h; informe del 03/11: 5,3 h con retrabajos de prototipo)
VALOR_HORA = 8000                       # oficial UOM rama 17 $6.445/h (nov 2026, sin verificar) x 1,25 por facturar como monotributista
PAGO_POR_UNIDAD = {"actual": 20000, "v2": 12000}   # pago por unidad aprobada = horas x valor hora, redondeado

# ---------------------------------------------------------------- 3. costos por venta
COBRO = 0.01            # transferencia o QR (0-0,8 % + IVA); link de Mercado Pago a 10 dias seria 5,19 %
DEB_CRED = 0.006        # impuesto a los debitos y creditos sobre lo cobrado (puede no aplicar en billetera)
COMISION_VENDEDOR = 0.10   # pago unico: 10 % de lo cobrado (vendedor tercero; el socio vendedor cobra 5 % en la etapa 1)
COMISION_ALTA_ABONO = 6000 # abono: $6.000 por alta + 10 % del abono durante los primeros 12 meses de cada cliente
COMISION_RESIDUAL = 0.10
GARANTIA_TASA = 0.05    # 5 de cada 100 vuelven en el ano (SUPUESTO)
ENVIO_CLIENTE = 0       # a cargo del cliente o retiro en mano

# ---------------------------------------------------------------- 4. servicio por cliente y por mes
IA_POR_CLIENTE = 50         # Gemini 3.5 Flash-Lite + Groq Whisper: USD 0,014-0,028 por familia por mes ($27-53 con IVA). CORROBORADO 05/11
WA_POR_CLIENTE = 700        # WhatsApp solo avisos de problemas: 4-13 utility/mes a USD 0,026 = $210-640 con IVA, + algo de respuestas. CORROBORADO 05/11
PARTE_WHATSAPP = 0.5        # mitad de las familias elige WhatsApp (SUPUESTO)

# ---------------------------------------------------------------- 5. costos fijos por mes
MONO_CATS = [  # (tope anual, cuota total venta en Provincia) vigentes 01/08/2026-31/01/2027, CORROBORADO 05/11
    ("A", 12009410, 59537), ("B", 17595183, 72654), ("C", 24670494, 89981), ("D", 30628651, 117945)]
def monotributo(fact_12m):
    for cat, tope, cuota in MONO_CATS:
        if fact_12m <= tope: return cat, cuota
    return "E o mas", 150000   # SUPUESTO: no relevado; con mas de 25 por mes hay que revisar
MARCA_INPI = 84086        # INPI clases 9 y 10: 2 x 100 UMAPI a $420,43 (nov 2026, SIN VERIFICAR); con las primeras ventas
CONTADOR_SEMESTRE = 63200  # alta y recategorizacion del monotributo cada 6 meses (honorario sugerido PBA, CORROBORADO)
ENACOM = 120000   # registro RAMATEL por el equipo con Wi-Fi: $50.000-200.000 + ensayos (SIN VERIFICAR); antes de la primera venta
FIJOS = {
    "Servidor en la nube":           (13100, "Hetzner CX23 EUR 5,99 + IVA (CORROBORADO 05/11); si no se puede contratar, Vultr Sao Paulo ~$19.000"),
    "Dominio .com.ar":               (708,   "$8.500 por ano en nic.ar (SIN VERIFICAR, sin cambios desde 2024)"),
    "IA base":                       (1500,  "pruebas y uso del equipo (SUPUESTO); lo de cada familia va por cliente"),
    "Linea para WhatsApp":           (5000,  "chip prepago y recarga (SUPUESTO)"),
    "Publicidad":                    (30000, "desde el mes 7"),
}
MES_INICIO_MONO = 4      # se factura desde la primera venta (mes 4 = marzo 2027)
MES_INICIO_PUBLI = 7

# ---------------------------------------------------------------- 6. precios
PRECIO_UNICO = 99000
PRECIO_FUNDADOR = 89000
RENOVACION_ANUAL = 49000    # desde el mes 13 de cada cliente (SUPUESTO: la renueva el 50 %)
TASA_RENOVACION = 0.5
EQUIPO_ABONO = 59000
ABONO = 6900
BAJA_MENSUAL = 0.03
SENA = 0.0   # escenario: 0,5 si se vende con sena del 50 % un mes antes de la entrega

# ---------------------------------------------------------------- 7. inversion inicial (mes 0, premio)
INVERSION = {
    "5 unidades del piloto (materiales, lote de 5)": None,   # se calcula
    "Multimetro, puntas y repuestos de soldadura": (20000, "SUPUESTO: multimetro basico ~$15.000 + puntas"),
    "Servidor, IA y dominio de los 3 meses de piloto": None,  # se calcula
    "Chip y linea de WhatsApp de los 3 meses": (10000, "SUPUESTO: chip prepago + recargas"),
    "Folletos, etiquetas y acuerdos impresos": (10000, "SUPUESTO"),
    "Reserva para el registro de ENACOM (RAMATEL)": (ENACOM, "SIN VERIFICAR: $50.000-200.000 + ensayos; cotizar con una agencia"),
}
CONTINGENCIA_FIJA = 25000
PRUEBA_V2 = 60400 + 25000   # mes 5: 5 placas de JLCPCB puestas (~$60.400, lista de compras) + crimpadora JST (~$25.000, SIN VERIFICAR)
TASA_REAL_ANUAL = 0.16    # ~40 % nominal con 21 % de inflacion esperada (analisis del 28/10)

# ---------------------------------------------------------------- 8. ventas
def rampa(a, b, n):
    return [round(a + (b - a) * i / (n - 1)) for i in range(n)]

ESCENARIOS = {
    # meses 1-3: piloto (0 ventas); mes 4: 3 familias del piloto compran a precio fundador + rampa
    "Pesimista": [0, 0, 0] + rampa(1, 3, 9) + rampa(3, 5, 12),
    "Base":      [0, 0, 0] + rampa(2, 6, 9) + rampa(7, 12, 12),
    "Optimista": [0, 0, 0] + rampa(4, 10, 9) + rampa(11, 20, 12),
}
CONVERSION_PILOTO = 3   # en el mes 4, 3 de 5 familias se lo quedan a precio fundador

def costo_variable(version, lote, precio, modelo="unico"):
    total, merma, envio = materiales_por_unidad(version, lote)
    mo = PAGO_POR_UNIDAD[version]
    reposicion = total + mo + 2 * 6500          # reponer una unidad: materiales + armado + 2 envios
    garantia = GARANTIA_TASA * reposicion
    comision = precio * COMISION_VENDEDOR if modelo == "unico" else COMISION_ALTA_ABONO
    venta = precio * (COBRO + DEB_CRED) + comision + ENVIO_CLIENTE
    return {"materiales": total, "merma": merma, "envio_compras": envio, "mano_de_obra": mo,
            "garantia": garantia, "venta": venta,
            "total": total + merma + envio + mo + garantia + venta}

def lote_del_mes(u):
    return 20 if u >= 15 else (10 if u >= 8 else 5)

MES_V2 = 7   # desde el mes 7 se arma con la placa propia

def simular(escenario, modelo, version_desde_mes=None):
    if version_desde_mes is None: version_desde_mes = MES_V2
    ventas = ESCENARIOS[escenario]
    meses = len(ventas)
    flujo = []
    filas = []
    # inversion
    mat5 = sum(materiales_por_unidad("actual", 5)) + PAGO_POR_UNIDAD["actual"] * 0  # el piloto lo arma el equipo (pago diferido)
    piloto_mat = 5 * sum(materiales_por_unidad("actual", 5))
    piloto_serv = 3 * (FIJOS["Servidor en la nube"][0] + FIJOS["Dominio .com.ar"][0] + FIJOS["IA base"][0])
    inv_items = {k: (v[0] if v else 0) for k, v in INVERSION.items()}
    inv_items["5 unidades del piloto (materiales, lote de 5)"] = piloto_mat
    inv_items["Servidor, IA y dominio de los 3 meses de piloto"] = piloto_serv
    inv_items["Reserva para el registro de ENACOM (RAMATEL)"] = ENACOM
    sub = sum(inv_items.values())
    inv_items["Imprevistos"] = CONTINGENCIA_FIJA
    inversion = sum(inv_items.values())
    flujo.append(-inversion)
    clientes_wa_tg = 0.0   # clientes con servicio activo
    clientes_abono = 0.0
    base_unico = []        # (mes de venta, cantidad) para renovaciones
    cohortes = []          # abono: [mes de alta, clientes que quedan]
    for m in range(1, meses + 1):
        u = ventas[m - 1]
        version = "v2" if m >= version_desde_mes else "actual"
        ingreso = 0.0; costo = 0.0; residual = 0.0
        # mes 4: conversion del piloto (equipos ya pagados con la inversion)
        if m == 4:
            conv = CONVERSION_PILOTO
            if modelo == "unico":
                ingreso += conv * PRECIO_FUNDADOR * (1 - COBRO - DEB_CRED)
                base_unico.append((m, conv))
            else:
                ingreso += conv * EQUIPO_ABONO * (1 - COBRO - DEB_CRED)
            clientes_wa_tg += conv
        lote = lote_del_mes(u)
        precio = PRECIO_UNICO if modelo == "unico" else EQUIPO_ABONO
        cv = costo_variable(version, lote, precio, modelo)
        # materiales del mes que viene: se compran este mes (capital de trabajo)
        if True:   # en el ultimo mes se compra igual el lote del mes 25 (mismo volumen), para no inflar el ano 2
            u_sig = ventas[m] if m < meses else ventas[-1]
            v_sig = "v2" if m + 1 >= version_desde_mes else "actual"
            cv_sig = costo_variable(v_sig, lote_del_mes(u_sig), precio, modelo)
            costo += u_sig * (cv_sig["materiales"] + cv_sig["merma"] + cv_sig["envio_compras"])
        # sena: el cliente paga SENA del equipo un mes antes de recibirlo (0 = paga todo al recibir)
        if m < meses and ventas[m]:
            ingreso += SENA * ventas[m] * precio
        if u:
            ingreso += u * precio * (1 - (SENA if m > 1 else 0))
            costo += u * (cv["total"] - cv["materiales"] - cv["merma"] - cv["envio_compras"])
            clientes_wa_tg += u
            if modelo == "unico":
                base_unico.append((m, u))
        # servicio
        if modelo == "abono":
            if m == 4: cohortes.append([m, float(CONVERSION_PILOTO)])
            if u: cohortes.append([m, float(u)])
            activos = 0.0
            for c in cohortes:
                c[1] *= (1 - BAJA_MENSUAL) if c[0] < m else 1.0
                pago = c[1] * ABONO
                ingreso += pago * (1 - COBRO - DEB_CRED)
                if c[0] != 4 and m - c[0] < 12:   # las 3 familias del piloto no pagan comision
                    costo += pago * COMISION_RESIDUAL
                    residual += pago * COMISION_RESIDUAL
                activos += c[1]
            clientes_abono = activos
        else:
            # renovaciones anuales
            for (mv, q) in base_unico:
                if m - mv == 12:
                    ingreso += q * TASA_RENOVACION * RENOVACION_ANUAL * (1 - COBRO - DEB_CRED)
            activos = sum(q for (mv, q) in base_unico if m - mv < 12) + sum(q * TASA_RENOVACION for (mv, q) in base_unico if m - mv >= 12)
        costo += activos * (IA_POR_CLIENTE + PARTE_WHATSAPP * WA_POR_CLIENTE)
        # fijos
        fijos = 0.0
        if m >= MES_INICIO_MONO:
            fact = sum(f["ingreso"] for f in filas[-11:]) + ingreso
            cat, cuota = monotributo(fact)
            fijos += cuota
        for k, (v, _) in FIJOS.items():
            if k == "Publicidad" and m < MES_INICIO_PUBLI: continue
            if m <= 3 and k in ("Servidor en la nube", "Dominio .com.ar", "IA base"): continue  # pagados con la inversion
            if m <= 3 and k == "Linea para WhatsApp": continue
            fijos += v
        if m == 5:
            costo += PRUEBA_V2   # 5 placas de prueba, crimpadora y carcasa nueva
        if m == 4:
            costo += MARCA_INPI
        if m in (4, 10, 16, 22):
            costo += CONTADOR_SEMESTRE
        neto = ingreso - costo - fijos
        flujo.append(neto)
        filas.append({"mes": m, "ventas": u, "ingreso": ingreso, "costo_variable": costo, "fijos": fijos,
                      "neto": neto, "activos": activos, "residual": residual})
    return inversion, inv_items, flujo, filas

def van(flujo, tasa_anual):
    r = (1 + tasa_anual) ** (1 / 12) - 1
    return sum(f / (1 + r) ** t for t, f in enumerate(flujo))

def tir_mensual(flujo):
    lo, hi = -0.99, 5.0
    if van_r(flujo, lo) * van_r(flujo, hi) > 0: return None
    for _ in range(200):
        mid = (lo + hi) / 2
        if van_r(flujo, lo) * van_r(flujo, mid) <= 0: hi = mid
        else: lo = mid
    return (lo + hi) / 2

def van_r(flujo, r):
    return sum(f / (1 + r) ** t for t, f in enumerate(flujo))

def recupero(flujo):
    acc = 0
    for t, f in enumerate(flujo):
        prev = acc; acc += f
        if t > 0 and prev < 0 <= acc:
            return t - 1 + (-prev) / f
    return None

def tirm_anual(flujo, tasa_anual):
    r = (1 + tasa_anual) ** (1 / 12) - 1
    n = len(flujo) - 1
    neg = sum(f / (1 + r) ** t for t, f in enumerate(flujo) if f < 0)
    pos = sum(f * (1 + r) ** (n - t) for t, f in enumerate(flujo) if f > 0)
    if neg >= 0 or pos <= 0: return None
    mensual = (pos / -neg) ** (1 / n) - 1
    return (1 + mensual) ** 12 - 1

RESERVA = 1700000          # se reinvierte todo hasta tener un lote de 20 placas propias y 3 meses de fijos (~$1,7 M)
REPARTO = {"producto": 0.55, "ventas": 0.45}
HORAS_FIJAS = {"producto": 20, "ventas": 15}   # horas por mes de software, servidor, compras y soporte / redes y atencion (SUPUESTO)
HORAS_POR_VENTA = 2        # contacto, visita, instalacion y vinculacion (SUPUESTO)

def socios(escenario, modelo):
    """Por ano: pago por rol (armado y comision), reparto de ganancias y horas de cada socio."""
    inv, items, flujo, filas = simular(escenario, modelo)
    caja = -inv
    rep = {1: 0.0, 2: 0.0}
    for f in filas:
        caja += f["neto"]
        a = 1 if f["mes"] <= 12 else 2
        if f["mes"] > 12 and caja > RESERVA and f["neto"] > 0:
            d = 0.5 * f["neto"]
            rep[a] += d; caja -= d
    out = []
    for a, (i0, i1) in enumerate(((0, 12), (12, 24)), start=1):
        fs = filas[i0:i1]
        unidades = sum(f["ventas"] for f in fs)
        armado = sum(f["ventas"] * PAGO_POR_UNIDAD["v2" if f["mes"] >= MES_V2 else "actual"] for f in fs)
        h_arm = sum(f["ventas"] * HORAS["v2" if f["mes"] >= MES_V2 else "actual"] for f in fs)
        if modelo == "unico":
            comision = unidades * PRECIO_UNICO * COMISION_VENDEDOR
        else:
            comision = unidades * COMISION_ALTA_ABONO + sum(f["residual"] for f in fs)
        h_prod = 12 * HORAS_FIJAS["producto"] + h_arm
        h_vent = 12 * HORAS_FIJAS["ventas"] + (unidades + (CONVERSION_PILOTO if a == 1 else 0)) * HORAS_POR_VENTA
        prod = armado + rep[a] * REPARTO["producto"]
        vent = comision + rep[a] * REPARTO["ventas"]
        out.append({"ano": a, "unidades": unidades + (CONVERSION_PILOTO if a == 1 else 0),
                    "pago_armado": armado, "comision": comision, "repartido": rep[a],
                    "socio_producto": prod, "socio_ventas": vent,
                    "horas_producto": h_prod, "horas_ventas": h_vent,
                    "por_hora_producto": prod / h_prod, "por_hora_ventas": vent / h_vent})
    return out

def resumen(escenario, modelo):
    inv, items, flujo, filas = simular(escenario, modelo)
    y1 = sum(f["neto"] for f in filas[:12]); y2 = sum(f["neto"] for f in filas[12:24])
    acc = 0; caja_min = 0
    for f in flujo:
        acc += f; caja_min = min(caja_min, acc)
    t = tir_mensual(flujo)
    return {"escenario": escenario, "modelo": modelo, "inversion": inv, "unidades_24m": sum(ESCENARIOS[escenario]) + CONVERSION_PILOTO,
            "resultado_ano1": y1, "resultado_ano2": y2,
            "van_16": van(flujo, TASA_REAL_ANUAL), "van_10": van(flujo, 0.10), "van_25": van(flujo, 0.25),
            "tir_mensual": t, "tirm_anual": tirm_anual(flujo, TASA_REAL_ANUAL),
            "recupero_meses": recupero(flujo), "caja_minima": caja_min}

if __name__ == "__main__":
    for v in ("actual", "v2"):
        for lote in (5, 20):
            cv = costo_variable(v, lote, PRECIO_UNICO)
            print(v, lote, {k: round(x) for k, x in cv.items()})
    for e in ESCENARIOS:
        for mdl in ("unico", "abono"):
            r = resumen(e, mdl)
            print(json.dumps({k: (round(x) if isinstance(x, float) and abs(x) > 2 else (round(x, 4) if isinstance(x, float) else x)) for k, x in r.items()}, ensure_ascii=False))
    inv, items, _, _ = simular("Base", "unico")
    print({k: round(v) for k, v in items.items()}, round(inv))
