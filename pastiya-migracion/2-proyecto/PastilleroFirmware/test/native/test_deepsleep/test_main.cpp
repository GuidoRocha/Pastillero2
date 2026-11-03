// Tests nativos de la logica pura del armado de ADR 0004 con el light sleep de ADR 0005 (el
// directorio conserva el nombre de la version de deep sleep): estado en la memoria RTC y causa
// del arranque, tramos de light sleep, pilas, borrador del modo de configuracion, DIA+HORA como
// acorde, nombre y color de la pastilla, historial y pantallas.
#include <stdio.h>
#include <string.h>

#include <unity.h>

#include "core/battery.h"
#include "core/chord_input.h"
#include "core/config_draft.h"
#include "core/config_menu.h"
#include "core/days.h"
#include "core/display_text.h"
#include "core/history_log.h"
#include "core/pill_label.h"
#include "core/wake_state.h"

using namespace core;

static const int32_t TZ_AR = -180;
static const uint32_t CALI_1US = 4096u;  // Q12: 1 us por tick (cuentas faciles)

void setUp() {}
void tearDown() {}

static uint32_t localUtc(int32_t y, uint8_t mo, uint8_t d, uint8_t h, uint8_t mi) {
  uint32_t utc = 0;
  TEST_ASSERT_TRUE(localToUtc(y, mo, d, h, mi, TZ_AR, utc));
  return utc;
}

static Alarm makeAlarm(uint16_t id, uint8_t h, uint8_t m, uint8_t days, const char* label = "rosa") {
  Alarm a;
  a.id = id;
  a.hour = h;
  a.minute = m;
  a.days = days;
  a.active = true;
  snprintf(a.label, sizeof(a.label), "%s", label);
  return a;
}

static uint32_t msToTicks(uint32_t ms) { return ms * 1000u; }  // con CALI_1US

// --- nombre y color ------------------------------------------------------------------------

void test_colors_and_label_split() {
  TEST_ASSERT_EQUAL_STRING("Blanca", colorName(0));
  TEST_ASSERT_EQUAL_STRING("Sin color", colorName(COLOR_NONE));
  TEST_ASSERT_EQUAL_STRING("Sin color", colorName(200));
  TEST_ASSERT_EQUAL_UINT8(8, parseColor("marron"));
  TEST_ASSERT_EQUAL_UINT8(COLOR_COUNT, parseColor("fucsia"));
  char name[32];
  uint8_t color = 0;
  splitLabel("ENALAPRIL Blanca", name, sizeof(name), color);
  TEST_ASSERT_EQUAL_STRING("ENALAPRIL", name);
  TEST_ASSERT_EQUAL_UINT8(0, color);
  splitLabel("Losartan 50mg celeste", name, sizeof(name), color);
  TEST_ASSERT_EQUAL_STRING("Losartan 50mg", name);
  TEST_ASSERT_EQUAL_UINT8(3, color);
  splitLabel("rosa", name, sizeof(name), color);  // solo el color (las del servidor)
  TEST_ASSERT_EQUAL_STRING("", name);
  TEST_ASSERT_EQUAL_UINT8(1, color);
  splitLabel("Pastilla", name, sizeof(name), color);
  TEST_ASSERT_EQUAL_STRING("Pastilla", name);
  TEST_ASSERT_EQUAL_UINT8(COLOR_NONE, color);
  splitLabel("X sin color", name, sizeof(name), color);
  TEST_ASSERT_EQUAL_STRING("X", name);
  TEST_ASSERT_EQUAL_UINT8(COLOR_NONE, color);
  splitLabel("ABCDEFGHIJKLMNOP Roja", name, 13, color);  // nombre recortado al buffer
  TEST_ASSERT_EQUAL_STRING("ABCDEFGHIJKL", name);
  TEST_ASSERT_EQUAL_UINT8(5, color);
}

void test_compose_label_fits_the_contract() {
  char out[cfg::LABEL_MAX + 1];
  composeLabel("ENALAPRIL", 0, out, sizeof(out));
  TEST_ASSERT_EQUAL_STRING("ENALAPRIL Blanca", out);
  composeLabel("ENALAPRIL ", COLOR_NONE, out, sizeof(out));
  TEST_ASSERT_EQUAL_STRING("ENALAPRIL", out);
  composeLabel("", 2, out, sizeof(out));
  TEST_ASSERT_EQUAL_STRING("Amarilla", out);
  composeLabel("", COLOR_NONE, out, sizeof(out));
  TEST_ASSERT_EQUAL_STRING("Pastilla", out);  // ADR 0016: nunca vacia
  composeLabel("ABCDEFGHIJKL", 2, out, sizeof(out));  // 12 + 1 + 8 = 21 <= 24
  TEST_ASSERT_EQUAL_STRING("ABCDEFGHIJKL Amarilla", out);
  // Nombre largo del servidor + color: se recorta el nombre, el color entra entero.
  composeLabel("Losartan potasico 50 mg", 2, out, sizeof(out));
  TEST_ASSERT_EQUAL_STRING("Losartan potasi Amarilla", out);  // 15 + 1 + 8 = 24
  composeLabel("ABCDEFGHIJKL", 2, out, sizeof(out));
  // Ida y vuelta: lo que se manda al servidor se vuelve a separar igual.
  char name[16];
  uint8_t color = 0;
  splitLabel(out, name, sizeof(name), color);
  TEST_ASSERT_EQUAL_STRING("ABCDEFGHIJKL", name);
  TEST_ASSERT_EQUAL_UINT8(2, color);
}

void test_name_selector_and_normalize() {
  TEST_ASSERT_EQUAL_CHAR('B', nameCharStep('A', true));
  TEST_ASSERT_EQUAL_CHAR(NAME_END, nameCharStep('A', false));  // de la A, DIA lleva a "fin"
  TEST_ASSERT_EQUAL_CHAR('A', nameCharStep(NAME_END, true));
  TEST_ASSERT_EQUAL_CHAR('-', nameCharStep(NAME_END, false));
  TEST_ASSERT_EQUAL_CHAR('0', nameCharStep('Z', true));
  TEST_ASSERT_EQUAL_CHAR(' ', nameCharStep('9', true));
  TEST_ASSERT_EQUAL_CHAR('-', nameCharStep(' ', true));
  TEST_ASSERT_EQUAL_CHAR('B', nameCharStep('a', true));  // minuscula: como mayuscula
  // Una vuelta entera vuelve al inicio: 26 + 10 + 2 + fin = 39 pasos.
  char c = 'A';
  for (int i = 0; i < 39; i += 1) c = nameCharStep(c, true);
  TEST_ASSERT_EQUAL_CHAR('A', c);
  char out[NAME_MAX + 1];
  normalizeName("enalapril_50mg!", out, sizeof(out));
  TEST_ASSERT_EQUAL_STRING("ENALAPRIL 50", out);
  normalizeName("  a-b  ", out, sizeof(out));
  TEST_ASSERT_EQUAL_STRING("A-B", out);
  normalizeName(nullptr, out, sizeof(out));
  TEST_ASSERT_EQUAL_STRING("", out);
}

// --- DIA+HORA ---------------------------------------------------------------------------------

void test_chord_taps_fire_on_release() {
  ChordInput c;
  TEST_ASSERT_EQUAL(ChordEvent::None, c.update(true, false, 0));
  TEST_ASSERT_EQUAL(ChordEvent::None, c.update(true, false, 100));
  TEST_ASSERT_EQUAL(ChordEvent::Prev, c.update(false, false, 150));
  TEST_ASSERT_EQUAL(ChordEvent::None, c.update(false, true, 300));
  TEST_ASSERT_EQUAL(ChordEvent::Next, c.update(false, false, 400));
  TEST_ASSERT_TRUE(c.idle());
}

void test_chord_short_press_selects_on_full_release() {
  ChordInput c;
  // DIA primero y HORA 120 ms despues (nunca es simultaneo): no sale un Prev de mas.
  TEST_ASSERT_EQUAL(ChordEvent::None, c.update(true, false, 0));
  TEST_ASSERT_EQUAL(ChordEvent::None, c.update(true, true, 120));
  TEST_ASSERT_EQUAL(ChordEvent::None, c.update(true, true, 600));  // ni repeticion
  TEST_ASSERT_EQUAL(ChordEvent::None, c.update(false, true, 700));  // suelta uno: espera al otro
  TEST_ASSERT_EQUAL(ChordEvent::Select, c.update(false, false, 760));
  TEST_ASSERT_EQUAL(ChordEvent::None, c.update(false, false, 800));
}

void test_chord_hold_fires_once_and_no_select() {
  ChordInput c;
  c.update(true, true, 0);
  TEST_ASSERT_EQUAL(ChordEvent::None, c.update(true, true, 1999));
  TEST_ASSERT_EQUAL(ChordEvent::Hold, c.update(true, true, 2000));
  TEST_ASSERT_EQUAL(ChordEvent::None, c.update(true, true, 5000));
  TEST_ASSERT_EQUAL(ChordEvent::None, c.update(false, false, 5100));
}

void test_chord_autorepeat_and_reset_waits_release() {
  ChordInput c;
  c.update(false, true, 0);
  TEST_ASSERT_EQUAL(ChordEvent::None, c.update(false, true, 499));
  TEST_ASSERT_EQUAL(ChordEvent::Next, c.update(false, true, 500));
  TEST_ASSERT_EQUAL(ChordEvent::None, c.update(false, true, 600));
  TEST_ASSERT_EQUAL(ChordEvent::Next, c.update(false, true, 650));
  TEST_ASSERT_EQUAL(ChordEvent::Next, c.update(false, true, 800));
  TEST_ASSERT_EQUAL(ChordEvent::None, c.update(false, false, 850));  // soltar despues de repetir: nada
  // DIA+HORA todavia apretados al entrar al menu: nada hasta soltar los dos.
  c.reset(true, true);
  TEST_ASSERT_EQUAL(ChordEvent::None, c.update(true, true, 1000));
  TEST_ASSERT_EQUAL(ChordEvent::None, c.update(false, true, 1100));
  TEST_ASSERT_EQUAL(ChordEvent::None, c.update(false, false, 1200));
  TEST_ASSERT_EQUAL(ChordEvent::None, c.update(true, false, 1300));
  TEST_ASSERT_EQUAL(ChordEvent::Prev, c.update(false, false, 1400));
}

