#include "bench.h"

#include <ESP8266WiFi.h>
#include <Wire.h>

#include "core/crc32.h"

extern "C" {
#include <user_interface.h>
}

namespace bench {

namespace {

// Bloque de memoria RTC del banco: despues de los 32 primeros bloques (los pisa el core
// tras un OTA, spec §9). Cabecera con CRC32 (core/crc32.h, el mismo del producto).
constexpr uint32_t RTC_OFFSET_BLOCKS = 64;
constexpr uint32_t MAGIC = 0x42454E44;  // "BEND": version 2 del bloque

struct RtcBlock {
  uint32_t crc;
  uint32_t magic;
  RtcState state;
};
static_assert(sizeof(RtcBlock) % 4 == 0, "la memoria RTC se lee y escribe por palabras");

uint32_t blockCrc(const RtcBlock& block) {
  return core::crc32(reinterpret_cast<const uint8_t*>(&block.magic), sizeof(block) - sizeof(block.crc));
}

}  // namespace

void banner(const char* name) {
  Serial.begin(115200);
  delay(100);
  pinMode(pin_v0::BUTTON, INPUT_PULLUP);
  pinMode(pin_v0::RTC_INT, INPUT);
  pinMode(pin_v0::BUZZER, OUTPUT);
  digitalWrite(pin_v0::BUZZER, LOW);
  Serial.printf("\n\n[bench] %s · fw %s · ESP8266 core %s\n", name, FW_VERSION, ESP.getCoreVersion().c_str());
  Serial.printf("[bench] D6 boton=%s  D5 INT=%s  vcc=%u mV  reset: %s\n",
                digitalRead(pin_v0::BUTTON) == LOW ? "BAJO (apretado)" : "alto",
                digitalRead(pin_v0::RTC_INT) == LOW ? "BAJO (A1F?)" : "alto",
                static_cast<unsigned>(ESP.getVcc()), ESP.getResetReason().c_str());
  Serial.println("[bench] (getResetReason solo es informativo: la causa se decide por A1F/boton/memoria RTC)");
}

void i2cScan() {
  Wire.begin(pin_v0::I2C_SDA, pin_v0::I2C_SCL);
  uint8_t found = 0;
  for (uint8_t address = 1; address < 127; address += 1) {
    Wire.beginTransmission(address);
    if (Wire.endTransmission() == 0) {
      const char* who = address == i2c::DS3231 ? "DS3231" : address == i2c::PCF8574 ? "PCF8574" : address == 0x38 ? "PCF8574A" : address == 0x57 ? "EEPROM del modulo DS3231" : "?";
      Serial.printf("[bench] i2c 0x%02X %s\n", address, who);
      found += 1;
    }
    yield();
  }
  if (found == 0) Serial.println("[bench] i2c: nada responde (revisar SDA=D2, SCL=D1, alimentacion de los modulos)");
}

bool rtcLoad(RtcState& state) {
  RtcBlock block;
  if (!ESP.rtcUserMemoryRead(RTC_OFFSET_BLOCKS, reinterpret_cast<uint32_t*>(&block), sizeof(block)) ||
      block.magic != MAGIC || block.crc != blockCrc(block)) {
    state = RtcState();
    return false;
  }
  state = block.state;
  return true;
}

void rtcSave(const RtcState& state) {
  RtcBlock block;
  block.magic = MAGIC;
  block.state = state;
  block.crc = blockCrc(block);
  ESP.rtcUserMemoryWrite(RTC_OFFSET_BLOCKS, reinterpret_cast<uint32_t*>(&block), sizeof(block));
}

uint32_t rtcWakeCounterNext() {
  RtcState state;
  if (!rtcLoad(state)) Serial.println("[bench] memoria RTC invalida o vacia: contador en 0 (arranque en frio)");
  state.wakeCount += 1;
  rtcSave(state);
  return state.wakeCount;
}

void rtcWakeCounterReset() { rtcSave(RtcState()); }

void radioOff() {
  WiFi.mode(WIFI_OFF);
  WiFi.forceSleepBegin();
  delay(1);
}

void sleepNow(uint32_t seconds) {
  digitalWrite(pin_v0::BUZZER, LOW);
  Serial.printf("[bench] a dormir %s\n", seconds == 0 ? "hasta RST" : String(seconds).c_str());
  Serial.flush();
  // WAKE_RF_DISABLED: al despertar el radio queda apagado hasta que alguien lo prenda.
  ESP.deepSleep(static_cast<uint64_t>(seconds) * 1000000ULL, WAKE_RF_DISABLED);
  delay(100);  // deepSleep no retorna; por las dudas.
  while (true) delay(1000);
}

void wait(uint32_t ms) {
  const uint32_t start = millis();
  while (millis() - start < ms) {
    delay(10);
    yield();
  }
}

void buzzer(bool on) { digitalWrite(pin_v0::BUZZER, on ? HIGH : LOW); }

void beep(uint16_t ms) {
  buzzer(true);
  wait(ms);
  buzzer(false);
}

bool readLine(char* buf, size_t cap) {
  static size_t len = 0;
  while (Serial.available() > 0) {
    const char c = static_cast<char>(Serial.read());
    if (c == '\r') continue;
    if (c == '\n') {
      buf[len] = '\0';
      len = 0;
      return true;
    }
    if (len + 1 < cap) buf[len++] = c;
  }
  return false;
}

}  // namespace bench
