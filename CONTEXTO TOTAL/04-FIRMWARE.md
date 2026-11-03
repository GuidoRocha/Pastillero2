# 04 · Firmware del pastillero: cómo funciona el programa

> **Estado real al 28/10/2026.** Este documento describe el firmware **que está cargado hoy** en el pastillero real (código **PB-TKW37M**). Es la versión final que se presenta.
> Si algo de otro documento viejo te dice distinto, vale esto. También valen `10-CONTEXTO-TECNICO-PARA-CLAUDE.md`, `historia\PROBLEMAS.md` y `09-TRASPASO-OTRA-PC-Y-OTRO-CLAUDE.md`.
>
> Cuando un dato no se pudo comprobar en el código ni en esos documentos, aparece como **(a verificar)**.

**Para quién es:** para el dueño, para cualquier persona que agarre el proyecto de cero y para otro asistente de IA.
No hace falta saber programar para la primera mitad (secciones 1 a 9). De la 10 en adelante es más técnico.

---

## Índice

1. [El firmware en un minuto](#1--el-firmware-en-un-minuto)
2. [Dónde está el código y cómo está ordenado](#2--dónde-está-el-código-y-cómo-está-ordenado)
3. [El arranque: CONFIRMAR es un reset](#3--el-arranque-confirmar-es-un-reset)
4. [El sueño: light sleep en tramos de 60 s con la pantalla apagada](#4--el-sueño-light-sleep-en-tramos-de-60-s-con-la-pantalla-apagada)
5. [La hora: sin reloj con pila, NTP cada 6 h](#5--la-hora-sin-reloj-con-pila-ntp-cada-6-h)
6. [La alarma: cómo suena, "NO TOMADA" y la confirmación](#6--la-alarma-cómo-suena-no-tomada-y-la-confirmación)
7. [La pantalla de reposo](#7--la-pantalla-de-reposo)
8. [El menú de configuración, pantalla por pantalla](#8--el-menú-de-configuración-pantalla-por-pantalla)
9. [El Wi-Fi: tres formas de cargarlo](#9--el-wi-fi-tres-formas-de-cargarlo)
10. [Qué guarda y dónde (LittleFS y memoria RTC)](#10--qué-guarda-y-dónde-littlefs-y-memoria-rtc)
11. [La conexión con el servidor (protocolo)](#11--la-conexión-con-el-servidor-protocolo)
12. [Llevar el pastillero a otra red](#12--llevar-el-pastillero-a-otra-red)
13. [El arreglo de la radio (RF_PRE_INIT)](#13--el-arreglo-de-la-radio-rf_pre_init)
14. [El manejo propio del LCD](#14--el-manejo-propio-del-lcd)
15. [Pines, buzzer, LEDs y pilas desde el firmware](#15--pines-buzzer-leds-y-pilas-desde-el-firmware)
16. [Entornos de PlatformIO](#16--entornos-de-platformio)
17. [Compilar, probar y cargar](#17--compilar-probar-y-cargar)
18. [La consola serie y todos sus comandos](#18--la-consola-serie-y-todos-sus-comandos)
19. [Qué cambió respecto de `docs/spec.md`](#19--qué-cambió-respecto-de-docsspecmd)
20. [Trampas conocidas](#20--trampas-conocidas)
21. [Lo que no se pudo verificar](#21--lo-que-no-se-pudo-verificar)

---

## 1 · El firmware en un minuto

El pastillero es un **Wemos D1 mini clon (ESP8266)** con:
- una pantalla LCD de 16x2;
- tres botones: **CONFIRMAR**, **DÍA** y **HORA**;
- un buzzer;
- un LED verde y un LED azul.

Lo que hace el programa, en orden de importancia:

1. **Suena a la hora de cada toma, aunque no haya Wi-Fi ni servidor.** Nada de la red está en el camino del buzzer.
2. **Se confirma con CONFIRMAR.** A los 3 minutos sin confirmar, marca la toma como **"NO TOMADA"** y sigue sonando.
3. **Le avisa al servidor** (la notebook) por Wi-Fi: "empezó a sonar", "no la tomaron", "la tomaron". El servidor avisa al cuidador por el bot de Telegram **PastiYa** (usuario **@Pastillero_pruebas_bot**).
4. **Trae del servidor las alarmas** que se cargan hablándole al bot.
5. **Duerme casi todo el tiempo** para cuidar las pilas: light sleep en tramos de 60 s, con la pantalla apagada del todo.

```
   +-------------------+        Wi-Fi (HTTP firmado)        +--------------------+      Telegram
   |   PASTILLERO      | ---- /events  (que paso) ------->  |   SERVIDOR (PC)    | ----------------> cuidador
   |   ESP8266         | <--- /sync    (alarmas + hora) --  |   Node + Postgres  | <---------------- (bot con IA)
   |   suena solo      |                                    |   puerto 3000      |
   +-------------------+                                    +--------------------+
          ^   la hora: NTP por internet (pool.ntp.org / time.google.com) y el "now" del servidor
```

---

## 2 · Dónde está el código y cómo está ordenado

Carpeta del firmware: **`C:\Pastillero\pastiya-migracion\2-proyecto\PastilleroFirmware`**

- Es un proyecto **PlatformIO** con el core Arduino para ESP8266 **3.1.2** (`platform = espressif8266@^4.2.1`, placa `d1_mini`).
- Lenguaje: C++17.
- Librerías: ArduinoJson 7, WiFiManager (tzapu) 2.0.17 y BearSSL (viene con el core, para el HMAC).
- `LiquidCrystal_I2C` sigue en `lib_deps`, pero **el producto no la usa**: tiene su propio manejo del LCD (sección 14).
- Es un repo git local, rama `master`, **sin remoto**. Lo de esta etapa está **sin commitear**.

```
PastilleroFirmware/
|-- platformio.ini         entornos (d1mini, d1mini_test, d1mini_dev, native, bench_*)
|-- src/
|   |-- main.cpp           arranque: preinit (buzzer callado), RF_PRE_INIT (radio), setup/loop
|   |-- config.h           TODAS las constantes y el pinout real
|   |-- core/              logica pura, sin Arduino: se prueba en la PC (191 pruebas)
|   |   |-- wake_state.*      que estaba haciendo antes del reset y que significa CONFIRMAR
|   |   |-- alarm_machine.*   la alarma sonando: 60 s / 60 s, missed a los 180 s, confirmacion
|   |   |-- schedule.*, sleep_plan.*   proxima toma, tomas atrasadas, patron de bips
|   |   |-- config_menu.*     el menu de configuracion (pantallas y textos)
|   |   |-- chord_input.*     traduce DIA, HORA y DIA+HORA a "anterior/siguiente/elegir"
|   |   |-- config_draft.*    lo que guardaria CONFIRMAR (va a la memoria RTC)
|   |   |-- display_text.*, pill_label.*, battery.*   textos de pantalla, nombre+color, % pilas
|   |   |-- event_queue.*, event_json.*, event_id.*   cola de eventos y sus ids
|   |   |-- device_api.*, canonical.*, sync_plan.*, events_response.*   protocolo con el servidor
|   |   |-- history_log.*     historial de las ultimas 30 tomas
|   |   |-- wall_clock.*      reloj sin hardware (base + millis + lo dormido)
|   |   `-- ds3231.*          SOLO del banco viejo: el producto no tiene DS3231
|   |-- hal/               lo que toca el hardware
|   |   |-- board.*        pines, buzzer (con corte de seguridad), LEDs, A0, transistor del LCD
|   |   |-- lcd.*          manejo propio del HD44780 por el PCF8574
|   |   |-- net.*          radio: NTP, conexion al router, portal WiFiManager, busqueda de redes
|   |   |-- sleep.*        light sleep, motivo del reset, contador RTC
|   |   |-- storage.*      LittleFS (escritura atomica con .tmp + rename)
|   |   `-- rtc_mem.*      memoria RTC del chip (sobrevive al reset, no al corte de energia)
|   |-- app/               el "director de orquesta"
|   |   |-- app.cpp        maquina principal: reposo / sonando / configuracion, sueno, pantalla
|   |   |-- app_sync.cpp   conexion con el servidor (eventos, sync, provision)
|   |   |-- ring.cpp       lo que se ve y se oye mientras suena
|   |   `-- settings.cpp   archivos de LittleFS (contadores, alarmas, historial, codigo, servidor)
|   |-- console/console.cpp   la consola serie (comandos, seccion 18)
|   `-- net/device_client.cpp  POST HTTP firmado con HMAC-SHA256
|-- test/native/           pruebas de src/core (Unity): 191 RUN_TEST
|-- bench/                 firmwares de banco (diagnostico). NO son el producto
`-- docs/                  spec.md (VIEJA en parte), decisions/ (ADRs 0001 a 0007), contract/
```

**Regla del código:** `src/core` no incluye `Arduino.h`. Por eso se compila y se prueba en la PC (`native`). El hardware queda en `src/hal`. `src/app` une todo.

**ADRs vigentes** (en `docs/decisions/`):

| ADR | Qué decide | Estado |
|---|---|---|
| 0003 | Pinout sin DS3231 | Superado por 0004 y 0005 en pinout y sueño |
| 0004 | CONFIRMAR y D0 a RST, LCD con transistor | Vale, salvo el deep sleep |
| 0005 | **Deep sleep descartado: light sleep + LCD apagado + % de pilas** | **Vigente** |
| 0006 | Sync con el backend | **Vigente** |
| 0007 | Cambios de contrato pedidos al backend | Pendiente (no bloquea) |

---

## 3 · El arranque: CONFIRMAR es un reset

### 3.1 · Por qué CONFIRMAR no es un botón común

El botón **CONFIRMAR** está soldado al pin **RST** del chip. Apretarlo **reinicia el chip**, esté despierto o durmiendo.

El light sleep no reinicia el chip. Por eso **todo arranque es un reset**, y puede venir de:
- CONFIRMAR;
- el botón RESET de la placa;
- el auto-reset del USB (DTR/RTS);
- un cuelgue (watchdog o excepción);
- un corte de energía.

Para saber **qué quiso decir** ese reset, el firmware guarda cada segundo, en la **memoria RTC** del chip, qué estaba haciendo. La memoria RTC sobrevive al reset, pero no a un corte de energía. Al arrancar lee esa memoria y el motivo del reset (`rst_info.reason`: 6 = pin RST, medido el 28/10).

### 3.2 · Tabla de decisiones (`core/wake_state.cpp`, `decideWake`)

| Memoria RTC dice... | Reset por pin RST (CONFIRMAR, USB) | Otro reset (cuelgue, software) |
|---|---|---|
| Inválida (se cortó la energía) | **Arranque en frío**: sin hora hasta NTP o ajuste a mano | igual |
| **Durmiendo** | **CONFIRMAR dormido**: prende la pantalla 20 s; manda `button_press` y sync | Vuelve a dormir sin prender la pantalla |
| **Sonando** | **Toma confirmada** | La alarma sigue sonando donde estaba |
| **En configuración** | **Guardar y salir** del menú | Sale **sin guardar** ("No guardado / (se reinicio)") |
| En reposo despierto | Reinicia la ventana de 20 s; manda `button_press` y sync | Igual, sin `button_press` |

**Casos especiales:**
- Durmiendo, un "encendido" (motivo 0 o 5) con la memoria RTC intacta se trata como CONFIRMAR. El motivo exacto de CONFIRMAR en light sleep no está medido; mostrar la pantalla 20 s de más no rompe nada.
- Sonando o en el menú, un "encendido" **no** confirma ni guarda: una caída de tensión no es una toma.
- **No cuenta como `button_press`:**
  - el reset que saca del modo carga (`flash`);
  - el reset que corta un portal Wi-Fi abierto.
- `button_press` solo sale si el pastillero está provisionado y tiene hora. Es lo que **cierra la vinculación** que se abre desde el bot.

```
  CONFIRMAR (= reset)
        |
        v
  leer memoria RTC + motivo del reset
        |
        +-- invalida ----------------> ARRANQUE EN FRIO (sin hora: NTP)
        +-- "durmiendo" + RST -------> pantalla 20 s + button_press + sync
        +-- "sonando"   + RST -------> TOMA CONFIRMADA ("Tomada HH:MM")
        +-- "config"    + RST -------> GUARDAR Y SALIR del menu
        `-- otro reset --------------> retomar (sigue sonando / sale sin guardar / vuelve a dormir)
```

### 3.3 · Qué pasa con la hora en un reset

Medido en la placa (28/10): **un reset por RST pone en cero el contador RTC del chip.** Lo que pasó entre el último guardado y el reset no se puede medir:
- **Despierto:** se guarda cada 1 s, así que se pierde 1 s como mucho.
- **Dormido:** se guarda al empezar cada tramo de sueño. Se estima la **mitad del tramo**: error de 30 s como mucho con tramos de 60 s.
  - Si el error posible pasa de **5 s**, pide NTP apenas pueda.
  - Si pasa de **60 s**, la hora se muestra **dudosa**, con un `?`: `08:05? Mi 28/10`.
- **Volviendo del modo carga (`flash`):** no se sabe cuánto estuvo ahí. La hora queda dudosa y pide NTP.

### 3.4 · Orden del arranque (`App::begin`)

1. Leer el estado de los pines de arranque (D3, D4, D8), preparar pines, prender el corte de seguridad del buzzer y la consola a 115200.
2. Leer la memoria RTC y decidir la causa (tabla de arriba). Se imprime en la consola como `[wake] ...`.
3. Radio apagada. Montar LittleFS. Leer el código del pastillero, el servidor, los contadores (`boot` + 1), la calibración de A0, las alarmas y el historial.
4. Recuperar la hora, el cursor de tomas y los pendientes de red.
5. Hacer lo que corresponde: retomar o confirmar la alarma, aplicar el borrador del menú, encolar `button_press`, etc.
6. Prender la pantalla **ya con el texto correcto**. No hay pantalla de "Arrancando...", que con cada CONFIRMAR era un pantallazo.

---

## 4 · El sueño: light sleep en tramos de 60 s con la pantalla apagada

### 4.1 · Por qué light sleep y no deep sleep

El deep sleep se probó con soldaduras en 3 variantes: **el despertador cuelga esta placa clon**. Quedó **descartado** (ADR 0005).
El firmware **nunca llama a `ESP.deepSleep`** ni toca D0. D0 va a RST por 47 kΩ solo para que la carga por USB ande.

### 4.2 · Cómo duerme (`App::maybeSleep` y `hal::lightSleep`)

- Duerme **hasta lo que venga primero**: la próxima toma (+0,5 s), el próximo NTP o el próximo intento con el servidor.
- Como mucho, **60 s por tramo**. Si lo próximo está más lejos, encadena tramos de 60 s.
- Si lo próximo está a menos de 0,3 s, no duerme.
- **Antes de cada tramo:**
  - corta la masa del LCD con el transistor de D8, así la pantalla queda **sin alimentación**;
  - deja el buzzer en salida baja, que es lo que evita el zumbido bajito;
  - apaga los LEDs;
  - guarda en la memoria RTC "durmiendo, tramo de N ms".
- **Lo despiertan:**
  - el temporizador;
  - **DÍA** o **HORA** (por nivel bajo);
  - CONFIRMAR, que es un reset (sección 3).
- **Despertar por DÍA u HORA** prende la pantalla de reposo **20 s** (`AWAKE_WINDOW_MS`).
  - El temporizador vuelve entre 0,5 % y 1 % antes de lo pedido (medido). El firmware usa un margen del 5 % para no confundirlo con un botón. Ese era el bug del LCD que se prendía solo cada minuto, ya corregido.
- **Un botón trabado** (más de 30 s abajo) se ignora: no despierta en bucle.

**No duerme mientras:**
- suena una toma;
- está en el menú;
- el portal está abierto;
- busca o prueba una red;
- hace NTP o está conectado al servidor;
- está abierta la ventana de 20 s o hay un mensaje en pantalla;
- se usó la consola en los últimos 60 s, o se escribió `nosleep on`.

**Dormido, la consola serie no escucha** (sección 18).

---

## 5 · La hora: sin reloj con pila, NTP cada 6 h

- **No hay reloj externo** (DS3231) ni pila de reloj. La hora es una base, más `millis()`, más lo dormido medido con el contador RTC del chip (`core/wall_clock`).
- **Zona:** UTC−3 fija (`TZ_OFFSET_MIN = -180`, Argentina sin horario de verano). Internamente todo va en UTC.
- **NTP:** al conectarse a una red nueva, al arrancar si hace falta, y **cada 6 h**.
  - Servidores: `pool.ntp.org` y `time.google.com`.
  - La radio queda prendida 15 s como mucho por intento.
- **Sin hora válida**, NTP reintenta a los 30 min, 1 h, 2 h, 4 h y después cada 6 h.
- **El servidor también corrige la hora:** cada respuesta de `/sync` trae `now`. Si difiere más de 5 s, se ajusta.
- **Deriva medida:** ±0,15 %, unos 2 o 3 minutos por día. El NTP de cada 6 h la corrige.
- **Si se corta la energía** (pilas afuera sin USB), **se pierde la hora**:
  - la pantalla dice **"Hora sin ajustar"**;
  - **no suena ninguna toma** hasta tener hora, por NTP o con **Menú > Ajustar hora**.
- **Saltos de reloj:**
  - Si NTP adelanta el reloj hasta 30 min, lo que venció en el salto suena igual.
  - Con un salto mayor, solo suena lo vencido hace 5 min o menos.
  - Si el reloj vuelve para atrás, las tomas ya atendidas no se repiten.

---

## 6 · La alarma: cómo suena, "NO TOMADA" y la confirmación

### 6.1 · Cuándo suena

- Las tomas se calculan en hora local: `HH:MM` + días de la semana (bit 0 = lunes … bit 6 = domingo).
- Un **cursor** (persistido en la memoria RTC) marca hasta dónde se atendieron. Una toma no suena dos veces.
- **Una toma vencida hace 5 min o menos suena igual** (`LATE_RING_GRACE_S = 300`). Si es más vieja, se **saltea** y queda en el historial como no tomada.
- **Lo que venció mientras el equipo estaba ocupado** suena al salir. Ocupado es: sonando otra, en el menú o en un salto de NTP.
- **Dos tomas seguidas:** la segunda espera a que se confirme la primera.

### 6.2 · El patrón de sonido (aprobado por el dueño)

```
 0 s            60 s           120 s          180 s           240 s
 |-- SUENA -----|-- silencio --|-- SUENA -----|-- silencio ----|-- SUENA ... (sin tope)
                                              ^ a los 180 s: evento "missed" y pantalla "NO TOMADA"

 "SUENA" = rafagas: bip 120 ms, pausa 120 ms, bip, pausa, bip, pausa 600 ms (~27 % del tiempo)
```

- **No hay tope:** suena hasta que aprieten CONFIRMAR.
- El buzzer va **directo al pin**, sin transistor. Por eso **nunca queda prendido fijo**. Hay dos cortes de seguridad que lo apagan si quedara más de 1 s seguido en alto: uno en el loop y otro por interrupción del timer1.
- Mientras suena, **DÍA y HORA no hacen nada**: no se entra al menú ni se duerme.

### 6.3 · Lo que se ve

- **Luz de la pantalla:** fija (titilando costaba leer). Titila el **LED azul**, cada 400 ms.
- **Fila 0:** alterna cada 2 s entre la toma programada (`08:00 Mi 28/10`) y `Es la hora!`.
- **Fila 1:**
  - el nombre y el color de la pastilla; si no entran juntos, alternan cada 2 s;
  - sin nombre: `TOMAR PASTILLA`;
  - después de los 180 s: `NO TOMADA`, alternando con el nombre o el color.

### 6.4 · Confirmar

- CONFIRMAR reinicia el chip. Al arrancar, la memoria RTC dice "sonando" y la toma queda **confirmada** (`resumeAlarm`).
- Se ve **`Tomada HH:MM`** (la hora real de la toma) y el nombre durante **5 s**.
- El **LED verde parpadea 3 veces**.
- Si se confirma justo cerca de los 180 s, hay 5 s de tolerancia: una toma confirmada a los 179 s no es `missed`.

### 6.5 · Eventos que genera (van a la cola y después al servidor)

| Momento | Evento | Campos |
|---|---|---|
| Empieza a sonar | `alarm_started` | `id`, `ts`, `alarm` (id de la alarma) |
| 180 s sin confirmar | `missed` | ídem |
| CONFIRMAR | `confirmed` | ídem, más un sync con `reason: "button"` |

- Los ids de evento se generan **una sola vez** y se guardan en la memoria RTC. Un reset a mitad de la alarma **no duplica ni pierde** eventos.
- **Historial** (`/history.jsonl`, últimas 30 tomas): cada toma queda como TOMADA (con la hora real) o NO TOMADA. Si una toma marcada NO TOMADA se confirma después, pasa a TOMADA. Una confirmada no vuelve a NO TOMADA.

### 6.6 · Prueba

El comando de consola **`ring`** hace sonar una alarma de prueba. La pantalla dice "Prueba", no genera eventos ni historial, y se corta con CONFIRMAR.

---

## 7 · La pantalla de reposo

Se prende 20 s al tocar DÍA u HORA, al apretar CONFIRMAR, o al salir del menú o de una alarma. Después se apaga del todo.

```
 +----------------+
 |08:05  Mi 28/10 |   fila 0: hora y fecha ("08:05?" si la hora es dudosa)
 |Prox 20:00 45m  |   fila 1: rota cada 3 s, empezando siempre por la proxima toma
 +----------------+
```

**Fila 1, rotando cada 3 s:**
1. **Próxima toma** con cuenta regresiva: `Prox 20:00 45m` o `Prox 08:00 5h05m`. Si no entra en 16 columnas, pasa a `08:00 en 11h55m` o `08:00 en 2d 3h`. Sin alarmas: `Sin alarmas`.
2. **Última toma** del historial (`Ult...`, día y hora). Solo aparece si hay historial.
3. **Pilas:** `Pilas 85%`; `PILAS BAJAS 15%` con 20 % o menos; **`Enchufado`** con USB (más de 4900 mV en A0).

**Sin hora válida:**
- fila 0: `Hora sin ajustar`;
- fila 1: las pilas.

**Con el portal abierto:**
- fila 0: `Red: PastiYa`;
- fila 1: `Conecta el celu`.

> La pantalla **nunca dice cómo entrar a la configuración**: es "secreta" y está en el manual (pedido del dueño). Solo la pantalla de la clave del Wi-Fi tiene ayudas de teclas.
> Todos los textos son **ASCII y de 16 columnas**: el LCD no tiene tildes ni eñes. Un carácter raro se muestra como `?`.

---

## 8 · El menú de configuración, pantalla por pantalla

### 8.1 · Entrar, moverse y salir

| Gesto | Qué hace |
|---|---|
| **DÍA + HORA juntos 3 s** (en reposo) | Entra al menú, con un bip corto de 40 ms |
| **DÍA** | Anterior (o "NO" al elegir días). Sostenido: repite a los 500 ms y después cada 150 ms |
| **HORA** | Siguiente (o "SI" al elegir días). Repite igual que DÍA |
| **DÍA + HORA corto** (al soltar los dos) | Elegir / pasar al campo siguiente |
| **DÍA + HORA 2 s** | Terminar el nombre, o abrir las opciones de la clave del Wi-Fi. En las demás pantallas vale como "elegir" |
| **CONFIRMAR** | **Guardar y salir** (es un reset: guarda lo que está en el borrador de la memoria RTC) |
| **60 s sin tocar** | Sale **sin guardar**: "No guardado (1 min sin usar)" o "Sin cambios" |
| Menú > **Salir** | Si hubo cambios: `Guardar cambios?` > `Si` / `No` / `Volver al menu` |

**Cómo guarda CONFIRMAR, si es un reset.**
- Con cada cambio, el firmware calcula **qué guardaría** CONFIRMAR y lo deja en la memoria RTC (`core/config_draft`, 216 bytes).
- Al arrancar después del reset, lo aplica.
- **Mensajes posibles después de guardar:**
  - `Guardado` / `Sin cambios`.
  - `Guardado, pero` + motivo, o `No guardado:` + motivo. Los motivos son `faltan los dias`, `hora repetida`, `falta la fecha` y `no entran mas`.
  - `Muchos cambios / Salir>Si guarda`: los cambios no entran en la memoria RTC. CONFIRMAR guardaría solo hasta el anterior; **Salir > Si** guarda todo. Mientras dure, la fila 0 muestra un `!` en la columna 16.
- **Si vence una toma estando en el menú:**
  - sin cambios pendientes, sale solo para que suene;
  - con cambios, avisa `Hay una toma! / Suena al salir`;
  - si a los 2 min siguen en el menú, guarda y sale.

### 8.2 · Árbol del menú

```
Configuracion
 > Alarmas ............ Alarmas (N)
 |                       > "1 08:00 Todos"  (alterna cada 2 s con "1 NOMBRE Color")
 |                       > + Nueva          (solo si hay menos de 10)
 |                       > < Volver
 |                         |
 |                         v  editar una alarma (paso a paso, DIA+HORA pasa al siguiente)
 |                       Hora de la toma  "08:00  Todos"  (cursor en la hora)
 |                       Minutos          "08:00  Todos"  (cursor en los minutos)
 |                       Dias             > Todos los dias | Lu a Vi | Sa y Do | Elegir dias
 |                          (Elegir dias) "Lu: SI" / "Dias LMXJVSD": HORA=si, DIA=no, DIA+HORA=dia siguiente
 |                       Nombre           letras A-Z, 0-9, espacio, guion y "<fin" (hasta 12)
 |                       Color            > Blanca Rosa Amarilla Celeste Naranja Roja Verde Azul
 |                                          Marron Violeta Sellada Sin color
 |                       "Alarma 08:00" / "Nueva 08:00"
 |                                        > Guardar | > Borrar (solo las que ya existen) | > Cancelar
 > Ajustar hora ....... "Ajustar la hora" / "Ajustar la fecha"
 |                       "HH:MM DD/MM/AAAA"  campos: hora > minutos > dia > mes > anio (2024-2099)
 |                       al final: "Hora ajustada" o "Hora sin cambios"
 > Wi-Fi .............. > Elegir red | > Desde celular | > Volver      (seccion 9)
 > Mi codigo .......... "Codigo:" / "PB-XXXXXX" (o "Sin codigo"); cualquier tecla vuelve al menu
 > Salir
```

**Validaciones y mensajes del menú:**
- `Elegi algun dia`: una alarma sin días.
- `Ya hay otra / a esa hora`: misma hora con días que se pisan.
- `No entran mas / alarmas`.
- `Falta la fecha`: sin hora válida al entrar, no deja fijar solo la hora sin pasar por la fecha.
- Una "+ Nueva" abierta y no tocada **no** crea una alarma de 08:00.

**Más datos:**
- **Período día/noche:** se pone solo según la hora (`defaultPeriod`). Las alarmas que vienen del servidor conservan el suyo.
- **Límites:** el menú deja tener hasta **10** alarmas (`UI_MAX_ALARMS`). El firmware acepta hasta **32** en total (las del servidor).
- **El historial ya no está en el menú** (pedido del dueño). Se ve en la consola con `history` y en la fila "Ult..." del reposo.

### 8.3 · Qué pasa al guardar alarmas

- Se escribe `/alarms.json`.
- Se encola **un solo** `local_change` con el set completo.
- Se pide un sync con `reason: "change"`.
- Las alarmas nuevas llevan **id provisorio desde 30000** (sección 11.6).

---

## 9 · El Wi-Fi: tres formas de cargarlo

La red se guarda en la **config del SDK del ESP8266**, en su zona de la flash. No se guarda en LittleFS ni en un `/wifi.json`. **Se guarda solo si conecta:** una clave mal escrita no pisa la buena.

### 9.1 · Menú > Wi-Fi > **Elegir red** (sin celular; la recomendada)

1. `Buscando redes / Espera un poco` (hasta 15 s).
2. `Redes Wi-Fi (N)` con `> NOMBRE`. Los nombres largos pasan de a 14 letras cada 2 s. Muestra hasta 8 redes. Al final está `> Volver`. Si no hay ninguna: `No encontre / redes Wi-Fi`.
3. **La clave, letra por letra:**
   - **Fila 0** rota cada 2 s: `Clave <red>`, `Letra: DIA/HORA`, `Elegir: DIA+HORA`, `Mas: DIA+HORA 2s`.
   - **Fila 1:** las últimas letras escritas y la que se está eligiendo, con cursor. **La clave se ve en pantalla.**
   - **DÍA / HORA** recorren: `a-z`, `0-9`, `A-Z`, espacio y `.-_@!#$%&*+=?/:;,()'"<>[]{}|^``. No hay `\` ni `~`, porque el LCD los dibuja mal.
   - **DÍA + HORA corto:** la letra queda y se pasa a la siguiente.
   - **DÍA + HORA 2 s:** opciones `Clave: N letras` > **Probar clave** / **Borrar letra** / **Seguir clave** / **Salir**.
4. **Probar clave:** `Conectando... / <red>`, hasta 20 s.
   - Una clave de 1 a 7 letras da `Clave muy corta (minimo 8)`. El máximo es 63.
   - Una clave vacía = red abierta.
5. **Resultado:**
   - **Conectó:** sale del menú y muestra **`Wi-Fi conectado!` / `Codigo PB-TKW37M`** durante 15 s. Ese código es el que se le manda al bot para vincular. Después hace NTP y sync.
   - **No conectó:** `Clave incorrecta`, `No encuentro / la red` o `No se pudo / conectar`. Vuelve a las opciones **con la clave todavía escrita**, para corregirla.

### 9.2 · Menú > Wi-Fi > **Desde celular** (portal)

- El pastillero arma una red **abierta "PastiYa"** (canal 6, 802.11g) con **WiFiManager**. La página está en **192.168.4.1**.
- Pantalla: `Red: PastiYa` alternando con `Conecta el celu`, y `> Volver` abajo.
  - **DÍA + HORA** o **CONFIRMAR** cortan el portal.
- Se cierra solo a los **5 min sin uso**. Con alguien conectado no vence, pero tiene un tope de **15 min**.
- En la página solo quedan "wifi" y "exit". Las rutas `/update`, `/u`, `/erase` y `/restart` están bloqueadas (no hay OTA).
- Al guardar, prueba la red (`Conectando...`) y muestra el resultado.
- **Limitación conocida:** el **Samsung S23 FE no se puede conectar** a esta red. La tablet y la PC sí. La radio del clon falla en modo red propia; mejoró mucho con el arreglo de la sección 13, pero ese celular sigue sin poder. **Para ese celular, usar "Elegir red".**

### 9.3 · Por el cable USB (`Configurar-WiFi-Pastillero.cmd`)

- Pide el nombre de la red (propone la de la casa) y la clave dos veces (no se ve al escribirla).
- Despierta el pastillero con `nosleep` y manda `wifi ssid <hex>` + `wifi pass <hex>`.
- Después espera a ver `conectado`, `hora recibida` y `POST /sync ... -> 200`.
- La clave viaja **solo por el cable**, en hexadecimal. No se guarda en la PC: el `wifi-config.log` solo anota el nombre de la red y el resultado.

### 9.4 · Reconexión rápida

Después de conectar, guarda en la memoria RTC el **BSSID y el canal** del router, más un hash del nombre de la red. **Nunca la clave.**
La próxima conexión prueba con esos datos 3 s y, si no anda, hace la conexión normal (hasta 12 s).

---

## 10 · Qué guarda y dónde (LittleFS y memoria RTC)

### 10.1 · LittleFS (flash, sobrevive a todo)

Cada archivo se escribe **solo cuando cambia**, con escritura atómica: `archivo.tmp` y después `rename`.

| Archivo | Qué tiene | Cuándo se escribe |
|---|---|---|
| `/alarms.json` | Versión `v` y el set de alarmas (hasta 32; cada una con id, hora, días, período y etiqueta de hasta 24 caracteres, "NOMBRE Color") | Al guardar el menú, con `alarm add/del/...` o al recibir un set del servidor |
| `/queue.jsonl` | **Cola de eventos**: un evento JSON por línea, con el `id` primero | Al encolar y al compactar después de enviar. Tope **200**: si se pasa, se descartan los más viejos y se cuenta `dropped` |
| `/history.jsonl` | Últimas **30** tomas (programada, tomada o no, etiqueta) | Cuando cambia |
| `/counters.json` | `boot` (+1 en cada arranque), `next_provisional_id`, `dropped`, `config_hints` (sin uso) | En cada arranque y cuando cambian. Si falla, reintenta a los 10 min |
| `/device.json` | `code` (p. ej. `PB-TKW37M`) y `secret_hex` (64 hex) | Con `provision`. **El secreto nunca se imprime** y se borra de la RAM después de usarlo |
| `/server.json` | `url` del servidor (`http://host:puerto`) | Con `server <url>` (o `Cambiar-Servidor-Pastillero.cmd`) |
| `/adc.json` | `mv_per_count` (calibración de A0) | Con `cal <mV>`. Hoy no existe: sin calibrar se usa 10,75 mV por cuenta |

**Detalles:**
- Si no hay `/device.json`, el código es `PB-` + el chip id en hex. Eso alcanza para los ids de evento, pero no habla con el servidor.
- **Protección:** si la flash real es más chica que el mapa del linker, **no monta** LittleFS. Formatear borraría el firmware.

### 10.2 · Memoria RTC (sobrevive a CONFIRMAR, no a un corte de energía)

Se escribe cada segundo, sin desgaste. Los bloques 64 a 95 no se tocan, porque los usa el cargador del core.

| Bloques | Qué | Para qué |
|---|---|---|
| 96–119 | Alarma en curso (2 ranuras alternadas) | Retomar o confirmar la alarma después de un reset, con los mismos ids de evento |
| 120–137 | Estado y causa (72 bytes) | Modo (reposo, sonando, config, durmiendo), hora, contador RTC, cursor de tomas, NTP pendiente, pendientes de red, pista de reconexión, "volví del modo carga", "había portal" |
| 138–191 | Borrador del menú (216 bytes) | Lo que guarda CONFIRMAR en configuración |

---

## 11 · La conexión con el servidor (protocolo)

El contrato completo está en `PastilleroFirmware\docs\contract\` y se debe respetar al pie de la letra:
- `spec-s7-api-de-dispositivos.md`;
- ADR 0016 (`local_change`), ADR 0017 (HMAC) y ADR 0020 (ids provisorios);
- `hmac-test-vectors.md`.

### 11.1 · Qué necesita para hablar con el servidor

1. **Provisión:** el código y el secreto en `/device.json`.
   - Se crean en el servidor con `npm run provision:device -- --json`.
   - Se cargan con la consola: `provision PB-XXXXXX <hex64>`.
   - El pastillero real ya está: **PB-TKW37M**.
2. **URL del servidor:** `server http://IP:3000`. Hoy es la IP de la notebook en la red de la casa (<IP-de-la-PC>, según `10-CONTEXTO-TECNICO-PARA-CLAUDE.md`). Se cambia con `Cambiar-Servidor-Pastillero.cmd`.
   - **Solo `http://`**, sin https, sin path y sin query. El host tiene hasta 63 caracteres y puede ser un nombre.
3. **Wi-Fi** guardado.
4. **Hora válida:** sin hora no hay `X-Timestamp` y no se conecta.

### 11.2 · Firma HMAC (ADR 0017)

Cada pedido es un **`POST`** con estos headers:

```
Content-Type: application/json
X-Device-Id:  PB-TKW37M
X-Timestamp:  <unix segundos, del reloj del pastillero>
X-Nonce:      <32 hex en minuscula, 16 bytes del generador por hardware>
X-Signature:  hex( HMAC-SHA256( secreto_32_bytes,
                 "POST\n" + PATH + "\n" + TIMESTAMP + "\n" + NONCE + "\n" + sha256hex(body) ) )
User-Agent:   Pastiya/<FW_VERSION>
```

- El servidor rechaza con **401** si la hora difiere más de 300 s o si la firma no cierra.
- En el chip se usa el SHA-256 de BearSSL. Está validado contra los vectores de prueba: en `native` (test) y en el chip con `selftest hmac` (solo `d1mini_test`).

### 11.3 · `POST /api/v1/devices/sync`

```json
{"v":12,"batt_mv":4100,"boot":337,"fw":"0.0.1","reason":"timer"}
```

- **`reason`:** `timer` | `alarm` | `button` | `change` | `boot`.
- **`v`:** la versión local. Mientras el set está "sin sincronizar" (recién provisionado), viaja 2147483647, para que el servidor mande su set.
- **`batt_mv`:** se omite si no hay lectura.

**Respuesta:** `{"v":13,"now":...,"next_sync_s":3600,"alarms":[{"i":1,"t":"08:00","d":127,"p":0,"n":"ROSA Rosa","a":1}]}`.
- Sin cambios, viene sin `alarms`.
- Si trae `alarms`, **reemplaza el set completo** (después de validarlo entero) y lo escribe con la radio ya apagada.
- `now` corrige la hora si difiere más de 5 s.
- `next_sync_s` se acota entre 60 s y 1 día. El default es 3600.
- Si una alarma del set no cumple el contrato, no aplica nada (`set del servidor invalido`) y conserva el anterior.

### 11.4 · `POST /api/v1/devices/events` (lotes, idempotente)

```json
{"events":[{"id":"PB-TKW37M-12-1","type":"alarm_started","ts":1761645600,"alarm":1}]}
```

| Tipo | Cuándo | Campos extra |
|---|---|---|
| `alarm_started` | Empieza a sonar | `alarm` |
| `missed` | 180 s sin confirmar | `alarm` |
| `confirmed` | CONFIRMAR sonando | `alarm` |
| `button_press` | CONFIRMAR en reposo o dormido (cierra la **vinculación** pendiente del bot) | — |
| `local_change` | Al salir del menú guardando, o con `alarm add/del/name/color` | `base_v`, `alarms` (set completo) |
| `battery` | Al cruzar a pilas bajas (20 % o menos), una vez por cruce; se rearma por encima del 25 % | `mv` |
| `boot` | Arranque en frío, cuando ya hay hora | `fw`, `dropped` |

- Hasta **20 eventos por lote** y hasta 5 lotes por conexión.
- La respuesta `{"ok":true,"accepted":[...],"duplicates":[...],"rejected":[...],"v":13}` saca de la cola todo lo aceptado, duplicado o rechazado. Los `rejected` se loguean con su motivo.
- Si la `v` de la respuesta difiere de la local, hace un sync en la misma conexión.
- **Id de evento:** `CODIGO-BOOT-SEQ` (p. ej. `PB-TKW37M-12-3`). `boot` se persiste y sube en cada arranque; `seq` arranca en 1. Es único aunque se corte la energía.
- **Regla dura:** todo evento se escribe en la cola de flash **antes** de intentar mandarlo. Si no hay red, espera.

### 11.5 · Cuándo prende la radio (`core/sync_plan`)

- **Eventos:** en cuanto ocurren, si se puede.
- **Sync:** el periódico (`next_sync_s`, normalmente 1 h) o uno forzado (botón, cambio local, arranque).
- **Nunca:**
  - durante una ráfaga de la alarma;
  - en el menú;
  - con el portal abierto.
- **Sonando**, solo manda eventos y **solo en el minuto de silencio**, si quedan al menos 8 s. El sync espera a que se confirme.
- **No arranca una conexión** si una toma vence en menos de 20 s.
- Tope por conexión: **15 s** con la radio prendida. Cada POST tiene 8 s como mucho.
- **Si falla,** reintenta a 1, 5, 15 y 60 min, y después cada 60 min.
  - Un CONFIRMAR (vinculación) no espera el reintento.
  - Un **401** no reintenta en bucle: espera al próximo NTP bueno o al próximo sync periódico.
- El rate limit del servidor es de 60 pedidos cada 10 min. Una conexión normal usa 2.
- **Orden:** si hay un `local_change` en la cola, sale **antes** que el sync. Si no, el set del servidor pisaría la edición.

### 11.6 · Ids provisorios y `local_change` (ADR 0016 y 0020)

- Las alarmas creadas en el pastillero llevan **`i` ≥ 30000**, de un contador persistido. No se reusan hasta el próximo sync.
- **Un solo `local_change` por salida del menú**, con el set completo. Las alarmas que faltan quedan desactivadas en el servidor. Después, sync obligatorio.
- El servidor devuelve las alarmas con su id definitivo en el sync siguiente.
- Si el servidor **rechaza** el `local_change`, o queda un id provisorio que el servidor no conoce, el set local se marca "sin sincronizar". En el próximo sync se adopta el del servidor, que es la fuente de verdad.
- **`provision`** marca el set como sin sincronizar y **borra la cola** (era del código viejo). Las alarmas locales se **reemplazan** por las del servidor en el primer sync. Si el servidor no tiene ninguna, queda sin alarmas.

---

## 12 · Llevar el pastillero a otra red

**Lo que sigue andando siempre, en cualquier lugar y sin Wi-Fi:**
- las alarmas suenan;
- se confirma con CONFIRMAR;
- se marca "NO TOMADA";
- se guarda el historial;
- los eventos esperan en la cola (hasta 200) y salen cuando vuelva a llegar al servidor.

**Lo que hay que hacer en la red nueva:**
1. **Cargar el Wi-Fi nuevo:** Menú > Wi-Fi > **Elegir red** (sección 9.1). Al conectar, hace NTP y queda en hora.
2. **Que el pastillero llegue al servidor.** El firmware habla con la URL de `/server.json`.
   - Con una **IP privada de la red de la casa**, desde otra red esa IP **no se alcanza**: no hay sync ni eventos, aunque la notebook siga prendida en la casa.
   - **Si la notebook también cambia de red:** con el pastillero por USB, `Cambiar-Servidor-Pastillero.cmd` le pone la IP nueva. Los dos tienen que estar en la misma red, con la red de Windows en **Privada** y Node.js permitido en el Firewall.
   - **Si la notebook se queda en la casa y el pastillero se va a otro lugar (otra casa, la presentación):** se usa el **túnel a internet**. Lo normal es el ícono **"PastiYa"** del escritorio (`Abrir-PastiYa.cmd`): prende todo, abre el túnel y, si la dirección es nueva, pide el pastillero por USB y se la pasa. También sirve doble clic en `C:\Pastillero\Abrir-Tunel.cmd`: abre un *quick tunnel* de Cloudflare (sin cuenta) hacia `http://localhost:3000`, guarda la dirección en `registros\tunel-url.txt` y, si el pastillero está por USB, le pasa `server http://<xxx>.trycloudflare.com`. El firmware sigue hablando **HTTP plano** (no hace https) y por el túnel `http://` contesta 200 sin redirigir. **Verificado el 28/10 con el pastillero real:** `POST /sync -> 200` y `POST /events -> 200` por el túnel (~200–300 ms). **Ojo:** la dirección **cambia** cada vez que se cierra y se vuelve a abrir el túnel ("PastiYa - apagar", cerrar su ventana o reiniciar la PC); entonces hay que volver a pasársela al pastillero por USB (el ícono PastiYa lo pide solo). La PC de la casa tiene que quedar prendida con el servidor y el túnel. Detalle en el documento del servidor.
3. **Qué ve el cuidador mientras no hay conexión** lo decide el servidor, no el firmware. El servidor tiene un vigilante que avisa `device_unreachable` si no llega `alarm_started` a los 10 min de una toma, y un `missed` propio a los 5 min de un `alarm_started` sin confirmación. Detalle en el documento del servidor.

---

## 13 · El arreglo de la radio (RF_PRE_INIT)

**Problema:** la radio de este D1 mini clon venía **mal calibrada**.
- Conectado a un router andaba.
- Como red propia (el portal), el celular y la PC se asociaban pero **casi nunca recibían dirección** (DHCP): 1 conexión de cada 8.
- Pasaba también con un programa mínimo (`bench_ap`) y con cualquier potencia o canal.

**Por qué:** el core solo recalibra la potencia de la radio al arrancar (`phy_init_data[114] = 1`) y deja **apagada la corrección de frecuencia del cristal**.

**Arreglo**, en `src/main.cpp`:

```cpp
RF_PRE_INIT() {
  system_phy_set_powerup_option(3);   // calibracion COMPLETA de RF en cada arranque (~200 ms)
  system_phy_freq_trace_enable(true); // seguir el corrimiento de frecuencia del cristal
}
```

- **Resultado:** **8 de 8** conexiones con la PC en el banco `bench_ap` (28/10). La tablet anda. El Samsung S23 FE sigue sin poder.
- **Ojo:** `user_rf_pre_init` corre antes de iniciar la radio solo con el **SDK 2.2.x**, que es el de por defecto del core 3.1.2. Si se cambia el SDK o el core, hay que volver a verificarlo.

**Otro arreglo de radio** (en `hal/net.cpp`, `radioOn`): al volver del light sleep, la radio quedaba en "forced modem sleep". El portal estaba en 192.168.4.1, pero **no se veía**. Ahora, antes de usar la radio, se la despierta del todo (`wifi_fpm_do_wakeup`, `wifi_fpm_close`, tipo de sueño NONE).

---

## 14 · El manejo propio del LCD

`src/hal/lcd.cpp` maneja el **HD44780** por el expansor **PCF8574** (dirección 0x27) **sin la librería LiquidCrystal_I2C**. Así es por estos motivos:

- **Se prende rápido.** La librería tenía un `delay(1000)`. Ahora espera 60 ms después de alimentarlo (la hoja de datos pide más de 40 ms), más la inicialización en 4 bits. `10-CONTEXTO-TECNICO-PARA-CLAUDE.md` dice que prende en **125 ms**.
- **Sin pantallazos.**
  - La pantalla arranca **apagada** y con la luz apagada.
  - Se escribe el texto nuevo y **recién después** se prende.
  - No se ve "la hora vieja" de antes de dormir.
- **Escribe solo lo que cambió:** guarda las dos filas y compara.
- **Destraba el bus I2C** si el PCF8574 quedó sosteniendo SDA, por un reset a mitad de un byte.
- **Busca la dirección:** si 0x27 no responde, prueba 0x20–0x27 y 0x38–0x3F.
- **Solo ASCII:** lo que no sea imprimible se reemplaza por `?`.
- **Se alimenta por el transistor** 2N2222A de **D8**, que corta la masa del módulo. Apagado = sin consumo.
  - Si no responde con el transistor prendido, en la consola aparece: `revisar el 2N2222A (D8) y el GND del LCD`.

Mapa del PCF8574: P0 = RS, P1 = RW (siempre 0), P2 = E, P3 = luz de fondo, P4–P7 = D4–D7.

---

## 15 · Pines, buzzer, LEDs y pilas desde el firmware

| Pin | GPIO | Uso en el firmware |
|---|---|---|
| RST | — | **CONFIRMAR**. D0 a RST por 47 kΩ. **El firmware nunca toca D0** |
| D1 / D2 | 5 / 4 | I2C del LCD (SCL / SDA) |
| D3 | 0 | LED **verde**. Prende en ALTO. Apagado = salida en BAJO (como entrada brillaba por el pull-up de la placa). Es pin de arranque: se pasa a entrada antes de cada reinicio |
| D4 | 2 | LED **azul** (también el LED de la placa). Apagado = entrada (queda un brillo tenue, aceptado) |
| D5 | 14 | **Buzzer** directo. ALTO suena. Se pone en BAJO en `preinit()`, lo antes posible |
| D6 | 12 | Botón **DÍA** (INPUT_PULLUP, activo en bajo; **nunca salida**) |
| D7 | 13 | Botón **HORA** (ídem) |
| D8 | 15 | Base del 2N2222A del LCD. ALTO = LCD alimentado |
| A0 | — | Pilas: divisor 100k/47k externo más el interno de la placa |

**Rojo del LED RGB:** está quemado y su pata está aislada. El firmware no lo usa.

**Seguridad del buzzer** (no tiene transistor, va directo al pin):
- nunca suena fijo, siempre en ráfagas;
- corte en el loop a 1 s;
- corte por interrupción del timer1 a ~1,1 s, por si el loop se trabara;
- se apaga **antes de escribir la flash**;
- en un cuelgue, el `custom_crash_callback` lo deja en bajo.

**Pilas:** 3 AA alcalinas.
- Promedia 8 lecturas de A0, con la radio apagada (prendida, la tensión cae).
- Hoy usa **10,75 mV por cuenta, calculado, sin calibrar**.
- El porcentaje sale de esta tabla por celda:

| Por celda | 1,55 V | 1,50 V | 1,45 V | 1,40 V | 1,35 V | 1,30 V | 1,25 V | 1,20 V | 1,15 V | 1,10 V |
|---|---|---|---|---|---|---|---|---|---|---|
| Porcentaje | 100 % | 90 % | 80 % | 65 % | 50 % | 35 % | 20 % | 10 % | 5 % | 0 % |

- Con 20 % o menos: "PILAS BAJAS" y evento `battery`.
- **"Enchufado" con histéresis (firmware del 28/10, 20:25):** entra con más de 4900 mV y sale recién con menos de 4850 (`cfg::BATTERY_USB_MV` y `cfg::BATTERY_USB_EXIT_MV`). Ya no titila cerca del umbral. El estado vive en RAM: después de un reset (CONFIRMAR) arranca en "pilas".
- **El porcentaje es aproximado.** Para calibrar hace falta un multímetro (el dueño no tiene): `cal <mV reales>`.
- **Margen de "Enchufado" (medido el 28/10).**
  - Con USB, A0 lee 460-461 cuentas (4945-4956 mV), apenas arriba del umbral.
  - Con un cargador más flojo puede decir "Pilas 100%" enchufado.
  - Si la placa tiene el diodo Schottky entre USB y 5 V (las D1 mini anteriores a la v4 lo traen; en este clon no se verificó), unas pilas nuevas dan casi la misma tensión que el USB y pueden mostrar "Enchufado".
  - Calibrar con pilas nuevas como referencia no lo arregla: puede dejar el USB por debajo de 4900.
  - Arreglo de fondo, para una versión futura: detectar el USB por un pin.
- **`cal` protegido (firmware del 28/10):** rechaza un factor fuera de 8,0-13,0 mV/cuenta, no calibra con la radio prendida ni mientras suena, y `cal reset` borra `/adc.json` y vuelve a 10,75. Al arrancar se ignora un `/adc.json` fuera de ese rango.
- **Cuánto duran las pilas: no está medido.** (a verificar)

---

## 16 · Entornos de PlatformIO

| Entorno | Qué es | ¿Se carga en el pastillero? |
|---|---|---|
| **`d1mini`** | **El producto.** Light sleep, buzzer real | **Sí.** Es el firmware que se cargó el 28/10 con `Cargar-Firmware.cmd` (`C:\Pastillero\firmware\pastiya-d1mini.bin`; SHA-256 en `firmware\LEEME.txt`) |
| `d1mini_test` | Igual que el producto, pero: buzzer **mudo**, pantalla copiada a la consola (`[pantalla] 0 \|texto\|`), botones simulados (`press`), `resend`, `selftest hmac`, `aptest` | Solo para pruebas automáticas. **No es el producto** |
| `d1mini_dev` | Igual que el producto, pero **nunca duerme** y con logs verbosos | Solo para depurar con el cable |
| `native` | Las **191 pruebas** de `src/core`, en la PC | No (corre en la PC) |
| `bench_ap` | Red abierta mínima "Pastiya-TEST" para probar la radio | Solo para diagnóstico de radio |
| `bench_sleep`, `bench_wake_*`, `bench_buzzer`, `bench_adc`, `bench_diag`, `bench_diag_ds` | Firmwares de banco viejos | **NO.** Varios manejan **D7 como salida**, y D7 hoy es el botón HORA a masa: sería un corto |

`default_envs = d1mini`. `monitor_dtr = 0` y `monitor_rts = 0`: abrir el monitor de PlatformIO no resetea la placa.

---

## 17 · Compilar, probar y cargar

### 17.1 · Cargar el firmware listo (lo normal)

1. Enchufá el pastillero a la PC con el cable USB. Aparece como `USB-SERIAL CH340 (COMx)`.
2. Doble clic en **`C:\Pastillero\Cargar-Firmware.cmd`**.
3. Esperá a que diga `Listo. El pastillero arranca solo con el firmware nuevo.`

**Qué hace por dentro** (`herramientas\cargar-firmware.ps1`):

```
 1. busca el puerto del CH340 (si no lo encuentra: COM6)
 2. busca Python con esptool (el de PlatformIO o "py")
 3. abre el puerto con DTR y RTS en FALSO (si no, el pastillero se reinicia = CONFIRMAR)
 4. le escribe "flash"  -> el firmware contesta "MODO CARGA" y hace ESP.rebootIntoUartDownloadMode()
      si no contesta (dormido): pulso de RTS de 150 ms (= apretar CONFIRMAR), espera 4 s y repite
 5. esptool_quiet.py --chip esp8266 --baud 460800 --before no_reset --after hard_reset write_flash 0x0 <bin>
      (esptool_quiet abre el puerto sin mover DTR/RTS)
      si el paso 4 no anduvo, prueba igual con --before default_reset (auto-reset del USB)
 6. el pastillero arranca solo con el firmware nuevo
```

**Opciones:**
- `-Compilar`: compila antes con PlatformIO y carga ese. La compilación queda en `PastilleroFirmware\.pio-build\<entorno>\firmware.bin`.
- `-Entorno d1mini_test`: la versión de prueba.
- `-Port COM5`: otro puerto.
- `-Bin <ruta>`: otro archivo.

**Firmware listo:** `C:\Pastillero\firmware\pastiya-d1mini.bin` (510.416 bytes). Su huella SHA-256 está en `C:\Pastillero\firmware\LEEME.txt`.

**Sin PlatformIO,** alcanza con instalar esptool: `py -m pip install esptool pyserial`.

> **No uses los botones Upload ni Monitor de la extensión de VS Code.** Con la resistencia de 47 kΩ la carga por USB anda; igual se usan los scripts (`Cargar-Firmware.cmd`) porque Upload/Monitor de VS Code pueden resetear la placa, y un reset cuenta como CONFIRMAR.
> **No cargues ningún `bench_*`** (sección 16).

### 17.2 · Compilar y probar en la PC

```powershell
$pio = "$env:USERPROFILE\.platformio\penv\Scripts\pio.exe"
$fw  = "C:\Pastillero\pastiya-migracion\2-proyecto\PastilleroFirmware"
& $pio run  -d $fw -e d1mini          # compila el producto
& $pio test -d $fw -e native          # 191 pruebas de src/core
```

- **Para las pruebas** hace falta un compilador para Windows: `winget install BrechtSanders.WinLibs.POSIX.UCRT`.
- **Para instalar PlatformIO:** `py -m pip install platformio`.

**Para actualizar el `.bin` listo** después de cambiar el código, una opción es copiar `.pio-build\d1mini\firmware.bin` sobre `C:\Pastillero\firmware\pastiya-d1mini.bin` y actualizar la huella del `LEEME.txt`. Es una **inferencia**: no está documentado cómo se generó el del 28/10. (a verificar)

### 17.3 · Versión

- `FW_VERSION` sigue en **`"0.0.1"`** (en `platformio.ini` y `config.h`), aunque es la versión final.
- Eso es lo que viaja en `fw` al servidor.
- Cambiarla es opcional y no afecta el funcionamiento.

---

## 18 · La consola serie y todos sus comandos

### 18.1 · Abrir la consola

- **Abrir:** doble clic en **`C:\Pastillero\Consola-Pastillero.cmd`** (`herramientas\consola.ps1`). Abre el puerto a **115200** sin mover DTR/RTS. Ctrl+C para salir.
- **Dormido no escucha.** Antes de escribir:
  - apretá **DÍA u HORA**, que lo despierta 20 s;
  - cada comando le da **60 s** más sin dormir;
  - `nosleep on` lo deja despierto hasta `nosleep off`.
- **Prefijos de los mensajes:** `[wake]`, `[main]`, `[reloj]`, `[ntp]`, `[alarma]`, `[cola]`, `[menu]`, `[net]`, `[sync]`, `[wifi]`, `[sleep]`, `[fs]`, `[lcd]`, `[bz]`, `[batt]`.
- **Secretos:**
  - el secreto del pastillero y la clave del Wi-Fi **nunca se imprimen**;
  - un comando desconocido no se repite, por si alguien pega el secreto suelto;
  - la línea se borra de la RAM después de procesarla.

### 18.2 · Comandos (de `src/console/console.cpp`, `help()`)

| Comando | Qué hace |
|---|---|
| `help` | Lista de comandos |
| `time` | Hora, estado del NTP y hasta dónde se atendieron las tomas |
| `time set <YYYY-MM-DD HH:MM>` | Ajusta la hora **local** (UTC−3). Solo en reposo |
| `alarm list` | Alarmas guardadas, versión, próximo id provisorio y próxima toma |
| `alarm add <HH:MM> <dias> [nombre] [color]` | Agrega una alarma. Días: `todos`, `lv` (lunes a viernes), `sd` (sábado y domingo) o una máscara 1–127 (bit0 = lunes). Nombre sin espacios (`_` = espacio), hasta 12 |
| `alarm name <id> <nombre>` | Cambia el nombre (hasta 12; vale con espacios o `_`) |
| `alarm color <id> <color>` | `Blanca Rosa Amarilla Celeste Naranja Roja Verde Azul Marron Violeta Sellada Sin_color` |
| `alarm del <id>` | Borra una alarma |
| `history [clear]` | Últimas 30 tomas (`/history.jsonl`), o borrarlas (útil antes de entregar el equipo) |
| `wake` | Causa del último arranque y datos del último tramo de sueño (si "durmió de verdad") |
| `ring` | Alarma de prueba (CONFIRMAR la corta) |
| `ntp` | Pide la hora por Wi-Fi ya |
| `wifi portal` | Abre el portal (red PastiYa). CONFIRMAR lo corta |
| `wifi forget` | Borra la red guardada |
| `wifi ssid <hex>` + `wifi pass <hex>` | Red de la casa por cable, en UTF-8 en hex. La clave tiene 8 a 63 bytes; `wifi pass -` = red abierta. Lo usa `Configurar-WiFi-Pastillero` |
| `batt` | A0, tensión (mV) y porcentaje (o USB) |
| `cal <mV>` | Calibra A0 con la tensión real de las pilas (guarda `/adc.json`; acepta 8,0-13,0 mV/cuenta, con la radio apagada) |
| `cal reset` | Borra la calibración y vuelve a 10,75 mV/cuenta |
| `queue` | Cola de eventos (`/queue.jsonl`): válidos, inválidos, `dropped` y las primeras 10 líneas |
| `server <http://host:puerto>` | URL del servidor (`/server.json`). Sin argumento muestra el estado |
| `server clear` | Borra la URL: el pastillero queda sin conexión al servidor |
| `provision <PB-XXXXXX> <hex64>` | Código y secreto (`/device.json`). Reinicia. Si ya está provisionado, pide `provision clear` primero |
| `provision clear` | Borra la provisión y la cola. Vuelve al código del chip y reinicia |
| `sync` | Sincroniza ya: limpia esperas, bloqueo por 401 y reintentos |
| `net` | Estado: provisionado, URL, Wi-Fi, último sync, última conexión (HTTP, duración, reconexión rápida), último error, eventos pendientes, próximo intento, memoria libre |
| `nosleep on\|off` | No dormir / dormir normal. Sin argumento solo muestra el estado |
| `flash` | Reinicia en **modo carga** (para `esptool --before no_reset`). Solo en reposo. Para salir sin cargar: CONFIRMAR |
| `reset` | Reinicia por software (no cuenta como CONFIRMAR) |

**Solo en `d1mini_test`:**

| Comando | Qué hace |
|---|---|
| `press dia\|hora\|dh [ms]` | Simula los botones (default 150 ms; `dh` = los dos) |
| `resend` | El próximo lote de `/events` sale dos veces: la segunda tiene que volver en `duplicates` |
| `selftest hmac` | Los 3 vectores de HMAC con el BearSSL del chip |
| `aptest` | Red de prueba "Pastiya-TEST" sin WiFiManager (diagnóstico de radio) |

### 18.3 · Ejemplo de una conexión sana

```
[net] conexion: eventos + sync (reason button, tope 15000 ms, cola 1)
[net] radio prendida, conectando (rapida: BSSID y canal guardados)
[net] conectado en 1234 ms (rapida)
[net] POST /events (1 eventos, 70 bytes) -> 200 en 180 ms
[net] POST /sync (v=5, button) -> 200 en 150 ms
[sync] sin cambios, v=5, proximo en 3600 s
[net] fin: ok en 2100 ms
```

Los números son de ejemplo, no medidos. El 28/10 se vio de verdad `/events` y `/sync` → **200** con el Wi-Fi de la casa.

### 18.4 · Otros scripts de `C:\Pastillero\herramientas\`

| Script | Para qué |
|---|---|
| `cargar-firmware.ps1` | Ver 17.1 |
| `consola.ps1` | Ver 18.1 |
| `cambiar-servidor.ps1` (`Cambiar-Servidor-Pastillero.cmd`) | Toma la IP de la PC (la de la ruta por defecto) y chequea `http://127.0.0.1:3000/health`. Despierta el pastillero (`nosleep`, y si no contesta, pulso de RTS) y manda `server http://IP:3000` + `sync`. Espera `POST /sync ... -> 200`. Con `-Url http://<xxx>.trycloudflare.com` le pasa una dirección dada; con `-Tunel`, la del túnel abierto. Con `-SinPausa` no espera Enter (lo usa el lanzador). Si sale bien, anota la dirección en `registros\pastillero-servidor.txt` |
| `abrir-pastiya.ps1` (`Abrir-PastiYa.cmd`, ícono "PastiYa") | El lanzador: prende base, "mantener despierta", servidor y bot, simulador y túnel, sin abrir dos veces lo que ya está. Si la dirección del túnel no es la de `registros\pastillero-servidor.txt`, pide el pastillero por USB y se la pasa con `cambiar-servidor.ps1 -SinPausa`. `cerrar-pastiya.ps1` (ícono "PastiYa - apagar") apaga todo menos la base |
| `abrir-tunel.ps1` (lo llama el lanzador; `Abrir-Tunel.cmd` lo corre con `-Pastillero`) | Abre el túnel de Cloudflare (*quick tunnel*, sin cuenta) hacia `http://localhost:3000` en una ventana aparte minimizada ("PastiYa - tunel a internet"). Guarda la dirección en `registros\tunel-url.txt` (log en `registros\tunel.log`). Con `-Pastillero` (`Abrir-Tunel.cmd`) se la pasa al pastillero con `cambiar-servidor.ps1 -Url`; cuando lo llama el lanzador, no (eso lo hace `abrir-pastiya.ps1` con `-SinPausa`). Solo publica el puerto 3000 (no el simulador del 4100). La dirección cambia en cada reinicio de cloudflared o de la PC (sección 12) |
| `mantener-despierta.ps1` | Lo abre el ícono **PastiYa** (`Abrir-PastiYa.cmd`; `Iniciar-Pastiya.cmd` hace lo mismo) en la ventana "PastiYa - mantener la PC despierta". Evita que la PC se suspenda mientras está abierta (usa `SetThreadExecutionState`; no cambia ninguna opción de Windows). Cerrar la tapa de la notebook igual puede suspenderla; dejar el cargador enchufado |
| `crear-acceso-directo.ps1` | Vuelve a crear los íconos "PastiYa" y "PastiYa - apagar" del escritorio (por ejemplo en una PC nueva o si se borraron) y genera `pastiya.ico` |
| `esptool_quiet.py` | esptool con el puerto abierto sin DTR/RTS |
| `respaldar-base.ps1`, `restaurar-base.ps1`, `guardar-secretos.ps1` | Del servidor, no del firmware (ver el documento del servidor) |

---

## 19 · Qué cambió respecto de `docs/spec.md`

`PastilleroFirmware\docs\spec.md` es del **22/09/2026** y describe un pastillero que **no se construyó así**. Sirve como fondo, pero manda lo de abajo. El `CLAUDE.md` de esa carpeta también tiene partes viejas: DS3231, un botón, "sin NTP" y pinout fijo.

| Tema | Decía `spec.md` (viejo) | Hoy (real) |
|---|---|---|
| Placa | D1 Mini v3/Pro original, "nada de clones" | **D1 mini clon** con CH340 |
| Reloj | DS3231 con pila, hora en UTC, **sin NTP** | **Sin reloj externo.** NTP cada 6 h más el `now` del servidor. Se pierde con un corte de energía |
| Sueño | Deep sleep, despertar por D0, DS3231 o botón por RC | **Light sleep** en tramos de 60 s, LCD apagado por transistor. Deep sleep descartado |
| Causa del despertar | Bandera A1F del DS3231, pin del botón, memoria RTC | **Memoria RTC + motivo del reset** (CONFIRMAR = RST) |
| Botones | Uno solo (D6) | **Tres:** CONFIRMAR (RST), DÍA (D6), HORA (D7) |
| Buzzer | Por transistor en D7 | **Directo en D5**, en ráfagas, con corte de seguridad |
| LEDs | 8 LEDs de casilla por PCF8574 | **LCD 16x2** (PCF8574 0x27) más LED verde (D3) y azul (D4) |
| Portal | Pulsación larga de 5 s, red `Pastillero-XXXX` | Menú > Wi-Fi > **Desde celular**, red abierta **"PastiYa"**. Además **Elegir red** y **por cable** |
| Vinculación | Pulsación corta del botón | **CONFIRMAR en reposo o dormido** → `button_press` |
| Configuración local | "Pendiente, solo por consola" | **Menú completo** en el pastillero (sección 8) |
| Archivos | `/wifi.json` de WiFiManager, sin historial | La red va en la config del SDK. Hay `/history.jsonl` y `/adc.json` |
| Consola | `time set <epoch>`, `local_change`, `events`, `sleep`, `bench` | `time set YYYY-MM-DD HH:MM`. Esos comandos **no existen**. La lista real está en la sección 18 |
| Backend de prueba | Docker | **PostgreSQL nativo** en la notebook, sin Docker ni WSL |
| Armado viejo (zip del 27/10) | CONFIRMAR en D3, LED en D4, divisor 27k | Superado: ver la tabla de la sección 15 |

**Lo que sigue valiendo de la spec:**
- la alarma no depende de la red;
- no se pierde ningún evento;
- el contrato (HMAC, `sync`, `events`, ids provisorios, `local_change`);
- el patrón 60/60 sin tope y el `missed` a los 180 s;
- nada de TLS, MQTT, OTA ni SmartConfig.

---

## 20 · Trampas conocidas

1. **Abrir el puerto serie "a lo bruto" reinicia el pastillero, y eso cuenta como CONFIRMAR.** Puede confirmar una toma que está sonando, guardar el menú o mandar un `button_press`. Siempre con DTR y RTS en falso: los `.cmd` lo hacen.
2. **Dormido no escucha la consola.** Despertalo con DÍA u HORA, o usá `nosleep on`. `flash`, `time set`, `alarm add` y `provision` solo andan en reposo (ni sonando ni en el menú).
3. **No cargar `bench_*`** ni usar Upload/Monitor de VS Code (secciones 16 y 17).
4. **Sin energía no hay hora:** sacar las pilas sin USB = "Hora sin ajustar" y no suena nada hasta NTP o el ajuste manual.
5. **Un solo servidor por bot.** Si cambia la IP de la notebook, hay que correr `Cambiar-Servidor-Pastillero.cmd`. Con una IP privada, el pastillero solo llega al servidor desde la misma red; desde otra red, con el túnel (ícono **PastiYa** o `Abrir-Tunel.cmd`, sección 12), y si cambia la dirección del túnel hay que volver a pasársela por USB (el ícono PastiYa la pide sola).
6. **El firmware no hace https.** Una URL `https://...` es rechazada por `server`.
7. **`provision`** reemplaza las alarmas locales por las del servidor y borra la cola.
8. **El Samsung S23 FE no anda con el portal:** usar **Elegir red** o el cable.
9. **La clave del Wi-Fi se ve en la pantalla** mientras se escribe en "Elegir red". Se borra de la RAM al salir del menú.
10. **Pantalla:** solo ASCII y 16 columnas. Un texto nuevo con tildes sale con `?`.
11. **Límites:** 10 alarmas desde el menú, 32 en total; nombres de 12 letras en el pastillero; etiquetas de 24 caracteres en el contrato.
12. **Contrato pendiente (ADR 0007):**
    - el servidor podría mandar más de 32 alarmas activas, o una `every_other_day` con `d = 0`. El pastillero rechaza el set entero y se queda con el anterior;
    - `button_press` viejos de la cola podrían cerrar una vinculación nueva.
    Con el uso actual del bot no pasa.
13. **Comentarios viejos en el código:**
    - `app.h` habla de "~1,1 s por el delay(1000) de la librería" del LCD: ya no aplica (sección 14);
    - `main.cpp` dice "sin DS3231 ni backend todavía": el backend sí está.
    El código manda.
14. **Pull-ups del LCD a 5 V** en el bus I2C: riesgo bajo, funciona; quedó para después (`historia\PROBLEMAS.md` #11).
15. **No borrar ni mover `pastiya-migracion\2-proyecto\respaldo-flash\`:** es el respaldo original de la placa.
16. **Nunca pegues el contenido de `.env` ni del zip de secretos en ningún lado.** Para saber qué variables usa el servidor, mirá `pastiya-migracion\2-proyecto\Pastillero\.env.example`.

---

## 21 · Lo que no se pudo verificar

- **Motivo del reset de CONFIRMAR durante el light sleep:** despierto es 6, medido. Dormido se asume igual y el firmware lo tolera. (a verificar)
- **Duración de las pilas** y **calibración de A0:** no medidas. El porcentaje es aproximado.
- **Tiempo real de prendido del LCD:** el código espera ~70 ms más la inicialización; `10-CONTEXTO-TECNICO-PARA-CLAUDE.md` dice 125 ms. No volví a medirlo.
- **Cómo se generó exactamente `firmware\pastiya-d1mini.bin`:** se infiere que es la compilación `d1mini` copiada desde `.pio-build`. (a verificar)
