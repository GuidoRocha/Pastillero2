// bench_wake_rtc — despertar por la alarma del DS3231 (docs/bench.md, tabla B3).
//
// Cableado bajo prueba (spec §3): INT/SQW del DS3231 -> capacitor 100 nF -> RST, y
// tambien INT -> D5 para leerlo. Programa la Alarma 1 para que coincida en segundos = 0
// (dispara una vez por minuto), limpia la bandera, se duerme hasta RST. Al despertar
// lee A1F por I2C ANTES de tocar nada, imprime, y recien despues limpia la bandera y
// se vuelve a dormir.
//
// Criterio de fallo (B3): si el chip no arranca solo dentro de los 10 s posteriores a la
// hora de la alarma, es un fallo de despertar: el sintoma de quedar trabado en reset. El
// firmware guarda en la memoria RTC la hora esperada y, al arrancar, imprime el veredicto
// (`OK` o `FALLO`) y el acumulado. Si quedo trabado, la persona aprieta RST a mano y ese
// arranque sale como FALLO. Boton apretado al arrancar: contadores en cero.
//
// Que mirar: si el chip no despierta, el pulso del capacitor no llega a RST (probar
// 220 nF o revisar el pull-up de 10 k). Si despierta y NO dice "A1F activa", el
// despertar vino de otro lado (temporizador, ruido). Si queda en reset y no arranca,
// INT esta directo a RST sin capacitor: el chip nunca llega a limpiar la bandera.
#include <RTClib.h>
#include <Wire.h>

#include "../common/bench.h"

RTC_DS3231 rtc;

// Spec §13 / docs/bench.md B3: arrancar solo dentro de 10 s de la hora de la alarma.
constexpr int32_t WAKE_DEADLINE_S = 10;

static void printTime(const char* label, uint32_t epoch) {
  const DateTime t(epoch);
  Serial.printf("%s %02u:%02u:%02u", label, t.hour(), t.minute(), t.second());
}

void setup() {
  bench::banner("wake_rtc");
  const bool intLow = digitalRead(pin_v0::RTC_INT) == LOW;
  const bool buttonHeld = digitalRead(pin_v0::BUTTON) == LOW;
  Wire.begin(pin_v0::I2C_SDA, pin_v0::I2C_SCL);
  if (!rtc.begin()) {
    Serial.println("[bench] DS3231 no responde en 0x68: revisar SDA=D2 SCL=D1 y alimentacion");
    bench::wait(5000);
    ESP.restart();
  }

  bench::RtcState state;
  const bool hadState = bench::rtcLoad(state);
  if (buttonHeld) {
    state = bench::RtcState();
    Serial.println("[bench] boton apretado al arrancar: contadores en cero");
  }
  state.wakeCount += 1;

  const bool a1f = rtc.alarmFired(1);
  const bool lostPower = rtc.lostPower();
  const DateTime now = rtc.now();
  const uint32_t nowUtc = now.unixtime();
  Serial.printf("[bench] despertar #%lu · %04u-%02u-%02u %02u:%02u:%02u · A1F=%s · D5=%s · lost_power=%s\n",
                static_cast<unsigned long>(state.wakeCount), now.year(), now.month(), now.day(),
                now.hour(), now.minute(), now.second(),
                a1f ? "ACTIVA (despertar por RTC)" : "inactiva", intLow ? "bajo" : "alto",
                lostPower ? "si" : "no");

  // Veredicto del despertar que se habia programado.
  if (hadState && !buttonHeld && state.expectedWakeUtc != 0) {
    const int32_t late = static_cast<int32_t>(nowUtc - state.expectedWakeUtc);
    printTime("[bench] alarma esperada a las", state.expectedWakeUtc);
    if (a1f && late >= 0 && late <= WAKE_DEADLINE_S) {
      state.ok += 1;
      Serial.printf(" -> OK (arranco %ld s despues)\n", static_cast<long>(late));
    } else {
      state.fail += 1;
      Serial.printf(" -> FALLO: arranco %ld s despues (umbral %ld s)%s\n", static_cast<long>(late),
                    static_cast<long>(WAKE_DEADLINE_S), a1f ? "" : " y sin A1F");
    }
  }
  Serial.printf("[bench] acumulado: OK %u / FALLOS %u\n", state.ok, state.fail);

  if (state.wakeCount == 1 || lostPower) {
    // Primera vez: hora de compilacion como referencia (el DS3231 solo necesita andar).
    rtc.adjust(DateTime(F(__DATE__), F(__TIME__)));
    Serial.println("[bench] hora puesta desde la compilacion (solo para el banco)");
  }
  // INT/SQW como salida de alarma (no onda cuadrada) y sin 32 kHz.
  rtc.writeSqwPinMode(DS3231_OFF);
  rtc.disable32K();
  rtc.disableAlarm(2);
  if (a1f) bench::beep(80);
  rtc.clearAlarm(1);  // recien ahora: el chip ya arranco y leyo la bandera
  if (a1f) {
    Serial.printf("[bench] A1F limpiada · D5 ahora=%s (tiene que volver a alto)\n",
                  digitalRead(pin_v0::RTC_INT) == LOW ? "bajo" : "alto");
  }
  // Alarma 1: coincidencia de segundos == 0 -> una vez por minuto.
  if (!rtc.setAlarm1(DateTime(2000, 1, 1, 0, 0, 0), DS3231_A1_Second)) {
    Serial.println("[bench] setAlarm1 fallo");
  }
  const uint32_t reference = rtc.now().unixtime();
  state.expectedWakeUtc = (reference / 60u + 1u) * 60u;  // segundo 0 del minuto siguiente
  bench::rtcSave(state);
  printTime("[bench] proxima alarma a las", state.expectedWakeUtc);
  printTime("; si a las", state.expectedWakeUtc + WAKE_DEADLINE_S);
  Serial.println(" no aparecio el despertar, quedo trabado: apretar RST (cuenta como FALLO)");
  bench::radioOff();
  bench::wait(300);
  bench::sleepNow(0);  // solo el DS3231 (o RST a mano) me despierta
}

void loop() {}
