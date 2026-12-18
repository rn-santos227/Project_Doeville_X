#ifndef LUA_MUSIC_BINDINGS_H
#define LUA_MUSIC_BINDINGS_H

struct lua_State;

namespace Project::Music { class MusicOutput; }

namespace Project::Bindings::LuaBindings {
  void registerMusic(lua_State* state, Project::Music::MusicOutput& output);
}

#endif
