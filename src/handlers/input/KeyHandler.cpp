#include "KeyHandler.h"

#include <algorithm>
#include <iostream>
#include <utility>

#include "KeyActionResolver.h"
#include "KeyCodeResolver.h"
#include "libraries/constants/Constants.h"
#include "states/GameStateManager.h"
namespace Project::Handlers {
  using Project::Utilities::LogsManager;
  using Project::Platform::Platform;

  KeyHandler::KeyHandler(LogsManager& logsManager, Platform& platform, Project::States::GameStateManager* gameStateManager)
    : logsManager(logsManager), platform(platform), gameStateManager(gameStateManager) {
    bindFunctionKeys();
  }

  KeyHandler::~KeyHandler() {
    pads.clear();
    if (controllersInitialized) SDL_QuitSubSystem(SDL_INIT_GAMECONTROLLER);
  }

  void KeyHandler::initialize() {
    try {
      overrides = loadInputBindings();
    } catch (const std::exception& error) {
      logsManager.logWarning("Using default input bindings: " + std::string(error.what()));
    }
    if (SDL_InitSubSystem(SDL_INIT_GAMECONTROLLER) != 0) {
      logsManager.logWarning("Gamepad initialization failed: " + std::string(SDL_GetError()));
      return;
    }
    controllersInitialized = true;
    for (int index = 0, count = SDL_NumJoysticks(); index < count; ++index) openController(index);
  }

  void KeyHandler::bindFunctionKeys() {
    functionKeyActions[Project::Libraries::Constants::KEY_FUNC_HELP] = [this]() { helpToggle(); };
    functionKeyActions[Project::Libraries::Constants::KEY_FUNC_DEBUG] = [this]() { debugToggle(); };
    functionKeyActions[Project::Libraries::Constants::KEY_FUNC_FREEZE] = [this]() { freezeGame(); };
    functionKeyActions[Project::Libraries::Constants::KEY_FUNC_RESTART] = [this]() { restartGame(); };
    functionKeyActions[Project::Libraries::Constants::KEY_FUNC_EXIT] = [this]() { immediateExit(); };
  }

  void KeyHandler::handleInput(SDL_Event& event) {
    switch (event.type) {
      case SDL_KEYDOWN:
      case SDL_KEYUP: handleKeyboard(event.key); break;
      case SDL_CONTROLLERDEVICEADDED: openController(event.cdevice.which); break;
      case SDL_CONTROLLERDEVICEREMOVED: pads.erase(event.cdevice.which); break;
      case SDL_CONTROLLERDEVICEREMAPPED: {
        auto pad = pads.find(event.cdevice.which);
        if (pad != pads.end()) pad->second.input = {};
        break;
      }
      case SDL_CONTROLLERBUTTONDOWN:
      case SDL_CONTROLLERBUTTONUP: handleButton(event.cbutton); break;
      case SDL_CONTROLLERAXISMOTION: handleAxis(event.caxis); break;
      case SDL_WINDOWEVENT:
        if (event.window.event == SDL_WINDOWEVENT_FOCUS_LOST) {
          keys.reset();
          suppressedKeys.reset();
          for (auto& [id, pad] : pads) pad.input = {};
        }
        break;
      default: break;
    }
  }

  void KeyHandler::openController(int index) {
    if (!controllersInitialized || !SDL_IsGameController(index)) return;
    const auto id = SDL_JoystickGetDeviceInstanceID(index);
    if (id < 0 || pads.count(id)) return;
    Controller controller(SDL_GameControllerOpen(index), SDL_GameControllerClose);
    if (!controller) {
      logsManager.logWarning("Could not open gamepad: " + std::string(SDL_GetError()));
      return;
    }
    pads.emplace(id, Pad{std::move(controller), {}});
  }

  void KeyHandler::handleKeyboard(const SDL_KeyboardEvent& event) {
    const auto key = event.keysym.scancode;
    if (key <= SDL_SCANCODE_UNKNOWN || key >= SDL_NUM_SCANCODES) return;
    if (event.type == SDL_KEYUP) {
      keys.reset(key);
      suppressedKeys.reset(key);
      return;
    }
    keys.set(key);
    if (event.repeat || suppressedKeys[key]) return;
    if (pending) {
      if (key == SDL_SCANCODE_ESCAPE) {
        suppressedKeys.set(key);
        cancelRebind();
      } else if (pending->device == InputDevice::Keyboard) {
        suppressedKeys.set(key);
        if (KeyCodeResolver::resolve(SDL_GetScancodeName(key)) != key) {
          pending.reset();
          rebindResult = RebindResult{"error", "That key cannot be assigned"};
        } else {
          finishRebind(ActionBinding{key, std::nullopt});
        }
      }
      return;
    }
    const auto handler = functionKeyActions.find(key);
    if (handler != functionKeyActions.end()) handler->second();
  }

  void KeyHandler::handleButton(const SDL_ControllerButtonEvent& event) {
    const auto pad = pads.find(event.which);
    if (pad == pads.end() || event.button >= SDL_CONTROLLER_BUTTON_MAX) return;
    auto& input = pad->second.input;
    const auto button = static_cast<SDL_GameControllerButton>(event.button);
    const bool down = event.type == SDL_CONTROLLERBUTTONDOWN;
    const bool newPress = down && !input.buttons[button];
    input.buttons.set(button, down);
    if (!down) input.suppressedButtons.reset(button);
    if (!newPress || !pending) return;
    if (button == SDL_CONTROLLER_BUTTON_B) {
      input.suppressedButtons.set(button);
      cancelRebind();
    } else if (pending->device == InputDevice::Gamepad) {
      input.suppressedButtons.set(button);
      finishRebind(ActionBinding{std::nullopt, GamepadControl{button}});
    }
  }

