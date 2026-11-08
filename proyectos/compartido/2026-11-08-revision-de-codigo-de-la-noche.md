# Revisión de código de la noche del 08/11/2026

Para Adriel. Anoche un flujo de agentes revisó cinco entregables del repo, uno por uno: primero un revisor buscó errores y los anotó con evidencia, después otro agente intentó reproducir cada uno (si no se reproducía, se descartaba), y recién ahí se arregló y se volvió a probar todo. Este documento resume qué salió de eso. Todo quedó en la copia de trabajo del repo, **sin commit ni push**: los cambios están hechos pero no subidos.

Resultado en una línea: **33 hallazgos, 33 confirmados, 33 arreglados, 0 descartados.** En tres de los de trading se aplicó la parte que se podía hacer acá y el resto quedó anotado como mejora (más abajo está el motivo de cada uno). Son 16 archivos tocados (+813 / −222 líneas) más un archivo de pruebas nuevo sin versionar.

## Qué se revisó

| Entregable | Dónde está | Qué es |
| --- | --- | --- |
| Sitios | `proyectos/servicios-digitales/sitios/` | Las dos páginas de muestra: el bodegón (carta, reservas, QR, panel del dueño) y el de oficios (plomería y electricidad, presupuesto con fotos) |
| ESP32 | `proyectos/copiloto-eco/esp32/` | Firmware del copiloto eco, la app del celular y su LEEME |
| Trading | `proyectos/trading/simulador/` | Recolector de OKX, backtest, agente de Testnet, velas e informe semanal |
| Prompter | `proyectos/prompter/paso3/` | El medidor de tokens que lee los transcriptos y compara tareas con y sin prompter |
| WhatsApp | `pastiya-migracion/2-proyecto/Pastillero/` | La guía `docs/whatsapp-listo-para-usar.md` y el script `scripts/whatsapp-plantillas.mjs` (no se tocó nada de `src/` ni de `tests/`) |

## Tabla por entregable

| Entregable | Hallazgos | Confirmados | Arreglados | Verificación final |
| --- | --- | --- | --- | --- |
| Sitios | 10 | 10 | 10 | Playwright sobre `dist/` regenerado con `envolver.py`: 155 chequeos en verde, 0 errores de consola y 0 diálogos en todos los flujos; 9 casos de reloj falso para el horario del bodegón y 10 para el estado de oficios; 32 mediciones de contraste, todas ≥ 4,5 (mínima 5,08); a 400 px, Pixel 7 y 1280 px en claro y oscuro sin scroll horizontal ni textos cortados; 27 capturas revisadas a ojo |
| ESP32 | 3 | 3 | 3 | Compila con arduino-cli 1.2.2 y core esp32 3.3.12: 1.148.791 bytes (36 %) y 44.404 de RAM, en las dos variantes (`FUENTE_ELM327` 1 y 0), sin errores; arnés en la PC que compila el `.ino` real con stubs: pasó de 15 fallas a 0 en 47 chequeos; Playwright sobre la app: 28 chequeos, 0 fallas, sin errores JS. **Falta probar en la placa** (ya anotado en el LEEME) |
| Trading | 10 | 10 | 10 (3 con una parte anotada como mejora) | `py_compile` de los 7 `.py`; `test_simulador.py` 14/14 (eran 9, se sumaron 5 y se ampliaron 3); `test_revision.py` del revisor, una prueba por hallazgo, pasó de 10 fallas a 10/10; los comandos del LEEME corren sin red (backtest, agente en `--dry-run`, informe `--sin-red`, `velas.py --info`); el backtest da lo mismo con tres `PYTHONHASHSEED` distintos |
| Prompter | 7 | 7 | 7 | `py_compile` OK; pruebas unitarias en memoria (precios, uso, regex de no-pedidos, rutas Windows y Posix); transcripto sintético con cada tarea en el valor calculado a mano; transcripto real de 190 MB: totales idénticos entre la versión vieja y la nueva (2.250 llamadas, 729,82 USD) con 74,95 USD reatribuidos a la tarea correcta; privacidad: el texto de los pedidos no aparece en pantalla ni en el CSV salvo con `--con-texto` |
| WhatsApp | 3 | 3 | 3 | `vitest` del canal 24/24 y la suite unitaria completa 422/422 (21 archivos); `eslint` y `prettier --check` limpios; el script probado sin `dist/`, con `dist/` recién compilado (payloads idénticos byte a byte) y con `dist/` más viejo que `src/`; el bloque de la firma probado en tres escenarios copiándolo tal cual de la guía |

