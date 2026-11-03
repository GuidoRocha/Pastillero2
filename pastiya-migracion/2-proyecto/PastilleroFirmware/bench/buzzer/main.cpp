// bench_buzzer — buzzer por transistor y consumo sonando (docs/bench.md, tabla B5).
//
// Cableado (spec §3): D7 -> 1 k -> base del NPN; emisor a masa; buzzer entre el positivo
// de pilas y el colector. Comandos por consola (115200, fin de linea LF):
//   on / off        buzzer fijo (para medir mA sonando con el radio apagado)
//   pattern [on] [off]   patron de alarma en segundos (default 60/60, spec §7); `pattern 5 5` para probar rapido
//   stop            corta el patron
//   help
// Arranca con el radio apagado. Si en 10 s no llega ningun comando (USB desconectado,
// alimentado por pilas), arranca solo el patron 60/60 para poder medir sin consola.
#include <string.h>

#include "../common/bench.h"

static bool patternRunning = false;
static uint32_t onS = cfg::RING_ON_S;
static uint32_t offS = cfg::RING_OFF_S;
static uint32_t phaseStart = 0;
static bool phaseOn = false;
static uint32_t cycles = 0;

static void help() {
  Serial.println("[bench] on | off | pattern [on_s] [off_s] | stop | help");
}

void setup() {
  bench::banner("buzzer");
  bench::radioOff();
  Serial.println("[bench] radio apagado. Buzzer en D7 via transistor.");
  help();
}

static bool anyCommand = false;

void loop() {
  static char line[64];
  if (!anyCommand && !patternRunning && millis() > 10000) {
    patternRunning = true;
    phaseOn = true;
    phaseStart = millis();
    bench::buzzer(true);
    Serial.println("[bench] sin comandos en 10 s: patron 60/60 automatico (medir sin USB)");
  }
  if (bench::readLine(line, sizeof(line))) {
    anyCommand = true;
    if (strcmp(line, "on") == 0) {
      patternRunning = false;
      bench::buzzer(true);
      Serial.println("[bench] buzzer ON (medir mA)");
    } else if (strcmp(line, "off") == 0 || strcmp(line, "stop") == 0) {
      patternRunning = false;
      bench::buzzer(false);
      Serial.println("[bench] buzzer OFF");
    } else if (strncmp(line, "pattern", 7) == 0) {
      unsigned a = cfg::RING_ON_S, b = cfg::RING_OFF_S;
      sscanf(line + 7, "%u %u", &a, &b);
      onS = a == 0 ? 1 : a;
      offS = b == 0 ? 1 : b;
      patternRunning = true;
      phaseOn = true;
      phaseStart = millis();
      cycles = 0;
      bench::buzzer(true);
      Serial.printf("[bench] patron %lu s ON / %lu s OFF hasta `stop`\n", static_cast<unsigned long>(onS),
                    static_cast<unsigned long>(offS));
    } else {
      help();
    }
  }

  if (patternRunning) {
    const uint32_t elapsed = (millis() - phaseStart) / 1000;
    if (phaseOn && elapsed >= onS) {
      phaseOn = false;
      phaseStart = millis();
      bench::buzzer(false);
      Serial.printf("[bench] silencio (ciclo %lu)\n", static_cast<unsigned long>(cycles));
    } else if (!phaseOn && elapsed >= offS) {
      phaseOn = true;
      phaseStart = millis();
      cycles += 1;
      bench::buzzer(true);
      Serial.printf("[bench] suena (ciclo %lu)\n", static_cast<unsigned long>(cycles));
    }
  }
  delay(10);
  yield();
}
