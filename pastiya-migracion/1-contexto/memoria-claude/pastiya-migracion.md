---
name: pastiya-migracion
description: "Paquete para seguir en otra computadora (zip principal sin secretos + zip aparte con el .env), armado el 2026-10-27"
metadata:
  node_type: memory
  type: project
  originSessionId: 4f85f03b-d55c-4614-9a03-eec60ff15f3b
  modified: 2026-10-28T01:14:31.790Z
---

El 2026-10-27 se armó el paquete de migración en `migracion-2026-10-27/`, dentro de la carpeta del proyecto. Son dos zips.

**`pastiya-migracion-2026-10-27.zip`** (sin secretos):
- `LEEME.md` y `CLAUDE.md` en la raíz.
- `1-contexto/`: `CONTEXTO.md` (todo lo aprendido), `MIGRAR.md` (instalar en la PC nueva), la memoria y el chat (legible y el jsonl original).
- `2-proyecto/`: espejo exacto de esta carpeta: Pastillero, PastilleroFirmware, analisis, herramientas con rutas relativas y respaldo-flash.
- `3-revision-instalaciones/index.html`.
- `4-hardware/`: el PDF del manual, las fotos originales y los recortes.

**`pastiya-SECRETOS-2026-10-27.zip`**: solo el `.env` del backend, para pasarlo por pendrive.

En la PC nueva, Claude se abre en la raíz `pastiya-migracion`. Las rutas de los documentos son relativas a `2-proyecto`.

**Why:** el dueño pidió llevarse el código y el contexto del chat a otra computadora. Eligió los secretos aparte del zip principal.

**How to apply:**
- Antes de cada `flash-diag.ps1`, controlar que el respaldo original esté y sea el verdadero: `(Get-FileHash respaldo-flash\flash-original-1MB-2026-10-27.bin).Hash -eq '0E505F9502A6082EC870B6D58FA76491447E026D44C0AF680242F75D1089D477'` tiene que dar True. Si falta, el script guarda la flash actual con ese mismo nombre, que también mide 1 MB, y queda un "original" falso.
- Si se rehace el paquete, mantener esta estructura y no meter nunca el `.env` en el zip principal.
- Revisar que no se cuele ningún valor del `.env`: comparar con `herramientas/env-leak-check.py`, que imprime solo los nombres de las variables.
- Relacionado: [[pastiya-docs-web]].