// --- memoria RTC y causa del arranque (ADR 0005, light sleep) ----------------------------------

static WakeState sleepingRecord(uint32_t sleepMs, uint32_t rtcAtSleep) {
  WakeState s;
  s.mode = DeviceMode::Sleeping;
  s.clockValid = true;
  s.epochMs = 1790002800000ull;
  s.rtcTicks = rtcAtSleep;
  s.cali = CALI_1US;
  s.cursorUtc = 1790002000u;
  s.cursorId = 7;
  s.purpose = SleepPurpose::Dose;
  s.sleepMs = sleepMs;
  return s;
}

void test_wake_state_roundtrip_and_crc() {
  WakeState s = sleepingRecord(60000, 123456);
  s.clockDoubtful = true;
  s.bootEventPending = true;
  s.localChangePending = true;
  s.ntpFailStreak = 3;
  s.monoMs = 4242;
  s.ntpInMs = 99000;
  s.busyFromUtc = 1790002700u;
  s.busyToUtc = UINT32_MAX;
  s.lastNtpUtc = 1790000000u;
  uint8_t bytes[WAKE_STATE_BYTES];
  encodeWakeState(s, bytes);
  WakeState back;
  TEST_ASSERT_TRUE(decodeWakeState(bytes, back));
  TEST_ASSERT_EQUAL(DeviceMode::Sleeping, back.mode);
  TEST_ASSERT_TRUE(back.clockValid && back.clockDoubtful && back.bootEventPending && back.localChangePending);
  TEST_ASSERT_EQUAL_UINT8(3, back.ntpFailStreak);
  TEST_ASSERT_EQUAL_UINT64(s.epochMs, back.epochMs);
  TEST_ASSERT_EQUAL_UINT32(123456, back.rtcTicks);
  TEST_ASSERT_EQUAL_UINT32(CALI_1US, back.cali);
  TEST_ASSERT_EQUAL_UINT32(4242, back.monoMs);
  TEST_ASSERT_EQUAL_UINT32(1790002000u, back.cursorUtc);
  TEST_ASSERT_EQUAL_UINT16(7, back.cursorId);
  TEST_ASSERT_EQUAL(SleepPurpose::Dose, back.purpose);
  TEST_ASSERT_EQUAL_UINT32(60000, back.sleepMs);
  TEST_ASSERT_EQUAL_UINT32(99000, back.ntpInMs);
  TEST_ASSERT_EQUAL_UINT32(UINT32_MAX, back.busyToUtc);
  TEST_ASSERT_EQUAL_UINT32(1790000000u, back.lastNtpUtc);
  bytes[20] ^= 0x10;
  TEST_ASSERT_FALSE(decodeWakeState(bytes, back));
  uint8_t zeros[WAKE_STATE_BYTES] = {0};
  TEST_ASSERT_FALSE(decodeWakeState(zeros, back));
}

void test_wake_state_from_deep_sleep_firmware_is_cold_boot() {
  // El registro del firmware de deep sleep (version 1) no se interpreta: arranque en frio.
  WakeState s = sleepingRecord(60000, 0);
  uint8_t bytes[WAKE_STATE_BYTES];
  encodeWakeState(s, bytes);
  bytes[4] = 1;  // version vieja (el CRC tambien deja de cerrar)
  WakeState back;
  TEST_ASSERT_FALSE(decodeWakeState(bytes, back));
  TEST_ASSERT_EQUAL(WakeCause::ColdBoot, decideWake(false, back, ResetKind::External, 1000, CALI_1US).cause);
}

void test_wake_cold_boot_without_record() {
  WakeState s;
  const WakeDecision d = decideWake(false, s, ResetKind::PowerOn, 1000, CALI_1US);
  TEST_ASSERT_EQUAL(WakeCause::ColdBoot, d.cause);
  TEST_ASSERT_FALSE(d.clockValid);
  TEST_ASSERT_FALSE(d.wantNtp);
}

void test_wake_confirm_while_light_sleeping_estimates_half_segment() {
  // CONFIRMAR dormido (pin RST, motivo 6): el contador volvio a cero (medido). Se usa la hora
  // del comienzo del tramo + la mitad del tramo planificado + lo que paso desde el reset.
  const WakeState s = sleepingRecord(60000, msToTicks(4000000));
  const WakeDecision d = decideWake(true, s, ResetKind::External, msToTicks(250), CALI_1US);
  TEST_ASSERT_EQUAL(WakeCause::ConfirmWhileSleeping, d.cause);
  TEST_ASSERT_TRUE(d.clockValid);
  TEST_ASSERT_EQUAL_UINT32(30000 + 250, d.elapsedMs);
  TEST_ASSERT_EQUAL_UINT64(1790002800000ull + 30250, d.epochMs);
  TEST_ASSERT_EQUAL_UINT32(30000, d.errorMs);  // <= 30 s
  TEST_ASSERT_FALSE(d.clockDoubtful);          // <= 60 s: no se marca dudosa
  TEST_ASSERT_TRUE(d.wantNtp);                 // pero se pide NTP apenas se pueda
  TEST_ASSERT_TRUE(d.rtcMeasured);
  // Aunque la resta de ticks "cierre" por casualidad, con CONFIRMAR no se usa: el contador
  // volvio a cero.
  const WakeState low = sleepingRecord(60000, msToTicks(100));
  const WakeDecision d2 = decideWake(true, low, ResetKind::External, msToTicks(300), CALI_1US);
  TEST_ASSERT_EQUAL_UINT32(30300, d2.elapsedMs);
}

void test_wake_confirm_while_sleeping_short_segment_and_doubt_threshold() {
  // Tramo corto (la toma estaba encima): error chico, sin NTP extra.
  const WakeState shortSeg = sleepingRecord(4000, msToTicks(9000));
  WakeDecision d = decideWake(true, shortSeg, ResetKind::External, msToTicks(200), CALI_1US);
  TEST_ASSERT_EQUAL(WakeCause::ConfirmWhileSleeping, d.cause);
  TEST_ASSERT_EQUAL_UINT32(2200, d.elapsedMs);
  TEST_ASSERT_EQUAL_UINT32(2000, d.errorMs);
  TEST_ASSERT_FALSE(d.wantNtp);
  // Un tramo de mas de 120 s (no deberia pasar con 60 s de tope): error > 60 s, dudosa.
  const WakeState longSeg = sleepingRecord(200000, msToTicks(9000));
  d = decideWake(true, longSeg, ResetKind::External, msToTicks(200), CALI_1US);
  TEST_ASSERT_EQUAL_UINT32(100000, d.errorMs);
  TEST_ASSERT_TRUE(d.clockDoubtful);
  // Sin hora valida: nada que estimar ni pedir por la hora (el NTP del arranque en frio sigue).
  WakeState noClock = sleepingRecord(60000, msToTicks(9000));
  noClock.clockValid = false;
  d = decideWake(true, noClock, ResetKind::External, msToTicks(200), CALI_1US);
  TEST_ASSERT_FALSE(d.clockValid);
  TEST_ASSERT_FALSE(d.clockDoubtful);
  TEST_ASSERT_FALSE(d.wantNtp);
  // Una hora que ya era dudosa sigue dudosa.
  WakeState doubtful = sleepingRecord(60000, msToTicks(9000));
  doubtful.clockDoubtful = true;
  TEST_ASSERT_TRUE(decideWake(true, doubtful, ResetKind::External, msToTicks(200), CALI_1US).clockDoubtful);
}

void test_wake_reboot_while_sleeping_is_not_confirmar() {
  // Watchdog o excepcion en un tramo: el contador siguio (como en ADR 0004): se mide la resta y
  // vuelve a dormir (no prende el LCD ni cuenta como CONFIRMAR).
  const uint32_t at = msToTicks(50000);
  const WakeState s = sleepingRecord(60000, at);
  WakeDecision d = decideWake(true, s, ResetKind::Crash, at + msToTicks(42000), CALI_1US);
  TEST_ASSERT_EQUAL(WakeCause::RebootWhileSleeping, d.cause);
  TEST_ASSERT_EQUAL_UINT32(42000, d.elapsedMs);
  TEST_ASSERT_EQUAL_UINT32(0, d.errorMs);
  TEST_ASSERT_FALSE(d.wantNtp);
  TEST_ASSERT_EQUAL(WakeCause::RebootWhileSleeping,
                    decideWake(true, s, ResetKind::Software, at + msToTicks(1000), CALI_1US).cause);
  // La resta no cierra (el contador volvio a cero igual): la mitad del tramo, como CONFIRMAR.
  d = decideWake(true, s, ResetKind::Crash, msToTicks(300), CALI_1US);
  TEST_ASSERT_EQUAL(WakeCause::RebootWhileSleeping, d.cause);
  TEST_ASSERT_EQUAL_UINT32(30300, d.elapsedMs);
  TEST_ASSERT_TRUE(d.wantNtp);
  TEST_ASSERT_FALSE(d.errorUnknown);
}

void test_wake_power_on_while_sleeping_wakes_the_screen() {
  // El motivo de CONFIRMAR en light sleep no esta medido: si da 0 (encendido) o 5 (deep sleep
  // awake, mapeado a PowerOn) con la memoria RTC intacta, se despierta igual (reposo 20 s) y la
  // hora se estima como con CONFIRMAR: el tramo a la mitad.
  const WakeState s = sleepingRecord(60000, msToTicks(4000000));
  WakeDecision d = decideWake(true, s, ResetKind::PowerOn, msToTicks(250), CALI_1US);
  TEST_ASSERT_EQUAL(WakeCause::ConfirmWhileSleeping, d.cause);
  TEST_ASSERT_EQUAL_UINT32(30250, d.elapsedMs);
  TEST_ASSERT_EQUAL_UINT32(30000, d.errorMs);
  TEST_ASSERT_FALSE(d.clockDoubtful);
  TEST_ASSERT_TRUE(d.wantNtp);
  // Aunque la resta "cierre" por casualidad, no se usa (como con CONFIRMAR).
  const WakeState low = sleepingRecord(60000, msToTicks(100));
  d = decideWake(true, low, ResetKind::PowerOn, msToTicks(300), CALI_1US);
  TEST_ASSERT_EQUAL(WakeCause::ConfirmWhileSleeping, d.cause);
  TEST_ASSERT_EQUAL_UINT32(30300, d.elapsedMs);
  // Sonando o en el menu, un PowerOn NO es CONFIRMAR (un brownout no confirma ni guarda).
  WakeState ringing = s;
  ringing.mode = DeviceMode::Ringing;
  TEST_ASSERT_EQUAL(WakeCause::ResumeRinging, decideWake(true, ringing, ResetKind::PowerOn, msToTicks(300), CALI_1US).cause);
  WakeState config = s;
  config.mode = DeviceMode::Config;
  TEST_ASSERT_EQUAL(WakeCause::ConfigInterrupted,
                    decideWake(true, config, ResetKind::PowerOn, msToTicks(300), CALI_1US).cause);
  // Watchdog y software dormido siguen volviendo a dormir.
  TEST_ASSERT_EQUAL(WakeCause::RebootWhileSleeping, decideWake(true, s, ResetKind::Software, msToTicks(300), CALI_1US).cause);
}

