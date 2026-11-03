# 0005 — Deep sleep descartado: light sleep con el LCD apagado y porcentaje de pilas

Fecha: 2026-10-28 · Estado: aceptada (pedido del dueño del 28/10: "lightsleep y que se apague
la pantalla", el buzzer sonaba bajito, "tiene que decir el porcentaje de las pilas") ·
**Reemplaza a ADR 0004 en el sueño (§3), la causa del arranque (§4), el reloj (§5, reinicio con
radio) y la fila de pilas de las pantallas (§8)**. Lo demás de ADR 0004 (pinout salvo D0, LCD
con transistor, menú, CONFIRMAR por reset con borrador en la memoria RTC, nombre y color,
historial, cuenta regresiva, alarma, cola, NTP, portal sin OTA, `flash`, protecciones) sigue
valiendo.

## Contexto: lo medido en la placa el 28/10 (manda sobre ADR 0004)

- **Cableado**: el de ADR 0004 (CONFIRMAR a RST, buzzer GPIO14, verde GPIO0, azul GPIO2,
  transistor del LCD GPIO15, DÍA GPIO12, HORA GPIO13), salvo que **D0 y RST ahora están unidos
  por una resistencia de 47 kΩ**: GPIO16 ya no puede despertar al chip.
- **Deep sleep**: con el cable directo D0–RST, el despertar por timer **colgaba la placa** (tres
  variantes probadas). Dormido, el buzzer quedaba como INPUT suelto y **zumbaba bajito**.
- **Light sleep forzado** (el de la versión 1 / `bench/diag`): anda en esta placa; despierta
  por tiempo (≤ 268 s por llamada) y por nivel bajo en GPIO12/13 (DÍA/HORA). Deriva del RTC
  ±0,15 %. Los pines mantienen su estado: el buzzer como OUTPUT LOW queda callado.
- **CONFIRMAR** reinicia el chip; motivo del reset despierto: External System (6). Después de un
  reset por RST, `system_get_rtc_time` **vuelve a cero**: el tiempo desde el último guardado se
  pierde.
- El LCD se apaga y se prende bien con el transistor de GPIO15 (re-init cada vez). A0 con USB
  lee ~466 cuentas (≈ 5,0 V a 10,75 mV/cuenta).
- `flash` (`ESP.rebootIntoUartDownloadMode`) carga firmware despierto.

## Decisión

1. **Nunca deep sleep.** El firmware de producto no llama a `ESP.deepSleep` ni a
   `deepSleepInstant`; se sacó todo lo específico (tramos de 3 h, `WAKE_RF_DISABLED`, reinicio de
   0,2 s para recuperar la radio, tramo encadenado, clasificación por "durmió menos de lo
   pedido", racha de contador no plausible). La radio queda siempre disponible (forced modem
   sleep entre usos): NTP y portal se abren despiertos, sin reinicio.
2. **Sueño** (`hal/sleep`, `core::planLightSleep`, `App::sleepSegment`): en reposo y sin nada
   que hacer, light sleep forzado en tramos de hasta **60 s** (o hasta la próxima toma, +0,5 s, o
   el próximo NTP, si es antes; con menos de 0,3 s se espera despierto). Antes de cada tramo:
   contadores e historial a flash si hacían falta, **LCD apagado por el transistor** (GPIO15
   OUTPUT LOW, SDA/SCL INPUT), **buzzer OUTPUT LOW**, LEDs apagados (INPUT, como en ADR 0004),
   el watchdog del buzzer (timer1) en pausa, y en la memoria RTC la hora (epoch) del comienzo del
   tramo, el modo "durmiendo" y el tramo planificado. Despierta por tiempo o por DÍA/HORA
   (`GPIO_PIN_INTR_LOLEVEL`; un botón trabado > 30 s se saca de la máscara y duerme sin pull-up).
   Al volver: se suma lo medido con el RTC (`WallClock::addSleep`), la memoria RTC vuelve a
   "reposo" y se leen las pilas. Si lo despertó un botón (despertó > 0,5 s antes de lo pedido o
   hay un botón de la máscara abajo): LCD prendido + re-init, pantalla de reposo 20 s con la
   cuenta regresiva en vivo, y vuelve a dormir. Un tramo intermedio sin nada que hacer vuelve a
   dormir en la vuelta siguiente del loop **sin prender el LCD**. No se duerme sonando, en
   configuración, en el portal, con NTP en curso, con la ventana de 20 s, con un aviso, con la
   consola activa (60 s), con `nosleep on` ni en `d1mini_dev` (`DEV_NO_SLEEP`, igual que antes).
   Si `wifi_fpm_do_sleep` falla, se reintenta en 1 s. Para verificar el sueño sin multímetro, el
   comando `wake` (en `d1mini`) muestra del último tramo lo pedido, lo medido por el RTC y lo que
   avanzó `millis`, y cuenta los tramos de ≥ 2 s en los que `millis` **no** se frenó (el chip se
   quedó en modem sleep aunque `wifi_fpm_do_sleep` devolviera 0; criterio de `bench/diag`:
   durmió si `millis + 0,5 s < RTC`).
3. **Causa del arranque** (`core::decideWake`, memoria RTC versión 2; el registro de deep sleep,
   versión 1, se descarta: el primer arranque con este firmware es en frío). Como el light sleep
   nunca reinicia, todo arranque con estado válido y motivo External System (6) es **CONFIRMAR**:
   - sonando ⇒ toma confirmada (igual que ADR 0004);
   - en configuración ⇒ guardar y salir (igual que ADR 0004);
   - durmiendo ⇒ despertar y reposo 20 s; en reposo despierto ⇒ reposo 20 s.
   Excepción, watchdog o software **nunca** confirman ni guardan: sonando sigue sonando, en el
   menú sale sin guardar, durmiendo vuelve a dormir sin prender el LCD. Encendido con memoria
   válida (0, p. ej. un brownout) o un 5 "deep sleep awake" que este firmware no produce:
   sonando o en el menú, tampoco confirman ni guardan (un brownout no es una toma); **durmiendo,
   sí despiertan la pantalla** (reposo 20 s, hora estimada como con CONFIRMAR). Motivo: el motivo
   de CONFIRMAR durante el light sleep no está medido (despierto da 6); si diera 0 o 5, CONFIRMAR
   dormido igual prende la pantalla. Lo peor que pasa con un brownout dormido es una pantalla de
   20 s de más.
4. **Hora después de un reset** (`WakeDecision::elapsedMs/errorMs`):
   - CONFIRMAR (el contador volvió a cero): hora guardada + lo que pasó desde el reset (el
     contador, que arranca de cero) + lo que pasó entre el guardado y el reset, que no se mide:
     despierto < 1 s (se guarda cada segundo); dormido, **la mitad del tramo planificado**, con
     error ≤ tramo / 2 = **30 s**. Con error > 5 s se pide NTP apenas se pueda (y la deriva
     hasta ese NTP no se mide). La hora se marca dudosa (`08:05?`) solo si el error posible de
     esa estimación pasa de 60 s (con tramos de 60 s no pasa). El error de varias CONFIRMAR
     seguidas sin Wi-Fi se suma y **no** se acumula en la marca `?` (decisión): la deriva del RTC
     sin NTP (±0,15 % ≈ ±2 min/día) es mucho mayor y tampoco la marca; las dos las corrige el
     NTP siguiente o un ajuste a mano. Sin red guardada, el `?` no cubre ese error acumulado.
   - Mientras CONFIRMAR está apretado el chip está en reset (contador en cero): ese tiempo
     (1–3 s si se sostiene, sin medir si el contador corre con RST abajo) no se cuenta ni entra
     en la cota del error. Es chico al lado de la deriva, pero siempre atrasa: lo corrige el NTP.
   - Vuelta del modo carga (`flash`): antes de entrar se guarda en la memoria RTC una marca. Del
     modo carga se sale por un reset en RST (el de esptool al terminar, o CONFIRMAR), que pone el
     contador en cero, y ahí pueden pasar segundos u horas: el arranque siguiente marca el error
     como **desconocido**, la hora **dudosa** (`?`) y pide NTP (o se ajusta a mano).
   - Excepción, watchdog o software: como en ADR 0004, la resta de ticks (el contador siguió);
     si no cierra, el valor del contador desde el reset (+ la mitad del tramo si dormía); si nada
     cierra, la hora guardada, con error desconocido (dudosa y NTP).
   - Arranque en frío: sin hora hasta NTP o ajuste (igual que antes).
5. **Pilas** (`core/battery`, con tests nativos): porcentaje de 3 AA alcalinas por una tabla por
   celda (tensión / 3), interpolando y redondeando: 1,55 V = 100 %, 1,50 = 90, 1,45 = 80,
   1,40 = 65, 1,35 = 50, 1,30 = 35, 1,25 = 20, 1,20 = 10, 1,15 = 5, ≤ 1,10 = 0. Con más de
   4,9 V se muestra **USB** (alimentado por el cable). Se mide A0 (promedio de 8) al despertar de
   cada tramo, al arrancar y, despierto en reposo, cada 60 s, siempre con la radio apagada. En
   el reposo la fila 1 rota cada 3 s entre la próxima toma (`Prox 08:00 2h15m`), la última
   (`Ult: Mi 08:03 OK`, si hay historial) y `Pilas 85%` / `Pilas USB`; con ≤ 20 % esa fila pasa
   a `PILAS BAJAS 15%` (en lugar de `Pilas 15%`, no además: dirían lo mismo). La rotación
   arranca cuando se abre la ventana (lo primero que se ve es `Prox`), y `Prox` es la toma que
   va a sonar (la siguiente al cursor de tomas atendidas: si NTP atrasa el reloj después de una
   toma, no vuelve a mostrar la ya tomada). Sin hora, la fila 1 alterna `DIA+HORA 3s=Conf` con
   la de pilas. Sin lectura (< 1 V) no hay fila de pilas. Consola: `batt` muestra A0, mV y % (o
   USB). Reemplaza el `Pilas bajas` por debajo de 3,8 V de ADR 0004. El corte de USB (4,9 V) no
   tiene histéresis a propósito: con histéresis, al sacar el USB con pilas nuevas (4,8–4,95 V en
   vacío) podría quedar `Pilas USB` durante días; alternar `Pilas USB` / `Pilas 100%` cerca del
   corte es solo cosmético. Pendiente: medir con `batt` pilas nuevas y el USB y, si hace falta,
   mover `BATTERY_USB_MV` (A0 a 10,75 mV/cuenta es un cálculo; se calibra con `cal <mV>`).
6. **D0–RST por 47 kΩ**: queda como lo dejó el dueño. El firmware no toca GPIO16 (en el pinout
   del armado no hay constante para él; `pin_v0`, de los bench viejos, tampoco la tiene ya).
   Inferencia (sin medir): con la resistencia, aunque algo manejara GPIO16, apretar CONFIRMAR ya
   no lo pone en corto contra masa (el riesgo de hardware de ADR 0004).
7. **Buzzer (GPIO14) siempre OUTPUT LOW**, también antes de `reset`/`ESP.restart`, del modo
   carga (`flash`: `rebootIntoUartDownloadMode` no toca los GPIO, así que queda callado toda la
   carga) y en el callback de excepción. Antes se soltaba como INPUT y zumbaba bajito. GPIO14 no
   es pin de arranque. Lo que el firmware **no** puede evitar: con CONFIRMAR apretado (RST abajo)
   y en los primeros ms del arranque, el chip suelta todos los pines y el buzzer puede zumbar
   bajito. Eso solo lo calla un pull-down de 10–100 kΩ de GPIO14 a masa (inferencia; decide el
   dueño, es una soldadura).

## Consecuencias

- Consumo: light sleep del chip (~0,4–1 mA, sin medir en esta placa) más los despertares de
  cada tramo (unos ms cada 60 s, más la lectura de A0, ~16 ms): lejos de los meses con 3 AA que
  pedía el deep sleep. El LCD (y su luz) apagados era lo que más gastaba despierto. Ojo: el
  2N2222A corta la **masa** del módulo, no el VCC: el backpack sigue con VCC y sus pull-ups de
  4,7 kΩ quedan entre VCC y SDA/SCL (ahora entradas). Si el VCC del LCD sale de 5 V o de las
  pilas, esos pull-ups realimentan GPIO4/5 por los diodos de protección durante todo el sueño
  (inferencia: ~0,1–0,3 mA por línea; el riesgo que ya listaba ADR 0004). **Pendiente**:
  confirmar de dónde sale el VCC del LCD; si es 5 V o pilas, conviene pasarlo a 3V3 o cortar el
  lado alto. **Sin medir**: el consumo real dormido con el LCD cortado.
- Sin verificar en la placa (mirar `[wake]` y el comando `wake` con `d1mini`; `d1mini_dev` no
  duerme):
  - que pausar el timer1 durante el light sleep no cambie lo medido en `bench/diag` (que no
    tenía el timer1), y que el timer1 vuelva bien al despertar (el corte del buzzer a 1 s);
  - que dos pines de despertar a la vez (GPIO12 y GPIO13) anden igual que uno;
  - que CONFIRMAR en light sleep dé también el motivo 6 (se espera: es el mismo pin RST y el
    chip no está en deep sleep). Si diera 0 o 5, igual prende la pantalla (§3); si diera un
    motivo de cuelgue (1–4), vuelve a dormir sin prender el LCD (DÍA/HORA siguen despertando);
  - que el light sleep siga entrando después de usar el Wi-Fi en modo estación (NTP o portal):
    ningún firmware de banco medido conectaba antes de dormir. `radioOff` hace `WIFI_OFF`
    (modo NULL, desconectado) y `forceSleepBegin` antes del sueño. Se verifica con `ntp` y,
    al terminar, el contador de `wake`;
  - el margen de 0,5 s para separar el despertar por botón del despertar por tiempo con la
    deriva medida (±0,15 % de 60 s = 90 ms);
  - el porcentaje con pilas reales (la tabla es de alcalinas típicas, sin carga; A0 se calibra
    con `cal <mV>`).
- Cada CONFIRMAR sigue siendo un arranque completo (`boot` en `/counters.json`, LittleFS, LCD
  ~1,1 s). Con un CONFIRMAR dormido además se prende la radio para NTP (≤ 15 s) si hay red.
- `d1mini` / `d1mini_dev` siguen sin cargarse sobre el cableado de ADR 0003.
- Spec §3, §4, §6 y §10 y `CLAUDE.md` siguen viejos en esos puntos: mandan ADR 0003, 0004 y
  este.
