# 0004 — Cableado con deep sleep: CONFIRMAR y D0 a RST, LCD con transistor

Fecha: 2026-10-28 · Estado: aceptada (cableado decidido por el dueño el 28/10) · **Reemplaza a
ADR 0003 en el pinout (§1), el light sleep (§5) y los botones del modo configuración (§8)**.
Lo demás de ADR 0003 (reloj sin DS3231, NTP, portal sin OTA, tomas tarde, ids de evento, cola)
sigue valiendo, con los cambios de abajo.

> **Nota del 28/10 (después de medir en la placa): el deep sleep quedó descartado.** Ver
> [ADR 0005](0005-light-sleep.md). Con el cable directo D0–RST el despertar por timer colgaba la
> placa (3 variantes), dormido el buzzer (INPUT suelto) zumbaba bajito, y después de un reset
> por RST el contador RTC vuelve a cero. Ahora D0 y RST están unidos por **47 kΩ** (GPIO16 ya no
> despierta al chip) y el firmware usa **light sleep** en tramos de hasta 60 s con el LCD
> apagado. De este ADR **ya no valen**: el punto 3 (sueño), el 4 (causa del arranque por lo
> dormido, racha no plausible), el reinicio con radio del 5 y "Pilas bajas" del 8; tampoco el
> "D0 directo a RST" de los riesgos. Siguen valiendo el pinout (salvo D0), el LCD con
> transistor, el modo configuración con CONFIRMAR = guardar (borrador en la memoria RTC), nombre
> y color, historial, pantallas (con la fila de pilas de ADR 0005) y lo que se mantiene de ADR
> 0003. Medido además: CONFIRMAR despierto da el motivo 6 (External System) y `flash` anda.

## Contexto

Con light sleep el chip gasta ~0,4 mA dormido más el LCD prendido: lejos del objetivo de meses
con 3 AA. El dueño decidió el 28/10 el armado del plan de rearmado (diagnóstico en
`bench/diag_ds`, `[env:bench_diag_ds]`, que lo maneja sin riesgo):

| Qué | Dónde | Detalle |
| --- | --- | --- |
| RST | — | botón CONFIRMAR (a masa) + cable directo desde D0 |
| D0 | GPIO16 | despertador del deep sleep (lo maneja el SDK). **El firmware nunca lo toca** |
| D1 / D2 | GPIO5 / GPIO4 | SCL / SDA del LCD 16x2 I2C (0x27), solo ASCII |
| D3 | GPIO0 | verde por 220 Ω (strap ALTO) |
| D4 | GPIO2 | azul por 220 Ω (strap ALTO; también el LED de la placa) |
| D5 | GPIO14 | buzzer activo, HIGH suena; LOW en `preinit()`; dormido, INPUT |
| D6 / D7 | GPIO12 / GPIO13 | DÍA / HORA a masa, INPUT_PULLUP. **No despiertan** |
| D8 | GPIO15 | base del 2N2222A que conecta la masa del LCD: HIGH = alimentado (10k a masa en la placa) |
| A0 | — | 10,75 mV/cuenta (calibrable con `cal`) |

Consecuencias del cableado: CONFIRMAR no es un GPIO (apretarlo **reinicia** el chip despierto o
lo **despierta** dormido), el LCD pierde todo cada vez que se le corta la masa, y DÍA/HORA solo
sirven despierto.

## Decisión

1. **Pinout** (`src/config.h`, `namespace pin`): el de la tabla. No hay constante para GPIO16 a
   propósito. LEDs: prenden con el latch en ALTO antes de `OUTPUT`; apagados = INPUT (brillo
   tenue aceptado). Antes de `ESP.restart()` y del deep sleep: buzzer, GPIO0, GPIO2 y GPIO15 a
   INPUT (`hal::releaseForReset`); antes del deep sleep, además, DÍA y HORA como INPUT sin
   pull-up (no despiertan; con un botón trabado el pull-up gastaría todo el sueño).
   **Buzzer sin transistor, tope de 1 s en tres capas**: `buzzerSafetyTick` en el loop; una
   interrupción del timer1 cada 100 ms que baja GPIO14 si lleva más de ~1,1 s en alto (corre
   aunque el loop esté colgado: cubre el watchdog de software, que tarda ~3,2 s); y
   `custom_crash_callback`, que el core llama **al final** del volcado de la pila (no durante),
   pone GPIO14 en bajo y GPIO14, GPIO0, GPIO2 y GPIO15 como entrada por registro, sin tocar
   GPIO16. Un watchdog de hardware no llama al callback (queda el timer1 si las interrupciones
   andan). El timer1 queda tomado: no usar `analogWrite`/`tone` (usan el mismo timer).
