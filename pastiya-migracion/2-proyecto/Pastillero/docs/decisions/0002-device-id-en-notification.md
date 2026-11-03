# 0002 — `notification.device_id` explícito

Fecha: 2026-09-21 · Estado: aceptada · Etapa 0

## Contexto

La spec §8 define `dedupe_key = ${kind}:${occurrence_id ?? device_id}:${link_id}`, pero
la tabla `notification` de §4 no tiene `device_id`: solo `link_id` y `occurrence_id`.
Para `device_down`, `battery_low` y `device_unreachable` no hay ocurrencia, así que la
clave necesita el pastillero.

## Decisión

`notification.device_id` es una columna `NOT NULL` con FK a `device`.

## Consecuencias

- Armar el `dedupe_key` no requiere leer el link primero.
- El admin (§13) lista las notificaciones de un pastillero con un índice
  (`device_id`, `created_at`), sin join.
- Es dato redundante: el link ya apunta al device. Quien escriba una notificación tiene
  que usar el `device_id` del link, no otro. Lo garantiza el repositorio, no la base.

## Alternativas descartadas

- **Derivarlo del link en cada escritura**: una consulta extra en el camino caliente del
  outbox y un join en cada pantalla del admin.
