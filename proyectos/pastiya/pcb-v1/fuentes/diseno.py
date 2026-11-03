"""PastiYa PCB v1: fuente unica de verdad del diseno.

De aca salen el esquema (.kicad_sch), el PCB (.kicad_pcb), la BOM y las verificaciones.
Coordenadas de la placa en mm, origen en la esquina superior izquierda, Y hacia abajo.
Mapa de pines: el armado real del 28/10 (CONTEXTO TOTAL/10 y 02). NO se cambia.
"""

# ------------------------------------------------------------------ parametros mecanicos
BOARD_W = 70.0          # ancho de la placa (mm). La plaqueta actual es de 5 x 7 cm.
BOARD_H = 50.0          # alto (mm)
CORNER_R = 1.5          # radio de las esquinas redondeadas
HOLE_INSET = 3.5        # centro de cada agujero M3, medido desde los dos bordes de su esquina
HOLE_D = 3.2            # agujero para tornillo M3 (sin cobre)
HOLE_KEEPOUT_R = 3.5    # sin cobre alrededor del agujero (cabeza del tornillo / arandela)

# reglas (JLCPCB 2 capas estandar fabrica 0,127 mm; usamos margenes amplios)
CLEARANCE = 0.235       # separacion objetivo del ruteador (el DRC exige DRC_CLEARANCE)
DRC_CLEARANCE = 0.20    # minimo exigido en el DRC
TRACK_SIGNAL = 0.4
TRACK_MID = 0.5         # corriente del LCD y del buzzer (~30 mA)
TRACK_POWER = 0.8       # pilas y riel de 5 V
EDGE_CLEARANCE = 0.5    # cobre al borde de la placa
VIA_D, VIA_DRILL = 0.8, 0.4

# ------------------------------------------------------------------ redes
POWER_NETS = {"BAT_IN", "BAT_SW", "+5V"}
MID_NETS = {"LCD_GND", "BUZ_POS", "BUZ_NEG", "Q1_COLL"}

# D1 mini: numero de pin del simbolo/huella -> (nombre impreso, GPIO, red)
D1MINI_PINS = {
    "1": ("RST", None, "RST"),
    "2": ("A0", "ADC", "A0"),
    "3": ("D0", 16, "D0"),
    "4": ("D5", 14, "D5_BUZ"),
    "5": ("D6", 12, "D6_DAY"),
    "6": ("D7", 13, "D7_HOUR"),
    "7": ("D8", 15, "D8_LCD_EN"),
    "8": ("3V3", None, "+3V3"),
    "9": ("5V", None, "+5V"),
    "10": ("GND", None, "GND"),
    "11": ("D4", 2, "D4_BLUE"),
    "12": ("D3", 0, "D3_GREEN"),
    "13": ("D2", 4, "D2_SDA"),
    "14": ("D1", 5, "D1_SCL"),
    "15": ("RX", 3, None),
    "16": ("TX", 1, None),
}

# Tabla real de pines (CONTEXTO TOTAL/10, "Hardware (armado real, verificado)") y lo que el
# firmware espera (PastilleroFirmware/src/config.h, namespace pin). Se compara contra el PCB.
REAL_PINOUT = {
    "RST": "Boton CONFIRMAR a masa (+ D0 por 47k, opcional)",
    "D1": "LCD SCL (PCF8574 0x27)",
    "D2": "LCD SDA",
    "D3": "LED verde por 220 ohm (catodo comun a masa)",
    "D4": "LED azul por 220 ohm",
    "D5": "Buzzer activo (ALTO = suena)",
    "D6": "Boton DIA a masa (INPUT_PULLUP)",
    "D7": "Boton HORA a masa (INPUT_PULLUP)",
    "D8": "Base del 2N2222A que corta la masa del LCD (ALTO = LCD prendido)",
    "A0": "Divisor de pilas 100k / 47k desde el riel de 5 V",
}
FIRMWARE_GPIO = {  # config.h
    "I2C_SDA": 4, "I2C_SCL": 5, "BTN_DAY": 12, "BTN_HOUR": 13, "BUZZER": 14,
    "LED_GREEN": 0, "LED_BLUE": 2, "LCD_POWER": 15,
}