2. **LCD** (`hal/lcd`): prender = buzzer en bajo, D8 en alto, esperar 60 ms, `Wire.begin`,
   `Wire.status()` para destrabar el bus, buscar el módulo y `init()` (siempre). **Cada prendido
   bloquea ~1,1 s**: `LiquidCrystal_I2C::begin` tiene un `delay(1000)`. Por eso el buzzer se
   apaga antes; y todo arranque por CONFIRMAR, cada ventana nueva y cada toma suman ~1,1 s
   despierto (la toma empieza a sonar ~1,1 s después de su hora). Apagar = SDA/SCL como INPUT (que no
   se alimente por el bus) y D8 en bajo. Prendido solo cuando alguien lo puede mirar: ventana
   despierta, sonando, configuración, portal, un aviso en pantalla o consola activa; un
   despertar para NTP o la espera corta hasta una toma no lo prenden. Dormido, apagado.
3. **Sueño** (`core/wake_state`, `hal/sleep`, `app`): deep sleep entre eventos con
   `WAKE_RF_DISABLED`, salvo el último tramo antes de un NTP (`WAKE_RF_DEFAULT`). Se duerme
   hasta la próxima toma (+0,5 s, para despertar con la toma ya vencida) o el próximo NTP, lo
   que venga antes, en tramos de como mucho `min(3 h, 85 % de ESP.deepSleepMax())` (pasarse
   desconecta el despertador). Sin nada pendiente, igual se duermen tramos de tope
   (`Keepalive`): así el contador RTC nunca da la vuelta (un uint32 de ticks cubre ~7,6 h) y la
   hora se sigue midiendo. Un despertar a tiempo de un tramo intermedio vuelve a dormir enseguida,
   sin montar LittleFS ni prender el LCD (`chainAfterWake`). Despierto: ventana de 20 s desde la
   última interacción (DÍA/HORA, el arranque por CONFIRMAR, un aviso) con LCD y luz prendidos; la
   consola da 60 s. No se duerme sonando, en configuración, en el portal, con NTP en curso, con un
   botón apretado (salvo trabado > 30 s), con `nosleep on` ni en `d1mini_dev`. Si lo próximo
   está a menos de 2 s, se espera despierto. Antes de dormir: LCD sin alimentar, buzzer y LEDs
   como entrada, pines de arranque como entrada, estado en la memoria RTC.
