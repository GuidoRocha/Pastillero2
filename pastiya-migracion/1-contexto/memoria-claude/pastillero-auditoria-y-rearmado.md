---
name: pastillero-auditoria-y-rearmado
description: "Resultado de la auditoría autónoma del 2026-10-27 y el plan de rearmado entregado (LED de D4 a D0, botones a D6/D7 directo, divisor desde la llave)"
metadata:
  node_type: memory
  type: project
  originSessionId: 4f85f03b-d55c-4614-9a03-eec60ff15f3b
  modified: 2026-10-28T00:52:57.494Z
---

**Auditoría del 2026-10-27, 03:33.** Firmware `bench_diag`, comando `audit`; registrador `PastilleroFirmware/scripts/audit-logger.ps1`, que abre COM4 una sola vez. Resultados:

| Pin | Resultado |
| --- | --- |
| D1 | Pull-up externo: casi seguro una línea del LCD (inferencia; SDA o SCL, no se sabe cuál) |
| D2 | Sin pull-up: no llega ninguna línea |
| D6, D7 | Nada colgado |
| D3 | El único botón que anda. Unido a A0 por una resistencia; A0 además va a algún positivo (1024 → 555 con D3 en bajo) |
| D4, D5, D8 | Carga a masa |
| D0 | Sin jumper |

Además: sin cortos entre los pines probables, y 0 ACK de I2C en los 30 pares escaneados de verdad. Monitor nocturno: 295 rondas de 03:33 a 08:27 (hasta que se desconectó el USB), sin cambios, sin glitches y sin reinicios. No hay falsos contactos intermitentes: lo que está mal es fijo.

Pendiente: el dueño nunca aceptó el plan. Hay que desoldar un cable en el paso 1 (o cortarlo, que es el plan B), sacar cables viejos en el paso 3 y dos resistencias en el paso 4, y él había dicho que no quería desoldar.

**Plan entregado en `analisis/08-plan-de-rearmado.md`** (revisado por dos agentes):
- Seguridad: una pila afuera durante todo el trabajo.
- Paso 1: cable del LED de D4 a D0.
- Prueba de continuidad sin multímetro: punta de 220 Ω a masa más `watch`.
- Paso 2: SDA y SCL etiquetados y seguidos los dos.
- Paso 3: identificar el botón de D3 y no tocarlo. Los otros dos van directo a los agujeros D6 y D7.
- Paso 4 (postergable): divisor 100k/27k desde la pata de la llave.
- Paso 5 (opcional): 470 µF montado lejos, con cuidado del puente D8–3V3.

**Why:** con D4 libre la placa arranca sola. El cable de D3 va por abajo y no es accesible, así que se deja ahí. Los roles de los botones se asignan en el firmware.

**How to apply:**
- Verificar cada paso con el usuario desde la consola.
- Después del rearmado: `src/config.h` con el pinout nuevo, más un ADR. Botones con roles configurables. Si el botón visible quedó en D3, mitigar por firmware.
- Relacionado: [[pastillero-hardware-real]], [[pastillero-gpio2-no-arranca]], [[pastillero-decisiones-producto]].
