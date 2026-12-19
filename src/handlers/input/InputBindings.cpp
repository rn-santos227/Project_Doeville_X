#include "InputBindings.h"

#include <filesystem>
#include <fstream>
#include <iomanip>
#include <sstream>
#include <stdexcept>

#include "KeyActionResolver.h"
#include "KeyCodeResolver.h"
#include "utilities/atomic_file/AtomicFile.h"

namespace Project::Handlers {
  namespace {
    const std::filesystem::path settingsFile("settings/input.bindings");
    constexpr auto header = "DOEVILLE_BINDINGS 1";
  }

  std::optional<GamepadControl> parseGamepadControl(const std::string& name) {
    auto button = SDL_GameControllerGetButtonFromString(name.c_str());
    if (button != SDL_CONTROLLER_BUTTON_INVALID) return GamepadControl{button};
    if (name.size() < 2 || (name.back() != '-' && name.back() != '+')) return std::nullopt;
    auto axis = SDL_GameControllerGetAxisFromString(name.substr(0, name.size() - 1).c_str());
    if (axis == SDL_CONTROLLER_AXIS_INVALID) return std::nullopt;
    const int direction = name.back() == '-' ? -1 : 1;
    if (direction < 0 && (axis == SDL_CONTROLLER_AXIS_TRIGGERLEFT || axis == SDL_CONTROLLER_AXIS_TRIGGERRIGHT))
      return std::nullopt;
    return GamepadControl{SDL_CONTROLLER_BUTTON_INVALID, axis, direction};
  }

  std::string gamepadControlName(const GamepadControl& control) {
    if (control.button != SDL_CONTROLLER_BUTTON_INVALID)
      return SDL_GameControllerGetStringForButton(control.button);
    return std::string(SDL_GameControllerGetStringForAxis(control.axis)) + (control.direction < 0 ? "-" : "+");
  }

  InputBindings loadInputBindings() {
    if (!std::filesystem::exists(settingsFile)) return {};
    if (!std::filesystem::is_regular_file(settingsFile) || std::filesystem::file_size(settingsFile) > 65536)
      throw std::runtime_error("Invalid input settings file");
    std::ifstream file(settingsFile);
    std::string line;
    if (!std::getline(file, line) || line != header)
      throw std::runtime_error("Unsupported input settings format");
    InputBindings overrides;
    while (std::getline(file, line)) {
      std::istringstream row(line);
      std::string name, device, control, extra;
      if (!(row >> name >> device >> std::quoted(control)) || row >> extra)
        throw std::runtime_error("Malformed input binding: " + line);
      const auto action = KeyActionResolver::resolve(name);
      if (action == KeyAction::NONE) throw std::runtime_error("Unknown input action: " + name);
      auto& binding = overrides[action];
      if (device == "keyboard") {
        const auto key = KeyCodeResolver::resolve(control);
        if (key == SDL_SCANCODE_UNKNOWN || key == SDL_SCANCODE_ESCAPE || binding.keyboard)
          throw std::runtime_error("Invalid keyboard override for " + name);
        binding.keyboard = key;
      } else if (device == "gamepad") {
        const auto pad = parseGamepadControl(control);
        if (!pad || pad->button == SDL_CONTROLLER_BUTTON_B || binding.gamepad)
          throw std::runtime_error("Invalid gamepad override for " + name);
        binding.gamepad = pad;
      } else {
        throw std::runtime_error("Unknown input device: " + device);
      }
    }
    if (file.bad() || !file.eof()) throw std::runtime_error("Could not read input settings");
    return overrides;
  }

  void saveInputBindings(const InputBindings& overrides) {
    Utilities::AtomicFile transaction(settingsFile);
    std::ofstream file(transaction.temporaryPath(), std::ios::binary);
    file << header << '\n';
    for (const auto& [action, binding] : overrides) {
      const auto name = KeyActionResolver::name(action);
      if (binding.keyboard)
        file << name << " keyboard " << std::quoted(SDL_GetScancodeName(*binding.keyboard)) << '\n';
      if (binding.gamepad)
        file << name << " gamepad " << std::quoted(gamepadControlName(*binding.gamepad)) << '\n';
    }
    file.close();
    if (!file) throw std::runtime_error("Could not write input settings");
    transaction.commit();
  }
}
