# Pastillero inteligente — backend ("el cerebro")

Este repo es el sistema central de un pastillero inteligente para adultos mayores: recibe eventos de los pastilleros (ESP8266), guarda alarmas, envía notificaciones por WhatsApp (Telegram en desarrollo), aloja el bot con IA y vigila que nada falle en silencio. La especificación completa está en @docs/spec.md y manda sobre cualquier suposición tuya. Leela entera antes de tocar código.

## Cómo trabajar

1. **Plan antes de código.** Para cada etapa (spec §15) proponé un plan corto: archivos a crear, esquema de datos afectado, tests que vas a escribir. Esperá el OK solo si el plan cambia una decisión de la spec; si no, avanzá.
2. **Una feature por vez, chica y verificable.** Cada tarea termina con tests en verde, `npm run check` limpio y un resumen de qué cambió y qué falta.
3. **La spec decide.** Si algo no está cubierto, elegí la opción más simple, anotala en `docs/decisions/NNNN-titulo.md` (contexto, decisión, alternativas) y avisala en el resumen. No te frenes por decisiones menores.
4. **Preguntá solo cuando estés bloqueado de verdad**: credenciales, acceso a servicios, o una regla de negocio contradictoria. Nunca inventes tokens, números ni datos de prueba que parezcan reales.
5. **Nada de servicios reales simulados a mano.** Todo lo externo (WhatsApp, Telegram, LLM, STT) va detrás de una interfaz con un adapter `fake` para tests. En local, `CHANNEL=fake` y `LLM_PROVIDER=fake` tienen que funcionar sin claves.
6. **No degrades reglas duras** (abajo) para que un test pase.

## Stack y comandos

Node.js LTS · TypeScript strict · Fastify · Prisma + PostgreSQL 16 · pg-boss · zod · luxon · pino · Vitest · ESLint + Prettier · Docker Compose.

Scripts que tienen que existir en `package.json` (crealos en la etapa 0 y mantenelos):

- `npm run dev` — app con recarga, contra la base de docker compose
- `npm run check` — typecheck + lint + tests (lo que corre CI)
- `npm test` — Vitest; `npm run test:int` — tests de integración contra Postgres
- `npm run db:migrate` / `npm run db:studio`
- `npm run sim:device -- --code PB-XXXXXX --time-scale 60` — simulador de pastillero
- `npm run eval:ai` — corre `eval/cases.jsonl`
- `docker compose up -d` — app + postgres

## Convenciones

- Código, identificadores, commits y nombres de archivo en inglés. Textos que ve el usuario en español rioplatense (voseo), todos en `src/texts/es-AR.ts`. Docs y ADRs en español.
- Módulos según la estructura de spec §3. Lógica de dominio (alarmas, ocurrencias, routing, HMAC, slot filling) en funciones puras sin acceso a base, testeadas al 100 % de las reglas. Prisma solo en repositorios; Fastify solo en rutas.
- Validación con zod en cada borde: webhooks, API de dispositivos, admin, salida del LLM y variables de entorno (`src/config.ts` falla al arrancar si falta algo).
- Errores: clases tipadas por módulo; nunca `catch` vacío; loguear con contexto (`request_id`, `device_code`, `link_id`), nunca el número completo de teléfono ni secretos.
- Fechas: instantes en UTC; horas de alarma como hora de pared + zona IANA; sin `new Date()` sueltos en el dominio (inyectar un `Clock` para poder testear tiempos).
- Commits: Conventional Commits (`feat(devices): …`). Cambios de esquema siempre con migración de Prisma versionada, nunca `db push` en producción.
- Actualizá `.env.example`, `README.md` y `docs/runbook.md` cuando agregues una variable, un comando o un paso operativo.

## Reglas duras (no se negocian en ningún PR)

- Ninguna alarma se crea, modifica ni borra sin confirmación explícita del usuario por botón. El LLM nunca escribe en la base ni decide solo.
- Eventos de dispositivo idempotentes por `event_id`; notificaciones idempotentes por `dedupe_key`. Un reintento nunca duplica un efecto.
- El servidor nunca "ordena sonar": el pastillero es autónomo y solo sincroniza por versión.
- Todas las rutas `/api/v1/devices/*` exigen HMAC con timestamp y nonce (spec §7).
- El LLM no se invoca para notificaciones, taps de botón ni selecciones de lista.
- Proveedores permitidos: Gemini u OpenAI para el LLM; Groq u OpenAI para transcripción. DeepSeek queda fuera por residencia de datos. Nada de librerías no oficiales de WhatsApp.
- Sin `optin_at` no sale ninguna notificación. `BAJA`/`STOP` se respeta siempre.
- Secretos solo por env; nunca en código, tests, fixtures ni logs.

## Definición de terminado

- Tests unitarios de la lógica nueva y, si toca base o canal, un test de integración.
- `npm run check` en verde y CI en verde.
- Textos nuevos en `texts/es-AR.ts`, no inline.
- Docs al día: spec (si cambió una regla, con ADR), `.env.example`, README, runbook.
- Resumen final con: qué se hizo, cómo probarlo a mano (comandos), decisiones tomadas, pendientes.

## Etapas

Seguí el orden de spec §15: 0 Base → 1 Dispositivos → 2 Tomas y notificaciones → 3 Conversación e IA → 4 WhatsApp → 5 Operación. No arranques una etapa hasta que la anterior cumpla su criterio de aceptación.
