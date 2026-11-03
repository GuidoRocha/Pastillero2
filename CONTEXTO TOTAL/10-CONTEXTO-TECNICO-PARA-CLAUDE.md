# PastiYa · Contexto técnico completo (para otro Claude o para quien siga el proyecto)

Estado al **28/10/2026**, con el lanzador y el nombre del bot del **29/10/2026** (ese día se presentó y el grupo ganó; sigue siendo la versión final). **Este documento manda sobre** `pastiya-migracion\1-contexto\` y sobre `pastiya-migracion\CLAUDE.md`, que son del 27/10 y en parte quedaron viejos.

## Cómo hablarle al dueño

- Siempre en **castellano rioplatense, con voseo**, claro y paso a paso.
- Él hace todo lo físico (soldar, apretar botones, enchufar). Claude explica y verifica.
- No tiene multímetro.
- Pide cosas **lindas y simples para el cliente final**, que es un cuidador no técnico.
- No lo metas en problemas:
  - **nunca muestres ni pegues valores del `.env`** ni del zip de secretos (solo nombres de variables);
  - nada de publicar, subir, commitear ni tocar cuentas externas (BotFather, AWS) sin su OK explícito;
  - no se usa infraestructura de UsuarioViejo.

## Qué es

Pastillero inteligente:
- Un **ESP8266** (Wemos D1 mini **clon**) con pantalla LCD 16x2, 3 botones, buzzer y LED.
- Suena a la hora de cada toma. Se confirma con un botón.
- Avisa al cuidador por **Telegram**.
- Las pastillas se cargan hablándole al **bot**, por texto o audio, con IA (Gemini y Groq).
- El servidor corre en la notebook del dueño.

## Hardware (armado real, verificado)

| Pin | Va a |
|---|---|
| RST | Botón **CONFIRMAR**, y D0 a RST con una resistencia de 47 kΩ |
| D1 / D2 | LCD I2C (SCL / SDA), PCF8574 en 0x27 |
| D3 | LED verde |
| D4 | LED azul (RGB de cátodo común; el rojo está quemado) |
| D5 | Buzzer activo, directo al pin |
| D6 | Botón **DÍA** |
| D7 | Botón **HORA** (el del medio) |
| D8 | 2N2222A que corta la masa del LCD (pantalla apagada al dormir) |
| A0 | Divisor de pilas 100k/47k (~10,75 mV por cuenta; sin calibrar) |

- **CONFIRMAR es un reset.** Lo que significa depende de un estado guardado en la memoria RTC:
  - con una toma sonando, **confirma**;
  - en el menú, **guarda y sale**;
  - en reposo, despierta, sincroniza y avisa al servidor (la confirmación física de la vinculación).
- **Sin reloj externo.** La hora va por NTP al conectarse y cada 6 horas. La memoria RTC la conserva en un reset, pero no si se corta la energía.
- **Deep sleep descartado:** el despertador cuelga esta placa. Se usa **light sleep** en tramos de 60 s, con el LCD apagado por el transistor.
- **La radio del clon venía mal calibrada.** Se arregla en `src/main.cpp` con `RF_PRE_INIT()`: `system_phy_set_powerup_option(3)` y `system_phy_freq_trace_enable(true)`. Antes la red propia andaba 1 de 8 veces; con esto, 8 de 8.
- **Samsung S23 FE:** igual no puede conectarse a la red propia del pastillero. La tablet y la PC sí.

## Firmware: `pastiya-migracion\2-proyecto\PastilleroFirmware`

PlatformIO, core Arduino 3.1.2, `espressif8266@^4.2.1`, placa `d1_mini`.

**Entornos:**
- `d1mini`: el producto.
- `d1mini_test`: igual, más botones simulados por consola (`press dia|hora|dh [ms]`), buzzer mudo y la pantalla copiada a la consola (`[pantalla]`).
- `native`: 191 pruebas de `src/core`.
- **No cargar** los `bench_*` viejos (manejan D7 como salida); `bench_ap` es solo para probar la red propia.

**Cargar:** `Cargar-Firmware.cmd` (o `herramientas\cargar-firmware.ps1 [-Compilar] [-Entorno d1mini_test]`).
- Abre el puerto con DTR y RTS en falso.
- Le manda al firmware el comando `flash` (`ESP.rebootIntoUartDownloadMode`).
- Sube con `esptool --before no_reset write_flash 0x0`.
- Si la placa duerme, la despierta con un pulso de RTS (equivale a CONFIRMAR).

**Consola:** 115200 baudios (`Consola-Pastillero.cmd`).
- Dormido no escucha: despertalo con DÍA u HORA, o con un pulso de RTS. `nosleep on` lo mantiene despierto.
- Comandos útiles:
  - `help`, `net`, `time`, `alarm list|add|del`;
  - `wifi portal|forget`;
  - `wifi ssid <hex>` + `wifi pass <hex>` (la red Wi-Fi por cable, en hexadecimal);
  - `server http://IP:3000`, `provision PB-XXXXXX <hex64>`, `sync`, `history [clear]`;
  - `ring` (prueba de alarma), `reset`, `flash`.

