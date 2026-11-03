#!/usr/bin/env bash
# Backup cifrado de la base (spec §11, runbook §14).
#
#   scripts/backup.sh                 # pg_dump -Fc del contenedor postgres -> age -> BACKUP_DIR (+ copia remota)
#   BACKUP_DIR=/mnt/backups scripts/backup.sh
#
# Variables (en el .env o en el entorno):
#   BACKUP_AGE_RECIPIENT  (obligatoria) clave publica age (age1...) con la que se cifra
#   BACKUP_DIR            (default ./backups) carpeta local donde queda el archivo
#   BACKUP_REMOTE         (opcional) destino scp fuera del host, ej: usuario@nas:/backups/pastillero
#   BACKUP_KEEP           (default 14) cuantos archivos locales se conservan
#   POSTGRES_USER / POSTGRES_DB (defaults pastillero) los mismos del compose
#
# Requiere `age` en el host (https://age-encryption.org) y `docker compose` con el
# servicio `postgres` levantado. El dump nunca toca el disco sin cifrar.
set -euo pipefail

cd "$(dirname "$0")/.."
if [[ -f .env ]]; then
  # Solo las variables de backup y de postgres: no se exporta el .env entero.
  while IFS='=' read -r key value; do
    case "$key" in
      BACKUP_AGE_RECIPIENT|BACKUP_DIR|BACKUP_REMOTE|BACKUP_KEEP|POSTGRES_USER|POSTGRES_DB)
        [[ -z "${!key:-}" ]] && export "$key=$value" ;;
    esac
  done < <(grep -E '^(BACKUP_|POSTGRES_)' .env || true)
fi

: "${BACKUP_AGE_RECIPIENT:?falta BACKUP_AGE_RECIPIENT (clave publica age)}"
BACKUP_DIR="${BACKUP_DIR:-./backups}"
BACKUP_KEEP="${BACKUP_KEEP:-14}"
POSTGRES_USER="${POSTGRES_USER:-pastillero}"
POSTGRES_DB="${POSTGRES_DB:-pastillero}"

command -v age >/dev/null || { echo "falta age en el PATH" >&2; exit 1; }

mkdir -p "$BACKUP_DIR"
stamp="$(date -u +%Y%m%dT%H%M%SZ)"
out="$BACKUP_DIR/pastillero-$stamp.dump.age"

docker compose exec -T postgres pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Fc \
  | age -r "$BACKUP_AGE_RECIPIENT" -o "$out"

size="$(wc -c < "$out")"
if [[ "$size" -lt 1000 ]]; then
  echo "el backup salio sospechosamente chico ($size bytes): $out" >&2
  exit 1
fi
echo "backup: $out ($size bytes)"

if [[ -n "${BACKUP_REMOTE:-}" ]]; then
  scp -q "$out" "$BACKUP_REMOTE/" && echo "copiado a $BACKUP_REMOTE"
fi

# Rotacion local: se conservan los ultimos BACKUP_KEEP.
ls -1t "$BACKUP_DIR"/pastillero-*.dump.age 2>/dev/null | tail -n +"$((BACKUP_KEEP + 1))" | while read -r old; do
  rm -f "$old" && echo "borrado: $old"
done
