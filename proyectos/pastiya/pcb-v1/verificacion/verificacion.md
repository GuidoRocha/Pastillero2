# PastiYa PCB v1: verificacion automatica

Generado por `fuentes/verificar.py`.

## 1. Cobre: conectividad, cortos y separaciones (chequeo propio con shapely)

Elementos de cobre analizados: 204 (pads, pistas, vias y 6 pedazos de plano).

- [x] las 24 redes con pads quedan conectadas, cada una en un solo pedazo de cobre
- [x] sin cortos entre redes distintas
- [x] separacion minima entre cobres de redes distintas: 0.270 mm (pedido >= 0.2; JLCPCB >= 0.127) - R5.1 (D4_BLUE) / pista Q2_BASE (Q2_BASE), capa F
- [x] cobre al borde de la placa: minimo 0.501 mm (plano GND abajo; JLCPCB pide >= 0.3)
- [x] sin cobre en la zona de la antena del ESP-12 (7.1 x 25.9 mm)

Pistas en la capa de abajo: 0; vias: 0. Todo el ruteo va arriba y abajo queda el plano de masa entero (solo cortado por la antena y los tornillos).


## 2. Fabricacion (contra JLCPCB 2 capas estandar)

- [x] tamano de placa 70.10 x 50.10 mm
- [x] agujero metalizado minimo 0.80 mm (C1.1); maximo 1.20 mm
- [x] agujero sin metalizar minimo 1.50 mm (SW1); tornillos M3 de 3.2 mm
- [x] anillo de cobre minimo 0.300 mm (U1.10; JLCPCB >= 0.13)
- [x] separacion minima entre bordes de agujeros 0.78 mm (SW1.NPTH/SW1.1; JLCPCB >= 0.5)
- [x] pistas de potencia (+5V, BAT_IN, BAT_SW): minimo 0.80 mm (pedido >= 0.8)
- [x] pistas de corriente media (BUZ_NEG, BUZ_POS, LCD_GND, Q1_COLL): minimo 0.50 mm (pedido >= 0.5)
- [x] pistas de senal: minimo 0.40 mm (pedido >= 0.4)
- [x] serigrafia: texto mas chico 0.80 mm de alto (139 textos)
- [x] todos los componentes son de agujero pasante (THT)

## 3. DRC de KiCad 7 (pcbnew.WriteDRCReport, reglas del proyecto + pastiya.kicad_dru)

- [x] DRC: 0 violaciones
- [x] DRC: 0 pads sin conectar

## 4. Netlist del esquema (kicad-cli) contra el PCB

- [x] las 24 redes del esquema son identicas a las del PCB (mismos pines en cada red)
- [x] el PCB coincide con diseno.py (fuente unica)

## 5. Pin de la D1 mini -> red -> componente (contra el armado real y config.h)

| Pin | GPIO | Red en el PCB | Va a (PCB) | Armado real (CONTEXTO TOTAL/10) | Firmware (config.h) | OK |
|---|---|---|---|---|---|---|
| RST | - | RST | J3.1, R3.2 | Boton CONFIRMAR a masa (+ D0 por 47k, opcional) | - | si |
| A0 | ADC | A0 | R1.2, R2.1, TP4.1 | Divisor de pilas 100k / 47k desde el riel de 5 V | ADC | si |
| D0 | 16 | D0 | R3.1 | - | - | si |
| D5 | 14 | D5_BUZ | JP1.1, R7.1, TP5.1 | Buzzer activo (ALTO = suena) | BUZZER | si |
| D6 | 12 | D6_DAY | J4.1 | Boton DIA a masa (INPUT_PULLUP) | BTN_DAY | si |
| D7 | 13 | D7_HOUR | J5.1 | Boton HORA a masa (INPUT_PULLUP) | BTN_HOUR | si |
| D8 | 15 | D8_LCD_EN | R6.1 | Base del 2N2222A que corta la masa del LCD (ALTO = LCD prendido) | LCD_POWER | si |
| 3V3 | - | +3V3 | TP2.1 | - | - | si |
| 5V | - | +5V | 6 pads (riel) | - | - | si |
| GND | - | GND | 12 pads (riel) | - | - | si |
| D4 | 2 | D4_BLUE | R5.1 | LED azul por 220 ohm | LED_BLUE | si |
| D3 | 0 | D3_GREEN | R4.1 | LED verde por 220 ohm (catodo comun a masa) | LED_GREEN | si |
| D2 | 4 | D2_SDA | J2.3 | LCD SDA | I2C_SDA | si |
| D1 | 5 | D1_SCL | J2.4 | LCD SCL (PCF8574 0x27) | I2C_SCL | si |
| RX | 3 | (libre) | - | - | - | si |
| TX | 1 | (libre) | - | - | - | si |
- [x] cada constante de pin de config.h (I2C_SDA=4, I2C_SCL=5, BTN_DAY=12, BTN_HOUR=13, BUZZER=14, LED_GREEN=0, LED_BLUE=2, LCD_POWER=15) cae en la red que corresponde: el firmware no cambia

## 6. Pines de arranque del ESP8266

- [x] D8 (GPIO15, tiene que leer BAJO al arrancar): solo va a R6 1k -> base de Q2 -> emisor a masa. Ese camino solo puede bajarlo; la D1 mini ya trae 10k de GPIO15 a masa. Nada lo sube.
- [x] D3 (GPIO0) y D4 (GPIO2), que tienen que leer ALTO: igual que hoy, solo el LED de catodo comun por 220 ohm (medido 20/20 arranques). Nada nuevo en esas redes.
- [x] D5 (GPIO14, no es de arranque): JP1, R7 1k y TP5. R7 + R8 (1k + 10k) la tiran a masa mientras arranca: el buzzer con transistor no pita al prender
- [x] D0 (GPIO16): solo la huella de R3 (NO MONTAR); el firmware nunca lo toca

## Resultado

**TODO OK**
