# 0027 — Vida del alias provisorio: se libera cuando el pastillero adopta el id real

Fecha: 2026-09-23 · Estado: aceptada · Posterior a v0.1.0 · **Precisa ADR 0020 del lado del servidor; el contrato del firmware no cambia**

## Contexto

Según ADR 0020, una alarma creada en el pastillero llega con un id provisorio (≥ 30000).
El servidor lo guarda como alias (`alarm.provisional_id`) "y no lo toca después". La regla
del firmware, en cambio, dice que los provisorios "no se repiten hasta el próximo sync
exitoso": después de ese sync, el pastillero puede volver a usar el 30000.

El simulador web (ADR 0026) lo encontró siguiendo esa regla al pie de la letra:

1. El pastillero crea una alarma con el 30000. El servidor le asigna el id 1 con alias
   30000, y el pastillero adopta el 1 en el sync.
2. En el modo configuración, el pastillero crea otra alarma y reusa el 30000.
3. El `local_change` trae `i: 1` (la vieja) y `i: 30000` (la nueva).
4. El servidor resuelve el 30000 por el alias viejo, así que la alarma nueva pisa a la #1 y
   queda una sola alarma en lugar de dos.

El pastillero cumplía el contrato: el bug estaba del lado del servidor.

## Decisión

El alias vive hasta que el pastillero demuestra que adoptó el id real. Eso pasa en dos
casos:

- **El set de un `local_change` trae el id real de una alarma.** El alias de esa alarma ya
  no se usa para resolver, y se libera en la misma transacción, antes de crear las alarmas
  nuevas, para no chocar con el índice único parcial de ADR 0020. Queda en la función pura
  `reconcileLocalChange` (`clearProvisional`).
- **Llega un sync con la versión igual a la del servidor.** El pastillero ya tiene el set
  con los ids reales, así que se liberan todos los alias del pastillero.

Mientras el pastillero no sincronizó, nada cambia: los eventos de toma con el provisorio
siguen resolviéndose por el alias, igual que en ADR 0020.

Alternativa descartada: que el firmware no reuse nunca un provisorio. Cambiaría el
contrato (`docs/contract/` del firmware) por un problema que es del servidor, y el contador
crecería sin tope.

## Consecuencias

- ADR 0020 queda como está, porque es una copia literal del contrato en el repo del
  firmware. Este ADR precisa cuánto vive el alias del lado del servidor.
- Tests nuevos:
  - dominio: el provisorio reusado con el id real en el set crea una alarma nueva, y sin
    el id real sigue siendo el alias;
  - integración: el reuso no pisa la alarma vieja, y el sync al día libera los alias;
  - el recorrido del modo configuración en `sim-web.test.ts`.
