# 0007 — Cambios de contrato pendientes (pedidos al backend)

Fecha: 2026-10-28. Estado: **pendiente** (los decide y versiona el backend; el firmware no los
adapta por su cuenta, CLAUDE.md regla 4).

Salieron de la revisión de F2. Ninguno bloquea la prueba de mañana: hoy no pasan con el uso que
hace el bot.

## 1. Tope de 32 alarmas activas y sin `every_other_day` en el set de `/sync`

- **Qué pasa:** `toCompactSet` (backend `src/modules/alarms/compact.ts`) manda todas las activas
  sin tope; `MAX_ALARMS_PER_DEVICE = 32` (`schemas.ts`) solo se aplica al `local_change`. Una
  alarma `every_other_day` sale con `d = 0` (`validation.ts` lo permite).
- **Efecto en el pastillero:** el set no se puede representar (más de 32, o activa sin días): el
  firmware no lo aplica (`set del servidor invalido` en `net`) y queda con el anterior. Con más
  de ~40 alarmas la respuesta pasa de 3072 bytes y cada sync falla (y tampoco toma `now`).
- **Pedido:** que el backend no deje pasar de 32 activas por pastillero, y que `toCompactSet` no
  mande alarmas que el pastillero no puede hacer sonar (o que el contrato defina cómo).

## 2. `button_press` viejo cerrando un pairing nuevo

- **Qué pasa:** cada CONFIRMAR en reposo encola un `button_press` (nunca se descarta un evento).
  Un pastillero que estuvo horas sin Wi-Fi los manda todos juntos al reconectar, y
  `events.ts` llama a `confirmOnButton(ctx.tx, ctx.device, ctx.now)` con la hora de llegada.
- **Efecto:** una pulsación de hace horas puede cerrar un pairing que alguien abrió recién en el
  bot, sin pulsación física.
- **Pedido:** usar `ctx.deviceTs` y aceptar la pulsación solo si cae dentro de la ventana del
  pairing (`creado <= ts <= expires_at`).