4. **Causa del arranque, sin `getResetReason()` para decidirla** (`core::decideWake`): la
   memoria RTC (bloques 122..137, CRC32) dice qué estaba haciendo el equipo; se guarda cada
   segundo despierto, en cada cambio de modo y antes de dormir.
   - **Durmiendo**: lo dormido = `(ticks ahora − ticks al dormir)` en uint32 × cali >> 12 (la
     calibración guardada al dormir). Los ticks y la hora del registro se leen **en el mismo
     instante** (`makeState`; en el tramo encadenado, los ticks del arranque), y el reloj se
     ancla al `millis()` de ese instante, no al de después de prender el LCD y montar LittleFS
     (si no, cada arranque completo atrasaba la hora lo que tardaba). Menos que lo pedido − 1 s
     ⇒ **CONFIRMAR** (pantalla de reposo 20 s). Si no ⇒ a tiempo: la toma o el NTP. **No
     plausible**:
     - un tramo de ≤ 2 s (el reinicio corto con radio para el portal o el NTP) ⇒ se toma como
       dormido entero: CONFIRMAR no entra en 0,2 s y el portal o el NTP se atienden;
     - el contador cuenta pero dio más que lo pedido + 10 s + 2 % y menos del doble (y no lee
       < 1 s) ⇒ fue el despertador, tarde: se suma **lo pedido** (cota inferior), la hora queda
       dudosa y se atiende la toma;
     - si no (la resta dio la vuelta, sin calibración, o el contador lee < 1 s y la resta da
       chica: volvió a cero) ⇒ se usa la **última hora guardada**, se marca como **dudosa** (la
       pantalla muestra `08:05? Mi 28/10`, NTP apenas haya radio) y se asume CONFIRMAR. **Esa
       hora no avanza lo que durmió.** Si pasa **3 veces seguidas** sin que se fije la hora en
       el medio (`unmeasuredStreak` en la memoria RTC), el contador no sobrevive al reset en esta
       placa: la hora se **descarta** ("Sin hora", no suena nada) hasta NTP o ajuste, en vez de
       quedar congelada pareciendo válida (cada despertar volvería a dormir hasta la misma toma y
       nunca sonaría). **Decisión a confirmar con el dueño** después de medirlo: la alternativa
       es asumir que durmió todo lo pedido (error acotado al tramo, pero un CONFIRMAR dormido se
       vería como despertador) o un cambio de hardware (un GPIO que vea CONFIRMAR o un RTC
       externo).
     - La vuelta natural del contador (cada ~7,6 h) justo al despertar ya no se confunde con un
       contador reiniciado: si la resta cierra con lo pedido, vale.
   - **Sonando** + reset externo ⇒ **toma confirmada** (`AlarmMachine::confirmNow` después de
     `resume(snap, 5000)`: el buzzer no se prende y el `missed` sale solo si ya habían pasado
     180 s + 5 s, porque el arranque tarda; un CONFIRMAR a los 179 s no deja `missed` +
     `confirmed`). **Configuración** + reset externo ⇒ **guardar y salir** (punto 6). **Reposo
     despierto** ⇒ solo reinicia la ventana. El motivo del reset se usa solo como guarda: un
     reinicio por excepción, watchdog, software o encendido con la memoria RTC intacta **no**
     confirma una toma (sigue sonando) ni guarda el menú (sale sin guardar). Sin eso, un
     cuelgue sonando registraría una toma que nadie tomó.
   - Despierto, el hueco del reset se recupera con la resta de ticks; si no cierra, con el valor
     actual del contador (si volvió a cero con el pin RST) y, si nada cierra, hueco 0 (se
     guardó hace ≤ 1 s).
   - Logs `[wake] ...` en cada arranque (motivo del reset con el número crudo de
     `rst_info.reason`, modo, ticks crudos, lo pedido, lo medido, la causa, la racha de no
     plausibles y el nivel de D3/D4/D8 antes de `initPins`) y el comando `wake` los repite.
5. **Reloj**: epoch base + despierto (millis) + dormido medido por el RTC. NTP al arrancar en
   frío (la radio arranca habilitada) y cada 6 h, nunca sonando, descartando horas < 2024. Si
   el NTP vence con la radio deshabilitada (se despertó con `WAKE_RF_DISABLED`, p. ej. por
   CONFIRMAR), al terminar la ventana se hace un deep sleep de 0,2 s con radio y el arranque
   siguiente hace el NTP. Lo mismo para abrir el portal (menú Wi-Fi o `wifi portal`): si hay
   cambios sin guardar en el menú, primero "Primero guarda". Sin hora válida no suena nada y la
   pantalla dice "Sin hora / DIA+HORA 3s=Conf". **Reloj que vuelve para atrás** (NTP o ajuste
   corrigen un oscilador RC adelantado): el cursor de tomas atendidas está en tiempo absoluto y
   se **conserva** si el atraso es de hasta 12 h, así una toma que ya sonó (y se confirmó) con
   el reloj adelantado no vuelve a sonar a su hora real (doble dosis). Con un atraso mayor el
   cursor vuelve a ahora. En cada NTP se loguea la deriva desde el NTP anterior
   (`[ntp] deriva: X ms en Y s (~Z ppm)`): la del oscilador RC del RTC no está medida ni se
   compensa.
