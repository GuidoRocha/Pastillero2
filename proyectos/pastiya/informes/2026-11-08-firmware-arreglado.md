# Firmware arreglado para el pastillero nuevo (08/11/2026)

> **Esto es la copia sin secretos.** Los cambios de acá **no llegan solos** al sistema real: el
> Claude de la PC aplica lo mismo en `C:\Pastillero` (los archivos y las funciones están abajo,
> con rutas relativas), compila, vuelve a generar el `.bin` y recién ahí se carga en un
> pastillero. Acá no se compiló para el ESP8266, no se tocó el puerto serie y no se cargó nada.

Para: Adriel. Qué hice: apliqué en la copia los arreglos de **prioridad alta** de la
[revisión del 03/11](2026-11-03-revision-de-codigo.md), con las pruebas que los cubren, y dejé
escrito cómo se carga el firmware en un pastillero nuevo y qué hay que configurar por unidad.

---

## 1. Qué errores había y qué cambió

### 1.1 Firmware: doble dosis (prioridad alta)

**El error.** Una toma que vencía mientras otra sonaba sin confirmar sonaba apenas se
confirmaba la primera, sin tope de atraso. Ejemplo: la de las 08:00 suena y nadie la confirma
hasta las 21:30; la de las 20:00 venció en el medio. Al apretar CONFIRMAR, arrancaba enseguida
la de las 20:00: dos pastillas seguidas.

**El arreglo** (es el parche `parches/firmware-arreglos.patch`, aplicado tal cual con `git apply`):

| Archivo | Función / lugar | Cambio |
| --- | --- | --- |
| `pastiya-migracion\2-proyecto\PastilleroFirmware\src\config.h` | constantes de tiempo, al lado de `NTP_JUMP_LATE_MAX_S` | Nueva constante `cfg::BUSY_LATE_MAX_S = 3600` (1 hora). **El valor lo confirmás vos.** |
| `...\PastilleroFirmware\src\core\sleep_plan.cpp` | `shouldRingLate()` | Una línea nueva: si la toma venció hace más de `BUSY_LATE_MAX_S`, no suena aunque haya caído en el tramo ocupado. Queda como **NO TOMADA**, igual que una toma vencida sin tramo. |
| `...\PastilleroFirmware\src\core\sleep_plan.h` | comentario de `shouldRingLate` | Explica el tope. |
| `...\PastilleroFirmware\test\native\test_standalone\test_main.cpp` | `test_late_ring_policy` y la nueva `test_dose_overdue_more_than_an_hour_while_ringing_is_skipped` | Prueban el borde exacto del tope y el escenario 08:00 → 21:30: la de las 20:00 queda NO TOMADA y una de las 21:00 (30 min de atraso) sí suena. Sin la línea del arreglo, las dos fallan (lo verifiqué sacándola y volviéndola a poner). |
| `...\PastilleroFirmware\docs\decisions\0008-tope-de-atraso-en-tramo-ocupado.md` | nuevo ADR | Deja registrada la decisión, como pide el `CLAUDE.md` del firmware. |

Lo que **no** cambia: las tomas encadenadas de la mañana (08:00, 08:01, 08:05) siguen sonando
todas; la gracia de 5 min sigue igual; la memoria RTC y los archivos de la flash no cambian de
formato.

### 1.2 Firmware: las pruebas nativas no compilaban en Linux (prioridad media, hacía falta acá)

| Archivo | Lugar | Cambio |
| --- | --- | --- |
| `...\PastilleroFirmware\platformio.ini` | `[env:native]`, `build_flags` | `-DUNITY_EXCLUDE_LIMITS_H`. En Linux, `limits.h` define la macro `NAME_MAX` y pisa `core::NAME_MAX` de `pill_label.h:11`: sin el flag, tres suites no compilan. En Windows no cambia nada. |

### 1.3 Servidor: webhook de Telegram abierto (prioridad alta)

**El error.** `POST /webhooks/telegram` controlaba el secreto solo si había uno configurado, y
la plantilla `.env.example` lo trae vacío. Cualquiera que llegara al puerto podía hacerse pasar
por Telegram. Además la comparación del secreto no era en tiempo constante.

