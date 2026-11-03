#include "hal/net.h"

#include <Arduino.h>
#include <ESP8266WiFi.h>
#include <WiFiManager.h>
#include <coredecls.h>
#include <lwip/apps/sntp.h>
#include <lwip/netif.h>
#include <sys/time.h>
#include <time.h>

#include <stdio.h>
#include <string.h>

#include "config.h"
#include "core/crc32.h"
#include "core/elapsed.h"
#include "core/wipe.h"

extern "C" {
#include "user_interface.h"
}

namespace hal {

namespace {

WiFiManager wm;
constexpr time_t MIN_PLAUSIBLE_UTC = 1704067200;  // 2024-01-01 (igual que core/wall_clock)
volatile bool sntpGotTime = false;
volatile bool portalSaved = false;
// El router de la casa esta en el canal 1 (netsh, 28/10): el portal va en el 6.
constexpr int32_t PORTAL_CHANNEL = 6;
// Diagnóstico del portal: el S23 FE dice "Connection failed". Sondeos, altas y bajas de
// clientes, respuestas DHCP y pedidos HTTP (solo la ruta: la clave viaja en el cuerpo del POST).
WiFiEventHandler apJoin;
WiFiEventHandler apLeave;
WiFiEventHandler apProbe;
uint32_t portalHeapLogMs = 0;
volatile uint32_t probeCount = 0;
volatile uint32_t dhcpSendCount = 0;
volatile uint32_t httpCount = 0;
volatile int probeRssi = 0;
uint8_t probeMac[6] = {0};

void onDhcpSend(const DhcpServer&, DhcpServer::OptionsBuffer&) { dhcpSendCount = dhcpSendCount + 1; }  // OFFER y ACK

void logPortalRadio() {
  struct softap_config c;
  if (wifi_softap_get_config(&c)) {  // nunca c.password
    Serial.printf_P(PSTR("[wifi] ap: auth=%u canal=%u max=%u oculto=%u beacon=%u\n"), static_cast<unsigned>(c.authmode),
                    static_cast<unsigned>(c.channel), static_cast<unsigned>(c.max_connection),
                    static_cast<unsigned>(c.ssid_hidden), static_cast<unsigned>(c.beacon_interval));
  }
  Serial.printf_P(PSTR("[wifi] dhcps=%d phy=%d sleep=%d fpm=%d heap %u bloque %u\n"),
                  WiFi.softAPDhcpServer().isRunning() ? 1 : 0, static_cast<int>(wifi_get_phy_mode()),
                  static_cast<int>(wifi_get_sleep_type()), static_cast<int>(wifi_fpm_get_sleep_type()), ESP.getFreeHeap(),
                  ESP.getMaxFreeBlockSize());
}

// Estado de la interfaz del AP en lwIP (num 1 = SOFTAP_IF): si no esta UP, el DHCP no recibe nada.
void logApNetif() {
  for (struct netif* n = netif_list; n != nullptr; n = n->next) {
    if (n->num != SOFTAP_IF) continue;
    Serial.printf_P(PSTR("[wifi] netif ap: flags=0x%02x up=%d link=%d ip=%s mtu=%u\n"), static_cast<unsigned>(n->flags),
                    netif_is_up(n) ? 1 : 0, netif_is_link_up(n) ? 1 : 0, IPAddress(ip_2_ip4(&n->ip_addr)->addr).toString().c_str(),
                    static_cast<unsigned>(n->mtu));
    return;
  }
  Serial.println(F("[wifi] netif ap: no esta en la lista de lwIP"));
}

void logStations() {
  for (station_info* s = wifi_softap_get_station_info(); s != nullptr; s = STAILQ_NEXT(s, next)) {
    Serial.printf_P(PSTR("[wifi]   cliente %02x:%02x:%02x:%02x:%02x:%02x ip %s\n"), s->bssid[0], s->bssid[1], s->bssid[2],
                    s->bssid[3], s->bssid[4], s->bssid[5], IPAddress(s->ip.addr).toString().c_str());
  }
  wifi_softap_free_station_info();
}

uint8_t ssidHash(const char* ssid) {
  return static_cast<uint8_t>(core::crc32(reinterpret_cast<const uint8_t*>(ssid), strlen(ssid)) & 0xFFu);
}

}  // namespace

void Net::begin(const char* apName) {
  snprintf(apName_, sizeof(apName_), "%s", apName);
  // Cambiar de modo no escribe la flash; solo WiFiManager guarda la red (persistente).
  WiFi.persistent(false);
  settimeofday_cb([](bool fromSntp) {
    if (fromSntp) sntpGotTime = true;
  });
  wm.setDebugOutput(false);  // su nivel DEV imprime la clave
  wm.setConfigPortalBlocking(false);
  wm.setConfigPortalTimeout(cfg::PORTAL_TIMEOUT_S);
  wm.setBreakAfterConfig(true);  // guardar cierra el portal aunque la conexion falle
  // No vence mientras alguien esta conectado o usando la pagina (28/10: se cerraba a los 5 min
  // con la tablet en medio de la carga). El tope duro es cfg::PORTAL_MAX_S (pollPortal).
  wm.setAPClientCheck(true);
  wm.setWebPortalClientCheck(true);
  // Al guardar, WiFiManager solo guarda (sin conectarse): conectarse ahi bloqueaba el loop hasta
  // 60 s y movia la red del portal al canal del router. La prueba de la red la hace despues
  // startJoin, sin bloquear. El tope de 3 s es para la espera que igual hace.
  wm.setSaveConnect(false);
  wm.setSaveConnectTimeout(3);
  wm.setSaveConfigCallback([]() { portalSaved = true; });
  // El portal es una red abierta: sin carga de firmware por OTA (spec §16), sin borrar la
  // config ni reiniciar desde el celu. Ocultar el menu no saca las rutas: se registran antes
  // que las de WiFiManager (el servidor usa la primera que coincide) y responden 404.
  static const char* MENU[] = {"wifi", "exit"};
  wm.setMenu(MENU, 2);
  wm.setShowInfoUpdate(false);
  wm.setShowInfoErase(false);
  wm.setWebServerCallback([]() {
    static const char* const BLOCKED[] = {"/update", "/u", "/erase", "/restart"};
    for (const char* path : BLOCKED) {
      wm.server->on(path, []() { wm.server->send(404, "text/plain", "no"); });
    }
    wm.server->addHook([](const String& method, const String& url, WiFiClient*, ESP8266WebServer::ContentTypeFunction) {
      httpCount = httpCount + 1;  // solo la ruta: el query y el cuerpo no llegan aca
      Serial.printf_P(PSTR("[http] %s %s heap %u bloque %u\n"), method.c_str(), url.c_str(), ESP.getFreeHeap(),
                      ESP.getMaxFreeBlockSize());
      return ESP8266WebServer::CLIENT_REQUEST_CAN_CONTINUE;
    });
  });
  wm.setWiFiAPChannel(PORTAL_CHANNEL);
  apJoin = WiFi.onSoftAPModeStationConnected([](const WiFiEventSoftAPModeStationConnected& e) {
    Serial.printf_P(PSTR("[wifi] cliente conectado al portal %02x:%02x:%02x:%02x:%02x:%02x (aid %u, heap %u)\n"), e.mac[0],
                    e.mac[1], e.mac[2], e.mac[3], e.mac[4], e.mac[5], e.aid, ESP.getFreeHeap());
  });
  apLeave = WiFi.onSoftAPModeStationDisconnected([](const WiFiEventSoftAPModeStationDisconnected& e) {
    Serial.printf_P(PSTR("[wifi] cliente desconectado del portal %02x:%02x:%02x:%02x:%02x:%02x (aid %u)\n"), e.mac[0],
                    e.mac[1], e.mac[2], e.mac[3], e.mac[4], e.mac[5], e.aid);
  });
  apProbe = WiFi.onSoftAPModeProbeRequestReceived([](const WiFiEventSoftAPModeProbeRequestReceived& e) {
    probeCount = probeCount + 1;
    probeRssi = e.rssi;
    memcpy(probeMac, e.mac, 6);
  });
  WiFi.softAPDhcpServer().onSendOptions(onDhcpSend);
  radioOff();
}

bool Net::hasCredentials() const {
  struct station_config conf;
  if (!wifi_station_get_config_default(&conf)) return false;
  const bool has = conf.ssid[0] != 0;
  core::secureWipe(&conf, sizeof(conf));  // trae la clave: no dejarla en la pila
  return has;
}

void Net::radioOff() {
  if (sntpStarted_) {
    sntp_stop();
    sntpStarted_ = false;
  }
  WiFi.persistent(false);
  WiFi.mode(WIFI_OFF);
  WiFi.forceSleepBegin();
  delay(1);
}

void Net::radioOn() {
  // Medido en la placa (28/10): radioOff (forceSleepBegin) y el light sleep (al volver llama a
  // forceSleepBegin) dejan el tipo de sueno del modem en MODEM_SLEEP_T, y forceSleepWake no lo
  // vuelve a NONE: el portal quedaba en modo AP, 192.168.4.1, canal 1, pero con fpm=2 y la red
  // no se veia. Con esta secuencia el AP de prueba se vio al 90 %. Los 100 ms son solo al
  // prender la radio (delay cede al sistema: el watchdog no salta).
  WiFi.forceSleepWake();
  delay(100);
  wifi_fpm_do_wakeup();
  wifi_fpm_close();
  wifi_fpm_set_sleep_type(NONE_SLEEP_T);
  WiFi.persistent(false);
  // Lo de fabrica para el modo estacion (802.11n, modem sleep); el portal lo cambia para el.
  WiFi.setPhyMode(WIFI_PHY_MODE_11N);
  WiFi.setSleepMode(WIFI_MODEM_SLEEP);
}

bool Net::beginStation() {
  // La red guardada por WiFiManager (config del SDK; leerla no escribe la flash). Siempre con
  // SSID y clave explicitos: WiFi.begin() sin argumentos usaria la config "actual", que despues
  // de una conexion rapida queda atada al BSSID.
  struct station_config conf;
  if (!wifi_station_get_config_default(&conf) || conf.ssid[0] == 0) return false;
  char ssid[33];
  char pass[65];
  memcpy(ssid, conf.ssid, 32);
  ssid[32] = '\0';
  memcpy(pass, conf.password, 64);
  pass[64] = '\0';
  core::secureWipe(&conf, sizeof(conf));
  radioOn();
  WiFi.mode(WIFI_STA);
  const uint8_t hash = ssidHash(ssid);
  fastActive_ = hint_.valid() && hint_.ssidHash == hash;
  if (fastActive_) {
    WiFi.begin(ssid, pass, hint_.channel, hint_.bssid);
  } else {
    WiFi.begin(ssid, pass);
  }
  core::secureWipe(pass, sizeof(pass));
  core::secureWipe(ssid, sizeof(ssid));
  return true;
}

bool Net::tickStation(uint32_t startedMs) {
  if (WiFi.status() == WL_CONNECTED) return true;
  if (fastActive_ && core::elapsedMs(millis(), startedMs) >= cfg::WIFI_FAST_TIMEOUT_MS) {
    // El AP de la pista no contesto (otro canal, otro AP de la misma red): conexion normal.
    Serial.println(F("[wifi] reconexion rapida sin respuesta: conexion normal"));
    WiFi.disconnect(false);
    hint_.channel = 0;
    struct station_config conf;
    if (wifi_station_get_config_default(&conf) && conf.ssid[0] != 0) {
      char ssid[33];
      char pass[65];
      memcpy(ssid, conf.ssid, 32);
      ssid[32] = '\0';
      memcpy(pass, conf.password, 64);
      pass[64] = '\0';
      core::secureWipe(&conf, sizeof(conf));
      WiFi.begin(ssid, pass);
      core::secureWipe(pass, sizeof(pass));
    }
    fastActive_ = false;
  }
  return false;
}

void Net::rememberAp() {
  struct station_config conf;
  if (!wifi_station_get_config_default(&conf)) return;
  char ssid[33];
  memcpy(ssid, conf.ssid, 32);
  ssid[32] = '\0';
  core::secureWipe(conf.password, sizeof(conf.password));
  const uint8_t* bssid = WiFi.BSSID();
  const int32_t ch = WiFi.channel();
  if (bssid == nullptr || ch < 1 || ch > 14) return;
  memcpy(hint_.bssid, bssid, 6);
  hint_.channel = static_cast<uint8_t>(ch);
  hint_.ssidHash = ssidHash(ssid);
  lastFast_ = fastActive_;
}

bool Net::startNtp() {
  if (ntp_ == NtpState::Running || portal_ == PortalState::Running || stationRunning() || wifiOpsRunning() ||
      !hasCredentials()) {
    return false;
  }
  if (!beginStation()) return false;
  sntpGotTime = false;
  ntpStartMs_ = millis();
  ntp_ = NtpState::Running;
  Serial.printf_P(PSTR("[ntp] radio prendida, conectando%s\n"), fastActive_ ? " (rapida: BSSID y canal guardados)" : "");
  return true;
}

NtpState Net::pollNtp(uint64_t& epochMs) {
  if (ntp_ == NtpState::Done || ntp_ == NtpState::Failed) {
    const NtpState s = ntp_;
    ntp_ = NtpState::Idle;
    return s;
  }
  if (ntp_ != NtpState::Running) return ntp_;
  if (!sntpStarted_ && tickStation(ntpStartMs_)) {
    rememberAp();
    lastConnectMs_ = core::elapsedMs(millis(), ntpStartMs_);
    configTime(0, 0, "pool.ntp.org", "time.google.com");  // UTC: la zona la pone el firmware
    sntpStarted_ = true;
    Serial.printf_P(PSTR("[ntp] conectado en %lu ms, pidiendo la hora\n"), static_cast<unsigned long>(lastConnectMs_));
  }
  if (sntpGotTime) {
    struct timeval tv;
    gettimeofday(&tv, nullptr);
    epochMs = static_cast<uint64_t>(tv.tv_sec) * 1000u + static_cast<uint64_t>(tv.tv_usec) / 1000u;
    radioOff();
    ntp_ = NtpState::Idle;
    if (tv.tv_sec < MIN_PLAUSIBLE_UTC) {  // antes de 2024: no es una hora real
      Serial.printf_P(PSTR("[ntp] hora absurda (%ld): la descarto\n"), static_cast<long>(tv.tv_sec));
      return NtpState::Failed;
    }
    Serial.printf_P(PSTR("[ntp] hora recibida en %lu ms\n"), static_cast<unsigned long>(core::elapsedMs(millis(), ntpStartMs_)));
    return NtpState::Done;
  }
  if (core::elapsedMs(millis(), ntpStartMs_) >= cfg::NTP_TIMEOUT_MS) {
    radioOff();
    ntp_ = NtpState::Idle;
    Serial.printf_P(PSTR("[ntp] sin hora en %lu s (%s): sigo con el reloj interno\n"),
                  static_cast<unsigned long>(cfg::NTP_TIMEOUT_MS / 1000),
                  sntpStarted_ || WiFi.status() == WL_CONNECTED ? "sin respuesta NTP" : "no conecto");
    return NtpState::Failed;
  }
  return NtpState::Running;
}

void Net::abortNtp() {
  if (ntp_ != NtpState::Running) return;
  radioOff();
  ntp_ = NtpState::Idle;
  Serial.println(F("[ntp] cortado"));
}

bool Net::startStation(uint32_t timeoutMs) {
  if (stationRunning() || ntp_ == NtpState::Running || portal_ == PortalState::Running || wifiOpsRunning()) return false;
  if (!beginStation()) return false;
  stationStartMs_ = millis();
  stationTimeoutMs_ = timeoutMs;
  station_ = StationState::Connecting;
  Serial.printf_P(PSTR("[net] radio prendida, conectando%s\n"), fastActive_ ? " (rapida: BSSID y canal guardados)" : "");
  return true;
}

StationState Net::pollStation() {
  if (station_ == StationState::Connecting) {
    if (tickStation(stationStartMs_)) {
      rememberAp();
      lastConnectMs_ = core::elapsedMs(millis(), stationStartMs_);
      station_ = StationState::Connected;
      Serial.printf_P(PSTR("[net] conectado en %lu ms%s\n"), static_cast<unsigned long>(lastConnectMs_),
                    lastFast_ ? " (rapida)" : "");
    } else if (core::elapsedMs(millis(), stationStartMs_) >= stationTimeoutMs_) {
      Serial.printf_P(PSTR("[net] no conecto en %lu s\n"), static_cast<unsigned long>(stationTimeoutMs_ / 1000u));
      stopStation();
      station_ = StationState::Failed;
    }
  } else if (station_ == StationState::Connected && WiFi.status() != WL_CONNECTED) {
    stopStation();
    station_ = StationState::Failed;
  }
  return station_;
}

void Net::stopStation() {
  if (station_ != StationState::Idle) radioOff();
  station_ = StationState::Idle;
}

bool Net::startPortal() {
  if (portal_ == PortalState::Running) return true;
  if (scanRunning()) return false;  // una busqueda cortada todavia terminando (~2 s)
  abortNtp();
  stopStation();
  probeCount = 0;
  dhcpSendCount = 0;
  httpCount = 0;
  portalHeapLogMs = 0;
  abortWifiOps();
  radioOn();  // sin esto el AP queda en forced modem sleep y no se ve (fpm=2, medido)
  // Para el portal: sin modem sleep y en 802.11g (con la tablet y la PC anda; 28/10). El
  // proximo radioOn vuelve a lo de fabrica para el modo estacion.
  WiFi.setSleepMode(WIFI_NONE_SLEEP);
  WiFi.setPhyMode(WIFI_PHY_MODE_11G);
  // Sin red "actual" en el modo estacion (la de la flash queda): la pagina /wifi busca redes con
  // el modo estacion prendido y el SDK se conectaba solo a la red de la casa, que esta en otro
  // canal; con una sola radio, la red del portal se mudaba a ese canal y el celular la perdia.
  WiFi.mode(WIFI_STA);
  WiFi.persistent(false);
  WiFi.disconnect(false);
  portalSaved = false;
  wm.startConfigPortal(apName_);  // red abierta; no bloquea: se avanza con pollPortal()
  portalStartMs_ = millis();
  portal_ = PortalState::Running;
  Serial.printf_P(PSTR("[wifi] portal abierto: red %s, %lu s sin uso (tope %lu s)\n"), apName_,
                  static_cast<unsigned long>(cfg::PORTAL_TIMEOUT_S), static_cast<unsigned long>(cfg::PORTAL_MAX_S));
  // Diagnóstico: el dueño no veía la red. Modo real de la radio, IP del AP, canal y sueño del modem.
  Serial.printf_P(PSTR("[wifi] modo=%d (2=AP 3=AP+STA) ap_ip=%s canal=%d fpm=%d\n"), static_cast<int>(WiFi.getMode()),
                  WiFi.softAPIP().toString().c_str(), WiFi.channel(), static_cast<int>(wifi_fpm_get_sleep_type()));
  logPortalRadio();
  logApNetif();
  return true;
}

PortalState Net::pollPortal() {
  if (portal_ != PortalState::Running) {
    const PortalState s = portal_;
    if (s == PortalState::Saved || s == PortalState::Ended) portal_ = PortalState::Idle;
    return s;
  }
  const bool connected = wm.process();
  if (core::elapsedMs(millis(), portalHeapLogMs) >= 5000u) {
    portalHeapLogMs = millis();
    Serial.printf_P(PSTR("[wifi] portal: %u cliente(s), sondeos %lu (ultimo ..%02x:%02x %d dBm), dhcp %lu, http %lu, heap %u (bloque %u)\n"),
                    WiFi.softAPgetStationNum(), static_cast<unsigned long>(probeCount), probeMac[4], probeMac[5],
                    static_cast<int>(probeRssi), static_cast<unsigned long>(dhcpSendCount),
                    static_cast<unsigned long>(httpCount), ESP.getFreeHeap(), ESP.getMaxFreeBlockSize());
    logStations();
    if (WiFi.softAPgetStationNum() > 0 && dhcpSendCount == 0) logApNetif();
  }
  if (portalSaved || connected) {
    stopPortal();
    hint_.channel = 0;  // otra red (o la misma con otra clave): la pista ya no sirve
    Serial.println(F("[wifi] red guardada"));
    return PortalState::Saved;
  }
  // WiFiManager cierra solo al vencer sin uso; el tope propio corta aunque alguien siga conectado.
  if (!wm.getConfigPortalActive() || core::elapsedMs(millis(), portalStartMs_) >= cfg::PORTAL_MAX_S * 1000u) {
    stopPortal();
    Serial.println(F("[wifi] portal cerrado sin guardar"));
    return PortalState::Ended;
  }
  return PortalState::Running;
}

void Net::stopPortal() {
  if (portal_ == PortalState::Running && wm.getConfigPortalActive()) wm.stopConfigPortal();
  portal_ = PortalState::Idle;
  WiFi.persistent(false);  // WiFiManager la deja en true al cerrar: que un mode() no escriba la flash
  WiFi.setSleepMode(WIFI_MODEM_SLEEP);
  // 28/10: excepcion 28 (en el contexto del sistema, lwIP) un segundo despues de que el portal
  // vencio con la tablet conectada y la pagina abierta. Inferencia: apagar la radio con
  // conexiones TCP todavia cerrandose. Se le da tiempo a lwIP antes de apagarla.
  delay(200);
  radioOff();
}

bool Net::startScan() {
  if (portal_ == PortalState::Running || scan_ == ScanState::Running || joining_) return false;
  abortNtp();
  stopStation();
  radioOn();
  WiFi.mode(WIFI_STA);
  WiFi.disconnect(false);  // que no se conecte sola a la red guardada mientras busca
  WiFi.scanDelete();
  if (WiFi.scanComplete() == WIFI_SCAN_RUNNING) {
    // El core cree que sigue una busqueda vieja (solo la limpia su callback): scanNetworks
    // devolveria "corriendo" sin buscar. No deberia pasar (abortWifiOps espera el final).
    radioOff();
    Serial.println(F("[wifi] busqueda: el core tiene otra en curso"));
    return false;
  }
  if (WiFi.scanNetworks(true /* async */, false /* sin ocultas */) == WIFI_SCAN_FAILED) {
    radioOff();
    Serial.println(F("[wifi] busqueda: no arranco"));
    return false;
  }
  scanStartMs_ = millis();
  scanAbandoned_ = false;
  scan_ = ScanState::Running;
  Serial.println(F("[wifi] buscando redes"));
  return true;
}

ScanState Net::pollScan(core::WifiList& out) {
  if (scan_ != ScanState::Running) return scan_;
  const int8_t n = WiFi.scanComplete();
  if (n == WIFI_SCAN_RUNNING && core::elapsedMs(millis(), scanStartMs_) < cfg::WIFI_SCAN_TIMEOUT_MS) {
    return ScanState::Running;
  }
  // Termino (o vencio el tope): recien ahora se apaga la radio, para que el core no quede
  // creyendo que hay una busqueda en curso.
  out.clear();
  for (int8_t i = 0; i < n; i += 1) {
    const bss_info* b = WiFi.getScanInfoByIndex(i);  // sin String (la RAM anda justa)
    if (b == nullptr) continue;
    char name[core::WifiList::SSID_CAP];
    const size_t len = b->ssid_len < 32 ? b->ssid_len : 32;
    memcpy(name, b->ssid, len);
    name[len] = '\0';
    out.add(name, b->rssi);
  }
  WiFi.scanDelete();
  radioOff();
  scan_ = ScanState::Idle;
  if (scanAbandoned_) {
    scanAbandoned_ = false;
    Serial.println(F("[wifi] busqueda cortada: termino y apague la radio"));
    return ScanState::Idle;  // nadie la espera
  }
  Serial.printf_P(PSTR("[wifi] busqueda: %d red(es) vista(s), %u en la lista\n"), n < 0 ? 0 : n, out.count);
  return n >= 0 ? ScanState::Done : ScanState::Failed;
}

bool Net::startJoin(const char* ssid, const char* pass) {
  if (portal_ == PortalState::Running || scan_ == ScanState::Running || joining_) return false;
  abortNtp();
  stopStation();
  struct station_config conf;
  memset(&conf, 0, sizeof(conf));
  if (ssid == nullptr) {
    if (!wifi_station_get_config_default(&conf) || conf.ssid[0] == 0) {  // la guardada
      core::secureWipe(&conf, sizeof(conf));
      return false;
    }
  } else {
    strncpy(reinterpret_cast<char*>(conf.ssid), ssid, sizeof(conf.ssid));
    if (pass != nullptr) strncpy(reinterpret_cast<char*>(conf.password), pass, sizeof(conf.password));
  }
  char s[33];
  char p[65];
  memcpy(s, conf.ssid, 32);
  s[32] = '\0';
  memcpy(p, conf.password, 64);
  p[64] = '\0';
  core::secureWipe(&conf, sizeof(conf));
  radioOn();
  WiFi.mode(WIFI_STA);
  WiFi.begin(s, p);  // persistent(false): todavia no se guarda; solo si conecta (pollJoin)
  core::secureWipe(p, sizeof(p));
  joinSave_ = ssid != nullptr;
  joinStartMs_ = millis();
  joining_ = true;
  Serial.printf_P(PSTR("[wifi] probando la red %s\n"), s);
  return true;
}

bool Net::pollJoin(core::WifiJoinResult& out) {
  if (!joining_) return false;
  const wl_status_t st = WiFi.status();
  const uint32_t elapsed = core::elapsedMs(millis(), joinStartMs_);
  if (st == WL_CONNECTED) {
    out = core::WifiJoinResult::Ok;
    if (joinSave_) {
      // Recien ahora a la flash (config "default"): una clave mal escrita no pisa la buena.
      struct station_config cur;
      struct station_config def;
      bool ok = wifi_station_get_config(&cur);
      if (ok) {
        ETS_UART_INTR_DISABLE();  // como el core al escribir la config
        ok = wifi_station_set_config(&cur);
        ETS_UART_INTR_ENABLE();
      }
      // Que en la flash haya quedado esta red (no la vieja).
      ok = ok && wifi_station_get_config_default(&def) && memcmp(def.ssid, cur.ssid, sizeof(cur.ssid)) == 0 &&
           memcmp(def.password, cur.password, sizeof(cur.password)) == 0;
      core::secureWipe(&cur, sizeof(cur));
      core::secureWipe(&def, sizeof(def));
      if (!ok) out = core::WifiJoinResult::Failed;
    }
    if (out == core::WifiJoinResult::Ok) rememberAp();
  } else if (st == WL_WRONG_PASSWORD) {
    out = core::WifiJoinResult::WrongPassword;
  } else if (st == WL_CONNECT_FAILED) {
    out = core::WifiJoinResult::Failed;
  } else if (elapsed >= cfg::WIFI_JOIN_TIMEOUT_MS) {
    // "No encuentra la red" solo al final: el SDK lo informa mientras sigue buscando (28/10, a los
    // 8 s), y tambien si la red es abierta y se escribio una clave.
    out = st == WL_NO_SSID_AVAIL ? core::WifiJoinResult::NoNetwork : core::WifiJoinResult::Failed;
  } else {
    return false;
  }
  joining_ = false;
  // Si no conecto, la red "actual" del SDK tiene la clave escrita: se borra (la de la flash queda).
  if (out != core::WifiJoinResult::Ok) WiFi.disconnect(false);
  radioOff();
  static const char* const NAMES[] = {"conectado", "clave incorrecta", "no encuentra la red", "no conecto"};
  Serial.printf_P(PSTR("[wifi] prueba de la red: %s en %lu ms%s\n"), NAMES[static_cast<uint8_t>(out)],
                  static_cast<unsigned long>(elapsed), out == core::WifiJoinResult::Ok && joinSave_ ? " (guardada)" : "");
  return true;
}

void Net::abortWifiOps() {
  if (scan_ == ScanState::Running && !scanAbandoned_) {
    // No se apaga la radio en medio de la busqueda del SDK (el core quedaria creyendo que sigue
    // y no buscaria nunca mas): termina sola en ~2 s y pollScan la descarta y apaga la radio.
    scanAbandoned_ = true;
    Serial.println(F("[wifi] busqueda cortada (termina sola)"));
  }
  if (joining_) {
    joining_ = false;
    WiFi.disconnect(false);  // borra la red "actual" del SDK (con la clave escrita); la de la flash queda
    radioOff();
    Serial.println(F("[wifi] prueba de la red cortada"));
  }
}

bool Net::savedSsid(char* out, size_t cap) const {
  struct station_config conf;
  if (cap == 0 || !wifi_station_get_config_default(&conf) || conf.ssid[0] == 0) return false;
  char s[33];
  memcpy(s, conf.ssid, 32);
  s[32] = '\0';
  core::secureWipe(&conf, sizeof(conf));
  snprintf(out, cap, "%s", s);
  return true;
}

uint32_t Net::portalElapsedMs() const {
  return portal_ == PortalState::Running ? core::elapsedMs(millis(), portalStartMs_) : 0;
}

bool Net::setCredentials(const char* ssid, const char* pass) {
  abortNtp();
  stopStation();
  abortWifiOps();
  if (portal_ == PortalState::Running) stopPortal();
  struct station_config conf;
  memset(&conf, 0, sizeof(conf));
  strncpy(reinterpret_cast<char*>(conf.ssid), ssid, sizeof(conf.ssid));
  strncpy(reinterpret_cast<char*>(conf.password), pass, sizeof(conf.password));
  radioOn();
  WiFi.mode(WIFI_STA);  // wifi_station_set_config pide el modo estacion
  const bool ok = wifi_station_set_config(&conf);  // guarda en la flash (config "default")
  core::secureWipe(&conf, sizeof(conf));
  hint_ = WifiHint();  // otra red: la pista de reconexion rapida ya no sirve
  radioOff();
  const bool saved = ok && hasCredentials();
  if (saved) Serial.printf_P(PSTR("[wifi] red guardada por cable: %s\n"), ssid);
  return saved;
}

void Net::forget() {
  abortNtp();
  stopStation();
  abortWifiOps();
  if (portal_ == PortalState::Running) stopPortal();
  radioOn();
  wm.resetSettings();  // borra la red de la config del SDK
  hint_ = WifiHint();
  radioOff();
  Serial.println(F("[wifi] red borrada"));
}

}  // namespace hal
