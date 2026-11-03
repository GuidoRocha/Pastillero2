#pragma once
#include <stddef.h>
#include <stdint.h>

// Nombre y color de la pastilla (ADR 0004), puros. La etiqueta `n` del contrato (<= 24 ASCII)
// es la fuente de verdad: "<NOMBRE> <Color>" (p. ej. "ENALAPRIL Blanca"). El nombre y el color
// se sacan de ahi al mostrar o editar, y se vuelven a juntar solo si alguien los cambio: una
// etiqueta que llega del servidor y no se toca no se reescribe.
namespace core {

constexpr uint8_t NAME_MAX = 12;     // nombre editable en el pastillero
constexpr uint8_t COLOR_COUNT = 12;  // incluye "Sin color"
constexpr uint8_t COLOR_NONE = 11;   // "Sin color": no va en la etiqueta
// Marca de "fin" en el selector de letras (no es un caracter del nombre).
constexpr char NAME_END = '\0';

// "Blanca", "Rosa", "Amarilla", "Celeste", "Naranja", "Roja", "Verde", "Azul", "Marron",
// "Violeta", "Sellada", "Sin color". Fuera de rango: "Sin color".
const char* colorName(uint8_t color);
// Sin distinguir mayusculas; COLOR_COUNT si no es de la lista.
uint8_t parseColor(const char* text);

// Separa la etiqueta: si la ultima palabra (o "Sin color") es un color de la lista, ese es el
// color y el resto (sin espacios en los bordes) el nombre; si no, todo es nombre y el color es
// COLOR_NONE. El nombre se recorta a `nameCap - 1`.
void splitLabel(const char* label, char* name, size_t nameCap, uint8_t& color);

// "<nombre> <Color>", "<nombre>", "<Color>" o DEFAULT_LABEL si no hay ninguno (ADR 0016: una
// etiqueta vacia invalida el set). `out` con lugar para LABEL_MAX + 1.
void composeLabel(const char* name, uint8_t color, char* out, size_t cap);

// Selector de letras: A-Z, 0-9, espacio, '-' y NAME_END, en ronda.
char nameCharStep(char c, bool forward);
bool isNameChar(char c);

// Texto libre (consola, etiqueta vieja) -> nombre: mayusculas, '_' = espacio, sin lo que no
// esta en el alfabeto, sin espacios en los bordes, hasta NAME_MAX. `out` >= NAME_MAX + 1.
void normalizeName(const char* in, char* out, size_t cap);

}  // namespace core