void test_wake_after_flash_mode_is_doubtful() {
  // `flash` guarda la marca: del modo carga se sale por RST (contador en cero) despues de un
  // tiempo que nadie mide. Hora dudosa y NTP, aunque la parte posterior al reset se mida.
  WakeState s;
  s.mode = DeviceMode::Idle;
  s.clockValid = true;
  s.epochMs = 1790002800000ull;
  s.cali = CALI_1US;
  s.rtcTicks = msToTicks(80000);
  s.flashReboot = true;
  uint8_t bytes[WAKE_STATE_BYTES];
  encodeWakeState(s, bytes);
  WakeState back;
  TEST_ASSERT_TRUE(decodeWakeState(bytes, back));
  TEST_ASSERT_TRUE(back.flashReboot);
  const WakeDecision d = decideWake(true, back, ResetKind::External, msToTicks(300), CALI_1US);
  TEST_ASSERT_EQUAL(WakeCause::AwakeReset, d.cause);
  TEST_ASSERT_EQUAL_UINT64(1790002800300ull, d.epochMs);
  TEST_ASSERT_TRUE(d.errorUnknown);
  TEST_ASSERT_TRUE(d.clockDoubtful);
  TEST_ASSERT_TRUE(d.wantNtp);
  // Sin la marca, el mismo reset despierto es un error de 1 s, sin dudas.
  back.flashReboot = false;
  const WakeDecision plain = decideWake(true, back, ResetKind::External, msToTicks(300), CALI_1US);
  TEST_ASSERT_FALSE(plain.errorUnknown);
  TEST_ASSERT_FALSE(plain.clockDoubtful);
  TEST_ASSERT_FALSE(plain.wantNtp);
  // Sin hora valida no hay nada que marcar.
  back.flashReboot = true;
  back.clockValid = false;
  const WakeDecision noClock = decideWake(true, back, ResetKind::External, msToTicks(300), CALI_1US);
  TEST_ASSERT_FALSE(noClock.clockDoubtful);
  TEST_ASSERT_FALSE(noClock.wantNtp);
}

void test_wake_with_real_calibration_and_counter_wrap() {
  // ~6,35 us por tick; un reinicio por software justo cuando la resta cruza el desborde.
  const uint32_t cali = 26000u;
  const uint32_t at = 0xFFFFFF00u;
  WakeState s = sleepingRecord(60000, at);
  s.cali = cali;
  const uint32_t ticks20s = static_cast<uint32_t>((20ull * 1000000ull * 4096ull) / cali);
  const WakeDecision d = decideWake(true, s, ResetKind::Software, at + ticks20s, cali);
  TEST_ASSERT_EQUAL(WakeCause::RebootWhileSleeping, d.cause);
  TEST_ASSERT_TRUE(d.elapsedMs >= 20000 - 5 && d.elapsedMs <= 20000 + 5);
}

void test_wake_awake_modes_by_reset_kind() {
  WakeState s;
  s.clockValid = true;
  s.epochMs = 1790002800000ull;
  s.cali = CALI_1US;
  s.rtcTicks = msToTicks(80000);
  s.mode = DeviceMode::Ringing;
  // CONFIRMAR (pin RST) sonando: confirmada. El contador volvio a cero: se suma lo que paso
  // desde el reset (lo de antes, < 1 s, se pierde).
  WakeDecision d = decideWake(true, s, ResetKind::External, msToTicks(300), CALI_1US);
  TEST_ASSERT_EQUAL(WakeCause::ConfirmWhileRinging, d.cause);
  TEST_ASSERT_EQUAL_UINT64(1790002800300ull, d.epochMs);
  TEST_ASSERT_EQUAL_UINT32(AWAKE_PERSIST_MS, d.errorMs);
  TEST_ASSERT_FALSE(d.wantNtp);
  TEST_ASSERT_FALSE(d.clockDoubtful);
  // Excepcion o watchdog sonando: NO es una toma, sigue sonando. El contador siguio: la resta.
  d = decideWake(true, s, ResetKind::Crash, msToTicks(80800), CALI_1US);
  TEST_ASSERT_EQUAL(WakeCause::ResumeRinging, d.cause);
  TEST_ASSERT_EQUAL_UINT64(1790002800800ull, d.epochMs);
  TEST_ASSERT_EQUAL(WakeCause::ResumeRinging,
                    decideWake(true, s, ResetKind::Software, msToTicks(80800), CALI_1US).cause);
  TEST_ASSERT_EQUAL(WakeCause::ResumeRinging, decideWake(true, s, ResetKind::PowerOn, msToTicks(80800), CALI_1US).cause);
  s.mode = DeviceMode::Config;
  TEST_ASSERT_EQUAL(WakeCause::ConfirmInConfig,
                    decideWake(true, s, ResetKind::External, msToTicks(300), CALI_1US).cause);
  TEST_ASSERT_EQUAL(WakeCause::ConfigInterrupted,
                    decideWake(true, s, ResetKind::Crash, msToTicks(80800), CALI_1US).cause);
  s.mode = DeviceMode::Idle;
  d = decideWake(true, s, ResetKind::External, msToTicks(300), CALI_1US);
  TEST_ASSERT_EQUAL(WakeCause::AwakeReset, d.cause);
  TEST_ASSERT_EQUAL_UINT32(300, d.elapsedMs);
  TEST_ASSERT_TRUE(d.rtcMeasured);
  // Software: la resta no cierra y el contador no volvio a cero: nada cierra, la hora guardada.
  d = decideWake(true, s, ResetKind::Software, msToTicks(300000), CALI_1US);
  TEST_ASSERT_EQUAL_UINT32(0, d.elapsedMs);
  TEST_ASSERT_FALSE(d.rtcMeasured);
  TEST_ASSERT_EQUAL_UINT64(1790002800000ull, d.epochMs);
  // Y como no se sabe cuanto paso: dudosa y NTP.
  TEST_ASSERT_TRUE(d.errorUnknown);
  TEST_ASSERT_TRUE(d.clockDoubtful);
  TEST_ASSERT_TRUE(d.wantNtp);
}

// --- cuanto dormir (light sleep) ---------------------------------------------------------------

static const uint32_t SEG = 60000;  // tramo maximo

void test_plan_light_sleep_segments() {
  // Toma en 10 min: tramos de 60 s (sin purpose de la toma hasta el ultimo).
  SleepPlan p = planLightSleep(600000, NO_TARGET, SEG, 300);
  TEST_ASSERT_TRUE(p.sleep);
  TEST_ASSERT_EQUAL_UINT32(SEG, p.sleepMs);
  TEST_ASSERT_EQUAL(SleepPurpose::Segment, p.purpose);
  TEST_ASSERT_EQUAL_UINT32(600000, p.targetMs);
  // Toma en 20 s: el tramo termina en la toma.
  p = planLightSleep(20000, NO_TARGET, SEG, 300);
  TEST_ASSERT_EQUAL_UINT32(20000, p.sleepMs);
  TEST_ASSERT_EQUAL(SleepPurpose::Dose, p.purpose);
  // NTP antes que la toma.
  p = planLightSleep(50000, 30000, SEG, 300);
  TEST_ASSERT_EQUAL_UINT32(30000, p.sleepMs);
  TEST_ASSERT_EQUAL(SleepPurpose::Ntp, p.purpose);
  // Empate: la toma primero.
  TEST_ASSERT_EQUAL(SleepPurpose::Dose, planLightSleep(30000, 30000, SEG, 300).purpose);
  // Nada pendiente: tramos de tope igual (la hora se sigue midiendo).
  p = planLightSleep(NO_TARGET, NO_TARGET, SEG, 300);
  TEST_ASSERT_TRUE(p.sleep);
  TEST_ASSERT_EQUAL_UINT32(SEG, p.sleepMs);
  TEST_ASSERT_EQUAL(SleepPurpose::Segment, p.purpose);
  // Encima (o ya vencido): no conviene dormir.
  TEST_ASSERT_FALSE(planLightSleep(200, NO_TARGET, SEG, 300).sleep);
  TEST_ASSERT_FALSE(planLightSleep(NO_TARGET, 0, SEG, 300).sleep);
  TEST_ASSERT_FALSE(planLightSleep(NO_TARGET, NO_TARGET, 0, 300).sleep);
  TEST_ASSERT_EQUAL_UINT32(NO_TARGET, subtractMs(NO_TARGET, 5));
  TEST_ASSERT_EQUAL_UINT32(0, subtractMs(4, 5));
}

void test_woke_by_button() {
  TEST_ASSERT_FALSE(wokeByButton(true, 60000, 60010, false));  // el tiempo
  TEST_ASSERT_FALSE(wokeByButton(true, 60000, 59700, false));  // un poco antes: sigue siendo el tiempo
  TEST_ASSERT_FALSE(wokeByButton(true, 60000, 59100, false));  // ~1,5 % antes (medido en la placa): tiempo
  TEST_ASSERT_FALSE(wokeByButton(true, 120000, 118300, false));  // tramo largo, mismo porcentaje: tiempo
  TEST_ASSERT_TRUE(wokeByButton(true, 60000, 12000, false));   // mucho antes: DIA/HORA
  TEST_ASSERT_TRUE(wokeByButton(true, 60000, 60000, true));    // boton abajo
  TEST_ASSERT_FALSE(wokeByButton(false, 60000, 0, false));     // no durmio: no es un boton
}

