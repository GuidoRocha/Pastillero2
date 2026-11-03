# Monitoreo nocturno del prototipo (2026-10-27)

Generado por `PastilleroFirmware/scripts/audit-logger.ps1` y cerrado a mano a las 10:20 con los números finales del registro completo (`2026-10-27-noche.log`). A las 08:28 se desconectó el USB, la placa dejó de responder y el registrador quedó reintentando abrir COM4 hasta que lo detuve.

| Dato                                                    | Valor                                         |
|---------------------------------------------------------|-----------------------------------------------|
| Rondas registradas                                      | 295 (cada 60 s)                               |
| Primera / última ronda                                  | 03:33 / 08:27                                 |
| Fin                                                     | 08:28, se desconectó el USB (COM4 desaparece) |
| Mayor hueco entre rondas                                | 61 s                                          |
| A0 mínimo / máximo                                      | 1024 / 1024                                   |
| Último par I2C probado (par:acks)                       | D2/D1:0                                       |
| Rondas con cambios en algún pin                         | 0                                             |
| Glitches por pin (cambios de nivel sin que nadie toque) | D1=0, D2=0, D3=0, D6=0, D7=0                  |
| Cortes del pull-up externo por pin                      | ninguno                                       |
| Respuestas I2C                                          | 0                                             |
| Reinicios detectados                                    | 0                                             |
| Ráfagas de basura en la consola                         | 0                                             |

**Qué significa:** durante casi 5 horas no hubo ningún cambio, ningún glitch ni ningún reinicio. No aparece ningún falso contacto que se manifieste solo, sin tocar la placa. Lo que encontró la auditoría (una línea del LCD que no llega a D2, botones sueltos, A0 pegado a la línea de D3) es fijo: está mal conectado, no es intermitente.

Clase de un pin en "cambios": pull, flot, S/s subida rápida o no, B/b bajada rápida o no, V unido a VCC, M corto a masa (antes\>ahora).

Archivo: `auditoria/2026-10-27-monitor-resumen.md`
