// Banco: portal Wi-Fi minimo, para separar el problema del S23 FE ("Connection failed": se asocia
// pero el DHCP no recibe nada, 28/10). Sin WiFiManager, sin light sleep, sin forceSleepBegin, sin
// LCD: un softAP abierto "Pastiya-TEST" con DHCP y una pagina "ok" en 192.168.4.1.
// Si aca el celular obtiene IP y ve la pagina, el problema esta en el firmware del producto; si
// tampoco, es de la radio/placa o del celular.
// Pines seguros del armado real: buzzer (D5) en bajo, verde (D3) en bajo, azul (D4) entrada,
// transistor del LCD (D8) en bajo (LCD apagado), botones D6/D7 entrada con pull-up.
// Consola: `flash` reinicia en modo carga (para flash.ps1).
#include <Arduino.h>
#include <ESP8266WebServer.h>
#include <ESP8266WiFi.h>

extern "C" {
#include "user_interface.h"
}

namespace {

constexpr uint8_t PIN_BUZZER = 14;  // D5
constexpr uint8_t PIN_GREEN = 0;    // D3
constexpr uint8_t PIN_BLUE = 2;     // D4
constexpr uint8_t PIN_LCD = 15;     // D8
constexpr uint8_t PIN_DAY = 12;     // D6
constexpr uint8_t PIN_HOUR = 13;    // D7

ESP8266WebServer server(80);
WiFiEventHandler apJoin;
WiFiEventHandler apLeave;
WiFiEventHandler apProbe;
volatile uint32_t probeCount = 0;
volatile uint32_t dhcpCount = 0;
volatile uint32_t httpCount = 0;
volatile int probeRssi = 0;
uint32_t lastLogMs = 0;
char line[32];
size_t lineLen = 0;

void onDhcpSend(const DhcpServer&, DhcpServer::OptionsBuffer&) { dhcpCount = dhcpCount + 1; }

void logStations() {
  for (station_info* s = wifi_softap_get_station_info(); s != nullptr; s = STAILQ_NEXT(s, next)) {
    Serial.printf_P(PSTR("[ap]   cliente %02x:%02x:%02x:%02x:%02x:%02x ip %s\n"), s->bssid[0], s->bssid[1], s->bssid[2],
                    s->bssid[3], s->bssid[4], s->bssid[5], IPAddress(s->ip.addr).toString().c_str());
  }
  wifi_softap_free_station_info();
}

// Rearma el AP con otra potencia (dBm), modo de radio y canal: el clon falla al asociar/DHCP
// con dos clientes distintos; se prueba si bajando la potencia de TX se arregla.
void startAp(float dbm, WiFiPhyMode_t phy, int channel) {
  WiFi.mode(WIFI_OFF);
  delay(50);
  WiFi.setPhyMode(phy);
  WiFi.mode(WIFI_AP);
  WiFi.setOutputPower(dbm);
  const bool ok = WiFi.softAP("Pastiya-TEST", nullptr, channel);
  WiFi.setOutputPower(dbm);
  Serial.printf_P(PSTR("[ap] softAP=%s pot=%.1f dBm phy=%d canal=%d ip=%s sleep=%d\n"), ok ? "ok" : "FALLO", dbm,
                  static_cast<int>(wifi_get_phy_mode()), WiFi.channel(), WiFi.softAPIP().toString().c_str(),
                  static_cast<int>(wifi_get_sleep_type()));
  probeCount = 0;
  dhcpCount = 0;
  httpCount = 0;
}

}  // namespace

// Prueba 28/10: el core deja la correccion de frecuencia apagada (phy_init_data[112] = 0) y solo
// recalibra la potencia al arrancar ([114] = 1). En un clon con el cristal corrido eso da
// "se asocia a veces, DHCP casi nunca". Calibracion completa de RF en cada arranque (~200 ms).
RF_PRE_INIT() { system_phy_set_powerup_option(3); }

extern "C" void preinit() {
  pinMode(PIN_BUZZER, OUTPUT);
  digitalWrite(PIN_BUZZER, LOW);
}