// --- pilas -------------------------------------------------------------------------------------

void test_battery_percent_table_and_interpolation() {
  // Puntos de la tabla (por celda x 3).
  TEST_ASSERT_EQUAL_UINT8(100, batteryPercent(4650));
  TEST_ASSERT_EQUAL_UINT8(90, batteryPercent(4500));
  TEST_ASSERT_EQUAL_UINT8(80, batteryPercent(4350));
  TEST_ASSERT_EQUAL_UINT8(65, batteryPercent(4200));
  TEST_ASSERT_EQUAL_UINT8(50, batteryPercent(4050));
  TEST_ASSERT_EQUAL_UINT8(35, batteryPercent(3900));
  TEST_ASSERT_EQUAL_UINT8(20, batteryPercent(3750));
  TEST_ASSERT_EQUAL_UINT8(10, batteryPercent(3600));
  TEST_ASSERT_EQUAL_UINT8(5, batteryPercent(3450));
  TEST_ASSERT_EQUAL_UINT8(0, batteryPercent(3300));
  // Fuera de la tabla.
  TEST_ASSERT_EQUAL_UINT8(100, batteryPercent(4800));
  TEST_ASSERT_EQUAL_UINT8(0, batteryPercent(3000));
  TEST_ASSERT_EQUAL_UINT8(0, batteryPercent(0));
  // Interpolacion: 1,425 V por celda (4275) = mitad entre 80 y 65 = 72,5 -> 73.
  TEST_ASSERT_EQUAL_UINT8(73, batteryPercent(4275));
  // 1,52 V por celda (4560): 90 + 10 * 60/150 = 94.
  TEST_ASSERT_EQUAL_UINT8(94, batteryPercent(4560));
  // 1,325 V (3975): entre 35 y 50 = 42,5 -> 43.
  TEST_ASSERT_EQUAL_UINT8(43, batteryPercent(3975));
  // Monotono en todo el rango.
  uint8_t prev = 0;
  for (uint16_t mv = 3000; mv <= 4900; mv += 5) {
    const uint8_t p = batteryPercent(mv);
    TEST_ASSERT_TRUE(p >= prev);
    prev = p;
  }
}

void test_battery_rows() {
  char row[ROW_CAP];
  TEST_ASSERT_TRUE(batteryRow(4400, 4900, 20, row, sizeof(row)));
  TEST_ASSERT_EQUAL_STRING("Pilas 83%", row);
  TEST_ASSERT_TRUE(batteryRow(5009, 4900, 20, row, sizeof(row)));  // USB: ~466 cuentas
  TEST_ASSERT_EQUAL_STRING("Enchufado", row);
  TEST_ASSERT_TRUE(batteryRow(4900, 4900, 20, row, sizeof(row)));  // justo 4,9 V: pilas nuevas
  TEST_ASSERT_EQUAL_STRING("Pilas 100%", row);
  TEST_ASSERT_TRUE(batteryRow(3750, 4900, 20, row, sizeof(row)));  // 20 %: bajas
  TEST_ASSERT_EQUAL_STRING("PILAS BAJAS 20%", row);
  TEST_ASSERT_TRUE(batteryRow(3690, 4900, 20, row, sizeof(row)));
  TEST_ASSERT_EQUAL_STRING("PILAS BAJAS 16%", row);
  TEST_ASSERT_TRUE(strlen(row) <= LCD_COLS);
  TEST_ASSERT_TRUE(batteryRow(3000, 4900, 20, row, sizeof(row)));
  TEST_ASSERT_EQUAL_STRING("PILAS BAJAS 0%", row);
  TEST_ASSERT_TRUE(batteryRow(3800, 4900, 20, row, sizeof(row)));  // 25 %
  TEST_ASSERT_EQUAL_STRING("Pilas 25%", row);
  // Sin lectura: no hay fila.
  TEST_ASSERT_FALSE(batteryRow(0, 4900, 20, row, sizeof(row)));
  TEST_ASSERT_EQUAL_STRING("", row);
  TEST_ASSERT_FALSE(batteryRow(999, 4900, 20, row, sizeof(row)));
  TEST_ASSERT_EQUAL(BatteryState::Unknown, batteryState(999, 4900, 20));
  TEST_ASSERT_EQUAL(BatteryState::Usb, batteryState(4901, 4900, 20));
  TEST_ASSERT_EQUAL(BatteryState::Ok, batteryState(4000, 4900, 20));
  TEST_ASSERT_EQUAL(BatteryState::Low, batteryState(3700, 4900, 20));
}

// "Enchufado" con histeresis (28/10): entra con > 4900, sale recien con < 4850.
void test_battery_usb_hysteresis() {
  const uint16_t IN = cfg::BATTERY_USB_MV;
  const uint16_t OUT = cfg::BATTERY_USB_EXIT_MV;
  TEST_ASSERT_EQUAL_UINT16(4900, IN);
  TEST_ASSERT_EQUAL_UINT16(4850, OUT);
  // Sin USB antes: igual que sin histeresis.
  TEST_ASSERT_EQUAL(BatteryState::Ok, batteryState(4900, IN, OUT, false, 20));
  TEST_ASSERT_EQUAL(BatteryState::Ok, batteryState(4880, IN, OUT, false, 20));
  TEST_ASSERT_EQUAL(BatteryState::Usb, batteryState(4901, IN, OUT, false, 20));
  // Con USB antes: sigue hasta bajar de 4850.
  TEST_ASSERT_EQUAL(BatteryState::Usb, batteryState(4900, IN, OUT, true, 20));
  TEST_ASSERT_EQUAL(BatteryState::Usb, batteryState(4850, IN, OUT, true, 20));
  TEST_ASSERT_EQUAL(BatteryState::Ok, batteryState(4849, IN, OUT, true, 20));
  // Lectura invalida o pilas bajas: lo de siempre, aunque antes estuviera enchufado.
  TEST_ASSERT_EQUAL(BatteryState::Unknown, batteryState(999, IN, OUT, true, 20));
  TEST_ASSERT_EQUAL(BatteryState::Low, batteryState(3700, IN, OUT, true, 20));
  // Sin la franja (exit == usb, wasUsb false) es la funcion vieja en todo el rango.
  for (uint32_t mv = 0; mv <= 6000; mv += 7) {
    const uint16_t v = static_cast<uint16_t>(mv);
    TEST_ASSERT_EQUAL(batteryState(v, IN, 20), batteryState(v, IN, IN, false, 20));
  }

  // Lo que hace el controlador (readBattery): guardar si quedo en Usb y pasarlo la proxima vez.
  // Una tension que oscila entre 4870 y 4910 no hace saltar la pantalla una vez enchufado.
  const uint16_t walk[] = {4880, 4910, 4870, 4895, 4860, 4905, 4851, 4850, 4849, 4890, 4899, 4901};
  const BatteryState expect[] = {BatteryState::Ok,  BatteryState::Usb, BatteryState::Usb, BatteryState::Usb,
                                 BatteryState::Usb, BatteryState::Usb, BatteryState::Usb, BatteryState::Usb,
                                 BatteryState::Ok,  BatteryState::Ok,  BatteryState::Ok,  BatteryState::Usb};
  bool usb = false;
  char row[ROW_CAP];
  for (size_t i = 0; i < sizeof(walk) / sizeof(walk[0]); i += 1) {
    const BatteryState st = batteryState(walk[i], IN, OUT, usb, 20);
    TEST_ASSERT_EQUAL_MESSAGE(expect[i], st, "paso de la caminata");
    usb = st == BatteryState::Usb;
    // Con el estado ya actualizado, la fila (y el evento de pilas) dicen lo mismo.
    TEST_ASSERT_EQUAL(st, batteryState(walk[i], IN, OUT, usb, 20));
    TEST_ASSERT_TRUE(batteryRow(walk[i], IN, OUT, usb, 20, row, sizeof(row)));
    TEST_ASSERT_EQUAL_STRING(usb ? "Enchufado" : "Pilas 100%", row);
  }
  // Fila sin lectura: false y vacia.
  TEST_ASSERT_FALSE(batteryRow(500, IN, OUT, true, 20, row, sizeof(row)));
  TEST_ASSERT_EQUAL_STRING("", row);
  TEST_ASSERT_TRUE(batteryRow(3690, IN, OUT, true, 20, row, sizeof(row)));
  TEST_ASSERT_EQUAL_STRING("PILAS BAJAS 16%", row);
}

// `cal <mV>`: factor dentro de 8.0..13.0 mV/cuenta; si no, no se toca nada.
void test_battery_calibration_factor() {
  float f = 99.0f;
  TEST_ASSERT_TRUE(calibrationFactor(4515, 420, adc::MV_PER_COUNT_MIN, adc::MV_PER_COUNT_MAX, f));
  TEST_ASSERT_FLOAT_WITHIN(0.0005f, 10.75f, f);
  // Bordes incluidos.
  TEST_ASSERT_TRUE(calibrationFactor(3200, 400, 8.0f, 13.0f, f));
  TEST_ASSERT_FLOAT_WITHIN(0.0001f, 8.0f, f);
  TEST_ASSERT_TRUE(calibrationFactor(5200, 400, 8.0f, 13.0f, f));
  TEST_ASSERT_FLOAT_WITHIN(0.0001f, 13.0f, f);
  // Fuera de rango: false y f queda como estaba.
  f = 42.0f;
  TEST_ASSERT_FALSE(calibrationFactor(3196, 400, 8.0f, 13.0f, f));   // 7.99
  TEST_ASSERT_FALSE(calibrationFactor(5204, 400, 8.0f, 13.0f, f));   // 13.01
  TEST_ASSERT_FALSE(calibrationFactor(450, 420, 8.0f, 13.0f, f));    // escribieron V, no mV
  TEST_ASSERT_FALSE(calibrationFactor(45000, 420, 8.0f, 13.0f, f));  // un cero de mas
  TEST_ASSERT_FALSE(calibrationFactor(4500, 0, 8.0f, 13.0f, f));     // A0 en 0
  TEST_ASSERT_FALSE(calibrationFactor(0, 420, 8.0f, 13.0f, f));
  TEST_ASSERT_FALSE(calibrationFactor(4500, 1, 8.0f, 13.0f, f));     // A0 suelto
  TEST_ASSERT_FLOAT_WITHIN(0.0001f, 42.0f, f);
  // El calculo esta dentro del rango (cal reset vuelve a el).
  TEST_ASSERT_TRUE(adc::MV_PER_COUNT >= adc::MV_PER_COUNT_MIN && adc::MV_PER_COUNT <= adc::MV_PER_COUNT_MAX);
}

