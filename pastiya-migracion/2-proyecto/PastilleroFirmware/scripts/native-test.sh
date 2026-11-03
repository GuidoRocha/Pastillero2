#!/usr/bin/env bash
# Corre los tests nativos (`pio test -e native`) sin instalar PlatformIO en la maquina:
# usa un contenedor python:3 con gcc y cachea PlatformIO y sus paquetes en un volumen.
#
#   scripts/native-test.sh              # pio test -e native
#   scripts/native-test.sh run d1mini   # cualquier otro comando de pio, ej. compilar el producto
#
# Con PlatformIO instalado localmente alcanza con `pio test -e native`.
set -euo pipefail
cd "$(dirname "$0")/.."

repo="$(pwd -W 2>/dev/null || pwd)"   # ruta nativa en Git Bash de Windows
cmd=("test" "-e" "native")
if [[ $# -gt 0 ]]; then cmd=("$@"); fi

MSYS_NO_PATHCONV=1 docker run --rm -t \
  -v "$repo:/work" -w /work \
  -v pastillero-pio-cache:/root/.platformio \
  -e PLATFORMIO_BUILD_DIR=/tmp/pio-build \
  python:3.12-slim bash -c "
    set -e
    command -v pio >/dev/null 2>&1 || pip install -q platformio >/dev/null
    apt-get update -qq >/dev/null && apt-get install -y -qq build-essential git >/dev/null
    pio ${cmd[*]}
  "
