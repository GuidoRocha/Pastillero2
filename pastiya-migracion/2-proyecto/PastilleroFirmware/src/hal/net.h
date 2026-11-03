#pragma once
#include <stddef.h>
#include <stdint.h>

#include "core/wifi_list.h"

// Wi-Fi para tres cosas (ADR 0003 y 0006): NTP (al arrancar y cada 6 h), la conexion con el
// backend (sync y eventos) y el portal de WiFiManager para cargar la red. Las tres son maquinas
// de estado que se avanzan desde el loop: conectar no bloquea, los botones y la alarma siguen
// andando. Fuera de eso la radio esta apagada (WIFI_OFF + forceSleepBegin).
//
// Reconexion rapida (spec §4): BSSID y canal del ultimo AP (la app los guarda en la memoria
// RTC, sobreviven a CONFIRMAR) mas un hash del SSID guardado; si coinciden se conecta directo a
// ese AP y si en WIFI_FAST_TIMEOUT_MS no conecto, conexion normal. Nada de esto escribe la
// flash: WiFi.persistent(false), la red la guarda solo WiFiManager.
namespace hal {

enum class NtpState : uint8_t { Idle, Running, Done, Failed };
enum class PortalState : uint8_t { Idle, Running, Saved, Ended };
enum class StationState : uint8_t { Idle, Connecting, Connected, Failed };
enum class ScanState : uint8_t { Idle, Running, Done, Failed };

struct WifiHint {
  uint8_t bssid[6] = {0, 0, 0, 0, 0, 0};
  uint8_t channel = 0;  // 0 = sin datos
  uint8_t ssidHash = 0;
  bool valid() const { return channel >= 1 && channel <= 14; }
};

class Net {
 public:
  // `apName`: la red del portal ("Pastiya", cfg::AP_NAME). Deja la radio apagada.
  void begin(const char* apName);
  const char* apName() const { return apName_; }

  // Hay red guardada (WiFiManager la guarda en la config del SDK).
  bool hasCredentials() const;

  // Pista de reconexion: la que viene de la memoria RTC al arrancar y la que queda despues de
  // cada conexion buena (para guardarla de nuevo).
  void setHint(const WifiHint& hint) { hint_ = hint; }
  const WifiHint& hint() const { return hint_; }

  // NTP: radio prendida, conecta con la red guardada, pide la hora UTC y apaga la radio.
  bool startNtp();
  // Avanza. En Done deja en `epochMs` la hora UTC; Done y Failed vuelven a Idle al leerse.
  NtpState pollNtp(uint64_t& epochMs);
  bool ntpRunning() const { return ntp_ == NtpState::Running; }
  void abortNtp();

  // Conexion para el backend: prende la radio y conecta (rapida si la pista sirve), con tope
  // `timeoutMs` para quedar conectado. false si no hay red guardada o la radio esta ocupada.
  bool startStation(uint32_t timeoutMs);
  StationState pollStation();
  bool stationRunning() const { return station_ == StationState::Connecting || station_ == StationState::Connected; }
  void stopStation();  // radio apagada
  bool lastConnectWasFast() const { return lastFast_; }
  uint32_t lastConnectMs() const { return lastConnectMs_; }

  bool startPortal();
  // Guarda la red de la casa en la config del SDK (la misma que usa WiFiManager), sin el portal.
  // Escribe la flash una vez. Deja la radio apagada. No loguea la clave.
  bool setCredentials(const char* ssid, const char* pass);
  PortalState pollPortal();
  bool portalRunning() const { return portal_ == PortalState::Running; }
  void stopPortal();
  uint32_t portalElapsedMs() const;

  // "Wi-Fi > Elegir red" del menu. Buscar redes (modo estacion, sin conectarse; no bloquea):
  // pollScan devuelve Done/Failed una vez, con la lista en `out`, y apaga la radio.
  bool startScan();
  ScanState pollScan(core::WifiList& out);
  bool scanRunning() const { return scan_ == ScanState::Running; }
  // Probar una red: `ssid`/`pass` (se guarda en la flash solo si conecta) o, con ssid nullptr,
  // la guardada (despues del portal). pollJoin da true al terminar, con el resultado, y apaga
  // la radio. No loguea la clave.
  bool startJoin(const char* ssid, const char* pass);
  bool pollJoin(core::WifiJoinResult& out);
  bool joinRunning() const { return joining_; }
  bool wifiOpsRunning() const { return scanRunning() || joining_; }
  void abortWifiOps();  // corta la busqueda o la prueba (radio apagada)
  bool savedSsid(char* out, size_t cap) const;  // nombre de la red guardada

  void forget();  // borra la red guardada
  // Apagada: WIFI_OFF + forceSleepBegin (forced modem sleep).
  void radioOff();
  // Prendida de verdad: sale del forced modem sleep y deja el tipo de sueno en NONE_SLEEP_T
  // (forceSleepWake solo no lo cambia y el AP no se ve). Todo lo que prende la radio pasa por
  // aca: NTP, conexion para el backend, portal y forget. Tarda ~100 ms (solo al prender).
  void radioOn();

 private:
  // Radio prendida y WiFi.begin con la red guardada (directo al AP de la pista si sirve).
  bool beginStation();
  // Avanza la conexion: cae a la normal si la rapida no conecto a tiempo. true = conectado.
  bool tickStation(uint32_t startedMs);
  void rememberAp();

  char apName_[20] = {0};
  NtpState ntp_ = NtpState::Idle;
  PortalState portal_ = PortalState::Idle;
  StationState station_ = StationState::Idle;
  uint32_t ntpStartMs_ = 0;
  uint32_t portalStartMs_ = 0;
  uint32_t stationStartMs_ = 0;
  uint32_t stationTimeoutMs_ = 0;
  bool sntpStarted_ = false;
  bool fastActive_ = false;   // la conexion en curso es la rapida (todavia sin caer a la normal)
  bool lastFast_ = false;
  uint32_t lastConnectMs_ = 0;
  WifiHint hint_;
  ScanState scan_ = ScanState::Idle;
  uint32_t scanStartMs_ = 0;
  bool scanAbandoned_ = false;  // cortada: se espera que el SDK termine y se descarta
  bool joining_ = false;
  bool joinSave_ = false;
  uint32_t joinStartMs_ = 0;
};

}  // namespace hal