// --- borrador del modo de configuracion --------------------------------------------------------

void test_draft_diff_apply_roundtrip() {
  AlarmSet original;
  original.add(makeAlarm(1, 8, 0, ALL_DAYS_MASK, "ENALAPRIL Blanca"));
  original.add(makeAlarm(2, 20, 0, ALL_DAYS_MASK, "rosa"));
  original.add(makeAlarm(3, 13, 0, WEEKDAYS_MASK, "Pastilla"));
  AlarmSet edited = original;
  edited.remove(2);
  Alarm changed = original.alarms[original.find(3)];
  changed.minute = 30;
  snprintf(changed.label, sizeof(changed.label), "LOSARTAN Roja");
  edited.replace(changed);
  edited.add(makeAlarm(30000, 22, 15, WEEKEND_MASK, "AB Celeste"));
  ConfigDraft d;
  d.nextProvisionalId = 30001;
  d.timeStaged = true;
  d.time.year = 2026;
  d.time.month = 10;
  d.time.day = 28;
  d.time.hour = 9;
  d.time.minute = 41;
  d.stagedAtMonoMs = 12345;
  d.enteredUtc = 1793185200u;
  TEST_ASSERT_TRUE(buildDraft(original, edited, d));
  TEST_ASSERT_EQUAL_UINT8(2, d.upsertCount);  // la 3 cambiada y la nueva
  TEST_ASSERT_EQUAL_UINT8(1, d.deleteCount);
  uint8_t bytes[DRAFT_BYTES];
  TEST_ASSERT_TRUE(encodeDraft(d, bytes));
  ConfigDraft back;
  TEST_ASSERT_TRUE(decodeDraft(bytes, back));
  TEST_ASSERT_TRUE(back.timeStaged);
  TEST_ASSERT_EQUAL_INT32(2026, back.time.year);
  TEST_ASSERT_EQUAL_UINT8(41, back.time.minute);
  TEST_ASSERT_EQUAL_UINT32(12345, back.stagedAtMonoMs);
  TEST_ASSERT_EQUAL_UINT32(1793185200u, back.enteredUtc);
  TEST_ASSERT_EQUAL_UINT16(30001, back.nextProvisionalId);
  TEST_ASSERT_FALSE(back.partial);
  TEST_ASSERT_EQUAL_UINT8(0, back.reject);
  // Parcial y edicion rechazada viajan en el encabezado.
  ConfigDraft flagged = d;
  flagged.partial = true;
  flagged.reject = static_cast<uint8_t>(MenuReject::Conflict);
  uint8_t fbytes[DRAFT_BYTES];
  TEST_ASSERT_TRUE(encodeDraft(flagged, fbytes));
  ConfigDraft fback;
  TEST_ASSERT_TRUE(decodeDraft(fbytes, fback));
  TEST_ASSERT_TRUE(fback.partial);
  TEST_ASSERT_EQUAL_UINT8(static_cast<uint8_t>(MenuReject::Conflict), fback.reject);
  TEST_ASSERT_TRUE(fback.timeStaged);
  AlarmSet applied;
  applyDraft(original, back, applied);
  edited.sortByTime();
  TEST_ASSERT_EQUAL_UINT8(edited.count, applied.count);
  for (uint8_t i = 0; i < applied.count; i += 1) TEST_ASSERT_TRUE(sameAlarm(edited.alarms[i], applied.alarms[i]));
  // Un bit cambiado: se descarta.
  bytes[30] ^= 0x01;
  TEST_ASSERT_FALSE(decodeDraft(bytes, back));
}

void test_draft_without_changes_and_overflow() {
  AlarmSet original;
  original.add(makeAlarm(1, 8, 0, ALL_DAYS_MASK));
  ConfigDraft d;
  TEST_ASSERT_TRUE(buildDraft(original, original, d));
  TEST_ASSERT_FALSE(d.hasAlarmChanges());
  // Diez alarmas nuevas con etiquetas de 24: no entran en la memoria RTC.
  AlarmSet big = original;
  for (uint16_t i = 0; i < 10; i += 1) {
    big.add(makeAlarm(static_cast<uint16_t>(30000 + i), static_cast<uint8_t>(i), 0, 1, "ABCDEFGHIJKLMNOPQRSTUVWX"));
  }
  TEST_ASSERT_TRUE(buildDraft(original, big, d));
  uint8_t bytes[DRAFT_BYTES];
  TEST_ASSERT_FALSE(encodeDraft(d, bytes));
  // Seis si entran.
  AlarmSet six = original;
  for (uint16_t i = 0; i < 6; i += 1) {
    six.add(makeAlarm(static_cast<uint16_t>(30000 + i), static_cast<uint8_t>(i), 0, 1, "ABCDEFGHIJKLMNOPQRSTUVWX"));
  }
  TEST_ASSERT_TRUE(buildDraft(original, six, d));
  TEST_ASSERT_TRUE(encodeDraft(d, bytes));
  // Mas de 10 altas: ni siquiera se arma.
  AlarmSet many = original;
  for (uint16_t i = 0; i < 11; i += 1) many.add(makeAlarm(static_cast<uint16_t>(30000 + i), static_cast<uint8_t>(i), 0, 1, "A"));
  TEST_ASSERT_FALSE(buildDraft(original, many, d));
}

// CONFIRMAR con la hora fijada en el menu: lo de antes del ultimo persistState se suma; si la
// hora se fijo DESPUES de ese guardado (menos de 1 s antes del reset), no resta en uint32.
void test_draft_staged_elapsed_after_confirm() {
  // Normal: fijada a los 1000 ms, guardado a los 1500, 300 ms medidos despues del reset.
  TEST_ASSERT_EQUAL_UINT64(800u, stagedElapsedMs(300u, 1500u, 1000u));
  // Fijada despues del ultimo guardado: 0 de ese tramo, no ~4,29e9 (reloj ~49,7 dias adelante).
  TEST_ASSERT_EQUAL_UINT64(0u, stagedElapsedMs(0u, 1000u, 1500u));
  TEST_ASSERT_EQUAL_UINT64(250u, stagedElapsedMs(250u, 1000u, 1500u));
  // Fijada al guardar (SaveExit): solo lo medido.
  TEST_ASSERT_EQUAL_UINT64(250u, stagedElapsedMs(250u, 1000u, STAGED_AT_SAVE));
  // A traves del desborde del mono truncado a uint32.
  TEST_ASSERT_EQUAL_UINT64(20u, stagedElapsedMs(0u, 10u, 0xFFFFFFF6u));
}

// --- historial ---------------------------------------------------------------------------------

static HistoryEntry entry(uint32_t s, uint32_t t, uint16_t id, const char* label) {
  HistoryEntry e;
  e.scheduledUtc = s;
  e.takenUtc = t;
  e.alarmId = id;
  snprintf(e.label, sizeof(e.label), "%s", label);
  return e;
}

void test_history_record_upsert_and_cap() {
  HistoryLog h;
  const uint32_t t0 = localUtc(2026, 10, 28, 8, 0);
  TEST_ASSERT_TRUE(h.record(entry(t0, 0, 1, "ENALAPRIL Blanca")));  // missed: NO TOMADA
  TEST_ASSERT_FALSE(h.record(entry(t0, 0, 1, "ENALAPRIL Blanca")));  // igual: no se reescribe
  TEST_ASSERT_TRUE(h.record(entry(t0, t0 + 1200, 1, "ENALAPRIL Blanca")));  // la tomo despues
  TEST_ASSERT_EQUAL_UINT8(1, h.count());
  TEST_ASSERT_EQUAL_UINT32(t0 + 1200, h.newest(0).takenUtc);
  TEST_ASSERT_FALSE(h.record(entry(t0, 0, 1, "ENALAPRIL Blanca")));  // tomada no vuelve atras
  for (uint32_t i = 1; i <= 35; i += 1) h.record(entry(t0 + i * 3600u, 0, 2, "x"));
  TEST_ASSERT_EQUAL_UINT8(HISTORY_MAX, h.count());
  TEST_ASSERT_EQUAL_UINT32(t0 + 35u * 3600u, h.newest(0).scheduledUtc);
  TEST_ASSERT_EQUAL_UINT32(t0 + 6u * 3600u, h.newest(HISTORY_MAX - 1).scheduledUtc);
}

void test_history_file_roundtrip_and_broken_lines() {
  HistoryLog h;
  const uint32_t t0 = localUtc(2026, 10, 28, 8, 0);
  h.record(entry(t0, t0 + 180, 1, "di \"ok\" \\"));
  h.record(entry(t0 + 43200, 0, 2, "LOSARTAN Roja"));
  char buf[HISTORY_FILE_MAX];
  const size_t n = h.write(buf, sizeof(buf));
  TEST_ASSERT_TRUE(n > 0);
  char line[HISTORY_LINE_MAX];
  TEST_ASSERT_TRUE(historyLine(entry(t0, 0, 2, "LOSARTAN Roja"), line, sizeof(line)) > 0);
  TEST_ASSERT_EQUAL_STRING("{\"s\":1793185200,\"t\":0,\"i\":2,\"n\":\"LOSARTAN Roja\"}", line);
  // Una linea cortada (escritura interrumpida) y basura en el medio se saltean.
  char text[HISTORY_FILE_MAX + 64];
  snprintf(text, sizeof(text), "basura\n%s{\"s\":5,\"t\":0,\"i\":1,\"n\":\"cort", buf);
  HistoryLog back;
  back.parse(text, strlen(text));
  TEST_ASSERT_EQUAL_UINT8(2, back.count());
  TEST_ASSERT_EQUAL_STRING("di \"ok\" \\", back.newest(1).label);
  TEST_ASSERT_EQUAL_UINT32(t0 + 180, back.newest(1).takenUtc);
  TEST_ASSERT_EQUAL_UINT16(2, back.newest(0).alarmId);
  TEST_ASSERT_FALSE(back.newest(0).taken());
  // Lleno: 30 lineas largas entran en el archivo.
  HistoryLog full;
  for (uint32_t i = 0; i < HISTORY_MAX; i += 1) {
    full.record(entry(t0 + i * 60u, t0 + i * 60u + 59u, 32767, "\"\"\"\"\"\"\"\"\"\"\"\"\"\"\"\"\"\"\"\"\"\"\"\""));
  }
  static char big[HISTORY_FILE_MAX];
  TEST_ASSERT_TRUE(full.write(big, sizeof(big)) > 0);
}