6. **Modo configuración** (UX aprobada, `core/config_menu` + `core/chord_input`): se entra
   despierto con DÍA+HORA 3 s. DÍA = bajar/anterior, HORA = subir/siguiente (al soltar o con
   autorepetición a los 500 ms, cada 150 ms), DÍA+HORA juntos y soltando los dos = siguiente
   campo/elegir, DÍA+HORA 2 s = terminar el nombre (en las demás pantallas vale como elegir),
   **CONFIRMAR = guardar y salir** (es un reset), 60 s sin tocar = salir sin guardar. Las
   primeras 5 entradas (contador `config_hints` en `/counters.json`, 5 escrituras en toda la vida)
   muestran 3 s "D+H=siguiente / CONF=guardar". Menú: Alarmas, Ajustar hora, Historial, Wi-Fi,
   Salir. Como CONFIRMAR reinicia, **en cada cambio** se guarda en la memoria RTC (bloques
   138..191, 216 bytes, CRC32) lo que guardaría: el controlador aplica `SaveExit` sobre una
   **copia** del menú (misma lógica que el guardado rápido de ADR 0003, incluida la edición en
   curso si es válida) y guarda la **diferencia** con `/alarms.json` (`core/config_draft`:
   alarmas nuevas o cambiadas completas, ids borrados, hora fijada, próximo id provisorio y la
   hora de entrada al menú). Al arrancar por CONFIRMAR se aplica sobre el set de flash, se
   escribe `/alarms.json` una vez y sale **un solo** `local_change`. El borrador se borra
   **después** de guardar, y aplicarlo dos veces no saca otro `local_change` (un segundo
   CONFIRMAR mientras se escribe la flash): la marca `localChangePending` va a la memoria RTC
   antes de escribir y el arranque siguiente encola lo que haya quedado pendiente. "Salir > Si"
   sale de configuración y borra el borrador antes de escribir. Si el borrador no entra (más
   de ~6 a 9 alarmas cambiadas en una sesión, según el largo de las etiquetas), queda el
   anterior marcado como parcial, la pantalla avisa "Muchos cambios / Salir>Si guarda" y
   deja un `!` en la columna 16 mientras dure; CONFIRMAR dice "Guardado parcial". Si lo que se
   está editando no valida (hora repetida, sin días, falta la fecha), CONFIRMAR guarda el resto
   y dice "Guardado, menos / hora repetida" (o "No se guardo:"). CONFIRMAR con "+ Nueva"
   abierta sin tocar nada no crea una alarma; con "> Borrar" o "> Cancelar" elegidos, hace eso.
   Un botón trabado (> 30 s) dentro del menú no cuenta como uso (la autorrepetición no
   renueva los 60 s sin tocar). Si vence una toma con cambios en curso se avisa "Hay una toma!"
   y, si a los 2 min siguen en el menú, se guarda lo que guardaría CONFIRMAR y se sale para que
   suene. El tramo ocupado (`BusyWindow`) también va a la memoria RTC: una toma que vence
   durante el menú o durante otra alarma suena después del reinicio (y un reinicio que no es
   CONFIRMAR en el menú lo cierra). Pantallas: el menú principal alterna "Configuracion" /
   "D+H = elegir" / "CONF = guardar"; la lista alterna `1 08:00 Todos` con `1 ENALAPRIL Blan`;
   el nombre alterna "Nombre  D+H=sig" con "D+H 2s = listo".
