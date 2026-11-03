#include "hal/storage.h"

#include <Arduino.h>
#include <LittleFS.h>

#include <stdio.h>
#include <string.h>

namespace hal {

namespace {

bool ready = false;
// Una linea de la cola (la mas larga es un local_change, core::EVENT_LINE_MAX) + '\0'.
char lineBuf[core::EVENT_LINE_MAX + 1];

void tmpPath(const char* path, char* out, size_t cap) { snprintf(out, cap, "%s.tmp", path); }

// Recorre las lineas de un archivo abierto. Una linea mas larga que el buffer llega cortada
// (la cola la descarta como basura).
template <typename Fn>
bool eachLine(File& f, Fn&& fn) {
  size_t index = 0;
  size_t n = 0;
  uint8_t chunk[128];
  while (f.available() > 0) {
    const size_t got = f.read(chunk, sizeof(chunk));
    if (got == 0) return false;
    for (size_t k = 0; k < got; k += 1) {
      const char c = static_cast<char>(chunk[k]);
      if (c == '\n') {
        if (n <= core::EVENT_LINE_MAX) lineBuf[n] = '\0';
        if (!fn(index, lineBuf, n, true)) return true;
        index += 1;
        n = 0;
        if ((index & 0x0F) == 0) yield();
      } else if (n < core::EVENT_LINE_MAX) {
        lineBuf[n++] = c;
      } else {
        // Se pasa del tope: se informa con largo EVENT_LINE_MAX + 1 y la cola la descarta.
        n = core::EVENT_LINE_MAX + 1;
      }
    }
  }
  if (n > 0) {
    if (n <= core::EVENT_LINE_MAX) lineBuf[n] = '\0';
    fn(index, lineBuf, n, false);  // resto sin '\n': escritura cortada
  }
  return true;
}

}  // namespace

bool storageBegin() {
  if (ready) return true;
  // LittleFS.begin() formatea si no monta, sin mirar si la flash real alcanza para el mapa
  // del linker (d1_mini: 4 MB, FS desde ~0x300000). Con una flash mas chica esa zona se
  // espeja sobre el principio y formatear borraria el bootloader y el firmware.
  const uint32_t realSize = ESP.getFlashChipRealSize();
  const uint32_t mapSize = ESP.getFlashChipSize();
  Serial.printf("[fs] flash real %lu KB, mapa %lu KB\n", static_cast<unsigned long>(realSize / 1024u),
                static_cast<unsigned long>(mapSize / 1024u));
  if (realSize < mapSize) {
    Serial.println("[fs] la flash real es mas chica que el mapa: NO monto LittleFS (sin alarmas ni cola)");
    return false;
  }
  ready = LittleFS.begin();  // formatea si no hay un sistema de archivos (autoFormat)
  if (!ready) Serial.println("[fs] LittleFS no monta: sin alarmas guardadas ni cola");
  return ready;
}

bool storageReady() { return ready; }

bool readFile(const char* path, char* buf, size_t cap, size_t& len) {
  len = 0;
  if (!ready || cap == 0 || !LittleFS.exists(path)) return false;
  File f = LittleFS.open(path, "r");
  if (!f) return false;
  const size_t size = f.size();
  if (size + 1 > cap) {
    f.close();
    return false;
  }
  len = f.read(reinterpret_cast<uint8_t*>(buf), size);
  f.close();
  buf[len] = '\0';
  return len == size;
}

bool writeFileAtomic(const char* path, const char* data, size_t len) {
  if (!ready) return false;
  char tmp[40];
  tmpPath(path, tmp, sizeof(tmp));
  File f = LittleFS.open(tmp, "w");
  if (!f) return false;
  const size_t written = f.write(reinterpret_cast<const uint8_t*>(data), len);
  f.close();
  if (written != len) {
    LittleFS.remove(tmp);
    return false;
  }
  // rename de LittleFS reemplaza el destino.
  return LittleFS.rename(tmp, path);
}

bool removeFile(const char* path) { return ready && (!LittleFS.exists(path) || LittleFS.remove(path)); }

bool fileExists(const char* path) { return ready && LittleFS.exists(path); }

bool FileLineStore::forEachLine(core::LineVisitor& visitor) {
  if (!ready) return false;
  if (!LittleFS.exists(path_)) return true;  // cola vacia
  File f = LittleFS.open(path_, "r");
  if (!f) return false;
  const bool ok = eachLine(f, [&](size_t i, const char* l, size_t n, bool term) {
    return visitor.visit(i, l, n, term);
  });
  f.close();
  return ok;
}

bool FileLineStore::append(const char* data, size_t len) {
  if (!ready) return false;
  File f = LittleFS.open(path_, "a");
  if (!f) return false;
  const size_t written = f.write(reinterpret_cast<const uint8_t*>(data), len);
  f.close();
  return written == len;
}

bool FileLineStore::rewrite(core::LineFilter& filter) {
  if (!ready) return false;
  char tmp[40];
  tmpPath(path_, tmp, sizeof(tmp));
  File out = LittleFS.open(tmp, "w");
  if (!out) return false;
  bool ok = true;
  if (LittleFS.exists(path_)) {
    File in = LittleFS.open(path_, "r");
    if (!in) {
      out.close();
      LittleFS.remove(tmp);
      return false;
    }
    ok = eachLine(in, [&](size_t i, const char* l, size_t n, bool term) {
      if (filter.keep(i, l, n, term)) {
        if (out.write(reinterpret_cast<const uint8_t*>(l), n) != n || out.write('\n') != 1) {
          ok = false;
          return false;
        }
      }
      return true;
    }) && ok;
    in.close();
  }
  out.close();
  if (!ok) {
    LittleFS.remove(tmp);
    return false;
  }
  return LittleFS.rename(tmp, path_);
}

}  // namespace hal
