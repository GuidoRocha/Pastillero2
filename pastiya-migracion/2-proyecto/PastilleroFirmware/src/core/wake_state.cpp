#include "core/wake_state.h"

#include <string.h>

#include "core/crc32.h"
#include "core/wall_clock.h"

namespace core {

namespace {

constexpr uint32_t WAKE_MAGIC = 0x314B5750u;  // "PWK1"
// 2: light sleep (ADR 0005). 3: + sync y reconexion rapida (ADR 0006), 72 bytes. Un registro de
// otra version se descarta: el primer arranque con este firmware es un arranque en frio.
constexpr uint8_t WAKE_VERSION = 3;
constexpr size_t CRC_OFFSET = WAKE_STATE_BYTES - 4;

constexpr uint8_t F_CLOCK_VALID = 0x01;
constexpr uint8_t F_DOUBTFUL = 0x02;
constexpr uint8_t F_FLASH_REBOOT = 0x04;
constexpr uint8_t F_BOOT_EVENT = 0x08;
constexpr uint8_t F_LOCAL_CHANGE = 0x10;
// Bits nuevos (F2): un registro de la version 3 sin ellos se lee igual (quedan en false).
constexpr uint8_t F_BATT_LOW = 0x20;
constexpr uint8_t F_PORTAL = 0x40;
// ADR 0009: ultimo bit libre del byte de flags; un registro sin el tambien se lee (false).
constexpr uint8_t F_RADIO = 0x80;
constexpr uint8_t F_ALL = F_CLOCK_VALID | F_DOUBTFUL | F_FLASH_REBOOT | F_BOOT_EVENT | F_LOCAL_CHANGE | F_BATT_LOW |
                          F_PORTAL | F_RADIO;

void put16(uint8_t* p, uint16_t v) {
  p[0] = static_cast<uint8_t>(v);
  p[1] = static_cast<uint8_t>(v >> 8);
}
void put32(uint8_t* p, uint32_t v) {
  for (int i = 0; i < 4; i += 1) p[i] = static_cast<uint8_t>(v >> (8 * i));
}
void put64(uint8_t* p, uint64_t v) {
  for (int i = 0; i < 8; i += 1) p[i] = static_cast<uint8_t>(v >> (8 * i));
}
uint16_t get16(const uint8_t* p) { return static_cast<uint16_t>(p[0] | (p[1] << 8)); }
uint32_t get32(const uint8_t* p) {
  uint32_t v = 0;
  for (int i = 3; i >= 0; i -= 1) v = (v << 8) | p[i];
  return v;
}
uint64_t get64(const uint8_t* p) {
  uint64_t v = 0;
  for (int i = 7; i >= 0; i -= 1) v = (v << 8) | p[i];
  return v;
}

uint32_t ticksToMs(uint32_t ticks, uint32_t cali) {
  const uint64_t ms = rtcTicksToUs(ticks, cali) / 1000u;
  return ms > UINT32_MAX ? UINT32_MAX : static_cast<uint32_t>(ms);
}

uint32_t minTarget(uint32_t a, uint32_t b) { return a < b ? a : b; }

uint32_t addSat(uint32_t a, uint32_t b) { return a > UINT32_MAX - b ? UINT32_MAX : a + b; }

}  // namespace

uint32_t subtractMs(uint32_t x, uint32_t d) {
  if (x == NO_TARGET) return NO_TARGET;
  return x > d ? x - d : 0;
}

// Layout little endian: magia(4) version(1) modo(1) flags(1) racha NTP(1) epochMs(8)
// rtcTicks(4) cali(4) monoMs(4) cursorUtc(4) cursorId(2) motivo(1) flags de red(1) sleepMs(4)
// proximo intento de red(4) ntpInMs(4) busyFrom(4) busyTo(4) ultimo NTP(4) BSSID(6) canal(1)
// hash del SSID(1) crc32(4) = 72 bytes.
void encodeWakeState(const WakeState& s, uint8_t* out) {
  memset(out, 0, WAKE_STATE_BYTES);
  put32(out + 0, WAKE_MAGIC);
  out[4] = WAKE_VERSION;
  out[5] = static_cast<uint8_t>(s.mode);
  out[6] = static_cast<uint8_t>((s.clockValid ? F_CLOCK_VALID : 0) | (s.clockDoubtful ? F_DOUBTFUL : 0) |
                                (s.bootEventPending ? F_BOOT_EVENT : 0) |
                                (s.localChangePending ? F_LOCAL_CHANGE : 0) |
                                (s.flashReboot ? F_FLASH_REBOOT : 0) | (s.batteryLowSent ? F_BATT_LOW : 0) |
                                (s.portalRunning ? F_PORTAL : 0) | (s.radioWasOn ? F_RADIO : 0));
  out[7] = s.ntpFailStreak;
  put64(out + 8, s.epochMs);
  put32(out + 16, s.rtcTicks);
  put32(out + 20, s.cali);
  put32(out + 24, s.monoMs);
  put32(out + 28, s.cursorUtc);
  put16(out + 32, s.cursorId);
  out[34] = static_cast<uint8_t>(s.purpose);
  out[35] = s.netFlags;
  put32(out + 36, s.sleepMs);
  put32(out + 40, s.netDueInMs);
  put32(out + 44, s.ntpInMs);
  put32(out + 48, s.busyFromUtc);
  put32(out + 52, s.busyToUtc);
  put32(out + 56, s.lastNtpUtc);
  memcpy(out + 60, s.apBssid, sizeof(s.apBssid));
  out[66] = s.apChannel;
  out[67] = s.apSsidHash;
  put32(out + CRC_OFFSET, crc32(out, CRC_OFFSET));
}

bool decodeWakeState(const uint8_t* in, WakeState& out) {
  out = WakeState();
  if (in == nullptr || get32(in) != WAKE_MAGIC || in[4] != WAKE_VERSION) return false;
  if (get32(in + CRC_OFFSET) != crc32(in, CRC_OFFSET)) return false;
  if (in[5] > static_cast<uint8_t>(DeviceMode::Sleeping) || (in[6] & ~F_ALL) != 0 ||
      in[34] > static_cast<uint8_t>(SleepPurpose::Segment)) {
    return false;
  }
  out.mode = static_cast<DeviceMode>(in[5]);
  out.clockValid = (in[6] & F_CLOCK_VALID) != 0;
  out.clockDoubtful = (in[6] & F_DOUBTFUL) != 0;
  out.bootEventPending = (in[6] & F_BOOT_EVENT) != 0;
  out.localChangePending = (in[6] & F_LOCAL_CHANGE) != 0;
  out.flashReboot = (in[6] & F_FLASH_REBOOT) != 0;
  out.batteryLowSent = (in[6] & F_BATT_LOW) != 0;
  out.portalRunning = (in[6] & F_PORTAL) != 0;
  out.radioWasOn = (in[6] & F_RADIO) != 0;
  out.ntpFailStreak = in[7];
  out.epochMs = get64(in + 8);
  out.rtcTicks = get32(in + 16);
  out.cali = get32(in + 20);
  out.monoMs = get32(in + 24);
  out.cursorUtc = get32(in + 28);
  out.cursorId = get16(in + 32);
  out.purpose = static_cast<SleepPurpose>(in[34]);
  out.sleepMs = get32(in + 36);
  out.ntpInMs = get32(in + 44);
  out.busyFromUtc = get32(in + 48);
  out.busyToUtc = get32(in + 52);
  out.lastNtpUtc = get32(in + 56);
  out.netFlags = in[35];
  out.netDueInMs = get32(in + 40);
  memcpy(out.apBssid, in + 60, sizeof(out.apBssid));
  out.apChannel = in[66] <= 14 ? in[66] : 0;
  out.apSsidHash = in[67];
  return true;
}

const char* wakeCauseName(WakeCause cause) {
  switch (cause) {
    case WakeCause::ColdBoot: return "arranque en frio";
    case WakeCause::ConfirmWhileSleeping: return "CONFIRMAR durante el light sleep: reposo 20 s";
    case WakeCause::RebootWhileSleeping: return "reinicio (no CONFIRMAR) durante el sueno: vuelve a dormir";
    case WakeCause::ConfirmWhileRinging: return "CONFIRMAR sonando: toma confirmada";
    case WakeCause::ResumeRinging: return "reinicio sonando: sigue la alarma";
    case WakeCause::ConfirmInConfig: return "CONFIRMAR en configuracion: guardar y salir";
    case WakeCause::ConfigInterrupted: return "reinicio en configuracion: sale sin guardar";
    case WakeCause::AwakeReset: return "reset despierto: reinicia la ventana";
  }
  return "?";
}

WakeDecision decideWake(bool decoded, const WakeState& rec, ResetKind reset, uint32_t rtcNow,
                        uint32_t caliNow) {
  WakeDecision d;
  if (!decoded) {
    d.cause = WakeCause::ColdBoot;
    return d;
  }
  d.clockValid = rec.clockValid;
  d.clockDoubtful = rec.clockDoubtful;

  const bool sleeping = rec.mode == DeviceMode::Sleeping;
  // Dormido, un PowerOn (0 o 5) con la memoria RTC intacta se trata como CONFIRMAR: el motivo
  // de CONFIRMAR durante el light sleep no esta medido (despierto da 6). Sonando o en el menu,
  // no: un brownout no confirma una toma ni guarda el menu.
  const bool external = reset == ResetKind::External || (sleeping && reset == ResetKind::PowerOn);
  const uint32_t cali = caliNow != 0 ? caliNow : rec.cali;
  // Desde el reset (el pin RST pone el contador en cero, medido) y desde el guardado (la resta:
  // vale cuando el contador siguio contando, como en un reinicio por software o watchdog).
  const uint32_t sinceReset = cali == 0 ? UINT32_MAX : ticksToMs(rtcNow, cali);
  const uint32_t sinceSave = cali == 0 ? UINT32_MAX : ticksToMs(rtcNow - rec.rtcTicks, cali);
  // Lo que pudo pasar entre el guardado y el reset sin que el contador lo vea: dormido, el
  // tramo entero (se estima la mitad); despierto, menos de un segundo (se guarda cada 1 s).
  const uint32_t blindMax = sleeping ? rec.sleepMs : AWAKE_PERSIST_MS;
  const uint32_t blindEstimate = sleeping ? rec.sleepMs / 2u : 0;
  const uint32_t blindError = sleeping ? rec.sleepMs - rec.sleepMs / 2u : AWAKE_PERSIST_MS;

  uint32_t gap = 0;
  uint32_t error = 0;
  const uint32_t afterReset = sinceReset <= AWAKE_GAP_MAX_MS ? sinceReset : UINT32_MAX;
  if (external) {
    // CONFIRMAR: lo de despues del reset se mide; lo de antes, no (el contador volvio a cero).
    d.rtcMeasured = afterReset != UINT32_MAX;
    gap = addSat(blindEstimate, d.rtcMeasured ? afterReset : 0);
    error = blindError;
  } else if (sinceSave <= addSat(blindMax, AWAKE_GAP_MAX_MS)) {
    // Excepcion, watchdog o software: el contador siguio (como en ADR 0004): la resta vale.
    gap = sinceSave;
  } else if (afterReset != UINT32_MAX) {
    // La resta no cierra pero el contador volvio a cero: lo de antes del reset se estima.
    gap = addSat(blindEstimate, afterReset);
    error = blindError;
  } else {
    // Nada cierra: la hora guardada (mas la estimacion del tramo si dormia). Cuanto paso, no se
    // sabe.
    gap = blindEstimate;
    error = blindError;
    d.rtcMeasured = false;
    d.errorUnknown = true;
  }
  // Volvio del modo carga: lo que estuvo ahi (la carga, o lo que se tardo en apretar CONFIRMAR)
  // no lo mide nadie.
  if (rec.flashReboot) d.errorUnknown = true;
  d.elapsedMs = gap;
  d.errorMs = error;
  d.epochMs = rec.epochMs + gap;
  if (rec.clockValid && (d.errorUnknown || error > CLOCK_DOUBT_MS)) d.clockDoubtful = true;
  d.wantNtp = rec.clockValid && (d.errorUnknown || error > CLOCK_NTP_ERROR_MS);

  switch (rec.mode) {
    case DeviceMode::Sleeping:
      d.cause = external ? WakeCause::ConfirmWhileSleeping : WakeCause::RebootWhileSleeping;
      break;
    case DeviceMode::Ringing:
      d.cause = external ? WakeCause::ConfirmWhileRinging : WakeCause::ResumeRinging;
      break;
    case DeviceMode::Config:
      d.cause = external ? WakeCause::ConfirmInConfig : WakeCause::ConfigInterrupted;
      break;
    default:
      d.cause = WakeCause::AwakeReset;
      break;
  }
  return d;
}

SleepPlan planLightSleep(uint32_t doseInMs, uint32_t ntpInMs, uint32_t segMaxMs, uint32_t minSleepMs) {
  SleepPlan p;
  if (segMaxMs == 0) return p;
  const uint32_t target = minTarget(doseInMs, ntpInMs);
  p.targetMs = target;
  if (target != NO_TARGET && target < minSleepMs) return p;  // esta encima: no conviene dormir
  p.sleep = true;
  if (target == NO_TARGET || target > segMaxMs) {
    p.sleepMs = segMaxMs;
    p.purpose = SleepPurpose::Segment;
    return p;
  }
  p.sleepMs = target;
  // Empate: primero la toma (el NTP se hace despues, despierto).
  p.purpose = doseInMs <= ntpInMs ? SleepPurpose::Dose : SleepPurpose::Ntp;
  return p;
}

bool wokeByButton(bool slept, uint32_t plannedMs, uint32_t rtcMs, bool buttonDown) {
  if (buttonDown) return true;
  if (!slept) return false;  // no durmio: no hay nada que comparar
  // El temporizador del light sleep vuelve ~0,5-1 % antes de lo pedido (medido en la placa: 60 s
  // pedidos -> 59,1-59,7 s). Con un margen fijo de 0,5 s cada tramo de 60 s se tomaba como botón y
  // prendía el LCD cada minuto: el margen crece con el tramo (5 %).
  return rtcMs + BUTTON_WAKE_MARGIN_MS + plannedMs / 20u < plannedMs;
}

}  // namespace core
