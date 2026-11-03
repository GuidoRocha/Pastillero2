#pragma once
#include <stddef.h>
#include <stdint.h>

#include "core/event_queue.h"

// LittleFS (spec §9): se abre una vez. Escrituras atomicas (temporal + rename) y la cola de
// eventos como LineStore de core/event_queue.
namespace hal {

bool storageBegin();
bool storageReady();

// Lee el archivo entero (hasta cap-1 bytes) y termina en '\0'. false si no existe o no entra.
bool readFile(const char* path, char* buf, size_t cap, size_t& len);
// Escribe en `<path>.tmp` y renombra: si se corta, queda el archivo anterior entero.
bool writeFileAtomic(const char* path, const char* data, size_t len);
bool removeFile(const char* path);
bool fileExists(const char* path);

class FileLineStore final : public core::LineStore {
 public:
  explicit FileLineStore(const char* path) : path_(path) {}
  bool forEachLine(core::LineVisitor& visitor) override;
  bool append(const char* data, size_t len) override;
  bool rewrite(core::LineFilter& filter) override;

 private:
  const char* path_;
};

}  // namespace hal
