#!/usr/bin/env bash
# Verifica que docs/contract/ sea identico a los originales del backend (spec firmware §8).
#
#   scripts/check-contract.sh                      # usa BACKEND_REPO o ../Pastillero
#   BACKEND_REPO=/ruta/pastillero-backend scripts/check-contract.sh
#   scripts/check-contract.sh --update             # copia de nuevo desde el backend
#
# El contrato es intocable desde este repo: si difiere, gano el backend (--update) y el
# cambio se revisa en el commit. Exit 1 si hay diferencias o falta el backend.
set -euo pipefail
cd "$(dirname "$0")/.."

BACKEND_REPO="${BACKEND_REPO:-../Pastillero}"
if [[ ! -f "$BACKEND_REPO/docs/spec.md" ]]; then
  echo "no encuentro el backend en '$BACKEND_REPO' (definir BACKEND_REPO)" >&2
  exit 1
fi

update=false
[[ "${1:-}" == "--update" ]] && update=true

# origen -> destino en docs/contract/
declare -A FILES=(
  ["docs/decisions/0016-semantica-de-local-change.md"]="0016-semantica-de-local-change.md"
  ["docs/decisions/0017-detalles-de-hmac.md"]="0017-detalles-de-hmac.md"
  ["docs/decisions/0020-ids-provisorios.md"]="0020-ids-provisorios.md"
  ["docs/hmac-test-vectors.md"]="hmac-test-vectors.md"
)

status=0
tmp="$(mktemp)"
trap 'rm -f "$tmp"' EXIT

# §7 de la spec del backend: desde "## 7." hasta antes de "## 8.".
awk '/^## 7\. /{p=1} /^## 8\. /{p=0} p' "$BACKEND_REPO/docs/spec.md" > "$tmp"
if $update; then
  cp "$tmp" docs/contract/spec-s7-api-de-dispositivos.md
elif ! diff -q "$tmp" docs/contract/spec-s7-api-de-dispositivos.md >/dev/null; then
  echo "DIFIERE: docs/contract/spec-s7-api-de-dispositivos.md (spec §7 del backend)"
  diff "$tmp" docs/contract/spec-s7-api-de-dispositivos.md || true
  status=1
fi

for src in "${!FILES[@]}"; do
  dst="docs/contract/${FILES[$src]}"
  if $update; then
    cp "$BACKEND_REPO/$src" "$dst"
  elif ! diff -q "$BACKEND_REPO/$src" "$dst" >/dev/null; then
    echo "DIFIERE: $dst (backend: $src)"
    diff "$BACKEND_REPO/$src" "$dst" || true
    status=1
  fi
done

if $update; then
  echo "docs/contract/ actualizado desde $BACKEND_REPO; revisar el diff con git antes de commitear"
elif [[ $status -eq 0 ]]; then
  echo "docs/contract/ identico al backend ($BACKEND_REPO)"
fi
exit $status
