#!/usr/bin/env bash
# Restore de un backup cifrado (runbook §14). Por defecto restaura en una base de
# verificacion aparte y cuenta filas, sin tocar la base de produccion.
#
#   scripts/restore.sh backups/pastillero-20260924T040000Z.dump.age            # -> base pastillero_restore
#   RESTORE_DB=pastillero scripts/restore.sh <archivo>                          # restore real (pide confirmacion)
#
# Variables:
#   BACKUP_AGE_IDENTITY  (obligatoria) archivo con la clave privada age (AGE-SECRET-KEY-...)
#   RESTORE_DB           (default pastillero_restore) base destino; se crea si no existe
#   POSTGRES_USER        (default pastillero)
set -euo pipefail

cd "$(dirname "$0")/.."
if [[ -f .env ]]; then
  while IFS='=' read -r key value; do
    case "$key" in
      BACKUP_AGE_IDENTITY|POSTGRES_USER|POSTGRES_DB)
        [[ -z "${!key:-}" ]] && export "$key=$value" ;;
    esac
  done < <(grep -E '^(BACKUP_|POSTGRES_)' .env || true)
fi

file="${1:?uso: scripts/restore.sh <archivo .dump.age>}"
: "${BACKUP_AGE_IDENTITY:?falta BACKUP_AGE_IDENTITY (archivo con la clave privada age)}"
RESTORE_DB="${RESTORE_DB:-pastillero_restore}"
POSTGRES_USER="${POSTGRES_USER:-pastillero}"
POSTGRES_DB="${POSTGRES_DB:-pastillero}"

command -v age >/dev/null || { echo "falta age en el PATH" >&2; exit 1; }
[[ -f "$file" ]] || { echo "no existe $file" >&2; exit 1; }

if [[ "$RESTORE_DB" == "$POSTGRES_DB" ]]; then
  echo "ATENCION: vas a pisar la base de produccion '$POSTGRES_DB'. Para la app antes (docker compose stop app)."
  read -r -p "Escribi el nombre de la base para confirmar: " confirm
  [[ "$confirm" == "$POSTGRES_DB" ]] || { echo "cancelado"; exit 1; }
fi

psql_c() { docker compose exec -T postgres psql -U "$POSTGRES_USER" -d "$1" -v ON_ERROR_STOP=1 -Atc "$2"; }

if [[ "$(psql_c postgres "select 1 from pg_database where datname = '$RESTORE_DB'")" != "1" ]]; then
  psql_c postgres "create database \"$RESTORE_DB\""
  echo "base $RESTORE_DB creada"
fi

# --clean --if-exists: deja la base como en el dump aunque ya tuviera tablas.
age -d -i "$BACKUP_AGE_IDENTITY" "$file" \
  | docker compose exec -T postgres pg_restore -U "$POSTGRES_USER" -d "$RESTORE_DB" \
      --clean --if-exists --no-owner --no-privileges --exit-on-error

echo "restore en $RESTORE_DB terminado. Conteos:"
for table in device channel_link alarm alarm_occurrence device_event notification inbound_message audit_log; do
  printf '  %-18s %s\n' "$table" "$(psql_c "$RESTORE_DB" "select count(*) from \"$table\"")"
done
echo "ultima migracion aplicada: $(psql_c "$RESTORE_DB" "select migration_name from _prisma_migrations order by finished_at desc nulls last limit 1")"
