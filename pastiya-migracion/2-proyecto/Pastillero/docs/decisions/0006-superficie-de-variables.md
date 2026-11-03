# 0006 — Variables de entorno en tres bloques

Fecha: 2026-09-21 · Estado: aceptada · Etapa 0

## Contexto

§16 documenta los defaults de comportamiento, pero no la superficie completa de
configuración: faltaban la base de datos, el puerto, los tokens del canal, las claves de
IA y los secretos de seguridad.

## Decisión

`src/config.ts` valida todo el entorno con zod al arrancar y agrupa las variables en tres
bloques, más los defaults de §16:

1. **Infraestructura**: `NODE_ENV`, `PORT`, `HOST`, `LOG_LEVEL`, `DATABASE_URL`,
   `TEST_DATABASE_URL`, `PUBLIC_BASE_URL`, `DEFAULT_TZ`, `ADMIN_TOKEN`,
   `DEVICE_SECRET_KEK`, `SENTRY_DSN`.
2. **Canal**: `CHANNEL`, `TELEGRAM_BOT_TOKEN`, `TELEGRAM_WEBHOOK_SECRET`,
   `META_PHONE_NUMBER_ID`, `META_WABA_ID`, `META_ACCESS_TOKEN`, `META_APP_SECRET`,
   `META_VERIFY_TOKEN`, `META_GRAPH_VERSION` (renombradas en la etapa 4, ADR 0022).
3. **IA**: `LLM_PROVIDER`, `LLM_MODEL`, `LLM_MIN_CONFIDENCE`, `STT_PROVIDER`, `STT_MODEL`,
   `GEMINI_API_KEY`, `OPENAI_API_KEY`, `GROQ_API_KEY`, `AI_LLM_DAILY_CAP`,
   `AI_AUDIO_DAILY_MINUTES_CAP`.

Reglas transversales:

- Una variable vacía (`FOO=`) vale lo mismo que una ausente.
- Cada credencial se exige solo si el proveedor que la usa está activo.
- El error de arranque enumera **todos** los problemas, no el primero, para que arreglar
  el `.env` lleve un intento.
- En `NODE_ENV=production` se exige `ADMIN_TOKEN` y se rechazan los proveedores `fake`.

Las constantes de §7 y §10 que la spec fija como valores duros (ventana de 300 s del HMAC,
vida del nonce, rate limit por dispositivo, retención de `inbound_message.raw`) **no** son
variables de entorno: viven como constantes del dominio en la etapa que las usa. Menos
superficie de configuración que documentar y que alguien pueda romper.

## Consecuencias

- `.env.example` es la documentación operativa de esta decisión y hay que actualizarlo con
  cada variable nueva.
- Los tests construyen la config con `loadConfig(env)` explícito, sin tocar `process.env`.
