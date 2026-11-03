# 0019 — Detalles del outbox, del dedupe y del planner que la spec no fija

Fecha: 2026-09-23 · Estado: aceptada · Etapa 2

## Contexto

Al implementar §6, §8 y §10 aparecieron decisiones chicas que cambian el comportamiento
observable y conviene dejar escritas.

## Decisiones

### Outbox

- **`notification.payload`** (jsonb): el texto ya renderizado y las variables de
  plantilla se congelan al encolar. El envío no vuelve a leer la alarma: si la persona
  editó la etiqueta entre medio, el aviso dice lo que decía cuando pasó.
- **`sendTemplate(link, { name, text, vars }, ttl)`**: la plantilla viaja con su texto.
  WhatsApp (etapa 4) usa `name` + `vars`; Telegram y `fake` mandan `text`. Es la forma
  de cumplir "Telegram renderiza texto plano" (§8) sin que el adapter conozca los textos.
- **Vencimiento**: si al momento de enviar pasó `created_at + ttl_seconds`, la fila
  queda `expired` sin enviarse. Un "está sonando" de hace dos horas no sirve.
- **`failed`**: a los 5 intentos (o al primer error no reintentable: chat inexistente,
  bot bloqueado) la fila queda `failed`, se loguea a nivel `error` y se publica
  `notification.failed` en el bus para métricas/alertas (etapa 5).

### `dedupe_key` (§8) con los sufijos que la spec deja implícitos

| Intent                                             | Clave                                                                                                                         |
| -------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| `ringing`, `confirmed`, `missed`, `late_confirmed` | `kind:occurrence_id:link_id`                                                                                                  |
| `device_down`, `battery_low`                       | `kind:device_id:link_id:YYYY-MM-DD` en `device.tz` (ADR 0013)                                                                 |
| `device_unreachable`                               | `device_unreachable:device_id:link_id:<bucket de 6 h>` — §6: máximo 1 por pastillero cada 6 h, aunque haya varias ocurrencias |
| `device_back`                                      | `kind:device_id:link_id:<instante de la caída>` — cada caída tiene su aviso                                                   |
| `local_change`                                     | `kind:device_id:link_id:<event_id>` — cada cambio tiene su aviso                                                              |

### Ruteo (§8): "cuidador si existe"

"Existe" significa **elegible**: con `optin_at` y sin `BAJA`. Un cuidador dado de baja no
absorbe el `missed` y deja al titular sin aviso.

### Matching (§6) cuando no hay ocurrencia

Se crea en el **slot más cercano** de esa alarma (hoy, ayer o mañana en el calendario
local del pastillero), aunque esté a más de 20 min. Si está lejos, se loguea `warn`
"reloj del pastillero corrido": el `now` del sync lo corrige en el siguiente ciclo.
Alternativa descartada: rechazar el evento, que perdería una toma real.

### Planner (§10) y replanificación

- 25 h desde ahora, en `device.tz`. `every_other_day` se saltea (ADR 0001).
- Cuando cambia el set de alarmas (`local_change` hoy; bot y admin después) se borran
  **todas** las `scheduled` futuras del pastillero y se replanifica en la misma
  transacción. Es más simple que rastrear qué alarmas se tocaron, es idempotente, y las
  ocurrencias pasadas o ya sonando quedan como historial. El watchdog de una borrada
  queda encolado y no encuentra nada: no-op.
- Al arrancar el worker se encola un `plan-occurrences` inmediato (singleton), para que
  un sistema recién levantado no espere a la hora en punto.

### Heartbeat (§10)

`device_down` la primera vez; `flags.down_notified_at` guarda cuándo se avisó por
última vez y el aviso diario se reevalúa a las 24 h. Al primer sync después, `device_back`
y se limpia el flag. Un pastillero que **nunca** hizo sync no está caído: no se instaló.

### Telegram en desarrollo

`TELEGRAM_POLLING=true` usa `getUpdates` en vez del webhook, para trabajar sin túnel.
Rechazado en producción por `config.ts`. Con un webhook registrado, Telegram no entrega
por polling: `npm run telegram:webhook -- delete` primero.

## Consecuencias

- Cambiar un texto en `texts/es-AR.ts` no afecta notificaciones ya encoladas.
- Un `local_change` cada 30 segundos manda un aviso cada 30 segundos: el ruido lo
  controla el firmware (que agrupa cambios), no el backend. Si molesta, se agrega un
  bucket como el de `device_unreachable`.
