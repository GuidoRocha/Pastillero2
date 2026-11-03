#pragma once
#include <stddef.h>
#include <stdint.h>

#include "app/ring.h"
#include "app/settings.h"
#include "core/alarm_machine.h"
#include "core/alarm_set.h"
#include "core/button_tracker.h"
#include "core/chord_input.h"
#include "core/clock.h"
#include "core/config_draft.h"
#include "core/config_menu.h"
#include "core/event_id.h"
#include "core/event_queue.h"
#include "core/history_log.h"
#include "core/device_api.h"
#include "core/sleep_plan.h"
#include "core/sync_plan.h"
#include "core/wake_state.h"
#include "core/wall_clock.h"
#include "hal/lcd.h"
#include "hal/net.h"
#include "hal/storage.h"

// Controlador del producto con el cableado de ADR 0004 y el light sleep de ADR 0005: reloj sin
// DS3231 (base + despierto + dormido medido con el RTC del chip), NTP, causa del arranque por
// la memoria RTC (CONFIRMAR es un reset), pantalla, alarma, modo de configuracion (CONFIRMAR =
// guardar via reset), historial, portal Wi-Fi, pilas y light sleep en tramos de hasta 60 s con
// el LCD apagado. Una maquina de estados por millis: el loop nunca se bloquea mas de unos pocos
// ms (salvo prender el LCD: ~1,1 s por el delay(1000) de la libreria, con el buzzer apagado
// antes, y el tramo de light sleep, que para la CPU).
namespace app {

enum class Mode : uint8_t { Idle, Ringing, Config };

class App {
 public:
  App();
  void begin();
  void loop();

  // --- para la consola -------------------------------------------------------------------
  void noteConsoleActivity();
  void printTime();
  bool setLocalTime(int32_t year, uint8_t month, uint8_t day, uint8_t hour, uint8_t minute);
  void printAlarms();
  // `name` y `color` opcionales (nullptr / core::COLOR_NONE).
  bool addAlarm(uint8_t hour, uint8_t minute, uint8_t days, const char* name, uint8_t color);
  bool deleteAlarm(uint16_t id);
  bool setAlarmName(uint16_t id, const char* name);
  bool setAlarmColor(uint16_t id, uint8_t color);
  void printHistory();
  void clearHistory();
  void printWake();
  bool testRing();
  bool requestNtp();
  bool startPortal();
  void forgetWifi();
  // Red de la casa cargada por cable (consola `wifi ssid/pass`): sin el portal. La clave no se loguea.
  bool setWifi(const char* ssid, const char* pass);
  void printBattery();
  // `cal <mV>`: rechaza (sin tocar nada ni releer A0) con la radio ocupada (NTP, portal, Wi-Fi
  // del menu o conexion al backend), sonando, o con un factor fuera de
  // [adc::MV_PER_COUNT_MIN, adc::MV_PER_COUNT_MAX]. Imprime el resultado o el motivo.
  bool calibrate(uint32_t realMv);
  // `cal reset`: borra /adc.json y vuelve a adc::MV_PER_COUNT ya.
  bool calibrateReset();
  void printQueue();
  void setSleepEnabled(bool on);
  bool sleepEnabled() const { return sleepEnabled_; }
  void restart();
  // Reinicia en modo carga (ESP.rebootIntoUartDownloadMode) para subir firmware con
  // `esptool --before no_reset` (con D0 unido a RST el auto-reset del USB no alcanza). false
  // si no esta en reposo.
  bool rebootToFlash();
  Mode mode() const { return mode_; }

