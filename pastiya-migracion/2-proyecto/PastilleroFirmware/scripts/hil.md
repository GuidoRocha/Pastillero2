# Recorrido manual contra el backend (HIL)

Espejo de `scripts/device-sim.ts` del backend, para correrlo con el pastillero real contra
`docker compose up` del backend (F2, ADR 0006). Lo corre una persona con la placa; el resultado
(log de la consola + lo que muestra el admin) va pegado en el resumen.

Antes de todo, con `d1mini_test` cargado: `selftest hmac` → `3 de 3 (OK)` (la firma con el
BearSSL del chip coincide con `docs/contract/hmac-test-vectors.md`; si falla, todo va a dar 401).

1. Backend levantado (`docker compose up -d`, `curl localhost:3000/ready`), pastillero
   provisionado en el backend (`npm run provision:device -- --json`). Pastillero con red Wi-Fi
   guardada y hora (NTP). En la consola: `server http://<IP de la PC>:3000` y
   `provision PB-XXXXXX <secretHex>` (reinicia). `net` → provisionado: si.
2. Primer sync (sale solo al reiniciar, o `sync`): log `[net] POST /sync (v=2147483647, boot)
   -> 200`, `[sync] set del servidor v=N` y la hora corregida si difería más de 5 s.
   Anotar `arena X de Y bytes` y el `heap minimo` de `net`.
3. Cargar una alarma desde el bot (o el admin); `sync` → el set llega y se ve con
   `alarm list` (nombre y color separados).
4. Alarma a la hora: `alarm_started` sale en el primer minuto de silencio (no durante las
   ráfagas), `missed` a los 3 min, `confirmed` con CONFIRMAR y después sync `button`. En el
   admin (`/admin/devices/PB-XXXXXX`) aparecen los tres eventos y la toma.
5. Idempotencia (con `d1mini_test`): `resend`, después algo que encole (`ring` y CONFIRMAR, o
   `sync` si la cola ya tiene eventos). En el log: `[test] resend: no compacto ...`, y el mismo
   `POST /events` sale dos veces; la segunda respuesta los trae en `duplicates` (en el log,
   `lote: N fuera de la cola`) y en el admin no hay tomas ni eventos repetidos.
6. Cortar el Wi-Fi durante una alarma y restaurarlo → reintentos a 1, 5, 15 y 60 min (`net`)
   y la cola llega completa y en orden (`queue` vacía al final).
7. CONFIRMAR en reposo con una vinculación pendiente en el bot → `button_press` y la
   vinculación se cierra.
8. Hora corrida a mano (`time set` con 10 min de diferencia) → `401`, sin reintentos en bucle;
   después de `ntp` vuelve a sincronizar.
