#pragma once
#include <stdint.h>

// Constantes del firmware (spec §14) y pinout del armado de ADR 0004 (que reemplaza los pines de
// ADR 0003), con el sueno de ADR 0005 (light sleep; el deep sleep quedo descartado). Cambiar el
// pinout requiere ADR y aviso. Nada de aca incluye Arduino.h: src/core/ lo usa en native.

// --- Pinout del armado (ADR 0004, plan del 28/10; bench/diag_ds) ---------------------------
// Wemos D1 mini. Sin DS3231 ni PCF8574 de LEDs.
//   RST <- boton CONFIRMAR (a masa) + D0 (GPIO16) por 47 kOhm. CONFIRMAR NO es un GPIO:
//          apretarlo reinicia el chip, despierto o en light sleep.
//   D0 (GPIO16): con la resistencia ya no despierta al chip; el firmware NUNCA lo toca ni llama
//          a ESP.deepSleep (ADR 0005): en `pin` (el armado real) no hay constante para el a
//          proposito. pin_v0 es solo de los bench viejos y tampoco lo nombra.
namespace pin {
constexpr uint8_t I2C_SDA = 4;    // D2: LCD 16x2 (backpack PCF8574 en 0x27)
constexpr uint8_t I2C_SCL = 5;    // D1
// Botones a masa, INPUT_PULLUP, activos en bajo. NUNCA como salida: seria un corto.
// Despiertan del light sleep por nivel bajo (ADR 0005, medido).
constexpr uint8_t BTN_DAY = 12;   // D6
constexpr uint8_t BTN_HOUR = 13;  // D7
// Buzzer activo directo al GPIO: HIGH suena. LOW en preinit(); dormido (light sleep) sigue
// OUTPUT LOW: como INPUT el pin queda suelto y el buzzer zumba bajito (medido en deep sleep).
constexpr uint8_t BUZZER = 14;    // D5
// LED RGB de catodo comun a masa, cada color por 220 ohm: prende con el pin en ALTO (latch
// antes de OUTPUT). Apagado = INPUT (queda un brillo tenue, aceptado). Pines de arranque que
// tienen que leer ALTO al soltar el reset: a INPUT antes de reiniciar.
constexpr uint8_t LED_GREEN = 0;  // D3 (strap ALTO)
constexpr uint8_t LED_BLUE = 2;   // D4 (strap ALTO; tambien el LED azul de la placa)
// Base del 2N2222A (por resistencia) que conecta la MASA del modulo LCD: HIGH = LCD alimentado.
// Strap BAJO con 10k a masa en la placa: INPUT antes de reiniciar; dormido, OUTPUT LOW.
constexpr uint8_t LCD_POWER = 15; // D8
// A0: pilas por divisor 100k/47k externo + 220k/100k interno de la placa.
}  // namespace pin

// Pinout viejo de spec §3 (DS3231, un boton, buzzer por transistor en D7). Solo lo usan los
// firmwares de banco de F0 (bench/common y compania). NO cargarlos en el armado real: manejan
// D7 como salida y D7 hoy es el boton HORA a masa.
namespace pin_v0 {
constexpr uint8_t I2C_SCL = 5;       // D1
constexpr uint8_t I2C_SDA = 4;       // D2
constexpr uint8_t RTC_INT = 14;      // D5: INT/SQW del DS3231
constexpr uint8_t BUTTON = 12;       // D6
constexpr uint8_t BUZZER = 13;       // D7
}  // namespace pin_v0

// Direcciones I2C.
namespace i2c {
constexpr uint8_t LCD = 0x27;      // backpack PCF8574 del LCD (medido)
constexpr uint8_t DS3231 = 0x68;   // solo banco viejo
constexpr uint8_t PCF8574 = 0x20;  // solo banco viejo
}  // namespace i2c

