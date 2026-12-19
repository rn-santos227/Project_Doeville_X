#include "LuaParticleBindings.h"

#include <lua.hpp>

#include "components/particle_emitter_component/ParticleEmitterComponent.h"
#include "states/GameState.h"

namespace Project::Bindings::LuaBindings {
  namespace {
    using Components::ParticleEmitterComponent;

    ParticleEmitterComponent* emitter(lua_State* lua) {
      std::size_t idSize = 0, nameSize = 0;
      const auto* id = luaL_checklstring(lua, 1, &idSize);
      const auto* name = luaL_checklstring(lua, 2, &nameSize);
      auto& state = *static_cast<States::GameState*>(lua_touserdata(lua, lua_upvalueindex(1)));
      const auto entity = state.findEntity(std::string(id, idSize));
      return entity ? dynamic_cast<ParticleEmitterComponent*>(entity->getComponent(std::string(name, nameSize))) : nullptr;
    }

    int burst(lua_State* lua) {
      std::optional<std::size_t> count;
      if (!lua_isnoneornil(lua, 3)) {
        const auto value = luaL_checkinteger(lua, 3);
        luaL_argcheck(lua, value >= 0 && value <= static_cast<lua_Integer>(ParticleEmitterComponent::MaxParticles), 3,
                      "count must be between 0 and 4096");
        count = static_cast<std::size_t>(value);
      }
      auto* component = emitter(lua);
      if (component) lua_pushinteger(lua, static_cast<lua_Integer>(component->burst(count)));
      else lua_pushnil(lua);
      return 1;
    }

    int setEmitting(lua_State* lua) {
      luaL_checktype(lua, 3, LUA_TBOOLEAN);
      auto* component = emitter(lua);
      if (component) component->setEmitting(lua_toboolean(lua, 3));
      lua_pushboolean(lua, component != nullptr);
      return 1;
    }

    int count(lua_State* lua) {
      const auto* component = emitter(lua);
      if (component) lua_pushinteger(lua, static_cast<lua_Integer>(component->getParticleCount()));
      else lua_pushnil(lua);
      return 1;
    }
  }

  void registerParticles(lua_State* lua, States::GameState& state) {
    const luaL_Reg commands[] = {
      {"burst", burst}, {"setEmitting", setEmitting}, {"count", count}, {nullptr, nullptr}
    };
    lua_newtable(lua);
    lua_pushlightuserdata(lua, &state);
    luaL_setfuncs(lua, commands, 1);
    lua_setglobal(lua, "particles");
  }
}