  // --- backend (ADR 0006) -----------------------------------------------------------------
  // `server <url>` (http://host[:puerto]) o `server clear`. false: URL invalida (ya avisado).
  bool setServer(const char* url);
  // `provision <code> <secret_hex64>`: escribe /device.json y reinicia. El secreto nunca se
  // imprime. false si no se pudo (ya avisado).
  bool provision(const char* code, const char* secretHex);
  bool provisionClear();
  void requestSyncNow();  // `sync`
  void printNet();        // `net`
#ifdef TEST_HOOKS
  // `resend` (d1mini_test): el proximo lote de /events se manda, NO se compacta y se vuelve a
  // mandar en la misma conexion: el servidor lo tiene que devolver en `duplicates` (spec §13).
  void armResend();
#endif

 private:
  struct HalClock final : core::Clock {
    explicit HalClock(core::WallClock& w) : wall(w) {}
    uint32_t nowUtc() const override;
    uint32_t millis() const override;
    core::WallClock& wall;
  };

  uint32_t nowUtc() const;
  uint64_t monoMs() const;
  bool userCausedBoot() const;
  void logWake(bool decoded, const core::WakeState& rec);
  void restoreState(const core::WakeState& rec);
  core::WakeState makeState();
  void persistState();
  void setClock(uint64_t epochMs, const char* source);
  void onClockBecameValid();
  void updateButtons();
  void readBattery();
  // La radio esta en uso (con ella prendida A0 lee de menos): NTP, portal, Wi-Fi del menu o
  // conexion al backend.
  bool radioBusy();

  void loopIdle();
  void loopRinging();
  void loopConfig();
  void checkAlarms();
  void startRing(const core::NextOccurrence& occ, bool test);
  void resumeAlarm(bool confirm);
  void finishRing();
  void recordHistory(uint32_t scheduledUtc, uint16_t alarmId, const char* label, uint32_t takenUtc, bool saveNow);
  void saveHistoryIfDirty();
  void enterConfig();
  void exitConfig(bool save);
  void handleMenu(core::MenuInput in);
  void syncDraft();
  void clearDraft();
  void applyDraftFromRtc();
  static bool sameAlarmSet(const core::AlarmSet& a, const core::AlarmSet& b);
  bool menuHasChanges() const;
  void saveScratchAndExit();
  // Lo comun de guardar el menu (despierto) y del borrador (CONFIRMAR): alarmas, proximo id,
  // hora fijada (`elapsedMs` desde que se fijo) y el cursor de tomas.
  bool applyConfigChanges(const core::AlarmSet* alarms, uint16_t nextProvisionalId, const core::StagedTime* time,
                          uint64_t elapsedMs, uint32_t enteredUtc);
  void renderConfig();
  void pollNet();
  void onWifiJoinDone(core::WifiJoinResult r);
  void scheduleNtp(uint64_t afterMs);
  // Hora de afuera (NTP o `now` del servidor): ajusta y, si el reloj atrasaba poco, lo que
  // vencio en el salto suena igual (core::BusyWindow).
  void correctClock(uint64_t epochMs, const char* source);

  // --- sync con el backend (app_sync.cpp, ADR 0006) --------------------------------------
  bool netConfigured() const { return provisioned_ && server_.valid(); }
  // `withDose`: calcular la proxima toma (solo hace falta si el plan arrancaria algo).
  core::NetGate netGate(bool withDose);
  void pollSync();
  void startSession(const core::SessionPlan& plan);
  void runExchange();
  core::SessionOutcome sendEvents(const uint8_t* secret, uint32_t deadlineMs, bool& done, bool& versionDiffers);
  // El servidor rechazo un local_change, o un sync sin set dejo provisorios que el servidor no
  // conoce: el set local deja de valer (v = VERSION_UNSYNCED) y el proximo sync trae el suyo.
  void markAlarmsUnsynced(const __FlashStringHelper* why);
  core::SessionOutcome postSync(const uint8_t* secret, uint32_t deadlineMs, char* resp, size_t cap, size_t& len);
  core::SessionOutcome handleSyncResponse(const char* body, size_t len, uint32_t sinceReceiptMs);
  void applyServerSet(const core::AlarmSet& set);
  void endSession(core::SessionOutcome outcome, bool eventsDone, bool syncDone);
  void abortSession(const char* why);
  // `fmt` en flash (PSTR): los textos de la consola no ocupan RAM.
  void noteNetError(const char* fmt, ...);
  // Memoria de trabajo de app.cpp (/alarms.json, /history.jsonl, la linea de local_change).
  static char* scratch_();
  static constexpr size_t ALARMS_SCRATCH_CAP = core::ALARMS_FILE_MAX;
  bool enqueueButtonPress();
  void checkBatteryEvent();
  uint32_t msUntilNet();

