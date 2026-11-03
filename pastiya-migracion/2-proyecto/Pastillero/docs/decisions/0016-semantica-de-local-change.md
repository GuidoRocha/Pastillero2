# 0016 — Semántica de `local_change` y del set compacto

Fecha: 2026-09-22 · Estado: aceptada · Etapa 1

## Contexto

§5 fija la regla grande: el pastillero manda su set completo con la versión base, gana el
cambio local (last-write-wins con el servidor como árbitro), sube la versión y se notifica
el resultado. Pero no dice qué pasa con los casos de borde que aparecen al implementarlo:
un `i` que el servidor no conoce, una alarma que el pastillero dejó de mandar, un set
internamente inconsistente, ni qué va exactamente en el set compacto del sync.

## Decisión

**Reconciliación** (`src/modules/alarms/local-change.ts`, función pura):

| El pastillero manda                          | El servidor hace                                                                                                                                                                                                                                    |
| -------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `i` conocido                                 | Actualiza hora, días, período, etiqueta y `active = a`. Si la etiqueta corta (`n`) es igual a la derivada de la etiqueta larga guardada, se conserva la larga que escribió la persona: el firmware no puede haberla "editado" si la devolvió igual. |
| `i` desconocido con `a = 1`                  | Crea la alarma con un `local_id` fresco del contador (ADR 0011). El id provisorio del pastillero se descarta; el pastillero converge en el próximo sync porque la versión subió.                                                                    |
| `i` desconocido con `a = 0`                  | Se ignora: no hay nada que desactivar.                                                                                                                                                                                                              |
| Alarma activa del servidor ausente en el set | `active = false`. Nunca `DELETE`: los ids no se reúsan y la fila sirve de historial.                                                                                                                                                                |
| `base_v` más vieja que la del servidor       | Gana igual el cambio local (§5). Se loguea a nivel `info`.                                                                                                                                                                                          |

**Set inválido** (ids repetidos, hora mal formada, bitmask fuera de rango, activa sin
días, etiqueta vacía, dos activas solapadas a la misma hora): el evento **se guarda** como
recibido —la idempotencia por `event_id` sigue valiendo— pero **no se aplica**. La respuesta
lo lista en `rejected: [{ id, reason }]`, campo **aditivo** respecto de §7: el firmware que
no lo conozca lo ignora, y el simulador lo muestra. Un evento `rejected` cuenta también en
`accepted`, porque fue aceptado como evento.

**Orden de escritura**: primero se desactivan las alarmas que se van y las que se mueven,
después se aplican las actualizaciones, al final se crean las nuevas. Todo en una
transacción. Si no, el índice único parcial de alarmas activas (ADR 0004) rechaza estados
intermedios válidos, como intercambiar dos horarios.

**Set compacto del sync**: solo alarmas activas, ordenadas por `local_id`, con la etiqueta
corta derivada (ADR 0012). `a` viaja siempre en 1: se mantiene en el contrato para una
futura "pausa" sin borrar, pero hoy una alarma inactiva no existe para el firmware.

**Regla para los handlers de eventos**: validar todo antes de escribir. Un `AppError`
lanzado por un handler deja el evento guardado y sin efecto (`rejected`); cualquier otro
error aborta la transacción entera y el pastillero reintenta.

## Consecuencias

- El pastillero puede crear alarmas localmente sin coordinar ids con el servidor.
- Un `local_change` roto no bloquea la cola del pastillero ni se reintenta para siempre.
- `rejected` en la respuesta es una extensión de §7; queda anotada en la spec.
- Una alarma desactivada por el pastillero sigue en la base con `active = false` y, si
  tenía `group_id`, lo conserva: el bot (etapa 3) decide qué mostrar.

## Alternativas descartadas

- **Responder 400 a un set inválido**: el firmware reintentaría el mismo lote sin fin.
- **Borrar las alarmas ausentes**: rompe ADR 0011 y pierde historial.
- **Mandar las inactivas en el set**: el payload crece para siempre y el ESP8266 tiene
  poca memoria.
