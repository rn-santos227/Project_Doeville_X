#include "LuaMusicBindings.h"

#include "platform/sdl/MusicOutput.h"

#include <lua.hpp>
#include <exception>
#include <string_view>

namespace Project::Bindings::LuaBindings {
  namespace {
    Project::Music::MusicOutput& musicOutput(lua_State* state) {
      return *static_cast<Project::Music::MusicOutput*>(lua_touserdata(state, lua_upvalueindex(1)));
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
        lua_pushnil(state);
        lua_pushstring(state, error.what());
        return 2;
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
      {"stop", [](lua_State* lua) { musicOutput(lua).stop(); return 0; }},
      {nullptr, nullptr}
    };
    lua_newtable(state);
    lua_pushlightuserdata(state, &output);
    luaL_setfuncs(state, commands, 1);
    lua_setglobal(state, "music");
  }
}
