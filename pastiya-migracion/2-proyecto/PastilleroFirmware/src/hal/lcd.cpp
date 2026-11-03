#include "hal/lcd.h"

#include <Arduino.h>
#include <Wire.h>

#include <stdio.h>
#include <string.h>

#include "config.h"
#include "hal/board.h"

namespace hal {

namespace {

// Backpack PCF8574 tipico: P0 = RS, P1 = RW (siempre 0), P2 = E, P3 = luz, P4..P7 = D4..D7.
constexpr uint8_t PIN_RS = 0x01;
constexpr uint8_t PIN_EN = 0x04;
constexpr uint8_t PIN_BL = 0x08;

// Comandos del HD44780 (hoja de datos, tabla 6).
constexpr uint8_t CMD_CLEAR = 0x01;
constexpr uint8_t CMD_ENTRY_LEFT = 0x06;       // escribe de izquierda a derecha, sin correr la pantalla
constexpr uint8_t CMD_DISPLAY_OFF = 0x08;
constexpr uint8_t CMD_DISPLAY_ON = 0x0C;       // sin cursor
constexpr uint8_t CMD_DISPLAY_ON_BLINK = 0x0D; // con el bloque parpadeante en la posicion
constexpr uint8_t CMD_FUNCTION_4BIT_2LINES = 0x28;
constexpr uint8_t CMD_SET_DDRAM = 0x80;
constexpr uint8_t ROW_OFFSET[2] = {0x00, 0x40};

uint8_t gAddr = 0;
uint8_t gLight = 0;  // PIN_BL o 0: va en cada escritura al PCF8574

bool isLcdCandidate(uint8_t addr) {
  return (addr >= 0x20 && addr <= 0x27) || (addr >= 0x38 && addr <= 0x3F);  // PCF8574 / 8574A
}

bool probe(uint8_t addr) {
  Wire.beginTransmission(addr);
  return Wire.endTransmission() == 0;
}

void releaseBus() {
  pinMode(pin::I2C_SDA, INPUT);
  pinMode(pin::I2C_SCL, INPUT);
}

void expander(uint8_t value) {
  Wire.beginTransmission(gAddr);
  Wire.write(static_cast<uint8_t>(value | gLight));
  Wire.endTransmission();
}

// Medio byte en D4..D7 con un pulso de E (>= 450 ns arriba; el dato se toma al bajar).
void nibble(uint8_t value) {
  expander(static_cast<uint8_t>(value | PIN_EN));
  delayMicroseconds(1);
  expander(static_cast<uint8_t>(value & ~PIN_EN));
  delayMicroseconds(50);  // > 37 us por instruccion
}

void send(uint8_t value, uint8_t mode) {
  nibble(static_cast<uint8_t>((value & 0xF0) | mode));
  nibble(static_cast<uint8_t>(((value << 4) & 0xF0) | mode));
}

void command(uint8_t c) { send(c, 0); }

void data(uint8_t c) { send(c, PIN_RS); }

}  // namespace

bool Lcd::powerOn() {
  if (powered_) return true;
#ifdef TEST_HOOKS
  const uint32_t t0 = millis();
#endif
  // Prender bloquea ~70 ms (espera de la hoja de datos + inicio) y el loop no corre: el buzzer
  // (sin transistor) no puede quedar en alto mientras tanto. Sonando, el patron lo retoma el
  // proximo tick.
  buzzer(false);
  lcdSupply(true);
  // El PCF8574 arranca con todas las salidas en alto: luz prendida. Responde a los pocos us:
  // se apaga la luz enseguida y se prende recien con el texto escrito.
  delay(2);
  Wire.begin(pin::I2C_SDA, pin::I2C_SCL);
  gAddr = addr_ != 0 ? addr_ : i2c::LCD;
  gLight = 0;
  expander(0);
  delay(cfg::LCD_POWER_SETTLE_MS);  // > 40 ms despues de alimentarlo (hoja de datos); cede al sistema
  // Si el PCF8574 quedo sosteniendo SDA (reinicio a mitad de un byte), Wire.status() saca
  // pulsos de reloj hasta que la suelte (paso en la placa).
  const uint8_t st = Wire.status();
  if (st != I2C_OK) Serial.printf("[lcd] bus I2C con problemas (estado %u)\n", st);
  uint8_t found = probe(gAddr) ? gAddr : 0;
  for (uint8_t addr = 0x20; found == 0 && addr < 0x40; addr += 1) {
    if (isLcdCandidate(addr) && probe(addr)) found = addr;
    yield();
  }
  if (found == 0) {
    Serial.println("[lcd] no responde con el transistor prendido: revisar el 2N2222A (D8) y el GND del LCD");
    releaseBus();
    lcdSupply(false);
    return false;
  }
  gAddr = found;
  addr_ = found;
  ready_ = true;
  powered_ = true;
  // Inicio en 4 bits (hoja de datos, figura 24), con la pantalla apagada hasta tener el texto.
  expander(0);
  nibble(0x30);
  delayMicroseconds(4500);
  nibble(0x30);
  delayMicroseconds(4500);
  nibble(0x30);
  delayMicroseconds(150);
  nibble(0x20);
  command(CMD_FUNCTION_4BIT_2LINES);
  command(CMD_DISPLAY_OFF);
  command(CMD_CLEAR);
  delay(2);  // el borrado tarda 1,52 ms
  command(CMD_ENTRY_LEFT);
  invalidate();
  // Solo lo que se "mostro" con la pantalla apagada (texto fresco): lo de antes de apagarla, no
  // (al despertar se veia un instante la hora vieja).
  char rows[2][17];
  memcpy(rows, rows_, sizeof(rows));
  for (uint8_t r = 0; r < 2; r += 1) {
    if (!fresh_[r]) rows[r][0] = '\0';
    rows_[r][0] = '\0';
  }
  show(rows[0], rows[1]);
  fresh_[0] = fresh_[1] = false;
  command(CMD_DISPLAY_ON);  // ahora si: ya tiene el texto
  cursor_ = -1;
  const bool bl = backlight_;  // lo ultimo que se pidio
  backlightKnown_ = false;
  backlight(bl);
#ifdef TEST_HOOKS
  Serial.printf("[lcd] prendida en %lu ms (0x%02X)\n", static_cast<unsigned long>(millis() - t0), addr_);
#endif
  return true;
}

void Lcd::powerOff() {
  if (present()) {
    gLight = 0;
    expander(0);
  }
  powered_ = false;
  releaseBus();
  lcdSupply(false);
  invalidate();
  fresh_[0] = fresh_[1] = false;
}

void Lcd::invalidate() {
  valid_[0] = valid_[1] = false;
  cursor_ = -2;  // fuerza a reescribir el cursor
}

void Lcd::writeRow(uint8_t row, const char* text) {
  char padded[17];
  snprintf(padded, sizeof(padded), "%-16.16s", text != nullptr ? text : "");
  // Solo ASCII: lo que no lo sea se reemplaza (el LCD tiene otra tabla de caracteres).
  for (char& c : padded) {
    if (c != '\0' && (static_cast<unsigned char>(c) < 0x20 || static_cast<unsigned char>(c) > 0x7E)) c = '?';
  }
  if (valid_[row] && strcmp(rows_[row], padded) == 0) return;
#ifdef TEST_HOOKS
  // Entorno de prueba: espejo de la pantalla en la consola, para verificar textos sin mirarla.
  if (strcmp(rows_[row], padded) != 0) Serial.printf("[pantalla] %u |%s|\n", row, padded);
#endif
  memcpy(rows_[row], padded, sizeof(padded));
  if (!present()) {
    fresh_[row] = true;  // queda en memoria hasta prender
    return;
  }
  valid_[row] = true;
  command(static_cast<uint8_t>(CMD_SET_DDRAM | ROW_OFFSET[row]));
  for (uint8_t i = 0; i < 16; i += 1) data(static_cast<uint8_t>(padded[i]));
  cursor_ = -2;  // escribir mueve el cursor
}

void Lcd::show(const char* row0, const char* row1) {
  writeRow(0, row0);
  writeRow(1, row1);
}

void Lcd::cursor(int8_t col) {
  if (col == cursor_) return;
  if (!present()) return;
  cursor_ = col;
  if (col < 0 || col > 15) {
    command(CMD_DISPLAY_ON);
    return;
  }
  command(static_cast<uint8_t>(CMD_SET_DDRAM | (ROW_OFFSET[1] + col)));
  command(CMD_DISPLAY_ON_BLINK);
}

void Lcd::backlight(bool on) {
  if (backlightKnown_ && on == backlight_) return;
  backlight_ = on;
  if (!present()) return;  // se aplica al prender
  backlightKnown_ = true;
  gLight = on ? PIN_BL : 0;
  expander(0);
}

}  // namespace hal