## Lo que se arregló

### Sitios (`proyectos/servicios-digitales/sitios/`)

1. **sitios-1 · `bodegon-demo.html`, `LEEME.md`** — La reserva ya no acepta fechas pasadas ni de 2030, y para "hoy" descarta las franjas que ya pasaron (con una hora de margen) distinguiendo "Hoy ya no quedan turnos" de "Ese día está cerrado".
2. **sitios-2 · `bodegon-demo.html`, `oficios-demo.html`** — Todo lo que viene del usuario o de `localStorage` pasa por `esc()` antes de pintarse, así que un nombre o teléfono con HTML adentro se ve como texto y no se ejecuta.
3. **sitios-3 · `bodegon-demo.html`** — El aumento por porcentaje redondea a los $100 igual en la vista previa que al aplicar, y el campo recuerda el último porcentaje usado.
4. **sitios-4 · `bodegon-demo.html`, `LEEME.md`** — El QR codifica la URL pública del sitio (con respaldo si hay datos viejos guardados) y la muestra en texto debajo para que se pueda verificar.
5. **sitios-5 · `bodegon-demo.html`** — La tabla de platos del panel se apila como tarjetas en el celular (en escritorio no cambia) y los 24 controles que no tenían nombre accesible ahora lo tienen.
6. **sitios-6 · `oficios-demo.html`** — La barra flotante de "PRESUPUESTO" en el celular tenía contraste 1,41; ahora 11,28 en claro y 16,78 en oscuro.
7. **sitios-7 · `oficios-demo.html`** — Nuevos tokens de color para los eyebrows, los pasos, "¡Urgente!" y el estado: las 32 mediciones de contraste quedaron por encima de 4,5 en los dos temas.
8. **sitios-8 · `oficios-demo.html`** — El cartel de horario calcula bien "hoy", "mañana" y "el lunes" (el sábado a la noche decía mal) y se refresca solo cada minuto.
9. **sitios-9 · `oficios-demo.html`, `LEEME.md`** — Tope de 4 fotos visible y avisado con toast, las fotos quedan en el orden elegido y cada una tiene su botón "×" para quitarla.
10. **sitios-10 · `oficios-demo.html`** — El segmentado de urgencia y el botón de fotos muestran el foco al tabular, "Urgencia" pasó a `fieldset`/`legend` y la etiqueta de fotos quedó enlazada al control.

### ESP32 (`proyectos/copiloto-eco/esp32/`)

1. **esp32-1 · `copiloto_esp32/copiloto_esp32.ino`, `LEEME.md`** — La conexión Bluetooth al ELM327 (hasta 32 s) pasó a una tarea aparte de FreeRTOS con estado `OBD_CONECTANDO` y tope de 60 s, así la tira sigue barriendo, el botón responde y los bips duran 60 ms en vez de 32 segundos mientras busca.
2. **esp32-2 · `copiloto_esp32.ino`, `app/index.html`, `LEEME.md`** — El formato corto por BLE es ahora hexadecimal de 15 caracteres fijos (rpm, km/h, acelerador, modo, aviso, luz, contador y banderas), con lo que la app deja de hablar dos veces el mismo aviso y recupera "obd" y "mudo".
3. **esp32-3 · `copiloto_esp32.ino`, `LEEME.md`** — El modo banco prendido desde la app se apaga solo si se corta el BLE o la app deja de mandar lecturas 3 s, y vuelve a leer el auto real; el banco desde el monitor serie sigue como estaba.

