#pragma once
#include <stddef.h>
#include <stdint.h>

#include <ArduinoJson.h>

namespace core {

// Asignador de tamano fijo para ArduinoJson 7, que ya no tiene StaticJsonDocument: todo
// sale de un buffer que provee quien llama (estatico en el HAL), sin malloc despues del
// arranque (CLAUDE.md). Es una pila: solo libera el ultimo bloque y `reset()` la vacia entre
// usos. Si no alcanza devuelve nullptr y el parseo termina en NoMemory, nunca en un cuelgue.
class JsonArena final : public ArduinoJson::Allocator {
 public:
  JsonArena(uint8_t* buffer, size_t capacity);

  void* allocate(size_t size) override;
  void deallocate(void* pointer) override;
  void* reallocate(void* pointer, size_t newSize) override;

  void reset();
  size_t used() const { return top_ - start_; }
  size_t peak() const { return peak_ - start_; }

 private:
  uint8_t* base_;
  size_t capacity_;
  size_t start_ = 0;
  size_t top_ = 0;
  size_t last_ = SIZE_MAX;  // offset de la cabecera del ultimo bloque; SIZE_MAX si no hay
  size_t peak_ = 0;
};

}  // namespace core
