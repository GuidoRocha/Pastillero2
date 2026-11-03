#pragma once
// LineStore en memoria para los tests: el contenido crudo del archivo como string, con
// `Power` para simular un corte en cualquier byte de un append (queda un resto sin '\n'),
// o antes de un rewrite (que es atomico: entero o nada, como temporal + rename).
#include <stddef.h>

#include <string>

#include "core/event_queue.h"

struct Power {
  long remaining = -1;  // < 0: sin limite
  bool dead = false;
  long used = 0;

  // Gasta una unidad; false si la energia ya se corto (y desde ahi, siempre false).
  bool spend() {
    if (dead) return false;
    if (remaining == 0) {
      dead = true;
      return false;
    }
    if (remaining > 0) remaining -= 1;
    used += 1;
    return true;
  }
};

class MemoryLineStore final : public core::LineStore {
 public:
  std::string content;
  Power* power = nullptr;
  int appends = 0;
  int rewrites = 0;
  bool failReads = false;

  bool forEachLine(core::LineVisitor& visitor) override {
    if (failReads) return false;
    size_t start = 0;
    size_t index = 0;
    while (start < content.size()) {
      const size_t nl = content.find('\n', start);
      if (nl == std::string::npos) {
        visitor.visit(index, content.data() + start, content.size() - start, false);
        return true;
      }
      if (!visitor.visit(index, content.data() + start, nl - start, true)) return true;
      start = nl + 1;
      index += 1;
    }
    return true;
  }

  bool append(const char* data, size_t len) override {
    appends += 1;
    for (size_t i = 0; i < len; i += 1) {
      if (power != nullptr && !power->spend()) return false;
      content.push_back(data[i]);
    }
    return true;
  }

  bool rewrite(core::LineFilter& filter) override {
    if (power != nullptr && !power->spend()) return false;
    std::string next;
    size_t start = 0;
    size_t index = 0;
    while (start < content.size()) {
      const size_t nl = content.find('\n', start);
      const bool terminated = nl != std::string::npos;
      const size_t end = terminated ? nl : content.size();
      if (filter.keep(index, content.data() + start, end - start, terminated)) {
        next.append(content, start, end - start);
        next.push_back('\n');
      }
      if (!terminated) break;
      start = nl + 1;
      index += 1;
    }
    content.swap(next);
    rewrites += 1;
    return true;
  }
};
