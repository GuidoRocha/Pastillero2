#pragma once
#include <stddef.h>
#include <stdint.h>
#include <string.h>

// Redes que encontro la busqueda de "Wi-Fi > Elegir red" (28/10: el portal no anda con todos los
// celulares, el dueno pidio poder escribir la clave en el pastillero). Sin vacias (ocultas), sin
// repetidas (varios AP de la misma red: queda la senal mas fuerte), ordenadas de mas fuerte a mas
// debil y como mucho MAX (si hay mas, salen las mas debiles).
namespace core {

struct WifiList {
  static constexpr uint8_t MAX = 8;
  static constexpr size_t SSID_CAP = 33;  // 32 bytes + '\0'

  uint8_t count = 0;
  char ssid[MAX][SSID_CAP] = {};
  int8_t rssi[MAX] = {};

  void clear() {
    count = 0;
    memset(ssid, 0, sizeof(ssid));
    memset(rssi, 0, sizeof(rssi));
  }

  void add(const char* name, int32_t dbm) {
    if (name == nullptr || name[0] == '\0' || strlen(name) >= SSID_CAP) return;
    const int8_t level = static_cast<int8_t>(dbm < -127 ? -127 : (dbm > 0 ? 0 : dbm));
    for (uint8_t i = 0; i < count; i += 1) {
      if (strcmp(ssid[i], name) != 0) continue;
      if (level <= rssi[i]) return;
      remove(i);  // la misma red con mas senal: se vuelve a ubicar
      break;
    }
    uint8_t at = count;
    while (at > 0 && rssi[at - 1] < level) at -= 1;
    if (at >= MAX) return;  // mas debil que todas y no entra
    const uint8_t last = count < MAX ? count : static_cast<uint8_t>(MAX - 1);
    for (uint8_t i = last; i > at; i -= 1) {
      memcpy(ssid[i], ssid[i - 1], SSID_CAP);
      rssi[i] = rssi[i - 1];
    }
    memset(ssid[at], 0, SSID_CAP);
    memcpy(ssid[at], name, strlen(name));
    rssi[at] = level;
    if (count < MAX) count += 1;
  }

 private:
  void remove(uint8_t i) {
    for (uint8_t k = i; k + 1 < count; k += 1) {
      memcpy(ssid[k], ssid[k + 1], SSID_CAP);
      rssi[k] = rssi[k + 1];
    }
    count -= 1;
    memset(ssid[count], 0, SSID_CAP);
    rssi[count] = 0;
  }
};

// Resultado de probar una red (hal::Net::pollJoin), para el mensaje del menu.
enum class WifiJoinResult : uint8_t { Ok, WrongPassword, NoNetwork, Failed };

}  // namespace core
