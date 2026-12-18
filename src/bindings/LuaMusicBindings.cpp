#include "LuaMusicBindings.h"

#include "platform/sdl/MusicOutput.h"
#include "services/music/MusicComposer.h"

#include <lua.hpp>
#include <exception>
#include <limits>
#include <string_view>

namespace Project::Bindings::LuaBindings {
  namespace {
    Project::Music::MusicOutput& musicOutput(lua_State* state) {
      return *static_cast<Project::Music::MusicOutput*>(lua_touserdata(state, lua_upvalueindex(1)));
    }

    int failure(lua_State* state, const char* message) {
      lua_pushnil(state);
      lua_pushstring(state, message);
      return 2;
    }

    int schedule(lua_State* state, bool atNextBar) {
      luaL_checktype(state, 1, LUA_TSTRING);
      if (!lua_isnoneornil(state, 2)) luaL_checktype(state, 2, LUA_TBOOLEAN);
      std::size_t length = 0;
      const char* text = lua_tolstring(state, 1, &length);
      const std::string_view score(text, length);
      const bool loop = lua_toboolean(state, 2) != 0;
      try {
        if (atNextBar) musicOutput(state).queue(score, loop);
        else musicOutput(state).play(score, loop);
      } catch (const std::exception& error) {
        return failure(state, error.what());
      }
      lua_pushboolean(state, true);
      return 1;
    }

    int compose(lua_State* state) {
      luaL_checktype(state, 1, LUA_TTABLE);
      Project::Music::ComposerSettings settings;
      lua_getfield(state, 1, "scale");
      std::size_t scaleLength = 0;
      const char* scale = luaL_optlstring(state, -1, settings.scale.data(), &scaleLength);
      settings.scale = std::string_view(scale, scaleLength);

      lua_getfield(state, 1, "style");
      std::size_t styleLength = 0;
      const char* styleText = luaL_optlstring(state, -1, "calm", &styleLength);
      const std::string_view style(styleText, styleLength);
      if (style == "action") settings.arrangement = Project::Music::Arrangement::Action;
      else if (style != "calm") return failure(state, "Composer style must be calm or action");

      lua_getfield(state, 1, "seed");
      const auto seed = luaL_optinteger(state, -1, settings.seed);
      if (seed < 0 || static_cast<std::uint64_t>(seed) > std::numeric_limits<std::uint32_t>::max()) {
        return failure(state, "Composer seed must be between 0 and 4294967295");
      }
      settings.seed = static_cast<std::uint32_t>(seed);

      lua_getfield(state, 1, "tempo");
      const auto tempo = luaL_optinteger(state, -1, settings.tempo);
      if (tempo < 20 || tempo > 400) return failure(state, "Composer tempo must be between 20 and 400 BPM");
      settings.tempo = static_cast<int>(tempo);

      try {
        musicOutput(state).queue(Project::Music::composeScore(settings), true);
      } catch (const std::exception& error) {
        return failure(state, error.what());
      }
      lua_pushboolean(state, true);
      return 1;
    }
  }

  void registerMusic(lua_State* state, Project::Music::MusicOutput& output) {
    if (!state) return;
    const luaL_Reg commands[] = {
      {"play", [](lua_State* lua) { return schedule(lua, false); }},
      {"queue", [](lua_State* lua) { return schedule(lua, true); }},
      {"compose", compose},
      {"stop", [](lua_State* lua) { musicOutput(lua).stop(); return 0; }},
      {nullptr, nullptr}
    };
    lua_newtable(state);
    lua_pushlightuserdata(state, &output);
    luaL_setfuncs(state, commands, 1);
    lua_setglobal(state, "music");
  }
}
