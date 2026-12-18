#include "LuaInputBindings.h"

#include <lua.hpp>
#include <string_view>

#include "handlers/input/KeyActionResolver.h"
#include "handlers/input/KeyHandler.h"

namespace Project::Bindings::LuaBindings {
  namespace {
    Handlers::KeyHandler& handler(lua_State* lua) {
      return *static_cast<Handlers::KeyHandler*>(lua_touserdata(lua, lua_upvalueindex(1)));
    }

    Handlers::KeyAction action(lua_State* lua) {
      return Handlers::KeyActionResolver::resolve(luaL_checkstring(lua, 1));
    }

    int isPressed(lua_State* lua) {
      lua_pushboolean(lua, handler(lua).isActionTriggered(action(lua)));
      return 1;
    }

    int getBinding(lua_State* lua) {
      const auto binding = handler(lua).binding(action(lua));
      if (binding.keyboard) lua_pushstring(lua, SDL_GetScancodeName(*binding.keyboard));
      else lua_pushnil(lua);
      if (binding.gamepad) lua_pushstring(lua, Handlers::gamepadControlName(*binding.gamepad).c_str());
      else lua_pushnil(lua);
      return 2;
    }

    int beginRebind(lua_State* lua) {
      const auto selected = action(lua);
      const std::string_view device = luaL_checkstring(lua, 2);
      if (device != "keyboard" && device != "gamepad") return luaL_argerror(lua, 2, "expected keyboard or gamepad");
      const auto kind = device == "keyboard" ? Handlers::InputDevice::Keyboard : Handlers::InputDevice::Gamepad;
      lua_pushboolean(lua, handler(lua).beginRebind(selected, kind));
      return 1;
    }

    int rebindResult(lua_State* lua) {
      const auto result = handler(lua).takeRebindResult();
      if (!result) {
        lua_pushnil(lua);
        return 1;
      }
      lua_pushstring(lua, result->status);
      if (result->message.empty()) return 1;
      lua_pushstring(lua, result->message.c_str());
      return 2;
    }
  }

  void registerInput(lua_State* lua, Handlers::KeyHandler& input) {
    if (!lua) return;
    const luaL_Reg commands[] = {
      {"isPressed", isPressed}, {"binding", getBinding}, {"beginRebind", beginRebind},
      {"rebindResult", rebindResult}, {nullptr, nullptr}
    };
    lua_newtable(lua);
    lua_pushlightuserdata(lua, &input);
    luaL_setfuncs(lua, commands, 1);
    lua_setglobal(lua, "input");
  }
}
