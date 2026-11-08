#pragma once
#include <stddef.h>
#include <stdint.h>

#include "core/schedule.h"

// Decisiones de tiempo del modo standalone (ADR 0003), puras: cuanto dormir, el patron del
// buzzer mientras suena y si una toma vencida todavia tiene que sonar.
namespace core {

constexpr uint64_t NO_DEADLINE = UINT64_MAX;

struct SleepInputs {
  bool clockValid = false;
  uint64_t nowEpochMs = 0;          // si clockValid
  bool alarmPending = false;        // hay una proxima toma
  uint32_t nextAlarmUtc = 0;        // si alarmPending
  uint64_t nowMonoMs = 0;           // reloj monotono (despierto + dormido)
  uint64_t ntpDueMonoMs = NO_DEADLINE;
  uint32_t maxMs = 60000;           // tramo maximo
  uint32_t minuteSlackMs = 20;      // despertar apenas despues del cambio de minuto
};

// Milisegundos a dormir: hasta el proximo cambio de minuto (para refrescar la hora en la
// pantalla), la proxima toma o el proximo NTP, lo que venga antes, y nunca mas que `maxMs`.
// 0 = ya vencio algo: no dormir. Quien llama decide el minimo que vale la pena.
uint32_t planSleepMs(const SleepInputs& in);

// Patron aprobado mientras "suena": RING_BEEPS bips de RING_BEEP_MS con RING_GAP_MS entre
// bips y RING_PAUSE_MS de pausa. `ms` cuenta desde el inicio de la fase sonando.
bool ringBuzzerOn(uint32_t ms);
uint32_t ringCycleMs();

// Una toma vencida (atUtc <= nowUtc) que no sono todavia suena si se paso hace <= graceS, o
// si vencio mientras el equipo estaba ocupado (sonando otra, en configuracion, en NTP o en el
// portal): [busyFromUtc, busyToUtc], con busyFromUtc = 0 si no hubo. Pero nunca con mas de
// cfg::BUSY_LATE_MAX_S de atraso: con mas, NO TOMADA (una toma de la manana confirmada a la
// noche no arrastra la de la tarde: dos pastillas seguidas no).
bool shouldRingLate(uint32_t atUtc, uint32_t nowUtc, uint32_t graceS, uint32_t busyFromUtc,
                    uint32_t busyToUtc);

// Tramo en que el equipo estuvo ocupado (sonando otra toma, en configuracion o un salto de
// NTP). Se EXTIENDE, nunca se pisa: con tomas encadenadas (A suena, B y C vencen mientras
// tanto) todas las que vencieron en el tramo suenan. Se borra cuando ya no queda ninguna toma
// vencida sin atender (nextDueStep devuelve None).
struct BusyWindow {
  uint32_t fromUtc = 0;  // 0: no hay tramo
  uint32_t toUtc = 0;    // UINT32_MAX: sigue abierto (ocupado ahora)
  void open(uint32_t from) {
    if (from == 0) return;  // sin hora valida no hay tramo
    if (fromUtc == 0 || from < fromUtc) fromUtc = from;
    toUtc = UINT32_MAX;
  }
  void close(uint32_t to) { toUtc = fromUtc == 0 ? 0 : to; }
  void clear() {
    fromUtc = 0;
    toUtc = 0;
  }
  bool isOpen() const { return fromUtc != 0 && toUtc == UINT32_MAX; }
};

// Hasta donde se atendieron las tomas: (hora, id) de la ultima que sono o se salteo.
struct AlarmCursor {
  uint32_t atUtc = 0;
  uint16_t id = 0;
};

enum class DueAction : uint8_t { None, Ring, Skip };

struct DueStep {
  DueAction action = DueAction::None;
  NextOccurrence occ;
};

// Un paso de "que toma vencida sigue": la proxima despues del cursor, si ya vencio, y si
// suena (Ring) o se saltea (Skip). En los dos casos avanza el cursor; quien llama repite
// hasta None. Antes corrige el cursor:
// - en 0 (nunca se fijo): a ahora;
// - ahora mas de `bigJumpS` por delante: no recorrer dias viejos (queda la gracia);
// - el cursor mas de CLOCK_BACK_KEEP_S en el futuro (el reloj estaba muy corrido y NTP o un
//   ajuste lo atraso): a ahora. Un atraso menor se respeta: el cursor es tiempo absoluto, asi
//   que una toma que ya sono con el reloj adelantado (oscilador RC entre dos NTP) no se repite.
// En None, si el tramo ocupado ya esta cerrado, lo borra.
constexpr uint32_t CLOCK_BACK_KEEP_S = 12u * 3600u;
DueStep nextDueStep(const Alarm* alarms, size_t count, uint32_t nowUtc, int32_t tzOffsetMin,
                    uint32_t graceS, uint32_t bigJumpS, AlarmCursor& cursor, BusyWindow& busy);

// El cursor despues de fijar la hora a mano (menu o consola): lo que quedo en el medio no
// suena (cursor = ahora), salvo que el reloj ya era valido y el cursor viejo esta en ahora o
// adelante hasta CLOCK_BACK_KEEP_S: se conserva, para no repetir una toma ya atendida.
// (`graceS` queda por compatibilidad; ya no se usa.)
AlarmCursor cursorAfterClockSet(const AlarmCursor& old, bool wasValid, uint32_t newNowUtc,
                                uint32_t graceS);

}  // namespace core