void test_history_rows() {
  const uint32_t t0 = localUtc(2026, 10, 28, 8, 0);  // miercoles
  char r0[ROW_CAP];
  char r1[ROW_CAP];
  historyRows(entry(t0, t0 + 180, 1, "ENALAPRIL Blanca"), TZ_AR, r0, r1, ROW_CAP);
  TEST_ASSERT_EQUAL_STRING("Mi 28/10 08:00", r0);
  TEST_ASSERT_EQUAL_STRING("OK 08:03 ENALAPR", r1);
  historyRows(entry(t0 + 12u * 3600u, 0, 1, "x"), TZ_AR, r0, r1, ROW_CAP);
  TEST_ASSERT_EQUAL_STRING("Mi 28/10 20:00", r0);
  TEST_ASSERT_EQUAL_STRING("NO TOMADA x", r1);
  historyRows(entry(t0, 0, 1, "ENALAPRIL Blanca"), TZ_AR, r0, r1, ROW_CAP);
  TEST_ASSERT_EQUAL_STRING("NO TOMADA ENALAP", r1);  // con el nombre, recortado a 16
  historyRows(entry(t0, 0, 1, ""), TZ_AR, r0, r1, ROW_CAP);
  TEST_ASSERT_EQUAL_STRING("NO TOMADA", r1);
  lastDoseRow(entry(t0, t0 + 180, 1, "x"), TZ_AR, r0, ROW_CAP);
  TEST_ASSERT_EQUAL_STRING("Tomo Mi 08:03", r0);
  lastDoseRow(entry(t0, 0, 1, "x"), TZ_AR, r0, ROW_CAP);
  TEST_ASSERT_EQUAL_STRING("No tomo Mi 08:00", r0);
}

// --- pantallas -----------------------------------------------------------------------------------

void test_countdown_texts() {
  char out[16];
  countdownText(0, out, sizeof(out));
  TEST_ASSERT_EQUAL_STRING("1m", out);
  countdownText(299, out, sizeof(out));
  TEST_ASSERT_EQUAL_STRING("5m", out);
  countdownText(300, out, sizeof(out));
  TEST_ASSERT_EQUAL_STRING("5m", out);
  countdownText(2u * 3600u + 14u * 60u + 30u, out, sizeof(out));
  TEST_ASSERT_EQUAL_STRING("2h15m", out);
  countdownText(10u * 3600u + 5u * 60u, out, sizeof(out));
  TEST_ASSERT_EQUAL_STRING("10h05m", out);
  countdownText(27u * 3600u, out, sizeof(out));
  TEST_ASSERT_EQUAL_STRING("1d 3h", out);
}

void test_idle_next_row_with_countdown() {
  char row[ROW_CAP];
  idleNextRow(nullptr, 0, localUtc(2026, 10, 28, 8, 5), TZ_AR, row, sizeof(row));
  TEST_ASSERT_EQUAL_STRING("Sin alarmas", row);
  Alarm set[1] = {makeAlarm(1, 8, 0, ALL_DAYS_MASK)};
  idleNextRow(set, 1, localUtc(2026, 10, 28, 7, 55), TZ_AR, row, sizeof(row));
  TEST_ASSERT_EQUAL_STRING("Prox 08:00 5m", row);
  idleNextRow(set, 1, localUtc(2026, 10, 28, 5, 45), TZ_AR, row, sizeof(row));
  TEST_ASSERT_EQUAL_STRING("Prox 08:00 2h15m", row);
  idleNextRow(set, 1, localUtc(2026, 10, 27, 21, 55), TZ_AR, row, sizeof(row));
  TEST_ASSERT_EQUAL_STRING("08:00 en 10h05m", row);
  Alarm weekly[1] = {makeAlarm(2, 8, 0, 0x02)};  // martes
  idleNextRow(weekly, 1, localUtc(2026, 10, 26, 5, 0), TZ_AR, row, sizeof(row));  // lunes
  TEST_ASSERT_EQUAL_STRING("Prox 08:00 1d 3h", row);
  TEST_ASSERT_TRUE(strlen(row) <= LCD_COLS);
}

void test_idle_next_row_follows_the_cursor() {
  // La toma de las 08:00 sono (reloj adelantado ~30 s tras un CONFIRMAR dormido) y quedo
  // atendida; NTP atrasa el reloj a las 07:59:30. La proxima es la de manana, no la ya tomada.
  char row[ROW_CAP];
  Alarm set[1] = {makeAlarm(1, 8, 0, ALL_DAYS_MASK)};
  const uint32_t dose = localUtc(2026, 10, 28, 8, 0);
  const uint32_t now = localUtc(2026, 10, 28, 7, 59) + 30;
  idleNextRow(set, 1, now, dose, 1, TZ_AR, row, sizeof(row));
  TEST_ASSERT_EQUAL_STRING("Prox 08:00 1d 0h", row);
  // Sin cursor adelante (lo normal): desde ahora.
  idleNextRow(set, 1, now, dose - 86400u, 1, TZ_AR, row, sizeof(row));
  TEST_ASSERT_EQUAL_STRING("Prox 08:00 1m", row);
  idleNextRow(set, 1, now, 0, 0, TZ_AR, row, sizeof(row));
  TEST_ASSERT_EQUAL_STRING("Prox 08:00 1m", row);
}

void test_ring_rows_and_label_pages() {
  char row[ROW_CAP];
  ringRow0(localUtc(2026, 10, 28, 8, 0), TZ_AR, row, sizeof(row));
  TEST_ASSERT_EQUAL_STRING("08:00 Mi 28/10", row);
  TEST_ASSERT_EQUAL_UINT8(1, labelPage("ENALAPRIL Blanca", 0, row, sizeof(row)));
  TEST_ASSERT_EQUAL_STRING("ENALAPRIL Blanca", row);
  TEST_ASSERT_EQUAL_UINT8(2, labelPage("ABCDEFGHIJKL Amarilla", 0, row, sizeof(row)));
  TEST_ASSERT_EQUAL_STRING("ABCDEFGHIJKL", row);
  TEST_ASSERT_EQUAL_UINT8(2, labelPage("ABCDEFGHIJKL Amarilla", 1, row, sizeof(row)));
  TEST_ASSERT_EQUAL_STRING("Amarilla", row);
  TEST_ASSERT_EQUAL_UINT8(1, labelPage("una etiqueta muy larga", 1, row, sizeof(row)));
  TEST_ASSERT_EQUAL_STRING("una etiqueta muy", row);
}

// --- menu: nombre, color e historial ---------------------------------------------------------------

static void press(ConfigMenu& m, MenuInput in, int times = 1) {
  for (int i = 0; i < times; i += 1) m.input(in);
}

void test_menu_name_and_color_for_new_alarm() {
  AlarmSet set;
  ConfigMenu m;
  MenuScreen s;
  m.begin(set, localUtc(2026, 10, 28, 10, 0), TZ_AR, 30000, 10);
  press(m, MenuInput::Select);  // lista
  press(m, MenuInput::Select);  // + Nueva
  press(m, MenuInput::Select, 3);  // hora, minutos, dias -> nombre
  m.render(s);
  TEST_ASSERT_EQUAL_STRING("Nombre", s.row0);
  TEST_ASSERT_EQUAL_STRING("<fin", s.row1);
  m.setUiMs(cfg::LABEL_PAGE_MS);  // antes alternaba con "D+H 2s = listo": ahora queda el titulo
  m.render(s);
  TEST_ASSERT_EQUAL_STRING("Nombre", s.row0);
  m.setUiMs(0);
  press(m, MenuInput::Next);  // A
  press(m, MenuInput::Select);
  press(m, MenuInput::Next, 2);  // B
  m.render(s);
  TEST_ASSERT_EQUAL_STRING("AB", s.row1);
  TEST_ASSERT_EQUAL_INT8(1, s.cursorCol);
  press(m, MenuInput::Select);
  press(m, MenuInput::Select);  // "fin": termina el nombre
  m.render(s);
  TEST_ASSERT_EQUAL_STRING("Color", s.row0);
  TEST_ASSERT_EQUAL_STRING("> Sin color", s.row1);
  press(m, MenuInput::Next, 2);  // Sin color -> Blanca -> Rosa
  m.render(s);
  TEST_ASSERT_EQUAL_STRING("> Rosa", s.row1);
  press(m, MenuInput::Select);  // -> accion
  press(m, MenuInput::Select);  // Guardar
  TEST_ASSERT_EQUAL_UINT8(1, m.alarms().count);
  TEST_ASSERT_EQUAL_STRING("AB Rosa", m.alarms().alarms[0].label);
}

