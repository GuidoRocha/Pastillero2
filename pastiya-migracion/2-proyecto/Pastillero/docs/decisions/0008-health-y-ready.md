# 0008 — `/health` es liveness, `/ready` chequea dependencias

Fecha: 2026-09-21 · Estado: aceptada · Etapa 0 · **Corrige spec §12**

## Contexto

§12 dice: "`GET /health`: base y pg-boss; `GET /ready`". Eso invierte la convención
habitual, en la que `/health` responde si el proceso vive y `/ready` si puede atender
tráfico. Con la versión de la spec, un orquestador que use `/health` como liveness probe
reiniciaría la app cada vez que la base parpadea, que es justo cuando no hay que
reiniciarla.

## Decisión

- **`GET /health`**: liveness. Responde 200 mientras el proceso esté vivo, sin tocar
  ninguna dependencia. Devuelve `{ status, uptime_s }`.
- **`GET /ready`**: readiness. Corre las sondas registradas —la base ahora, pg-boss desde
  la etapa 2— y responde 200 o 503 con el detalle por sonda.

El healthcheck de docker compose y el monitoreo del homelab apuntan a `/ready`.
La spec §12 queda corregida con una nota a este ADR.

## Consecuencias

- Las sondas son inyectadas (`ReadinessProbe[]`), así que se testean sin base.
- Cada etapa que agregue una dependencia crítica agrega su sonda a `/ready`.
- Ninguna de las dos rutas pide autenticación: no revelan nada más que si el proceso y sus
  dependencias responden.
