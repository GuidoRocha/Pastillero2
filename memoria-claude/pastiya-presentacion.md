---
name: pastiya-presentacion
description: "PastiYa se presentó y GANÓ el 29/10/2026 (versión final): doc en C:\\Pastillero\\CONTEXTO TOTAL; ícono PastiYa del escritorio prende todo; túnel de Cloudflare con URL que cambia"
metadata:
  node_type: memory
  type: project
  modified: 2026-10-29T20:49:11.302Z
---

**Presentación el 29/10/2026: la presentaron y ganaron.** Es la versión final: nada de alarmas ni historial de prueba en el pastillero real. Plan elegido por el dueño: la PC queda prendida en casa con el servidor, el bot y el túnel; el pastillero se conecta al Wi-Fi del lugar (Menú → Wi-Fi → Elegir red).

**Documentación.** `C:\Pastillero\CONTEXTO TOTAL\`:
- 00 índice;
- 01 qué es;
- 02 hardware y soldadura;
- 03 manual (html);
- 04 firmware;
- 05 servidor y bot;
- 06 operación, red y scripts;
- 07 presentación;
- 08 producción;
- 09 traspaso;
- 10 contexto técnico;
- `CLAUDE.md`, `anexos\` (plano y fotos), `historia\` (PROBLEMAS, CAMBIOS-PEDIDOS, PLAN-BOT, GUIA-MANANA).

Los scripts `.cmd` siguen en `C:\Pastillero` y los de soporte en `herramientas\`.

**Túnel.**
- `cloudflared` instalado con winget. `Abrir-Tunel.cmd` abre un quick tunnel a `localhost:3000` en una ventana aparte, guarda la URL en `registros\tunel-url.txt` y se la pasa al pastillero por USB con `cambiar-servidor.ps1 -Url`.
- Verificado: HTTP plano anda sin redirección y el pastillero real hizo `/sync` y `/events` → 200 por el túnel.
- **La URL cambia si se reinicia cloudflared o la PC:** hay que volver a pasarla por USB.

**Servidor.**
- `Iniciar-Pastiya.cmd` abre también `mantener-despierta.ps1` (SetThreadExecutionState). La PC tenía la suspensión en 5 min con cargador: no se cambió el ajuste, se usa esto. La tapa no se tiene que cerrar.
- Los procesos se lanzan desde la sesión con `Start-Process`. Hay que refrescar el PATH antes: si no, `npm` no se encuentra y las ventanas quedan muertas.

**Bot.**
- `/start` ahora pide el código, igual que "hola": se agregó 'start' a `REASK_WORDS` en `reducer.ts`, con su test.
- Pruebas: check 335/335, test:int 118/118, e2e:real 11/11 (una corrida falló por un timeout de Gemini de 20 s; la siguiente pasó).
- `ai:smoke` OK; el dueño confirmó que las claves son suyas.

**28/10 a la noche:**
- Se aplicaron los pendientes (ver `CONTEXTO TOTAL\PENDIENTES.md`): varios pastilleros por chat, códigos tolerantes + deep link, "desvincular", anti-spam 8/h + `reset:spam`, avisos de pilas; migraciones 20261028120000 y 20261028130000 aplicadas a la base real.
- Firmware nuevo cargado (histéresis "Enchufado", `cal` protegido, menú "Mi codigo"); el SHA está en `firmware\LEEME.txt`.
- El pastillero quedó sin vínculos, sin alarmas y sin historial, listo para el test del dueño. `BATTERY_LOW_MV=3755` en el `.env`.
- El análisis financiero está en `CONTEXTO TOTAL\analisis-financiero\`.

**29/10 (después de ganar):**
- Bot: nombre visible "PastiYa" (setMyName de la Bot API). El usuario sigue siendo @Pastillero_pruebas_bot: cambiarlo es en BotFather y solo con el OK del dueño.
- Lanzador: íconos "PastiYa" (`Abrir-PastiYa.cmd` → `herramientas\abrir-pastiya.ps1`) y "PastiYa - apagar" (`Cerrar-PastiYa.cmd` → `cerrar-pastiya.ps1`) en el escritorio, hechos con `crear-acceso-directo.ps1`. `Iniciar-Pastiya.cmd` ahora solo llama al lanzador.
- Qué hace el lanzador: no abre dos veces lo que ya está prendido, y es el que refresca el PATH. Si la URL del túnel (`registros\tunel-url.txt`) no coincide con la que tiene el pastillero (`registros\pastillero-servidor.txt`, la escribe `cambiar-servidor.ps1` cuando sale bien), espera el CH340 por USB hasta 5 minutos.
- Ventanas: cada "PastiYa - ..." tiene su propio conhost. El lanzador corre en Windows Terminal, y cerrarlo no apaga nada.
- Probado: apagar todo y abrir con el ícono → todo en 200 en 75 s.
- Pendiente:
  - túnel fijo: necesita cuenta de Cloudflare y dominio;
  - el Wi-Fi de casa en el pastillero, que quedó con el del lugar de la presentación.

Ver [[pastiya-zip-traspaso]] y [[pastiya-hardware-estado]].