**Módulos:**
- `src/core`: lógica pura, probada en la PC.
- `src/hal`: hardware.
  - `net.cpp`: NTP, conexión con el backend, red propia (WiFiManager), búsqueda de redes y prueba de conexión.
  - `lcd.cpp`: manejo propio del HD44780, sin LiquidCrystal_I2C: prende en 125 ms y sin pantallazos.
  - `sleep.cpp`, `board.cpp`.
- `src/app`: máquina principal, alarma, sincronización.

**Menú del pastillero** (DÍA+HORA 3 s para entrar):
- **Alarmas:** hora, días, nombre, color.
- **Ajustar hora.**
- **Wi-Fi:**
  - **Elegir red:** busca redes y la clave se escribe con los botones. Con DÍA+HORA 2 s se abren las opciones Probar, Borrar letra, Seguir y Salir. La red se guarda solo si conecta. Al conectar, sale del menú y muestra el código del pastillero.
  - **Desde celular:** red abierta **"PastiYa"** con WiFiManager, en 192.168.4.1.
- **Salir.**

**Pantalla:** solo ASCII y 16 columnas; los textos son del dueño. La configuración es "secreta": no hay ayudas de teclas, salvo en la pantalla de la clave del Wi-Fi.

**Comunicación con el servidor:** HTTP firmado con HMAC-SHA256 (contrato en `docs/contract/`).
- `POST /api/v1/devices/sync` y `/events`.
- Cola de eventos en LittleFS.
- Alarmas creadas en el pastillero: id provisorio desde 30000 y un evento `local_change`.

## Servidor: `pastiya-migracion\2-proyecto\Pastillero`

- Node 22 o más, con Fastify, Prisma, PostgreSQL 16 **nativo**, pg-boss y Vitest.
- Bot de **Telegram por polling**: nombre visible **"PastiYa"** (cambiado el 29/10 con `setMyName` de la Bot API), usuario **@Pastillero_pruebas_bot**. El usuario **no cambió**: cambiarlo es en BotFather y solo con el OK explícito del dueño.
- IA: Gemini (texto) y Groq (audio). Los audios necesitan ffmpeg.
- **Arranque: el ícono "PastiYa"** del escritorio (`PastiYa.lnk`) → `C:\Pastillero\Abrir-PastiYa.cmd` → `herramientas\abrir-pastiya.ps1`. En orden:
  1. revisa la base (servicio `postgresql-16`; si está apagada intenta prenderla);
  2. abre "PastiYa - mantener la PC despierta" si no está;
  3. abre "PastiYa - servidor y bot" (`npm run dev`, puerto 3000) si el puerto no está en uso, y espera hasta 90 s a `/ready`;
  4. abre "PastiYa - simulador web" (4100) si no está;
  5. abre el túnel (`abrir-tunel.ps1`) y espera hasta 60 s a que responda por internet;
  6. compara `registros\tunel-url.txt` con `registros\pastillero-servidor.txt` (la dirección que conoce el pastillero). Si es nueva, pide el pastillero por USB, lo espera 5 minutos (cualquier tecla saltea) y se la pasa con `cambiar-servidor.ps1 -SinPausa`;
  7. abre el simulador en el navegador y muestra "LISTO: todo andando" o "Falta revisar: …".
  - Lo que ya está prendido no lo abre dos veces: se puede usar las veces que quieras y respeta "un solo servidor leyendo el bot".
  - La ventana "PastiYa" del lanzador se puede cerrar. Las "PastiYa - …" quedan minimizadas y **no** se cierran: cada una es su propia consola.
  - `Iniciar-Pastiya.cmd` quedó solo para las guías viejas: llama a `Abrir-PastiYa.cmd`.
- **Apagar:** ícono "PastiYa - apagar" → `Cerrar-PastiYa.cmd` → `herramientas\cerrar-pastiya.ps1` (pregunta "Apago todo? (S/N)"; con `-Si` no pregunta). Cierra servidor y bot, simulador, túnel y "mantener despierta"; la base queda prendida. **Deja afuera las consolas de Claude Code** (los procesos con `__claudeCode` en la línea de comando), así que correrlo desde Claude no mata la propia sesión. Con todo apagado, el pastillero suena a horario pero no recibe lo del bot ni manda avisos (esperan en su cola).
- **Íconos:** `herramientas\crear-acceso-directo.ps1` los vuelve a crear y genera `herramientas\pastiya.ico`.
- Escucha en `0.0.0.0:3000`. La IP de la casa es <IP-de-la-PC>. Red de Windows en **Privada**; Node.js permitido en el Firewall (redes privadas y públicas).
- **Pruebas:** `npm run check` (419 unitarias) y `npm run test:int` (138 contra la base de prueba).
- **Base:** usuario `pastillero`, bases `pastillero` y `pastillero_test`, puerto 5432.
  - Respaldo: `Respaldar-Base.cmd`.
  - Restauración: `Restaurar-Base.cmd`.