### Trading (`proyectos/trading/simulador/`)

1. **trading-1 · `agente.py`, `LEEME.md`** — La URL de Binance se valida de verdad (solo `https`, solo `testnet.binance.vision`, sin usuario, puerto raro, ruta ni query): rechaza 7 variantes maliciosas y acepta 3 formas equivalentes.
2. **trading-2 · `agente.py`, `informe_semanal.py`, `LEEME.md`** — La pérdida máxima diaria se mide de verdad (USDT gastados hoy menos lo que vale el BTC comprado) y se anota en `estado`; nuevo descarte por exposición total cuando lo comprometido más la próxima operación supera el capital.
3. **trading-3 · `agente.py`** — Las señales ya vistas se reconocen al reiniciar con una clave única `trader|inst|lado|precio` que sobrevive la ida y vuelta por SQLite, así el agente no vuelve a pedir aprobación por lo mismo.
4. **trading-4 · `backtest.py`, `agente.py`, `LEEME.md`** — Nueva opción `--solo-long` y resultado por lado; el agente elige los traders con la misma función que el backtest (`elegir` sobre el último ranking), en vez de una lista aparte.
5. **trading-5 · `backtest.py`** — `mes_siguiente()` reemplaza el "+31 días": con un ranking del 31/05 el backtest mide junio y no se saltea el mes.
6. **trading-6 · `okx_publico.py`, `backtest.py`, `LEEME.md`** — El recolector pagina el historial de posiciones hasta 300 y sigue a los traders que cayeron del ranking en los últimos 90 días; el veredicto avisa "Resultado sesgado" si faltan datos de más del 20 % de los elegidos.
7. **trading-7 · `informe_semanal.py`, `LEEME.md`** — La ganancia acumulada se compara con bitcoin sin operar desde la primera compra (antes se comparaba con los últimos 7 días, que no es el mismo período).
8. **trading-8 · `agente.py`** — Si OKX o Telegram se caen, el agente lo loguea y sigue en vez de morir; si no pudo leer la respuesta, no compra aunque el "Sí" llegue después; el `offset` de `getUpdates` se guarda en `estado`.
9. **trading-9 · `okx_publico.py`, `LEEME.md`** — Los traders simulados usan una semilla derivada de la fecha en vez de `hash(fecha)`, así el modo simulado da lo mismo en cualquier proceso.
10. **trading-10 · `backtest.py`, `LEEME.md`** — El retorno de cada operación se recorta en proporción al tiempo que se tarda en entrar (retraso más demora): +1 % en 70 minutos con 35 de espera acredita 0,5 %, y queda documentado como `modelo_entrada`.

### Prompter (`proyectos/prompter/paso3/`)

1. **prompter-1 · `medir_tokens.py`, `LEEME.md`** — Los subagentes lanzados por un Workflow se atribuyen a la tarea que lo lanzó leyendo el `toolUseResult` (tolerando rutas de Windows), no a la tarea que estaba corriendo a esa hora: en el transcripto real se mueven 74,95 USD (10,3 %) sin cambiar los totales.
2. **prompter-2 · `medir_tokens.py`, `LEEME.md`** — Los ecos de comandos (`/model`, stdout locales, "[Request interrupted by user]") dejan de contarse como pedidos: 74 tareas pasan a 68, con los mismos tokens y dólares.
3. **prompter-3 · `medir_tokens.py`, `LEEME.md`** — Solo cuentan como subagentes los `agent-*.jsonl` con llamadas o herramientas; los `journal.jsonl` y archivos vacíos quedan afuera (118 → 106).
4. **prompter-4 · `medir_tokens.py`** — `--hasta` incluye el día completo (hasta las 23:59:59), antes dejaba afuera las tareas de la tarde en adelante.
5. **prompter-5 · `medir_tokens.py`, `LEEME.md`** — Una tarea con un modelo sin precio muestra "-" en vez de 0,00 y la fila de USD de la comparación la deja afuera avisando cuántas quedaron afuera.
6. **prompter-6 · `medir_tokens.py`, `LEEME.md`** — Opus 4 y 4.1 cobran 15/75 USD por millón (antes se les aplicaba el precio de 4.5): 1 M de entrada pasa de 5,00 a 15,00 USD.
7. **prompter-7 · `medir_tokens.py`, `LEEME.md`** — Se reconoce el modo rápido (`usage.speed == "fast"`) con su tabla de precios (Opus 5.5 8/40, Opus 5 10/50) y una columna `llamadas_rapidas`.

