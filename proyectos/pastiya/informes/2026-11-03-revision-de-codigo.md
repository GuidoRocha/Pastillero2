# Revisión de código de PastiYa (03/11/2026)

Dos revisores independientes leyeron el firmware y el servidor de la copia sin secretos. Los tres hallazgos más graves se verificaron a mano contra el código. Los parches están en [parches/](parches/) y no se aplicaron al sistema real: los decide y los aplica el Claude de la PC.

**Pruebas:** el firmware pasa sus 191 pruebas nativas, y con los parches de `src/core` pasa 191 más 3 nuevas. Las partes de `src/app` no se pudieron compilar para el ESP8266. El servidor pasa `npm run check` con 419 pruebas, y con los 12 arreglos pasa 423. `test:int` no se corrió porque necesita la base.

## Prioridad alta

| Hallazgo | Dónde | Qué pasa | Arreglo |
| --- | --- | --- | --- |
| Doble dosis | `PastilleroFirmware/src/core/sleep_plan.cpp:42-47` | Una toma que vence mientras otra suena sin confirmar suena apenas se confirma la primera, sin tope de atraso. Ejemplo: la de las 8 se confirma a las 21:30 y arranca enseguida la de las 20 | Tope `BUSY_LATE_MAX_S = 3600` en `config.h`; el valor lo decide el dueño. Está en `firmware-arreglos.patch` |
| Webhook de Telegram abierto | `Pastillero/src/modules/channels/inbound.ts:70-77` | Solo controla el secreto si hay uno configurado, y la plantilla lo trae vacío. Cualquiera que llegue al puerto puede hacerse pasar por Telegram | No registrar la ruta con polling o sin secreto, y comparar en tiempo constante |
| El polling pierde mensajes | `Pastillero/src/modules/channels/inbound.ts:104-114` | El mensaje se da por recibido antes de guardarlo; si la base falla, se pierde | Mover `offset = update.update_id + 1` después de guardar |

## Prioridad media

| Hallazgo | Dónde | Recomendación |
| --- | --- | --- |
| Bucle de reinicios si se cuelga con la radio prendida | `src/app/app_sync.cpp`, `src/core/wake_state.cpp` | Aplicar: bit nuevo en la memoria RTC y espera antes de reintentar (en el parche) |
| Sin hora no suena nada y no avisa | `src/app/app.cpp:450, 491-502` | Preguntar al dueño si acepta dos bips a cualquier hora |
| La alarma sin tope agota las pilas en unas 40 h | `src/app/ring.cpp:130-132` | Apagar la luz del LCD en el silencio después de 30 min, con OK del dueño |
| Respuestas HTTP sin firma y `now` del servidor sin límite | `src/app/app_sync.cpp:405-416` | Descartar un `now` corrido más de 360 s |
| Los tests nativos no compilan en Linux | `src/core/pill_label.h:11` | Flag `-DUNITY_EXCLUDE_LIMITS_H` en `platformio.ini` |
| "PILAS BAJAS" casi no se ve | `src/app/app.cpp:762-773` | Mostrarlo 6 s después de confirmar |
| Nadie se entera si se suma otra persona | `conversation/service.ts:564-633` | Avisos por el outbox dentro de la transacción |
| Audios sin consentimiento van a Groq | `conversation/service.ts:189-217` | No transcribir sin vínculo y sin "Acepto" |
| Avisos perdidos si internet cae más de 7,5 a 15 min | `notifications/sender.ts` | Reintento cada 5 min mientras el aviso siga vigente |
| Dos servidores leyendo el bot no se notan | `channels/inbound.ts:111-114` | Detectar el 409 y poner `/ready` en 503 |
| Botones de Telegram quedan "cargando" | `channels/telegram/adapter.ts` | Llamar a `answerCallbackQuery` |
| El consentimiento promete cifrado que no existe | `texts/es-AR.ts:20, 86, 220-221` | Texto nuevo, con OK del dueño |

## Prioridad baja

- **Firmware:** "Apretá CONFIRMAR" si se aprieta otro botón mientras suena; la cola de eventos escrita en una sola operación; cerrar el tramo ocupado tras un CONFIRMAR durante "Tomada"; deriva del reloj sin red y zona horaria fija, para una v2.
- **Servidor:** aviso cuando vence la vinculación; log de `event_id` repetido; borrado de datos de salud viejos; `trustProxy` y límite del mapa de IPs.
