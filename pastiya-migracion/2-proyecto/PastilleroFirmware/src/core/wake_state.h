#pragma once
#include <stddef.h>
#include <stdint.h>

// Estado en la memoria RTC y causa de cada arranque (ADR 0005, light sleep), puro. El light
// sleep no reinicia el chip: la RAM sigue y el loop retoma donde estaba. Un arranque, entonces,
// es siempre un reset: CONFIRMAR (pin RST, motivo External System = 6, medido), un encendido
// (memoria RTC invalida) o un reinicio por excepcion, watchdog o software. La memoria RTC dice
// que estaba haciendo el equipo; el motivo del reset separa CONFIRMAR de un cuelgue.
//
// Medido en la placa (28/10): despues de un reset por RST el contador system_get_rtc_time
// VUELVE A CERO. Lo que paso entre el ultimo guardado y el reset no se puede medir: despierto
// se guarda cada segundo (se pierde <= 1 s); dormido se guarda al empezar cada tramo, y se
// estima la mitad del tramo planificado (error <= tramo / 2).
namespace core {

constexpr uint32_t NO_TARGET = UINT32_MAX;

enum class DeviceMode : uint8_t { Idle = 0, Ringing = 1, Config = 2, Sleeping = 3 };

// Hacia que iba el tramo de light sleep (logs).
enum class SleepPurpose : uint8_t {
  None = 0,
  Dose = 1,     // el tramo termina en la proxima toma
  Ntp = 2,      // el tramo termina en el proximo NTP
  Segment = 3,  // tramo de tope: lo proximo esta mas lejos que el tramo maximo (o no hay nada)
};

struct WakeState {
  DeviceMode mode = DeviceMode::Idle;
  bool clockValid = false;
  bool clockDoubtful = false;      // la hora puede tener un error de mas de CLOCK_DOUBT_MS
  bool bootEventPending = false;   // arranque en frio sin hora: el evento `boot` espera la hora
  bool localChangePending = false; // un local_change espera la hora para tener `ts`
  // Guardado justo antes del modo carga (`flash`): del modo carga se sale por un reset en RST
  // (esptool o CONFIRMAR) que pone el contador en cero, y ahi pueden pasar segundos o horas:
  // la hora del proximo arranque tiene error desconocido (dudosa y NTP).
  bool flashReboot = false;
  // Ya se encolo el `battery` de este cruce a pilas bajas (CONFIRMAR es un reset: sin esto
  // saldria uno por cada toma confirmada).
  bool batteryLowSent = false;
  // Habia un portal Wi-Fi abierto: un reset que lo corta no es una pulsacion de vinculacion.
  bool portalRunning = false;
  // La radio estaba prendida (conexion al backend o NTP) al guardar. Si el proximo arranque no
  // es CONFIRMAR (reset externo), el chip se corto en medio (cuelgue, watchdog o caida de tension
  // por el pico de la radio con pilas flojas): no se vuelve a prender enseguida, entra la espera
  // de los reintentos (ADR 0009). Con CONFIRMAR no se toca nada: la persona esta ahi.
  bool radioWasOn = false;
  uint8_t ntpFailStreak = 0;
  uint64_t epochMs = 0;    // hora UTC al guardar (si clockValid); dormido, al empezar el tramo
  uint32_t rtcTicks = 0;   // system_get_rtc_time() al guardar
  uint32_t cali = 0;       // system_rtc_clock_cali_proc() al guardar (us por tick, Q12)
  uint32_t monoMs = 0;     // ms monotonos de ese arranque al guardar
  uint32_t cursorUtc = 0;  // hasta donde se atendieron las tomas
  uint16_t cursorId = 0;
  SleepPurpose purpose = SleepPurpose::None;
  uint32_t sleepMs = 0;          // tramo planificado (mode == Sleeping)
  uint32_t ntpInMs = NO_TARGET;  // desde el guardado hasta el proximo NTP
  uint32_t busyFromUtc = 0;      // core::BusyWindow (tomas encadenadas)
  uint32_t busyToUtc = 0;
  uint32_t lastNtpUtc = 0;       // ultimo NTP bueno (deriva del oscilador RC entre dos NTP)
  // Sync con el backend (core/sync_plan, ADR 0006 del firmware): espera y pedidos pendientes.
  uint8_t netFlags = 0;
  uint32_t netDueInMs = NO_TARGET;  // desde el guardado hasta el proximo intento
  // Reconexion rapida (spec §4): BSSID y canal del ultimo AP, y un hash del SSID guardado
  // para no usarlos con otra red. Canal 0 = sin datos. Nunca la clave ni el SSID entero.
  uint8_t apBssid[6] = {0, 0, 0, 0, 0, 0};
  uint8_t apChannel = 0;
  uint8_t apSsidHash = 0;
};

constexpr size_t WAKE_STATE_BYTES = 72;  // multiplo de 4
void encodeWakeState(const WakeState& state, uint8_t* out);
// false si la magia, la version o el CRC no cierran (encendido, basura o el formato del deep
// sleep de ADR 0004, que tenia otra version).
bool decodeWakeState(const uint8_t* in, WakeState& out);

// Motivo del reset reducido a lo que importa. External = pin RST (CONFIRMAR, el RESET de la
// placa o el auto-reset del USB). Software y Crash nunca son CONFIRMAR; PowerOn (0, o el 5 de
// "deep sleep awake") tampoco confirma una toma ni guarda el menu (un brownout sonando no es una
// toma), pero DURMIENDO si cuenta como CONFIRMAR para despertar la pantalla: el motivo de
// CONFIRMAR en light sleep no esta medido, y mostrar el reposo 20 s de mas no rompe nada.
enum class ResetKind : uint8_t { PowerOn, External, Software, Crash };

enum class WakeCause : uint8_t {
  ColdBoot,              // memoria RTC invalida: encendido
  ConfirmWhileSleeping,  // en light sleep y reset externo (o PowerOn): CONFIRMAR, reposo 20 s
  RebootWhileSleeping,   // en light sleep y watchdog, excepcion o software: vuelve a dormir
  ConfirmWhileRinging,   // sonaba y llego un reset externo: toma confirmada
  ResumeRinging,         // sonaba y se reinicio por otra cosa: sigue sonando
  ConfirmInConfig,       // en configuracion y reset externo: guardar y salir
  ConfigInterrupted,     // en configuracion y otro reinicio: salir sin guardar
  AwakeReset,            // en reposo despierto: reinicia la ventana
};

const char* wakeCauseName(WakeCause cause);

struct WakeDecision {
  WakeCause cause = WakeCause::ColdBoot;
  bool clockValid = false;
  bool clockDoubtful = false;
  uint64_t epochMs = 0;     // hora recuperada (si clockValid), en el instante de rtcNow
  uint32_t elapsedMs = 0;   // lo que se estima que paso desde el guardado
  uint32_t errorMs = 0;     // cota del error de esa estimacion (si !errorUnknown)
  // Sin cota: vuelve del modo carga (`flash`) o el contador RTC no cierra por ningun lado. La
  // hora queda dudosa y se pide NTP.
  bool errorUnknown = false;
  bool rtcMeasured = true;  // la parte despues del reset salio del contador RTC
  bool wantNtp = false;     // la hora se estimo con error de segundos: pedir NTP cuando se pueda
};

// Despierto se guarda cada segundo: un hueco de mas de 3 min no es real.
constexpr uint32_t AWAKE_GAP_MAX_MS = 180000;
// Despierto: lo que puede faltar entre el ultimo guardado y el reset.
constexpr uint32_t AWAKE_PERSIST_MS = 1000;
// Error posible de la hora por encima del cual se marca como dudosa ("08:05?").
constexpr uint32_t CLOCK_DOUBT_MS = 60000;
// Error posible por encima del cual se pide NTP apenas se pueda.
constexpr uint32_t CLOCK_NTP_ERROR_MS = 5000;

// `rtcNow` y `caliNow`: system_get_rtc_time() y su calibracion leidos al arrancar.
WakeDecision decideWake(bool decoded, const WakeState& rec, ResetKind reset, uint32_t rtcNow,
                        uint32_t caliNow);

struct SleepPlan {
  bool sleep = false;
  uint32_t sleepMs = 0;
  uint32_t targetMs = NO_TARGET;  // hasta lo proximo (toma o NTP)
  SleepPurpose purpose = SleepPurpose::None;
};

// Un tramo de light sleep: hasta la proxima toma (`doseInMs`) o el proximo NTP (`ntpInMs`), lo
// que venga antes, como mucho `segMaxMs`. Sin nada pendiente, un tramo entero. Si lo proximo
// esta a menos de `minSleepMs`, no conviene dormir (sleep = false).
SleepPlan planLightSleep(uint32_t doseInMs, uint32_t ntpInMs, uint32_t segMaxMs, uint32_t minSleepMs);

// Desperto antes de lo pedido por mas que esto (o con un boton abajo): fue DIA u HORA.
constexpr uint32_t BUTTON_WAKE_MARGIN_MS = 500;
// Despues de un tramo: true si lo desperto un boton (prender el LCD) y no el tiempo.
bool wokeByButton(bool slept, uint32_t plannedMs, uint32_t rtcMs, bool buttonDown);

// x - d sin pasar de 0, respetando NO_TARGET.
uint32_t subtractMs(uint32_t x, uint32_t d);

}  // namespace core