**El arreglo** (hecho a mano siguiendo el parche `parches/backend-12-arreglos.patch`, solo esta parte):

| Archivo | Función | Cambio |
| --- | --- | --- |
| `pastiya-migracion\2-proyecto\Pastillero\src\modules\channels\inbound.ts` | `inboundRoutes` | Con `TELEGRAM_POLLING=true` la ruta **no se registra** (nadie tiene que postear ahí). Sin `TELEGRAM_WEBHOOK_SECRET` tampoco, y lo avisa con un `warn` en el log. Con secreto, el header `X-Telegram-Bot-Api-Secret-Token` se compara con `timingSafeEqual`. |
| `...\Pastillero\scripts\telegram-webhook.ts` | `set` | Si falta `TELEGRAM_WEBHOOK_SECRET`, no registra el webhook y lo dice (antes lo registraba "SIN secret_token", apuntando a una ruta que ahora no existe). |

**Qué cambia en el sistema real:** hoy corre con `TELEGRAM_POLLING=true` (ver
`05-SERVIDOR-Y-BOT.md`), así que la ruta abierta simplemente desaparece. El bot sigue andando
igual por polling. Si algún día pasa a webhook, hace falta definir `TELEGRAM_WEBHOOK_SECRET`
(solo el nombre: el valor lo genera el dueño y no se pega en ningún lado).

### 1.4 Servidor: el polling perdía mensajes (prioridad alta)

**El error.** En `startTelegramPolling`, `offset = update.update_id + 1` se hacía **antes** de
guardar el mensaje. Si la base fallaba justo ahí, Telegram daba el mensaje por entregado y se
perdía.

| Archivo | Función | Cambio |
| --- | --- | --- |
| `...\Pastillero\src\modules\channels\inbound.ts` | `startTelegramPolling` | El `offset` avanza **después** de guardar. Si la base falla, se reintenta a los 5 s con el mismo mensaje; el dedupe por (canal, chat, mensaje) evita procesarlo dos veces. |
| `...\Pastillero\tests\unit\inbound-telegram.test.ts` | nuevo | 3 pruebas: con polling o sin secreto la ruta da 404; con secreto, sin header, header malo o del mismo largo da 401 y el bueno 200; y el polling pide dos veces desde 0 cuando la base falla y recién después desde 11. |

### 1.5 Qué NO apliqué (y por qué)

- **Bit `radioWasOn` en la memoria RTC** (`wake_state.h/.cpp`, está en el mismo parche del
  firmware): es la mitad del arreglo de prioridad media "bucle de reinicios si se cuelga con la
  radio prendida". El parche trae el bit pero **no** la espera antes de reintentar en `src/app`.
  Un campo que nadie usa no arregla nada, y escribir la parte de `src/app` sin poder compilar
  para el ESP8266 sería inventar. Queda para el Claude de la PC, con el parche como guía.
- **Los otros 10 arreglos del servidor** del parche `backend-12-arreglos.patch` (409 de
  polling, `answerCallbackQuery`, reintentos cada 5 min, `trustProxy`, avisos de vinculación,
  texto de consentimiento, etc.): son de prioridad media o baja, y varios piden tu OK (el texto
  del consentimiento, por ejemplo). Verifiqué que el parche entero **sigue aplicando limpio**
  sobre la copia (`git apply --check`), así que el Claude de la PC lo puede aplicar cuando lo
  decidas.
- **Prioridad media del firmware que necesita tu decisión:** dos bips sin hora, apagar la luz
  del LCD a los 30 min de silencio, descartar un `now` del servidor corrido más de 360 s,
  mostrar "PILAS BAJAS" 6 s. No las toqué.

---

## 2. Compilación y pruebas

