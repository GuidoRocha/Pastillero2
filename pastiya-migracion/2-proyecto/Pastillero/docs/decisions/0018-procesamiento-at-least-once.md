# 0018 — Procesamiento at-least-once de eventos y outbox transaccional

Fecha: 2026-09-23 · Estado: aceptada · Etapa 2 · **Precisa spec §6, §8 y §10**

## Contexto

En la etapa 1 los efectos de un evento se disparaban desde un bus en memoria
publicado después del commit. Eso sirve como fan-out, no como garantía: si el proceso
se cae entre el commit del evento y el handler, una ocurrencia no cambia de estado y
nadie recibe el "no la tomó". Con datos de salud, "a veces se pierde" no es aceptable.

## Decisión

**El bus queda para lo que no necesita garantía** (métricas, la etapa 3 escuchando
`button_press`). **Todo lo que tiene que pasar sí o sí se escribe en la misma
transacción que marca el evento como procesado.**

### Eventos de dispositivo

`device_event` gana `processed_at`, `process_attempts` y `process_error`.

```
request:  por cada evento del lote
  tx1  INSERT ... ON CONFLICT DO NOTHING  →  duplicado: `duplicates`, listo
       commit                              →  el pastillero puede dar el evento por entregado
  tx2  SELECT ... FOR UPDATE del evento
       handler: ocurrencia + fila del outbox + job de pg-boss (`send({ db: tx })`)
       processed_at = now()
       commit
```

| Qué pasa en tx2                           | Resultado                                                                                                       |
| ----------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| Handler OK                                | `processed_at` seteado, efectos y jobs commiteados juntos                                                       |
| Payload inválido o `AppError` del handler | `processed_at` + `process_error`: guardado, sin efecto, en `rejected`. No se reintenta basura                   |
| Error inesperado (base, bug)              | Rollback de tx2; el evento queda `accepted` sin `processed_at`; `process_attempts` sube fuera de la transacción |

**Sweeper** (`event-sweeper`, cada minuto): toma los eventos sin `processed_at` más
viejos de 60 s y con menos de 10 intentos y los reprocesa con `processStoredEvent`, la
misma función que usa el request. El `FOR UPDATE` evita pisarse con un request en
curso: si otro lo está procesando, espera el lock y lo encuentra ya procesado. A los 10
intentos deja de reintentar y grita `error` en el log: eso es lo que el admin mira.

El pastillero **no** necesita reintentar: un evento aceptado se procesa aunque el
proceso se caiga, tarde o temprano.

### Outbox y jobs

- La fila de `notification` se escribe en la misma transacción que la transición de
  estado, con `INSERT ... ON CONFLICT (dedupe_key) DO NOTHING RETURNING id`. Nunca
  desde el bus.
- El job `notification-sender` y los jobs por ocurrencia (`missed-fallback`,
  `occurrence-watchdog`) se encolan con `sendInTx(tx, …)`, que usa el adapter de Prisma
  de pg-boss: **si la transacción no commitea, el job no existe** (verificado en
  `tests/integration/pgboss.test.ts`).
- Colas con política `short` de pg-boss: un solo job por (cola, `singletonKey`) en
  estado `created`. Reprocesar un evento no encola un segundo fallback para la misma
  ocurrencia.
- `battery-check` no es un job: corre dentro de la transacción del `sync`.

### Idempotencia, que hace inocuo reprocesar

- La máquina de estados trata un evento repetido o fuera de orden como no-op.
- El `dedupe_key` del outbox descarta la segunda escritura.
- El `singletonKey` descarta el segundo job.

## Consecuencias

- Un handler tiene que **validar antes de escribir**: un `AppError` marca el evento
  procesado sin deshacer nada, así que no puede haber escrito a medias.
- Los handlers corren dos veces en el peor caso (request + sweeper); tienen que ser
  idempotentes. Los tests e2e reenvían todos los lotes y verifican cero duplicados.
- `WORKER_ENABLED=false` deja un proceso que solo atiende HTTP: los eventos quedan
  procesados por tx2 inline igual, pero nadie corre el sweeper ni manda notificaciones
  hasta que un worker levante. Es lo esperado para separar roles.
- Un evento que agota 10 intentos queda visible con `countStuckEvents` (admin, etapa 5).

## Alternativas descartadas

- **Bus después del commit para los efectos** (etapa 1): la ventana de pérdida que
  motiva esta ADR.
- **Todo en una sola transacción, insert y efectos**: si el efecto falla por algo
  transitorio, el evento no se guarda y depende del reintento del pastillero, que
  puede no llegar nunca (cola perdida, reboot).
- **Barrido periódico de ocurrencias sin jobs por ocurrencia**: más simple, pero pierde
  la precisión de "+5 min exactos" y la spec §10 pide jobs con delay.
