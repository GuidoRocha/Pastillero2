#include "console/console.h"

#include <Arduino.h>

#include <string.h>

#include "app/app.h"
#include "core/pill_label.h"
#include "core/text_parse.h"
#include "core/wipe.h"
#include "hal/board.h"

#ifdef TEST_HOOKS
#include <ESP8266WiFi.h>
extern "C" {
#include "user_interface.h"
}
#endif
#ifdef TEST_HOOKS
#include "core/canonical.h"
#include "net/device_client.h"
#endif

namespace console {

void Console::poll() {
  while (Serial.available() > 0) {
    const char c = static_cast<char>(Serial.read());
    app_.noteConsoleActivity();  // alguien esta usando la consola: no dormir por 60 s
    if (c == '\r' || c == '\n') {
      if (overflow_) {
        Serial.printf("[consola] linea muy larga (max %u)\n", static_cast<unsigned>(sizeof(line_) - 1));
      } else if (len_ > 0) {
        line_[len_] = '\0';
        handle(line_);
      }
      core::secureWipe(line_, sizeof(line_));  // `provision` trae el secreto: no queda en la RAM
      len_ = 0;
      overflow_ = false;
    } else if (len_ < sizeof(line_) - 1) {
      line_[len_++] = c;
    } else {
      overflow_ = true;
    }
  }
}

void Console::help() {
  Serial.println(F("[consola] dormido (light sleep) no escucha: apreta DIA u HORA (despierta 20 s) antes de\n"
                   "  escribir; cada comando da 60 s sin dormir (o `nosleep on`; d1mini_dev nunca duerme)\n"
                   "[consola] comandos:\n"
                   "  help                              esta lista\n"
                   "  time                              hora, NTP y tomas atendidas\n"
                   "  time set <YYYY-MM-DD HH:MM>       ajusta la hora LOCAL (UTC-3)\n"
                   "  alarm list                        alarmas guardadas\n"
                   "  alarm add <HH:MM> <dias> [nombre] [color]\n"
                   "                                    dias: todos | lv | sd | mascara 1-127 (bit0=lunes);\n"
                   "                                    nombre sin espacios (_ = espacio), hasta 12\n"
                   "  alarm name <id> <nombre>          cambia el nombre (hasta 12; espacios o _ valen)\n"
                   "  alarm color <id> <color>          Blanca Rosa Amarilla Celeste Naranja Roja Verde Azul\n"
                   "                                    Marron Violeta Sellada Sin_color\n"
                   "  alarm del <id>                    borra una alarma\n"
                   "  history [clear]                   ultimas 30 tomas (/history.jsonl) / borrarlas\n"
                   "  wake                              causa del ultimo arranque y ultimo tramo de sueno\n"
                   "  ring                              prueba de alarma (CONFIRMAR la corta: reinicia)\n"
                   "  ntp                               pide la hora por Wi-Fi ahora\n"
                   "  wifi portal | wifi forget         portal (red PastiYa; CONFIRMAR lo corta) / borra la red\n"
                   "  wifi ssid <hex> + wifi pass <hex> red de la casa por cable (UTF-8 en hex; la clave no\n"
                   "                                    se muestra nunca). Lo usa Configurar-WiFi-Pastillero\n"
                   "  batt                              A0, tension (mV) y porcentaje de las pilas (o USB)\n"
                   "  cal <mV>                          calibra A0 con la tension real de las pilas (con la\n"
                   "                                    radio apagada; factor aceptado 8.0 a 13.0 mV/cuenta)\n"
                   "  cal reset                         borra la calibracion (/adc.json): vuelve a 10.75\n"
                   "  queue                             cola de eventos (/queue.jsonl)\n"
                   "  server <http://host:puerto>       URL del backend (/server.json) | server clear\n"
                   "  provision <PB-XXXXXX> <hex64>     codigo y secreto (/device.json; el secreto no se\n"
                   "                                    muestra nunca) y reinicia | provision clear\n"
                   "  sync                              sincroniza ya (eventos + sync, sin esperas)\n"
                   "  net                               estado del backend: provisionado, URL, ultimo sync,\n"
                   "                                    ultimo error, eventos pendientes\n"
                   "  nosleep on|off                    no dormir (on) / dormir normal (off)\n"
                   "  flash                             reinicia en modo carga (esptool --before no_reset)\n"
                   "  reset                             reinicia por software"));
#ifdef TEST_HOOKS
  Serial.println(F("[consola] solo en d1mini_test:\n"
                   "  press dia|hora|dh [ms]            simula los botones\n"
                   "  resend                            el proximo lote de /events sale dos veces (-> duplicates)\n"
                   "  selftest hmac                     vectores de HMAC con el BearSSL del chip"));
#endif
}

namespace {

// "Sin_color" / "sin color" (dos tokens) / cualquier color de la lista.
uint8_t colorArg(const char* a, const char* b) {
  if (a == nullptr) return core::COLOR_COUNT;
  if (strcasecmp(a, "sin_color") == 0) return core::COLOR_NONE;
  if (strcasecmp(a, "sin") == 0 && b != nullptr && strcasecmp(b, "color") == 0) return core::COLOR_NONE;
  return core::parseColor(a);
}

// Hex (2 por byte) a texto con '\0'. false si no es hex par, esta vacio o no entra en `out`.
bool hexToText(const char* hex, char* out, size_t outSize) {
  if (hex == nullptr) return false;
  const size_t n = strlen(hex);
  if (n == 0 || n % 2 != 0 || n / 2 + 1 > outSize) return false;
  for (size_t i = 0; i < n / 2; i += 1) {
    uint8_t v = 0;
    for (uint8_t k = 0; k < 2; k += 1) {
      const char c = hex[i * 2 + k];
      uint8_t d = 0;
      if (c >= '0' && c <= '9') d = static_cast<uint8_t>(c - '0');
      else if (c >= 'a' && c <= 'f') d = static_cast<uint8_t>(c - 'a' + 10);
      else if (c >= 'A' && c <= 'F') d = static_cast<uint8_t>(c - 'A' + 10);
      else return false;
      v = static_cast<uint8_t>(v * 16 + d);
    }
    if (v == 0) return false;
    out[i] = static_cast<char>(v);
  }
  out[n / 2] = '\0';
  return true;
}

#ifdef TEST_HOOKS
// Los vectores de docs/contract/hmac-test-vectors.md con el BearSSL del chip (net::BearHash):
// lo mismo que el test nativo, pero con el SHA-256 que corre de verdad. El secreto de los
// vectores es publico (32 bytes 0x42); no es el del pastillero.
void selftestHmac() {
  struct Vector {
    const char* path;
    uint32_t ts;
    const char* nonce;
    const char* body;
    const char* expected;
  };
  static const Vector VECTORS[] = {
      {core::SYNC_PATH, 1758470400u, "00112233445566778899aabbccddeeff",
       "{\"v\":12,\"batt_mv\":4100,\"boot\":337,\"fw\":\"1.0.0\",\"reason\":\"timer\"}",
       "01ca6f5cf80983f0abbcfc1a24cab936e4f6851a64e4aac3658e0cabe7112e04"},
      {core::EVENTS_PATH, 1758470401u, "ffeeddccbbaa99887766554433221100",
       "{\"events\":[{\"id\":\"PB-TEST01-1-1\",\"type\":\"button_press\",\"ts\":1758470000}]}",
       "d9ac2a398e81f251662dd8038e9b8187bda00fe3d37598475a7a6d3090a6da76"},
      {core::SYNC_PATH, 1758470402u, "0123456789abcdef0123456789abcdef", "",
       "218f503b77bf088045ca8ba87c858f10dd9459ab8701066bfb3a53bfea9c3c24"},
  };
  uint8_t key[core::SECRET_BYTES];
  memset(key, 0x42, sizeof(key));
  const net::BearHash hash;
  uint8_t ok = 0;
  for (uint8_t i = 0; i < 3; i += 1) {
    const Vector& v = VECTORS[i];
    char sig[core::SIGNATURE_HEX_LEN + 1] = {0};
    const bool signedOk = core::signRequest(hash, key, "POST", v.path, v.ts, v.nonce,
                                            reinterpret_cast<const uint8_t*>(v.body), strlen(v.body), sig, sizeof(sig));
    const bool match = signedOk && strcmp(sig, v.expected) == 0;
    if (match) ok += 1;
    Serial.printf("[selftest] vector %u: %s\n", i + 1, match ? "OK" : "FALLA");
  }
  memset(key, 0, sizeof(key));
  Serial.printf("[selftest] hmac con BearSSL: %u de 3 %s\n", ok, ok == 3 ? "(OK)" : "(FALLA: 401 seguro contra el backend)");
}
#endif

}  // namespace

void Console::handle(char* line) {
  const char* cmd = strtok(line, " ");
  if (cmd == nullptr) return;
  const char* a1 = strtok(nullptr, " ");
  const char* a2 = strtok(nullptr, " ");
  const char* a3 = strtok(nullptr, " ");
  const char* a4 = strtok(nullptr, " ");
  const char* a5 = strtok(nullptr, " ");
  const char* a6 = strtok(nullptr, " ");

  if (strcmp(cmd, "help") == 0) {
    help();
  } else if (strcmp(cmd, "time") == 0) {
    if (a1 == nullptr) {
      app_.printTime();
      return;
    }
    int32_t y = 0;
    uint8_t mo = 0;
    uint8_t d = 0;
    uint8_t h = 0;
    uint8_t mi = 0;
    if (strcmp(a1, "set") != 0 || !core::parseDate(a2, y, mo, d) || !core::parseHhMm(a3, h, mi) ||
        !app_.setLocalTime(y, mo, d, h, mi)) {
      Serial.println("[time] uso: time set YYYY-MM-DD HH:MM (hora local)");
    }
  } else if (strcmp(cmd, "alarm") == 0) {
    if (a1 == nullptr || strcmp(a1, "list") == 0) {
      app_.printAlarms();
    } else if (strcmp(a1, "add") == 0) {
      uint8_t h = 0;
      uint8_t mi = 0;
      uint8_t days = 0;
      // [nombre] [color]: con un solo argumento que es un color, es el color.
      const char* name = a4;
      uint8_t color = core::COLOR_NONE;
      if (a4 != nullptr && a5 == nullptr && colorArg(a4, nullptr) < core::COLOR_COUNT) {
        color = colorArg(a4, nullptr);
        name = nullptr;
      } else if (a4 != nullptr && a6 == nullptr && strcasecmp(a4, "sin") == 0 && a5 != nullptr &&
                 strcasecmp(a5, "color") == 0) {
        name = nullptr;  // `alarm add 08:00 todos sin color`: sin nombre
      } else if (a5 != nullptr) {
        color = colorArg(a5, a6);
      }
      if (!core::parseHhMm(a2, h, mi) || !core::parseDaysArg(a3, days) || color >= core::COLOR_COUNT) {
        Serial.println("[alarm] uso: alarm add HH:MM todos|lv|sd|<1-127> [nombre] [color]");
      } else if (!app_.addAlarm(h, mi, days, name, color)) {
        Serial.println("[alarm] no se pudo agregar (sonando, en el menu, lleno o repetida)");
      }
    } else if (strcmp(a1, "name") == 0 || strcmp(a1, "color") == 0) {
      uint32_t id = 0;
      const bool isName = strcmp(a1, "name") == 0;
      bool ok = core::parseUint(a2, 65535, id) && a3 != nullptr;
      if (ok && isName) {
        // Varias palabras: `alarm name 30001 ACIDO FOLICO` (o con _).
        char name[48];
        snprintf(name, sizeof(name), "%s%s%s%s%s%s%s", a3, a4 ? " " : "", a4 ? a4 : "", a5 ? " " : "",
                 a5 ? a5 : "", a6 ? " " : "", a6 ? a6 : "");
        ok = app_.setAlarmName(static_cast<uint16_t>(id), name);
      } else if (ok) {
        const uint8_t color = colorArg(a3, a4);
        ok = color < core::COLOR_COUNT && app_.setAlarmColor(static_cast<uint16_t>(id), color);
      }
      if (!ok) Serial.println("[alarm] uso: alarm name <id> <nombre> | alarm color <id> <color> (ver alarm list)");
    } else if (strcmp(a1, "del") == 0) {
      uint32_t id = 0;
      if (!core::parseUint(a2, 65535, id) || !app_.deleteAlarm(static_cast<uint16_t>(id))) {
        Serial.println("[alarm] uso: alarm del <id> (ver alarm list)");
      }
    } else {
      Serial.println("[alarm] uso: alarm list | add HH:MM dias [nombre] [color] | name id x | color id x | del id");
    }
  } else if (strcmp(cmd, "history") == 0) {
    if (a1 != nullptr && strcmp(a1, "clear") == 0) {
      app_.clearHistory();
    } else {
      app_.printHistory();
    }
  } else if (strcmp(cmd, "wake") == 0) {
    app_.printWake();
  } else if (strcmp(cmd, "ring") == 0) {
    if (!app_.testRing()) Serial.println("[ring] ahora no (ya suena o esta en el menu)");
  } else if (strcmp(cmd, "ntp") == 0) {
    Serial.println(app_.requestNtp() ? "[ntp] pedido" : "[ntp] no hay red guardada: wifi portal");
  } else if (strcmp(cmd, "wifi") == 0) {
    if (a1 != nullptr && strcmp(a1, "portal") == 0) {
      if (!app_.startPortal()) Serial.println("[wifi] ahora no (sonando o en el menu)");
    } else if (a1 != nullptr && strcmp(a1, "forget") == 0) {
      app_.forgetWifi();
    } else if (a1 != nullptr && strcmp(a1, "ssid") == 0 && a3 == nullptr) {
      if (hexToText(a2, wifiSsid_, sizeof(wifiSsid_))) {
        Serial.printf("[wifi] red: %s (falta `wifi pass <hex>`)\n", wifiSsid_);
      } else {
        wifiSsid_[0] = '\0';
        Serial.println("[wifi] uso: wifi ssid <nombre en hex, hasta 32 bytes>");
      }
    } else if (a1 != nullptr && strcmp(a1, "pass") == 0 && a3 == nullptr) {
      // Nunca se repite la clave (ni en un error). Clave abierta: `wifi pass -`.
      char pass[65] = {0};
      const bool open = a2 != nullptr && strcmp(a2, "-") == 0;
      if (wifiSsid_[0] == '\0') {
        Serial.println("[wifi] primero `wifi ssid <hex>`");
      } else if (!open && (!hexToText(a2, pass, sizeof(pass)) || strlen(pass) < 8 || strlen(pass) > 63)) {
        // WPA2: frase de 8 a 63 (64 seria la PSK en hex; no se usa por aca).
        Serial.println("[wifi] uso: wifi pass <clave en hex, 8 a 63 bytes> | wifi pass - (red abierta)");
      } else {
        app_.setWifi(wifiSsid_, pass);  // imprime el resultado (guardada, ahora no o ERROR)
      }
      core::secureWipe(pass, sizeof(pass));
      wifiSsid_[0] = '\0';
    } else {
      Serial.println("[wifi] uso: wifi portal | wifi forget | wifi ssid <hex> + wifi pass <hex>");
    }
  } else if (strcmp(cmd, "batt") == 0) {
    app_.printBattery();
  } else if (strcmp(cmd, "cal") == 0) {
    uint32_t mv = 0;
    if (a1 != nullptr && strcmp(a1, "reset") == 0 && a2 == nullptr) {
      app_.calibrateReset();  // imprime el resultado
    } else if (a2 != nullptr || !core::parseUint(a1, 20000, mv) || mv == 0) {
      Serial.println("[batt] uso: cal <mV reales de las pilas> | cal reset (vuelve al calculo)");
    } else {
      app_.calibrate(mv);  // imprime el resultado o por que no calibro
    }
  } else if (strcmp(cmd, "queue") == 0) {
    app_.printQueue();
  } else if (strcmp(cmd, "server") == 0) {
    if (a1 == nullptr) {
      app_.printNet();
    } else {
      app_.setServer(a1);
    }
  } else if (strcmp(cmd, "provision") == 0) {
    // Nunca se repite la linea ni el secreto (ni en un error de uso).
    if (a1 != nullptr && strcmp(a1, "clear") == 0 && a2 == nullptr) {
      app_.provisionClear();
    } else if (a1 == nullptr || a2 == nullptr || a3 != nullptr) {
      Serial.println("[provision] uso: provision PB-XXXXXX <secret_hex de 64> | provision clear");
    } else {
      app_.provision(a1, a2);
    }
  } else if (strcmp(cmd, "sync") == 0) {
    app_.requestSyncNow();
  } else if (strcmp(cmd, "net") == 0) {
    app_.printNet();
  } else if (strcmp(cmd, "nosleep") == 0) {
    if (a1 != nullptr && (strcmp(a1, "on") == 0 || strcmp(a1, "off") == 0)) {
      app_.setSleepEnabled(strcmp(a1, "off") == 0);
    }
#ifdef DEV_NO_SLEEP
    Serial.println("[sleep] compilado con DEV_NO_SLEEP: nunca duerme");
#else
    Serial.printf("[sleep] %s\n", app_.sleepEnabled() ? "duerme (light sleep, LCD apagado) cuando no hay nada que hacer"
                                                      : "NO duerme (nosleep on)");
#endif
#ifdef TEST_HOOKS
  } else if (strcmp(cmd, "aptest") == 0) {
    // Diagnóstico del portal invisible: despierta la radio del todo (cierra el forced modem sleep)
    // y arma un AP simple "Pastiya-TEST" sin WiFiManager.
    Serial.printf("[aptest] antes: modo=%d fpm=%d\n", static_cast<int>(WiFi.getMode()), static_cast<int>(wifi_fpm_get_sleep_type()));
    WiFi.forceSleepWake();
    delay(100);
    wifi_fpm_do_wakeup();
    wifi_fpm_close();
    wifi_fpm_set_sleep_type(NONE_SLEEP_T);
    WiFi.persistent(false);
    WiFi.mode(WIFI_AP);
    const bool ok = WiFi.softAP("Pastiya-TEST");
    Serial.printf("[aptest] softAP=%s modo=%d ip=%s canal=%d fpm=%d\n", ok ? "ok" : "FALLO", static_cast<int>(WiFi.getMode()),
                  WiFi.softAPIP().toString().c_str(), WiFi.channel(), static_cast<int>(wifi_fpm_get_sleep_type()));
#endif
#ifdef TEST_HOOKS
  } else if (strcmp(cmd, "press") == 0) {
    // Entorno de prueba: `press dia|hora|dh [ms]` simula los botones (default 150 ms).
    uint32_t ms = 150;
    if (a2 != nullptr) core::parseUint(a2, 20000, ms);
    const bool day = a1 != nullptr && (strcmp(a1, "dia") == 0 || strcmp(a1, "dh") == 0);
    const bool hour = a1 != nullptr && (strcmp(a1, "hora") == 0 || strcmp(a1, "dh") == 0);
    if (!day && !hour) {
      Serial.println("[press] uso: press dia|hora|dh [ms]");
    } else {
      hal::injectButtons(day, hour, ms);
      Serial.printf("[press] %s %lu ms\n", a1, static_cast<unsigned long>(ms));
    }
  } else if (strcmp(cmd, "resend") == 0) {
    app_.armResend();
  } else if (strcmp(cmd, "selftest") == 0) {
    if (a1 == nullptr || strcmp(a1, "hmac") != 0) {
      Serial.println("[selftest] uso: selftest hmac");
    } else {
      selftestHmac();
    }
#endif
  } else if (strcmp(cmd, "reset") == 0) {
    app_.restart();
  } else if (strcmp(cmd, "flash") == 0) {
    if (!app_.rebootToFlash()) Serial.println("[main] ahora no (sonando o en el menu)");
  } else {
    // Sin repetir lo escrito: si alguien pega el secreto suelto no tiene que volver por la serie.
    Serial.println("[consola] comando desconocido; probar help");
  }
}

}  // namespace console
