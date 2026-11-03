---
name: pastillero-objetivo
description: "Objetivo del proyecto Pastiya (pastillero inteligente): firmware real para el prototipo armado, backend en AWS, bot de Telegram funcionando"
metadata:
  node_type: memory
  type: project
  originSessionId: 4f85f03b-d55c-4614-9a03-eec60ff15f3b
  modified: 2026-10-27T04:29:58.919Z
---

Desde el 2026-10-27 el objetivo es llevar el pastillero inteligente "Pastiya" del simulador al prototipo físico. Hay tres partes:
- firmware real para el hardware armado (ESP8266 D1 Mini V3; en la PC vieja era COM4, en otra PC preguntar);
- backend desplegado en AWS;
- configuración por bot de Telegram con IA (Gemini + Groq) funcionando de punta a punta.

Dónde está cada cosa:
- Repos descomprimidos en la carpeta del proyecto: `Pastillero/` (backend, etapas 0-5 completas, nunca probado con Telegram real) y `PastilleroFirmware/` (solo F0: `src/core` puro con tests y un `main` stub).
- El análisis completo vive en `analisis/` (`00-resumen.md` más 7 informes con archivo:línea).

Plan acordado en etapas A-F:
- A: hardware y diagnóstico.
- B: backend local con Telegram real.
- C: AWS (EC2 + Caddy + compose).
- D: firmware sin red.
- E: firmware conectado.
- F: modo configuración, portal y prueba de campo.

**Why:** el usuario quiere que el prototipo "salga andando" sin perder ninguna funcionalidad del backend. También quiere aprender a implementarlo y desplegarlo; no quiere solo que se lo hagan.

**How to apply:** explicar cada paso y dejar las acciones físicas (soldar, consola de AWS, BotFather) al usuario. Antes de retomar, releer `analisis/09-contexto.md` (es el mismo `1-contexto/CONTEXTO.md` del paquete de migración). `00-resumen.md` tiene datos viejos. Ver [[pastillero-hardware-real]] y [[pastillero-gpio2-no-arranca]].
