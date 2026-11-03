#!/bin/sh
# Aplica las migraciones pendientes y despues arranca el proceso.
#
# `migrate deploy` solo corre migraciones ya versionadas: nunca genera ni
# modifica una (CLAUDE.md: nada de `db push` en produccion). Es idempotente,
# asi que reiniciar el contenedor no hace nada raro.
#
# Para correrlas a mano, sin levantar la app:
#   docker compose run --rm app npx prisma migrate deploy
set -eu

if [ "${RUN_MIGRATIONS:-true}" = "true" ]; then
  echo "entrypoint: aplicando migraciones pendientes"
  npx prisma migrate deploy
else
  echo "entrypoint: RUN_MIGRATIONS=false, se saltean las migraciones"
fi

exec "$@"
