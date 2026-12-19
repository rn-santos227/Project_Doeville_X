#pragma once

struct lua_State;
namespace Project::States { class GameState; }

namespace Project::Bindings::LuaBindings {
  void registerAnimation(lua_State* lua, States::GameState& state);
}
