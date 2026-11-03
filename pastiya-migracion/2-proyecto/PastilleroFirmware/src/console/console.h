#pragma once
#include <stddef.h>

namespace app {
class App;
}

// Consola serie de desarrollo a 115200 (ADR 0003). Lee sin bloquear; una linea por comando.
namespace console {

class Console {
 public:
  explicit Console(app::App& app) : app_(app) {}
  void poll();

 private:
  void handle(char* line);
  void help();

  app::App& app_;
  char line_[160] = {0};  // `provision PB-XXXXXX <64 hex>`, `server http://...` y `wifi pass <128 hex>` entran
  size_t len_ = 0;
  bool overflow_ = false;
  char wifiSsid_[33] = {0};  // `wifi ssid <hex>` espera aca a `wifi pass <hex>`
};

}  // namespace console
