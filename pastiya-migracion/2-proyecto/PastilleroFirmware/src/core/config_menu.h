#pragma once
#include <stddef.h>
#include <stdint.h>

#include "config.h"
#include "core/alarm_set.h"
#include "core/display_text.h"
#include "core/pill_label.h"
#include "core/wifi_list.h"

// Modo de configuracion (UX aprobada por el dueno; ADR 0003, cableado de ADR 0004), puro:
// recibe entradas ya interpretadas y arma el texto de las dos filas. El controlador traduce
// los botones (core::ChordInput: DIA = Prev, HORA = Next con autorepeticion, DIA+HORA corto =
// Select, DIA+HORA 2 s = Finish), guarda, maneja el portal y el tiempo sin tocar (60 s).
// SaveExit es "guardar y salir": con el cableado de deep sleep lo dispara CONFIRMAR, que es un
// reinicio, asi que el controlador lo aplica sobre una COPIA del menu para saber que guardar
// (core::ConfigDraft) antes de que lo aprieten.
//
// La configuracion es "secreta" (las teclas estan en el manual de usuario): la pantalla muestra
// solo titulos y valores, nunca como se maneja ni como se entra. Los logs de consola si.
namespace core {

// Finish: DIA+HORA sostenidos 2 s. Termina el nombre; en el resto de las pantallas es Select.
enum class MenuInput : uint8_t { Prev, Next, Select, SaveExit, Finish };

enum class MenuResult : uint8_t {
  None,
  ExitDiscard,  // salir sin guardar (nada para guardar o "No" en la pregunta)
  ExitSave,     // guardar lo que cambio y salir
  StartPortal,  // abrir el portal Wi-Fi (el menu queda en el estado Portal)
  StopPortal,   // CONFIRMAR durante el portal: cortarlo
  StartScan,    // "Wi-Fi > Elegir red": buscar redes (el controlador llama a wifiScanDone)
  ConnectWifi,  // clave escrita: probar wifiSsid()/wifiPass() (el controlador llama a wifiJoinDone)
};

// Por que el ultimo SaveExit no pudo guardar lo que se estaba editando (el resto si se guarda).
enum class MenuReject : uint8_t { None = 0, NoDays = 1, Conflict = 2, NoDate = 3, Full = 4 };
const char* menuRejectText(MenuReject r);  // <= 16 columnas, para el aviso despues de CONFIRMAR

struct MenuScreen {
  char row0[ROW_CAP] = {0};
  char row1[ROW_CAP] = {0};
  int8_t cursorCol = -1;  // columna del cursor parpadeante en la fila 1; -1 sin cursor
};

struct StagedTime {
  int32_t year = 2026;
  uint8_t month = 1;
  uint8_t day = 1;
  uint8_t hour = 0;
  uint8_t minute = 0;
};

class ConfigMenu {
 public:
  // `nowUtc` = 0 si no hay hora valida (el ajuste arranca en 2026-01-01 00:00).
  void begin(const AlarmSet& current, uint32_t nowUtc, int32_t tzOffsetMin,
             uint16_t nextProvisionalId, uint8_t uiMaxAlarms);
  MenuResult input(MenuInput in);
  void render(MenuScreen& out) const;
  // Hora actual (0 sin hora), para cargar "Ajustar hora" con la de ese momento.
  void setNow(uint32_t nowUtc);
  // ms del controlador, solo para alternar textos en pantalla (cada LABEL_PAGE_MS).
  void setUiMs(uint32_t ms) { uiMs_ = ms; }
  // Codigo del pastillero para "Mi codigo" (el que se le manda al bot). nullptr o "" = sin
  // provisioning: la pantalla dice "Sin codigo". begin() no lo borra.
  void setDeviceCode(const char* code);
  // Lo que dejo sin guardar el ultimo SaveExit (None si guardo todo).
  MenuReject reject() const { return reject_; }

  // El controlador avisa que el portal termino (guardo, vencio o se corto).
  void portalDone();
  bool inPortal() const { return state_ == State::Portal; }
  // El portal guardo `ssid`: "Conectando" hasta wifiJoinDone (el controlador prueba la red).
  void portalSaved(const char* ssid);

  // "Wi-Fi > Elegir red" (28/10, pedido del dueno: el portal no anda con todos los celulares):
  // busqueda (StartScan -> wifiScanDone), lista de redes, clave con los botones (ConnectWifi ->
  // wifiJoinDone). La clave vive solo aca (RAM): wipeWifiPass la borra.
  void wifiScanDone(const WifiList& list);
  void wifiJoinDone(WifiJoinResult result);
  bool wifiBusy() const { return state_ == State::WifiScanning || state_ == State::WifiJoining; }
  bool wifiScanning() const { return state_ == State::WifiScanning; }
  const char* wifiSsid() const { return wifiSsid_; }
  const char* wifiPass() const { return pass_; }
  void wipeWifiPass();
  // Corte por una toma: borra la clave y vuelve al menu principal (sin mensaje de error falso).
  void wifiAbort();