  void renderIdle();
  void showMessage(const char* row0, const char* row1, uint32_t ms);
  bool messageActive(uint32_t now) const;
  void touchWindow();
  bool windowActive(uint32_t now) const;
  bool consoleActive(uint32_t now) const;
  bool interactive(uint32_t now) const;
  void updateLcdPower();
  bool canSleep();
  void maybeSleep();
  void sleepSegment(const core::SleepPlan& plan);

  bool enqueueLocalChange();
  bool enqueueLine(const char* line, size_t len);
  // `force`: un evento (arranque, menu, consola) intenta igual; el loop respeta la espera
  // tras una falla (sin escrituras a flash en bucle).
  void saveCountersIfDirty(bool force = false);
  void markAlarmsChanged(const char* why);
  uint32_t maxBootInQueue();
  void resetButtons();
  bool doseDue() const;
  void showPortal();  // "Red: Pastiya" / "Conectate celu" (sin teclas en pantalla)
  const char* labelOf(uint16_t alarmId) const;

  hal::Lcd lcd_;
  hal::Net net_;
  hal::FileLineStore queueStore_;
  core::WallClock wall_;
  HalClock clock_;
  core::EventIdSequence* ids_ = nullptr;
  core::EventQueue* queue_ = nullptr;
  core::AlarmMachine* machine_ = nullptr;
  RingPort ring_;
  core::AlarmSet alarms_;
  core::ConfigMenu menu_;
  core::ConfigMenu menuScratch_;  // copia para saber que guardaria CONFIRMAR (syncDraft)
  core::ConfigDraft draft_;
  core::HistoryLog history_;
  Counters counters_;
  bool countersDirty_ = false;
  bool historyDirty_ = false;
  float mvPerCount_ = 0;
  uint16_t batteryMv_ = 0;
  uint16_t batteryRaw_ = 0;
  // Ultimo estado "Enchufado" (histeresis de core::batteryState). Solo RAM: tras un reinicio
  // arranca en false y la primera lectura > BATTERY_USB_MV lo vuelve a poner.
  bool batteryUsb_ = false;
  char deviceCode_[core::DEVICE_CODE_LEN + 1] = {0};

  // Arranque (ADR 0005)
  core::WakeDecision wake_;
  core::WakeState bootRec_;
  bool bootRecDecoded_ = false;
  uint32_t bootRtcNow_ = 0;
  uint32_t bootMillis_ = 0;   // millis() en el mismo instante que bootRtcNow_
  bool clockDoubtful_ = false;
  uint32_t lastNtpUtc_ = 0;       // ultimo NTP bueno (para medir la deriva)

  Mode mode_ = Mode::Idle;
  core::ButtonTracker day_;
  core::ButtonTracker hour_;
  core::ChordInput chord_;
  uint32_t stuckSinceMs_[2] = {0, 0};

  // Hasta donde se atendieron las tomas (persistido en la memoria RTC).
  uint32_t cursorUtc_ = 0;
  uint16_t cursorId_ = 0;
  // Tramo ocupado (sonando, en configuracion o un salto de NTP): lo que vencio ahi suena al
  // salir. Se extiende, no se pisa (core::BusyWindow). Tambien va a la memoria RTC: CONFIRMAR
  // reinicia el chip a mitad de una cadena de tomas.
  core::BusyWindow busy_;
  bool testRing_ = false;
  uint32_t ringScheduledUtc_ = 0;
  uint16_t ringAlarmId_ = 0;
  char ringLabel_[cfg::LABEL_MAX + 1] = {0};
  bool missedRecorded_ = false;
  bool bootEventPending_ = false;
  bool localChangePending_ = false;

