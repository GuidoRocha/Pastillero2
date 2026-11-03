# 0020 — Alias del id provisorio de una alarma creada sin Wi-Fi

Fecha: 2026-09-23 · Estado: aceptada · Etapa 3 (ajuste sobre la 1 y la 2) · **Precisa spec §7**

## Contexto

Si el pastillero crea una alarma sin Wi-Fi y suena antes de sincronizar, el lote
encolado trae `local_change` con `i = 30001` y después `alarm_started` con
`alarm = 30001`. Hasta ahora el servidor asignaba un `local_id` fresco al crear (ADR 0016)
y el segundo evento caía como `unknown_alarm`: esa toma se perdía.

## Decisión

- `alarm.provisional_id` (smallint, nullable): el `i` con el que el pastillero creó la
  alarma. Se guarda al crearla desde un `local_change` y no se toca después.
- Único por pastillero **entre las activas** (índice parcial `alarm_active_provisional_key`,
  ADR 0014). Una alarma desactivada libera su provisorio.
- Toda resolución de "la alarma `i` de este pastillero" busca primero por `local_id` y,
  si no hay, por `provisional_id` activo: la reconciliación de `local_change`
  (`reconcileLocalChange`), el matching de eventos de toma (`findAlarm`) y, en adelante,
  cualquier referencia que venga del firmware.
- El set compacto del sync sigue mandando solo `local_id`: el pastillero adopta el real
  en el primer sync y desde ahí usa ese.

**Regla de contrato para el firmware** (spec §7): los provisorios son ≥ 30000 y no se
repiten hasta el próximo sync exitoso. Un solo `local_change` al salir del modo
configuración, con el set completo.

## Consecuencias

- Un lote `[local_change(i=30001), alarm_started(alarm=30001)]` produce una alarma con
  `local_id` real y `provisional_id = 30001`, y la toma queda `ringing`. Cubierto por
  `tests/integration/provisional-alias.test.ts` con ese lote exacto.
- Si el firmware reusara un provisorio de una alarma activa para otra distinta, el
  servidor lo tomaría como edición de la primera. Es la regla de contrato la que lo
  impide; el servidor no puede distinguirlo.
- El alias no se limpia: mientras la alarma esté activa, `30001` la sigue nombrando. Es
  inocuo porque el firmware deja de usarlo después del sync.

## Alternativas descartadas

- **Rechazar eventos con `i` desconocido** (comportamiento anterior): pierde tomas reales.
- **Que el servidor adopte el provisorio como `local_id`**: rompe la monotonía de
  ADR 0011 y choca entre pastilleros reiniciados.
