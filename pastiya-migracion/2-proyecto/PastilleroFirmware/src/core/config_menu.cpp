#include "core/config_menu.h"

#include <stdio.h>
#include <string.h>

#include "core/calendar.h"
#include "core/days.h"
#include "core/wipe.h"

namespace core {

namespace {

// El historial no esta en el menu: queda en /history.jsonl, en la consola (`history`) y en la
// fila "Ult: ..." del reposo. "Mi codigo" (28/10): el codigo para vincular con el bot, sin
// tener que reconectar el Wi-Fi para verlo.
constexpr uint8_t MAIN_COUNT = 5;
const char* const MAIN_ITEMS[MAIN_COUNT] = {"Alarmas", "Ajustar hora", "Wi-Fi", "Mi codigo", "Salir"};
enum MainItem : uint8_t { MAIN_ALARMS = 0, MAIN_TIME = 1, MAIN_WIFI = 2, MAIN_CODE = 3, MAIN_EXIT = 4 };

constexpr uint8_t PRESET_COUNT = 4;
const DaysPreset PRESETS[PRESET_COUNT] = {DaysPreset::All, DaysPreset::Weekdays, DaysPreset::Weekend,
                                          DaysPreset::Custom};

constexpr uint8_t EXIT_COUNT = 3;
const char* const EXIT_ITEMS[EXIT_COUNT] = {"Si", "No", "Volver al menu"};  // "> " + 14 = 16

constexpr uint8_t WIFI_MODE_COUNT = 3;
const char* const WIFI_MODE_ITEMS[WIFI_MODE_COUNT] = {"Elegir red", "Desde celular", "Volver"};
enum WifiModeItem : uint8_t { WIFI_PICK = 0, WIFI_PHONE = 1, WIFI_BACK = 2 };

// Teclado de la clave: solo letras (minusculas, numeros, mayusculas, simbolos); las acciones
// (probar, borrar, salir) van en un menu aparte con DIA+HORA 2 s (28/10: "<borra" en la rueda se
// perdia entre tantas letras). Cada letra nueva arranca en la anterior. Sin '\' ni '~': el LCD
// (ROM A00) los dibuja como yen y flecha.
const char PASS_RING[] =
    "abcdefghijklmnopqrstuvwxyz0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ"
    " .-_@!#$%&*+=?/:;,()'\"<>[]{}|^`";
constexpr uint8_t PASS_OPT_COUNT = 4;
const char* const PASS_OPTS[PASS_OPT_COUNT] = {"Probar clave", "Borrar letra", "Seguir clave", "Salir"};
enum PassOpt : uint8_t { PASS_TRY = 0, PASS_DELETE = 1, PASS_CONTINUE = 2, PASS_EXIT = 3 };
constexpr size_t PASS_RING_LEN = sizeof(PASS_RING) - 1;
constexpr size_t PASS_MAX = 63;  // WPA2
constexpr size_t PASS_MIN = 8;   // WPA2 (0 = red abierta)

char passStep(char cur, bool forward) {
  const char* p = cur != '\0' ? strchr(PASS_RING, cur) : nullptr;
  size_t i = p != nullptr ? static_cast<size_t>(p - PASS_RING) : 0;
  i = forward ? (i + 1) % PASS_RING_LEN : (i + PASS_RING_LEN - 1) % PASS_RING_LEN;
  return PASS_RING[i];
}

constexpr int32_t YEAR_MIN = 2024;
constexpr int32_t YEAR_MAX = 2099;

// Paso circular en [0, count).
uint8_t step(uint8_t value, uint8_t count, MenuInput in) {
  if (count == 0) return 0;
  if (in == MenuInput::Next) return static_cast<uint8_t>((value + 1) % count);
  return static_cast<uint8_t>((value + count - 1) % count);
}

// Paso circular en [lo, hi].
int32_t stepRange(int32_t value, int32_t lo, int32_t hi, MenuInput in) {
  if (in == MenuInput::Next) return value >= hi ? lo : value + 1;
  return value <= lo ? hi : value - 1;
}

void setRow(char* row, const char* text) { snprintf(row, ROW_CAP, "%.16s", text); }

}  // namespace

const char* menuRejectText(MenuReject r) {
  switch (r) {
    case MenuReject::NoDays: return "faltan los dias";
    case MenuReject::Conflict: return "hora repetida";
    case MenuReject::NoDate: return "falta la fecha";
    case MenuReject::Full: return "no entran mas";
    case MenuReject::None: break;
  }
  return "";
}

void ConfigMenu::begin(const AlarmSet& current, uint32_t nowUtc, int32_t tzOffsetMin,
                       uint16_t nextProvisionalId, uint8_t uiMaxAlarms) {
  set_ = current;
  set_.sortByTime();
  state_ = State::Main;
  mainIndex_ = 0;
  listIndex_ = 0;
  uiMax_ = uiMaxAlarms == 0 || uiMaxAlarms > cfg::MAX_ALARMS ? cfg::MAX_ALARMS : uiMaxAlarms;
  // Nunca un id que el set ya usa (un provisorio que el servidor todavia no conoce, ADR 0020).
  nextProvisional_ = freeProvisionalId(set_, nextProvisionalId);
  alarmsDirty_ = false;
  timeDirty_ = false;
  timeTouched_ = false;
  clockValidAtBegin_ = nowUtc != 0;
  tzOffsetMin_ = tzOffsetMin;
  nowUtc_ = nowUtc;
  loadTime(nowUtc);
}

void ConfigMenu::setNow(uint32_t nowUtc) { nowUtc_ = nowUtc; }

void ConfigMenu::setDeviceCode(const char* code) { setRow(code_, code != nullptr ? code : ""); }

void ConfigMenu::loadTime(uint32_t nowUtc) {
  time_ = StagedTime();
  if (nowUtc != 0) {
    const LocalDateTime t = toLocal(nowUtc, tzOffsetMin_);
    time_.year = t.date.year;
    time_.month = t.date.month;
    time_.day = t.date.day;
    time_.hour = t.hour;
    time_.minute = t.minute;
  }
}

bool ConfigMenu::isEditState(State s) {
  return s == State::EditHour || s == State::EditMinute || s == State::EditPreset || s == State::EditCustom ||
         s == State::EditName || s == State::EditColor || s == State::EditAction;
}

bool ConfigMenu::isTimeState(State s) {
  return s == State::TimeHour || s == State::TimeMinute || s == State::TimeDay || s == State::TimeMonth ||
         s == State::TimeYear;
}

bool ConfigMenu::inEdit() const { return isEditState(state_); }

bool ConfigMenu::inTime() const { return isTimeState(state_); }

void ConfigMenu::showMessage(const char* row0, const char* row1, State after) {
  setRow(msg0_, row0);
  setRow(msg1_, row1);
  afterMessage_ = after;
  state_ = State::Message;
}

MenuResult ConfigMenu::input(MenuInput in) {
  // Finish (DIA+HORA 2 s) termina el nombre o abre las opciones de la clave; en las demas
  // pantallas vale como Select.
  if (in == MenuInput::Finish && state_ != State::EditName && state_ != State::WifiPass) in = MenuInput::Select;
  if (state_ == State::Portal) {
    return in == MenuInput::Select || in == MenuInput::SaveExit ? MenuResult::StopPortal
                                                                : MenuResult::None;
  }
  // Buscando o probando una red: solo CONFIRMAR (guardar y salir) hace algo.
  if (wifiBusy() && in != MenuInput::SaveExit) return MenuResult::None;
  if (in == MenuInput::SaveExit) {
    reject_ = MenuReject::None;
    // Un aviso que vuelve a una edicion ("Ya hay otra", "Elegi algun dia", "Falta la fecha"):
    // lo que se estaba editando no se guardo. Guardar y salir lo perderia en silencio: se
    // vuelve a la edicion (reject() dice por que, para avisarlo despues de CONFIRMAR).
    if (state_ == State::Message && (isEditState(afterMessage_) || isTimeState(afterMessage_))) {
      state_ = afterMessage_;
      reject_ = lastReject_;
      return MenuResult::None;
    }
    if (state_ == State::EditAction && editOption(optionIndex_) != EditOption::Save) {
      // "> Borrar" o "> Cancelar" elegidos: CONFIRMAR hace eso, no guarda la edicion.
      onEdit(MenuInput::Select);
    } else if (inEdit() && editIsNew_ && !editTouched_) {
      state_ = State::List;  // "+ Nueva" abierta sin tocar nada: no se crea una alarma de 08:00
    } else if (inEdit() && !commitEdit()) {
      reject_ = lastReject_;
      return MenuResult::None;  // conflicto: queda el mensaje
    }
    if (inTime() && timeTouched_) {
      // Sin hora valida al entrar, la fecha arranca en 01/01/2026: no se fija sin haberla visto.
      if (!clockValidAtBegin_ && (state_ == State::TimeHour || state_ == State::TimeMinute)) {
        lastReject_ = MenuReject::NoDate;
        reject_ = MenuReject::NoDate;
        showMessage("Falta la fecha", "", State::TimeDay);
        return MenuResult::None;
      }
      stageTime();
    }
    return dirty() ? MenuResult::ExitSave : MenuResult::ExitDiscard;
  }
  switch (state_) {
    case State::Main:
      return onMain(in);
    case State::List:
      return onList(in);
    case State::EditHour:
    case State::EditMinute:
    case State::EditPreset:
    case State::EditCustom:
    case State::EditName:
    case State::EditColor:
    case State::EditAction:
      return onEdit(in);
    case State::TimeHour:
    case State::TimeMinute:
    case State::TimeDay:
    case State::TimeMonth:
    case State::TimeYear:
      return onTime(in);
    case State::ConfirmExit:
      return onConfirmExit(in);
    case State::Message:
      state_ = afterMessage_;
      return MenuResult::None;
    case State::Code:
      state_ = State::Main;  // queda en "Mi codigo"
      return MenuResult::None;
    case State::Portal:
      break;
    case State::WifiMode:
    case State::WifiScanning:
    case State::WifiList:
    case State::WifiPass:
    case State::WifiPassMenu:
    case State::WifiJoining:
      return onWifi(in);
  }
  return MenuResult::None;
}

MenuResult ConfigMenu::onMain(MenuInput in) {
  if (in != MenuInput::Select) {
    mainIndex_ = step(mainIndex_, MAIN_COUNT, in);
    return MenuResult::None;
  }
  switch (mainIndex_) {
    case MAIN_ALARMS:
      listIndex_ = 0;
      state_ = State::List;
      break;
    case MAIN_TIME:
      // Los valores salen de la hora de ahora (no de la de entrar al menu), salvo que ya se
      // hayan tocado.
      if (!timeTouched_ && nowUtc_ != 0) loadTime(nowUtc_);
      state_ = State::TimeHour;
      break;
    case MAIN_WIFI:
      wifiModeIndex_ = 0;
      state_ = State::WifiMode;
      break;
    case MAIN_CODE:
      state_ = State::Code;
      break;
    default:
      if (!dirty()) return MenuResult::ExitDiscard;
      exitIndex_ = 0;
      state_ = State::ConfirmExit;
      break;
  }
  return MenuResult::None;
}

bool ConfigMenu::listHasNew() const { return set_.count < uiMax_; }

uint8_t ConfigMenu::listSize() const {
  return static_cast<uint8_t>(set_.count + (listHasNew() ? 1 : 0) + 1);  // + "< Volver"
}

MenuResult ConfigMenu::onList(MenuInput in) {
  if (in != MenuInput::Select) {
    listIndex_ = step(listIndex_, listSize(), in);
    return MenuResult::None;
  }
  if (listIndex_ < set_.count) {
    edit_ = set_.alarms[listIndex_];
    editIsNew_ = false;
    // La etiqueta se separa en nombre y color; se rearma solo si se toca alguno.
    splitLabel(edit_.label, origName_, sizeof(origName_), color_);
    if (strcmp(edit_.label, DEFAULT_LABEL) == 0) origName_[0] = '\0';
    normalizeName(origName_, name_, sizeof(name_));
    labelTouched_ = false;
  } else if (listHasNew() && listIndex_ == set_.count) {
    edit_ = Alarm();
    edit_.id = nextProvisional_;
    edit_.hour = 8;
    edit_.minute = 0;
    edit_.days = ALL_DAYS_MASK;
    edit_.period = defaultPeriod(edit_.hour);
    edit_.active = true;
    sanitizeLabel(nullptr, edit_.label);
    editIsNew_ = true;
    name_[0] = '\0';
    origName_[0] = '\0';
    color_ = COLOR_NONE;
    labelTouched_ = true;
  } else {
    state_ = State::Main;  // "< Volver"
    return MenuResult::None;
  }
  nameTouched_ = false;
  editTouched_ = false;
  presetIndex_ = static_cast<uint8_t>(presetOf(edit_.days));
  state_ = State::EditHour;
  return MenuResult::None;
}

uint8_t ConfigMenu::editOptionCount() const { return editIsNew_ ? 2 : 3; }

ConfigMenu::EditOption ConfigMenu::editOption(uint8_t index) const {
  if (editIsNew_) return index == 0 ? EditOption::Save : EditOption::Cancel;
  if (index == 0) return EditOption::Save;
  return index == 1 ? EditOption::Delete : EditOption::Cancel;
}

void ConfigMenu::enterName() {
  namePos_ = 0;
  nameCur_ = name_[0] != '\0' ? name_[0] : NAME_END;
  state_ = State::EditName;
}

// La letra elegida en la posicion actual pasa al nombre ("fin" lo corta ahi).
void ConfigMenu::applyNameCursor() {
  if (namePos_ >= NAME_MAX) return;
  const size_t len = strlen(name_);
  if (nameCur_ == NAME_END) {
    name_[namePos_] = '\0';
    return;
  }
  name_[namePos_] = nameCur_;
  if (namePos_ >= len) name_[namePos_ + 1] = '\0';
}

void ConfigMenu::finishName() {
  size_t n = strlen(name_);
  while (n > 0 && name_[n - 1] == ' ') name_[--n] = '\0';
  state_ = State::EditColor;
}

bool ConfigMenu::commitEdit() {
  if (state_ == State::EditName) applyNameCursor();
  // Si solo se cambio el color, el nombre va tal cual vino (no se recorta a 12 ni se pasa a
  // mayusculas uno del servidor); composeLabel recorta a los 24 del contrato.
  if (labelTouched_) composeLabel(nameTouched_ ? name_ : origName_, color_, edit_.label, sizeof(edit_.label));
  if (!isValidDaysMask(edit_.days)) {
    lastReject_ = MenuReject::NoDays;
    showMessage("Elegi algun dia", "", State::EditPreset);
    return false;
  }
  if (conflictsWith(set_, edit_, edit_.id)) {
    lastReject_ = MenuReject::Conflict;
    showMessage("Ya hay otra", "a esa hora", State::EditHour);
    return false;
  }
  if (editIsNew_) {
    // Periodo por la hora elegida (las del servidor conservan el suyo).
    edit_.period = defaultPeriod(edit_.hour);
    if (!set_.add(edit_)) {
      lastReject_ = MenuReject::Full;
      showMessage("No entran mas", "alarmas", State::List);
      return false;
    }
    nextProvisional_ = static_cast<uint16_t>(nextProvisional_ + 1);
    editIsNew_ = false;
  } else {
    set_.replace(edit_);
  }
  set_.sortByTime();
  const int idx = set_.find(edit_.id);
  listIndex_ = idx >= 0 ? static_cast<uint8_t>(idx) : 0;
  alarmsDirty_ = true;
  return true;
}

MenuResult ConfigMenu::onEdit(MenuInput in) {
  const bool sel = in == MenuInput::Select;
  editTouched_ = true;
  switch (state_) {
    case State::EditHour:
      if (sel) {
        state_ = State::EditMinute;
      } else {
        edit_.hour = static_cast<uint8_t>(stepRange(edit_.hour, 0, 23, in));
      }
      break;
    case State::EditMinute:
      if (sel) {
        presetIndex_ = static_cast<uint8_t>(presetOf(edit_.days));
        state_ = State::EditPreset;
      } else {
        edit_.minute = static_cast<uint8_t>(stepRange(edit_.minute, 0, 59, in));
      }
      break;
    case State::EditPreset:
      if (!sel) {
        presetIndex_ = step(presetIndex_, PRESET_COUNT, in);
      } else if (PRESETS[presetIndex_] == DaysPreset::Custom) {
        customDay_ = 0;
        state_ = State::EditCustom;
      } else {
        edit_.days = maskOf(PRESETS[presetIndex_], edit_.days);
        enterName();
      }
      break;
    case State::EditCustom:
      if (in == MenuInput::Next) {
        edit_.days = static_cast<uint8_t>(edit_.days | dayBit(customDay_));
      } else if (in == MenuInput::Prev) {
        edit_.days = static_cast<uint8_t>(edit_.days & ~dayBit(customDay_));
      } else if (customDay_ < DAY_SUN) {
        customDay_ += 1;
      } else if (!isValidDaysMask(edit_.days)) {
        customDay_ = 0;
        lastReject_ = MenuReject::NoDays;
        showMessage("Elegi algun dia", "", State::EditCustom);
      } else {
        enterName();
      }
      break;
    case State::EditName:
      if (in == MenuInput::Prev || in == MenuInput::Next) {
        nameCur_ = nameCharStep(nameCur_, in == MenuInput::Next);
        labelTouched_ = true;
        nameTouched_ = true;
      } else if (in == MenuInput::Finish) {
        // DIA+HORA 2 s: el nombre termina aca (con la letra elegida y lo que seguia).
        applyNameCursor();
        finishName();
      } else if (nameCur_ == NAME_END) {
        applyNameCursor();  // "fin": corta el nombre en esta posicion
        finishName();
      } else {
        applyNameCursor();
        namePos_ += 1;
        if (namePos_ >= NAME_MAX) {
          finishName();
        } else {
          nameCur_ = namePos_ < strlen(name_) ? name_[namePos_] : NAME_END;
        }
      }
      break;
    case State::EditColor:
      if (!sel) {
        color_ = step(color_, COLOR_COUNT, in);
        labelTouched_ = true;
      } else {
        optionIndex_ = 0;
        state_ = State::EditAction;
      }
      break;
    case State::EditAction:
      if (!sel) {
        optionIndex_ = step(optionIndex_, editOptionCount(), in);
        break;
      }
      switch (editOption(optionIndex_)) {
        case EditOption::Save:
          if (commitEdit()) state_ = State::List;
          break;
        case EditOption::Delete:
          set_.remove(edit_.id);
          alarmsDirty_ = true;
          listIndex_ = 0;
          state_ = State::List;
          break;
        case EditOption::Cancel:
          state_ = State::List;
          break;
      }
      break;
    default:
      break;
  }
  return MenuResult::None;
}

void ConfigMenu::stageTime() {
  const uint8_t maxDay = daysInMonth(time_.year, time_.month);
  if (time_.day > maxDay) time_.day = maxDay;
  timeDirty_ = true;
  timeSeq_ += 1;
}

MenuResult ConfigMenu::onTime(MenuInput in) {
  const bool sel = in == MenuInput::Select;
  if (!sel) timeTouched_ = true;
  switch (state_) {
    case State::TimeHour:
      if (sel) {
        state_ = State::TimeMinute;
      } else {
        time_.hour = static_cast<uint8_t>(stepRange(time_.hour, 0, 23, in));
      }
      break;
    case State::TimeMinute:
      if (sel) {
        state_ = State::TimeDay;
      } else {
        time_.minute = static_cast<uint8_t>(stepRange(time_.minute, 0, 59, in));
      }
      break;
    case State::TimeDay:
      if (sel) {
        state_ = State::TimeMonth;
      } else {
        time_.day = static_cast<uint8_t>(stepRange(time_.day, 1, 31, in));
      }
      break;
    case State::TimeMonth:
      if (sel) {
        state_ = State::TimeYear;
      } else {
        time_.month = static_cast<uint8_t>(stepRange(time_.month, 1, 12, in));
      }
      break;
    case State::TimeYear:
      if (sel) {
        // Recorrer los cinco campos sin tocar nada con hora valida no cambia la hora (perderia
        // los segundos). Sin hora valida, recorrerlos es aceptar lo que se ve.
        if (timeTouched_ || !clockValidAtBegin_) {
          timeTouched_ = true;
          stageTime();
          showMessage("Hora ajustada", "", State::Main);
        } else {
          showMessage("Hora sin cambios", "", State::Main);
        }
      } else {
        time_.year = stepRange(time_.year < YEAR_MIN ? YEAR_MIN : time_.year, YEAR_MIN, YEAR_MAX, in);
      }
      break;
    default:
      break;
  }
  return MenuResult::None;
}

MenuResult ConfigMenu::onConfirmExit(MenuInput in) {
  if (in != MenuInput::Select) {
    exitIndex_ = step(exitIndex_, EXIT_COUNT, in);
    return MenuResult::None;
  }
  if (exitIndex_ == 0) return MenuResult::ExitSave;
  if (exitIndex_ == 1) return MenuResult::ExitDiscard;
  state_ = State::Main;
  return MenuResult::None;
}

void ConfigMenu::portalDone() {
  if (state_ == State::Portal) {
    wifiModeIndex_ = WIFI_PHONE;  // de vuelta al submenu, en "Desde celular"
    state_ = State::WifiMode;
  }
}

void ConfigMenu::portalSaved(const char* ssid) {
  if (state_ != State::Portal) return;
  snprintf(wifiSsid_, sizeof(wifiSsid_), "%s", ssid != nullptr ? ssid : "");
  state_ = State::WifiJoining;
}

void ConfigMenu::wipeWifiPass() {
  secureWipe(pass_, sizeof(pass_));
  passPos_ = 0;
  passCur_ = 'a';
}

void ConfigMenu::wifiScanDone(const WifiList& list) {
  if (state_ != State::WifiScanning) return;
  nets_ = list;
  netIndex_ = 0;
  if (nets_.count == 0) {
    showMessage("No encontre", "redes Wi-Fi", State::WifiMode);
  } else {
    state_ = State::WifiList;
  }
}

void ConfigMenu::wifiJoinDone(WifiJoinResult result) {
  if (state_ != State::WifiJoining) return;
  switch (result) {
    case WifiJoinResult::Ok:
      wipeWifiPass();
      showMessage("Wi-Fi conectado!", wifiSsid_, State::Main);
      break;
    case WifiJoinResult::WrongPassword:
    case WifiJoinResult::NoNetwork:
    case WifiJoinResult::Failed: {
      const char* row0 = result == WifiJoinResult::WrongPassword ? "Clave incorrecta"
                         : result == WifiJoinResult::NoNetwork   ? "No encuentro"
                                                                 : "No se pudo";
      const char* row1 = result == WifiJoinResult::WrongPassword ? ""
                         : result == WifiJoinResult::NoNetwork   ? "la red"
                                                                 : "conectar";
      if (pass_[0] == '\0') {
        // Sin clave escrita (la red del portal): de vuelta al submenu.
        showMessage(row0, row1, State::WifiMode);
      } else {
        // La clave queda escrita para reintentar o corregirla: escribirla con dos botones lleva
        // minutos y un corte de senal no tiene que tirarla. Vuelve a las opciones de la clave.
        passPos_ = static_cast<uint8_t>(strlen(pass_));
        passOpt_ = PASS_TRY;
        showMessage(row0, row1, State::WifiPassMenu);
      }
      break;
    }
  }
}

void ConfigMenu::wifiAbort() {
  const auto isWifi = [](State s) {
    return s == State::WifiMode || s == State::WifiScanning || s == State::WifiList || s == State::WifiPass ||
           s == State::WifiPassMenu || s == State::WifiJoining;
  };
  wipeWifiPass();
  if (isWifi(state_) || (state_ == State::Message && isWifi(afterMessage_))) state_ = State::Main;
}

MenuResult ConfigMenu::finishPass() {
  const size_t len = strlen(pass_);
  if (len > 0 && len < PASS_MIN) {
    showMessage("Clave muy corta", "(minimo 8)", State::WifiPass);
    return MenuResult::None;
  }
  state_ = State::WifiJoining;
  return MenuResult::ConnectWifi;
}

MenuResult ConfigMenu::onWifi(MenuInput in) {
  const bool sel = in == MenuInput::Select;
  switch (state_) {
    case State::WifiMode:
      if (!sel) {
        wifiModeIndex_ = step(wifiModeIndex_, WIFI_MODE_COUNT, in);
      } else if (wifiModeIndex_ == WIFI_PICK) {
        nets_.clear();
        state_ = State::WifiScanning;
        return MenuResult::StartScan;
      } else if (wifiModeIndex_ == WIFI_PHONE) {
        state_ = State::Portal;
        return MenuResult::StartPortal;
      } else {
        state_ = State::Main;
      }
      break;
    case State::WifiList:
      if (!sel) {
        netIndex_ = step(netIndex_, static_cast<uint8_t>(nets_.count + 1), in);  // + "Volver"
      } else if (netIndex_ >= nets_.count) {
        state_ = State::WifiMode;
      } else {
        snprintf(wifiSsid_, sizeof(wifiSsid_), "%s", nets_.ssid[netIndex_]);
        wipeWifiPass();
        state_ = State::WifiPass;
      }
      break;
    case State::WifiPass:
      if (in == MenuInput::Prev || in == MenuInput::Next) {
        passCur_ = passStep(passCur_, in == MenuInput::Next);
      } else if (in == MenuInput::Finish) {
        passOpt_ = PASS_TRY;  // DIA+HORA 2 s: opciones (la letra elegida no se agrega)
        state_ = State::WifiPassMenu;
      } else if (passPos_ < PASS_MAX) {
        pass_[passPos_++] = passCur_;  // DIA+HORA: la letra queda y se pasa a la siguiente
        pass_[passPos_] = '\0';
      } else {
        showMessage("Clave muy larga", "(maximo 63)", State::WifiPass);
      }
      break;
    case State::WifiPassMenu:
      if (!sel) {
        passOpt_ = step(passOpt_, PASS_OPT_COUNT, in);
        break;
      }
      switch (passOpt_) {
        case PASS_TRY:
          return finishPass();
        case PASS_DELETE:
          if (passPos_ > 0) {
            passPos_ -= 1;
            passCur_ = pass_[passPos_];  // la letra borrada queda elegida, para cambiarla
            pass_[passPos_] = '\0';
          }
          state_ = State::WifiPass;
          break;
        case PASS_CONTINUE:
          state_ = State::WifiPass;
          break;
        default:  // Salir: deja la clave y vuelve a la lista de redes
          wipeWifiPass();
          state_ = nets_.count > 0 ? State::WifiList : State::WifiMode;
          break;
      }
      break;
    default:
      break;
  }
  return MenuResult::None;
}

void ConfigMenu::render(MenuScreen& out) const {
  out = MenuScreen();
  char buf[40];
  char hhmm[8];
  const uint32_t page = uiMs_ / cfg::LABEL_PAGE_MS;  // lista: alarma / nombre cada 2 s
  // Solo titulos: ninguna pantalla dice que tecla usar (la configuracion esta en el manual).
  switch (state_) {
    case State::Main:
      setRow(out.row0, "Configuracion");
      snprintf(buf, sizeof(buf), "> %s", MAIN_ITEMS[mainIndex_]);
      setRow(out.row1, buf);
      break;
    case State::List:
      snprintf(buf, sizeof(buf), "Alarmas (%u)", static_cast<unsigned>(set_.count));
      setRow(out.row0, buf);
      if (listIndex_ < set_.count) {
        const Alarm& a = set_.alarms[listIndex_];
        if (page % 2u == 0) {
          alarmListRow(static_cast<uint8_t>(listIndex_ + 1), a, out.row1, ROW_CAP);
        } else {
          // El nombre de la pastilla (y el color), para encontrar la alarma sin abrirla.
          snprintf(buf, sizeof(buf), "%u %s", static_cast<unsigned>(listIndex_ + 1), a.label);
          setRow(out.row1, buf);
        }
      } else if (listHasNew() && listIndex_ == set_.count) {
        setRow(out.row1, "+ Nueva");
      } else {
        setRow(out.row1, "< Volver");
      }
      break;
    case State::EditHour:
    case State::EditMinute: {
      setRow(out.row0, state_ == State::EditHour ? "Hora de la toma" : "Minutos");
      formatHhMm(edit_.hour, edit_.minute, hhmm, sizeof(hhmm));
      char days[8];
      daysLabel(edit_.days, days, sizeof(days));
      snprintf(buf, sizeof(buf), "%s  %s", hhmm, days);
      setRow(out.row1, buf);
      out.cursorCol = state_ == State::EditHour ? 1 : 4;
      break;
    }
    case State::EditPreset:
      setRow(out.row0, "Dias");
      snprintf(buf, sizeof(buf), "> %s", presetName(PRESETS[presetIndex_]));
      setRow(out.row1, buf);
      break;
    case State::EditCustom: {
      snprintf(buf, sizeof(buf), "%s: %s", dayAbbr(customDay_), hasDay(edit_.days, customDay_) ? "SI" : "NO");
      setRow(out.row0, buf);
      char pattern[8];
      daysPattern(edit_.days, pattern, sizeof(pattern));
      snprintf(buf, sizeof(buf), "Dias %s", pattern);
      setRow(out.row1, buf);
      out.cursorCol = static_cast<int8_t>(5 + customDay_);
      break;
    }
    case State::EditName: {
      setRow(out.row0, "Nombre");
      char row[NAME_MAX + 8];
      size_t n = 0;
      const size_t len = strlen(name_);
      for (size_t i = 0; i < namePos_ && i < len; i += 1) row[n++] = name_[i];
      if (nameCur_ == NAME_END) {
        memcpy(row + n, "<fin", 4);
        n += 4;
      } else {
        row[n++] = nameCur_;
        for (size_t i = namePos_ + 1; i < len; i += 1) row[n++] = name_[i];
      }
      row[n] = '\0';
      setRow(out.row1, row);
      out.cursorCol = static_cast<int8_t>(namePos_);
      break;
    }
    case State::EditColor:
      setRow(out.row0, "Color");
      snprintf(buf, sizeof(buf), "> %s", colorName(color_));
      setRow(out.row1, buf);
      break;
    case State::EditAction: {
      formatHhMm(edit_.hour, edit_.minute, hhmm, sizeof(hhmm));
      snprintf(buf, sizeof(buf), "%s %s", editIsNew_ ? "Nueva" : "Alarma", hhmm);
      setRow(out.row0, buf);
      const EditOption opt = editOption(optionIndex_);
      setRow(out.row1, opt == EditOption::Save ? "> Guardar" : opt == EditOption::Delete ? "> Borrar" : "> Cancelar");
      break;
    }
    case State::TimeHour:
    case State::TimeMinute:
    case State::TimeDay:
    case State::TimeMonth:
    case State::TimeYear: {
      static const int8_t COLS[5] = {1, 4, 7, 10, 15};
      const uint8_t field = static_cast<uint8_t>(static_cast<uint8_t>(state_) - static_cast<uint8_t>(State::TimeHour));
      setRow(out.row0, field < 2 ? "Ajustar la hora" : "Ajustar la fecha");  // el cursor marca el dato
      snprintf(buf, sizeof(buf), "%02u:%02u %02u/%02u/%04ld", static_cast<unsigned>(time_.hour),
               static_cast<unsigned>(time_.minute), static_cast<unsigned>(time_.day),
               static_cast<unsigned>(time_.month), static_cast<long>(time_.year));
      setRow(out.row1, buf);
      out.cursorCol = COLS[field];
      break;
    }
    case State::ConfirmExit:
      setRow(out.row0, "Guardar cambios?");
      snprintf(buf, sizeof(buf), "> %s", EXIT_ITEMS[exitIndex_]);
      setRow(out.row1, buf);
      break;
    case State::Message:
      setRow(out.row0, msg0_);
      setRow(out.row1, msg1_);
      break;
    case State::Portal:
      // Pedido del dueno (28/10): una forma visible de volver. DIA+HORA corta el portal.
      if (page % 2u == 0) {
        snprintf(buf, sizeof(buf), "Red: %s", cfg::AP_NAME);
        setRow(out.row0, buf);
      } else {
        setRow(out.row0, "Conecta el celu");
      }
      setRow(out.row1, "> Volver");
      break;
    case State::WifiMode:
      setRow(out.row0, "Wi-Fi");
      snprintf(buf, sizeof(buf), "> %s", WIFI_MODE_ITEMS[wifiModeIndex_]);
      setRow(out.row1, buf);
      break;
    case State::WifiScanning:
      setRow(out.row0, "Buscando redes");
      setRow(out.row1, "Espera un poco");
      break;
    case State::WifiList:
      snprintf(buf, sizeof(buf), "Redes Wi-Fi (%u)", static_cast<unsigned>(nets_.count));
      setRow(out.row0, buf);
      if (netIndex_ < nets_.count) {
        // Nombres largos: de a 14 letras, cada 2 s (hasta 32: tres tramos).
        const char* name = nets_.ssid[netIndex_];
        const size_t len = strlen(name);
        const uint32_t parts = len > 28 ? 3u : (len > 14 ? 2u : 1u);
        const size_t from = 14u * (page % parts);
        snprintf(buf, sizeof(buf), "%s%.14s", from == 0 ? "> " : "..", name + from);
        setRow(out.row1, buf);
      } else {
        setRow(out.row1, "> Volver");
      }
      break;
    case State::WifiPass: {
      // La unica pantalla con ayuda de teclas (28/10: el dueno no entendio como escribir la clave
      // sin el manual). Rota cada 2 s con el nombre de la red.
      static const char* const HINTS[3] = {"Letra: DIA/HORA", "Elegir: DIA+HORA", "Mas: DIA+HORA 2s"};
      const uint32_t hintPage = page % 4u;
      if (hintPage == 0) {
        snprintf(buf, sizeof(buf), "Clave %.10s", wifiSsid_);
        setRow(out.row0, buf);
      } else {
        setRow(out.row0, HINTS[hintPage - 1]);
      }
      // Ventana de 16: las ultimas 15 letras escritas y la que se esta eligiendo (con el cursor).
      const uint8_t from = passPos_ > 15 ? static_cast<uint8_t>(passPos_ - 15) : 0;
      char row[24];
      size_t n = 0;
      for (uint8_t i = from; i < passPos_; i += 1) row[n++] = pass_[i];
      if (passPos_ < PASS_MAX) row[n++] = passCur_;
      row[n] = '\0';
      setRow(out.row1, row);
      out.cursorCol = static_cast<int8_t>(passPos_ - from);
      break;
    }
    case State::WifiPassMenu:
      if (passPos_ == 0) {
        setRow(out.row0, "Clave vacia");
      } else {
        snprintf(buf, sizeof(buf), "Clave: %u letra%s", static_cast<unsigned>(passPos_), passPos_ == 1 ? "" : "s");
        setRow(out.row0, buf);
      }
      snprintf(buf, sizeof(buf), "> %s", PASS_OPTS[passOpt_]);
      setRow(out.row1, buf);
      break;
    case State::WifiJoining:
      setRow(out.row0, "Conectando...");
      setRow(out.row1, wifiSsid_);
      break;
    case State::Code:
      setRow(out.row0, "Codigo:");
      setRow(out.row1, code_[0] != '\0' ? code_ : "Sin codigo");
      break;
  }
}

}  // namespace core