# ------------------------------------------------------------------ componentes
# ref: (simbolo, valor, huella, {pin: red}, descripcion para la BOM, montar?)
FP_R = "Resistor_THT:R_Axial_DIN0207_L6.3mm_D2.5mm_P7.62mm_Horizontal"
FP_JST2 = "Connector_JST:JST_XH_B2B-XH-A_1x02_P2.50mm_Vertical"
FP_JST3 = "Connector_JST:JST_XH_B3B-XH-A_1x03_P2.50mm_Vertical"
FP_JST4 = "Connector_JST:JST_XH_B4B-XH-A_1x04_P2.50mm_Vertical"
FP_TO92 = "Package_TO_SOT_THT:TO-92_Inline_Wide"
FP_TP = "TestPoint:TestPoint_THTPad_D2.0mm_Drill1.0mm"
FP_HDR3 = "Connector_PinHeader_2.54mm:PinHeader_1x03_P2.54mm_Vertical"
FP_HOLE = "MountingHole:MountingHole_3.2mm_M3"

COMPONENTS = {
    "U1": ("MCU_Module:WeMos_D1_mini", "WeMos D1 mini (en zocalo)", "PastiYa:D1mini_Zocalo",
           {k: v[2] for k, v in D1MINI_PINS.items()},
           "Wemos D1 mini (ESP8266, clon CH340) enchufada en 2 tiras hembra 1x8 paso 2,54 mm", True),
    # energia
    "J1": ("Connector_Generic:Conn_01x02", "PILAS 3xAA", FP_JST2, {"1": "BAT_IN", "2": "GND"},
           "Conector JST-XH 2 pines vertical (B2B-XH-A) - portapilas", True),
    "SW1": ("Switch:SW_SPDT", "LLAVE", "PastiYa:SW_Slide_SPDT_Universal",
            {"1": "BAT_SW", "2": "BAT_IN", "3": None},
            "Llave deslizante 1 inversor 3 patas (SS-12D00 / C&K OS102011MS2QN1)", True),
    "D1": ("Device:D_Schottky", "1N5819", "Diode_THT:D_DO-41_SOD81_P10.16mm_Horizontal",
           {"1": "+5V", "2": "BAT_SW"}, "Diodo Schottky 1N5819 (1 A, 40 V), DO-41", True),
    "C1": ("Device:C_Polarized", "470uF 10V", "Capacitor_THT:CP_Radial_D8.0mm_P3.50mm",
           {"1": "+5V", "2": "GND"}, "Capacitor electrolitico 470 uF 10 V (o 16 V), radial 8 mm, paso 3,5 mm", True),
    # divisor de pilas
    "R1": ("Device:R", "100k", FP_R, {"1": "+5V", "2": "A0"}, "Resistencia 100 kOhm 1/4 W (marron-negro-amarillo)", True),
    "R2": ("Device:R", "47k", FP_R, {"1": "A0", "2": "GND"}, "Resistencia 47 kOhm 1/4 W (amarillo-violeta-naranja)", True),
    # D0-RST opcional
    "R3": ("Device:R", "47k", FP_R, {"1": "D0", "2": "RST"},
           "Resistencia 47 kOhm D0-RST: NO MONTAR (el firmware no la usa)", False),
    # LED RGB catodo comun
    "R4": ("Device:R", "220", FP_R, {"1": "D3_GREEN", "2": "LED_GREEN"}, "Resistencia 220 Ohm 1/4 W (rojo-rojo-marron)", True),
    "R5": ("Device:R", "220", FP_R, {"1": "D4_BLUE", "2": "LED_BLUE"}, "Resistencia 220 Ohm 1/4 W (rojo-rojo-marron)", True),
    "J6": ("Connector_Generic:Conn_01x03", "LED RGB", FP_JST3, {"1": "LED_BLUE", "2": "LED_GREEN", "3": "GND"},
           "Conector JST-XH 3 pines vertical (B3B-XH-A) - LED RGB catodo comun", True),
    # LCD y su llave de masa
    "R6": ("Device:R", "1k", FP_R, {"1": "D8_LCD_EN", "2": "Q2_BASE"}, "Resistencia 1 kOhm 1/4 W (marron-negro-rojo)", True),
    "Q2": ("Transistor_BJT:PN2222A", "2N2222A", FP_TO92, {"1": "GND", "2": "Q2_BASE", "3": "LCD_GND"},
           "Transistor NPN 2N2222A (PN2222A) TO-92, patas E-B-C", True),
    "J2": ("Connector_Generic:Conn_01x04", "LCD I2C", FP_JST4, {"1": "LCD_GND", "2": "+5V", "3": "D2_SDA", "4": "D1_SCL"},
           "Conector JST-XH 4 pines vertical (B4B-XH-A) - LCD 16x2 I2C", True),
    # botones
    "J3": ("Connector_Generic:Conn_01x02", "CONFIRMAR", FP_JST2, {"1": "RST", "2": "GND"},
           "Conector JST-XH 2 pines vertical (B2B-XH-A) - boton CONFIRMAR", True),
    "J4": ("Connector_Generic:Conn_01x02", "DIA", FP_JST2, {"1": "D6_DAY", "2": "GND"},
           "Conector JST-XH 2 pines vertical (B2B-XH-A) - boton DIA", True),
    "J5": ("Connector_Generic:Conn_01x02", "HORA", FP_JST2, {"1": "D7_HOUR", "2": "GND"},
           "Conector JST-XH 2 pines vertical (B2B-XH-A) - boton HORA", True),
    # buzzer
    "R7": ("Device:R", "1k", FP_R, {"1": "D5_BUZ", "2": "Q1_BASE"}, "Resistencia 1 kOhm 1/4 W (marron-negro-rojo)", True),
    "R8": ("Device:R", "10k", FP_R, {"1": "Q1_BASE", "2": "GND"}, "Resistencia 10 kOhm 1/4 W (marron-negro-naranja)", True),
    "Q1": ("Transistor_BJT:PN2222A", "2N2222A", FP_TO92, {"1": "GND", "2": "Q1_BASE", "3": "Q1_COLL"},
           "Transistor NPN 2N2222A (o BC337 girado: ver LEEME) TO-92", True),
    "D2": ("Device:D", "1N4148", "Diode_THT:D_DO-35_SOD27_P7.62mm_Horizontal", {"1": "BUZ_POS", "2": "BUZ_NEG"},
           "Diodo 1N4148 (proteccion del transistor del buzzer)", True),
    "JP1": ("Connector_Generic:Conn_01x03", "BZ+", FP_HDR3, {"1": "D5_BUZ", "2": "BUZ_POS", "3": "+5V"},
            "Tira macho 1x3 paso 2,54 mm + 1 jumper (puente)", True),
    "JP2": ("Connector_Generic:Conn_01x03", "BZ-", FP_HDR3, {"1": "GND", "2": "BUZ_NEG", "3": "Q1_COLL"},
            "Tira macho 1x3 paso 2,54 mm + 1 jumper (puente)", True),
    "BZ1": ("Device:Buzzer", "Buzzer 5V", "Buzzer_Beeper:Buzzer_12x9.5RM7.6", {"1": "BUZ_POS", "2": "BUZ_NEG"},
            "Buzzer activo 5 V, 12 mm, paso 7,6 mm (en placa) - el MISMO buzzer va aca o en J7, no en los dos", True),
    "J7": ("Connector_Generic:Conn_01x02", "BUZZER", FP_JST2, {"1": "BUZ_POS", "2": "BUZ_NEG"},
           "Conector JST-XH 2 pines vertical (B2B-XH-A) - buzzer con cable", True),
    # puntos de prueba
    "TP1": ("Connector:TestPoint", "5V", FP_TP, {"1": "+5V"}, "Punto de prueba (pad 2 mm)", True),
    "TP2": ("Connector:TestPoint", "3V3", FP_TP, {"1": "+3V3"}, "Punto de prueba (pad 2 mm)", True),
    "TP3": ("Connector:TestPoint", "GND", FP_TP, {"1": "GND"}, "Punto de prueba (pad 2 mm)", True),
    "TP4": ("Connector:TestPoint", "A0", FP_TP, {"1": "A0"}, "Punto de prueba (pad 2 mm)", True),
    "TP5": ("Connector:TestPoint", "D5", FP_TP, {"1": "D5_BUZ"}, "Punto de prueba (pad 2 mm)", True),
    # agujeros
    "H1": ("Mechanical:MountingHole", "M3", FP_HOLE, {}, "Agujero M3", True),
    "H2": ("Mechanical:MountingHole", "M3", FP_HOLE, {}, "Agujero M3", True),
    "H3": ("Mechanical:MountingHole", "M3", FP_HOLE, {}, "Agujero M3", True),
    "H4": ("Mechanical:MountingHole", "M3", FP_HOLE, {}, "Agujero M3", True),
}

