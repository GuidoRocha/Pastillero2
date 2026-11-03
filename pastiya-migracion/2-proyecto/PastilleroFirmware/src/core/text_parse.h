#pragma once
#include <stdint.h>

// Parseo de los argumentos de la consola serie (ADR 0003), puro.
namespace core {

// "HH:MM" (tambien "H:MM"). false si no es una hora valida.
bool parseHhMm(const char* text, uint8_t& hour, uint8_t& minute);

// Dias: "todos" (127), "lv" (lunes a viernes), "sd" (sabado y domingo) o una mascara decimal
// 1..127 (bit 0 = lunes).
bool parseDaysArg(const char* text, uint8_t& mask);

// "YYYY-MM-DD".
bool parseDate(const char* text, int32_t& year, uint8_t& month, uint8_t& day);

// Entero decimal sin signo completo (sin basura al final) y <= max.
bool parseUint(const char* text, uint32_t max, uint32_t& out);

}  // namespace core