### WhatsApp (`pastiya-migracion/2-proyecto/Pastillero/`)

1. **whatsapp-1 · `docs/whatsapp-listo-para-usar.md`** — La opción 3 de la sección 9 decía algo falso sobre los botones (que el adapter solo los agrega si la definición los tiene); ahora describe lo que hace el código y propone el cambio completo (`definition.buttons ?? []` en `adapter.ts:172` sin tocar `enqueueDirect`) y qué pruebas actualizar. Sigue siendo una propuesta, `src/` no se tocó.
2. **whatsapp-2 · `docs/whatsapp-listo-para-usar.md`** — El bloque para probar la firma sin Meta ya no rompe si la variable no está en la shell: carga el `.env` con `process.loadEnvFile` (sin pisar lo exportado), avisa si falta y no cierra la shell; fila nueva en la tabla de la sección 12.
3. **whatsapp-3 · `scripts/whatsapp-plantillas.mjs`, `docs/whatsapp-listo-para-usar.md`** — El script compara la fecha de `dist/` contra `src/` y usa el fuente si `dist/` está viejo, y la línea "Origen de los textos" va por stderr para que `--json` siga siendo JSON válido.

## Confirmado pero no arreglado, y por qué

Los tres son partes de hallazgos de trading que sí se arreglaron en lo principal; lo que falta quedó escrito en `proyectos/trading/simulador/LEEME.md`, sección "Lo que falta".

1. **trading-10, entrada con velas de 1 minuto.** Se aplicó el recorte proporcional que el propio hallazgo recomendaba como mínimo. Entrar a precio real de klines de 1 minuto necesita red, una tabla de velas intradía por instrumento (los traders de OKX operan ETH-USDT-SWAP y otros; `velas.py` solo tiene BTCUSDT diario) y no existe serie intradía para el modo simulado: es un cambio de alcance mayor.
2. **trading-3, columna `UNIQUE` o `subPosId` de OKX.** La clave única en Python cierra el bug y las pruebas lo demuestran; cambiar el esquema de `senales` o pasar a `subPosId` obligaría a migrar la `agente.sqlite` que ya tenés y a tocar `informe_semanal.py`. Quedó como mejora.
3. **trading-2 y trading-4, documentarlo en `PROMPT.md`.** Ese archivo está en `proyectos/trading/`, fuera de la carpeta `simulador/` a la que se limitó el trabajo. Lo que mide la pérdida diaria y que el veredicto que vale es el de `--solo-long` quedó en `simulador/LEEME.md`, con la nota de que el prompt no se tocó.

## Descartado

Ninguno: los 33 hallazgos se reprodujeron antes de arreglarse.

## Lo que queda para vos

- **ESP32:** confirmar en la placa que la tira barre, el botón responde y los bips son cortos mientras dice "Buscando ELM327...". Es lo único que no se puede probar en la PC.
- **Commit:** los 16 archivos y el `test_revision.py` nuevo (157 líneas, pruebas de regresión, una por hallazgo) están en el árbol de trabajo sin subir. Los `dist/` que se regeneraron para probar están en `.gitignore` y no entran.
- **PROMPT.md de trading:** si querés que el prompt también diga lo de la pérdida diaria y `--solo-long`, es un cambio chico aparte.
- Los scripts de Playwright, el arnés de C++ del ESP32, el transcripto sintético del prompter y las capturas quedaron en la carpeta temporal de la sesión de la nube, no en el repo: sirvieron para verificar, pero si querés conservar alguno hay que copiarlo adentro de `proyectos/`.
