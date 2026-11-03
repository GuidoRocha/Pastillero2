---
name: pastillero-hardware-real
description: "Pinout real del prototipo armado (manual \"Pastiya - manual de armado\"); difiere de la spec del firmware (sin DS3231 ni PCF8574)"
metadata:
  node_type: memory
  type: project
  originSessionId: 4f85f03b-d55c-4614-9a03-eec60ff15f3b
  modified: 2026-10-28T00:52:52.261Z
---

El armado real sigue el manual del 30/09/2026. **No** coincide con `PastilleroFirmware/docs/spec.md` ni con `config.h`, que asumen DS3231, PCF8574 con 8 LEDs, un solo botón en D6 y buzzer en D7.

Pines según el manual. Esto no es lo medido: el pinout nuevo, después del rearmado, está en `1-contexto/CONTEXTO.md` §5.5 y en `analisis/08-plan-de-rearmado.md` §3.

| Pin | GPIO | Conectado a |
| --- | --- | --- |
| D1 / D2 | 5 / 4 | LCD 16x2 I2C (SCL / SDA), a 5V, dirección 0x27 o 0x3F, LiquidCrystal_I2C |
| D3 | 0 | Botón CONFIRMAR (pin de arranque) |
| D4 | 2 | LED + 220 Ω a masa (el manual dice rojo; el color no se verificó). Es lo que traba el arranque: en el rearmado pasa a D0 |
| D5 | 14 | Buzzer directo |
| D6 | 12 | Botón DÍA (oculto) |
| D7 | 13 | Botón HORA (oculto) |
| D8 | 15 | LED + 220 Ω a masa (el manual dice verde; sin verificar) |
| D0 | 16 | Según el manual, 470 Ω a RST en jumper. La auditoría vio que **no hay jumper** y D0 está libre (va a ser el LED) |
| A0 | — | Divisor 100k / 27k (con el divisor interno de la placa da unos 15,7 mV por cuenta) |

- Alimentación: 3 pilas AA al pin 5V, y una llave basculante.
- Modo configuración según el manual: DÍA + HORA apretados 3 s; 60 s sin tocar sale sin guardar. El firmware nuevo puede cambiarlo: los gestos están propuestos en CONTEXTO §6.8, y ningún gesto al encender puede usar el botón de D3.

Estado medido el 2026-10-27 con el firmware de diagnóstico `bench_diag`:
- Solo un botón llega a la placa, en D3. Los otros dos no mueven D1, D2, D6 ni D7. En D4 y D8 un botón a masa no se notaría.
- A0 está atado a la línea de D3: marca 1024 y cae al apretar ese botón.
- El LCD no responde por I2C en ningún par de pines: a D2 no llega ninguna línea del módulo.
- El cableado de la placa perforada no coincide con el manual. Las fotos del lado de las soldaduras nunca llegaron: las reemplazó la auditoría (resultados en [[pastillero-auditoria-y-rearmado]]).
- El usuario no tiene multímetro.

**Why:** el firmware del zip no se puede flashear tal cual. Pone D7 como salida, y en el armado D7 es el botón HORA, así que se arma un corto.

**How to apply:** todo HAL o firmware de banco nuevo usa el pinout nuevo (LED en D0, D4 vacío, botones en D3, D6 y D7 con roles configurables), no esta tabla del manual. Sin RTC, los botones no despiertan del deep sleep: se recomendó light sleep, NTP y el campo `now` del sync. Ver [[pastillero-gpio2-no-arranca]].