void test_menu_name_hold_finishes_and_untouched_label_survives() {
  AlarmSet set;
  set.add(makeAlarm(1, 8, 0, ALL_DAYS_MASK, "Losartan 50mg x rosa"));
  ConfigMenu m;
  MenuScreen s;
  m.begin(set, 0, TZ_AR, 30000, 10);
  press(m, MenuInput::Select);     // lista
  press(m, MenuInput::Select);     // editar
  press(m, MenuInput::Select, 3);  // -> nombre
  m.render(s);
  TEST_ASSERT_EQUAL_STRING("LOSARTAN 50M", s.row1);  // el editor muestra hasta 12 en mayuscula
  press(m, MenuInput::Finish);     // DIA+HORA 2 s: termina sin tocar
  press(m, MenuInput::Select);     // color sin tocar
  press(m, MenuInput::Select);     // Guardar
  TEST_ASSERT_EQUAL_STRING("Losartan 50mg x rosa", m.alarms().alarms[0].label);  // intacta
  // Cambiar solo el color conserva el nombre tal cual vino (sin recortar ni mayusculas).
  press(m, MenuInput::Select);     // editar de nuevo
  press(m, MenuInput::Select, 3);
  press(m, MenuInput::Finish);
  press(m, MenuInput::Prev);       // Rosa -> Blanca
  press(m, MenuInput::Select);
  press(m, MenuInput::Select);
  TEST_ASSERT_EQUAL_STRING("Losartan 50mg x Blanca", m.alarms().alarms[0].label);
  TEST_ASSERT_TRUE(m.alarmsDirty());
  // Tocar el nombre si lo rearma con el del editor (mayusculas, hasta 12).
  press(m, MenuInput::Select);
  press(m, MenuInput::Select, 3);
  press(m, MenuInput::Next);       // L -> M
  press(m, MenuInput::Finish);
  press(m, MenuInput::Select);
  press(m, MenuInput::Select);
  TEST_ASSERT_EQUAL_STRING("MOSARTAN 50M Blanca", m.alarms().alarms[0].label);
}

void test_menu_quick_save_while_typing_the_name() {
  // CONFIRMAR (SaveExit sobre la copia del menu) a mitad del nombre: lo que se ve se guarda.
  AlarmSet set;
  ConfigMenu m;
  m.begin(set, localUtc(2026, 10, 28, 10, 0), TZ_AR, 30000, 10);
  press(m, MenuInput::Select);
  press(m, MenuInput::Select);
  press(m, MenuInput::Select, 3);
  press(m, MenuInput::Next, 3);  // C
  ConfigMenu copy = m;
  TEST_ASSERT_EQUAL(MenuResult::ExitSave, copy.input(MenuInput::SaveExit));
  TEST_ASSERT_EQUAL_STRING("C", copy.alarms().alarms[0].label);
  TEST_ASSERT_EQUAL_UINT16(30001, copy.nextProvisionalId());
  TEST_ASSERT_EQUAL_UINT8(0, m.alarms().count);  // el menu real no cambio
}

void test_menu_confirm_on_untouched_new_alarm_creates_nothing() {
  // "+ Nueva" y CONFIRMAR enseguida (para salir): no aparece una alarma de 08:00 todos los dias.
  AlarmSet set;
  ConfigMenu m;
  m.begin(set, localUtc(2026, 10, 28, 10, 0), TZ_AR, 30000, 10);
  press(m, MenuInput::Select);  // lista
  press(m, MenuInput::Select);  // + Nueva
  ConfigMenu copy = m;
  TEST_ASSERT_EQUAL(MenuResult::ExitDiscard, copy.input(MenuInput::SaveExit));
  TEST_ASSERT_EQUAL_UINT8(0, copy.alarms().count);
  // Con algo tocado, si se guarda.
  press(m, MenuInput::Next);  // 08 -> 09
  copy = m;
  TEST_ASSERT_EQUAL(MenuResult::ExitSave, copy.input(MenuInput::SaveExit));
  TEST_ASSERT_EQUAL_UINT8(1, copy.alarms().count);
  TEST_ASSERT_EQUAL_UINT8(9, copy.alarms().alarms[0].hour);
}

void test_menu_confirm_respects_delete_and_cancel() {
  AlarmSet set;
  set.add(makeAlarm(1, 8, 0, ALL_DAYS_MASK, "ENALAPRIL Blanca"));
  ConfigMenu m;
  m.begin(set, localUtc(2026, 10, 28, 10, 0), TZ_AR, 30000, 10);
  press(m, MenuInput::Select);     // lista
  press(m, MenuInput::Select);     // editar la 1
  press(m, MenuInput::Next);       // 08 -> 09 (sin confirmar)
  press(m, MenuInput::Select, 3);  // -> nombre
  press(m, MenuInput::Finish);     // -> color
  press(m, MenuInput::Select);     // -> accion
  press(m, MenuInput::Next);       // > Borrar
  ConfigMenu copy = m;
  TEST_ASSERT_EQUAL(MenuResult::ExitSave, copy.input(MenuInput::SaveExit));
  TEST_ASSERT_EQUAL_UINT8(0, copy.alarms().count);  // CONFIRMAR borra
  press(m, MenuInput::Next);       // > Cancelar
  copy = m;
  TEST_ASSERT_EQUAL(MenuResult::ExitDiscard, copy.input(MenuInput::SaveExit));
  TEST_ASSERT_EQUAL_UINT8(8, copy.alarms().alarms[0].hour);  // la edicion no se guardo
}

void test_menu_confirm_reports_what_it_could_not_save() {
  AlarmSet set;
  set.add(makeAlarm(1, 8, 0, ALL_DAYS_MASK));
  ConfigMenu m;
  m.begin(set, localUtc(2026, 10, 28, 10, 0), TZ_AR, 30000, 10);
  press(m, MenuInput::Select);  // lista
  press(m, MenuInput::Next);    // + Nueva
  press(m, MenuInput::Select);  // 08:00 todos: choca con la 1
  press(m, MenuInput::Select);  // -> minutos (tocado)
  ConfigMenu copy = m;
  TEST_ASSERT_EQUAL(MenuResult::None, copy.input(MenuInput::SaveExit));
  TEST_ASSERT_EQUAL(MenuReject::Conflict, copy.reject());
  TEST_ASSERT_TRUE(strlen(menuRejectText(copy.reject())) <= LCD_COLS);
  // Sin hora valida, ajustar solo la hora: falta la fecha.
  ConfigMenu t;
  t.begin(set, 0, TZ_AR, 30000, 10);
  press(t, MenuInput::Next);    // Ajustar hora
  press(t, MenuInput::Select);
  press(t, MenuInput::Next);    // hora tocada
  copy = t;
  TEST_ASSERT_EQUAL(MenuResult::None, copy.input(MenuInput::SaveExit));
  TEST_ASSERT_EQUAL(MenuReject::NoDate, copy.reject());
  // Todo bien: None.
  ConfigMenu ok;
  ok.begin(set, localUtc(2026, 10, 28, 10, 0), TZ_AR, 30000, 10);
  copy = ok;
  copy.input(MenuInput::SaveExit);
  TEST_ASSERT_EQUAL(MenuReject::None, copy.reject());
}

void test_menu_list_alternates_with_the_pill_name() {
  AlarmSet set;
  set.add(makeAlarm(1, 8, 0, ALL_DAYS_MASK, "ENALAPRIL Blanca"));
  ConfigMenu m;
  MenuScreen s;
  m.begin(set, localUtc(2026, 10, 28, 10, 0), TZ_AR, 30000, 10);
  m.setUiMs(cfg::LABEL_PAGE_MS);  // el menu principal ya no alterna con las teclas
  m.render(s);
  TEST_ASSERT_EQUAL_STRING("Configuracion", s.row0);
  press(m, MenuInput::Select);
  m.setUiMs(0);
  m.render(s);
  TEST_ASSERT_EQUAL_STRING("1 08:00 Todos", s.row1);
  m.setUiMs(cfg::LABEL_PAGE_MS);
  m.render(s);
  TEST_ASSERT_EQUAL_STRING("1 ENALAPRIL Blan", s.row1);
}

void test_menu_main_has_no_history() {
  // El historial salio del menu (queda en /history.jsonl, `history` y "Ult: ..." del reposo).
  AlarmSet set;
  ConfigMenu m;
  MenuScreen s;
  m.begin(set, localUtc(2026, 10, 28, 8, 0), TZ_AR, 30000, 10);
  const char* expected[5] = {"> Alarmas", "> Ajustar hora", "> Wi-Fi", "> Mi codigo", "> Salir"};
  for (int i = 0; i < 10; i += 1) {  // dos vueltas: el paso es circular sobre 5
    m.render(s);
    TEST_ASSERT_EQUAL_STRING(expected[i % 5], s.row1);
    TEST_ASSERT_TRUE(strlen(s.row1) <= LCD_COLS);
    press(m, MenuInput::Next);
  }
  press(m, MenuInput::Prev);  // de Alarmas, para atras: Salir
  m.render(s);
  TEST_ASSERT_EQUAL_STRING("> Salir", s.row1);
}

// "Mi codigo" (28/10): solo lectura, cualquier tecla vuelve al menu principal en "Mi codigo".
void test_menu_shows_device_code() {
  AlarmSet set;
  set.add(makeAlarm(1, 8, 0, ALL_DAYS_MASK, "rosa"));
  ConfigMenu m;
  MenuScreen s;
  m.setDeviceCode("PB-7KQ2MX");
  m.begin(set, localUtc(2026, 10, 28, 8, 0), TZ_AR, 30000, 10);  // begin no borra el codigo
  press(m, MenuInput::Next, 3);
  m.render(s);
  TEST_ASSERT_EQUAL_STRING("> Mi codigo", s.row1);
  TEST_ASSERT_EQUAL(MenuResult::None, m.input(MenuInput::Select));
  for (uint32_t p = 0; p < 4; p += 1) {  // fijo: no rota
    m.setUiMs(p * cfg::LABEL_PAGE_MS);
    m.render(s);
    TEST_ASSERT_EQUAL_STRING("Codigo:", s.row0);
    TEST_ASSERT_EQUAL_STRING("PB-7KQ2MX", s.row1);
    TEST_ASSERT_EQUAL_INT8(-1, s.cursorCol);
  }
  // Cada tecla vuelve al menu, en "Mi codigo"; nada queda para guardar.
  const MenuInput keys[3] = {MenuInput::Select, MenuInput::Next, MenuInput::Prev};
  for (MenuInput k : keys) {
    TEST_ASSERT_EQUAL(MenuResult::None, m.input(k));
    m.render(s);
    TEST_ASSERT_EQUAL_STRING("Configuracion", s.row0);
    TEST_ASSERT_EQUAL_STRING("> Mi codigo", s.row1);
    TEST_ASSERT_EQUAL(MenuResult::None, m.input(MenuInput::Select));  // de nuevo al codigo
  }
  TEST_ASSERT_FALSE(m.dirty());
  // DIA+HORA 2 s tambien vuelve (vale como Select).
  TEST_ASSERT_EQUAL(MenuResult::None, m.input(MenuInput::Finish));
  m.render(s);
  TEST_ASSERT_EQUAL_STRING("> Mi codigo", s.row1);
  // CONFIRMAR en la pantalla del codigo: sale sin cambios.
  TEST_ASSERT_EQUAL(MenuResult::None, m.input(MenuInput::Select));
  TEST_ASSERT_EQUAL(MenuResult::ExitDiscard, m.input(MenuInput::SaveExit));
  // Despues de la pantalla, Salir sigue a un paso.
  ConfigMenu e;
  e.setDeviceCode("PB-7KQ2MX");
  e.begin(set, localUtc(2026, 10, 28, 8, 0), TZ_AR, 30000, 10);
  press(e, MenuInput::Next, 3);
  press(e, MenuInput::Select);
  press(e, MenuInput::Select);  // vuelve
  press(e, MenuInput::Next);
  e.render(s);
  TEST_ASSERT_EQUAL_STRING("> Salir", s.row1);
  TEST_ASSERT_EQUAL(MenuResult::ExitDiscard, e.input(MenuInput::Select));  // sin cambios: sale
  // Sin provisioning: "Sin codigo".
  ConfigMenu n;
  n.begin(set, localUtc(2026, 10, 28, 8, 0), TZ_AR, 30000, 10);
  press(n, MenuInput::Prev, 2);  // Salir -> Mi codigo
  press(n, MenuInput::Select);
  n.render(s);
  TEST_ASSERT_EQUAL_STRING("Codigo:", s.row0);
  TEST_ASSERT_EQUAL_STRING("Sin codigo", s.row1);
  n.setDeviceCode(nullptr);
  n.render(s);
  TEST_ASSERT_EQUAL_STRING("Sin codigo", s.row1);
  // Un codigo largo no pasa de 16 columnas.
  n.setDeviceCode("PB-ABCDEFGHJKLMNPQRS");
  n.render(s);
  TEST_ASSERT_EQUAL_UINT(LCD_COLS, strlen(s.row1));
}

