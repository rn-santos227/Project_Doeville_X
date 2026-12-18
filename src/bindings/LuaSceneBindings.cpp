#include "LuaSceneBindings.h"

#include <exception>
#include <lua.hpp>

#include "services/scene/SceneSnapshot.h"

namespace Project::Bindings::LuaBindings {
  namespace {
    States::GameState& gameState(lua_State* lua) {
      return *static_cast<States::GameState*>(lua_touserdata(lua, lua_upvalueindex(1)));
    }

    int failure(lua_State* lua, const std::exception& error) {
      lua_pushnil(lua);
      lua_pushstring(lua, error.what());
      return 2;
    }

    int spawn(lua_State* lua) {
      std::size_t templateSize = 0, idSize = 0, layerSize = 0;
      const char* templateName = luaL_checklstring(lua, 1, &templateSize);
      const char* id = luaL_checklstring(lua, 2, &idSize);
      auto coordinate = [lua](int index) -> std::optional<float> {
        if (lua_isnoneornil(lua, index)) return std::nullopt;
        return static_cast<float>(luaL_checknumber(lua, index));
      };
      const auto x = coordinate(3);
      const auto y = coordinate(4);
      const char* layer = luaL_optlstring(lua, 5, "", &layerSize);
      try {
        Scenes::spawn(gameState(lua), {templateName, templateSize}, {id, idSize}, x, y, {layer, layerSize});
      } catch (const std::exception& error) {
        return failure(lua, error);
      }
      lua_pushlstring(lua, id, idSize);
      return 1;
    }

    int save(lua_State* lua) {
      std::size_t size = 0;
      const char* slot = luaL_checklstring(lua, 1, &size);
      try {
        Scenes::save(gameState(lua), {slot, size});
      } catch (const std::exception& error) {
        return failure(lua, error);
      }
      lua_pushboolean(lua, true);
      return 1;
    }

    template<bool authored>
    int load(lua_State* lua) {
      std::size_t size = 0;
      const char* slot = luaL_checklstring(lua, 1, &size);
      bool loaded;
      try {
        if constexpr (authored) loaded = Scenes::loadAuthored(gameState(lua), {slot, size});
        else loaded = Scenes::load(gameState(lua), {slot, size});
      } catch (const std::exception& error) {
        return failure(lua, error);
      }
      lua_pushboolean(lua, loaded);
      return 1;
    }
  }

  void registerScene(lua_State* lua, States::GameState& state) {
    if (!lua) return;
    const luaL_Reg commands[] = {
      {"spawn", spawn}, {"save", save}, {"load", load<false>}, {"loadAuthored", load<true>}, {nullptr, nullptr}
    };
    lua_newtable(lua);
    lua_pushlightuserdata(lua, &state);
    luaL_setfuncs(lua, commands, 1);
    lua_setglobal(lua, "scene");
  }
}
