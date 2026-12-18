#ifndef LUA_AUDIO_BINDINGS_H
#define LUA_AUDIO_BINDINGS_H

struct lua_State;
namespace Project::Assets { class AssetsManager; }
namespace Project::Music { class MusicOutput; }
namespace Project::Utilities { class LogsManager; }

namespace Project::Bindings::LuaBindings {
  void registerAudio(lua_State* lua, Music::MusicOutput& output, Assets::AssetsManager& assets,
    Utilities::LogsManager& logs);
}

#endif
