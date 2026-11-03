# 0015 — Dedupe de mensajes entrantes por (canal, chat, mensaje)

Fecha: 2026-09-21 · Revisada: 2026-09-22 · Estado: aceptada · Etapa 0 · **Corrige spec §4 y §8**

## Contexto

§4 pedía `inbound_message.external_message_id` único a secas, para deduplicar webhooks. En
WhatsApp el `wamid` ya es globalmente único. En Telegram, `message_id` es único **por
chat**: dos personas distintas generan el mismo número y el segundo mensaje se descartaría
como duplicado.

La primera versión de esta ADR resolvía el problema haciendo que cada adapter fabricara un
id compuesto (`${chat_id}:${message_id}`) dentro de la misma columna. Funcionaba, pero
escondía la estructura real del dato en una convención de strings que cada adapter tenía
que conocer y respetar.

## Decisión

La clave de dedupe es explícita y compuesta:

```
UNIQUE (channel, external_chat_id, external_message_id)
```

- `external_chat_id`: el chat o conversación de origen. Chat id en Telegram, teléfono
  E.164 en WhatsApp, un id propio en `fake`.
- `external_message_id`: el id del mensaje **dentro de ese chat**, tal como lo entrega el
  canal, sin transformar. `message_id` en Telegram, `wamid` en WhatsApp.

`NormalizedInbound` (§8) lleva los dos campos por separado. Ningún adapter compone ni
parsea ids.

Migración: `20260922100000_inbound_message_composite_key`. Sin filas existentes, el
backfill es un no-op.

## Consecuencias

- Un adapter nuevo solo tiene que rellenar los dos campos con lo que el canal le da.
- Buscar los mensajes de un chat es una consulta directa por `external_chat_id`; antes
  había que hacer `LIKE 'chat:%'`.
- Es un campo más en la fila. A cambio no hay convención implícita que romper.

## Alternativas descartadas

- **Id compuesto en una sola columna** (versión anterior de esta ADR): convención de
  strings repartida entre adapters; difícil de consultar y fácil de romper en silencio.
- **Único solo por `external_message_id`** (texto original de §4): pierde mensajes de
  Telegram.
