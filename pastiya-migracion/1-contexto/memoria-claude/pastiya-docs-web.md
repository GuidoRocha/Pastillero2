---
name: pastiya-docs-web
description: "La carpeta analisis/ es un repo git (remoto GuidoRocha/pastiya-docs, privado) con una web generada; la web se ve en el celu como artifact de Claude"
metadata:
  node_type: memory
  type: project
  originSessionId: 4f85f03b-d55c-4614-9a03-eec60ff15f3b
  modified: 2026-10-28T00:24:10.536Z
---

Desde el 2026-10-27, `analisis/` es un repo git (rama main, remoto `https://github.com/GuidoRocha/pastiya-docs.git`, privado). El primer commit, 0bcbf47, ya está subido.
- La web es una sola página, `index.html`. Se regenera desde `analisis`: `npm install` en `web/` (una sola vez) y después `node web/build.mjs`.
- Con `--artifact <archivo>` también genera la variante para Claude, sin `<html>`, `<head>` ni `<body>`. Se publica en https://claude.ai/artifact/L1giw3ux4fCpWBjwmDwHwy, que el README enlaza.
- Las casillas tildadas quedan en el localStorage de cada dispositivo.
- El push usa las credenciales de git (GCM, cuenta GuidoRocha). En la PC vieja no había `gh` ni Chrome conectado.

**Why:** el dueño lee el plan en el celu mientras suelda. Un repo privado no muestra HTML: GitHub Pages en un repo privado queda público, o hace falta Enterprise.

**How to apply:**
- Si cambia un `.md`: correr el build y republicar el artifact desde el archivo `--artifact`, avisando antes. Commit y push, solo si el dueño lo pide.
- En los `.md`, no usar "~" suelto en la prosa (se ve tachado): escribirlo como `\~`.
- El build falla si aparece `<del>` o una cita `manual:N` a una línea que no existe.
- Relacionado: [[pastillero-auditoria-y-rearmado]], [[pastiya-migracion]].
