#include "LuaAnimationBindings.h"

#include <lua.hpp>

#include "states/GameState.h"

namespace Project::Bindings::LuaBindings {
  namespace {
    Handlers::AnimationHandler* controller(lua_State* lua) {
      std::size_t size = 0;
      const auto* id = luaL_checklstring(lua, 1, &size);
      auto& state = *static_cast<States::GameState*>(lua_touserdata(lua, lua_upvalueindex(1)));
      const auto entity = state.findEntity(std::string(id, size));
      const auto graphics = entity ? entity->getGraphicsComponent() : nullptr;
      return graphics ? graphics->getAnimationHandler() : nullptr;
    }

    int trigger(lua_State* lua) {
      std::size_t size = 0;
      const auto* signal = luaL_checklstring(lua, 2, &size);
      auto* handler = controller(lua);
      lua_pushboolean(lua, handler && handler->trigger(std::string(signal, size)));
      return 1;
    }

    int currentState(lua_State* lua) {
      const auto* handler = controller(lua);
      if (!handler || handler->getState().empty()) {
        lua_pushnil(lua);
        return 1;
      }
      const auto& name = handler->getState();
      lua_pushlstring(lua, name.data(), name.size());
      lua_pushinteger(lua, static_cast<lua_Integer>(handler->getFrameNumber()));
      return 2;
    }

    int pollEvent(lua_State* lua) {
      auto* handler = controller(lua);
      const auto event = handler ? handler->pollEvent() : std::nullopt;
      if (!event) {
        lua_pushnil(lua);
        return 1;
      }
      lua_createtable(lua, 0, 4);
      lua_pushlstring(lua, event->name.data(), event->name.size());
      lua_setfield(lua, -2, "name");
      lua_pushlstring(lua, event->state.data(), event->state.size());
      lua_setfield(lua, -2, "state");
      lua_pushlstring(lua, event->clip.data(), event->clip.size());
      lua_setfield(lua, -2, "clip");
      lua_pushinteger(lua, static_cast<lua_Integer>(event->frame));
      lua_setfield(lua, -2, "frame");
      return 1;
    }
  }

  void registerAnimation(lua_State* lua, States::GameState& state) {
    const luaL_Reg commands[] = {
      {"trigger", trigger}, {"state", currentState}, {"pollEvent", pollEvent}, {nullptr, nullptr}
    };
    lua_newtable(lua);
    lua_pushlightuserdata(lua, &state);
    luaL_setfuncs(lua, commands, 1);
    lua_setglobal(lua, "animation");
  }
}