7. **Alarmas con nombre y color** (`core/pill_label`): la etiqueta `n` del contrato (≤ 24 ASCII)
   sigue siendo la fuente de verdad, ahora `"<NOMBRE> <Color>"` (p. ej. `ENALAPRIL Blanca`), y
   `/alarms.json` no cambia de formato. Nombre de hasta 12 (A-Z, 0-9, espacio, `-`); colores:
   Blanca, Rosa, Amarilla, Celeste, Naranja, Roja, Verde, Azul, Marron, Violeta, Sellada, Sin
   color ("Sin color" no va en la etiqueta). Al recibir o leer una etiqueta, si la última
   palabra es un color de la lista (sin distinguir mayúsculas) se separa. Una etiqueta que no
   se toca en el menú no se reescribe (las del servidor pueden tener minúsculas o más de 12).
   Si solo se cambia el color, el nombre queda tal cual vino. Si nombre + color no entran en
   24, se recorta el nombre. Sin nombre ni color: "Pastilla"
   (ADR 0016). Menú: después de los días, "Nombre" (DÍA/HORA recorren las letras; DÍA+HORA pasa a
   la siguiente; terminar = dejar la letra en `<fin` o DÍA+HORA 2 s) y "Color". Consola:
   `alarm add <HH:MM> <dias> [nombre] [color]`, `alarm name|color <id> <valor>`.
8. **Pantallas** (`core/display_text`): reposo fila 0 `HH:MM  Mi 28/10`, fila 1 alternando cada
   3 s `Prox 08:00 en 5m` / `Ult: Mi 08:03 OK` (si hay historial) / `Pilas bajas`. La cuenta
   regresiva se redondea al minuto para arriba y toma la forma que entre en 16:
   `Prox 08:00 en 5m`, `Prox 08:00 2h15m`, `08:00 en 10h05m`, `Prox 08:00 1d 3h` (el ejemplo
   del pedido, `Prox 08:00 en 2h15m`, tiene 19 caracteres). Sonando: fila 0 la toma programada
   `08:00 Mi 28/10`, fila 1 nombre + color (si no entran en 16, alternan cada 2 s), luz del LCD
   y azul titilando cada 400 ms, ráfagas de 3 bips de 120 ms + 600 ms de pausa, 60 s/60 s sin
   tope (`AlarmMachine`), `missed` a los 180 s con "NO TOMADA" en la fila 1, alternando cada
   2 s con el nombre y el color (sigue sonando y hay que saber cuál tomar). Confirmada: 3
   parpadeos verdes y "Tomada 08:03" + etiqueta 5 s (alternando si no entra).
9. **Historial** (`core/history_log`): las últimas 30 tomas (programada, real si se tomó,
   alarma, etiqueta) en `/history.jsonl`, una línea por toma, reescrito entero (temporal +
   rename) solo cuando cambia: a los 180 s sin confirmar (NO TOMADA), al confirmar (pasa a OK
   con la hora real) y al saltear tomas vencidas (una escritura por pasada). Una toma tomada no
   vuelve a "no tomada". Menú Historial: fila 0 `Mi 28/10 08:00`, fila 1 `OK 08:03 ENALAPR` o
   `NO TOMADA ENALAP` (el formato de una sola fila del pedido, `Mi 08:00 OK 08:03`, tiene 17); HORA =
   la siguiente (más vieja), DÍA = la anterior, DÍA+HORA = volver. Consola: `history`.
10. **Se mantiene** de ADR 0003: cola de eventos y `local_change` para el sync futuro, portal
    WiFiManager sin OTA (`/update`, `/u`, `/erase`, `/restart` dan 404), NTP no bloqueante,
    protección de botones trabados, tomas vencidas ≤ 5 min suenan (y las del tramo ocupado),
    corte del buzzer a 1 s y antes de cada escritura a flash, chequeo del tamaño real de la
    flash antes de montar LittleFS.

Mapa de la memoria RTC (bloques de 4 bytes; 64..95 son de eboot, no se tocan): 96..121 alarma
en curso (`snapshot_codec`, sin cambios), 122..137 estado (`wake_state`, 64 bytes), 138..191
borrador del menú (`config_draft`, 216 bytes). El `ClockRecord` de ADR 0003 (128..135) ya no se
usa: el código y sus tests quedan en `core/wall_clock`.

## Consecuencias

