#pragma once
#include <stdint.h>

// LCD 16x2 por I2C (backpack PCF8574 en 0x27, SDA=D2, SCL=D1) con la masa cortada por un
// 2N2222A en D8 (ADR 0004). Solo ASCII. Guarda lo que muestra cada fila y escribe solo lo que
// cambio: cada caracter son varias transacciones I2C. Apagado, lo que se "muestra" queda en
// memoria y se escribe al prenderlo.
//
// Manejo propio del HD44780 (28/10, en vez de LiquidCrystal_I2C): la libreria esperaba 1 s con
// la pantalla sin iniciar y la prendia antes de borrarla (basura un instante): eran los
// "pantallazos" al despertar y en cada CONFIRMAR. Aca se inicia en ~70 ms con la pantalla y la
// luz apagadas, se escribe el texto y recien ahi se prende.
namespace hal {

class Lcd {
 public:
  // Transistor prendido, luz apagada enseguida, espera LCD_POWER_SETTLE_MS, destraba el bus
  // (Wire.status), busca el modulo y lo inicia (cada vez: sin masa pierde todo). false si no
  // aparece: el resto del firmware sigue igual (la alarma no depende de la pantalla).
  bool powerOn();
  // SDA/SCL como entradas (que no se alimente por el bus) y transistor cortado.
  void powerOff();
  bool powered() const { return powered_; }
  bool present() const { return ready_ && powered_; }
  uint8_t address() const { return addr_; }

  void show(const char* row0, const char* row1);
  // Cursor parpadeante en la fila 1, columna `col`; -1 lo apaga.
  void cursor(int8_t col);
  void backlight(bool on);
  bool backlightOn() const { return backlight_; }
  // Vuelve a escribir todo (despues de un problema en el bus).
  void invalidate();

 private:
  void writeRow(uint8_t row, const char* text);

  bool ready_ = false;  // el modulo aparecio alguna vez (direccion conocida)
  uint8_t addr_ = 0;
  bool powered_ = false;
  bool backlight_ = true;
  bool backlightKnown_ = false;
  int8_t cursor_ = -1;
  char rows_[2][17] = {{0}, {0}};
  bool valid_[2] = {false, false};  // lo de rows_ ya esta en el LCD
  bool fresh_[2] = {false, false};  // rows_ escrita con la pantalla apagada (se muestra al prender)
};

}  // namespace hal
