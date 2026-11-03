# 0009 — `confirmed_late` es un estado, no una columna `late`

Fecha: 2026-09-21 · Estado: aceptada · Etapa 0 · **Corrige spec §4**

## Contexto

§4 le da a `alarm_occurrence` una columna `late` booleana y §6 define el estado
`confirmed_late`. Las dos cosas dicen lo mismo y pueden contradecirse: nada impide
`state = 'confirmed'` con `late = true`.

## Decisión

Se elimina la columna `late`. La máquina de estados de §6 es la única fuente de verdad:
una confirmación después de `missed` deja la ocurrencia en `confirmed_late`, y eso es lo
que dispara la notificación `late_confirmed`.

## Consecuencias

- Filtrar "confirmadas tarde" es `state = 'confirmed_late'`, cubierto por el índice
  (`state`, `scheduled_for`).
- Si alguna vez hace falta distinguir "tarde" por otro motivo que no sea haber pasado por
  `missed`, se agrega un estado, no un booleano paralelo.