| Qué | Resultado |
| --- | --- |
| `pio run -e d1mini` (firmware del producto) | **No se pudo acá.** PlatformIO se instaló de PyPI, pero al bajar la plataforma `espressif8266` falla con `HTTPClientError`: el registro de PlatformIO está fuera de la red permitida (solo PyPI, npm y GitHub). No insistí. |
| `pio test -e native` | Falla por lo mismo (plataforma `native`). |
| Pruebas nativas **compiladas a mano** con `g++` (Unity y ArduinoJson 7.4.2 clonados de GitHub, mismos flags que `[env:native]`) | **192 pruebas, 0 fallas** en las 7 suites (eran 191; se suma el escenario nuevo, y el borde del tope va dentro de `test_late_ring_policy`). |
| Mutación: sin la línea del tope | `test_standalone`: 2 fallas (las dos pruebas nuevas). Con la línea: 0. |
| Sin `-DUNITY_EXCLUDE_LIMITS_H` | `test_deepsleep`, `test_standalone` y `test_sync` **no compilan** (`pill_label.h:11`). Con el flag, compilan. |
| Servidor: `npm ci` | OK (303 paquetes). |
| Servidor: `npx vitest run` (unitarias) | **422 pruebas, 0 fallas** (eran 419 + 3 nuevas). |
| Servidor: `npm run typecheck`, `eslint` y `prettier --check` sobre los archivos tocados | OK. |
| Servidor: `npm run test:int` | **No se corrió**: necesita Postgres. |

**Importante:** el archivo listo `firmware\pastiya-d1mini.bin` (del 28/10) **no tiene este
arreglo**. Hay que recompilar en la PC (sección 3, paso 2) y actualizar el SHA-256 de
`firmware\LEEME.txt`.

---

## 3. Cómo se carga en un pastillero nuevo (solo descripción)

Todo esto lo hace el Claude de la PC con vos; acá no se cargó nada. La herramienta es
`herramientas\cargar-firmware.ps1`, que se abre con doble clic en `Cargar-Firmware.cmd`
(detalle en `CONTEXTO TOTAL\04-FIRMWARE.md`, sección 17).

1. **Aplicar los cambios en `C:\Pastillero`.** Los archivos de la sección 1 (mismas rutas
   relativas). Verificación: `pio test -e native` tiene que dar **192** pruebas en verde.
2. **Compilar y generar el `.bin`.** `Cargar-Firmware.cmd -Compilar` compila el entorno
   `d1mini` y carga ese (queda en `PastilleroFirmware\.pio-build\d1mini\firmware.bin`).
   Después, copiar ese `.bin` a `firmware\pastiya-d1mini.bin` y poner el SHA-256 nuevo y la fecha
   en `firmware\LEEME.txt`, para que los próximos pastilleros se carguen con doble clic, sin
   PlatformIO.
3. **Conviene cargar la placa D1 mini pelada, antes de soldarla.** Así anda el auto-reset del USB
   de la placa y el script no necesita que el firmware conteste. Con la placa ya armada
   (D0 a RST con 47 kΩ) el script le pide al firmware que entre en modo carga (`flash`); si la
   placa está vacía nadie contesta y prueba igual con el auto-reset (`--before default_reset`).
4. **Qué hace el script por dentro:** busca el puerto del CH340 (si no, COM6), busca Python con
   esptool (el de PlatformIO o `py`), abre el puerto con **DTR y RTS en falso**, escribe `flash`
   (si está dormido, un pulso de RTS de 150 ms, que equivale a CONFIRMAR, y repite), y sube con
   `esptool_quiet.py --chip esp8266 --baud 460800 --before no_reset --after hard_reset
   write_flash 0x0 <bin>`. Al terminar, el pastillero arranca solo.
5. **Reglas que siguen valiendo:** nunca los botones Upload/Monitor de VS Code (resetean la
   placa, y un reset es CONFIRMAR); nunca cargar un entorno `bench_*` en el armado real; el
   entorno `d1mini` es para el cableado de ADR 0004 (CONFIRMAR y D0 a RST, buzzer en D5, verde en
   D3, azul en D4, transistor del LCD en D8).

---

## 4. Qué hay que configurar por unidad (sin ningún valor)

Un pastillero recién cargado arranca con el código `PB-` + id del chip y sin servidor, sin Wi-Fi
y sin alarmas. Por cada unidad nueva:

