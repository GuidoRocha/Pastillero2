# 0007 — Proveedor `fake` para canal, LLM y STT

Fecha: 2026-09-21 · Estado: aceptada · Etapa 0

## Contexto

CLAUDE.md exige que en local `CHANNEL=fake` y `LLM_PROVIDER=fake` funcionen sin ninguna
clave. §9 y §16 solo admiten `gemini | openai` para el LLM y `groq | openai` para la
transcripción.

## Decisión

`fake` es un valor válido de `LLM_PROVIDER` y `STT_PROVIDER`, igual que ya lo era de
`CHANNEL`. Los adapters `fake` graban lo que habrían hecho y devuelven respuestas
deterministas.

`config.ts` exige claves y modelo solo cuando el proveedor es real, y rechaza cualquier
`fake` cuando `NODE_ENV=production`.

`fake` también es un valor del enum `Channel` en la base: los links creados en tests y en
desarrollo local son filas normales y no necesitan un camino aparte.

Los defaults de §16 (`CHANNEL=telegram`, `LLM_PROVIDER=gemini`, `STT_PROVIDER=groq`) no
cambian: son los del producto. `.env.example` usa `fake` porque describe el arranque local.

## Consecuencias

- `git clone` + `docker compose up` levanta el sistema entero sin una sola credencial.
- La prohibición de DeepSeek (§9) sigue igual: `fake` no es un proveedor externo, no manda
  nada a ningún lado.
