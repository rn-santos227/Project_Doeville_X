#include "LuaPhysicsBindings.h"

#include <cmath>
#include <limits>
#include <lua.hpp>

#include "utilities/physics/Raycast.h"

namespace Project::Bindings::LuaBindings {
  namespace {
    float coordinate(lua_State* lua, int index) {
      const auto value = luaL_checknumber(lua, index);
      luaL_argcheck(lua, std::isfinite(value) && std::abs(value) <= std::numeric_limits<float>::max(),
                    index, "expected a finite world coordinate");
      return static_cast<float>(value);
    }

    int raycast(lua_State* lua) {
      const SDL_FPoint start{coordinate(lua, 1), coordinate(lua, 2)};
      const SDL_FPoint end{coordinate(lua, 3), coordinate(lua, 4)};
      Utilities::RaycastOptions options;
      if (!lua_isnoneornil(lua, 5)) {
        luaL_checktype(lua, 5, LUA_TTABLE);
        lua_getfield(lua, 5, "mask");
        if (!lua_isnil(lua, -1)) {
          const auto mask = lua_tointeger(lua, -1);
          luaL_argcheck(lua, lua_isinteger(lua, -1) && mask >= 0 && mask <= Components::AllCollisionLayers,
                        5, "mask must be an unsigned 32-bit integer");
          options.mask = static_cast<Components::CollisionMask>(mask);
        }
        lua_pop(lua, 1);
        lua_getfield(lua, 5, "layer");
        if (!lua_isnil(lua, -1)) {
          const auto layer = lua_tointeger(lua, -1);
          luaL_argcheck(lua, lua_isinteger(lua, -1) && layer >= 1 && layer <= Components::CollisionLayerCount,
                        5, "layer must be an integer from 1 to 32");
          options.layer = static_cast<int>(layer);
        }
        lua_pop(lua, 1);
        lua_getfield(lua, 5, "include_triggers");
        luaL_argcheck(lua, lua_isnil(lua, -1) || lua_isboolean(lua, -1), 5, "include_triggers must be a boolean");
        options.includeTriggers = lua_toboolean(lua, -1);
        lua_pop(lua, 1);
        lua_getfield(lua, 5, "ignore");
        if (!lua_isnil(lua, -1)) {
          luaL_argcheck(lua, lua_type(lua, -1) == LUA_TSTRING, 5, "ignore must be an entity ID string");
          std::size_t size = 0;
          const auto* id = lua_tolstring(lua, -1, &size);
          options.ignoreId = {id, size};
        }
      }

      const auto& state = *static_cast<States::GameState*>(lua_touserdata(lua, lua_upvalueindex(1)));
      const auto hit = Utilities::raycast(state, start, end, options);
      if (!hit) {
        lua_pushnil(lua);
        return 1;
      }

      lua_createtable(lua, 0, 9);
      lua_pushlstring(lua, hit->entityId.data(), hit->entityId.size());
      lua_setfield(lua, -2, "id");
      const auto number = [&](const char* key, double value) {
        lua_pushnumber(lua, value);
        lua_setfield(lua, -2, key);
      };
      number("x", hit->point.x);
      number("y", hit->point.y);
      number("normal_x", hit->normal.x);
      number("normal_y", hit->normal.y);
      number("distance", hit->distance);
      number("fraction", hit->fraction);
      lua_pushinteger(lua, hit->layer);
      lua_setfield(lua, -2, "layer");
      lua_pushboolean(lua, hit->trigger);
      lua_setfield(lua, -2, "trigger");
      return 1;
    }
  }

  void registerPhysics(lua_State* lua, States::GameState& state) {
    lua_newtable(lua);
    lua_pushlightuserdata(lua, &state);
    lua_pushcclosure(lua, raycast, 1);
    lua_setfield(lua, -2, "raycast");
    lua_setglobal(lua, "physics");
  }
}