  bool alarmsDirty() const { return alarmsDirty_; }
  bool timeDirty() const { return timeDirty_; }
  bool dirty() const { return alarmsDirty_ || timeDirty_; }
  const AlarmSet& alarms() const { return set_; }
  uint16_t nextProvisionalId() const { return nextProvisional_; }
  const StagedTime& stagedTime() const { return time_; }
  // Sube cada vez que se fija una hora: el controlador anota en que momento fue.
  uint32_t timeStagedSeq() const { return timeSeq_; }

 private:
  enum class State : uint8_t {
    Main,
    List,
    EditHour,
    EditMinute,
    EditPreset,
    EditCustom,
    EditName,
    EditColor,
    EditAction,
    TimeHour,
    TimeMinute,
    TimeDay,
    TimeMonth,
    TimeYear,
    ConfirmExit,
    Message,
    Portal,
    WifiMode,      // Elegir red / Desde celular / Volver
    WifiScanning,  // buscando redes
    WifiList,      // redes encontradas
    WifiPass,      // clave, letra por letra
    WifiPassMenu,  // DIA+HORA 2 s en la clave: Probar / Borrar letra / Seguir / Salir
    WifiJoining,   // probando la red
    Code,          // "Mi codigo": solo lectura, cualquier tecla vuelve al menu principal
  };
  enum class EditOption : uint8_t { Save, Delete, Cancel };

  MenuResult onMain(MenuInput in);
  MenuResult onList(MenuInput in);
  MenuResult onEdit(MenuInput in);
  MenuResult onTime(MenuInput in);
  MenuResult onConfirmExit(MenuInput in);
  MenuResult onWifi(MenuInput in);
  MenuResult finishPass();
  void enterName();
  void applyNameCursor();
  void finishName();
  uint8_t listSize() const;
  bool listHasNew() const;
  uint8_t editOptionCount() const;
  EditOption editOption(uint8_t index) const;
  bool commitEdit();  // false: conflicto (deja un mensaje)
  void stageTime();
  void loadTime(uint32_t nowUtc);
  void showMessage(const char* row0, const char* row1, State after);
  static bool isEditState(State s);
  static bool isTimeState(State s);
  bool inEdit() const;
  bool inTime() const;

  State state_ = State::Main;
  State afterMessage_ = State::Main;
  char msg0_[ROW_CAP] = {0};
  char msg1_[ROW_CAP] = {0};
  AlarmSet set_;
  Alarm edit_;
  bool editIsNew_ = false;
  uint8_t mainIndex_ = 0;
  uint8_t listIndex_ = 0;
  uint8_t presetIndex_ = 0;
  uint8_t customDay_ = 0;
  uint8_t optionIndex_ = 0;
  uint8_t exitIndex_ = 0;
  uint8_t uiMax_ = 10;
  uint16_t nextProvisional_ = 0;
  bool alarmsDirty_ = false;
  bool timeDirty_ = false;
  bool timeTouched_ = false;        // se cambio algun campo de "Ajustar hora"
  bool clockValidAtBegin_ = false;  // habia hora valida al entrar al menu
  int32_t tzOffsetMin_ = 0;
  uint32_t nowUtc_ = 0;
  uint32_t timeSeq_ = 0;
  StagedTime time_;
  // Nombre y color de la alarma que se edita (ADR 0004).
  char name_[NAME_MAX + 1] = {0};
  uint8_t namePos_ = 0;
  char nameCur_ = NAME_END;
  uint8_t color_ = COLOR_NONE;
  bool labelTouched_ = false;  // se cambio el nombre o el color: la etiqueta se rearma
  bool nameTouched_ = false;   // se cambio el nombre (si solo cambio el color, va el original)
  char origName_[cfg::LABEL_MAX + 1] = {0};  // nombre tal cual vino (servidor: minusculas, > 12)
  bool editTouched_ = false;   // se toco algo despues de abrir la alarma (una nueva sin tocar no se guarda)
  uint32_t uiMs_ = 0;
  MenuReject reject_ = MenuReject::None;
  MenuReject lastReject_ = MenuReject::None;  // el motivo del ultimo aviso que volvia a una edicion
  // Wi-Fi desde la pantalla.
  WifiList nets_;
  uint8_t wifiModeIndex_ = 0;
  uint8_t netIndex_ = 0;
  char wifiSsid_[WifiList::SSID_CAP] = {0};
  char pass_[64] = {0};  // hasta 63 (WPA2)
  uint8_t passPos_ = 0;
  char passCur_ = 'a';
  uint8_t passOpt_ = 0;
  char code_[ROW_CAP] = {0};  // "Mi codigo" (PB-XXXXXX)
};

}  // namespace core
