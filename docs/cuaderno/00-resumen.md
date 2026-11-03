# Pastiya: análisis inicial antes de implementar (2026-10-27)

En esta página

1.  [1. Qué hay en cada zip](00-resumen.md)
2.  [2. Estado del prototipo (medido el 2026-10-27 por COM4)](00-resumen.md)
3.  [3. Hallazgos que condicionan el diseño](00-resumen.md)
4.  [4. Arquitectura propuesta en AWS](00-resumen.md)
5.  [5. Plan por etapas](00-resumen.md)
6.  [6. Preguntas abiertas para el dueño](00-resumen.md)
7.  [7. Índice de informes](00-resumen.md)

Este resumen junta lo que salió de leer los dos zips, el manual de armado y la consola serie del prototipo conectado. El detalle, con archivo:línea, está en los informes `01` a `07` de esta carpeta. Si un informe contradice este resumen, vale lo que dice acá, que incorpora la medición real del puerto serie.

## 1. Qué hay en cada zip

| Repo                    | Estado                                                                                                                           | Comentario                                                                                                                                          |
|-------------------------|----------------------------------------------------------------------------------------------------------------------------------|-----------------------------------------------------------------------------------------------------------------------------------------------------|
| `Pastillero/` (backend) | Etapas 0 a 5 completas. 280 tests unitarios y 101 de integración. Node 22, Fastify, Prisma, Postgres 16, pg-boss, docker compose | Solo se probó contra un simulador. **Telegram real nunca se probó.** El `.env` tiene cargados el token de Telegram, la clave de Gemini y la de Groq |
| `PastilleroFirmware/`   | Etapa F0: núcleo puro en `src/core` con 66 tests nativos y firmwares de banco. `main.cpp` es un stub                             | **Se escribió para otro hardware**: DS3231, PCF8574 con 8 LEDs, un solo botón en D6 y buzzer con transistor en D7                                   |

El contrato entre el dispositivo y el servidor está copiado en el firmware y es idéntico al del backend. Ese contrato es: HMAC-SHA256 con timestamp y nonce, `POST /api/v1/devices/sync`, `POST /api/v1/devices/events`, set compacto `{i,t,d,p,n,a}`, `local_change` e ids provisorios ≥30000.

## 2. Estado del prototipo (medido el 2026-10-27 por COM4)

- La placa aparece como `USB-SERIAL CH340 (COM4)`.
- **No arranca.** La consola a 74880 baudios muestra `ets Jan 8 2013,rst cause:2, boot mode:(2,7)` y después `Fatal exception (0)` en bucle.
- **Qué significa:** el modo de arranque 2 indica GPIO2 (D4) en **bajo** al encender. El ESP8266 necesita GPIO2 en alto para arrancar desde la flash.
- **Causa probable:** el LED rojo con 220 Ω a masa en D4 tira el pin hacia abajo. El manual dice que "destella solo al encender: es normal", pero en esta placa impide el arranque.
- Las fotos muestran lo mismo: el LCD tiene una fila de cuadros llenos, que es lo que muestra un LCD que nadie inicializó.
- **Arreglos posibles:**
  - \(a\) Intercambiar cables: el botón DÍA a D4 y el LED rojo a D6. Funciona con un LED bicolor o con LEDs separados. El botón solo no puede estar apretado al encender.
  - \(b\) Si el LED rojo es independiente, cablearlo activo-bajo: 3V3 → 220 Ω → LED → D4. Hay que invertir la lógica en el código.
- **Prueba rápida:** desconectar el cable del LED rojo de D4, encender y volver a leer la consola. Tiene que decir `boot mode:(3,x)`.

## 3. Hallazgos que condicionan el diseño

1.  **No se puede flashear nada del repo de firmware tal cual.**
    - `main.cpp` y los firmwares de banco usan el pinout viejo: ponen D7 como salida, y en el armado D7 es el botón HORA.
    - Se reutiliza casi todo `src/core`: cola, ids, HMAC, próxima alarma, máquina de la alarma, memoria RTC.
    - Hay que escribir desde cero el HAL, la red, la consola y el `main` para el armado real.
2.  **No hay reloj con pila (DS3231).**
    - El reloj interno del ESP8266 deriva entre 0,2 y 3 %.
    - Cada vez que se corta la energía (llave o cambio de pilas) se pierde la hora. Sin hora no se puede firmar: el HMAC admite ±300 s y la respuesta 401 no trae la hora del servidor.
    - Cambia la spec: NTP al arrancar, la hora del servidor (`now`) en cada sync, y el header `Date` como respaldo.
3.  **Ningún botón despierta al chip del deep sleep.** Del deep sleep solo se sale por RST.
    - Con deep sleep puro no funcionan ni la vinculación con el bot ni el modo configuración.
    - Recomendación: **light sleep con despertar por GPIO**. Todos los gestos funcionan, no hay resets (desaparece el riesgo de CONFIRMAR en GPIO0) y el jumper D0-RST deja de hacer falta. Cuesta unos 0,4 mA más.
4.  **El LCD va colgado de las pilas y domina el consumo:** entre 1 y 3 mA permanentes, aun con la luz apagada.
    - Autonomía estimada: unos 35 a 55 días con 3 AA. La spec prometía 6 meses.
    - Hay que medirlo. Si puede quedar enchufado por USB, el problema desaparece.
5.  **AWS: dos superficies.**
    - Telegram en producción exige webhook HTTPS, porque el polling está prohibido con `NODE_ENV=production`.
    - El pastillero habla HTTP plano.
    - Solución: Caddy delante. Sirve HTTPS para todo y HTTP solo para `/api/v1/devices/*` y `/health`.
    - El hostname queda grabado en el firmware, así que conviene decidir el dominio desde el principio.
