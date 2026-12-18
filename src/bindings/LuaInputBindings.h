#ifndef LUA_INPUT_BINDINGS_H
#define LUA_INPUT_BINDINGS_H

struct lua_State;
namespace Project::Handlers { class KeyHandler; }

namespace Project::Bindings::LuaBindings {
  void registerInput(lua_State* lua, Handlers::KeyHandler& handler);
}

#endif
