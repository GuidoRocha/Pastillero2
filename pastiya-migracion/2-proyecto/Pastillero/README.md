# Pastillero inteligente — backend

El cerebro de un pastillero para adultos mayores: recibe los eventos del dispositivo,
guarda las alarmas, manda las notificaciones por WhatsApp o Telegram, aloja el bot con IA
y vigila que nada falle en silencio.

Estado y guía de demo en una página: [`docs/estado.md`](docs/estado.md). Cambios por versión en
[`CHANGELOG.md`](CHANGELOG.md).

La especificación completa está en [`docs/spec.md`](docs/spec.md) y manda sobre cualquier
suposición. Las decisiones que la spec no cubría están en
[`docs/decisions/`](docs/decisions/).

**Estado: etapa 3 (conversación e IA) terminada.** Base, API de dispositivos con HMAC y
simulador (etapas 0 y 1), ciclo de cada toma con jobs de pg-boss y notificaciones (etapa
2), y ahora el bot: vinculación por código y botón, consentimiento, creación, cambio y
borrado de recordatorios por texto o audio con confirmación por botón, LLM y transcripción
detrás de interfaces con `fake`, y un eval con umbrales. **Etapa 4 (WhatsApp Cloud API)
implementada**: adapter sobre la Graph API, webhook firmado, plantillas utility, ventana de
24 h, estados de entrega, BSUID y topes de costo; el criterio de §15 sobre el número de
prueba de Meta se corre a mano (runbook §13). **Etapa 5 (operación) implementada**: panel
`/admin` con "no me llegó", reenvío y provisioning, `/admin/metrics`, retención, olvido de
un número, backups cifrados con restore verificable, Sentry y alertas diarias, hardening y
rotación de la KEK. Las cinco etapas de la spec están cubiertas; el criterio de §15 de la
etapa 5 (runbook de punta a punta en el homelab y restore) se corre a mano.

## Arrancar en local

Requisitos: Node.js 22 y Docker.

```bash
cp .env.example .env
```

Completar en el `.env` los dos valores que no tienen default:

```bash
# contraseña de la base local (la elegís vos, es solo para tu máquina)
openssl rand -base64 18
# clave maestra para cifrar el secreto de cada pastillero: 32 bytes en base64
openssl rand -base64 32
```

`POSTGRES_PASSWORD` tiene que coincidir con la que va en `DATABASE_URL`. Con `CHANNEL=fake`
y `LLM_PROVIDER=fake` (los valores del ejemplo) el sistema levanta sin ninguna credencial de
servicio externo.

### Todo en docker

```bash
docker compose up -d
```

Levanta la base y la app; las migraciones se aplican solas al arrancar el contenedor.
Para comprobarlo:

```bash
curl -s localhost:3000/health && curl -s localhost:3000/ready
```

### Con recarga, contra la base de docker

```bash
docker compose up -d postgres
npm install
npm run db:deploy
npm run dev
```

## Comandos

| Comando                                                                                              | Qué hace                                                                                                                                                             |
| ---------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `npm run dev`                                                                                        | App con recarga, contra la base de docker compose                                                                                                                    |
| `npm run check`                                                                                      | Typecheck + lint + formato + tests unitarios. Es lo que corre CI                                                                                                     |
| `npm test`                                                                                           | Tests unitarios (Vitest)                                                                                                                                             |
| `npm run test:int`                                                                                   | Tests de integración contra Postgres                                                                                                                                 |
| `npm run db:migrate`                                                                                 | Crea una migración a partir de los cambios en `schema.prisma`                                                                                                        |
| `npm run db:deploy`                                                                                  | Aplica las migraciones pendientes, sin generar ninguna                                                                                                               |
| `npm run db:studio`                                                                                  | Explorador de la base                                                                                                                                                |
| `npm run provision:device`                                                                           | Genera código y secreto de un pastillero nuevo; el secreto se muestra una sola vez                                                                                   |
| `npm run sim:device -- --code PB-XXXXXX --secret <hex> --time-scale 60`                              | Simulador de pastillero contra la API real                                                                                                                           |
| `npm run sim:web`                                                                                    | Simulador web en http://127.0.0.1:4100: el pastillero, controles de prueba, avisos a los contactos y varios testers a la vez (solo desarrollo)                       |
| `npm run link:contact -- --code PB-XXXXXX --channel telegram --external-id <chat id> --role primary` | Vincula un contacto a mano (hasta que exista el pairing)                                                                                                             |
| `npm run telegram:webhook -- set\|info\|delete`                                                      | Administra el webhook del bot de Telegram                                                                                                                            |
| `npm run wa:templates -- create\|status\|check`                                                      | Plantillas de WhatsApp en la WABA: crear, ver estado, verificar contra `texts/es-AR.ts`                                                                              |
| `npm run wa:webhook -- subscribe\|status`                                                            | Suscribe la app a los webhooks de la WABA                                                                                                                            |
| `node scripts/whatsapp-plantillas.mjs [--estado\|--enviar]`                                          | Sin dependencias: imprime los payloads de las 11 plantillas (dry-run); `--enviar` las crea, `--estado` las lista. Guía: `docs/whatsapp-listo-para-usar.md`           |
| `npm run wa:send-test -- --to <E.164> --template <nombre>`                                           | Manda una plantilla a un número de prueba                                                                                                                            |
| `npm run link:device -- --code PB-XXXXXX --bot <usuario del bot>`                                    | Imprime el deep link de Telegram que vincula ese pastillero con un toque (sin red ni base, ADR 0029)                                                                 |
| `npm run forget:link -- --channel <c> --external-id <id> [--yes]`                                    | Borra un número y sus datos, con auditoría (spec §11)                                                                                                                |
| `NEW_KEK=<base64> npm run rotate:kek`                                                                | Re-cifra el secreto de cada pastillero con una KEK nueva                                                                                                             |
| `npm run reset:device -- --code PB-XXXXXX [--yes]`                                                   | Pastillero que se da de baja o cambia de dueño: desvincula, desactiva alarmas, sube la versión; conserva código y secreto                                            |
| `npm run reset:spam -- --chat-suffix <dígitos> [--channel telegram\|whatsapp\|fake]`                 | Destraba un número sin vincular que pasó el tope de 8 mensajes por hora: deja de contar sus mensajes, sin borrar nada (ADR 0030)                                     |
| `scripts/backup.sh` / `scripts/restore.sh <archivo>`                                                 | Backup cifrado con `age` y restore de verificación en una base aparte                                                                                                |
| `npm run eval:ai -- --strict -v [--resume <archivo>]`                                                | Corre `eval/cases.jsonl` contra el LLM configurado y exige los umbrales de §9; con proveedor real hace pausas, reintenta los 429 y deja cada caso en `eval/results/` |
| `npm run eval:stt`                                                                                   | Transcribe `eval/audio/` con el STT configurado: WER contra el texto real y JSON de cada transcripción                                                               |
| `npm run ai:smoke`                                                                                   | Una llamada real a cada proveedor: el modelo existe, salida estructurada, una transcripción                                                                          |
| `npm run e2e:real`                                                                                   | Recorrido de §15 con IA real y canal fake, hasta que el simulador recibe las alarmas; verifica los topes y reporta latencia, tokens y costo                          |

