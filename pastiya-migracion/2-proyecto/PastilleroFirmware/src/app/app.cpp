#include "app/app.h"

#include <Arduino.h>

#include <stdio.h>
#include <string.h>

#include "config.h"
#include "core/battery.h"
#include "core/days.h"
#include "core/display_text.h"
#include "core/elapsed.h"
#include "core/event_json.h"
#include "core/pill_label.h"
#include "core/schedule.h"
#include "core/sleep_plan.h"
#include "core/snapshot_codec.h"
#include "hal/board.h"
#include "hal/rtc_mem.h"
#include "hal/sleep.h"

namespace app {

namespace {

constexpr uint32_t RENDER_EVERY_MS = 200;
constexpr uint32_t MESSAGE_MS = 2500;
constexpr uint32_t WIFI_OK_MESSAGE_MS = 15000;  // "Wi-Fi conectado!" + el codigo para vincular
constexpr uint32_t NTP_AFTER_INTERRUPT_MS = 120000;  // NTP cortado por una alarma o el menu
constexpr uint32_t BIG_JUMP_S = 2u * 86400u;
constexpr uint64_t MIN_PLAUSIBLE_EPOCH_MS = 1704067200ull * 1000ull;  // 2024-01-01
constexpr uint32_t LCD_RETRY_MS = 10000;
constexpr uint32_t CONFIRM_MISSED_SLACK_MS = 5000;   // ver resumeAlarm
constexpr uint32_t DUE_IN_MENU_MAX_MS = 120000;      // toma vencida y alguien sigue en el menu: tope
constexpr uint32_t SLEEP_CHECK_MIN_MS = 2000;        // `wake`: tramos que sirven para ver si durmio

// Memoria de trabajo compartida: /alarms.json, /history.jsonl y la linea de local_change,
// nunca a la vez.
char scratch[core::ALARMS_FILE_MAX];
static_assert(sizeof(scratch) >= core::EVENT_LINE_MAX, "la linea de local_change tiene que entrar");
static_assert(sizeof(scratch) >= core::HISTORY_FILE_MAX, "el historial tiene que entrar");

#ifdef LOG_VERBOSE
constexpr bool VERBOSE = true;
#else
constexpr bool VERBOSE = false;
#endif

void printLocal(uint32_t utc) {
  const core::LocalDateTime t = core::toLocal(utc, cfg::TZ_OFFSET_MIN);
  Serial.printf("%04ld-%02u-%02u %02u:%02u:%02u %s", static_cast<long>(t.date.year), t.date.month, t.date.day,
                t.hour, t.minute, t.second, core::dayAbbr(t.weekday));
}

const char* modeName(core::DeviceMode m) {
  switch (m) {
    case core::DeviceMode::Idle: return "reposo";
    case core::DeviceMode::Ringing: return "sonando";
    case core::DeviceMode::Config: return "configuracion";
    case core::DeviceMode::Sleeping: return "durmiendo";
  }
  return "?";
}

const char* purposeName(core::SleepPurpose p) {
  switch (p) {
    case core::SleepPurpose::None: return "-";
    case core::SleepPurpose::Dose: return "toma";
    case core::SleepPurpose::Ntp: return "NTP/backend";
    case core::SleepPurpose::Segment: return "tramo de tope";
  }
  return "?";
}

uint32_t clampToTarget(uint64_t ms) { return ms >= core::NO_TARGET ? core::NO_TARGET - 1 : static_cast<uint32_t>(ms); }

}  // namespace

char* App::scratch_() { return scratch; }

uint32_t App::HalClock::nowUtc() const { return wall.nowUtc(::millis()); }
uint32_t App::HalClock::millis() const { return ::millis(); }

App::App()
    : queueStore_(QUEUE_PATH),
      clock_(wall_),
      ring_(lcd_, queue_, counters_.dropped, countersDirty_),
      chord_(core::ChordTiming{cfg::REPEAT_DELAY_MS, cfg::REPEAT_EVERY_MS, cfg::CHORD_HOLD_MS}) {}

uint32_t App::nowUtc() const { return wall_.nowUtc(millis()); }
uint64_t App::monoMs() const { return wall_.monotonicMs(millis()); }

// --- arranque ------------------------------------------------------------------------------

bool App::userCausedBoot() const {
  // Un reinicio que no fue CONFIRMAR en medio del sueno (watchdog, excepcion) vuelve a dormir
  // sin prender el LCD; todo lo demas (CONFIRMAR, encendido, un cuelgue sonando o en el menu)
  // lo esta mirando alguien.
  return wake_.cause != core::WakeCause::RebootWhileSleeping;
}

void App::logWake(bool decoded, const core::WakeState& rec) {
  // CONFIRMAR despierto da 6 (External System, medido el 28/10); dormido en light sleep se
  // espera lo mismo (el chip no se reinicia por el sueno: es el mismo pin RST).
  Serial.printf("[wake] reset: %s (rst_info.reason=%u) | memoria RTC: %s", hal::resetReasonName(),
                hal::resetReasonRaw(), decoded ? "valida" : "invalida");
  if (decoded) Serial.printf(", modo %s", modeName(rec.mode));
  Serial.println();
  if (decoded) {
    Serial.printf("[wake] rtc crudo: al guardar=%lu ahora=%lu cali=%lu", static_cast<unsigned long>(rec.rtcTicks),
                  static_cast<unsigned long>(bootRtcNow_), static_cast<unsigned long>(rec.cali));
    if (rec.mode == core::DeviceMode::Sleeping) {
      Serial.printf(" | tramo planificado %lu ms (%s)", static_cast<unsigned long>(rec.sleepMs), purposeName(rec.purpose));
    }
    if (wake_.errorUnknown) {
      Serial.printf(" | estimo %lu ms desde el guardado (error DESCONOCIDO)%s\n",
                    static_cast<unsigned long>(wake_.elapsedMs), wake_.rtcMeasured ? "" : ", contador RTC sin sentido");
    } else {
      Serial.printf(" | estimo %lu ms desde el guardado (error <= %lu ms)%s\n", static_cast<unsigned long>(wake_.elapsedMs),
                    static_cast<unsigned long>(wake_.errorMs), wake_.rtcMeasured ? "" : ", contador RTC sin sentido");
    }
  }
  Serial.printf("[wake] causa: %s\n", core::wakeCauseName(wake_.cause));
  if (decoded && rec.flashReboot) {
    Serial.println("[wake] vuelve del modo carga (`flash`): no se sabe cuanto estuvo ahi");
  }
  if (wake_.wantNtp) {
    Serial.println("[wake] la hora es una estimacion (un reset en RST pone el contador RTC en cero): NTP apenas se pueda");
  }
  if (wake_.clockDoubtful && (wake_.errorUnknown || wake_.errorMs > core::CLOCK_DOUBT_MS)) {
    Serial.println(wake_.errorUnknown ? "[wake] hora DUDOSA: error desconocido"
                                      : "[wake] hora DUDOSA: el error posible pasa de 60 s");
  }
}

void App::begin() {
  // Los pines de arranque como los vio el chip (antes de que initPins los toque): D3 y D4
  // tienen que leer ALTO y D8 bajo. Con los LEDs como carga (ADR 0004) NO esta medido.
  const hal::StrapLevels straps = hal::readStraps();
  hal::initPins();
  hal::startBuzzerWatchdog();
  Serial.begin(115200);
  Serial.println();

  // 1. Causa del arranque, antes que nada (el light sleep no reinicia: todo arranque es un
  //    reset, ADR 0005).
  uint8_t bytes[core::WAKE_STATE_BYTES];
  bootRecDecoded_ = hal::rtcRead(hal::RTC_BLOCK_WAKE, bytes, sizeof(bytes)) && core::decodeWakeState(bytes, bootRec_);
  // La hora recuperada corresponde a ESTE instante: el reloj se ancla a este millis(), no al de
  // restoreState (el arranque en el medio, LCD y LittleFS, se perderia en cada arranque).
  bootRtcNow_ = hal::rtcTicks();
  bootMillis_ = millis();
  wake_ = core::decideWake(bootRecDecoded_, bootRec_, hal::resetKind(), bootRtcNow_, hal::rtcCali());
  logWake(bootRecDecoded_, bootRec_);
  Serial.printf("[wake] pines de arranque: D3=%s D4=%s (tienen que ser ALTO) D8=%s (bajo)\n",
                straps.gpio0 ? "ALTO" : "bajo", straps.gpio2 ? "ALTO" : "bajo", straps.gpio15 ? "ALTO" : "bajo");

  // 2. Arranque completo.
  // Sin pantalla de "Arrancando...": con cada CONFIRMAR (que es un reinicio) aparecia y era un
  // pantallazo (28/10). La pantalla se prende al final del arranque, ya con lo que corresponde.
  const uint32_t chip = ESP.getChipId();
  net_.begin(cfg::AP_NAME);  // radio apagada desde ya
  Serial.printf("[main] Pastiya fw %s (light sleep, ADR 0005) | chip %06lX\n", FW_VERSION,
                static_cast<unsigned long>(chip));

  hal::storageBegin();
  bool provisioned = false;
  loadDeviceCode(chip, deviceCode_, provisioned);
  provisioned_ = provisioned;
  loadServerUrl(server_);
  ring_.setScheduler(&sync_);
  const bool countersOk = loadCounters(counters_);
  if (!countersOk && hal::storageReady()) {
    // /counters.json falta o esta roto: un `boot` repetido haria ids que chocan con eventos
    // que siguen en la cola (y se descartarian como AlreadyQueued). Base: el mayor de la cola.
    const uint32_t queued = maxBootInQueue();
    if (queued > counters_.boot) {
      Serial.printf("[fs] /counters.json no se pudo leer: boot sigue desde la cola (%lu)\n",
                    static_cast<unsigned long>(queued));
      counters_.boot = queued;
    }
  }
  counters_.boot += 1;  // una escritura chica por arranque completo (spec §8)
  countersDirty_ = true;
  saveCountersIfDirty(true);
  if (countersDirty_) {
    Serial.printf("[fs] ERROR: no se pudo guardar boot=%lu en /counters.json; si vuelve a fallar en otro "
                  "arranque, los ids de eventos se repiten\n",
                  static_cast<unsigned long>(counters_.boot));
  }
  mvPerCount_ = loadMvPerCount();
  Serial.printf("[main] codigo %s%s, boot %lu\n", deviceCode_, provisioned ? "" : " (del chip id: sin provisioning)",
                static_cast<unsigned long>(counters_.boot));
  if (provisioned_ && !server_.valid()) Serial.println("[net] provisionado pero sin servidor: `server http://host:puerto`");

  // Una sola vez, en el arranque (CLAUDE.md: sin new despues).
  ids_ = new core::EventIdSequence(deviceCode_, counters_.boot);
  queue_ = new core::EventQueue(queueStore_, deviceCode_);
  machine_ = new core::AlarmMachine(clock_, *ids_, ring_);
  ring_.setClock(&clock_);

  loadAlarms(alarms_);
  alarms_.sortByTime();
  loadHistory(history_, scratch, sizeof(scratch));
  Serial.printf("[main] %u alarma(s), v=%ld, %u toma(s) en el historial\n", alarms_.count,
                static_cast<long>(alarms_.version), history_.count());

  restoreState(bootRec_);
  resetButtons();
  readBattery();
  {
    // Lo que quedo en la cola de un arranque anterior sale en la proxima conexion.
    const core::QueueStats st = queue_->stats();
    ring_.setQueued(st.valid);
    if (st.valid > 0) sync_.requestEvents();
  }

  // 3. Lo que corresponde segun la causa.
  resumeAlarm(wake_.cause == core::WakeCause::ConfirmWhileRinging);
  // CONFIRMAR en reposo o dormido (ni sonando ni en el menu): `button_press` y sync "button".
  // Es lo que cierra la vinculacion pendiente desde el bot (spec §9, ADR 0006). No cuentan el
  // reset que saca del modo carga (`flash`) ni el que corta un portal abierto. El reset del USB
  // (RST de la placa, DTR/RTS del monitor) llega igual que CONFIRMAR y SI cuenta: no se distingue.
  const bool notAPress = bootRecDecoded_ && (bootRec_.flashReboot || bootRec_.portalRunning);
  if (!notAPress && (wake_.cause == core::WakeCause::ConfirmWhileSleeping ||
                     (wake_.cause == core::WakeCause::AwakeReset && hal::resetKind() == core::ResetKind::External))) {
    enqueueButtonPress();
  } else if (notAPress && netConfigured()) {
    Serial.println(F("[net] reset al salir del modo carga o del portal: no es un button_press"));
  }
  switch (wake_.cause) {
    case core::WakeCause::ConfirmInConfig:
      applyDraftFromRtc();
      break;
    case core::WakeCause::ConfigInterrupted:
      clearDraft();
      busy_.close(wall_.valid() ? nowUtc() : 0);  // el tramo del menu quedaba abierto
      showMessage("No guardado", "(se reinicio)", MESSAGE_MS);
      break;
    default:
      break;
  }
  if (localChangePending_ && wall_.valid()) {
    // Un arranque anterior guardo /alarms.json pero el reset cayo antes de encolar.
    Serial.println("[cola] local_change pendiente de un arranque anterior: lo encolo");
    enqueueLocalChange();
  }
  if (ntpDueMono_ == core::NO_DEADLINE) Serial.println("[ntp] sin red guardada: Wi-Fi desde el menu o `wifi portal`");
  // Provisionado y sin nada agendado (recien provisionado, o recien configurado el servidor):
  // el primer sync trae el set del servidor (ADR 0006).
  if (netConfigured() && sync_.dueInMs(monoMs()) == core::NO_TARGET && !sync_.syncPending()) {
    sync_.requestSync(core::SyncReason::Boot);
  }
  if (userCausedBoot()) touchWindow();
  persistState();
  if (mode_ == Mode::Idle) renderIdle();
  Serial.printf("[main] listo (heap libre %lu). `help` lista los comandos\n",
                static_cast<unsigned long>(ESP.getFreeHeap()));
}

void App::restoreState(const core::WakeState& rec) {
  if (wake_.cause == core::WakeCause::ColdBoot) {
    bootEventPending_ = true;
    Serial.println("[reloj] arranque en frio: sin hora hasta NTP o ajuste manual");
    scheduleNtp(0);
    return;
  }
  cursorUtc_ = rec.cursorUtc;
  cursorId_ = rec.cursorId;
  busy_.fromUtc = rec.busyFromUtc;
  busy_.toUtc = rec.busyToUtc;
  bootEventPending_ = rec.bootEventPending;
  localChangePending_ = rec.localChangePending;
  batteryLowSent_ = rec.batteryLowSent;
  ntpFailStreak_ = rec.ntpFailStreak;
  lastNtpUtc_ = rec.lastNtpUtc;
  clockDoubtful_ = wake_.clockDoubtful;
  {
    core::SyncPersist p;
    p.dueInMs = core::subtractMs(rec.netDueInMs, wake_.elapsedMs);
    p.flags = rec.netFlags;
    sync_.restore(p, monoMs());
    hal::WifiHint hint;
    memcpy(hint.bssid, rec.apBssid, sizeof(hint.bssid));
    hint.channel = rec.apChannel;
    hint.ssidHash = rec.apSsidHash;
    net_.setHint(hint);
  }
  if (wake_.clockValid && wake_.epochMs >= MIN_PLAUSIBLE_EPOCH_MS) {
    wall_.set(wake_.epochMs, bootMillis_);
    Serial.print("[reloj] hora recuperada: ");
    printLocal(nowUtc());
    if (wake_.errorUnknown) {
      Serial.print(" (estimada, error desconocido)");
    } else if (wake_.errorMs > core::AWAKE_PERSIST_MS) {
      Serial.printf(" (estimada, error <= %lu s)", static_cast<unsigned long>((wake_.errorMs + 999u) / 1000u));
    }
    Serial.println(clockDoubtful_ ? " (DUDOSA)" : "");
    if (wake_.wantNtp) lastNtpUtc_ = 0;  // la medicion de deriva hasta el proximo NTP ya no vale
  } else {
    Serial.println("[reloj] sin hora valida en la memoria RTC");
  }
  const uint32_t remaining = core::subtractMs(rec.ntpInMs, wake_.elapsedMs);
  if (remaining == core::NO_TARGET || ((clockDoubtful_ || wake_.wantNtp) && net_.hasCredentials())) {
    scheduleNtp(0);
  } else {
    ntpDueMono_ = net_.hasCredentials() ? monoMs() + remaining : core::NO_DEADLINE;
  }
}

core::WakeState App::makeState() {
  const uint32_t m = millis();
  wall_.rebase(m);
  core::WakeState s;
  switch (mode_) {
    case Mode::Idle: s.mode = core::DeviceMode::Idle; break;
    case Mode::Ringing: s.mode = core::DeviceMode::Ringing; break;
    case Mode::Config: s.mode = core::DeviceMode::Config; break;
  }
  s.clockValid = wall_.valid();
  s.clockDoubtful = clockDoubtful_;
  s.bootEventPending = bootEventPending_;
  s.localChangePending = localChangePending_;
  s.batteryLowSent = batteryLowSent_;
  s.portalRunning = net_.portalRunning();
  s.ntpFailStreak = ntpFailStreak_;
  s.epochMs = wall_.nowMs(m);
  s.cali = hal::rtcCali();
  s.rtcTicks = hal::rtcTicks();
  s.monoMs = static_cast<uint32_t>(wall_.monotonicMs(m));
  s.cursorUtc = cursorUtc_;
  s.cursorId = cursorId_;
  const uint64_t mono = wall_.monotonicMs(m);
  s.ntpInMs = ntpDueMono_ == core::NO_DEADLINE ? core::NO_TARGET
                                                : clampToTarget(ntpDueMono_ > mono ? ntpDueMono_ - mono : 0);
  s.busyFromUtc = busy_.fromUtc;
  s.busyToUtc = busy_.toUtc;
  s.lastNtpUtc = lastNtpUtc_;
  const core::SyncPersist net = sync_.save(mono);
  s.netFlags = net.flags;
  s.netDueInMs = net.dueInMs;
  const hal::WifiHint& hint = net_.hint();
  memcpy(s.apBssid, hint.bssid, sizeof(s.apBssid));
  s.apChannel = hint.valid() ? hint.channel : 0;
  s.apSsidHash = hint.ssidHash;
  return s;
}

void App::persistState() {
  const core::WakeState s = makeState();
  uint8_t bytes[core::WAKE_STATE_BYTES];
  core::encodeWakeState(s, bytes);
  hal::rtcWrite(hal::RTC_BLOCK_WAKE, bytes, sizeof(bytes));
}

void App::setClock(uint64_t epochMs, const char* source) {
  const bool wasValid = wall_.valid();
  const int64_t before = static_cast<int64_t>(wall_.nowMs(millis()));
  wall_.set(epochMs, millis());
  clockDoubtful_ = false;
  Serial.printf("[reloj] hora por %s: ", source);
  printLocal(nowUtc());
  const int64_t corrMs = static_cast<int64_t>(epochMs) - before;
  if (wasValid) Serial.printf(" (corrige %ld ms)", static_cast<long>(corrMs));
  Serial.println();
  const bool isNtp = strcmp(source, "NTP") == 0;
  if (isNtp && wasValid && lastNtpUtc_ != 0 && nowUtc() > lastNtpUtc_ + 600u) {
    // Deriva del oscilador RC del RTC (sin DS3231): NO medida. Con esto se mide en uso real.
    const uint32_t spanS = nowUtc() - lastNtpUtc_;
    const double ppm = static_cast<double>(corrMs) * 1000.0 / static_cast<double>(spanS);
    Serial.printf("[ntp] deriva: %ld ms en %lu s desde el NTP anterior (~%.0f ppm; + = el reloj atrasaba)\n",
                  static_cast<long>(corrMs), static_cast<unsigned long>(spanS), ppm);
  }
  lastNtpUtc_ = isNtp ? nowUtc() : 0;  // un ajuste a mano en el medio arruina la medicion
  if (!wasValid) onClockBecameValid();
  persistState();
}

void App::onClockBecameValid() {
  cursorUtc_ = nowUtc();  // lo anterior no se conocia: no suena nada del pasado
  cursorId_ = 0;
  if (bootEventPending_) {
    char id[core::EVENT_ID_MAX];
    char line[core::EVENT_LINE_SMALL];
    if (ids_->next(id, sizeof(id))) {
      const size_t len = core::writeBootEvent(id, nowUtc(), FW_VERSION, counters_.dropped, line, sizeof(line));
      if (len > 0 && enqueueLine(line, len)) {
        counters_.dropped = 0;
        countersDirty_ = true;
      }
    }
    bootEventPending_ = false;
    sync_.requestSync(core::SyncReason::Boot);  // arranque en frio: sync en cuanto haya red
  }
  if (localChangePending_) enqueueLocalChange();
}

// --- loop ----------------------------------------------------------------------------------

void App::noteConsoleActivity() {
  consoleActiveMs_ = millis();
  consoleEverActive_ = true;
}

void App::updateButtons() {
  const uint32_t now = millis();
  const uint8_t pins[2] = {pin::BTN_DAY, pin::BTN_HOUR};
  core::ButtonTracker* trackers[2] = {&day_, &hour_};
  for (uint8_t i = 0; i < 2; i += 1) {
    const bool raw = hal::buttonRaw(pins[i]);
    trackers[i]->update(raw, now, cfg::DEBOUNCE_MS);
    if (!raw) {
      stuckSinceMs_[i] = 0;
    } else if (stuckSinceMs_[i] == 0) {
      stuckSinceMs_[i] = now == 0 ? 1 : now;
    }
    if (trackers[i]->pressedEdge() && mode_ == Mode::Idle) touchWindow();
  }
}

void App::loop() {
  hal::buzzerSafetyTick();
  updateButtons();
  pollNet();
  pollSync();
  switch (mode_) {
    case Mode::Idle:
      loopIdle();
      break;
    case Mode::Ringing:
      loopRinging();
      break;
    case Mode::Config:
      loopConfig();
      break;
  }
  const uint32_t now = millis();
  if (core::elapsedMs(now, lastPersistMs_) >= 1000) {
    lastPersistMs_ = now;
    persistState();         // memoria RTC: sin desgaste, cada segundo
    saveCountersIfDirty();  // con espera tras una falla
  }
  updateLcdPower();
  if (mode_ == Mode::Idle) maybeSleep();
}

void App::loopIdle() {
  const uint32_t now = millis();
  // Primero las tomas: nada (ni el menu) las posterga.
  if (wall_.valid()) {
    checkAlarms();
    if (mode_ != Mode::Idle) return;
  }
  // DIA+HORA 3 s: una pulsacion nueva de los dos. Si quedaron apretados (trabados, o desde el
  // menu o una alarma) no vuelve a entrar hasta soltarlos.
  if (day_.down() && hour_.down() && !day_.consumed() && !hour_.consumed() &&
      day_.heldMs(now) >= cfg::CONFIG_HOLD_MS && hour_.heldMs(now) >= cfg::CONFIG_HOLD_MS && !net_.portalRunning()) {
    day_.consume();
    hour_.consume();
    enterConfig();
    return;
  }
  // NTP: con light sleep la radio esta siempre disponible (forced modem sleep entre usos).
  // Con una conexion al backend en curso, el NTP espera a que termine (la radio es una sola).
  if (ntpDueMono_ != core::NO_DEADLINE && monoMs() >= ntpDueMono_ && !net_.ntpRunning() && !net_.portalRunning() &&
      !sessionActive_) {
    if (!net_.startNtp()) scheduleNtp(cfg::NTP_RETRY_NO_TIME_S * 1000ull);
  }
  // Pilas: al despertar de cada tramo (sleepSegment) y, despierto mucho rato (consola, d1mini_dev),
  // cada minuto (spec §11). Siempre con la radio apagada: prendida, la tension cae y el
  // porcentaje saldria de menos.
  if (now - lastBatteryMs_ >= cfg::BATTERY_READ_EVERY_MS && !net_.ntpRunning() && !net_.portalRunning() &&
      !sessionActive_) {
    readBattery();
  }
  if (lcd_.powered() && now - lastRenderMs_ >= RENDER_EVERY_MS) {
    lastRenderMs_ = now;
    renderIdle();
  }
}

void App::pollNet() {
  if (net_.ntpRunning()) {
    uint64_t epochMs = 0;
    const hal::NtpState st = net_.pollNtp(epochMs);
    if (st == hal::NtpState::Done) {
      correctClock(epochMs, "NTP");
      ntpFailStreak_ = 0;
      scheduleNtp(cfg::NTP_INTERVAL_S * 1000ull);
      sync_.onClockFixed(monoMs());  // un 401 por la hora se reintenta ya
    } else if (st == hal::NtpState::Failed) {
      if (wall_.valid()) {
        scheduleNtp(cfg::NTP_INTERVAL_S * 1000ull);
      } else {
        // Sin hora: 30 min, 1 h, 2 h, 4 h... hasta 6 h (la radio prende 15 s en cada intento).
        uint64_t s = cfg::NTP_RETRY_NO_TIME_S;
        for (uint8_t i = 0; i < ntpFailStreak_ && s < cfg::NTP_INTERVAL_S; i += 1) s *= 2;
        if (s > cfg::NTP_INTERVAL_S) s = cfg::NTP_INTERVAL_S;
        if (ntpFailStreak_ < 16) ntpFailStreak_ += 1;
        scheduleNtp(s * 1000ull);
      }
    }
  }
  if (net_.portalRunning()) {
    const hal::PortalState st = net_.pollPortal();
    if (st == hal::PortalState::Saved || st == hal::PortalState::Ended) {
      bool joining = false;
      if (st == hal::PortalState::Saved && portalFromMenu_ && mode_ == Mode::Config) {
        // Desde el menu: se prueba la red guardada y la pantalla dice como salio (28/10: la
        // tablet perdia la red al guardar y no se sabia si habia andado).
        char ssid[core::WifiList::SSID_CAP] = {0};
        net_.savedSsid(ssid, sizeof(ssid));
        joining = net_.startJoin(nullptr, nullptr);
        if (joining) menu_.portalSaved(ssid);
      }
      if (st == hal::PortalState::Saved) {
        if (!joining) showMessage("Wi-Fi guardado", "Buscando la hora", MESSAGE_MS);
        scheduleNtp(0);  // al guardar, NTP
        if (netConfigured()) sync_.forceNow(monoMs());  // red nueva: sin esperar el reintento
      } else {
        showMessage("Sin cambios", "en el Wi-Fi", MESSAGE_MS);
      }
      if (portalFromMenu_) {
        if (!joining) menu_.portalDone();
        portalFromMenu_ = false;
        configInputMs_ = millis();
      }
      touchWindow();
    }
  }
  if (net_.scanRunning()) {
    core::WifiList list;
    const hal::ScanState st = net_.pollScan(list);
    if (st == hal::ScanState::Done || st == hal::ScanState::Failed) {
      menu_.wifiScanDone(list);
      configInputMs_ = millis();
      if (mode_ == Mode::Config) {
        syncDraft();
        renderConfig();
      }
    }
  }
  if (net_.joinRunning()) {
    core::WifiJoinResult r = core::WifiJoinResult::Failed;
    if (net_.pollJoin(r)) onWifiJoinDone(r);
  }
}

void App::onWifiJoinDone(core::WifiJoinResult r) {
  if (r == core::WifiJoinResult::Ok) {
    scheduleNtp(0);  // red nueva: hora y sync apenas se salga del menu
    if (netConfigured()) sync_.forceNow(monoMs());
  }
  if (mode_ != Mode::Config) return;
  menu_.wifiJoinDone(r);
  configInputMs_ = millis();
  if (r == core::WifiJoinResult::Ok && !menuHasChanges()) {
    // Listo: fuera del menu (28/10: quedaba "planchado" en "Conectado!") y con el codigo a la
    // vista, que es lo siguiente que hace el usuario (mandarlo al bot de Telegram).
    exitConfig(false);
    char row1[core::ROW_CAP];
    snprintf(row1, sizeof(row1), "Codigo %s", provisioned_ ? deviceCode_ : "");
    showMessage("Wi-Fi conectado!", provisioned_ ? row1 : "", WIFI_OK_MESSAGE_MS);
    return;
  }
  syncDraft();  // la copia tambien queda sin la clave (si se borro)
  renderConfig();
}

void App::scheduleNtp(uint64_t afterMs) {
  ntpDueMono_ = net_.hasCredentials() ? monoMs() + afterMs : core::NO_DEADLINE;
}

void App::correctClock(uint64_t epochMs, const char* source) {
  const bool wasValid = wall_.valid();
  const uint32_t before = nowUtc();
  setClock(epochMs, source);
  const uint32_t after = nowUtc();
  // El reloj interno atrasaba: las tomas que caen en el salto suenan igual (no perder
  // tomas), si el salto es chico. Con uno grande sonaria una dosis vieja: solo la gracia.
  if (wasValid && after > before + cfg::LATE_RING_GRACE_S) {
    if (after - before <= cfg::NTP_JUMP_LATE_MAX_S) {
      busy_.open(before);
      busy_.close(after);
    } else {
      Serial.printf("[reloj] el reloj adelanto %lu s: solo suena lo vencido hace <= %lu s\n",
                    static_cast<unsigned long>(after - before), static_cast<unsigned long>(cfg::LATE_RING_GRACE_S));
    }
  }
}

// --- alarmas -------------------------------------------------------------------------------

const char* App::labelOf(uint16_t alarmId) const {
  const int idx = alarms_.find(alarmId);
  return idx >= 0 ? alarms_.alarms[idx].label : "";
}

void App::checkAlarms() {
  const uint32_t now = nowUtc();
  core::AlarmCursor cur;
  cur.atUtc = cursorUtc_;
  cur.id = cursorId_;
  for (uint8_t guard = 0; guard < 64; guard += 1) {
    const uint32_t before = cur.atUtc;
    const core::DueStep step = core::nextDueStep(alarms_.alarms, alarms_.count, now, cfg::TZ_OFFSET_MIN,
                                                 cfg::LATE_RING_GRACE_S, BIG_JUMP_S, cur, busy_);
    if (step.action == core::DueAction::None && before > now && cur.atUtc == now) {
      Serial.println("[alarma] el reloj volvio para atras: las tomas suenan a su hora real");
    }
    cursorUtc_ = cur.atUtc;
    cursorId_ = cur.id;
    if (step.action == core::DueAction::None) break;
    if (step.action == core::DueAction::Ring) {
      saveHistoryIfDirty();
      startRing(step.occ, false);
      return;
    }
    Serial.printf("[alarma] toma %u salteada: vencio hace %lu s\n", step.occ.alarmId,
                  static_cast<unsigned long>(now - step.occ.atUtc));
    recordHistory(step.occ.atUtc, step.occ.alarmId, labelOf(step.occ.alarmId), 0, false);
  }
  saveHistoryIfDirty();  // una sola escritura aunque se hayan salteado varias
}

bool App::doseDue() const {
  if (!wall_.valid()) return false;
  const core::NextOccurrence occ =
      core::nextOccurrenceAfter(alarms_.alarms, alarms_.count, cursorUtc_, cursorId_, cfg::TZ_OFFSET_MIN);
  return occ.found && occ.atUtc <= nowUtc();
}

void App::resetButtons() {
  // Lo que este apretado ahora no cuenta hasta soltarlo (ButtonTracker::reset lo consume).
  const uint32_t now = millis();
  const bool d = hal::buttonRaw(pin::BTN_DAY);
  const bool h = hal::buttonRaw(pin::BTN_HOUR);
  day_.reset(d, now);
  hour_.reset(h, now);
  chord_.reset(d, h);
}

void App::showPortal() {
  // Sin como cortarlo: la configuracion es secreta (esta en el manual de usuario).
  char row0[core::ROW_CAP];
  snprintf(row0, sizeof(row0), "Red: %.11s", net_.apName());  // 5 + 11 = 16 columnas
  lcd_.show(row0, "Conecta el celu");
}

uint32_t App::maxBootInQueue() {
  struct Finder final : core::LineVisitor {
    const char* code = nullptr;
    uint32_t maxBoot = 0;
    bool visit(size_t, const char* line, size_t len, bool) override {
      static const char KEY[] = "\"id\":\"";
      const size_t k = sizeof(KEY) - 1;
      const size_t lim = len < 80 ? len : 80;  // el id va al principio de la linea
      for (size_t i = 0; i + k <= lim; i += 1) {
        if (memcmp(line + i, KEY, k) != 0) continue;
        const char* s = line + i + k;
        size_t n = 0;
        while (i + k + n < lim && s[n] != '"') n += 1;
        core::EventRef ref;
        if (core::parseEventId(s, n, code, ref) && ref.boot > maxBoot) maxBoot = ref.boot;
        break;
      }
      return true;
    }
  } finder;
  finder.code = deviceCode_;
  queueStore_.forEachLine(finder);
  return finder.maxBoot;
}

void App::startRing(const core::NextOccurrence& occ, bool test) {
  if (net_.ntpRunning()) {
    net_.abortNtp();  // nunca con la radio prendida mientras suena
    scheduleNtp(NTP_AFTER_INTERRUPT_MS);
  }
  if (net_.portalRunning()) net_.stopPortal();
  net_.abortWifiOps();  // ni buscando redes ni probando una
  abortSession("suena una toma");  // tampoco una conexion al backend
  messageUntilMs_ = 0;
  mode_ = Mode::Ringing;
  testRing_ = test;
  busy_.open(nowUtc());  // extiende el tramo: lo que venia de antes sigue pendiente
  ringScheduledUtc_ = occ.atUtc;
  ringAlarmId_ = occ.alarmId;
  snprintf(ringLabel_, sizeof(ringLabel_), "%s", test ? "" : labelOf(occ.alarmId));
  missedRecorded_ = false;
  ring_.setAlarmText(occ.atUtc, ringLabel_, test);
  ring_.setMissed(false);
  lcd_.powerOn();
  lcd_.cursor(-1);
  Serial.printf("[alarma] %s alarma %u (%s)\n", test ? "PRUEBA de" : "arranca", occ.alarmId, ringLabel_);
  machine_->start(occ);
  persistState();  // ya: un CONFIRMAR en el primer segundo tiene que ver "sonando"
}

// La alarma que estaba en curso al reiniciarse (spec §6 paso 1): la memoria RTC manda. Con
// `confirm` (CONFIRMAR sonando, ADR 0004) se confirma enseguida.
void App::resumeAlarm(bool confirm) {
  uint8_t area[core::SNAPSHOT_AREA_BYTES];
  core::AlarmSnapshot snap;
  core::SnapshotCursor snapCursor;
  if (!hal::rtcRead(hal::RTC_BLOCK_SNAPSHOT, area, sizeof(area)) || !core::decodeSnapshotArea(area, snap, snapCursor)) {
    if (confirm) Serial.println("[alarma] CONFIRMAR sonando pero no hay alarma en la memoria RTC");
    return;
  }
  ring_.setSnapshotCursor(snapCursor);
  if (!snap.inProgress) return;
  if (!wall_.valid()) {
    Serial.println("[alarma] habia una alarma en curso pero no hay hora: se descarta");
    snap.inProgress = false;
    ring_.persist(snap);
    return;
  }
  Serial.printf("[alarma] habia una alarma en curso (%u): %s\n", snap.localId,
                confirm ? "CONFIRMAR = toma confirmada" : "la retomo");
  testRing_ = snap.localId == 0;
  ringScheduledUtc_ = snap.scheduledAtUtc;
  ringAlarmId_ = snap.localId;
  snprintf(ringLabel_, sizeof(ringLabel_), "%s", testRing_ ? "" : labelOf(snap.localId));
  ring_.setAlarmText(snap.scheduledAtUtc, ringLabel_, testRing_);
  ring_.setMissed(snap.missedSent);
  missedRecorded_ = snap.missedSent;
  mode_ = Mode::Ringing;
  busy_.open(snap.startedAtUtc);
  if (snap.scheduledAtUtc > cursorUtc_ && snap.localId != 0) {
    cursorUtc_ = snap.scheduledAtUtc;
    cursorId_ = snap.localId;
  }
  lcd_.powerOn();
  // Confirmando: el `missed` sale solo si ya habia pasado su hora antes del reset (el
  // arranque tarda ~1-2 s: una toma confirmada a los 179 s no es `missed`).
  machine_->resume(snap, confirm ? CONFIRM_MISSED_SLACK_MS : 0);
  if (confirm) machine_->confirmNow();
  const core::AlarmSnapshot& now = machine_->snapshot();
  if (!testRing_ && now.confirmed) {
    recordHistory(now.scheduledAtUtc, now.localId, ringLabel_, now.confirmedAtUtc, true);
    // spec §7: confirmada -> `confirmed` y sync "button" (sale al terminar los 5 s de "Tomada").
    if (confirm) sync_.requestSync(core::SyncReason::Button);
  }
  ring_.tick();
  if (!machine_->active() && !ring_.confirmedShowing()) finishRing();
}

void App::loopRinging() {
  // Mientras suena: no se duerme, no se entra al menu, DIA y HORA no hacen nada. CONFIRMAR es
  // un reset: la confirmacion llega en el proximo arranque (resumeAlarm).
  machine_->tick(false);
  const bool missed = machine_->snapshot().missedSent;
  ring_.setMissed(missed);
  if (missed && !missedRecorded_) {
    missedRecorded_ = true;
    if (!testRing_) recordHistory(ringScheduledUtc_, ringAlarmId_, ringLabel_, 0, true);  // NO TOMADA
  }
  ring_.tick();
  if (!machine_->active() && !ring_.confirmedShowing()) finishRing();
}

void App::finishRing() {
  ring_.stopAll();
  mode_ = Mode::Idle;
  busy_.close(nowUtc());
  testRing_ = false;
  resetButtons();  // DIA/HORA apretados mientras sonaba no hacen nada (ni abren el menu)
  lcd_.invalidate();
  lcd_.backlight(true);
  touchWindow();
  renderIdle();
  persistState();
}

void App::recordHistory(uint32_t scheduledUtc, uint16_t alarmId, const char* label, uint32_t takenUtc, bool saveNow) {
  if (alarmId == 0 || scheduledUtc == 0) return;
  core::HistoryEntry e;
  e.scheduledUtc = scheduledUtc;
  e.takenUtc = takenUtc;
  e.alarmId = alarmId;
  snprintf(e.label, sizeof(e.label), "%s", label != nullptr ? label : "");
  if (!history_.record(e)) return;
  historyDirty_ = true;
  if (saveNow) saveHistoryIfDirty();
}

void App::saveHistoryIfDirty() {
  if (!historyDirty_) return;
  historyDirty_ = false;  // una falla no se reintenta en bucle: queda en RAM hasta el proximo cambio
  hal::buzzer(false);     // como en RingPort::enqueue: nada de flash con el buzzer en alto
  if (!saveHistory(history_, scratch, sizeof(scratch))) Serial.println("[fs] ERROR al escribir /history.jsonl");
}

// --- configuracion -------------------------------------------------------------------------

void App::enterConfig() {
  if (net_.ntpRunning()) {
    net_.abortNtp();
    scheduleNtp(NTP_AFTER_INTERRUPT_MS);
  }
  abortSession("menu");
  mode_ = Mode::Config;
  configEnteredUtc_ = wall_.valid() ? nowUtc() : 0;
  busy_.open(configEnteredUtc_);
  const uint32_t now = millis();
  resetButtons();  // lo que esta apretado ahora (DIA+HORA) no cuenta hasta soltarlo
  menu_.begin(alarms_, configEnteredUtc_, cfg::TZ_OFFSET_MIN, counters_.nextProvisionalId, cfg::UI_MAX_ALARMS);
  // "Mi codigo": el mismo criterio que "Wi-Fi conectado!" (sin provisioning no hay codigo del bot).
  menu_.setDeviceCode(provisioned_ ? deviceCode_ : "");
  lastTimeSeq_ = menu_.timeStagedSeq();
  configInputMs_ = now;
  portalFromMenu_ = false;
  dueNoticeShown_ = false;
  dueSinceMs_ = 0;
  stuckLogged_ = false;
  draftOverflowShown_ = false;
  messageUntilMs_ = 0;
  lcd_.powerOn();
  lcd_.backlight(true);
  hal::buzzer(true);  // bip corto de aviso: 40 ms (< 50 ms, CLAUDE.md)
  delay(40);
  hal::buzzer(false);
  Serial.println("[menu] modo configuracion (DIA-, HORA+, DIA+HORA = siguiente, CONFIRMAR = guardar)");
  syncDraft();      // borrador vacio en la memoria RTC
  persistState();   // modo configuracion ya: CONFIRMAR guarda
  // Sin aviso de teclas en pantalla (la configuracion esta en el manual): solo el log de arriba.
  renderConfig();
}

void App::handleMenu(core::MenuInput in) {
  if (mode_ != Mode::Config) return;
  const uint32_t now = millis();
  configInputMs_ = now;
  if (messageActive(now)) {
    messageUntilMs_ = 0;  // cualquier tecla cierra el aviso
    return;
  }
  const core::MenuResult r = menu_.input(in);
  if (menu_.timeStagedSeq() != lastTimeSeq_) {
    lastTimeSeq_ = menu_.timeStagedSeq();
    timeStagedMono_ = monoMs();
  }
  switch (r) {
    case core::MenuResult::ExitSave:
      exitConfig(true);
      return;
    case core::MenuResult::ExitDiscard:
      exitConfig(false);
      showMessage(menu_.dirty() ? "No guardado" : "Sin cambios", "", MESSAGE_MS);
      return;
    case core::MenuResult::StartPortal:
      if (doseDue()) {  // la toma primero: loopConfig sale del menu o avisa
        menu_.portalDone();
        break;
      }
      portalFromMenu_ = true;
      abortSession("portal");
      if (!net_.startPortal()) {
        portalFromMenu_ = false;
        menu_.portalDone();
        showMessage("Proba de nuevo", "", MESSAGE_MS);
      }
      break;
    case core::MenuResult::StopPortal:
      net_.stopPortal();
      menu_.portalDone();  // vuelve al submenu Wi-Fi ("> Volver")
      portalFromMenu_ = false;
      break;
    case core::MenuResult::StartScan:
      if (doseDue()) {
        menu_.wifiAbort();
        break;
      }
      abortSession("wifi");
      if (!net_.startScan()) menu_.wifiScanDone(core::WifiList());
      break;
    case core::MenuResult::ConnectWifi:
      if (doseDue()) {
        menu_.wifiAbort();
        break;
      }
      abortSession("wifi");
      if (!net_.startJoin(menu_.wifiSsid(), menu_.wifiPass())) menu_.wifiJoinDone(core::WifiJoinResult::Failed);
      break;
    case core::MenuResult::None:
      break;
  }
  if (mode_ == Mode::Config) syncDraft();
}

bool App::menuHasChanges() const {
  // menu_.dirty() solo cuenta lo confirmado; la copia con SaveExit (syncDraft) tambien cuenta
  // lo que se esta editando: es lo que guardaria CONFIRMAR.
  return menu_.dirty() || menuScratch_.dirty();
}

// Lo que guardaria CONFIRMAR, guardado despierto (sin reset): la copia de syncDraft.
void App::saveScratchAndExit() {
  const bool timeWasStaged = menu_.timeDirty();
  menu_ = menuScratch_;
  if (!timeWasStaged && menu_.timeDirty()) timeStagedMono_ = monoMs();  // fijada recien ahora
  exitConfig(true);
}

void App::loopConfig() {
  const uint32_t now = millis();
  menu_.setNow(wall_.valid() ? nowUtc() : 0);
  menu_.setUiMs(now);
  // Vencio una toma estando en el menu: el portal (hasta 300 s) se corta; sin cambios
  // pendientes se sale para que suene ya. Con cambios, suena al salir (CONFIRMAR o 60 s sin
  // tocar): se avisa una vez. Si alguien sigue tocando, a los 2 min se guarda y se sale.
  if (doseDue()) {
    if (net_.portalRunning()) {
      net_.stopPortal();
      menu_.portalDone();
      portalFromMenu_ = false;
      Serial.println("[menu] vencio una toma: corto el portal");
    }
    if (net_.joinRunning() || menu_.wifiBusy()) {
      net_.abortWifiOps();
      menu_.wifiAbort();  // al menu principal, sin un "no se pudo" que no es cierto
      menuScratch_.wipeWifiPass();
      Serial.println("[menu] vencio una toma: corto la busqueda o la prueba de Wi-Fi");
    }
    if (!menuHasChanges()) {
      Serial.println("[menu] vencio una toma: salgo del menu (no habia cambios)");
      exitConfig(false);
      return;
    }
    if (!dueNoticeShown_) {
      dueNoticeShown_ = true;
      dueSinceMs_ = now;
      Serial.println("[menu] vencio una toma: suena al salir (CONFIRMAR guarda y sale)");
      showMessage("Hay una toma!", "Suena al salir", MESSAGE_MS * 2);
    } else if (core::elapsedMs(now, dueSinceMs_) >= DUE_IN_MENU_MAX_MS) {
      Serial.println("[menu] toma vencida hace 2 min y siguen en el menu: guardo lo editado y salgo para que suene");
      saveScratchAndExit();
      return;
    }
  }
  // Un boton trabado (> 30 s abajo) no cuenta como uso: la autorrepeticion no renueva los 60 s
  // sin tocar (si no, el equipo quedaria en el menu para siempre y la toma no sonaria).
  bool stuck = false;
  for (uint8_t i = 0; i < 2; i += 1) {
    if (stuckSinceMs_[i] != 0 && now - stuckSinceMs_[i] >= cfg::STUCK_BUTTON_MS) stuck = true;
  }
  if (stuck && !stuckLogged_) {
    stuckLogged_ = true;
    Serial.println("[menu] boton trabado: lo ignoro (los 60 s sin tocar siguen corriendo)");
  } else if (!stuck) {
    stuckLogged_ = false;
  }
  bool changed = false;
  core::ChordEvent ev = chord_.update(day_.down(), hour_.down(), now);
  if (stuck) ev = core::ChordEvent::None;
  switch (ev) {
    case core::ChordEvent::Prev:
      handleMenu(core::MenuInput::Prev);
      changed = true;
      break;
    case core::ChordEvent::Next:
      handleMenu(core::MenuInput::Next);
      changed = true;
      break;
    case core::ChordEvent::Select:
      handleMenu(core::MenuInput::Select);
      changed = true;
      break;
    case core::ChordEvent::Hold:
      handleMenu(core::MenuInput::Finish);
      changed = true;
      break;
    case core::ChordEvent::None:
      break;
  }
  if (mode_ != Mode::Config) return;

  // elapsedMs: handleMenu anota millis() fresco, que puede ser unos ms POSTERIOR a `now` (tomado
  // al principio de la vuelta). Sin signo esa resta "negativa" da ~4e9 y salía del menú al toque.
  if (!net_.portalRunning() && !net_.wifiOpsRunning() && core::elapsedMs(now, configInputMs_) >= cfg::CONFIG_IDLE_MS) {
    Serial.println("[menu] 60 s sin tocar: salgo sin guardar");
    const bool hadChanges = menuHasChanges();
    exitConfig(false);
    showMessage(hadChanges ? "No guardado" : "Sin cambios", "(1 min sin usar)", 4000);
    return;
  }
  if (changed || now - lastRenderMs_ >= RENDER_EVERY_MS) {
    lastRenderMs_ = now;
    renderConfig();
  }
}

// Lo que guardaria CONFIRMAR ahora, a la memoria RTC (sin desgaste, en cada cambio): el
// SaveExit del menu sobre una copia, y la diferencia con el set de flash.
void App::syncDraft() {
  menuScratch_ = menu_;
  menuScratch_.wipeWifiPass();  // la copia no necesita la clave del Wi-Fi
  menuScratch_.input(core::MenuInput::SaveExit);
  draft_ = core::ConfigDraft();
  draft_.nextProvisionalId = menuScratch_.nextProvisionalId();
  draft_.enteredUtc = configEnteredUtc_;
  // Lo que se esta editando no valida (hora repetida, sin dias, falta la fecha): CONFIRMAR no
  // lo guarda. Queda anotado para decirlo despues del reset (antes se perdia en silencio).
  draft_.reject = static_cast<uint8_t>(menuScratch_.reject());
  bool ok = true;
  if (menuScratch_.alarmsDirty()) ok = core::buildDraft(alarms_, menuScratch_.alarms(), draft_);
  if (menuScratch_.timeDirty()) {
    draft_.timeStaged = true;
    draft_.time = menuScratch_.stagedTime();
    // Fijada en el menu: cuenta desde ese momento. Fijada recien por el SaveExit: al guardar.
    draft_.stagedAtMonoMs = menu_.timeDirty() ? static_cast<uint32_t>(timeStagedMono_) : core::STAGED_AT_SAVE;
  }
  uint8_t bytes[core::DRAFT_BYTES];
  if (ok && core::encodeDraft(draft_, bytes)) {
    hal::rtcWrite(hal::RTC_BLOCK_DRAFT, bytes, sizeof(bytes));
    draftOverflowShown_ = false;
    if (VERBOSE) {
      Serial.printf("[menu] borrador: %u alta(s)/cambio(s), %u baja(s)%s\n", draft_.upsertCount, draft_.deleteCount,
                    draft_.timeStaged ? ", hora" : "");
    }
    return;
  }
  // No entra en la memoria RTC: queda el borrador anterior, marcado como parcial (CONFIRMAR
  // guarda hasta ahi y lo dice). "Salir > Si" guarda todo desde la RAM: es lo que se indica, y
  // la fila 0 lleva un "!" mientras dure (renderConfig).
  Serial.println("[menu] AVISO: los cambios no entran en la memoria RTC; CONFIRMAR guarda hasta el anterior, "
                 "Salir > Si guarda todo");
  core::ConfigDraft prev;
  if (!hal::rtcRead(hal::RTC_BLOCK_DRAFT, bytes, sizeof(bytes)) || !core::decodeDraft(bytes, prev)) {
    prev = core::ConfigDraft();
    prev.nextProvisionalId = counters_.nextProvisionalId;
    prev.enteredUtc = configEnteredUtc_;
  }
  if (!prev.partial) {
    prev.partial = true;
    if (core::encodeDraft(prev, bytes)) hal::rtcWrite(hal::RTC_BLOCK_DRAFT, bytes, sizeof(bytes));
  }
  if (!draftOverflowShown_) {
    draftOverflowShown_ = true;
    showMessage("Muchos cambios", "Salir>Si guarda", MESSAGE_MS * 2);
  }
}

void App::clearDraft() {
  uint8_t zeros[core::DRAFT_BYTES] = {0};
  hal::rtcWrite(hal::RTC_BLOCK_DRAFT, zeros, sizeof(zeros));
}

// CONFIRMAR en configuracion (ADR 0004): el borrador de la memoria RTC, sobre el set de flash.
void App::applyDraftFromRtc() {
  uint8_t bytes[core::DRAFT_BYTES];
  core::ConfigDraft& d = draft_;
  if (!hal::rtcRead(hal::RTC_BLOCK_DRAFT, bytes, sizeof(bytes)) || !core::decodeDraft(bytes, d)) {
    Serial.println("[menu] CONFIRMAR en configuracion sin borrador valido: nada que guardar");
    busy_.close(wall_.valid() ? nowUtc() : 0);
    showMessage("Sin cambios", "", MESSAGE_MS);
    return;
  }
  core::AlarmSet next;
  const core::AlarmSet* alarms = nullptr;
  if (d.hasAlarmChanges()) {
    core::applyDraft(alarms_, d, next);
    next.version = alarms_.version;
    // Idempotente: si un segundo CONFIRMAR cae mientras se guardaba, el borrador se vuelve a
    // aplicar sobre un set que ya lo tiene. Sin cambios reales no sale otro local_change.
    if (!sameAlarmSet(next, alarms_)) {
      alarms = &next;
    } else {
      Serial.println("[menu] el borrador ya estaba guardado (otro CONFIRMAR): no repito el local_change");
    }
  }
  // Con signo (core::elapsedMs): si la hora se fijo despues del ultimo persistState, da 0.
  const uint64_t elapsed =
      d.timeStaged ? core::stagedElapsedMs(wake_.elapsedMs, bootRec_.monoMs, d.stagedAtMonoMs) : wake_.elapsedMs;
  Serial.printf("[menu] CONFIRMAR: guardo %u alta(s)/cambio(s), %u baja(s)%s%s%s%s\n", d.upsertCount, d.deleteCount,
                d.timeStaged ? " y la hora" : "", d.partial ? " (PARCIAL: lo ultimo no entraba)" : "",
                d.reject != 0 ? "; NO guardo la edicion abierta: " : "",
                core::menuRejectText(static_cast<core::MenuReject>(d.reject)));
  const bool saved = applyConfigChanges(alarms, d.nextProvisionalId, d.timeStaged ? &d.time : nullptr, elapsed,
                                        d.enteredUtc);
  // Recien ahora: borrarlo antes y que un segundo CONFIRMAR cayera mientras se escribia la
  // flash perdia la edicion.
  clearDraft();
  busy_.close(wall_.valid() ? nowUtc() : 0);
  const bool any = saved || d.hasAlarmChanges();
  if (d.reject != 0) {
    showMessage(any ? "Guardado, pero" : "No guardado:", core::menuRejectText(static_cast<core::MenuReject>(d.reject)),
                MESSAGE_MS * 2);
  } else if (d.partial) {
    showMessage(any ? "Guardado parcial" : "No guardado", "muchos cambios", MESSAGE_MS * 2);
  } else {
    showMessage(any ? "Guardado" : "Sin cambios", "", MESSAGE_MS);
  }
}

bool App::sameAlarmSet(const core::AlarmSet& a, const core::AlarmSet& b) {
  if (a.count != b.count) return false;
  for (uint8_t i = 0; i < a.count; i += 1) {
    const int j = b.find(a.alarms[i].id);
    if (j < 0 || !core::sameAlarm(a.alarms[i], b.alarms[j])) return false;
  }
  return true;
}

bool App::applyConfigChanges(const core::AlarmSet* alarms, uint16_t nextProvisionalId, const core::StagedTime* time,
                             uint64_t elapsedMs, uint32_t enteredUtc) {
  // Primero las alarmas y despues la hora: si no habia hora, el local_change queda pendiente
  // y sale UNO solo, con el set final, cuando la hora se vuelve valida (regla dura: un
  // local_change por salida del menu).
  bool saved = false;
  if (nextProvisionalId > counters_.nextProvisionalId) {
    counters_.nextProvisionalId = nextProvisionalId;
    countersDirty_ = true;
    saveCountersIfDirty(true);
  }
  if (alarms != nullptr) {
    alarms_ = *alarms;
    alarms_.sortByTime();
    markAlarmsChanged("menu");
    saved = true;
  }
  bool timeChanged = false;
  if (time != nullptr) {
    uint32_t utc = 0;
    if (core::localToUtc(time->year, time->month, time->day, time->hour, time->minute, cfg::TZ_OFFSET_MIN, utc)) {
      const bool wasValid = wall_.valid();
      core::AlarmCursor old;
      old.atUtc = cursorUtc_;
      old.id = cursorId_;
      setClock(static_cast<uint64_t>(utc) * 1000u + elapsedMs, "ajuste manual");
      // Un ajuste no hace sonar lo que quedo en el medio, ni repite una toma recien confirmada.
      const core::AlarmCursor c = core::cursorAfterClockSet(old, wasValid, nowUtc(), cfg::LATE_RING_GRACE_S);
      cursorUtc_ = c.atUtc;
      cursorId_ = c.id;
      busy_.clear();
      timeChanged = true;
      saved = true;
    }
  }
  // Una alarma creada para una hora que ya paso antes de entrar al menu no suena; lo que
  // vencio mientras se estaba en el menu, si (busyFrom..busyTo).
  if (!timeChanged && wall_.valid() && enteredUtc > cursorUtc_) {
    cursorUtc_ = enteredUtc;
    cursorId_ = 0;
  }
  persistState();
  return saved;
}

void App::renderConfig() {
  lcd_.backlight(true);
  if (messageActive(millis())) {
    lcd_.cursor(-1);
    lcd_.show(message_[0], message_[1]);
    return;
  }
  if (net_.portalRunning() && !portalFromMenu_) {  // el del menu tiene su pantalla (con "> Volver")
    lcd_.cursor(-1);
    showPortal();
    return;
  }
  core::MenuScreen s;
  menu_.render(s);
  if (draftOverflowShown_) {
    // Los cambios no entran en la memoria RTC: "!" fijo en la columna 16 mientras dure
    // (CONFIRMAR guardaria parcial; Salir > Si guarda todo).
    char row0[core::ROW_CAP];
    snprintf(row0, sizeof(row0), "%-15.15s!", s.row0);
    lcd_.show(row0, s.row1);
  } else {
    lcd_.show(s.row0, s.row1);
  }
  lcd_.cursor(s.cursorCol);
}

void App::exitConfig(bool save) {
  if (net_.portalRunning()) net_.stopPortal();
  net_.abortWifiOps();
  menu_.wipeWifiPass();  // la clave escrita en "Elegir red" no queda en la RAM
  menuScratch_.wipeWifiPass();
  portalFromMenu_ = false;
  if (save) {
    // Primero fuera de configuracion y sin borrador: un CONFIRMAR mientras se escribe la flash
    // no vuelve a aplicar el borrador (sacaria un segundo local_change).
    mode_ = Mode::Idle;
    clearDraft();
    persistState();
    const bool saved = applyConfigChanges(menu_.alarmsDirty() ? &menu_.alarms() : nullptr, menu_.nextProvisionalId(),
                                          menu_.timeDirty() ? &menu_.stagedTime() : nullptr,
                                          monoMs() - timeStagedMono_, configEnteredUtc_);
    showMessage(saved ? "Guardado" : "Sin cambios", "", MESSAGE_MS);
  }
  mode_ = Mode::Idle;
  busy_.close(wall_.valid() ? nowUtc() : 0);
  clearDraft();
  resetButtons();  // lo que siga apretado (p. ej. DIA+HORA trabados) no vuelve a abrir el menu
  lcd_.cursor(-1);
  lcd_.invalidate();
  touchWindow();
  persistState();
  Serial.printf("[menu] salgo %s\n", save ? "guardando" : "sin guardar");
}

void App::markAlarmsChanged(const char* why) {
  // Primero la marca en la memoria RTC: si un reset (CONFIRMAR otra vez) cae mientras se
  // escribe la flash, el proximo arranque encola el local_change igual (begin).
  localChangePending_ = true;
  persistState();
  if (!saveAlarms(alarms_, scratch, sizeof(scratch))) Serial.println("[fs] ERROR al escribir /alarms.json");
  Serial.printf("[alarmas] %u alarma(s) guardada(s) (%s)\n", alarms_.count, why);
  enqueueLocalChange();
}

bool App::enqueueLocalChange() {
  if (!wall_.valid()) {
    // Sin hora no hay `ts`: se encola cuando la haya (un solo local_change por salida).
    localChangePending_ = true;
    Serial.println("[cola] local_change pendiente hasta tener hora");
    return false;
  }
  localChangePending_ = false;
  char id[core::EVENT_ID_MAX];
  if (!ids_->next(id, sizeof(id))) return false;
  // base_v nunca negativa: un set sin sincronizar (VERSION_UNSYNCED) sale con base_v 0.
  const size_t len = core::writeLocalChangeEvent(id, nowUtc(), core::baseVersion(alarms_.version), alarms_, scratch,
                                                 sizeof(scratch));
  if (len == 0 || !enqueueLine(scratch, len)) return false;
  sync_.requestSync(core::SyncReason::Change);  // spec §8: sync obligatorio despues del local_change
  return true;
}

bool App::enqueueLine(const char* line, size_t len) {
  if (!ring_.enqueue(line, len)) return false;
  sync_.requestEvents();  // en cuanto se pueda (core/sync_plan decide cuando)
  return true;
}

void App::saveCountersIfDirty(bool force) {
  if (!countersDirty_) return;
  // Sonando no: el loop lo llamaria a mitad de un bip. Se guarda al terminar o antes de dormir.
  if (!force && mode_ == Mode::Ringing) return;
  if (!force && countersRetryAtMs_ != 0 && static_cast<int32_t>(countersRetryAtMs_ - millis()) > 0) return;
  hal::buzzer(false);  // nada de flash con el buzzer en alto (sin transistor)
  if (saveCounters(counters_)) {
    countersDirty_ = false;
    countersRetryAtMs_ = 0;
    return;
  }
  // Falla (LittleFS lleno o roto): no reintentar cada segundo (escritura a flash en bucle).
  countersRetryAtMs_ = millis() + cfg::COUNTERS_RETRY_MS;
  if (countersRetryAtMs_ == 0) countersRetryAtMs_ = 1;
  Serial.println("[fs] ERROR al escribir /counters.json: reintento en 10 min o en el proximo cambio");
}

// --- pantalla y sueno --------------------------------------------------------------------

void App::readBattery() {
  lastBatteryMs_ = millis();
  batteryRaw_ = hal::readBatteryRaw();
  const float mv = batteryRaw_ * mvPerCount_ + adc::OFFSET_MV;
  batteryMv_ = mv <= 0 ? 0 : mv >= 65535.0f ? 65535 : static_cast<uint16_t>(mv + 0.5f);
  // Histeresis del "Enchufado": con el estado de antes. Despues, todos los que preguntan
  // (pantalla, `batt`, el evento de pilas) pasan batteryUsb_ y ven lo mismo.
  batteryUsb_ = core::batteryState(batteryMv_, cfg::BATTERY_USB_MV, cfg::BATTERY_USB_EXIT_MV, batteryUsb_,
                                   cfg::LOW_BATTERY_PERCENT) == core::BatteryState::Usb;
  checkBatteryEvent();
}

bool App::radioBusy() {
  return net_.ntpRunning() || net_.portalRunning() || net_.wifiOpsRunning() || sessionActive_;
}

void App::showMessage(const char* row0, const char* row1, uint32_t ms) {
  snprintf(message_[0], sizeof(message_[0]), "%.16s", row0);
  snprintf(message_[1], sizeof(message_[1]), "%.16s", row1);
  messageUntilMs_ = millis() + ms;
  if (messageUntilMs_ == 0) messageUntilMs_ = 1;
  touchWindow();
  lcd_.cursor(-1);
  lcd_.show(message_[0], message_[1]);
}

bool App::messageActive(uint32_t now) const {
  return messageUntilMs_ != 0 && static_cast<int32_t>(messageUntilMs_ - now) > 0;
}

void App::touchWindow() {
  // Ventana nueva (despues de dormir o de que se cerro): la rotacion de la fila 1 arranca de
  // cero, asi lo primero que se ve es la proxima toma.
  if (!windowActive(millis())) idleRotStartMs_ = millis();
  windowUntilMs_ = millis() + cfg::AWAKE_WINDOW_MS;
  windowSet_ = true;
}

bool App::windowActive(uint32_t now) const {
  return windowSet_ && static_cast<int32_t>(windowUntilMs_ - now) > 0;
}

bool App::consoleActive(uint32_t now) const {
  return consoleEverActive_ && now - consoleActiveMs_ < cfg::CONSOLE_AWAKE_MS;
}

// LCD prendido (transistor) solo cuando alguien lo puede estar mirando. Un despertar del
// temporizador para NTP o la espera corta hasta una toma no lo prenden.
bool App::interactive(uint32_t now) const {
#ifdef DEV_NO_SLEEP
  (void)now;
  return true;
#else
  return mode_ != Mode::Idle || windowActive(now) || net_.portalRunning() || messageActive(now) || consoleActive(now);
#endif
}

void App::updateLcdPower() {
  const uint32_t now = millis();
  const bool want = interactive(now);
  if (want && !lcd_.powered()) {
    if (lcdRetryAtMs_ != 0 && static_cast<int32_t>(lcdRetryAtMs_ - now) > 0) return;
    // Primero el texto (queda en memoria con la pantalla apagada) y despues prender: sale directo
    // la pantalla de ahora, sin la de antes de dormir.
    if (mode_ == Mode::Idle) {
      idleRotStartMs_ = now;
      renderIdle();
    } else if (mode_ == Mode::Config) {
      renderConfig();
    }
    if (!lcd_.powerOn()) {
      lcdRetryAtMs_ = now + LCD_RETRY_MS;  // sin pantalla: no reintentar en cada vuelta
      if (lcdRetryAtMs_ == 0) lcdRetryAtMs_ = 1;
      return;
    }
    lcdRetryAtMs_ = 0;
    lcd_.backlight(true);
    idleRotStartMs_ = millis();
    if (mode_ == Mode::Idle) renderIdle();
  } else if (!want && lcd_.powered()) {
    lcd_.powerOff();
  }
}

void App::renderIdle() {
  const uint32_t now = millis();
  lcd_.backlight(true);
  if (messageUntilMs_ != 0) {
    if (messageActive(now)) {
      lcd_.show(message_[0], message_[1]);
      return;
    }
    messageUntilMs_ = 0;
  }
  if (net_.portalRunning()) {
    showPortal();
    return;
  }
  // La rotacion de la fila 1 (cada 3 s) arranca cuando se abrio la ventana: primero "Prox".
  const uint32_t phase = (now - idleRotStartMs_) / cfg::IDLE_ALT_MS;
  char rows[3][core::ROW_CAP];
  uint8_t n = 0;
  if (!wall_.valid()) {
    // Sin hora (pilas recien puestas, sin Wi-Fi): igual se ven las pilas. Sin como entrar a la
    // configuracion (esta en el manual de usuario).
    if (core::batteryRow(batteryMv_, cfg::BATTERY_USB_MV, cfg::BATTERY_USB_EXIT_MV, batteryUsb_,
                         cfg::LOW_BATTERY_PERCENT, rows[n], core::ROW_CAP)) {
      n += 1;
    }
    lcd_.show("Hora sin ajustar", n > 0 ? rows[phase % n] : "");
    return;
  }
  char row0[core::ROW_CAP];
  const uint32_t utc = nowUtc();
  core::idleRow0(utc, cfg::TZ_OFFSET_MIN, row0, sizeof(row0));
  if (clockDoubtful_ && row0[5] == ' ') row0[5] = '?';  // "08:05? Mi 28/10": la hora puede estar corrida
  // Fila 1, rotando cada 3 s: la proxima toma (cuenta regresiva en vivo, desde el cursor: una
  // toma ya atendida no aparece aunque NTP atrase el reloj), la ultima y las pilas ("Pilas 85%",
  // "Pilas USB" o, con <= 20 %, "PILAS BAJAS 15%").
  core::idleNextRow(alarms_.alarms, alarms_.count, utc, cursorUtc_, cursorId_, cfg::TZ_OFFSET_MIN, rows[n++],
                    core::ROW_CAP);
  if (history_.count() > 0) core::lastDoseRow(history_.newest(0), cfg::TZ_OFFSET_MIN, rows[n++], core::ROW_CAP);
  if (core::batteryRow(batteryMv_, cfg::BATTERY_USB_MV, cfg::BATTERY_USB_EXIT_MV, batteryUsb_, cfg::LOW_BATTERY_PERCENT,
                       rows[n], core::ROW_CAP)) {
    n += 1;
  }
  lcd_.show(row0, rows[phase % n]);
}

bool App::canSleep() {
#ifdef DEV_NO_SLEEP
  return false;
#else
  const uint32_t now = millis();
  if (!sleepEnabled_ || mode_ != Mode::Idle || net_.ntpRunning() || net_.portalRunning() || net_.wifiOpsRunning() ||
      sessionActive_) {
    return false;
  }
  if (windowActive(now) || messageActive(now) || consoleActive(now)) return false;
  if (Serial.available() > 0) return false;
  if (sleepRetryAtMs_ != 0 && static_cast<int32_t>(sleepRetryAtMs_ - now) > 0) return false;
  for (uint8_t i = 0; i < 2; i += 1) {
    // Un boton apretado no deja dormir, salvo que este trabado (> 30 s): se ignora y no
    // despierta (sleepSegment lo saca de la mascara).
    if (stuckSinceMs_[i] != 0 && now - stuckSinceMs_[i] < cfg::STUCK_BUTTON_MS) return false;
  }
  return true;
#endif
}

void App::maybeSleep() {
  if (!canSleep()) return;
  sleepRetryAtMs_ = 0;
  const uint32_t m = millis();
  uint32_t doseIn = core::NO_TARGET;
  if (wall_.valid()) {
    const core::NextOccurrence occ =
        core::nextOccurrenceAfter(alarms_.alarms, alarms_.count, cursorUtc_, cursorId_, cfg::TZ_OFFSET_MIN);
    if (occ.found) {
      const uint64_t atMs = static_cast<uint64_t>(occ.atUtc) * 1000u + cfg::DOSE_WAKE_LAG_MS;
      const uint64_t nowMs = wall_.nowMs(m);
      doseIn = clampToTarget(atMs > nowMs ? atMs - nowMs : 0);
    }
  }
  uint32_t ntpIn = core::NO_TARGET;
  if (ntpDueMono_ != core::NO_DEADLINE) {
    const uint64_t mono = wall_.monotonicMs(m);
    ntpIn = clampToTarget(ntpDueMono_ > mono ? ntpDueMono_ - mono : 0);
  }
  // El proximo intento con el backend (sync periodico o reintento) despierta igual que el NTP.
  const uint32_t netIn = msUntilNet();
  if (netIn < ntpIn) ntpIn = netIn;
  // NTP vencido: lo arranca loopIdle en la vuelta siguiente (ntpIn = 0 no deja dormir).
  const core::SleepPlan plan =
      core::planLightSleep(doseIn, ntpIn, cfg::LIGHT_SLEEP_SEG_MAX_MS, cfg::LIGHT_SLEEP_MIN_MS);
  if (!plan.sleep) return;  // algo esta encima: se espera despierto (LCD apagado)
  sleepSegment(plan);
}

// Un tramo de light sleep (ADR 0005). Antes: LCD sin alimentar (GPIO15 en bajo, SDA/SCL como
// entrada), buzzer OUTPUT LOW, LEDs apagados (entrada), y en la memoria RTC la hora de ahora y
// "durmiendo" con el tramo planificado: si CONFIRMAR (reset) cae en el medio, el arranque
// estima la hora con la mitad del tramo. Despues: se suma lo medido con el RTC y vuelve a
// "reposo". Un tramo intermedio sin nada que hacer vuelve a dormir en la vuelta siguiente del
// loop, sin prender el LCD; un boton (DIA/HORA) abre la ventana de 20 s.
void App::sleepSegment(const core::SleepPlan& plan) {
  saveCountersIfDirty();
  saveHistoryIfDirty();
  lcd_.powerOff();
  hal::quietOutputs();
  uint8_t wakeMask = 0;
  if (stuckSinceMs_[0] == 0) wakeMask |= hal::WAKE_DAY;   // uno trabado no despierta (en bucle)
  if (stuckSinceMs_[1] == 0) wakeMask |= hal::WAKE_HOUR;

  core::WakeState s = makeState();
  s.mode = core::DeviceMode::Sleeping;
  s.sleepMs = plan.sleepMs;
  s.purpose = plan.purpose;
  uint8_t bytes[core::WAKE_STATE_BYTES];
  core::encodeWakeState(s, bytes);
  hal::rtcWrite(hal::RTC_BLOCK_WAKE, bytes, sizeof(bytes));
  if (VERBOSE) {
    Serial.printf("[sleep] light sleep %lu ms (%s, lo proximo en %lu ms)\n", static_cast<unsigned long>(plan.sleepMs),
                  purposeName(plan.purpose), static_cast<unsigned long>(plan.targetMs));
  }
  Serial.flush();

  const hal::SleepResult r = hal::lightSleep(plan.sleepMs, wakeMask);
  wall_.addSleep(r.sleptMs);
  persistState();  // ya despierto: "reposo" con la hora medida
  lastPersistMs_ = millis();
  sleepCount_ += 1;
  lastSleepPlannedMs_ = plan.sleepMs;
  lastSleepRtcMs_ = r.rtcMs;
  lastSleepAwakeMs_ = r.awakeMs;
  // Durmio de verdad = millis frenado (bench/diag: awakeMs + 500 < rtcMs). rc == 0 no alcanza:
  // con un os_timer pendiente el chip se queda en modem sleep. Solo en tramos largos (un boton
  // a los 200 ms no dice nada).
  if (r.slept && r.rtcMs >= SLEEP_CHECK_MIN_MS) {
    sleepCheckedCount_ += 1;
    if (r.awakeMs + 500u >= r.rtcMs) sleepFakeCount_ += 1;
  }
  if (!r.slept) {
    Serial.println("[sleep] wifi_fpm_do_sleep fallo: no durmio (reintento en 1 s)");
    sleepRetryAtMs_ = millis() + cfg::SLEEP_RETRY_MS;
    if (sleepRetryAtMs_ == 0) sleepRetryAtMs_ = 1;
  }
  // Solo los botones que podian despertar: uno trabado abajo no prende el LCD en cada tramo.
  const bool down = ((wakeMask & hal::WAKE_DAY) != 0 && hal::buttonRaw(pin::BTN_DAY)) ||
                    ((wakeMask & hal::WAKE_HOUR) != 0 && hal::buttonRaw(pin::BTN_HOUR));
  const bool button = core::wokeByButton(r.slept, plan.sleepMs, r.rtcMs, down);
  lastSleepButton_ = button;
  if (VERBOSE) {
    Serial.printf("[sleep] desperto: rtc=%lu ms millis=%lu ms%s\n", static_cast<unsigned long>(r.rtcMs),
                  static_cast<unsigned long>(r.awakeMs), button ? " (boton)" : "");
  }
  readBattery();  // al despertar, con la radio apagada (spec §11)
  if (button) {
    // DIA/HORA: pantalla de reposo 20 s (updateLcdPower prende y reinicia el LCD).
    Serial.println("[sleep] desperto por DIA/HORA: reposo 20 s");
    touchWindow();
  }
}

// --- consola -------------------------------------------------------------------------------

void App::printTime() {
  if (!wall_.valid()) {
    Serial.println("[time] sin hora valida (NTP o `time set`)");
  } else {
    Serial.print("[time] ");
    printLocal(nowUtc());
    Serial.printf(" (UTC%+ld min) epoch %lu%s\n", static_cast<long>(cfg::TZ_OFFSET_MIN),
                  static_cast<unsigned long>(nowUtc()), clockDoubtful_ ? " DUDOSA" : "");
  }
  const uint64_t mono = monoMs();
  if (ntpDueMono_ == core::NO_DEADLINE) {
    Serial.println("[time] NTP: sin red guardada");
  } else {
    Serial.printf("[time] NTP: %s, proximo en %lu s\n", net_.ntpRunning() ? "en curso" : "en espera",
                  static_cast<unsigned long>(ntpDueMono_ > mono ? (ntpDueMono_ - mono) / 1000u : 0));
  }
  Serial.printf("[time] tomas atendidas hasta %lu (alarma %u)\n", static_cast<unsigned long>(cursorUtc_), cursorId_);
}

bool App::setLocalTime(int32_t year, uint8_t month, uint8_t day, uint8_t hour, uint8_t minute) {
  // Sonando o en el menu no: moveria el cursor por debajo de la toma en curso (doble timbre).
  if (mode_ != Mode::Idle) {
    Serial.println("[time] ahora no (sonando o en el menu)");
    return true;  // ya avisado: que la consola no imprima el uso
  }
  uint32_t utc = 0;
  if (!core::localToUtc(year, month, day, hour, minute, cfg::TZ_OFFSET_MIN, utc)) return false;
  const bool wasValid = wall_.valid();
  core::AlarmCursor old;
  old.atUtc = cursorUtc_;
  old.id = cursorId_;
  setClock(static_cast<uint64_t>(utc) * 1000u, "consola");
  const core::AlarmCursor c = core::cursorAfterClockSet(old, wasValid, nowUtc(), cfg::LATE_RING_GRACE_S);
  cursorUtc_ = c.atUtc;
  cursorId_ = c.id;
  busy_.clear();
  persistState();
  return true;
}

void App::printAlarms() {
  Serial.printf("[alarm] %u alarma(s), v=%ld, proximo id provisorio %u\n", alarms_.count,
                static_cast<long>(alarms_.version), counters_.nextProvisionalId);
  for (uint8_t i = 0; i < alarms_.count; i += 1) {
    const core::Alarm& a = alarms_.alarms[i];
    char days[8];
    char pattern[8];
    core::daysLabel(a.days, days, sizeof(days));
    core::daysPattern(a.days, pattern, sizeof(pattern));
    char name[cfg::LABEL_MAX + 1];
    uint8_t color = core::COLOR_NONE;
    core::splitLabel(a.label, name, sizeof(name), color);
    Serial.printf("  id %-5u %02u:%02u  %-5s (%s, d=%u) p=%u  \"%s\" (nombre \"%s\", color %s)\n", a.id, a.hour,
                  a.minute, days, pattern, a.days, a.period, a.label, name, core::colorName(color));
  }
  if (wall_.valid()) {
    const core::NextOccurrence occ =
        core::nextOccurrenceAfter(alarms_.alarms, alarms_.count, cursorUtc_, cursorId_, cfg::TZ_OFFSET_MIN);
    if (occ.found) {
      Serial.printf("[alarm] proxima: id %u el ", occ.alarmId);
      printLocal(occ.atUtc);
      Serial.println();
    }
  }
}

bool App::addAlarm(uint8_t hourValue, uint8_t minuteValue, uint8_t days, const char* name, uint8_t color) {
  if (mode_ != Mode::Idle || alarms_.count >= cfg::MAX_ALARMS) return false;
  core::Alarm a;
  // Nunca un id que el set ya usa (provisorio todavia sin id real del servidor, ADR 0020).
  a.id = core::freeProvisionalId(alarms_, counters_.nextProvisionalId);
  a.hour = hourValue;
  a.minute = minuteValue;
  a.days = days;
  a.period = core::defaultPeriod(hourValue);
  a.active = true;
  char clean[core::NAME_MAX + 1];
  core::normalizeName(name, clean, sizeof(clean));
  core::composeLabel(clean, color, a.label, sizeof(a.label));
  if (core::conflictsWith(alarms_, a, 0)) {
    Serial.println("[alarm] ya hay otra alarma a esa hora en esos dias");
    return false;
  }
  if (!alarms_.add(a)) return false;
  alarms_.sortByTime();
  counters_.nextProvisionalId = static_cast<uint16_t>(a.id + 1);
  countersDirty_ = true;
  saveCountersIfDirty(true);
  markAlarmsChanged("consola");
  Serial.printf("[alarm] agregada id %u \"%s\"\n", a.id, a.label);
  return true;
}

bool App::deleteAlarm(uint16_t id) {
  if (mode_ != Mode::Idle || !alarms_.remove(id)) return false;
  markAlarmsChanged("consola");
  return true;
}

bool App::setAlarmName(uint16_t id, const char* name) {
  const int idx = alarms_.find(id);
  if (mode_ != Mode::Idle || idx < 0) return false;
  core::Alarm a = alarms_.alarms[idx];
  char old[cfg::LABEL_MAX + 1];
  uint8_t color = core::COLOR_NONE;
  core::splitLabel(a.label, old, sizeof(old), color);
  char clean[core::NAME_MAX + 1];
  core::normalizeName(name, clean, sizeof(clean));
  core::composeLabel(clean, color, a.label, sizeof(a.label));
  alarms_.replace(a);
  markAlarmsChanged("consola");
  Serial.printf("[alarm] id %u: \"%s\"\n", id, a.label);
  return true;
}

bool App::setAlarmColor(uint16_t id, uint8_t color) {
  const int idx = alarms_.find(id);
  if (mode_ != Mode::Idle || idx < 0 || color >= core::COLOR_COUNT) return false;
  core::Alarm a = alarms_.alarms[idx];
  char name[cfg::LABEL_MAX + 1];
  uint8_t old = core::COLOR_NONE;
  core::splitLabel(a.label, name, sizeof(name), old);
  if (strcmp(name, core::DEFAULT_LABEL) == 0) name[0] = '\0';
  core::composeLabel(name, color, a.label, sizeof(a.label));
  alarms_.replace(a);
  markAlarmsChanged("consola");
  Serial.printf("[alarm] id %u: \"%s\"\n", id, a.label);
  return true;
}

void App::printHistory() {
  Serial.printf("[history] %u toma(s) (de la mas nueva a la mas vieja; /history.jsonl)\n", history_.count());
  for (uint8_t i = 0; i < history_.count(); i += 1) {
    const core::HistoryEntry& e = history_.newest(i);
    Serial.printf("  %2u: alarma %-5u programada ", static_cast<unsigned>(i + 1), e.alarmId);
    printLocal(e.scheduledUtc);
    if (e.taken()) {
      Serial.print("  TOMADA ");
      printLocal(e.takenUtc);
    } else {
      Serial.print("  NO TOMADA");
    }
    Serial.printf("  \"%s\"\n", e.label);
  }
}

// `history clear`: deja el equipo sin tomas registradas (antes de entregarlo, despues de probar).
void App::clearHistory() {
  history_.clear();
  char scratch[64];
  if (!saveHistory(history_, scratch, sizeof(scratch))) {
    Serial.println("[fs] ERROR al escribir /history.jsonl");
    return;
  }
  Serial.println("[history] historial borrado");
}

void App::printWake() {
  Serial.printf("[wake] reset: %s | memoria RTC al arrancar: %s\n", hal::resetReasonName(),
                bootRecDecoded_ ? modeName(bootRec_.mode) : "invalida");
  if (bootRecDecoded_) {
    Serial.printf("[wake] estimado %lu ms desde el guardado (error %s%lu ms); rtc al guardar=%lu, al arrancar=%lu, "
                  "cali=%lu",
                  static_cast<unsigned long>(wake_.elapsedMs), wake_.errorUnknown ? "DESCONOCIDO, cota del tramo " : "<= ",
                  static_cast<unsigned long>(wake_.errorMs),
                  static_cast<unsigned long>(bootRec_.rtcTicks), static_cast<unsigned long>(bootRtcNow_),
                  static_cast<unsigned long>(bootRec_.cali));
    if (bootRec_.mode == core::DeviceMode::Sleeping) {
      Serial.printf(", tramo planificado %lu ms (%s)", static_cast<unsigned long>(bootRec_.sleepMs),
                    purposeName(bootRec_.purpose));
    }
    Serial.println();
  }
  Serial.printf("[wake] causa: %s | tramo maximo %lu ms\n", core::wakeCauseName(wake_.cause),
                static_cast<unsigned long>(cfg::LIGHT_SLEEP_SEG_MAX_MS));
  if (sleepCount_ > 0) {
    Serial.printf("[sleep] %lu tramo(s) de light sleep desde el arranque; el ultimo: pedido %lu ms, RTC %lu ms, "
                  "millis %lu ms%s\n",
                  static_cast<unsigned long>(sleepCount_), static_cast<unsigned long>(lastSleepPlannedMs_),
                  static_cast<unsigned long>(lastSleepRtcMs_), static_cast<unsigned long>(lastSleepAwakeMs_),
                  lastSleepButton_ ? " (desperto DIA/HORA)" : "");
    if (lastSleepRtcMs_ >= SLEEP_CHECK_MIN_MS) {
      Serial.printf("[sleep] el ultimo durmio de verdad (millis frenado): %s\n",
                    lastSleepAwakeMs_ + 500u < lastSleepRtcMs_ ? "SI" : "NO (se quedo en modem sleep)");
    }
    Serial.printf("[sleep] tramos de >= %lu s revisados: %lu; NO durmieron de verdad: %lu\n",
                  static_cast<unsigned long>(SLEEP_CHECK_MIN_MS / 1000u), static_cast<unsigned long>(sleepCheckedCount_),
                  static_cast<unsigned long>(sleepFakeCount_));
  } else {
    Serial.println("[sleep] todavia no durmio en este arranque");
  }
}

bool App::testRing() {
  if (mode_ != Mode::Idle) return false;
  core::NextOccurrence occ;
  occ.found = true;
  occ.atUtc = nowUtc();
  occ.alarmId = 0;  // sin id: la maquina no genera eventos de una prueba
  occ.dayIndex = wall_.valid() ? core::toLocal(occ.atUtc, cfg::TZ_OFFSET_MIN).weekday : 0;
  startRing(occ, true);
  return true;
}

bool App::requestNtp() {
  if (!net_.hasCredentials()) return false;
  ntpDueMono_ = monoMs();
  return true;
}

bool App::startPortal() {
  if (mode_ != Mode::Idle) return false;
  portalFromMenu_ = false;
  abortSession("portal");
  net_.startPortal();
  touchWindow();
  return true;
}

void App::forgetWifi() {
  if (mode_ != Mode::Idle) {  // en el menu (busqueda, prueba o portal) quedaria trabado
    Serial.println("[wifi] ahora no (sonando o en el menu)");
    return;
  }
  abortSession("wifi forget");
  net_.forget();
  ntpDueMono_ = core::NO_DEADLINE;
}

bool App::setWifi(const char* ssid, const char* pass) {
  // Mismo efecto que guardar en el portal (pollPortal Saved): NTP ya y sync sin esperar.
  if (mode_ != Mode::Idle || net_.portalRunning()) {
    Serial.println("[wifi] ahora no (sonando, en el menu o con el portal abierto)");
    return false;
  }
  abortSession("wifi por cable");
  if (net_.ntpRunning()) net_.abortNtp();
  if (!net_.setCredentials(ssid, pass)) {
    Serial.println("[wifi] ERROR: el chip no guardo la red");
    return false;
  }
  showMessage("Wi-Fi guardado", "Buscando la hora", MESSAGE_MS);
  scheduleNtp(0);
  if (netConfigured()) sync_.forceNow(monoMs());
  touchWindow();
  return true;
}

void App::printBattery() {
  if (radioBusy()) {
    Serial.println("[batt] la radio esta prendida (NTP, portal, Wi-Fi o backend): muestro la ultima lectura con la "
                   "radio apagada");
  } else {
    readBattery();
  }
  const core::BatteryState st = core::batteryState(batteryMv_, cfg::BATTERY_USB_MV, cfg::BATTERY_USB_EXIT_MV,
                                                   batteryUsb_, cfg::LOW_BATTERY_PERCENT);
  char pct[40];
  switch (st) {
    case core::BatteryState::Unknown:
      snprintf(pct, sizeof(pct), "sin lectura");
      break;
    case core::BatteryState::Usb:
      snprintf(pct, sizeof(pct), "USB (entra > %u, sale < %u mV)", static_cast<unsigned>(cfg::BATTERY_USB_MV),
               static_cast<unsigned>(cfg::BATTERY_USB_EXIT_MV));
      break;
    case core::BatteryState::Low:
      snprintf(pct, sizeof(pct), "%u%%  PILAS BAJAS", static_cast<unsigned>(core::batteryPercent(batteryMv_)));
      break;
    case core::BatteryState::Ok:
      snprintf(pct, sizeof(pct), "%u%%", static_cast<unsigned>(core::batteryPercent(batteryMv_)));
      break;
  }
  Serial.printf("[batt] A0=%u  pilas~%u mV  %s  (%.3f mV/cuenta)\n", batteryRaw_, batteryMv_, pct,
                static_cast<double>(mvPerCount_));
}

bool App::calibrate(uint32_t realMv) {
  // Con la radio prendida A0 lee de menos: el factor saldria mal. Sonando, nada de flash.
  if (radioBusy()) {
    Serial.println("[batt] ERROR: la radio esta prendida (NTP, portal, Wi-Fi o backend): no calibro. Proba en un rato");
    return false;
  }
  if (mode_ == Mode::Ringing) {
    Serial.println("[batt] ERROR: esta sonando: no calibro");
    return false;
  }
  const uint16_t raw = hal::readBatteryRaw();
  float factor = 0;
  if (!core::calibrationFactor(realMv, raw, adc::MV_PER_COUNT_MIN, adc::MV_PER_COUNT_MAX, factor)) {
    Serial.printf("[batt] ERROR: A0=%u con %lu mV da un factor fuera de %.1f..%.1f mV/cuenta (o A0 en 0): no "
                  "cambio nada. Revisa los mV medidos\n",
                  raw, static_cast<unsigned long>(realMv), static_cast<double>(adc::MV_PER_COUNT_MIN),
                  static_cast<double>(adc::MV_PER_COUNT_MAX));
    return false;
  }
  mvPerCount_ = factor;
  const bool ok = saveMvPerCount(mvPerCount_);
  Serial.printf("[batt] A0=%u  %lu mV  ->  %.4f mV/cuenta%s\n", raw, static_cast<unsigned long>(realMv),
                static_cast<double>(mvPerCount_), ok ? " (guardado en /adc.json)" : " (ERROR al guardar)");
  readBattery();
  return ok;
}

bool App::calibrateReset() {
  if (mode_ == Mode::Ringing) {
    Serial.println("[batt] ERROR: esta sonando: ahora no");
    return false;
  }
  const bool ok = clearMvPerCount();
  mvPerCount_ = adc::MV_PER_COUNT;
  Serial.printf("[batt] calibracion borrada: %.4f mV/cuenta (el calculo)%s\n", static_cast<double>(mvPerCount_),
                ok ? "" : " (ERROR al borrar /adc.json: al reiniciar puede volver la de antes)");
  // Releer solo con la radio apagada (como `batt`); si no, la proxima lectura ya usa el calculo.
  if (!radioBusy()) readBattery();
  return ok;
}

void App::printQueue() {
  const core::QueueStats st = queue_->stats();
  ring_.setQueued(st.valid);
  Serial.printf("[cola] %s: %u valido(s), %u invalido(s)%s, dropped=%lu%s\n", st.ok ? "ok" : "ERROR de lectura",
                st.valid, st.invalid, st.partialTail ? ", resto cortado" : "",
                static_cast<unsigned long>(counters_.dropped),
                netConfigured() ? "" : " (sin provisioning o sin servidor: no se mandan)");
  struct Printer final : core::LineVisitor {
    bool visit(size_t index, const char* line, size_t len, bool terminated) override {
      if (index >= 10) {
        Serial.println("  ...");
        return false;
      }
      Serial.printf("  %u: %.*s%s\n", static_cast<unsigned>(index), static_cast<int>(len > 200 ? 200 : len), line,
                    terminated ? "" : " (cortado)");
      return true;
    }
  } printer;
  queueStore_.forEachLine(printer);
}

void App::setSleepEnabled(bool on) { sleepEnabled_ = on; }

void App::restart() {
  Serial.println("[main] reinicio");
  abortSession("reinicio");  // radio apagada antes (y la conexion sigue pendiente)
  if (net_.ntpRunning()) net_.abortNtp();
  persistState();
  Serial.flush();
  lcd_.powerOff();
  hal::quietOutputs();
  hal::releaseForReset();
  ESP.restart();
}

bool App::rebootToFlash() {
  if (mode_ != Mode::Idle) return false;
  Serial.println("[main] reinicio en MODO CARGA: subir ya con esptool --before no_reset (ver README). "
                 "Para salir sin cargar: CONFIRMAR");
  if (net_.portalRunning()) net_.stopPortal();
  // Nada de radio prendida en el modo carga (consumo justo cuando se carga por USB).
  abortSession("flash");
  if (net_.ntpRunning()) net_.abortNtp();
  saveCountersIfDirty(true);
  saveHistoryIfDirty();
  // Con la marca de modo carga: al salir (reset en RST, contador RTC en cero) no se sabe cuanto
  // estuvo ahi. El proximo arranque deja la hora dudosa y pide NTP.
  core::WakeState s = makeState();
  s.flashReboot = true;
  uint8_t bytes[core::WAKE_STATE_BYTES];
  core::encodeWakeState(s, bytes);
  hal::rtcWrite(hal::RTC_BLOCK_WAKE, bytes, sizeof(bytes));
  Serial.flush();
  lcd_.powerOff();
  hal::quietOutputs();
  hal::releaseForReset();
  ESP.rebootIntoUartDownloadMode();
  return true;  // no llega
}

}  // namespace app
