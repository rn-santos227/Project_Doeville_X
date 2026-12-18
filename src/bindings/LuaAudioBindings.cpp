#include "LuaAudioBindings.h"

#include <exception>
#include <string_view>
#include <lua.hpp>

#include "assets/AssetsManager.h"
#include "assets/AudioAsset.h"
#include "platform/sdl/MusicOutput.h"

namespace Project::Bindings::LuaBindings {
  namespace {
    Music::MusicOutput& output(lua_State* lua) {
      return *static_cast<Music::MusicOutput*>(lua_touserdata(lua, lua_upvalueindex(1)));
    }

    Assets::AudioAsset* audioAsset(lua_State* lua, const char* id, Assets::AssetCategory category) {
      auto& assets = *static_cast<Assets::AssetsManager*>(lua_touserdata(lua, lua_upvalueindex(2)));
      auto* asset = dynamic_cast<Assets::AudioAsset*>(assets.getAsset(id));
      return asset && asset->getCategory() == category ? asset : nullptr;
    }

    int failure(lua_State* lua, const char* message) {
      lua_pushnil(lua);
      lua_pushstring(lua, message);
      return 2;
    }

    int playEffect(lua_State* lua) {
      const auto* id = luaL_checkstring(lua, 1);
      const auto* asset = audioAsset(lua, id, Assets::AssetCategory::AUDIO);
      if (!asset) return failure(lua, "Unknown sampled sound effect");
      try {
        lua_pushboolean(lua, output(lua).playSample(asset->getClip()));
      } catch (const std::exception& error) {
        return failure(lua, error.what());
      }
      return 1;
    }

    int playMusic(lua_State* lua) {
      const auto* id = luaL_checkstring(lua, 1);
      if (!lua_isnoneornil(lua, 2)) luaL_checktype(lua, 2, LUA_TBOOLEAN);
      const auto* asset = audioAsset(lua, id, Assets::AssetCategory::BGM);
      if (!asset) return failure(lua, "Unknown streamed music track");
      try {
        output(lua).playStream(asset->getPath(), lua_toboolean(lua, 2) != 0);
        auto& logs = *static_cast<Utilities::LogsManager*>(lua_touserdata(lua, lua_upvalueindex(3)));
        logs.logMessage("Playing streamed music '" + asset->getName() + "'.");
      } catch (const std::exception& error) {
        return failure(lua, error.what());
      }
      lua_pushboolean(lua, true);
      return 1;
    }

    Music::AudioBus bus(lua_State* lua) {
      const std::string_view name = luaL_checkstring(lua, 1);
      if (name == "music") return Music::AudioBus::Music;
      if (name != "effects") luaL_argerror(lua, 1, "expected music or effects");
      return Music::AudioBus::Effects;
    }

    int getVolume(lua_State* lua) {
      lua_pushnumber(lua, output(lua).volume(bus(lua)));
      return 1;
    }

    int setVolume(lua_State* lua) {
      const auto selected = bus(lua);
      const auto value = static_cast<float>(luaL_checknumber(lua, 2));
      try {
        output(lua).setVolume(selected, value);
      } catch (const std::exception& error) {
        return failure(lua, error.what());
      }
      lua_pushboolean(lua, true);
      return 1;
    }
  }

  void registerAudio(lua_State* lua, Music::MusicOutput& device, Assets::AssetsManager& assets,
      Utilities::LogsManager& logs) {
    if (!lua) return;
    const luaL_Reg commands[] = {
      {"playEffect", playEffect}, {"playMusic", playMusic},
      {"stopMusic", [](lua_State* lua) { output(lua).stop(); return 0; }},
      {"volume", getVolume}, {"setVolume", setVolume}, {nullptr, nullptr}
    };
    lua_newtable(lua);
    lua_pushlightuserdata(lua, &device);
    lua_pushlightuserdata(lua, &assets);
    lua_pushlightuserdata(lua, &logs);
    luaL_setfuncs(lua, commands, 3);
    lua_setglobal(lua, "audio");
  }
}