// Ninguna pantalla del menu dice que tecla usar: la configuracion es secreta (manual de usuario).
static void assertNoKeyHint(const MenuScreen& s) {
  static const char* const BANNED[] = {"D+H", "CONF", "H=", "D=", "DIA", "HORA", "2s", "elegir", "guardar",
                                       "Historial"};
  for (const char* b : BANNED) {
    TEST_ASSERT_NULL_MESSAGE(strstr(s.row0, b), s.row0);
    TEST_ASSERT_NULL_MESSAGE(strstr(s.row1, b), s.row1);
  }
}

static void renderPages(ConfigMenu& m, MenuScreen& s) {
  for (uint32_t p = 0; p < 6; p += 1) {
    m.setUiMs(p * cfg::LABEL_PAGE_MS);
    m.render(s);
    assertNoKeyHint(s);
  }
  m.setUiMs(0);
}

void test_menu_screens_show_no_key_hints() {
  AlarmSet set;
  set.add(makeAlarm(1, 8, 0, ALL_DAYS_MASK, "ENALAPRIL Blanca"));
  ConfigMenu m;
  MenuScreen s;
  m.begin(set, localUtc(2026, 10, 28, 10, 0), TZ_AR, 30000, 10);
  m.setDeviceCode("PB-7KQ2MX");
  for (int i = 0; i < 5; i += 1) {  // principal, cada opcion y cada pagina
    renderPages(m, s);
    TEST_ASSERT_EQUAL_STRING("Configuracion", s.row0);
    if (i == 3) {  // "Mi codigo": su pantalla tampoco dice teclas
      press(m, MenuInput::Select);
      renderPages(m, s);
      TEST_ASSERT_EQUAL_STRING("Codigo:", s.row0);
      press(m, MenuInput::Select);  // vuelve, en "Mi codigo"
    }
    press(m, MenuInput::Next);
  }
  press(m, MenuInput::Select);  // lista
  renderPages(m, s);
  press(m, MenuInput::Next);    // + Nueva
  press(m, MenuInput::Select);  // hora
  renderPages(m, s);
  press(m, MenuInput::Select);  // minutos
  renderPages(m, s);
  press(m, MenuInput::Select);  // dias
  renderPages(m, s);
  press(m, MenuInput::Prev);    // Elegir dias
  press(m, MenuInput::Select);  // dia por dia
  renderPages(m, s);
  TEST_ASSERT_EQUAL_STRING("Lu: SI", s.row0);
  press(m, MenuInput::Select, 7);  // -> nombre
  renderPages(m, s);
  TEST_ASSERT_EQUAL_STRING("Nombre", s.row0);
  press(m, MenuInput::Finish);  // -> color
  renderPages(m, s);
  TEST_ASSERT_EQUAL_STRING("Color", s.row0);
  press(m, MenuInput::Select);  // -> accion
  renderPages(m, s);
  press(m, MenuInput::Next);    // > Cancelar
  press(m, MenuInput::Select);  // lista (queda en "+ Nueva")
  press(m, MenuInput::Next);    // < Volver
  m.render(s);
  TEST_ASSERT_EQUAL_STRING("< Volver", s.row1);
  press(m, MenuInput::Select);  // principal
  m.render(s);
  TEST_ASSERT_EQUAL_STRING("> Alarmas", s.row1);
  // Ajustar hora, sus cinco campos y el aviso.
  press(m, MenuInput::Next);
  press(m, MenuInput::Select);
  for (int f = 0; f < 5; f += 1) {
    renderPages(m, s);
    if (f == 0) press(m, MenuInput::Next);  // hora tocada
    press(m, MenuInput::Select);
  }
  renderPages(m, s);
  TEST_ASSERT_EQUAL_STRING("Hora ajustada", s.row0);
  press(m, MenuInput::Select);  // cierra el aviso
  // Portal.
  press(m, MenuInput::Next);    // Wi-Fi
  press(m, MenuInput::Select);  // submenu Wi-Fi
  press(m, MenuInput::Next);    // Desde celular
  TEST_ASSERT_EQUAL(MenuResult::StartPortal, m.input(MenuInput::Select));
  renderPages(m, s);
  TEST_ASSERT_EQUAL_STRING("> Volver", s.row1);
  TEST_ASSERT_EQUAL(MenuResult::StopPortal, m.input(MenuInput::Select));
  m.portalDone();               // submenu Wi-Fi, en "Desde celular"
  press(m, MenuInput::Next);    // Volver
  press(m, MenuInput::Select);  // principal, en Wi-Fi
  // Salir con cambios: la pregunta.
  press(m, MenuInput::Next, 2); // Salir (Wi-Fi -> Mi codigo -> Salir)
  press(m, MenuInput::Select);
  renderPages(m, s);
  TEST_ASSERT_EQUAL_STRING("Guardar cambios?", s.row0);
  // Sin hora valida: "Falta la fecha".
  ConfigMenu t;
  t.begin(set, 0, TZ_AR, 30000, 10);
  press(t, MenuInput::Next);
  press(t, MenuInput::Select);
  press(t, MenuInput::Next);
  TEST_ASSERT_EQUAL(MenuResult::None, t.input(MenuInput::SaveExit));
  renderPages(t, s);
  TEST_ASSERT_EQUAL_STRING("Falta la fecha", s.row0);
}

int main() {
  UNITY_BEGIN();
  RUN_TEST(test_colors_and_label_split);
  RUN_TEST(test_compose_label_fits_the_contract);
  RUN_TEST(test_name_selector_and_normalize);
  RUN_TEST(test_chord_taps_fire_on_release);
  RUN_TEST(test_chord_short_press_selects_on_full_release);
  RUN_TEST(test_chord_hold_fires_once_and_no_select);
  RUN_TEST(test_chord_autorepeat_and_reset_waits_release);
  RUN_TEST(test_wake_state_roundtrip_and_crc);
  RUN_TEST(test_wake_state_from_deep_sleep_firmware_is_cold_boot);
  RUN_TEST(test_wake_cold_boot_without_record);
  RUN_TEST(test_wake_confirm_while_light_sleeping_estimates_half_segment);
  RUN_TEST(test_wake_confirm_while_sleeping_short_segment_and_doubt_threshold);
  RUN_TEST(test_wake_reboot_while_sleeping_is_not_confirmar);
  RUN_TEST(test_wake_power_on_while_sleeping_wakes_the_screen);
  RUN_TEST(test_wake_after_flash_mode_is_doubtful);
  RUN_TEST(test_wake_with_real_calibration_and_counter_wrap);
  RUN_TEST(test_wake_awake_modes_by_reset_kind);
  RUN_TEST(test_plan_light_sleep_segments);
  RUN_TEST(test_woke_by_button);
  RUN_TEST(test_battery_percent_table_and_interpolation);
  RUN_TEST(test_battery_rows);
  RUN_TEST(test_battery_usb_hysteresis);
  RUN_TEST(test_battery_calibration_factor);
  RUN_TEST(test_draft_diff_apply_roundtrip);
  RUN_TEST(test_draft_without_changes_and_overflow);
  RUN_TEST(test_draft_staged_elapsed_after_confirm);
  RUN_TEST(test_history_record_upsert_and_cap);
  RUN_TEST(test_history_file_roundtrip_and_broken_lines);
  RUN_TEST(test_history_rows);
  RUN_TEST(test_countdown_texts);
  RUN_TEST(test_idle_next_row_with_countdown);
  RUN_TEST(test_idle_next_row_follows_the_cursor);
  RUN_TEST(test_ring_rows_and_label_pages);
  RUN_TEST(test_menu_name_and_color_for_new_alarm);
  RUN_TEST(test_menu_name_hold_finishes_and_untouched_label_survives);
  RUN_TEST(test_menu_quick_save_while_typing_the_name);
  RUN_TEST(test_menu_confirm_on_untouched_new_alarm_creates_nothing);
  RUN_TEST(test_menu_confirm_respects_delete_and_cancel);
  RUN_TEST(test_menu_confirm_reports_what_it_could_not_save);
  RUN_TEST(test_menu_list_alternates_with_the_pill_name);
  RUN_TEST(test_menu_main_has_no_history);
  RUN_TEST(test_menu_shows_device_code);
  RUN_TEST(test_menu_screens_show_no_key_hints);
  return UNITY_END();
}
