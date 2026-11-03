# 0004 — Unicidad de alarmas: la unidad es la toma, no la pastilla

Fecha: 2026-09-21 · Estado: aceptada · Etapa 0

## Contexto

§4 pide "sin duplicados (`device_id`, `local_time`, `days_of_week`, `active=true`)" y §5
dice "sin duplicar (misma hora y mismos días activos)". Un índice único solo puede comparar
bitmasks iguales: dos alarmas a las 08:00, una con `d = 0b0000001` (lunes) y otra con
`d = 0b0000011` (lunes y martes), chocan el lunes y pasan el índice igual.

## Decisión

Dos capas:

1. **Base**: índice único parcial `alarm_active_slot_key` sobre
   (`device_id`, `local_time`, `days_of_week`) `WHERE active`. Cubre el caso exacto y no
   molesta a las alarmas desactivadas.
2. **Dominio** (etapa 1): se rechaza cualquier alarma activa a la misma hora cuyo bitmask
   solape con otra existente (`d1 & d2 ≠ 0`).

**La unidad es la toma, no la pastilla.** Un horario del pastillero es una casilla física
(día de la semana + período). Si la persona quiere agregar otra pastilla a una hora que ya
tiene recordatorio, el bot (etapa 3) le ofrece sumarla a la etiqueta del recordatorio
existente —"rosa y blanca"— en vez de crear una alarma nueva que competiría por la misma
casilla. La regla de dominio y la conversación cuentan la misma historia: a una hora dada,
un solo recordatorio.

## Consecuencias

- `pill_label` puede terminar describiendo más de una pastilla. Su límite de 60 caracteres
  y la etiqueta corta del firmware (ADR 0012) tienen que aguantarlo.
- El error de solapamiento no es un fallo a mostrar en crudo: es la señal que dispara la
  pregunta "¿querés que le sume la blanca al recordatorio de las 8?".