  // Configuracion
  uint32_t configInputMs_ = 0;
  uint32_t configEnteredUtc_ = 0;
  uint32_t lastTimeSeq_ = 0;
  uint64_t timeStagedMono_ = 0;
  bool portalFromMenu_ = false;
  bool dueNoticeShown_ = false;
  uint32_t dueSinceMs_ = 0;
  bool stuckLogged_ = false;
  bool draftOverflowShown_ = false;  // tambien: el borrador desbordo ahora ("!" en la fila 0)
  uint32_t countersRetryAtMs_ = 0;  // 0: sin espera

  // NTP
  uint64_t ntpDueMono_ = 0;  // core::NO_DEADLINE: no hay red
  uint8_t ntpFailStreak_ = 0;

  // Backend (ADR 0006). Los buffers de la conexion son del heap y viven solo durante ella.
  core::SyncScheduler sync_;
  core::ServerUrl server_;
  bool provisioned_ = false;
  bool sessionActive_ = false;
  core::SessionPlan session_;
  uint32_t sessionStartMs_ = 0;
  uint32_t sessionMinHeap_ = 0;
  uint32_t lastSyncOkUtc_ = 0;      // ultimo POST /sync bueno (hora del pastillero)
  uint32_t lastSessionUtc_ = 0;     // ultima conexion (buena o no)
  core::SessionOutcome lastOutcome_ = core::SessionOutcome::Ok;
  bool hadSession_ = false;
  int lastHttp_ = 0;
  uint32_t lastSessionMs_ = 0;      // duracion de la ultima conexion (radio prendida)
  uint32_t lastMinHeap_ = 0;
  char lastNetError_[72] = {0};
  bool batteryLowSent_ = false;     // tambien en la memoria RTC (sobrevive a CONFIRMAR)
  bool unsyncedToSave_ = false;     // v = VERSION_UNSYNCED en RAM, falta /alarms.json
#ifdef TEST_HOOKS
  bool resendNext_ = false;
#endif

  // Pantalla y sueno
  bool windowSet_ = false;
  uint32_t windowUntilMs_ = 0;
  uint32_t messageUntilMs_ = 0;
  char message_[2][17] = {{0}, {0}};
  uint32_t lastRenderMs_ = 0;
  uint32_t lastPersistMs_ = 0;
  uint32_t lcdRetryAtMs_ = 0;
  uint32_t consoleActiveMs_ = 0;
  bool consoleEverActive_ = false;
  bool sleepEnabled_ = true;
  uint32_t sleepRetryAtMs_ = 0;   // 0: sin espera (wifi_fpm_do_sleep fallo hace poco)
  uint32_t lastBatteryMs_ = 0;
  // Ultimo tramo de light sleep (comando `wake`).
  uint32_t sleepCount_ = 0;
  uint32_t lastSleepPlannedMs_ = 0;
  uint32_t lastSleepRtcMs_ = 0;
  uint32_t lastSleepAwakeMs_ = 0;  // lo que avanzo millis en el ultimo tramo (frenado = durmio)
  bool lastSleepButton_ = false;
  // Tramos de >= SLEEP_CHECK_MIN_MS medidos por el RTC: cuantos se evaluaron y en cuantos millis
  // siguio corriendo (rc == 0 pero el chip se quedo en modem sleep: no durmio de verdad).
  uint32_t sleepCheckedCount_ = 0;
  uint32_t sleepFakeCount_ = 0;
  // Rotacion de la fila 1 del reposo: anclada a cuando se abrio la ventana ("Prox" primero).
  uint32_t idleRotStartMs_ = 0;
};

}  // namespace app
