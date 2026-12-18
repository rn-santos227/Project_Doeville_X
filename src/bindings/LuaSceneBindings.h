#ifndef LUA_SCENE_BINDINGS_H
#define LUA_SCENE_BINDINGS_H

struct lua_State;
namespace Project::States { class GameState; }

namespace Project::Bindings::LuaBindings {
  void registerScene(lua_State* lua, States::GameState& state);
}

#endif
