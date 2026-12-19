#ifndef INPUT_BINDINGS_H
#define INPUT_BINDINGS_H

#include <map>
#include <optional>
#include <string>

#include <SDL.h>
#include "KeyAction.h"

namespace Project::Handlers {
  enum class InputDevice { Keyboard, Gamepad };

  struct GamepadControl {
    SDL_GameControllerButton button = SDL_CONTROLLER_BUTTON_INVALID;
    SDL_GameControllerAxis axis = SDL_CONTROLLER_AXIS_INVALID;
    int direction = 0;

    bool operator==(const GamepadControl& other) const {
      return button == other.button && axis == other.axis && direction == other.direction;
    }
  };

  struct ActionBinding {
    std::optional<SDL_Scancode> keyboard;
    std::optional<GamepadControl> gamepad;
  };

  using InputBindings = std::map<KeyAction, ActionBinding>;

  std::optional<GamepadControl> parseGamepadControl(const std::string& name);
  std::string gamepadControlName(const GamepadControl& control);
  InputBindings loadInputBindings();
  void saveInputBindings(const InputBindings& overrides);
}

#endif
