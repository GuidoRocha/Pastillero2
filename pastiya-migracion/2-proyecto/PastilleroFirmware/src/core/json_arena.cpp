#include "core/json_arena.h"

#include <string.h>

#include <cstddef>

namespace core {

namespace {

constexpr size_t kAlign = alignof(std::max_align_t);

constexpr size_t alignUp(size_t n) { return (n + kAlign - 1) & ~(kAlign - 1); }

// Cada bloque lleva adelante su tamano pedido: `reallocate` lo necesita para copiar.
constexpr size_t kHeader = alignUp(sizeof(size_t));

}  // namespace

JsonArena::JsonArena(uint8_t* buffer, size_t capacity)
    : base_(buffer), capacity_(buffer == nullptr ? 0 : capacity) {
  const uintptr_t address = reinterpret_cast<uintptr_t>(buffer);
  const size_t pad = (kAlign - address % kAlign) % kAlign;
  start_ = pad < capacity_ ? pad : capacity_;
  top_ = start_;
  peak_ = start_;
}

void JsonArena::reset() {
  top_ = start_;
  last_ = SIZE_MAX;
}

void* JsonArena::allocate(size_t size) {
  const size_t need = kHeader + alignUp(size);
  if (need < size || capacity_ - top_ < need) return nullptr;
  uint8_t* block = base_ + top_;
  memcpy(block, &size, sizeof(size));
  last_ = top_;
  top_ += need;
  if (top_ > peak_) peak_ = top_;
  return block + kHeader;
}

void JsonArena::deallocate(void* pointer) {
  if (pointer == nullptr || last_ == SIZE_MAX) return;
  if (static_cast<uint8_t*>(pointer) == base_ + last_ + kHeader) {
    top_ = last_;
    last_ = SIZE_MAX;
  }
}

void* JsonArena::reallocate(void* pointer, size_t newSize) {
  if (pointer == nullptr) return allocate(newSize);
  uint8_t* data = static_cast<uint8_t*>(pointer);
  size_t oldSize = 0;
  memcpy(&oldSize, data - kHeader, sizeof(oldSize));

  // El ultimo bloque crece o se achica en el lugar.
  if (last_ != SIZE_MAX && data == base_ + last_ + kHeader) {
    const size_t need = kHeader + alignUp(newSize);
    if (need < newSize || capacity_ - last_ < need) return nullptr;
    memcpy(data - kHeader, &newSize, sizeof(newSize));
    top_ = last_ + need;
    if (top_ > peak_) peak_ = top_;
    return pointer;
  }

  // Otro bloque: uno nuevo con copia; el viejo queda ocupado hasta `reset()`.
  void* fresh = allocate(newSize);
  if (fresh == nullptr) return nullptr;
  memcpy(fresh, pointer, oldSize < newSize ? oldSize : newSize);
  return fresh;
}

}  // namespace core