  void KeyHandler::handleAxis(const SDL_ControllerAxisEvent& event) {
    const auto pad = pads.find(event.which);
    if (pad == pads.end() || event.axis >= SDL_CONTROLLER_AXIS_MAX) return;
    auto& input = pad->second.input;
    auto& direction = input.axes[event.axis];
    const int previous = direction;
    constexpr int pressThreshold = 16000;
    constexpr int releaseThreshold = 12000;
    if (event.value >= (previous == 1 ? releaseThreshold : pressThreshold)) direction = 1;
    else if (event.value <= -(previous == -1 ? releaseThreshold : pressThreshold) &&
             event.axis != SDL_CONTROLLER_AXIS_TRIGGERLEFT && event.axis != SDL_CONTROLLER_AXIS_TRIGGERRIGHT) direction = -1;
    else direction = 0;
    if (direction == 0) input.suppressedAxes.reset(event.axis);
    if (direction == 0 || direction == previous || input.suppressedAxes[event.axis] ||
        !pending || pending->device != InputDevice::Gamepad) return;
    input.suppressedAxes.set(event.axis);
    finishRebind(ActionBinding{std::nullopt, GamepadControl{SDL_CONTROLLER_BUTTON_INVALID,
      static_cast<SDL_GameControllerAxis>(event.axis), direction}});
  }

  bool KeyHandler::isKeyPressed(SDL_Scancode key) const {
    return key > SDL_SCANCODE_UNKNOWN && key < SDL_NUM_SCANCODES && keys[key] && !suppressedKeys[key];
  }

  bool KeyHandler::isActionTriggered(KeyAction action) const {
    const auto current = binding(action);
    if (current.keyboard && isKeyPressed(*current.keyboard)) return true;
    if (!current.gamepad) return false;
    const auto control = *current.gamepad;
    return std::any_of(pads.begin(), pads.end(), [&](const auto& entry) {
      const auto& input = entry.second.input;
      if (control.button != SDL_CONTROLLER_BUTTON_INVALID)
        return input.buttons[control.button] && !input.suppressedButtons[control.button];
      return input.axes[control.axis] == control.direction && !input.suppressedAxes[control.axis];
    });
  }

  void KeyHandler::setKeyBinding(KeyAction action, SDL_Scancode key) {
    defaults[action].keyboard = key;
  }

  void KeyHandler::setGamepadBinding(KeyAction action, GamepadControl control) {
    defaults[action].gamepad = control;
  }

  ActionBinding KeyHandler::binding(KeyAction action) const {
    ActionBinding result;
    if (const auto base = defaults.find(action); base != defaults.end()) result = base->second;
    if (const auto custom = overrides.find(action); custom != overrides.end()) {
      if (custom->second.keyboard) result.keyboard = custom->second.keyboard;
      if (custom->second.gamepad) result.gamepad = custom->second.gamepad;
    }
    return result;
  }

  bool KeyHandler::beginRebind(KeyAction action, InputDevice device) {
    if (pending || KeyActionResolver::name(action).empty()) return false;
    pending = PendingRebind{action, device};
    rebindResult.reset();
    return true;
  }

  std::optional<KeyHandler::RebindResult> KeyHandler::takeRebindResult() {
    return std::exchange(rebindResult, std::nullopt);
  }

  void KeyHandler::finishRebind(const ActionBinding& replacement) {
    const auto action = pending->action;
    pending.reset();
    for (int index = static_cast<int>(KeyAction::NONE) + 1;
         index <= static_cast<int>(KeyAction::IMMEDIATE_EXIT); ++index) {
      const auto other = static_cast<KeyAction>(index);
      if (other == action) continue;
      const auto existing = binding(other);
      if ((replacement.keyboard && replacement.keyboard == existing.keyboard) ||
          (replacement.gamepad && replacement.gamepad == existing.gamepad)) {
        const auto name = KeyActionResolver::name(other);
        rebindResult = RebindResult{"error", name.empty() ? "Input in use" : "Input in use: " + std::string(name)};
        return;
      }
    }
    try {
      auto updated = overrides;
      auto& entry = updated[action];
      if (replacement.keyboard) entry.keyboard = replacement.keyboard;
      if (replacement.gamepad) entry.gamepad = replacement.gamepad;
      saveInputBindings(updated);
      overrides = std::move(updated);
      rebindResult = RebindResult{"saved", {}};
    } catch (const std::exception& error) {
      logsManager.logWarning("Could not save input binding: " + std::string(error.what()));
      rebindResult = RebindResult{"error", "Could not save bindings"};
    }
  }

  void KeyHandler::cancelRebind() {
    pending.reset();
    rebindResult = RebindResult{"cancelled", {}};
  }

  void KeyHandler::helpToggle() {
    std::cout << "Help toggled." << std::endl;
  }

  void KeyHandler::debugToggle() {
    isDebugMode = !isDebugMode;
    logsManager.logMessage(isDebugMode ? "Debug Mode On." : "Debug Mode Off.");
  }

  void KeyHandler::freezeGame() {
    isFrozen = !isFrozen;
    logsManager.logMessage(isFrozen ? "Game Paused." : "Game Resumed.");
  }

  void KeyHandler::restartGame() {
    logsManager.logMessage("Game restarted.");
    if (gameStateManager) {
      gameStateManager->reset();
    } else {
      logsManager.logWarning("GameStateManager not available for restart.");
    }
  }

  void KeyHandler::immediateExit() {
    if (!isDebugMode) {
      logsManager.logWarning("Immediate exit is only available in debug mode.");
      return;
    }

    if (isFrozen) {
      freezeGame();
    }

    logsManager.logMessage("Exiting immediately.");
    logsManager.flushLogs();
    platform.requestExit();
  }
}
