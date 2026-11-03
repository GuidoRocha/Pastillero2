#pragma once
#include <stddef.h>
#include <stdint.h>

#include "core/calendar.h"
#include "core/schedule.h"

// Textos del LCD 16x2 (ADR 0003), puros: solo ASCII, sin tildes, cada fila <= 16 caracteres.
namespace core {

constexpr size_t LCD_COLS = 16;
constexpr size_t ROW_CAP = LCD_COLS + 1;

// "Lu" .. "Do" (0 = lunes, contrato).
const char* dayAbbr(uint8_t dayIndex);
// Letra por dia para el patron de 7: L M X J V S D.
char dayLetter(uint8_t dayIndex);

enum class DaysPreset : uint8_t { All, Weekdays, Weekend, Custom };
constexpr uint8_t WEEKDAYS_MASK = 0x1F;  // lunes a viernes
constexpr uint8_t WEEKEND_MASK = 0x60;   // sabado y domingo

DaysPreset presetOf(uint8_t mask);
// La mascara del preset; para Custom devuelve `customMask`.
uint8_t maskOf(DaysPreset preset, uint8_t customMask);
const char* presetName(DaysPreset preset);  // "Todos los dias", "Lu a Vi", "Sa y Do", "Elegir dias"

// "LMXJVSD" con '-' en los dias que no estan (7 caracteres + '\0').
void daysPattern(uint8_t mask, char* out, size_t cap);
// Corto, <= 5 caracteres: "Todos", "Lu-Vi", "Sa-Do", un dia ("Ma") o un rango ("Lu-Mi").
// false si no hay forma corta (dias salteados): quien llama usa el patron.
bool daysShort(uint8_t mask, char* out, size_t cap);
// Para listas: el corto o, si no hay, el patron de 7.
void daysLabel(uint8_t mask, char* out, size_t cap);

// "HH:MM".
void formatHhMm(uint8_t hour, uint8_t minute, char* out, size_t cap);

// Fila 0 en reposo: "HH:MM  Ma 28/10" en hora local.
void idleRow0(uint32_t nowUtc, int32_t tzOffsetMin, char* out, size_t cap);
// Fila 1 en reposo: "Prox 08:00 Lu-Vi"; si los dias no tienen forma corta, el dia de la
// proxima toma: "Prox Ma 08:00". Sin alarmas activas: "Sin alarmas".
void idleRow1(const Alarm* alarms, size_t count, uint32_t nowUtc, int32_t tzOffsetMin, char* out,
              size_t cap);

// --- ADR 0004 ---------------------------------------------------------------------------
// Cuenta regresiva: "5m", "2h15m", "10h05m", "1d 3h" (minutos redondeados para arriba, al
// menos 1m).
void countdownText(uint32_t seconds, char* out, size_t cap);
// Fila 1 en reposo: "Prox 08:00 en 5m" / "Prox 08:00 2h15m" / "08:00 en 10h05m" (lo que
// entre en 16) o "Sin alarmas".
void idleNextRow(const Alarm* alarms, size_t count, uint32_t nowUtc, int32_t tzOffsetMin, char* out,
                 size_t cap);
// Igual, pero la proxima toma es la que va a sonar: la siguiente despues del cursor (hasta donde
// se atendieron las tomas) si el cursor esta adelante de `nowUtc` (NTP atraso el reloj despues de
// una toma que sono antes); si no, la siguiente desde `nowUtc`.
void idleNextRow(const Alarm* alarms, size_t count, uint32_t nowUtc, uint32_t cursorUtc, uint16_t cursorId,
                 int32_t tzOffsetMin, char* out, size_t cap);
// Fila 0 sonando: la toma programada, "08:00 Mi 28/10".
void ringRow0(uint32_t scheduledUtc, int32_t tzOffsetMin, char* out, size_t cap);
// Fila 1 sonando: la etiqueta si entra en 16; si no, pagina 0 = nombre, 1 = color. Devuelve
// cuantas paginas hay (1 o 2).
uint8_t labelPage(const char* label, uint8_t page, char* out, size_t cap);

// Fila de la alarma que suena: "HH:MM etiqueta" (recortada a 16).
void ringRow1(const Alarm* alarm, uint32_t scheduledUtc, int32_t tzOffsetMin, char* out,
              size_t cap);

// Fila de lista de alarmas: "1 08:00 Lu-Vi" (numero de orden 1-based).
void alarmListRow(uint8_t number, const Alarm& alarm, char* out, size_t cap);

// Fecha y hora local de un instante.
struct LocalDateTime {
  CalendarDate date;
  uint8_t hour = 0;
  uint8_t minute = 0;
  uint8_t second = 0;
  uint8_t weekday = 0;
};
LocalDateTime toLocal(uint32_t utc, int32_t tzOffsetMin);
// Hora local -> epoch UTC. false si la fecha no existe o es anterior a 1970.
bool localToUtc(int32_t year, uint8_t month, uint8_t day, uint8_t hour, uint8_t minute,
                int32_t tzOffsetMin, uint32_t& outUtc);

}  // namespace core
