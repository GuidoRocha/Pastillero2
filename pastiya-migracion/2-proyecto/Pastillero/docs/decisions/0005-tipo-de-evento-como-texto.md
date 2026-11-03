# 0005 — `device_event.type` es texto, no enum

Fecha: 2026-09-21 · Estado: aceptada · Etapa 0

## Contexto

§7 cierra con: "Un evento desconocido se guarda y se loguea; no rompe el lote". Con un
enum de Postgres eso no se puede cumplir: el `INSERT` falla y se cae el lote entero.

## Decisión

`device_event.type` es `VARCHAR(32)`. Los tipos conocidos
(`alarm_started`, `missed`, `confirmed`, `button_press`, `local_change`, `battery`, `boot`)
son una constante del dominio, y lo que no esté ahí se guarda igual, se loguea con
`device_code` y se ignora a efectos de dominio.

El resto de los estados del sistema —`occurrence.state`, `notification.kind`, `role`,
`channel`, `delivery_status`— sí son enums: los define el backend y no llegan de afuera.

## Consecuencias

- Un firmware nuevo puede mandar un tipo que el backend todavía no conoce sin tirar abajo
  el lote de un pastillero.
- Hay que vigilar el contador de eventos por tipo (§12) para enterarse de tipos
  desconocidos, en vez de esperar a que algo explote.
