// Conexion con el backend (F2, ADR 0006 del firmware): cuando conectar lo decide
// core/sync_plan; aca se prende la radio, se mandan los eventos de la cola (POST /events), se
// sincroniza (POST /sync), se apaga la radio y recien entonces se lee el set y se escribe la
// flash. Todo lo que ocupa memoria (cuerpos, respuestas, arenas de JSON) es del heap y vive
// solo durante la conexion. El secreto se lee de /device.json al conectar y se borra al
// terminar; nunca se imprime.
#include <Arduino.h>

#include <new>
#include <stdarg.h>
#include <stdio.h>
#include <string.h>

#include "app/app.h"
#include "core/battery.h"
#include "core/canonical.h"
#include "core/elapsed.h"
#include "core/event_json.h"
#include "core/events_response.h"
#include "core/schedule.h"
#include "hal/board.h"
#include "hal/storage.h"
#include "net/device_client.h"

namespace app {

namespace {

constexpr uint32_t POST_TIMEOUT_MS = 8000;  // por pedido (dentro del tope de la conexion)
constexpr uint32_t MIN_LEFT_FOR_POST_MS = 1500;
constexpr uint8_t MAX_EVENT_ROUNDS = 5;     // lotes de 20 por conexion (rate limit: 60 / 10 min)
constexpr uint32_t SERVER_TIME_ROUND_MS = 500;  // `now` llega truncado al segundo

core::SessionOutcome classify(int status) {
  if (status >= 200 && status < 300) return core::SessionOutcome::Ok;
  if (status == 401) return core::SessionOutcome::Unauthorized;
  if (status == 429) return core::SessionOutcome::RateLimited;
  if (status >= 400) return core::SessionOutcome::ServerError;
  return core::SessionOutcome::NetError;  // < 0: error de conexion de HTTPClient
}

uint32_t leftMs(uint32_t deadlineMs) {
  const int32_t d = static_cast<int32_t>(deadlineMs - millis());
  return d > 0 ? static_cast<uint32_t>(d) : 0;
}

uint32_t clampMs(uint64_t ms) { return ms >= core::NO_TARGET ? core::NO_TARGET - 1 : static_cast<uint32_t>(ms); }

}  // namespace

void App::noteNetError(PGM_P fmt, ...) {
  va_list args;
  va_start(args, fmt);
  vsnprintf_P(lastNetError_, sizeof(lastNetError_), fmt, args);
  va_end(args);
  Serial.printf_P(PSTR("[net] ERROR %s\n"), lastNetError_);
}

core::NetGate App::netGate(bool withDose) {
  core::NetGate g;
  g.configured = netConfigured();
  g.wifi = net_.hasCredentials();
  g.clockValid = wall_.valid();
  g.radioBusy = net_.ntpRunning() || net_.portalRunning() || net_.wifiOpsRunning() || sessionActive_;
  g.queueHasEvents = ring_.queued() > 0;
  switch (mode_) {
    case Mode::Config:
      g.activity = core::NetActivity::Busy;
      break;
    case Mode::Ringing:
      if (machine_ != nullptr && machine_->active() && machine_->phase() == core::AlarmPhase::Silent) {
        g.activity = core::NetActivity::RingingSilent;
        g.silenceLeftMs = machine_->silenceLeftMs();
      } else {
        g.activity = core::NetActivity::Busy;  // rafaga o "Tomada": despues
      }
      break;
    case Mode::Idle:
      g.activity = core::NetActivity::Idle;
      break;
  }
  // Sonando, la toma siguiente espera a que se confirme esta (spec §7): no frena el silencio.
  if (withDose && mode_ == Mode::Idle && wall_.valid()) {
    const core::NextOccurrence occ =
        core::nextOccurrenceAfter(alarms_.alarms, alarms_.count, cursorUtc_, cursorId_, cfg::TZ_OFFSET_MIN);
    if (occ.found) {
      const uint64_t atMs = static_cast<uint64_t>(occ.atUtc) * 1000u;
      const uint64_t nowMs = wall_.nowMs(millis());
      g.doseInMs = clampMs(atMs > nowMs ? atMs - nowMs : 0);
    }
  }
  return g;
}

uint32_t App::msUntilNet() { return sync_.msUntilAttempt(monoMs(), netGate(true)); }

void App::pollSync() {
  if (sessionActive_) {
    // Solo se conecta en reposo o en el silencio de una alarma: si eso cambio, se corta.
    if (mode_ == Mode::Config || net_.portalRunning()) {
      abortSession("menu o portal");
      return;
    }
    if (mode_ == Mode::Ringing && (session_.sync || machine_ == nullptr || !machine_->active())) {
      abortSession("empezo a sonar");
      return;
    }
    if (mode_ == Mode::Ringing && machine_->silenceLeftMs() < core::SILENCE_MARGIN_MS) {
      // Se acaba el silencio y el Wi-Fi no conecto (si conectaba, runExchange ya habria
      // terminado): es una falla de red, con su espera, no una conexion cortada que se repite
      // en el silencio siguiente.
      noteNetError(PSTR("Wi-Fi: no conecto antes de que vuelva a sonar"));
      endSession(core::SessionOutcome::NetError, false, false);
      return;
    }
    const hal::StationState st = net_.pollStation();
    if (st == hal::StationState::Connected) {
      runExchange();
    } else if (st == hal::StationState::Failed || core::elapsedMs(millis(), sessionStartMs_) >= session_.budgetMs) {
      noteNetError(PSTR("Wi-Fi: no conecto en %lu s"), static_cast<unsigned long>(session_.budgetMs / 1000u));
      endSession(core::SessionOutcome::NetError, false, false);
    }
    return;
  }
  const uint64_t mono = monoMs();
  // Barato primero (sin calcular la proxima toma): casi siempre no hay nada que hacer.
  if (!sync_.plan(mono, netGate(false)).start) return;
  const core::SessionPlan plan = sync_.plan(mono, netGate(true));
  if (plan.start) startSession(plan);
}

void App::startSession(const core::SessionPlan& plan) {
  session_ = plan;
  sessionStartMs_ = millis();
  sessionMinHeap_ = ESP.getFreeHeap();
  // Sin un bloque para el lote ni antes de prender la radio, conectar es gastar pilas: falla
  // con su espera (no se insiste en bucle). Con la radio prendida el heap baja mas; el pico
  // real queda en `net` (heap minimo) y en el log de cada POST.
  const size_t needBlock = plan.events ? core::EVENTS_BODY_MAX + 512u : core::SYNC_RESPONSE_MAX + 512u;
  if (ESP.getMaxFreeBlockSize() < needBlock) {
    sessionActive_ = true;
    noteNetError(PSTR("sin memoria antes de conectar (bloque %lu < %lu)"),
                 static_cast<unsigned long>(ESP.getMaxFreeBlockSize()), static_cast<unsigned long>(needBlock));
    endSession(core::SessionOutcome::NetError, false, false);
    return;
  }
  if (!net_.startStation(plan.budgetMs)) {
    // Sin red guardada o la radio ocupada: cuenta como falla (espera), no se insiste en bucle.
    sessionActive_ = true;
    noteNetError(PSTR("no se pudo prender la radio"));
    endSession(core::SessionOutcome::NetError, false, false);
    return;
  }
  sessionActive_ = true;
  Serial.printf_P(PSTR("[net] conexion: %s%s%s (reason %s, tope %lu ms, cola %u)\n"), plan.events ? "eventos" : "",
                plan.events && plan.sync ? " + " : "", plan.sync ? "sync" : "", core::syncReasonName(plan.reason),
                static_cast<unsigned long>(plan.budgetMs), ring_.queued());
}

void App::abortSession(const char* why) {
  if (!sessionActive_) return;
  net_.stopStation();
  sessionActive_ = false;
  sync_.onSessionDone(monoMs(), session_, core::SessionOutcome::Aborted, false, false);
  Serial.printf_P(PSTR("[net] conexion cortada: %s (sigue pendiente)\n"), why);
}

void App::runExchange() {
  const uint32_t deadline = sessionStartMs_ + session_.budgetMs;
  core::SessionOutcome outcome = core::SessionOutcome::Ok;
  bool eventsDone = false;
  bool syncDone = false;
  char* syncBody = nullptr;
  size_t syncLen = 0;
  uint32_t receivedMs = 0;
  uint8_t secret[core::SECRET_BYTES];
  if (!loadSecret(secret)) {
    noteNetError(PSTR("sin secreto valido en /device.json (provision)"));
    provisioned_ = false;
    outcome = core::SessionOutcome::ServerError;
  } else {
    Serial.printf_P(PSTR("[net] conectado en %lu ms%s (heap %lu B, bloque mayor %lu B)\n"),
                    static_cast<unsigned long>(net_.lastConnectMs()), net_.lastConnectWasFast() ? ", reconexion rapida" : "",
                    static_cast<unsigned long>(ESP.getFreeHeap()), static_cast<unsigned long>(ESP.getMaxFreeBlockSize()));
    bool versionDiffers = false;
    if (session_.events) outcome = sendEvents(secret, deadline, eventsDone, versionDiffers);
    // La respuesta de /events trae otra `v`: sync en la misma conexion (si no suena).
    if (versionDiffers) sync_.requestSync(core::SyncReason::Change);
    bool wantSync = session_.sync || versionDiffers;
    // Decision 2 (ADR 0006): un local_change que sigue en la cola sale ANTES que el sync (si
    // no, el set del servidor pisaria la edicion y la edicion despues pisaria el set). La cola
    // no se termino en esta conexion (tope de lotes o de tiempo): el sync queda pendiente y la
    // proxima conexion sigue con los eventos.
    if (outcome == core::SessionOutcome::Ok && wantSync && !eventsDone && ring_.queued() > 0 &&
        queue_->containsType(core::LOCAL_CHANGE_TYPE)) {
      Serial.println(F("[net] queda un local_change en la cola: el sync va despues de mandarlo"));
      sync_.requestSync(core::SyncReason::Change);
      wantSync = false;
    }
    if (outcome == core::SessionOutcome::Ok && wantSync && mode_ == Mode::Idle) {
      syncBody = new (std::nothrow) char[core::SYNC_RESPONSE_MAX];
      if (syncBody == nullptr) {
        noteNetError(PSTR("sin memoria para la respuesta de /sync (%lu libres)"), static_cast<unsigned long>(ESP.getFreeHeap()));
        outcome = core::SessionOutcome::NetError;
      } else if (leftMs(deadline) < MIN_LEFT_FOR_POST_MS) {
        noteNetError(PSTR("sin tiempo para el sync (tope de %lu s)"), static_cast<unsigned long>(session_.budgetMs / 1000u));
        outcome = core::SessionOutcome::NetError;
      } else {
        outcome = postSync(secret, deadline, syncBody, core::SYNC_RESPONSE_MAX, syncLen);
        receivedMs = millis();
      }
    }
  }
  memset(secret, 0, sizeof(secret));
  const uint32_t heap = ESP.getFreeHeap();
  if (heap < sessionMinHeap_) sessionMinHeap_ = heap;
  // Radio apagada antes de leer el set y escribir la flash: menos consumo y mas heap libre.
  net_.stopStation();
  if (syncBody != nullptr && outcome == core::SessionOutcome::Ok) {
    outcome = handleSyncResponse(syncBody, syncLen, core::elapsedMs(millis(), receivedMs));
    syncDone = outcome == core::SessionOutcome::Ok;
  }
  delete[] syncBody;
  if (unsyncedToSave_ && alarms_.version == core::VERSION_UNSYNCED) {
    // El set no llego en esta conexion (sonando, o fallo el sync): la marca queda en flash.
    hal::buzzer(false);
    if (!saveAlarms(alarms_, scratch_(), ALARMS_SCRATCH_CAP)) noteNetError(PSTR("no se pudo escribir /alarms.json"));
  }
  unsyncedToSave_ = false;
  endSession(outcome, eventsDone, syncDone);
}

core::SessionOutcome App::sendEvents(const uint8_t* secret, uint32_t deadlineMs, bool& done, bool& versionDiffers) {
  done = false;
  char* body = new (std::nothrow) char[core::EVENTS_BODY_MAX];
  char* resp = new (std::nothrow) char[core::EVENTS_RESPONSE_MAX];
  core::EventsResponse* er = new (std::nothrow) core::EventsResponse();
  core::SessionOutcome outcome = core::SessionOutcome::Ok;
  static_assert(core::EVENTS_BODY_MAX >= core::EVENTS_RESPONSE_ARENA, "el lote ya enviado hace de arena");
  if (body == nullptr || resp == nullptr || er == nullptr) {
    noteNetError(PSTR("sin memoria para los eventos (%lu libres)"), static_cast<unsigned long>(ESP.getFreeHeap()));
    outcome = core::SessionOutcome::NetError;
  } else {
    // Enviado el lote, su buffer ya no hace falta (la cola es la fuente): es la memoria del
    // parseo de la respuesta. 4 KB menos de heap que una arena aparte.
    core::JsonArena arena(reinterpret_cast<uint8_t*>(body), core::EVENTS_RESPONSE_ARENA);
    for (uint8_t round = 0; round < MAX_EVENT_ROUNDS; round += 1) {
      const uint32_t left = leftMs(deadlineMs);
      if (left < MIN_LEFT_FOR_POST_MS) {
        // Lo que queda sale en la proxima conexion. Si no salio ni un lote (conectar se comio el
        // tope), es una falla: con un AP lento no se reconecta en bucle.
        if (round == 0) {
          noteNetError(PSTR("sin tiempo para mandar eventos (conectar tardo %lu ms)"),
                       static_cast<unsigned long>(net_.lastConnectMs()));
          outcome = core::SessionOutcome::NetError;
        }
        break;
      }
      const core::BatchResult b = queue_->buildBatch(body, core::EVENTS_BODY_MAX);
      if (b.events == 0) {
        if (b.headTooLong) noteNetError(PSTR("la primera linea de la cola no entra en un lote"));
        ring_.setQueued(0);
        done = true;
        break;
      }
      const uint32_t heap = ESP.getFreeHeap();
      if (heap < sessionMinHeap_) sessionMinHeap_ = heap;
      const net::PostResult pr = net::signedPost(server_, deviceCode_, secret, nowUtc(), core::EVENTS_PATH, body,
                                                 b.length, resp, core::EVENTS_RESPONSE_MAX,
                                                 left < POST_TIMEOUT_MS ? left : POST_TIMEOUT_MS);
      lastHttp_ = pr.status;
      Serial.printf_P(PSTR("[net] POST /events (%u eventos, %u bytes) -> %d en %lu ms\n"), b.events,
                    static_cast<unsigned>(b.length), pr.status, static_cast<unsigned long>(pr.ms));
      outcome = classify(pr.status);
      if (outcome != core::SessionOutcome::Ok) {
        noteNetError(PSTR("POST /events -> %d"), pr.status);
        break;
      }
      if (pr.truncated ||
          core::parseEventsResponse(resp, pr.length, deviceCode_, arena, *er) != core::ResponseStatus::Ok) {
        noteNetError(PSTR("respuesta de /events ilegible"));
        outcome = core::SessionOutcome::ServerError;
        break;
      }
#ifdef TEST_HOOKS
      if (resendNext_) {
        // `resend`: sin compactar; la vuelta siguiente manda el mismo lote (-> duplicates).
        resendNext_ = false;
        Serial.printf_P(PSTR("[test] resend: no compacto; el mismo lote sale otra vez (aceptados %u, v=%ld)\n"),
                        er->acked.count, static_cast<long>(er->version));
        continue;
      }
#endif
      if (er->rejectedCount > 0) {
        // Un local_change rechazado deja el set local divergente para siempre (la v del servidor
        // no sube): se adopta el del servidor, que es la fuente de verdad (ADR 0006, decision 2).
        core::EventRef refs[cfg::EVENTS_BATCH_MAX];
        uint8_t n = 0;
        for (uint8_t i = 0; i < er->rejectedCount && n < cfg::EVENTS_BATCH_MAX; i += 1) refs[n++] = er->rejected[i].ref;
        if (queue_->containsType(core::LOCAL_CHANGE_TYPE, refs, n)) {
          markAlarmsUnsynced(F("el servidor rechazo el local_change"));
          versionDiffers = true;
        }
      }
      hal::buzzer(false);  // nada de flash con el buzzer en alto (ya esta en silencio)
      const core::CompactResult cr = queue_->compact(er->acked);
      if (cr.dropped > 0) {
        counters_.dropped += cr.dropped;
        countersDirty_ = true;
      }
      const uint16_t gone = static_cast<uint16_t>(cr.removed + cr.dropped);
      ring_.setQueued(ring_.queued() > gone ? static_cast<uint16_t>(ring_.queued() - gone) : 0);
      Serial.printf_P(PSTR("[net] lote: %u fuera de la cola (aceptados + duplicados + rechazados), %u rechazados, v=%ld%s\n"),
                    cr.removed, er->rejectedCount, static_cast<long>(er->version), cr.ok ? "" : " (ERROR al compactar)");
      for (uint8_t i = 0; i < er->rejectedCount; i += 1) {
        char id[core::EVENT_ID_MAX];
        if (!ids_->format(er->rejected[i].ref, id, sizeof(id))) snprintf(id, sizeof(id), "?");
        Serial.printf_P(PSTR("[net]   rechazado %s: %s\n"), id, er->rejected[i].reason);
      }
      if (er->hasVersion && er->version != alarms_.version) versionDiffers = true;
      if (cr.removed == 0) {
        // El servidor no confirmo nada del lote (o no se pudo compactar): es una falla, con su
        // espera. Sin esto, un sync que espera la cola se reintentaria en bucle.
        noteNetError(cr.ok ? PSTR("POST /events: el servidor no confirmo ningun evento del lote")
                           : PSTR("no se pudo compactar /queue.jsonl"));
        outcome = core::SessionOutcome::ServerError;
        break;
      }
      if (!b.more) {
        done = true;  // la cola termino con este lote
        break;
      }
      // Quedan eventos (tope de 20 o uno grande que no entraba): otro lote si hay tiempo.
    }
  }
  delete er;
  delete[] resp;
  delete[] body;
  return outcome;
}

core::SessionOutcome App::postSync(const uint8_t* secret, uint32_t deadlineMs, char* resp, size_t cap, size_t& len) {
  len = 0;
  const core::SyncReason reason = sync_.syncPending() ? sync_.pendingReason() : session_.reason;
  char req[core::SYNC_REQUEST_MAX];
  const size_t n =
      core::writeSyncRequest(alarms_.version, batteryMv_, counters_.boot, FW_VERSION, reason, req, sizeof(req));
  if (n == 0) {
    noteNetError(PSTR("no se pudo armar el pedido de /sync"));
    return core::SessionOutcome::ServerError;
  }
  const uint32_t left = leftMs(deadlineMs);
  const net::PostResult pr = net::signedPost(server_, deviceCode_, secret, nowUtc(), core::SYNC_PATH, req, n, resp, cap,
                                             left < POST_TIMEOUT_MS ? left : POST_TIMEOUT_MS);
  lastHttp_ = pr.status;
  Serial.printf_P(PSTR("[net] POST /sync (v=%ld, %s) -> %d en %lu ms\n"), static_cast<long>(core::wireVersion(alarms_.version)),
                core::syncReasonName(reason), pr.status, static_cast<unsigned long>(pr.ms));
  const core::SessionOutcome outcome = classify(pr.status);
  if (outcome == core::SessionOutcome::Unauthorized) {
    noteNetError(PSTR("POST /sync -> 401: firma u hora (espero NTP o el proximo sync)"));
    return outcome;
  }
  if (outcome != core::SessionOutcome::Ok) {
    noteNetError(PSTR("POST /sync -> %d"), pr.status);
    return outcome;
  }
  if (pr.truncated) {
    noteNetError(PSTR("respuesta de /sync demasiado larga (> %u bytes)"), static_cast<unsigned>(cap - 1));
    return core::SessionOutcome::ServerError;
  }
  len = pr.length;
  return core::SessionOutcome::Ok;
}

core::SessionOutcome App::handleSyncResponse(const char* body, size_t len, uint32_t sinceReceiptMs) {
  core::AlarmSet* set = new (std::nothrow) core::AlarmSet();
  // La arena del parseo: SYNC_PARSE_ARENA es lo medido en native (slots de 16 bytes); en el chip
  // los slots son de 8 y alcanza bastante menos. Con el heap fragmentado se prueba con menos
  // antes de rendirse; el pico real queda en el log (para el banco).
  static const size_t SIZES[] = {core::SYNC_PARSE_ARENA, 8192, 6144};
  uint8_t* mem = nullptr;
  size_t memCap = 0;
  for (size_t cap : SIZES) {
    if (ESP.getMaxFreeBlockSize() < cap + 256) continue;
    mem = new (std::nothrow) uint8_t[cap];
    if (mem != nullptr) {
      memCap = cap;
      break;
    }
  }
  core::SessionOutcome outcome = core::SessionOutcome::Ok;
  if (mem == nullptr || set == nullptr) {
    noteNetError(PSTR("sin memoria para leer el set (%lu libres, bloque %lu)"),
                 static_cast<unsigned long>(ESP.getFreeHeap()), static_cast<unsigned long>(ESP.getMaxFreeBlockSize()));
    outcome = core::SessionOutcome::NetError;
  } else {
    core::JsonArena arena(mem, memCap);
    core::SyncResponse r;
    const core::SyncParse st = core::parseSyncResponse(body, len, arena, *set, r);
    Serial.printf_P(PSTR("[sync] respuesta de %u bytes: %s (arena %u de %u bytes)\n"), static_cast<unsigned>(len),
                    core::syncParseName(st), static_cast<unsigned>(arena.peak()), static_cast<unsigned>(memCap));
    if (st == core::SyncParse::InvalidJson || st == core::SyncParse::NoMemory || st == core::SyncParse::BadShape) {
      noteNetError(PSTR("respuesta de /sync: %s"), core::syncParseName(st));
      outcome = core::SessionOutcome::ServerError;
    } else {
      sync_.setNextSyncS(r.nextSyncS);
      // Hora del servidor: se corrige si difiere mas de 5 s (spec §5); si no, queda confirmada.
      const uint64_t serverMs = static_cast<uint64_t>(r.now) * 1000u + SERVER_TIME_ROUND_MS + sinceReceiptMs;
      const uint64_t localMs = wall_.nowMs(millis());
      const uint64_t diff = serverMs > localMs ? serverMs - localMs : localMs - serverMs;
      if (diff > static_cast<uint64_t>(cfg::CLOCK_CORRECT_THRESHOLD_S) * 1000u) {
        correctClock(serverMs, "servidor");
      } else if (clockDoubtful_) {
        clockDoubtful_ = false;
        Serial.println(F("[reloj] el servidor confirma la hora"));
      }
      if (st == core::SyncParse::BadSet) {
        // No se aplica nada; el proximo sync lo vuelve a traer (no se reintenta en bucle).
        noteNetError(PSTR("set del servidor invalido (alarma %u): no lo aplico"), static_cast<unsigned>(r.badIndex));
      } else if (r.hasAlarms) {
        if (mode_ != Mode::Idle) {
          // No pasa (sonando o en el menu no hay sync), pero por las dudas: se pide de nuevo.
          Serial.println(F("[sync] set nuevo pero sonando o en el menu: lo pido de nuevo al terminar"));
          sync_.requestSync(core::SyncReason::Change);
        } else {
          applyServerSet(*set);
        }
      } else {
        Serial.printf_P(PSTR("[sync] sin cambios, v=%ld, proximo en %lu s\n"), static_cast<long>(r.version),
                      static_cast<unsigned long>(r.nextSyncS));
        // Con la version al dia el servidor libera los alias provisorios (sync.ts, ADR 0027 del
        // backend): recien ahora los ids >= 30000 se pueden volver a usar (ADR 0020), pero
        // nunca uno que el set local todavia usa.
        if (core::hasProvisionalIds(alarms_) && !queue_->containsType(core::LOCAL_CHANGE_TYPE)) {
          // Provisorios que el servidor no conoce y ningun local_change en camino (rechazado, o
          // el servidor no lo proceso): el set local diverge. Se adopta el del servidor en el
          // proximo sync (si el servidor lo procesa despues, ese sync ya trae el set nuevo).
          markAlarmsUnsynced(F("sync sin set con ids provisorios en el pastillero"));
        }
        const uint16_t next = core::freeProvisionalId(alarms_, cfg::PROVISIONAL_ID_START);
        if (counters_.nextProvisionalId != next) {
          counters_.nextProvisionalId = next;
          countersDirty_ = true;
          saveCountersIfDirty(true);
        }
      }
    }
  }
  delete set;
  delete[] mem;
  return outcome;
}

void App::markAlarmsUnsynced(const __FlashStringHelper* why) {
  if (alarms_.version == core::VERSION_UNSYNCED) return;
  alarms_.version = core::VERSION_UNSYNCED;
  unsyncedToSave_ = true;  // a flash con la radio apagada (runExchange), si el set no llega antes
  Serial.print(F("[sync] "));
  Serial.print(why);
  Serial.println(F(": el pastillero toma el set del servidor en el proximo sync"));
}

void App::applyServerSet(const core::AlarmSet& set) {
  const uint8_t before = alarms_.count;
  alarms_ = set;  // v incluida; nombre y color viajan juntos en `n` (core/pill_label los separa)
  alarms_.sortByTime();
  hal::buzzer(false);
  if (!saveAlarms(alarms_, scratch_(), ALARMS_SCRATCH_CAP)) noteNetError(PSTR("no se pudo escribir /alarms.json"));
  // La toma recien atendida puede volver con otro id (el provisorio pasa a real): todo lo de
  // ese mismo instante cuenta como atendido.
  if (cursorId_ != 0) cursorId_ = UINT16_MAX;
  Serial.printf_P(PSTR("[sync] set del servidor v=%ld: %u alarma(s) (antes %u)\n"), static_cast<long>(alarms_.version),
                alarms_.count, before);
  for (uint8_t i = 0; i < alarms_.count; i += 1) {
    const core::Alarm& a = alarms_.alarms[i];
    Serial.printf_P(PSTR("[sync]   id %u %02u:%02u d=%u p=%u \"%s\"\n"), a.id, a.hour, a.minute, a.days, a.period, a.label);
  }
  persistState();
}

void App::endSession(core::SessionOutcome outcome, bool eventsDone, bool syncDone) {
  net_.stopStation();
  sessionActive_ = false;
  lastSessionMs_ = core::elapsedMs(millis(), sessionStartMs_);
  lastMinHeap_ = sessionMinHeap_;
  lastSessionUtc_ = wall_.valid() ? nowUtc() : 0;
  lastOutcome_ = outcome;
  hadSession_ = true;
  if (syncDone) lastSyncOkUtc_ = lastSessionUtc_;
  sync_.onSessionDone(monoMs(), session_, outcome, eventsDone, syncDone);
  const uint32_t next = sync_.dueInMs(monoMs());
  if (next == core::NO_TARGET) {
    Serial.printf_P(PSTR("[net] fin: %s en %lu ms\n"), core::sessionOutcomeName(outcome),
                  static_cast<unsigned long>(lastSessionMs_));
  } else {
    Serial.printf_P(PSTR("[net] fin: %s en %lu ms; proximo intento en %lu s\n"), core::sessionOutcomeName(outcome),
                  static_cast<unsigned long>(lastSessionMs_), static_cast<unsigned long>(next / 1000u));
  }
  saveCountersIfDirty();
  persistState();
}

bool App::enqueueButtonPress() {
  if (!netConfigured()) return false;  // standalone: no hay vinculacion que cerrar
  if (!wall_.valid() || ids_ == nullptr) {
    Serial.println(F("[net] CONFIRMAR en reposo, pero sin hora: no hay button_press"));
    return false;
  }
  char id[core::EVENT_ID_MAX];
  char line[core::EVENT_LINE_SMALL];
  if (!ids_->next(id, sizeof(id))) return false;
  const size_t len = core::writeButtonPressEvent(id, nowUtc(), line, sizeof(line));
  if (len == 0 || !enqueueLine(line, len)) return false;
  sync_.requestSync(core::SyncReason::Button);
  Serial.println(F("[net] CONFIRMAR en reposo: button_press (vinculacion) y sync"));
  return true;
}

void App::checkBatteryEvent() {
  if (!netConfigured() || ids_ == nullptr || !wall_.valid()) return;
  // Con la histeresis del "Enchufado" (batteryUsb_ ya actualizado por readBattery): Low y Ok no
  // cambian; solo la franja 4850-4900 con el cable puesto sigue siendo Usb.
  const core::BatteryState st = core::batteryState(batteryMv_, cfg::BATTERY_USB_MV, cfg::BATTERY_USB_EXIT_MV,
                                                   batteryUsb_, cfg::LOW_BATTERY_PERCENT);
  if (st == core::BatteryState::Low && !batteryLowSent_) {
    // Una vez por cruce (con 5 puntos de histeresis); el servidor avisa como mucho una por dia.
    char id[core::EVENT_ID_MAX];
    char line[core::EVENT_LINE_SMALL];
    if (!ids_->next(id, sizeof(id))) return;
    const size_t len = core::writeBatteryEvent(id, nowUtc(), batteryMv_, line, sizeof(line));
    if (len > 0 && enqueueLine(line, len)) batteryLowSent_ = true;
  } else if (st == core::BatteryState::Ok && core::batteryPercent(batteryMv_) > cfg::LOW_BATTERY_PERCENT + 5u) {
    batteryLowSent_ = false;
  }
}

// --- consola -------------------------------------------------------------------------------

bool App::setServer(const char* url) {
  if (url != nullptr && strcmp(url, "clear") == 0) {
    abortSession("server clear");
    clearServerUrl();
    server_ = core::ServerUrl();
    Serial.println(F("[net] servidor borrado: sin conexion al backend"));
    return true;
  }
  core::ServerUrl u;
  if (!core::parseServerUrl(url, u)) {
    Serial.println(F("[net] uso: server http://host[:puerto] (sin https ni path) | server clear"));
    return false;
  }
  if (!saveServerUrl(u)) {
    Serial.println(F("[net] ERROR al escribir /server.json"));
    return false;
  }
  server_ = u;
  char text[96];
  core::formatServerUrl(server_, text, sizeof(text));
  Serial.printf_P(PSTR("[net] servidor %s%s\n"), text, provisioned_ ? "" : " (falta `provision <code> <secret_hex>`)");
  if (netConfigured()) sync_.forceNow(monoMs());
  return true;
}

bool App::provision(const char* code, const char* secretHex) {
  if (mode_ != Mode::Idle) {
    Serial.println(F("[provision] ahora no (sonando o en el menu)"));
    return false;
  }
  if (code == nullptr || !core::hasDeviceCodeShape(code) || strlen(code) != core::DEVICE_CODE_LEN) {
    Serial.println(F("[provision] uso: provision PB-XXXXXX <secret_hex de 64> | provision clear"));
    return false;
  }
  uint8_t secret[core::SECRET_BYTES];
  if (!core::parseSecretHex(secretHex, secret)) {
    Serial.println(F("[provision] el secreto tiene que tener 64 caracteres hex (32 bytes)"));
    return false;
  }
  if (provisioned_) {
    memset(secret, 0, sizeof(secret));
    Serial.printf_P(PSTR("[provision] ya esta provisionado como %s: `provision clear` primero\n"), deviceCode_);
    return false;
  }
  if (!core::isValidDeviceCode(code)) {
    Serial.println(F("[provision] aviso: el codigo no es del alfabeto de provision-device (sin O/0/I/1); sigo"));
  }
  const bool saved = saveProvisioning(code, secret);
  memset(secret, 0, sizeof(secret));
  if (!saved) {
    Serial.println(F("[provision] ERROR al escribir /device.json"));
    return false;
  }
  // El servidor pasa a ser la fuente de verdad: el set local queda "sin sincronizar" y el
  // primer sync trae el del servidor (ADR 0006). La cola es del codigo anterior (el del chip):
  // el servidor no la conoce, se descarta.
  alarms_.version = core::VERSION_UNSYNCED;
  if (!saveAlarms(alarms_, scratch_(), ALARMS_SCRATCH_CAP)) Serial.println(F("[fs] ERROR al escribir /alarms.json"));
  hal::removeFile(QUEUE_PATH);
  ring_.setQueued(0);
  // Un local_change que esperaba la hora es del set standalone: no tiene que pisar el del
  // servidor (saldria con base_v 0 y last-write-wins).
  localChangePending_ = false;
  sync_.forceNow(monoMs());
  sync_.requestSync(core::SyncReason::Boot);
  Serial.printf_P(PSTR("[provision] provisionado %s (secreto guardado; no se muestra). Reinicio con el codigo nuevo\n"), code);
  Serial.printf_P(PSTR("[provision] AVISO: la(s) %u alarma(s) del pastillero se reemplazan por las del servidor en el "
                       "primer sync (si el servidor no tiene ninguna, queda sin alarmas)\n"),
                  alarms_.count);
  restart();
  return true;  // no llega
}

bool App::provisionClear() {
  if (mode_ != Mode::Idle) {
    Serial.println(F("[provision] ahora no (sonando o en el menu)"));
    return false;
  }
  if (!hasProvisioningFile()) {
    Serial.println(F("[provision] no hay provisioning (standalone)"));
    return true;
  }
  abortSession("provision clear");
  if (!clearProvisioning()) {
    Serial.println(F("[provision] ERROR al borrar /device.json"));
    return false;
  }
  hal::removeFile(QUEUE_PATH);  // eventos con el codigo que ya no existe
  ring_.setQueued(0);
  Serial.println(F("[provision] borrado: vuelve a standalone (codigo del chip). Reinicio"));
  restart();
  return true;
}

void App::requestSyncNow() {
  if (!provisioned_) {
    Serial.println(F("[net] sin provisioning: `provision <code> <secret_hex>`"));
    return;
  }
  if (!server_.valid()) {
    Serial.println(F("[net] sin servidor: `server http://host:puerto`"));
    return;
  }
  if (!net_.hasCredentials()) Serial.println(F("[net] aviso: sin red Wi-Fi guardada (`wifi portal`)"));
  if (!wall_.valid()) Serial.println(F("[net] aviso: sin hora valida; sale cuando la haya (NTP)"));
  sync_.forceNow(monoMs());
  Serial.println(F("[net] sync pedido (sin espera de reintento ni bloqueo por 401)"));
}

void App::printNet() {
  char url[96] = "-";
  if (server_.valid()) core::formatServerUrl(server_, url, sizeof(url));
  Serial.printf_P(PSTR("[net] provisionado: %s%s%s | servidor: %s | Wi-Fi guardado: %s\n"), provisioned_ ? "si (" : "no",
                provisioned_ ? deviceCode_ : "", provisioned_ ? ")" : "", url, net_.hasCredentials() ? "si" : "no");
  const uint32_t now = wall_.valid() ? nowUtc() : 0;
  if (lastSyncOkUtc_ != 0 && now >= lastSyncOkUtc_) {
    Serial.printf_P(PSTR("[net] ultimo sync: hace %lu s, v=%ld\n"), static_cast<unsigned long>(now - lastSyncOkUtc_),
                  static_cast<long>(alarms_.version));
  } else {
    // Solo desde este arranque: CONFIRMAR es un reset y no se guarda en la memoria RTC.
    Serial.printf_P(PSTR("[net] ultimo sync: ninguno desde este arranque (CONFIRMAR reinicia; v local %ld%s)\n"),
                    static_cast<long>(alarms_.version),
                  alarms_.version == core::VERSION_UNSYNCED ? ", sin sincronizar: el primer sync trae el set" : "");
  }
  if (hadSession_) {
    Serial.printf_P(PSTR("[net] ultima conexion: %s, HTTP %d, %lu ms con la radio prendida%s, heap minimo %lu B\n"),
                  core::sessionOutcomeName(lastOutcome_), lastHttp_, static_cast<unsigned long>(lastSessionMs_),
                  net_.lastConnectWasFast() ? " (reconexion rapida)" : "", static_cast<unsigned long>(lastMinHeap_));
  }
  Serial.printf_P(PSTR("[net] ultimo error (desde este arranque): %s\n"), lastNetError_[0] != '\0' ? lastNetError_ : "-");
  const uint32_t due = sync_.dueInMs(monoMs());
  char dueText[24] = "nada agendado";
  if (due != core::NO_TARGET) snprintf(dueText, sizeof(dueText), "en %lu s", static_cast<unsigned long>(due / 1000u));
  Serial.printf_P(PSTR("[net] eventos pendientes: %u | proximo intento: %s | cada %lu s | %s%s%s\n"), ring_.queued(), dueText,
                static_cast<unsigned long>(sync_.nextSyncS()),
                sync_.authBlocked() ? "bloqueado por 401 (espera NTP o el proximo sync)"
                                    : sync_.waiting() ? "esperando reintento" : "sin espera",
                sync_.syncPending() ? ", sync pendiente: " : "",
                sync_.syncPending() ? core::syncReasonName(sync_.pendingReason()) : "");
  if (sync_.backoffStep() > 0) {
    Serial.printf_P(PSTR("[net] fallas seguidas: %u (reintentos a 1, 5, 15 y 60 min)\n"), sync_.backoffStep());
  }
  Serial.printf_P(PSTR("[net] heap libre ahora %lu B (bloque mayor %lu B)\n"), static_cast<unsigned long>(ESP.getFreeHeap()),
                static_cast<unsigned long>(ESP.getMaxFreeBlockSize()));
}

#ifdef TEST_HOOKS
void App::armResend() {
  resendNext_ = true;
  Serial.println(F("[test] resend: el proximo lote de /events sale dos veces (la segunda tiene que volver en "
                   "`duplicates`). Encola algo (ring, alarm ...) o `sync` si ya hay cola"));
}
#endif

}  // namespace app
