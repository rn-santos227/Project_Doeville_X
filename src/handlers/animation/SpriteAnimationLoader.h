#pragma once

#include <memory>

struct lua_State;
struct SDL_Renderer;
namespace Project::Assets { class TextureAsset; }
namespace Project::Utilities { class LogsManager; }

namespace Project::Handlers {
  class AnimationHandler;
  class ResourcesHandler;
  std::unique_ptr<AnimationHandler> loadSpriteAnimation(lua_State* lua, int index, const Assets::TextureAsset& sheet,
    SDL_Renderer* renderer, Utilities::LogsManager& logs, ResourcesHandler& resources);
}
