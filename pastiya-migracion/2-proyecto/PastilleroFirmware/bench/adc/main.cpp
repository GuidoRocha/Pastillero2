// bench_adc — medicion de bateria y calibracion del divisor (docs/bench.md, tabla B6).
//
// Cableado (spec §3): positivo de pilas -> 220 k -> A0, A0 -> 100 k -> masa. Cada 2 s
// imprime el promedio de 8 lecturas crudas y los mV que dan las constantes de config.h.
// Calibracion: medir con el multimetro la tension real de las pilas y escribir por
// consola `cal <mv>` (ej. `cal 4512`); el firmware calcula MV_PER_COUNT para ese punto
// y lo imprime. Repetir con pilas a distinta carga (o una fuente variable) y anotar en
// la tabla: con dos puntos se ajustan MV_PER_COUNT y OFFSET_MV en config.h.
#include <stdlib.h>
#include <string.h>

#include "../common/bench.h"

static float mvPerCount = adc::MV_PER_COUNT;
static int16_t offsetMv = adc::OFFSET_MV;

static uint16_t readAverage() {
  uint32_t sum = 0;
  for (uint8_t i = 0; i < adc::SAMPLES; i += 1) {
    sum += analogRead(A0);
    delay(2);
  }
  return static_cast<uint16_t>(sum / adc::SAMPLES);
}

void setup() {
  bench::banner("adc");
  bench::radioOff();
  Serial.printf("[bench] constantes: MV_PER_COUNT=%.3f OFFSET_MV=%d (config.h). Comando: cal <mv real>\n",
                static_cast<double>(mvPerCount), offsetMv);
}

void loop() {
  static uint32_t last = 0;
  static char line[32];
  if (bench::readLine(line, sizeof(line))) {
    if (strncmp(line, "cal ", 4) == 0) {
      const long real = atol(line + 4);
      const uint16_t raw = readAverage();
      if (real > 0 && raw > 0) {
        mvPerCount = static_cast<float>(real - offsetMv) / static_cast<float>(raw);
        Serial.printf("[bench] cal: %ld mV reales / %u cuentas -> MV_PER_COUNT=%.4f (OFFSET_MV=%d)\n", real,
                      raw, static_cast<double>(mvPerCount), offsetMv);
        Serial.println("[bench] anotar en docs/bench.md B6 y pasar a config.h cuando haya dos puntos");
      }
    } else if (strncmp(line, "offset ", 7) == 0) {
      offsetMv = static_cast<int16_t>(atoi(line + 7));
      Serial.printf("[bench] OFFSET_MV=%d\n", offsetMv);
    } else {
      Serial.println("[bench] cal <mv> | offset <mv>");
    }
  }
  if (millis() - last >= 2000) {
    last = millis();
    const uint16_t raw = readAverage();
    const int32_t mv = static_cast<int32_t>(raw * mvPerCount) + offsetMv;
    Serial.printf("[bench] A0 raw=%4u -> %ld mV\n", raw, static_cast<long>(mv));
  }
  delay(10);
  yield();
}