// --- Tiempo y alarmas (spec §5, §7, §14) ----------------------------------------------
namespace cfg {
constexpr int32_t TZ_OFFSET_MIN = -180;          // Argentina, sin horario de verano
constexpr uint32_t RING_ON_S = 60;               // patron de alarma: suena / calla
constexpr uint32_t RING_OFF_S = 60;
constexpr uint32_t MISSED_AFTER_S = 180;         // cuando se emite `missed`
constexpr uint32_t LONG_PRESS_MS = 5000;         // (spec vieja) portal Wi-Fi con un boton
constexpr uint32_t DEBOUNCE_MS = 50;             // antirrebote de los botones
constexpr uint32_t DEFAULT_SYNC_S = 3600;        // si el servidor no manda next_sync_s
constexpr uint32_t WIFI_FAST_TIMEOUT_MS = 3000;  // reconexion rapida (BSSID + canal)
constexpr uint32_t WIFI_TIMEOUT_MS = 12000;      // conexion normal
constexpr uint32_t AWAKE_BUDGET_MS = 15000;      // tope despierto por sync
constexpr uint16_t QUEUE_MAX = 200;              // cola de eventos en flash
constexpr uint32_t CLOCK_CORRECT_THRESHOLD_S = 5; // correccion de la hora con `now`
constexpr uint32_t PORTAL_TIMEOUT_S = 300;       // portal cautivo
constexpr uint16_t PROVISIONAL_ID_START = 30000; // ids locales (ADR 0020)
constexpr uint8_t EVENTS_BATCH_MAX = 20;         // eventos por POST /events
constexpr uint8_t MAX_ALARMS = 32;               // set compacto en memoria
constexpr uint8_t LABEL_MAX = 24;                // `n` llega en <= 24 caracteres ASCII

// --- Armado real, etapa standalone (ADR 0003 y 0004) --------------------------------------
constexpr uint8_t UI_MAX_ALARMS = 10;            // lo que deja crear el menu
constexpr uint32_t CONSOLE_AWAKE_MS = 60000;     // sin dormir si hubo un comando hace menos
constexpr uint32_t STUCK_BUTTON_MS = 30000;      // un boton abajo mas que esto se ignora al dormir
// Light sleep forzado (ADR 0005; el deep sleep quedo descartado). Mientras suena, en
// configuracion, en el portal o con NTP no se duerme.
constexpr uint32_t AWAKE_WINDOW_MS = 20000;      // despierto desde la ultima interaccion (LCD y luz)
// Tramo maximo: CONFIRMAR (pin RST) dormido pone el contador RTC en cero y lo dormido del tramo
// en curso se pierde. Con tramos de 60 s la hora se estima con error <= 30 s (mitad del tramo).
constexpr uint32_t LIGHT_SLEEP_SEG_MAX_MS = 60000;
constexpr uint32_t LIGHT_SLEEP_MIN_MS = 300;     // menos que esto no vale la pena dormir
constexpr uint32_t LIGHT_SLEEP_HW_MAX_S = 268;   // wifi_fpm_do_sleep acepta hasta 0xFFFFFFE us
constexpr uint32_t SLEEP_RETRY_MS = 1000;        // wifi_fpm_do_sleep fallo: reintento
constexpr uint32_t DOSE_WAKE_LAG_MS = 500;       // despertar apenas DESPUES de la hora de la toma
constexpr uint32_t LCD_POWER_SETTLE_MS = 60;     // el HD44780 pide > 40 ms despues de alimentarlo
constexpr uint32_t CHORD_HOLD_MS = 2000;         // DIA+HORA sostenidos: terminar el nombre
constexpr uint32_t LABEL_PAGE_MS = 2000;         // sonando: nombre / color si no entran juntos
constexpr uint32_t IDLE_ALT_MS = 3000;           // reposo: "Prox ..." / "Ult: ..." / "Pilas 85%"
constexpr uint32_t LATE_RING_GRACE_S = 300;      // una toma vencida hace <= 5 min suena igual
// Si NTP adelanta el reloj, lo que vencio en el salto suena igual solo si el salto es de hasta
// 30 min: con un salto mayor (reloj muy corrido) sonaria una dosis de horas o dias atras.
// Mas alla de esto rige solo la gracia de 5 min. Decision a confirmar con el dueno.
constexpr uint32_t NTP_JUMP_LATE_MAX_S = 1800;
// Una toma que vencio mientras sonaba otra (o en el menu) suena al terminar solo si no esta
// atrasada mas que esto: con mas, NO TOMADA (evita dos pastillas seguidas). A confirmar con el duenio.
constexpr uint32_t BUSY_LATE_MAX_S = 3600;
constexpr uint32_t COUNTERS_RETRY_MS = 600000;   // /counters.json que no se pudo escribir: reintento
// Red del portal de WiFiManager (abierta). Sin sufijo del chip: la pantalla dice "Red: Pastiya".
constexpr char AP_NAME[] = "PastiYa";  // la marca como la escribe el dueno (28/10)
// Abierta (28/10): con clave WPA2 y en 802.11b el Samsung S23 FE tampoco anduvo; la tablet y la
// PC andan con la red abierta en 802.11g. Ese celular usa "Elegir red" (clave en el pastillero).
constexpr uint32_t PORTAL_MAX_S = 900;          // tope propio: con alguien conectado WiFiManager no vence
constexpr uint32_t WIFI_SCAN_TIMEOUT_MS = 15000;  // "Elegir red": busqueda
constexpr uint32_t WIFI_JOIN_TIMEOUT_MS = 20000;  // probar la red elegida (o la del portal)
constexpr uint32_t NTP_INTERVAL_S = 6u * 3600u;  // NTP al arrancar y cada 6 h
constexpr uint32_t NTP_RETRY_NO_TIME_S = 1800;   // sin hora valida se reintenta antes (se duplica
                                                 // con cada falla, hasta NTP_INTERVAL_S)
constexpr uint32_t NTP_TIMEOUT_MS = 15000;       // radio prendida como mucho esto
constexpr uint32_t CONFIG_HOLD_MS = 3000;        // DIA+HORA juntos para entrar a configuracion
constexpr uint32_t CONFIG_IDLE_MS = 60000;       // sin tocar: salir sin guardar
constexpr uint32_t REPEAT_DELAY_MS = 500;        // autorepeticion de DIA/HORA en el menu
constexpr uint32_t REPEAT_EVERY_MS = 150;
constexpr uint32_t CONFIRMED_SHOW_MS = 5000;     // "Tomada HH:MM"
constexpr uint32_t RING_BLINK_MS = 400;          // LED azul mientras suena (la luz del LCD queda fija)
constexpr uint32_t BUZZER_MAX_ON_MS = 1000;      // tope de seguridad del buzzer sin transistor
// Patron aprobado por el dueno mientras "suena": 3 bips de 120 ms, 120 ms entre bips y
// 600 ms de pausa (360 ms prendido cada 1320 ms, ~27 %).
constexpr uint32_t RING_BEEP_MS = 120;
constexpr uint32_t RING_GAP_MS = 120;
constexpr uint8_t RING_BEEPS = 3;
constexpr uint32_t RING_PAUSE_MS = 600;
// Pilas (3 AA alcalinas): porcentaje por la tabla de core/battery. Hasta esto: "PILAS BAJAS".
constexpr uint8_t LOW_BATTERY_PERCENT = 20;
constexpr uint16_t BATTERY_USB_MV = 4900;        // mas que esto: alimentado por el USB ("Enchufado")
// Histeresis del "Enchufado" (28/10): ya enchufado, deja de estarlo recien con menos que esto.
// Entre 4850 y 4900 queda como estaba: la pantalla no salta entre "Enchufado" y "Pilas 100%".
constexpr uint16_t BATTERY_USB_EXIT_MV = 4850;
static_assert(BATTERY_USB_EXIT_MV < BATTERY_USB_MV, "la salida del USB va por debajo de la entrada");
constexpr uint32_t BATTERY_READ_EVERY_MS = 60000; // despierto en reposo: releer A0 (ademas de al despertar)
}  // namespace cfg

// --- Bateria (spec §11): calibrar con `cal <mV>` -------------------------------------------
namespace adc {
constexpr uint8_t SAMPLES = 8;
// 100k/47k externo en paralelo con el 220k/100k interno: 10,75 mV/cuenta (calculo). Con USB
// lee ~469 cuentas (~5,04 V). `cal <mV>` guarda el valor medido en /adc.json.
constexpr float MV_PER_COUNT = 10.75f;
// Rango aceptado para `cal <mV>` y para /adc.json (~ +-20 % del calculo): fuera de esto la
// medicion esta mal (otro valor de mV, A0 suelto) y se rechaza. `cal reset` vuelve al calculo.
constexpr float MV_PER_COUNT_MIN = 8.0f;
constexpr float MV_PER_COUNT_MAX = 13.0f;
constexpr int16_t OFFSET_MV = 0;
}  // namespace adc

#ifndef FW_VERSION
#define FW_VERSION "0.0.1"
#endif
