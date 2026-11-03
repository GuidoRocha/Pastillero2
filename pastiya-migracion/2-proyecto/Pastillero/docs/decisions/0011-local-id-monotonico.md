# 0011 — `local_id` no se reutiliza nunca

Fecha: 2026-09-21 · Estado: aceptada · Etapa 0

## Contexto

`alarm.local_id` es el id corto que ve el firmware y que viaja en cada evento
(`{"type": "alarm_started", "alarm": 1}`). El pastillero encola eventos cuando no tiene
Wi-Fi (§14) y los manda cuando vuelve. Si en el medio se borró la alarma 1 y se creó otra
que reutiliza el id, un evento viejo se aplicaría sobre una alarma que no le corresponde:
una toma confirmada de la pastilla equivocada.

## Decisión

`device.next_local_id` es un contador monotónico que arranca en 1. Cada alarma nueva toma
el valor actual y lo incrementa, dentro de la misma transacción. Los `local_id` liberados
no vuelven a usarse.

## Consecuencias

- El tipo es `SMALLINT`: el tope son 32767 alarmas creadas a lo largo de la vida de un
  pastillero. A un puñado de cambios por mes no se alcanza nunca; si alguna vez se
  acercara, se rota el pastillero o se amplía el tipo.
- El matching de eventos con ocurrencias (§6) puede confiar en que un `local_id` identifica
  una sola alarma para siempre.
- Los `local_id` que ve el firmware no son consecutivos después de unos cuantos borrados.
  No importa: el firmware solo los compara, no los cuenta.
