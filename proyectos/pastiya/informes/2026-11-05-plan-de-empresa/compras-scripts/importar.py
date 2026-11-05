"""Comparación final importando (EST). USD a $1.560."""
USD = 1560
ALI_NOW = 5.18           # FOB por pastillero, armado actual (AliExpress, fragmentos)
ALI_V2 = 2.00 + 1.80 + 0.12 + 0.05 + 0.18 + 0.70 + 1.50  # D1, LCD, buzzer, LED, 3 pulsadores, portapilas sin llave, JST precrimpado
LCSC_V2 = 0.30           # transistores, resistencias, diodos, 470 uF, SS12D00, tiras, jumpers (EST con precios LCSC)
PCB = {5: (2, 20), 30: (9, 25), 100: (25, 35)}  # (placas US$, envío US$) EST
LOCAL_NOW, LOCAL_V2 = 1533, 900 + 500


def tributos(cif, regimen):
    if regimen == "franquicia":
        return cif * 0.21
    die = 0.10 * cif  # EST: derechos según NCM, a confirmar con despachante
    te = min(0.03 * cif, 180)
    return die + te + 0.21 * (cif + die + te)


def lote(n, version, gestion_peq=20):
    if version == "actual":
        fob = ALI_NOW * n
    else:
        fob = (ALI_V2 + LCSC_V2) * n
    if n <= 5:
        envios = 2
        cif = fob + 3 * envios
        total = cif + tributos(cif, "franquicia") + gestion_peq * envios
        if version == "v2":
            b, s = PCB[5]
            cif2 = b + s
            total += cif2 + tributos(cif2, "franquicia") + gestion_peq  # tercer envío
        canal = f"pequeños envíos ({envios + (version == 'v2')} envíos)"
    elif n <= 20:
        cif = fob + 30
        total = cif + tributos(cif, "comercial") + 50
        if version == "v2":
            b, s = PCB[30]
            cif2 = b + s
            total += (cif2 + tributos(cif2, "comercial") + 50) * 20 / 30  # se piden 30, se usan 20
        canal = "courier comercial"
    else:
        cif = fob + 80
        if version == "v2":
            b, s = PCB[100]
            cif += b + s
        total = cif + tributos(cif, "comercial") + 250
        canal = "régimen general + despachante"
    local = LOCAL_NOW if version == "actual" else LOCAL_V2
    return total * USD / n + local, canal, 0.30 * fob * USD / n


for v in ("actual", "v2"):
    for n in (5, 20, 100):
        a, canal, perc = lote(n, v)
        extra = ""
        if n == 5:
            a0, _, _ = lote(n, v, gestion_peq=0)
            extra = f" (sin cargo de gestión: ${a0:,.0f})"
        print(f"{v:6} lote {n:>3}: ${a:,.0f}{extra}  [{canal}]  percepción 30 % adelantada ~${perc:,.0f}/u")