# ------------------------------------------------------------------ ubicacion
# ref: (x, y, rot) del origen de la huella (pad 1 salvo agujeros/llave/LCD), rot en grados KiCad.
U1_PIN1 = (26.67, 13.462)  # RST (grilla de 0,127 mm); la D1 mini queda con el USB hacia el borde izquierdo
PLACEMENT = {
    "U1": (U1_PIN1[0], U1_PIN1[1], 270),
    # franja de arriba: botones DIA y HORA, puntos 3V3 y A0
    "TP2": (5.6, 10.0, 0),
    "J5": (10.3, 4.0, 0),
    "J4": (18.8, 4.0, 0),
    "TP4": (24.14, 10.2, 0),
    # debajo de la D1 mini (resistencias acostadas)
    "R6": (11.44, 17.0, 270),
    "R3": (19.06, 18.0, 0),
    "R1": (16.52, 21.971, 0),
    "R2": (24.14, 25.019, 180),
    "R4": (16.52, 28.194, 0),
    "R5": (13.98, 31.6, 0),
    # franja de abajo: transistor del LCD, LCD y LED
    "Q2": (10.668, 40.64, 0),
    "J2": (14.06, 46.228, 0),
    "J6": (27.6, 46.228, 0),
    # derecha: CONFIRMAR, buzzer, energia
    "J3": (38.6, 17.0, 0),
    "Q1": (45.5, 3.4, 0),
    "R8": (43.3, 1.8, 180),
    "R7": (40.77, 13.0, 90),
    "JP2": (46.355, 9.4, 90),
    "JP1": (46.355, 14.4, 90),
    "TP5": (45.8, 18.6, 0),
    "D2": (54.61, 12.2, 90),
    "J7": (58.928, 12.9, 90),
    "BZ1": (62.0, 27.8, 90),
    "J1": (66.0, 38.5, 90),
    "SW1": (56.6, 44.0, 0),
    "D1": (40.6, 39.4, 0),
    "C1": (38.3, 45.4, 0),
    "TP1": (46.0, 43.8, 0),
    "TP3": (49.1, 43.8, 0),
    "H1": (HOLE_INSET, HOLE_INSET, 0),
    "H2": (BOARD_W - HOLE_INSET, HOLE_INSET, 0),
    "H3": (HOLE_INSET, BOARD_H - HOLE_INSET, 0),
    "H4": (BOARD_W - HOLE_INSET, BOARD_H - HOLE_INSET, 0),
}

# zona sin cobre debajo de la antena del ESP-12 (extremo opuesto al USB)
ANTENNA_KEEPOUT = (U1_PIN1[0] + 1.4, U1_PIN1[1] - 1.5, U1_PIN1[0] + 8.45, U1_PIN1[1] + 24.4)


GRID = 0.127


def snap(v):
    return round(round(v / GRID) * GRID, 4)


def placement(ref):
    """Ubicacion alineada a la grilla de 0,127 mm (los agujeros quedan donde estan)."""
    x, y, r = PLACEMENT[ref]
    if ref.startswith("H"):
        return x, y, r
    return snap(x), snap(y), r


def nets():
    """red -> lista de (ref, pin)."""
    out = {}
    for ref, (_s, _v, _f, pins, _d, _m) in COMPONENTS.items():
        for pin, net in pins.items():
            if net:
                out.setdefault(net, []).append((ref, pin))
    return out


def net_width(net):
    if net in POWER_NETS:
        return TRACK_POWER
    if net in MID_NETS:
        return TRACK_MID
    return TRACK_SIGNAL