| Qué | Dónde se hace | Cómo |
| --- | --- | --- |
| **Código del pastillero** (`PB-XXXXXX`) y **secreto** (64 hex) | En el servidor: `npm run provision:device -- --json` (carpeta `Pastillero`). Opcional `--tz` para la zona horaria y `--code` para elegir el código. | El secreto se muestra **una sola vez** y queda cifrado en la base con la clave `DEVICE_SECRET_KEK` (solo el nombre). No se pega en ningún documento ni chat. |
| **Provisión en el pastillero** | Consola serie (`Consola-Pastillero.cmd`, DTR y RTS en falso), con el pastillero en reposo | `server http://<IP-de-la-PC>:3000` y después `provision PB-XXXXXX <hex64>`. Reinicia, borra la cola y marca el set como sin sincronizar: las alarmas van a venir del servidor. El secreto nunca se imprime. |
| **URL del servidor** | Consola (`server ...`) o `Cambiar-Servidor-Pastillero.cmd` | Solo `http://`, sin path. Si cambia la IP de la PC, se repite. |
| **Wi-Fi** (nombre y clave de la red) | En el pastillero: menú **Wi-Fi > Elegir red** (clave con los botones) o **Desde celular** (portal "PastiYa"); o `Configurar-WiFi-Pastillero.cmd` por el cable | Se guarda en la zona del SDK de la flash **solo si conecta**. La clave no se imprime nunca. |
| **Zona horaria** | Al provisionar (`--tz`), si no la de `DEFAULT_TZ` del servidor | Viaja en el `sync`. |
| **Vinculación con el bot** | El cuidador le manda el código al bot y aprieta **CONFIRMAR** en el pastillero | El `button_press` cierra la vinculación. Después las alarmas se cargan desde el bot. |
| **Verificar** | Consola: `net` | Tiene que decir provisionado, la URL, Wi-Fi conectado y el último sync. |
| **Dejarlo limpio** | Consola: `history clear`; borrar las alarmas de prueba desde el bot | Regla de la versión final: nada de alarmas ni historial de prueba en un pastillero real. |
| **Etiqueta** | En la caja | El código `PB-XXXXXX`, nada más. |

Variables del servidor que intervienen (solo nombres): `DEVICE_SECRET_KEK`, `DEFAULT_TZ`,
`DATABASE_URL`, `CHANNEL`, `TELEGRAM_BOT_TOKEN`, `TELEGRAM_POLLING`, `TELEGRAM_WEBHOOK_SECRET`.

---

## 5. Pendientes

1. **Tu decisión:** el valor de `BUSY_LATE_MAX_S` (1 h). Con 30 min sería como el salto de NTP;
   con 2 h más tolerante. Se cambia una sola constante.
2. **Claude de la PC:** aplicar la sección 1 en `C:\Pastillero`, correr `pio test -e native`
   (192) y `pio run -e d1mini`, regenerar `firmware\pastiya-d1mini.bin` y su SHA-256 en
   `firmware\LEEME.txt`. El pastillero real (PB-TKW37M) tiene el firmware del 28/10 con el error
   de la doble dosis: cuando vos quieras, se actualiza con `Cargar-Firmware.cmd` (lo físico lo
   hacés vos).
3. **Prioridad media del firmware** (sección 1.5): el bucle de reinicios con la radio prendida
   necesita la parte de `src/app` que el parche no trae; las otras cuatro necesitan tu OK.
4. **Los 10 arreglos restantes del servidor:** el parche aplica limpio; varios piden tu OK
   (texto de consentimiento, `trustProxy`).
5. **`CONTEXTO TOTAL\04-FIRMWARE.md`** dice "191 pruebas": con esto son 192. Lo actualiza el
   Claude de la PC cuando aplique los cambios.
6. **No se pudo acá:** compilar para el ESP8266 ni correr `pio test` (registro de PlatformIO
   fuera de la red permitida) ni las pruebas de integración del servidor (sin Postgres).


---

**Siguió después:** la [auditoría a fondo del firmware del 08/11](2026-11-08-auditoria-firmware.md), con 30 hallazgos confirmados (ninguno alto) y lo que decide Adriel.
