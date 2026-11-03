#include "core/pill_label.h"

#include <stdio.h>
#include <string.h>

#include "config.h"
#include "core/alarm_set.h"

namespace core {

namespace {

const char* const COLORS[COLOR_COUNT] = {"Blanca", "Rosa",  "Amarilla", "Celeste", "Naranja", "Roja",
                                         "Verde",  "Azul",  "Marron",   "Violeta", "Sellada", "Sin color"};

// Orden del selector: letras, numeros, espacio, guion y "fin".
const char ALPHABET[] = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789 -";
constexpr int ALPHABET_LEN = static_cast<int>(sizeof(ALPHABET) - 1);

char upper(char c) { return c >= 'a' && c <= 'z' ? static_cast<char>(c - 'a' + 'A') : c; }

bool equalsIgnoreCase(const char* a, size_t aLen, const char* b) {
  if (strlen(b) != aLen) return false;
  for (size_t i = 0; i < aLen; i += 1) {
    if (upper(a[i]) != upper(b[i])) return false;
  }
  return true;
}

uint8_t matchColor(const char* text, size_t len) {
  for (uint8_t i = 0; i < COLOR_COUNT; i += 1) {
    if (equalsIgnoreCase(text, len, COLORS[i])) return i;
  }
  return COLOR_COUNT;
}

// Copia [from, to) sin espacios en los bordes, recortado a cap - 1.
void copyTrimmed(const char* from, const char* to, char* out, size_t cap) {
  if (out == nullptr || cap == 0) return;
  while (from < to && *from == ' ') from += 1;
  while (to > from && to[-1] == ' ') to -= 1;
  size_t n = static_cast<size_t>(to - from);
  if (n > cap - 1) n = cap - 1;
  memcpy(out, from, n);
  out[n] = '\0';
  // Recortar puede dejar un espacio al final.
  while (n > 0 && out[n - 1] == ' ') out[--n] = '\0';
}

}  // namespace

const char* colorName(uint8_t color) { return color < COLOR_COUNT ? COLORS[color] : COLORS[COLOR_NONE]; }

uint8_t parseColor(const char* text) {
  if (text == nullptr) return COLOR_COUNT;
  return matchColor(text, strlen(text));
}

void splitLabel(const char* label, char* name, size_t nameCap, uint8_t& color) {
  color = COLOR_NONE;
  if (name != nullptr && nameCap > 0) name[0] = '\0';
  if (label == nullptr) return;
  const char* end = label + strlen(label);
  while (end > label && end[-1] == ' ') end -= 1;
  // "Sin color" son dos palabras: se prueba primero.
  const size_t sinLen = strlen(COLORS[COLOR_NONE]);
  if (static_cast<size_t>(end - label) >= sinLen &&
      equalsIgnoreCase(end - sinLen, sinLen, COLORS[COLOR_NONE]) &&
      (end - sinLen == label || end[-static_cast<long>(sinLen) - 1] == ' ')) {
    copyTrimmed(label, end - sinLen, name, nameCap);
    return;
  }
  const char* word = end;
  while (word > label && word[-1] != ' ') word -= 1;
  const uint8_t c = matchColor(word, static_cast<size_t>(end - word));
  if (c < COLOR_COUNT) {
    color = c;
    copyTrimmed(label, word, name, nameCap);
    return;
  }
  copyTrimmed(label, end, name, nameCap);
}

void composeLabel(const char* name, uint8_t color, char* out, size_t cap) {
  if (out == nullptr || cap == 0) return;
  char trimmed[cfg::LABEL_MAX + 1];
  copyTrimmed(name != nullptr ? name : "", name != nullptr ? name + strlen(name) : "", trimmed, sizeof(trimmed));
  const bool hasColor = color < COLOR_COUNT && color != COLOR_NONE;
  if (hasColor) {
    // El color tiene que entrar entero en los 24 del contrato: se recorta el nombre.
    const size_t avail = cfg::LABEL_MAX - 1 - strlen(COLORS[color]);
    size_t n = strlen(trimmed);
    if (n > avail) {
      n = avail;
      trimmed[n] = '\0';
      while (n > 0 && trimmed[n - 1] == ' ') trimmed[--n] = '\0';
    }
  }
  char buf[64];
  if (trimmed[0] != '\0' && hasColor) {
    snprintf(buf, sizeof(buf), "%s %s", trimmed, COLORS[color]);
  } else if (trimmed[0] != '\0') {
    snprintf(buf, sizeof(buf), "%s", trimmed);
  } else if (hasColor) {
    snprintf(buf, sizeof(buf), "%s", COLORS[color]);
  } else {
    snprintf(buf, sizeof(buf), "%s", DEFAULT_LABEL);
  }
  // Mismo saneado que el contrato (<= 24 ASCII imprimible).
  char safe[cfg::LABEL_MAX + 1];
  sanitizeLabel(buf, safe);
  snprintf(out, cap, "%s", safe);
}

bool isNameChar(char c) { return c != '\0' && strchr(ALPHABET, c) != nullptr; }

char nameCharStep(char c, bool forward) {
  // Posiciones 0..ALPHABET_LEN-1 son letras; ALPHABET_LEN es "fin".
  int pos = ALPHABET_LEN;
  if (c != NAME_END) {
    const char* p = strchr(ALPHABET, upper(c));
    pos = p != nullptr ? static_cast<int>(p - ALPHABET) : 0;
  }
  const int count = ALPHABET_LEN + 1;
  pos = forward ? (pos + 1) % count : (pos + count - 1) % count;
  return pos == ALPHABET_LEN ? NAME_END : ALPHABET[pos];
}

void normalizeName(const char* in, char* out, size_t cap) {
  if (out == nullptr || cap == 0) return;
  char buf[NAME_MAX + 1];
  size_t n = 0;
  if (in != nullptr) {
    for (const char* p = in; *p != '\0' && n < NAME_MAX; p += 1) {
      char c = upper(*p);
      if (c == '_') c = ' ';
      if (!isNameChar(c)) continue;
      if (c == ' ' && n == 0) continue;  // sin espacios al principio
      buf[n++] = c;
    }
  }
  while (n > 0 && buf[n - 1] == ' ') n -= 1;
  buf[n] = '\0';
  snprintf(out, cap, "%s", buf);
}

}  // namespace core
