#include "SoundEffectComponent.h"

#include "utilities/lua_state_wrapper/LuaStateWrapper.h"

#include <cmath>
#include <stdexcept>
#include <utility>

namespace Project::Components {
  namespace {
    Project::Music::SoundEffect readEffect(lua_State* state) {
      if (!lua_istable(state, -1)) throw std::invalid_argument("expected a table with a score");
      lua_getfield(state, -1, "volume");
      const bool hasVolume = !lua_isnil(state, -1);
      const auto volume = hasVolume ? lua_tonumber(state, -1) : 1.0;
      const bool volumeIsValid = !hasVolume || lua_type(state, -1) == LUA_TNUMBER;
      lua_pop(state, 1);
      if (!volumeIsValid || !std::isfinite(volume) || volume < 0.0 || volume > 1.0) {
        throw std::invalid_argument("volume must be a number between 0 and 1");
      }

      lua_getfield(state, -1, "score");
      std::size_t length = 0;
      const char* text = lua_type(state, -1) == LUA_TSTRING ? lua_tolstring(state, -1, &length) : nullptr;
      if (!text) throw std::invalid_argument("expected a text score");
      auto score = Project::Music::parseScore(std::string_view(text, length));
      if (score.barEnds.back() > Project::Music::MaxEffectFrames) {
        throw std::invalid_argument("the score exceeds five seconds");
      }
      return {std::move(score), static_cast<float>(volume)};
    }
  }

  void SoundEffectComponent::build(Project::Utilities::LuaStateWrapper& lua, const std::string& tableName) {
    auto* state = lua.get();
    const int initialTop = lua_gettop(state);
    effects.clear();
    lua_getglobal(state, tableName.c_str());
    if (!lua_istable(state, -1) || lua_getfield(state, -1, "effects") != LUA_TTABLE) {
      lua_settop(state, initialTop);
      logsManager.logError(tableName + " requires an effects table");
      return;
    }

    const int effectsTable = lua_gettop(state);
    lua_pushnil(state);
    while (lua_next(state, effectsTable) != 0) {
      if (lua_type(state, -2) == LUA_TSTRING) {
        std::size_t length = 0;
        const char* key = lua_tolstring(state, -2, &length);
        const std::string name(key, length);
        try {
          effects.emplace(name, readEffect(state));
        } catch (const std::invalid_argument& error) {
          logsManager.logError(tableName + " effect '" + name + "': " + error.what());
        }
      }
      lua_settop(state, effectsTable + 1); // Leave the key for lua_next.
    }
    lua_settop(state, initialTop);
  }

  const Project::Music::SoundEffect* SoundEffectComponent::findEffect(const std::string& name) const {
    if (!isActive()) return nullptr;
    const auto it = effects.find(name);
    return it == effects.end() ? nullptr : &it->second;
  }
}
