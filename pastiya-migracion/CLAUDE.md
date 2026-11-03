# Pastiya: instrucciones para Claude

> **AVISO (28/10/2026): este archivo es del traspaso del 27/10 y en parte quedó VIEJO.** El armado,
> las reglas de carga ("solo bench_diag", "nunca d1mini", la resistencia en D4, COM4, `C:\Pastiya`)
> y el plan de deep sleep ya no valen. Lo vigente está en **`C:\Pastillero\CONTEXTO TOTAL\`** (empezar
> por `00-EMPEZAR-ACA.md`) y **`C:\Pastillero\CLAUDE.md`**. Sigue valiendo: castellano rioplatense con voseo, no mostrar
> secretos, no tocar `2-proyecto/respaldo-flash/`, commit/push solo con OK del dueño.

Esta carpeta es el traspaso del proyecto Pastiya (pastillero inteligente: prototipo ESP8266, backend Node y bot de Telegram) desde otra PC. Todo lo que se sabe está en un solo documento.

**Claude Code se abre siempre en esta carpeta raíz, `C:\Pastiya\pastiya-migracion`, nunca en una subcarpeta.** Así se lee este archivo y la memoria queda en `%USERPROFILE%\.claude\projects\C--Pastiya-pastiya-migracion\memory`. Abierto en una subcarpeta, la memoria va a otra carpeta, vacía.

## Qué hacer primero (en este orden)

1. **Leé `1-contexto/CONTEXTO.md` entero y guardá la memoria.** Si tu memoria de este proyecto está vacía o vieja, guardá lo importante de `CONTEXTO.md`. Las copias de la memoria anterior están en `1-contexto/memoria-claude/`, ya corregidas.
   - **Qué vale ante una diferencia:** para los pasos físicos del rearmado (qué se suelda, se corta o se mueve, y la seguridad), vale `2-proyecto/analisis/08-plan-de-rearmado.md`. Para todo lo demás vale `CONTEXTO.md`, que gana sobre la memoria, el resto del cuaderno y los informes viejos (la lista de lo viejo está en su sección 18).
2. **Preguntale al dueño si terminó la instalación de `1-contexto/MIGRAR.md`.** Antes de tocar la placa tienen que estar estas tres cosas:
   - PlatformIO instalado: existe `%USERPROFILE%\.platformio\penv\Scripts\pio.exe`;
   - la placa aparece como `USB-SERIAL CH340 (COMx)`: preguntale **en qué puerto COM** (en la PC vieja era COM4);
   - el respaldo de la flash tiene su huella correcta: el control de la regla del respaldo (abajo) imprime `True`.

   Si falta algo, ayudalo primero con eso, siguiendo `MIGRAR.md`.
3. **Preguntale en qué paso del rearmado quedó** (`CONTEXTO.md` sección 5). Al armar el zip estaba antes del Paso 0: la placa tenía `bench_diag` cargado pero no arrancaba sola, por el LED en D4. Preguntale también:
   - **si acepta lo que el plan desuelda** (ver la regla de abajo);
   - **en qué posición está la llave de las pilas.** No tiene multímetro, así que el criterio es simple: si quedó prendida desde las 03:28, se dan las pilas por gastadas y se usan pilas nuevas para el Paso 7 y para `cal`.
4. **Recordale la sección 0 de seguridad del plan** antes de guiarlo en cualquier paso (regla "Seguridad al soldar", abajo).
5. Si dice que hizo el Paso 1: con su permiso, corré `pwsh -NoProfile -File 2-proyecto/herramientas/reset-loop.ps1 -Port <COM> -Seconds 8` y confirmá `boot mode:(3,…)` sin la resistencia. Si sigue `(2,7)`, quedó algo en D4. Ojo: ese script resetea la placa por RTS a propósito.
6. Seguí el plan desde ese paso, verificando cada uno por consola.
7. **Antes del Paso 7 (o al terminar el Paso 3):** pasar `bench_diag` al pinout nuevo (LED en GPIO16). El Paso 7 prueba el color del LED en D0, y hoy `led4` maneja GPIO2: solo prendería el LED azul de la placa. Después del rearmado, seguir con lo pendiente en el orden de `CONTEXTO.md` sección 14.

## Reglas

- **Respondé siempre en español rioplatense, con voseo**, también en los mensajes cortos de progreso. En la sesión anterior se pasó al inglés en 3 tramos; uno fue toda la tanda de la noche, con las instrucciones de seguridad de la resistencia. El dueño lo reclamó dos veces. Revisá el idioma sobre todo en tandas largas o técnicas y al escribir después de leer salidas de herramientas.
- **Nunca imprimas valores de un `.env`** ni del zip de secretos (`pastiya-SECRETOS-2026-10-27.zip`): solo nombres de variables. No abras el `.env`: para ver qué variables hay, usá `2-proyecto/Pastillero/.env.example`. Antes de publicar o subir algo, corré `python -I -X utf8 2-proyecto/herramientas/env-leak-check.py <ruta del .env> <carpeta>`. Siempre salen coincidencias de valores comunes (`POSTGRES_USER`, `POSTGRES_DB`, `HOST`, `DEFAULT_TZ`, `LLM_MODEL`, `STT_MODEL`): esas están bien. Si aparece `TELEGRAM_BOT_TOKEN`, `GEMINI_API_KEY`, `GROQ_API_KEY`, `POSTGRES_PASSWORD`, `DATABASE_URL`, `TEST_DATABASE_URL`, `ADMIN_TOKEN` o `DEVICE_SECRET_KEK`, es una fuga: no publicar ni subir nada.
- **Python:** si en esta PC `python` abre la Microsoft Store o no se reconoce, usá `py` en su lugar. Vale para todos los comandos que empiezan con `python`, incluido el de `env-leak-check.py` (lo mismo dice `MIGRAR.md`).
- **Commit y push, solo si el dueño lo pide.** Vale para los tres repos, también para el cuaderno después de regenerar la web. Preguntá antes de cualquier acción hacia afuera: crear repos, publicar, republicar el artifact, cambiar la visibilidad de la web, AWS, BotFather.
- **Entender antes de construir:** primero diagnosticar y verificar contra la realidad (consola serie, código), después el plan, después el código.
- **El dueño no quiere desoldar, y todavía no aceptó el plan de rearmado, que desuelda** (Paso 1: un cable; Paso 3: cables viejos de los botones; Paso 4: dos resistencias). Pedile el OK antes del Paso 1. El plan B del Paso 1 ("sin desoldar") lo evita: corta el cable de D4 en vez de desoldarlo. Después hay que empalmar ese cable a D0, y eso es una soldadura pendiente: hasta hacerla, el Paso 7 prueba solo el color de D8. Proponé siempre lo menos invasivo y, si se puede, un plan B. Él no tiene multímetro.
- **Lo físico lo hace él; vos explicás y verificás.** El rearmado va paso a paso: al terminar cada paso enchufa el USB sin pilas y avisa "listo el paso N"; vos verificás por el puerto serie. **Si un paso no da bien, no se sigue.**
- **Seguridad al soldar:** antes de guiarlo, recordale la sección 0 de `2-proyecto/analisis/08-plan-de-rearmado.md`: una pila afuera hasta el Paso 6, nunca soldar con el USB enchufado, y la llave de pilas apagada siempre que el USB esté enchufado.
- **Puerto serie:** abrilo siempre con DTR y RTS en falso. Mientras D4 tenga el LED, un reset por hardware deja la placa muerta.
- **Solo se puede flashear `bench_diag`.** Nunca `d1mini`, `d1mini_dev` ni otro `bench_*`: ponen D7 como salida y D7 es un botón a masa.
- **`default_envs` es `d1mini`: pasá siempre `-e bench_diag`.** Sin eso, la carga mete el firmware prohibido y el monitor resetea la placa. Comandos seguros (desde la raíz, con `$pio = "$env:USERPROFILE\.platformio\penv\Scripts\pio.exe"`):
  - carga recomendada, siempre después del control del respaldo (abajo): `pwsh -NoProfile -File 2-proyecto\herramientas\flash-diag.ps1 -Port COMx -WaitSeconds 180`. **Sin `-SkipVerify`:** ese parámetro es solo lo que usa `run-audit`, y se saltea la prueba con `pins` y el aviso de que ya se puede soltar la resistencia. Antes del Paso 1, con la resistencia de 3V3 a D4 sostenida durante **toda** la carga;
  - carga directa, sin respaldo ni verificación: `& $pio run -d 2-proyecto\PastilleroFirmware -e bench_diag -t upload --upload-port COMx` (antes del Paso 1, también con la resistencia sostenida durante toda la carga);
  - consola: `& $pio device monitor -d 2-proyecto\PastilleroFirmware -e bench_diag -p COMx`.
  - **Nunca** uses ni sugieras los botones Upload o Monitor de la barra de estado de la extensión PlatformIO de VS Code: usan `d1mini`. No cambies `default_envs` sin el OK del dueño.
- **Nunca borres ni muevas `2-proyecto/respaldo-flash/`.** Ahí está el respaldo original real de la flash. Si falta, `flash-diag.ps1` guarda en silencio la flash de hoy (`bench_diag`) con el nombre del original. **Antes de cada `flash-diag.ps1`** (y de `run-audit.ps1`, que lo llama), corré desde la raíz este control; tiene que imprimir `True`:
  ```powershell
  (Get-FileHash 2-proyecto\respaldo-flash\flash-original-1MB-2026-10-27.bin).Hash -eq '0E505F9502A6082EC870B6D58FA76491447E026D44C0AF680242F75D1089D477'
  ```
  Ver que el archivo está y mide 1.048.576 bytes no alcanza: el respaldo falso tiene el mismo nombre y también mide 1 MB. Si da `False` o un error, no cargues nada y avisale al dueño (el original también quedó en la PC vieja, en `C:\Users\UsuarioViejo\Claude\Projects\Pastillero\respaldo-flash\`).
- **Un solo consumidor del bot de Telegram.** Antes de levantar el backend en polling en esta PC, confirmá con el dueño que el backend de la PC vieja está apagado (`docker compose stop` allá). Tampoco puede haber polling mientras haya un webhook registrado (`npm run telegram:webhook -- info`).
- Marcá como inferencia lo que no está medido. No des por hecho herramientas que el dueño no tiene.
- Antes de entregar algo importante (firmware que toca hardware, un plan para soldar), hacé una revisión independiente.
- Las reglas propias de cada repo están en `2-proyecto/Pastillero/CLAUDE.md` y `2-proyecto/PastilleroFirmware/CLAUDE.md`. Las del firmware tienen partes viejas (DS3231, "sin NTP", pinout fijo, comandos con `d1mini`): ver `CONTEXTO.md` sección 6.9.

## Dónde está cada cosa

| Qué | Dónde |
| --- | --- |
| Contexto completo, instalación, memoria vieja, chat | `1-contexto/` |
| Copia exacta de la carpeta del proyecto de la PC vieja, más `herramientas/` (los scripts del chat, que en la PC vieja estaban en la carpeta temporal de la sesión) | `2-proyecto/` |
| Backend (Node/TypeScript, rama `main`, sin remoto git; sin `.env` ni `.device-sim`) | `2-proyecto/Pastillero/` |
| Firmware (PlatformIO, ESP8266, rama `master`; el diagnóstico está sin commitear) | `2-proyecto/PastilleroFirmware/` (`bench/diag/`, `scripts/audit-logger.ps1`) |
| Cuaderno: repo de documentación y web viva | `2-proyecto/analisis/` (rama `main`), remoto privado https://github.com/GuidoRocha/pastiya-docs. `09-contexto.md` y `10-migrar.md` son copias de `CONTEXTO.md` y `MIGRAR.md` |
| Plan de rearmado | `2-proyecto/analisis/08-plan-de-rearmado.md` |
| Scripts del puerto serie y de carga (rutas relativas al script: no se editan) | `2-proyecto/herramientas/` |
| Respaldo original de la flash (no tocar) | `2-proyecto/respaldo-flash/flash-original-1MB-2026-10-27.bin` |
| Web del día del zip (foto, no se actualiza) | `3-revision-instalaciones/index.html` |
| Manual en PDF, fotos originales y recortes | `4-hardware/manual/`, `4-hardware/fotos-originales/`, `4-hardware/fotos-recortes/` |
| Secretos (`.env`) | No están en este zip: vienen en `pastiya-SECRETOS-2026-10-27.zip`, solo por pendrive (ver `MIGRAR.md`) |
| Web privada para el celu | https://claude.ai/artifact/L1giw3ux4fCpWBjwmDwHwy |

**Regenerar y republicar la web** (desde `2-proyecto\analisis`): `cd web; npm install; cd ..; node web/build.mjs --artifact <archivo en tu scratchpad>`. Eso reescribe `2-proyecto/analisis/index.html` (con la fecha del build en el pie) y además escribe la variante para el artifact. Si cambiaste `1-contexto/CONTEXTO.md` o `MIGRAR.md`, copialos antes a `09-contexto.md` y `10-migrar.md`.
- **Republicar el artifact privado que ya existe: avisale al dueño y pedile el OK.** Con el OK, leé el artifact (`action: "read"` con su `url`) y publicá ese archivo con esa misma `url`. Cambiar su visibilidad lo decide siempre él.
- **Commit y push del cuaderno, solo si el dueño lo pide.**
- **No corras `2-proyecto/herramientas/fix-sources.py`:** fue un arreglo de una sola vez, ya aplicado. Recorre los `0*.md`, así que hoy también tocaría `09-contexto.md` y lo separaría de `CONTEXTO.md`.
- Las casillas tildadas quedan en el navegador de cada dispositivo. Detalle en `CONTEXTO.md`, sección 2.3, regla 15.

Las rutas relativas de los informes, los scripts y la memoria (`analisis/`, `PastilleroFirmware/`, `Pastillero/`, `respaldo-flash/`) son relativas a `2-proyecto/` y funcionan tal cual. Las abreviaturas de `CONTEXTO.md` (`BE/`, `FW/`, `CU/`, `HE/`) están en su sección 0.
