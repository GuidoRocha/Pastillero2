# ADR 0009: bit "radio prendida" en el estado guardado

Fecha: 08/11/2026. Estado: parcial (el bit existe; la espera que lo usa todavía no).

## Contexto

Si el chip se cuelga, lo corta el watchdog o se queda sin tensión con la radio prendida (pico de consumo con pilas flojas), al volver arranca y vuelve a prender la radio enseguida: con pilas flojas eso repite el corte y entra en un bucle de reinicios (hallazgos tiempo-6 y hardware-5 de la auditoría del 08/11; ya anotado el 03/11).

## Decisión

`WakeState` guarda `radioWasOn` en el último bit libre del byte de flags (`F_RADIO = 0x80`). Un registro anterior sin el bit se lee como `false`, así que no hace falta migrar nada. Está codificado, decodificado y probado en `test_sync`.

## Lo que falta

En `src/app/app_sync.cpp`: poner el bit en `true` antes de prender la radio y en `false` al terminar; al arrancar, si viene en `true` y el arranque no es CONFIRMAR (reset externo), no reconectar enseguida sino entrar a la espera de reintentos. Con CONFIRMAR no se toca nada: la persona está ahí. Queda para el Claude de la PC porque acá no se compila para el ESP8266.