- **No verificado en la placa** (inferencias; mirar los `[wake]` de la consola). **Condición
  antes de usarlo sin Wi-Fi**: 20 despertares por despertador y 20 por CONFIRMAR con los ticks
  crudos anotados.
  - si `system_get_rtc_time()` sigue contando a través del deep sleep y del reset por RST
    (despertador y CONFIRMAR). Si vuelve a cero, todo despertar sale `contador RTC no
    plausible`, la hora **no avanza** lo que durmió y, a los 3 seguidos, se descarta (punto 4);
    sin Wi-Fi el equipo no sirve con este cableado: hay que medirlo primero;
  - qué motivo de reset da CONFIRMAR despierto (se espera `pin RST`, 6) y dormido (se espera
    `deep sleep`, 5): con otro motivo (p. ej. 0), CONFIRMAR sonando no confirmaría nunca. Al
    revés, un reset por DTR/RTS del USB sonando se toma como CONFIRMAR: el monitor va siempre
    con DTR y RTS en falso;
  - la deriva del oscilador RC del RTC con la temperatura (la calibración se toma una vez, al
    dormir): sin Wi-Fi el error se acumula; mirar `[ntp] deriva` y, si pasa de unas centenas
    de ppm, aprender un factor de corrección;
  - que el despertador no llegue antes de lo pedido − 1 s (se tomaría como CONFIRMAR);
  - que el estado de los GPIO al apretar CONFIRMAR despierto (D8 en alto con el LCD prendido,
    D3/D4 en alto con los LEDs) no traba el arranque (bench_diag_ds tiene el mismo caso);
  - que después de `WAKE_RF_DISABLED` la radio no vuelve sin otro deep sleep con radio (si
    volviera, el reinicio corto sobra pero no molesta);
  - consumo dormido con el LCD cortado por el transistor, y el heap libre con el portal (la RAM
    estática subió de 49,9 KB a 56,0 KB; el arranque imprime `heap libre`).
- **Riesgos de hardware que el firmware no resuelve** (pendientes del dueño, sin medir):
  - **D0 directo a RST**: si dormido el SDK sostiene GPIO16 en alto (lo habitual, de memoria),
    apretar CONFIRMAR (o el RESET de la placa, o el auto-reset del CH340) pone esa salida en
    corto contra masa mientras dure la pulsación. La spec §3 pedía un diodo (ánodo en RST,
    cátodo en D0); propuesta: un Schottky así, o 470 Ω-1 kΩ en serie en el cable de D0.
  - **Pines de arranque cargados por los LEDs**: apagados como INPUT, GPIO0 y GPIO2 quedan en
    la Vf del LED (pull-up de 10k en serie con LED + 220 Ω a masa), que puede quedar por debajo
    de VIH (~2,5 V) cuando se leen al despertar: un strap en bajo deja el chip en modo carga
    hasta el próximo RST y esa toma se pierde. Además es un consumo fijo dormido (~0,1 mA).
    Verificar N ≥ 20 despertares con `boot mode:(3,x)` y el log de D3/D4 en ALTO; si falla,
    LEDs en otros pines o resistencias mayores.
  - **VCC del módulo LCD**: si sale de 5 V o de las pilas (y no de 3V3), con la masa cortada
    los pull-ups de 4,7k del backpack pueden realimentar el 3V3 por SDA/SCL durante el sueño.
    Confirmar de dónde sale y medir.
  - **Volver a cargar firmware**: con D0 unido a RST el auto-reset del USB no llega a poner
    GPIO0 en bajo a tiempo. El firmware de producto tiene `flash` (como `bench_diag_ds`):
    despertar con CONFIRMAR, `nosleep on`, `flash` y subir con `esptool --before no_reset`
    (README). No verificado en la placa.
- Cada arranque completo (no los tramos encadenados) sube `boot` en `/counters.json`: una
  escritura chica por toma, por NTP y por cada CONFIRMAR.
- Mientras suena no se duerme: una toma sin confirmar suena (y gasta) hasta que la confirmen,
  como en spec §7.
- `d1mini` / `d1mini_dev` **no se cargan sobre el cableado de ADR 0003** (CONFIRMAR en D5 a
  masa: el buzzer en D5 en alto sería un corto). `bench_diag_ds` queda como diagnóstico de este
  armado.
- Spec §3, §6 y §10 y `CLAUDE.md` siguen viejos en esos puntos: mandan ADR 0003 y este.
