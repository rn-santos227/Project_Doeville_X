#ifndef INPUT_HANDLER_H
#define INPUT_HANDLER_H

#include "InputBindings.h"

#include <array>
#include <bitset>
#include <functional>
#include <memory>
#include <unordered_map>

#include "platform/Platform.h"
#include "utilities/logs_manager/LogsManager.h"

namespace Project::States { class GameStateManager; }
namespace Project::Handlers {
  class KeyHandler {
  public:
    KeyHandler(Project::Utilities::LogsManager& logsManager, Project::Platform::Platform& platform, Project::States::GameStateManager* gameStateManager = nullptr);
    ~KeyHandler();

    void initialize();
    void handleInput(SDL_Event& event);
    void setKeyBinding(KeyAction action, SDL_Scancode key);
    void setGamepadBinding(KeyAction action, GamepadControl control);
    ActionBinding binding(KeyAction action) const;
    bool beginRebind(KeyAction action, InputDevice device);

    struct RebindResult {
      const char* status;
      std::string message;
    };
    std::optional<RebindResult> takeRebindResult();

    void setGameStateManager(Project::States::GameStateManager* _manager) { gameStateManager = _manager; }
    
    bool isKeyPressed(SDL_Scancode key) const;
    bool isActionTriggered(KeyAction action) const;
    bool isGameFrozen() const { return isFrozen; }
    bool isGameDebugMode() const { return isDebugMode; }

  private:
    InputBindings defaults;
    InputBindings overrides;
    std::unordered_map<int, std::function<void()>> functionKeyActions;
    std::bitset<SDL_NUM_SCANCODES> keys;
    std::bitset<SDL_NUM_SCANCODES> suppressedKeys;

    using Controller = std::unique_ptr<SDL_GameController, decltype(&SDL_GameControllerClose)>;
    struct PadInput {
      std::bitset<SDL_CONTROLLER_BUTTON_MAX> buttons;
      std::bitset<SDL_CONTROLLER_BUTTON_MAX> suppressedButtons;
      std::array<int, SDL_CONTROLLER_AXIS_MAX> axes{};
      std::bitset<SDL_CONTROLLER_AXIS_MAX> suppressedAxes;
    };
    struct Pad {
      Controller controller{nullptr, SDL_GameControllerClose};
      PadInput input;
    };
    std::unordered_map<SDL_JoystickID, Pad> pads;
    bool controllersInitialized = false;

    struct PendingRebind {
      KeyAction action;
      InputDevice device;
    };
    std::optional<PendingRebind> pending;
    std::optional<RebindResult> rebindResult;

    Project::Platform::Platform& platform;
    Project::Utilities::LogsManager& logsManager;
    Project::States::GameStateManager* gameStateManager;

    bool isFrozen = false;
    bool isDebugMode = false;

    void openController(int deviceIndex);
    void handleKeyboard(const SDL_KeyboardEvent& event);
    void handleButton(const SDL_ControllerButtonEvent& event);
    void handleAxis(const SDL_ControllerAxisEvent& event);
    void finishRebind(const ActionBinding& replacement);
    void cancelRebind();

    void bindFunctionKeys();

    void helpToggle();
    void debugToggle();
    void freezeGame();
    void restartGame();
    void immediateExit();
  };
}

#endif