`npm run check` no necesita la base levantada; `npm run test:int` sí.

## Estructura

```
src/
  app.ts          armado de Fastify, manejo de errores
  server.ts       arranque del proceso y apagado ordenado
  config.ts       entorno tipado con zod; falla al arrancar si falta algo
  modules/
    alarms/         dominio puro: bitmask, período, "cada X h", etiqueta corta, LWW, ids
    devices/        HMAC, rate limit, provisioning, sync, events (at-least-once), sweeper
    occurrences/    máquina de estados de §6, matching, planner, watchdogs
    notifications/  routing de §8, outbox, sender con backoff
    channels/       ChannelAdapter, fake, Telegram, WhatsApp Cloud API (webhook firmado, plantillas, estados)
    admin/          panel /admin (HTML + JSON), "no me llegó", reenvío, provisioning, olvido
    conversation/   reducer puro por link, slot filling, referencias, comandos en tx
    ai/             LlmClient (fake, Gemini, OpenAI), SttClient (fake, Groq, OpenAI), ffmpeg, eval
    watchdog/       heartbeat y registro de jobs de pg-boss
    health/         /health y /ready
  shared/         errores, logger, tiempo, ids, enmascarado, cliente Prisma
  texts/es-AR.ts  todos los textos que ve la persona
prisma/           schema y migraciones versionadas
scripts/          simulador, provisioning, eval, WhatsApp, olvido, rotación de KEK, backup y restore
tests/unit/       lógica pura y rutas, sin base
tests/integration/ contra Postgres real
docs/             spec, ADRs, runbook, plantillas
```

La carpeta `admin` aparece en la etapa 5.

## Probar un pastillero sin hardware

```bash
docker compose up -d
npm run provision:device
```

Copiar el código y el secreto que imprime, y correr el simulador acelerado (1 segundo
real = 1 minuto simulado):

```bash
npm run sim:device -- --code PB-XXXXXX --secret <hex> --time-scale 60
```

Teclas: `c` confirmar / botón · `o` cortar y reconectar el Wi-Fi (los eventos se encolan y
salen al volver) · `e` editar una alarma en el pastillero (`local_change`) · `n` crear una
alarma local · `r` reenviar el último lote (vuelve todo como `duplicates`) · `s` sync ·
`l` pilas bajas · `q` salir. Detalle en [`docs/runbook.md`](docs/runbook.md) §8.

Para ver las notificaciones, vinculá un contacto (`npm run link:contact`) y creá una
alarma desde el simulador (`n`): al sonar llega "está sonando", a los 3 minutos sin `c`
llega "no confirmó", y si confirmás después, "al final la tomó". Con `CHANNEL=fake` los
envíos quedan en la tabla `notification` (`delivery_status = sent`); con Telegram real,
en el chat. Pasos para Telegram en [`docs/runbook.md`](docs/runbook.md) §10.

El contrato HMAC para el firmware está en [`docs/hmac-test-vectors.md`](docs/hmac-test-vectors.md).

## Reglas que no se negocian

- Ninguna alarma se crea, modifica ni borra sin que la persona toque un botón de
  confirmación. El LLM interpreta; nunca escribe en la base.
- Eventos idempotentes por `event_id`, notificaciones idempotentes por `dedupe_key`.
- El servidor nunca ordena sonar: el pastillero es autónomo y solo sincroniza por versión.
- Sin `optin_at` no sale ninguna notificación. `BAJA`/`STOP` se respeta siempre.
- Secretos solo por variables de entorno. Nunca en código, tests, fixtures ni logs, y
  nunca el número de teléfono completo en un log.

## Operación

[`docs/runbook.md`](docs/runbook.md): arranque, migraciones, despliegue con Cloudflare
Tunnel, y qué mirar cuando algo falla.
