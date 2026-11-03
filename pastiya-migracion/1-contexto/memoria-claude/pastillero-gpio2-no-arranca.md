---
name: pastillero-gpio2-no-arranca
description: "El prototipo no arrancaba (boot mode 2,7 + Fatal exception en bucle) por el LED a masa en D4/GPIO2 (color sin verificar)"
metadata:
  node_type: memory
  type: project
  originSessionId: 4f85f03b-d55c-4614-9a03-eec60ff15f3b
  modified: 2026-10-28T00:52:55.981Z
---

Diagnóstico del 2026-10-27:
- Leído por COM4 a 74880 baudios: `rst cause:2, boot mode:(2,7)` y después `Fatal exception (0) epc1=0x40100000` en bucle.
- El modo de arranque 2 significa GPIO2 en bajo al encender, y con eso el ESP8266 no arranca desde la flash.
- La causa, confirmada, es el LED con 220 Ω a masa en D4 (el manual dice rojo; el color no se verificó). El manual dice que es "normal" que destelle al encender, pero en esta placa impide el arranque.

**Confirmado (prueba de la resistencia):** con una resistencia de 3V3 a D4 sostenida al encender, la placa arranca con `boot mode:(3,…)`. Por eso no es un corto D4–GND: con un corto, la resistencia no lo levantaría. La causa es la carga del LED a masa en D4. La hipótesis del corto, sacada de una foto, quedó descartada.

**Arreglo elegido:** pasar el cable del LED de D4 a D0 (paso 1 de `analisis/08-plan-de-rearmado.md`). El plan B, sin soldar, es cortar el cable que sale de D4. Quedaron descartadas las propuestas viejas: (a) cambiar el botón DÍA a D4 y el LED a D6, y (b) el LED activo en bajo.

Mientras tanto, para arrancar y flashear: sostener la resistencia de 3V3 a D4 durante TODA la carga (esptool resetea por RTS al final). Un reset por software probablemente conserva el modo de arranque (inferencia, nunca se vio).

Protocolo sin soldar: `PastilleroFirmware/docs/bench.md`, secciones M0 y B0-A.

**Why:** sin arreglar esto no se puede flashear ni probar nada en el prototipo.

**How to apply:** antes de cualquier flasheo, confirmar con el usuario que el arreglo está hecho y releer la consola. Después del paso 1 rige el pinout nuevo (LED en D0). Ver [[pastillero-hardware-real]].
