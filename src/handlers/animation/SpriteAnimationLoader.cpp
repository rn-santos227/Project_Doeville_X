#include "SpriteAnimationLoader.h"

#include <limits>
#include <stdexcept>
#include <lua.hpp>

#include "AnimationHandler.h"
#include "assets/texture_asset/TextureAsset.h"

namespace Project::Handlers {
  namespace {
    void field(lua_State* lua, int index, const char* name) {
      index = lua_absindex(lua, index);
      lua_pushstring(lua, name);
      lua_rawget(lua, index);
    }

    int table(lua_State* lua, int index, const char* name) {
      field(lua, index, name);
      if (!lua_istable(lua, -1)) throw std::runtime_error(std::string(name) + " must be a table");
      return lua_gettop(lua);
    }

    std::string string(lua_State* lua, int index, const char* description) {
      if (lua_type(lua, index) != LUA_TSTRING || lua_rawlen(lua, index) == 0) {
        throw std::runtime_error(std::string(description) + " must be a nonempty string");
      }
      std::size_t size = 0;
      const auto* value = lua_tolstring(lua, index, &size);
      return {value, size};
    }

    std::string stringField(lua_State* lua, int index, const char* name, bool optional = false) {
      field(lua, index, name);
      auto result = optional && lua_isnil(lua, -1) ? std::string{} : string(lua, -1, name);
      lua_pop(lua, 1);
      return result;
    }

    lua_Integer integer(lua_State* lua, int index, const char* name, lua_Integer min, lua_Integer max) {
      field(lua, index, name);
      const auto value = lua_tointeger(lua, -1);
      if (!lua_isinteger(lua, -1) || value < min || value > max) {
        throw std::runtime_error(std::string(name) + " is outside the allowed integer range");
      }
      lua_pop(lua, 1);
      return value;
    }

    void readClip(lua_State* lua, int index, const Assets::TextureAsset& sheet, Animation& clip) {
      field(lua, index, "loop");
      if (!lua_isnil(lua, -1) && !lua_isboolean(lua, -1)) throw std::runtime_error("loop must be a boolean");
      const bool loop = lua_isnil(lua, -1) || lua_toboolean(lua, -1);
      lua_pop(lua, 1);
      clip.setPlaybackMode(loop ? PlaybackMode::LOOP : PlaybackMode::ONCE);

      const int frames = table(lua, index, "frames");
      const auto count = lua_rawlen(lua, frames);
      if (count == 0 || count > 4096) throw std::runtime_error("frames must contain between 1 and 4096 entries");
      const auto region = sheet.getSourceRect();
      for (std::size_t i = 1; i <= count; ++i) {
        lua_rawgeti(lua, frames, i);
        if (!lua_istable(lua, -1)) throw std::runtime_error("each frame must be a table");
        const int frame = lua_gettop(lua);
        const int x = static_cast<int>(integer(lua, frame, "x", 0, region.w - 1));
        const int y = static_cast<int>(integer(lua, frame, "y", 0, region.h - 1));
        const int width = static_cast<int>(integer(lua, frame, "w", 1, region.w - x));
        const int height = static_cast<int>(integer(lua, frame, "h", 1, region.h - y));
        const auto ms = static_cast<Uint32>(integer(lua, frame, "duration_ms", 1, std::numeric_limits<Uint32>::max()));
        const SDL_Rect source{region.x + x, region.y + y, width, height};
        clip.addFrame(sheet.getTexture(), source, ms, stringField(lua, frame, "event", true));
        lua_pop(lua, 1);
      }
      lua_pop(lua, 1);
    }

    AnimationState readState(lua_State* lua, int index) {
      AnimationState state;
      state.clip = stringField(lua, index, "clip");
      state.next = stringField(lua, index, "next", true);
      field(lua, index, "on");
      if (!lua_isnil(lua, -1)) {
        if (!lua_istable(lua, -1)) throw std::runtime_error("on must be a table of signal-to-state transitions");
        lua_pushnil(lua);
        while (lua_next(lua, -2)) {
          state.transitions.emplace(string(lua, -2, "signal"), string(lua, -1, "target state"));
          lua_pop(lua, 1);
        }
      }
      lua_pop(lua, 1);
      return state;
    }
  }

  std::unique_ptr<AnimationHandler> loadSpriteAnimation(lua_State* lua, int index, const Assets::TextureAsset& sheet,
      SDL_Renderer* renderer, Utilities::LogsManager& logs, ResourcesHandler& resources) {
    if (!lua_istable(lua, index)) throw std::runtime_error("animation must be a table");
    if (!sheet.getTexture() || sheet.getSourceRect().w <= 0 || sheet.getSourceRect().h <= 0) {
      throw std::runtime_error("sprite sheet has no usable texture region");
    }
    index = lua_absindex(lua, index);
    const auto initial = stringField(lua, index, "initial");
    auto handler = std::make_unique<AnimationHandler>(renderer, logs);
    const int clips = table(lua, index, "clips");
    lua_pushnil(lua);
    while (lua_next(lua, clips)) {
      const auto name = string(lua, -2, "clip name");
      if (!lua_istable(lua, -1)) throw std::runtime_error("clip '" + name + "' must be a table");
      Animation clip(renderer, logs, resources);
      readClip(lua, lua_gettop(lua), sheet, clip);
      handler->addAnimation(name, std::move(clip));
      lua_pop(lua, 1);
    }
    lua_pop(lua, 1);

    std::unordered_map<std::string, AnimationState> states;
    const int definitions = table(lua, index, "states");
    lua_pushnil(lua);
    while (lua_next(lua, definitions)) {
      const auto name = string(lua, -2, "state name");
      if (!lua_istable(lua, -1)) throw std::runtime_error("state '" + name + "' must be a table");
      states.emplace(name, readState(lua, lua_gettop(lua)));
      lua_pop(lua, 1);
    }
    lua_pop(lua, 1);
    handler->setStates(std::move(states), initial);
    return handler;
  }
}
