---
name: feedback-entender-antes-de-construir
description: "El usuario pide analizar y entender en profundidad antes de escribir código (\"debemos empezar bien\")"
metadata:
  node_type: memory
  type: feedback
  originSessionId: 4f85f03b-d55c-4614-9a03-eec60ff15f3b
  modified: 2026-10-27T04:30:14.433Z
---

Antes de construir algo, el usuario quiere un análisis profundo del material: zips, manuales, estado real del hardware. Pidió explícitamente "entendelos en profundidad antes de armar algo siquiera".

**Why:** el proyecto viene de varias sesiones con Claude, y el hardware real terminó siendo distinto del que asumía el código. Arrancar sin entender sale caro.

**How to apply:** en cada etapa nueva, primero diagnosticar y verificar contra la realidad (consola serie, código, mediciones). Después presentar el plan y las decisiones, y recién ahí escribir código. Responder en español rioplatense. Ver [[pastillero-objetivo]].
