#pragma once
#include <stddef.h>
#include <stdint.h>

#include "config.h"

// Historial de tomas (ADR 0004), puro: las ultimas HISTORY_MAX tomas con la hora programada,
// la hora real si se tomo, la alarma y su etiqueta. Vive en RAM y se guarda entero en
// `/history.jsonl` (una linea por toma) solo cuando cambia: al confirmar, a los 180 s sin
// confirmar (NO TOMADA) y al saltear una toma vencida. Nunca en bucle.
namespace core {

constexpr uint8_t HISTORY_MAX = 30;
// 30 lineas de hasta 96 bytes (etiqueta de 24 con todo escapado) + '\n'.
constexpr size_t HISTORY_FILE_MAX = 3072;
constexpr size_t HISTORY_LINE_MAX = 112;

struct HistoryEntry {
  uint32_t scheduledUtc = 0;  // la toma programada
  uint32_t takenUtc = 0;      // cuando se confirmo; 0 = no tomada
  uint16_t alarmId = 0;
  char label[cfg::LABEL_MAX + 1] = {0};
  bool taken() const { return takenUtc != 0; }
};

class HistoryLog {
 public:
  void clear() { count_ = 0; }
  uint8_t count() const { return count_; }
  // 0 = la mas nueva.
  const HistoryEntry& newest(uint8_t index) const;
  // Agrega la toma o, si ya estaba (misma hora programada y alarma), la actualiza. Con la
  // lista llena se va la mas vieja. true si cambio algo (hay que guardar).
  bool record(const HistoryEntry& entry);
  // JSONL, de la mas vieja a la mas nueva. 0 si no entra.
  size_t write(char* out, size_t cap) const;
  // Lee el archivo; las lineas rotas se saltean. Se queda con las ultimas HISTORY_MAX.
  void parse(const char* text, size_t len);

 private:
  HistoryEntry items_[HISTORY_MAX];  // de la mas vieja a la mas nueva
  uint8_t count_ = 0;
};

// `{"s":1790002800,"t":1790002980,"i":1,"n":"ENALAPRIL Blanca"}` (t = 0: no tomada).
size_t historyLine(const HistoryEntry& entry, char* out, size_t cap);
bool parseHistoryLine(const char* line, size_t len, HistoryEntry& out);

// Dos filas de una toma: fila 0 "Mi 28/10 08:00" (la programada); fila 1 "OK 08:03 ENALAPR" o
// "NO TOMADA". Hoy sin uso en pantalla (el historial salio del menu); queda con sus tests.
void historyRows(const HistoryEntry& entry, int32_t tzOffsetMin, char* row0, char* row1, size_t cap);
// Reposo: "Tomo Mi 08:03" (hora real) o "No tomo Mi 08:00" (programada).
void lastDoseRow(const HistoryEntry& entry, int32_t tzOffsetMin, char* out, size_t cap);

}  // namespace core
