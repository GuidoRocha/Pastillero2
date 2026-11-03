#include "core/event_queue.h"

#include <string.h>

#include "core/event_json.h"

namespace core {

bool AckSet::add(const EventRef& ref) {
  if (ref.empty()) return false;
  if (contains(ref)) return true;
  if (count >= CAPACITY) return false;
  refs[count] = ref;
  count += 1;
  return true;
}

bool AckSet::contains(const EventRef& ref) const {
  for (uint8_t i = 0; i < count; i += 1) {
    if (refs[i] == ref) return true;
  }
  return false;
}

EventQueue::EventQueue(LineStore& store, const char* deviceCode, uint16_t max)
    : store_(store), max_(max == 0 ? 1 : max) {
  memset(code_, 0, sizeof(code_));
  if (hasDeviceCodeShape(deviceCode)) memcpy(code_, deviceCode, DEVICE_CODE_LEN);
}

bool EventQueue::refOf(const char* line, size_t len, EventRef& out) const {
  if (code_[0] == '\0' || line == nullptr || len == 0 || len > EVENT_LINE_MAX) return false;
  if (!isWellFormedEventLine(line, len)) return false;
  char id[EVENT_ID_MAX];
  if (!lineEventId(line, len, id, sizeof(id))) return false;
  return parseEventId(id, strlen(id), code_, out);
}

QueueStats EventQueue::stats() {
  struct Counter final : LineVisitor {
    explicit Counter(const EventQueue& q) : queue(q) {}
    bool visit(size_t, const char* line, size_t len, bool terminated) override {
      if (!terminated) {
        result.partialTail = true;
        return true;
      }
      EventRef ref;
      if (queue.refOf(line, len, ref)) {
        result.valid += 1;
      } else {
        result.invalid += 1;
      }
      return true;
    }
    const EventQueue& queue;
    QueueStats result;
  } counter(*this);
  counter.result.ok = store_.forEachLine(counter);
  return counter.result;
}

bool EventQueue::contains(const EventRef& ref) {
  struct Finder final : LineVisitor {
    Finder(const EventQueue& q, const EventRef& w) : queue(q), wanted(w) {}
    bool visit(size_t, const char* line, size_t len, bool terminated) override {
      EventRef ref;
      if (terminated && queue.refOf(line, len, ref) && ref == wanted) {
        found = true;
        return false;
      }
      return true;
    }
    const EventQueue& queue;
    const EventRef& wanted;
    bool found = false;
  } finder(*this, ref);
  return store_.forEachLine(finder) && finder.found;
}

EnqueueResult EventQueue::enqueue(const char* line, size_t len) {
  EnqueueResult result;
  EventRef ref;
  if (!refOf(line, len, ref)) {
    result.status = EnqueueStatus::InvalidLine;
    return result;
  }

  // Una sola pasada: si ya esta, cuantas validas hay y si queda basura para sacar.
  struct Scanner final : LineVisitor {
    Scanner(const EventQueue& q, const EventRef& w) : queue(q), wanted(w) {}
    bool visit(size_t, const char* l, size_t n, bool terminated) override {
      if (!terminated) {
        partialTail = true;
        return true;
      }
      EventRef r;
      if (!queue.refOf(l, n, r)) {
        invalid += 1;
        return true;
      }
      valid += 1;
      if (r == wanted) found = true;
      return true;
    }
    const EventQueue& queue;
    const EventRef& wanted;
    uint16_t valid = 0;
    uint16_t invalid = 0;
    bool partialTail = false;
    bool found = false;
  } scan(*this, ref);
  if (!store_.forEachLine(scan)) return result;  // StoreError
  if (scan.found) {
    result.status = EnqueueStatus::AlreadyQueued;
    return result;
  }

  const uint16_t overflow = scan.valid >= max_ ? static_cast<uint16_t>(scan.valid - max_ + 1) : 0;
  if (scan.partialTail || scan.invalid > 0 || overflow > 0) {
    struct Keeper final : LineFilter {
      Keeper(const EventQueue& q, uint16_t skip) : queue(q), skipValid(skip) {}
      bool keep(size_t, const char* l, size_t n, bool terminated) override {
        EventRef r;
        if (!terminated || !queue.refOf(l, n, r)) return false;  // resto cortado o corrupta
        if (skipValid > 0) {                                     // las mas viejas, por el tope
          skipValid -= 1;
          return false;
        }
        return true;
      }
      const EventQueue& queue;
      uint16_t skipValid;
    } keeper(*this, overflow);
    if (!store_.rewrite(keeper)) return result;  // StoreError, nada se perdio
    result.dropped = static_cast<uint16_t>(scan.invalid + overflow);
  }

  if (!store_.append(line, len) || !store_.append("\n", 1)) return result;  // StoreError
  result.status = EnqueueStatus::Appended;
  return result;
}

BatchResult EventQueue::buildBatch(char* out, size_t cap, uint8_t maxEvents) {
  static const char kOpen[] = "{\"events\":[";
  static const char kClose[] = "]}";
  constexpr size_t openLen = sizeof(kOpen) - 1;
  constexpr size_t closeLen = sizeof(kClose) - 1;
  BatchResult result;
  if (out == nullptr || cap == 0) return result;
  out[0] = '\0';
  if (cap < openLen + closeLen + 1 || maxEvents == 0) return result;

  struct Builder final : LineVisitor {
    Builder(const EventQueue& q, char* o, size_t c, uint8_t m) : queue(q), out(o), cap(c), max(m) {}
    bool visit(size_t, const char* l, size_t n, bool terminated) override {
      EventRef r;
      if (!terminated || !queue.refOf(l, n, r)) return true;  // la basura no se manda
      if (events >= max) {
        more = true;  // hay una valida mas despues del tope
        return false;
      }
      const size_t sep = events > 0 ? 1 : 0;
      if (used + sep + n + closeLen + 1 > cap) {
        if (events == 0) {
          headTooLong = true;
        } else {
          more = true;  // no entra en este lote (p. ej. un local_change grande): va en el proximo
        }
        return false;
      }
      if (sep == 1) out[used++] = ',';
      memcpy(out + used, l, n);
      used += n;
      events += 1;
      return true;
    }
    const EventQueue& queue;
    char* out;
    size_t cap;
    uint8_t max;
    size_t used = openLen;
    uint8_t events = 0;
    bool headTooLong = false;
    bool more = false;
  } builder(*this, out, cap, maxEvents);

  memcpy(out, kOpen, openLen);
  if (!store_.forEachLine(builder) || builder.events == 0) {
    out[0] = '\0';
    result.headTooLong = builder.headTooLong;
    return result;
  }
  memcpy(out + builder.used, kClose, closeLen);
  const size_t length = builder.used + closeLen;
  out[length] = '\0';
  result.events = builder.events;
  result.length = length;
  result.more = builder.more;
  return result;
}

namespace {

// `"type":"<type>"` dentro de la linea (las escribe core/event_json: id primero, type despues).
bool lineHasType(const char* line, size_t len, const char* type) {
  static const char kPre[] = "\"type\":\"";
  constexpr size_t preLen = sizeof(kPre) - 1;
  const size_t typeLen = strlen(type);
  const size_t need = preLen + typeLen + 1;
  if (typeLen == 0 || len < need) return false;
  for (size_t i = 0; i + need <= len; i += 1) {
    if (memcmp(line + i, kPre, preLen) == 0 && memcmp(line + i + preLen, type, typeLen) == 0 &&
        line[i + preLen + typeLen] == '"') {
      return true;
    }
  }
  return false;
}

}  // namespace

bool EventQueue::containsType(const char* type, const EventRef* among, uint8_t amongCount) {
  if (type == nullptr) return false;
  struct Finder final : LineVisitor {
    Finder(const EventQueue& q, const char* t, const EventRef* a, uint8_t n) : queue(q), type(t), among(a), count(n) {}
    bool visit(size_t, const char* l, size_t n, bool terminated) override {
      EventRef r;
      if (!terminated || !queue.refOf(l, n, r)) return true;
      if (among != nullptr) {
        bool listed = false;
        for (uint8_t i = 0; i < count && !listed; i += 1) listed = among[i] == r;
        if (!listed) return true;
      }
      if (lineHasType(l, n, type)) {
        found = true;
        return false;
      }
      return true;
    }
    const EventQueue& queue;
    const char* type;
    const EventRef* among;
    uint8_t count;
    bool found = false;
  } finder(*this, type, among, amongCount);
  if (among != nullptr && amongCount == 0) return false;
  return store_.forEachLine(finder) && finder.found;
}

CompactResult EventQueue::compact(const AckSet& acked) {
  CompactResult result;
  struct Counter final : LineVisitor {
    Counter(const EventQueue& q, const AckSet& a) : queue(q), acked(a) {}
    bool visit(size_t, const char* l, size_t n, bool terminated) override {
      if (!terminated) {
        partialTail = true;
        return true;
      }
      EventRef r;
      if (!queue.refOf(l, n, r)) {
        invalid += 1;
      } else if (acked.contains(r)) {
        removable += 1;
      }
      return true;
    }
    const EventQueue& queue;
    const AckSet& acked;
    uint16_t removable = 0;
    uint16_t invalid = 0;
    bool partialTail = false;
  } counter(*this, acked);
  if (!store_.forEachLine(counter)) {
    result.ok = false;
    return result;
  }
  if (counter.removable == 0 && counter.invalid == 0 && !counter.partialTail) return result;

  struct Keeper final : LineFilter {
    Keeper(const EventQueue& q, const AckSet& a) : queue(q), acked(a) {}
    bool keep(size_t, const char* l, size_t n, bool terminated) override {
      EventRef r;
      return terminated && queue.refOf(l, n, r) && !acked.contains(r);
    }
    const EventQueue& queue;
    const AckSet& acked;
  } keeper(*this, acked);
  if (!store_.rewrite(keeper)) {
    result.ok = false;
    return result;
  }
  result.removed = counter.removable;
  result.dropped = counter.invalid;
  return result;
}

}  // namespace core