- **Un solo servidor por bot.** Dos servidores leyendo el mismo bot se pisan, y tampoco puede haber un webhook registrado (`npm run telegram:webhook -- info`).
- **Pastillero real registrado: PB-TKW37M.** El secreto está en la base, cifrado con `DEVICE_SECRET_KEK`. Nunca se muestra.
  - Pastillero nuevo: `npm run provision:device -- --json`.
  - Después, en la consola del pastillero: `server http://IP:3000` y `provision CODIGO SECRETO`.
- Variables del `.env`: ver `.env.example`. Las de esta etapa:
  - `CHANNEL=telegram`, `TELEGRAM_POLLING=true`;
  - `LLM_PROVIDER=gemini`, `STT_PROVIDER=groq`;
  - `WORKER_ENABLED=true`.

## Red: el pastillero desde cualquier lugar (túnel, 28/10)

- `cloudflared` (winget `Cloudflare.cloudflared`) abre un **quick tunnel** de Cloudflare a `http://localhost:3000`, sin cuenta: lo abre el ícono **PastiYa** (`abrir-pastiya.ps1` llama a `herramientas\abrir-tunel.ps1`); también `Abrir-Tunel.cmd` → `abrir-tunel.ps1 -Pastillero`. Queda en una ventana aparte, "PastiYa - tunel a internet". La dirección queda en `registros\tunel-url.txt`.
- El firmware solo habla **HTTP**. Se verificó que el túnel acepta `http://` sin redirigir. El pastillero real hizo `POST /sync` y `/events` -> 200 por el túnel.
- **La dirección cambia** cada vez que se cierra y se vuelve a abrir el túnel ("PastiYa - apagar", cerrar su ventana o reiniciar la PC): hay que volver a pasársela al pastillero por USB. El ícono PastiYa lo pide solo; también sirven `Abrir-Tunel.cmd` o `cambiar-servidor.ps1 -Tunel`.
- **`registros\pastillero-servidor.txt`:** la última dirección que `cambiar-servidor.ps1` le pasó bien al pastillero (la anota cuando sale bien). El lanzador la compara con la del túnel para saber si hace falta el USB. Si alguien cambia el servidor del pastillero a mano por la consola, este archivo no se entera.
- Dirección fija (sin USB nunca más): túnel con nombre, con cuenta de Cloudflare y dominio propio. Es cuenta externa: **solo con el OK del dueño**. Pendiente.
- El ícono PastiYa también abre "PastiYa - mantener la PC despierta" (`SetThreadExecutionState`; no cambia ajustes de Windows). Con la tapa cerrada, la PC puede suspenderse igual.
- Operación completa en `06-OPERACION-RED-Y-SCRIPTS.md`. Opciones definitivas (dominio fijo, nube) en `08-PRODUCCION-Y-ESCALA.md`.

## Qué falta o está pendiente

- El dueño todavía no tiene Telegram (va a usar un chip nuevo). Falta vincular PB-TKW37M desde su cuenta y probar el ciclo completo con avisos.
- Claves de Gemini, Groq y del bot: el dueño confirmó que son suyas. `npm run ai:smoke` dio **OK** el 28/10: Gemini interpreta texto y Groq transcribe audio, con ffmpeg instalado.
- Pilas: el porcentaje no está calibrado. Falta medir cuánto duran.
- Después de la presentación, el pastillero probablemente tiene guardado el Wi-Fi del lugar: en casa hay que cargar de nuevo la red de casa (**Menú → Wi-Fi → Elegir red**, o `Configurar-WiFi-Pastillero.cmd` por USB).
- Cambiar el usuario del bot (@Pastillero_pruebas_bot) en BotFather: tiene que terminar en "bot" y requiere el OK explícito del dueño. No está hecho.
- Lista completa: `PENDIENTES.md`.
- Todo el trabajo está **sin commitear**: los repos no tienen remoto. Para llevarlo a otra PC se copia la carpeta (ver `CONTEXTO TOTAL\09-TRASPASO-OTRA-PC-Y-OTRO-CLAUDE.md`).

## Qué quedó viejo en `1-contexto` y en el `CLAUDE.md` de `pastiya-migracion`

Todo esto está superado:
- El armado viejo: CONFIRMAR en D3, LED en D4, divisor de 27k.
- El plan de rearmado (`analisis/08`).
- Las reglas de carga viejas:
  - "solo se carga `bench_diag`", "nunca `d1mini`";
  - sostener la resistencia en D4;
  - "un reset por RTS mata la placa";
  - `flash-diag.ps1`.
- COM4 y las rutas `C:\Pastiya`.
- El deep sleep y el DS3231.
- Docker y WSL: no se usan; PostgreSQL es nativo.

**Lo que sigue valiendo:** no borrar ni mover `2-proyecto\respaldo-flash\`, que es el respaldo original de la placa.
