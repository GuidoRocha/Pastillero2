#pragma once
#include <stddef.h>
#include <stdint.h>

// Registros del DS3231 (datasheet de Maxim, "Timekeeping Registers") armados y leidos en la
// logica pura: el HAL (F1) solo copia bytes por I2C. Todo en UTC (spec §5). El dia de la
// semana del reloj (0x03) y el de la Alarma 1 (0x0A) salen de una sola funcion,
// `ds3231DayOfWeek` (days.h): 1 = lunes ... 7 = domingo, igual que RTClib (ADR 0001).
namespace core {

namespace ds3231 {
constexpr uint8_t REG_TIME = 0x00;    // 7 bytes: seg, min, hora, dia, fecha, mes/siglo, anio
constexpr uint8_t REG_ALARM1 = 0x07;  // 4 bytes: seg, min, hora, dia/fecha
constexpr uint8_t REG_CONTROL = 0x0E;
constexpr uint8_t REG_STATUS = 0x0F;
constexpr size_t TIME_LEN = 7;
constexpr size_t ALARM1_LEN = 4;
constexpr uint8_t CONTROL_INTCN = 0x04;   // INT/SQW como salida de alarma, no onda cuadrada
constexpr uint8_t CONTROL_A1IE = 0x01;    // interrupcion de la Alarma 1
constexpr uint8_t STATUS_OSF = 0x80;      // el oscilador se detuvo: reloj invalido (spec §5)
constexpr uint8_t STATUS_A1F = 0x01;      // la Alarma 1 disparo
constexpr uint8_t ALARM_DY_DT = 0x40;     // en 0x0A: 1 = compara dia de la semana, 0 = fecha
constexpr uint8_t ALARM_MASK = 0x80;      // A1Mx: 1 = ese campo no se compara
constexpr uint8_t HOUR_12H = 0x40;        // en 0x02: modo 12 h (el firmware escribe 24 h)
constexpr uint8_t MONTH_CENTURY = 0x80;   // en 0x05: el anio paso de 99 a 00
// El chip cuenta anios 00..99: el firmware usa 2000..2099.
constexpr uint32_t EPOCH_MIN = 946684800u;   // 2000-01-01 00:00:00 UTC
constexpr uint32_t EPOCH_MAX = 4102444799u;  // 2099-12-31 23:59:59 UTC
}  // namespace ds3231

struct Ds3231Time {
  uint16_t year = 2000;
  uint8_t month = 1;
  uint8_t day = 1;
  uint8_t hour = 0;
  uint8_t minute = 0;
  uint8_t second = 0;
  uint8_t dayOfWeek = 1;  // 1 = lunes ... 7 = domingo
};

struct Ds3231AlarmFields {
  uint8_t dayOfWeek = 1;
  uint8_t hour = 0;
  uint8_t minute = 0;
  uint8_t second = 0;
};

uint8_t toBcd(uint8_t value);  // 0..99
uint8_t fromBcd(uint8_t bcd);

// Campos del reloj para ponerlo en hora (con `now` del sync o por consola). false fuera
// de 2000..2099.
bool clockFieldsFor(uint32_t epochUtc, Ds3231Time& out);

// Campos de la Alarma 1 para una ocurrencia en UTC: dia de la semana, hora, minuto, segundo.
Ds3231AlarmFields alarmFieldsFor(uint32_t atUtc);

// Bytes a escribir desde 0x00: modo 24 h, bit de siglo en 0.
bool encodeTimeRegisters(uint32_t epochUtc, uint8_t* out /* TIME_LEN */);

// Bytes a escribir desde 0x07: coincidencia de dia de la semana, hora, minuto y segundo
// (A1M4..A1M1 = 0, DY/DT = 1), como pide spec §5.
void encodeAlarm1Registers(uint32_t atUtc, uint8_t* out /* ALARM1_LEN */);

// 7 bytes leidos desde 0x00 -> epoch UTC. Acepta modo 12 h por si el chip viene asi.
// false si algun campo es imposible (reloj sin poner en hora o corrupto). Si se pasa
// `dayOfWeekOk`, dice si el registro de dia coincide con la fecha en la convencion del
// firmware: un modulo puesto en hora por otro programa (domingo = 1) da false y el HAL
// tiene que reescribir el reloj, o la Alarma 1 caeria el dia equivocado.
bool decodeTimeRegisters(const uint8_t* in /* TIME_LEN */, uint32_t& epochUtc,
                         bool* dayOfWeekOk = nullptr);

}  // namespace core