6.  **El bot y el pastillero real.**
    - Con sync cada 60 min, un cambio hecho por el bot puede tardar 1 h en llegar, y salen avisos falsos de "no tuvimos noticias".
    - Propuesta: `SYNC_INTERVAL_MIN=15` y `DEVICE_DOWN_MULTIPLIER=8`.
    - El pairing se cierra **solo** con un evento `button_press` que llegue dentro de 10 min.
7.  **Correcciones chicas de backend antes del firmware:**
    - manejar `/start`;
    - corregir el texto "apretá el botón" para que diga "CONFIRMAR";
    - avisar cuando vence la vinculación;
    - tope de 32 alarmas en el bot;
    - bug de etiquetas en `local-change.ts:77`;
    - `answerCallbackQuery`;
    - secreto del webhook obligatorio en producción.

## 4. Arquitectura propuesta en AWS

- **Recursos:**
  - EC2 t4g.small con Ubuntu 24.04 y `docker compose`: app, Postgres 16 y Caddy;
  - Elastic IP;
  - security group con 80 y 443 abiertos (el 3000 y el 5432 nunca);
  - rol IAM con SSM y S3 para backups;
  - snapshots EBS con DLM;
  - alarma de CloudWatch y un Budget.
- **Región y costo:** us-east-1, unos US\$ 18–19 por mes (confirmar en la calculadora).
- **Dominio:** DuckDNS gratis, o uno propio.
- **Base y KEK nuevas en AWS.** Se provisiona ahí el pastillero real.

## 5. Plan por etapas

| Etapa                    | Contenido                                                                                                                                | Quién                            | Termina cuando                                                               |
|--------------------------|------------------------------------------------------------------------------------------------------------------------------------------|----------------------------------|------------------------------------------------------------------------------|
| A. Destrabar el hardware | Arreglo de GPIO2; instalar PlatformIO; firmware de diagnóstico con el pinout real: escáner I2C en el LCD, 3 botones, 2 LEDs, buzzer y A0 | Vos soldás, yo escribo y flasheo | Arranca, el LCD muestra texto, cada componente responde y A0 queda calibrado |
| B. Backend real en local | Correcciones chicas; docker local con un bot de Telegram de desarrollo en polling y el simulador web                                     | Yo, y vos con BotFather          | El recorrido completo del bot anda con Telegram real                         |
| C. AWS                   | Cuenta, EC2, dominio, Caddy, `.env` de producción, webhook, provisioning                                                                 | Te guío paso a paso              | El simulador contra AWS completa el recorrido con Telegram                   |
| D. Firmware sin red      | Hora, alarmas en flash, LCD, buzzer, LEDs, CONFIRMAR, light sleep                                                                        | Yo escribo, vos probás           | Suena a horario 3 días seguidos                                              |
| E. Firmware conectado    | HMAC, sync, cola de eventos, consola de provisioning, vinculación                                                                        | Yo escribo, vos probás           | El bot crea una toma y el pastillero real suena y avisa                      |
| F. Producto              | Modo configuración DÍA+HORA, portal Wi-Fi, pilas, consumo, una semana de prueba                                                          | Juntos                           | Una semana sin intervención                                                  |

La etapa D puede empezar contra el backend en docker local, antes de que exista AWS. Para eso la URL del servidor tiene que ser configurable por consola.

## 6. Preguntas abiertas para el dueño

1.  ¿El LED es bicolor de 3 patas, o son dos LEDs separados? ¿Podés re-soldar dos cables?
2.  ¿El botón grande CONFIRMAR ya está montado? ¿La llave basculante corta las pilas?
3.  ¿Tiene que andar a pilas sí o sí, o puede quedar enchufado a un cargador USB?
4.  ¿El buzzer es activo, o sea, suena con solo darle tensión?
5.  ¿Cuánto tiene que sonar una alarma antes de apagarse sola? Propuesta: 30 min, y después CONFIRMAR sigue registrando la toma como tardía.
6.  ¿Es una demo o lo va a usar una persona real? Eso define el plan de Gemini y si alcanza con HTTP en claro.
7.  ¿Tenés cuenta de AWS? ¿Dominio propio o DuckDNS?
8.  ¿El bot del `.env` es el definitivo? Propuesta: crear otro bot solo para desarrollo.

## 7. Índice de informes

- [`01-contrato-dispositivo-servidor.md`](01-contrato-dispositivo-servidor.md): endpoints, HMAC, set compacto, eventos, códigos de error.
- [`02-simulador-como-spec.md`](02-simulador-como-spec.md): el simulador leído como especificación funcional, con sus bugs.
- [`03-firmware-existente.md`](03-firmware-existente.md): módulo por módulo, qué se reutiliza y qué falta.
- [`04-hardware-real-vs-spec.md`](04-hardware-real-vs-spec.md): pines, hora sin DS3231, sueño, A0, LCD, energía.
- [`05-despliegue-aws.md`](05-despliegue-aws.md): variables, rutas, Caddy, costos, operación.
- [`06-bot-telegram.md`](06-bot-telegram.md): recorrido del usuario, notificaciones, IA, riesgos.
- [`07-critico-cruce.md`](07-critico-cruce.md): contradicciones resueltas, verificación de las 10 afirmaciones críticas, huecos y decisiones.
- [`manual-armado.txt`](manual-armado.md): texto del PDF del manual.

Archivo: `00-resumen.md`