void setup() {
  pinMode(PIN_BUZZER, OUTPUT);
  digitalWrite(PIN_BUZZER, LOW);
  pinMode(PIN_GREEN, OUTPUT);
  digitalWrite(PIN_GREEN, LOW);
  pinMode(PIN_BLUE, INPUT);
  pinMode(PIN_LCD, OUTPUT);
  digitalWrite(PIN_LCD, LOW);
  pinMode(PIN_DAY, INPUT_PULLUP);
  pinMode(PIN_HOUR, INPUT_PULLUP);
  Serial.begin(115200);
  delay(100);
  Serial.println(F("\n[ap] banco ap_test: softAP minimo Pastiya-TEST, canal 6"));

  apJoin = WiFi.onSoftAPModeStationConnected([](const WiFiEventSoftAPModeStationConnected& e) {
    Serial.printf_P(PSTR("[ap] cliente conectado %02x:%02x:%02x:%02x:%02x:%02x (aid %u)\n"), e.mac[0], e.mac[1], e.mac[2],
                    e.mac[3], e.mac[4], e.mac[5], e.aid);
  });
  apLeave = WiFi.onSoftAPModeStationDisconnected([](const WiFiEventSoftAPModeStationDisconnected& e) {
    Serial.printf_P(PSTR("[ap] cliente desconectado %02x:%02x:%02x:%02x:%02x:%02x\n"), e.mac[0], e.mac[1], e.mac[2],
                    e.mac[3], e.mac[4], e.mac[5]);
  });
  apProbe = WiFi.onSoftAPModeProbeRequestReceived([](const WiFiEventSoftAPModeProbeRequestReceived& e) {
    probeCount = probeCount + 1;
    probeRssi = e.rssi;
  });
  WiFi.softAPDhcpServer().onSendOptions(onDhcpSend);

  WiFi.persistent(false);
  system_phy_freq_trace_enable(true);  // seguimiento del corrimiento de frecuencia del cristal
  Serial.println(F("[ap] RF: calibracion completa al arrancar + seguimiento de frecuencia"));
  startAp(20.5f, WIFI_PHY_MODE_11G, 6);

  server.addHook([](const String& method, const String& url, WiFiClient*, ESP8266WebServer::ContentTypeFunction) {
    httpCount = httpCount + 1;
    Serial.printf_P(PSTR("[http] %s %s\n"), method.c_str(), url.c_str());
    return ESP8266WebServer::CLIENT_REQUEST_CAN_CONTINUE;
  });
  server.onNotFound([]() { server.send(200, "text/html", "<h1>Pastiya-TEST: ok</h1>"); });
  server.begin();
}

void loop() {
  server.handleClient();
  if (millis() - lastLogMs >= 5000u) {
    lastLogMs = millis();
    Serial.printf_P(PSTR("[ap] %u cliente(s), sondeos %lu (ultimo %d dBm), dhcp %lu, http %lu, heap %u\n"),
                    WiFi.softAPgetStationNum(), static_cast<unsigned long>(probeCount), static_cast<int>(probeRssi),
                    static_cast<unsigned long>(dhcpCount), static_cast<unsigned long>(httpCount), ESP.getFreeHeap());
    logStations();
  }
  while (Serial.available() > 0) {
    const char c = static_cast<char>(Serial.read());
    if (c == '\r') continue;
    if (c != '\n') {
      if (lineLen + 1 < sizeof(line)) line[lineLen++] = c;
      continue;
    }
    line[lineLen] = '\0';
    lineLen = 0;
    float dbm = 0;
    char phy = 'g';
    int ch = 6;
    if (sscanf(line, "ap %f %c %d", &dbm, &phy, &ch) == 3) {
      const WiFiPhyMode_t mode = phy == 'b' ? WIFI_PHY_MODE_11B : (phy == 'n' ? WIFI_PHY_MODE_11N : WIFI_PHY_MODE_11G);
      startAp(dbm, mode, ch);
    } else if (strcmp(line, "flash") == 0) {
      Serial.println(F("[ap] reinicio en modo carga"));
      Serial.flush();
      ESP.rebootIntoUartDownloadMode();
    }
  }
}
