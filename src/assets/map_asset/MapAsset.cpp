#include "MapAsset.h"

#include <fstream>
#include <limits>
#include <sstream>
#include <stdexcept>

#include "libraries/keys/LuaAssetKeys.h"
#include "libraries/keys/LuaPropertyKeys.h"
#include "utilities/lua_state_wrapper/LuaStateWrapper.h"

namespace Project::Assets {
  using Project::Utilities::LogsManager;
  using Project::Utilities::LuaStateWrapper;
  using Project::Handlers::ResourcesHandler;

  namespace Keys = Project::Libraries::Keys;

  namespace {
    lua_Integer integer(lua_State* lua, lua_Integer min, lua_Integer max, const char* error) {
      const auto value = lua_tointeger(lua, -1);
      if (!lua_isinteger(lua, -1) || value < min || value > max) throw std::runtime_error(error);
      return value;
    }

    void readTilesetLayout(lua_State* lua, MapAssetData& map) {
      constexpr std::size_t maxAxis = 4096;
      constexpr std::size_t maxCells = 262144;
      constexpr int maxIndex = std::numeric_limits<int>::max();
      lua_getfield(lua, -1, Keys::LUA_ASSET_MAP);
      const auto rows = lua_rawlen(lua, -1);
      if (!lua_istable(lua, -1) || rows == 0 || rows > maxAxis) {
        throw std::runtime_error("map must contain between 1 and 4096 rows");
      }
      for (std::size_t i = 1; i <= rows; ++i) {
        lua_rawgeti(lua, -1, i);
        const auto columns = lua_rawlen(lua, -1);
        if (!lua_istable(lua, -1) || columns == 0 || columns > maxAxis || rows * columns > maxCells ||
            (i > 1 && columns != static_cast<std::size_t>(map.cols))) {
          throw std::runtime_error("map must be rectangular, at most 4096 cells per axis and 262144 cells total");
        }
        map.cols = static_cast<int>(columns);
        auto& row = map.layout.emplace_back();
        row.reserve(columns);
        for (std::size_t j = 1; j <= columns; ++j) {
          lua_rawgeti(lua, -1, j);
          row.push_back(static_cast<int>(integer(lua, 0, maxIndex, "map cells must be nonnegative integer tile IDs")));
          lua_pop(lua, 1);
        }
        lua_pop(lua, 1);
      }
      map.rows = static_cast<int>(rows);
      lua_pop(lua, 1);

      lua_getfield(lua, -1, Keys::LUA_ASSET_SOLID_TILES);
      if (!lua_isnil(lua, -1)) {
        if (!lua_istable(lua, -1) || lua_rawlen(lua, -1) > maxCells) {
          throw std::runtime_error("solid_tiles must be a list of positive tile IDs");
        }
        const auto count = lua_rawlen(lua, -1);
        for (std::size_t i = 1; i <= count; ++i) {
          lua_rawgeti(lua, -1, i);
          map.solidTiles.insert(static_cast<int>(integer(lua, 1, maxIndex, "solid_tiles must contain positive tile IDs")));
          lua_pop(lua, 1);
        }
      }
      lua_pop(lua, 1);
      lua_getfield(lua, -1, Keys::COLLISION_LAYER);
      if (!lua_isnil(lua, -1)) map.collisionLayer = static_cast<int>(integer(lua, 1, Components::CollisionLayerCount,
        "collision_layer must be an integer from 1 to 32"));
      lua_pop(lua, 1);
      lua_getfield(lua, -1, Keys::COLLISION_MASK);
      if (!lua_isnil(lua, -1)) map.collisionMask = static_cast<Components::CollisionMask>(integer(lua, 0,
        Components::AllCollisionLayers, "collision_mask must be an unsigned 32-bit integer"));
      lua_pop(lua, 1);
    }
  }

  MapAsset::MapAsset(SDL_Renderer* renderer, LogsManager& logsManager, ResourcesHandler& resourcesHandler)
    : BaseAsset(renderer, logsManager, resourcesHandler) {}

  bool MapAsset::loadFromLua(const std::string& scriptPath, const std::string& assetName) {
    mapData = {};
    LuaStateWrapper lua(logsManager);
    if (!lua.loadScript(scriptPath)) {
      logsManager.logError("Failed to load asset script: " + scriptPath);
      return false;
    }

    lua_State* L = lua.get();
    lua_getglobal(L, Keys::LUA_ASSET_GET_ASSET);
    if (!lua_isfunction(L, -1)) {
      logsManager.logError("Asset script missing getAsset function: " + scriptPath);
      return false;
    }

    if (!assetName.empty()) {
      lua_pushstring(L, assetName.c_str());
    }

    if (lua_pcall(L, assetName.empty() ? 0 : 1, 1, 0) != LUA_OK) {
      const char* msg = lua_tostring(L, -1);
      logsManager.logError(std::string("Error executing getAsset: ") + (msg ? msg : "unknown"));
      return false;
    }

    if (!lua_istable(L, -1)) {
      logsManager.logError("getAsset must return a table");
      lua_pop(L, 1);
      return false;
    }

    lua_getfield(L, -1, Keys::LUA_ASSET_NAME);
    if (lua_isstring(L, -1)) data.name = lua_tostring(L, -1);
    lua_pop(L, 1);

    lua_getfield(L, -1, Keys::LUA_ASSET_TAG);
    if (lua_isstring(L, -1)) data.tag = lua_tostring(L, -1);
    lua_pop(L, 1);

    lua_getfield(L, -1, Keys::LUA_ASSET_TILESET);
    const bool usesTileset = !lua_isnil(L, -1);
    if (usesTileset && lua_type(L, -1) == LUA_TSTRING) mapData.tileset = lua_tostring(L, -1);
    lua_pop(L, 1);
    if (usesTileset) {
      try {
        if (mapData.tileset.empty()) throw std::runtime_error("tileset must name an imported asset");
        readTilesetLayout(L, mapData);
      } catch (const std::exception& error) {
        logsManager.logError("Invalid tilemap '" + scriptPath + "': " + error.what());
        return false;
      }
      data.category = AssetCategory::MAP;
      return true;
    }

    lua_getfield(L, -1, Keys::LUA_ASSET_MAP);
    if (lua_istable(L, -1)) {
      size_t len = lua_rawlen(L, -1);
      for (size_t i = 1; i <= len; ++i) {
        lua_rawgeti(L, -1, i);
        std::vector<int> rowValues;
        if (lua_isstring(L, -1)) {
          std::string row = lua_tostring(L, -1);
          std::istringstream iss(row);
          int v;
          while (iss >> v) {
            rowValues.push_back(v);
          }
        } else if (lua_istable(L, -1)) {
          size_t innerLen = lua_rawlen(L, -1);
          for (size_t j = 1; j <= innerLen; ++j) {
            lua_rawgeti(L, -1, j);
            if (lua_isnumber(L, -1)) {
              rowValues.push_back(static_cast<int>(lua_tointeger(L, -1)));
            }
            lua_pop(L, 1);
          }
        }

        if (!rowValues.empty()) {
          if (static_cast<int>(rowValues.size()) > mapData.cols) {
            mapData.cols = static_cast<int>(rowValues.size());
          }
          mapData.layout.push_back(rowValues);
        }
        lua_pop(L, 1);
      }
      mapData.rows = static_cast<int>(mapData.layout.size());
    }
    lua_pop(L, 1);
    
    if (mapData.layout.empty()) {
      lua_getfield(L, -1, Keys::LUA_ASSET_MAP_FILE);
      if (lua_isstring(L, -1)) {
        std::string filePath = lua_tostring(L, -1);
        std::ifstream file(filePath);
        if (!file.is_open()) {
          logsManager.logError("Failed to open map file: " + filePath);
        } else {
          std::string line;
          while (std::getline(file, line)) {
            std::istringstream iss(line);
            int v;
            std::vector<int> rowValues;
            while (iss >> v) {
              rowValues.push_back(v);
            }
            if (!rowValues.empty()) {
              if (static_cast<int>(rowValues.size()) > mapData.cols) {
                mapData.cols = static_cast<int>(rowValues.size());
              }
              mapData.layout.push_back(rowValues);
            }
          }
          mapData.rows = static_cast<int>(mapData.layout.size());
        }
      }
      lua_pop(L, 1);
    }
  
    lua_getfield(L, -1, Keys::LUA_ASSET_TILES);
    if (lua_istable(L, -1)) {
      lua_pushnil(L);
      while (lua_next(L, -2) != 0) {
        if (lua_isnumber(L, -2) && lua_isstring(L, -1)) {
          int key = static_cast<int>(lua_tointeger(L, -2));
          const char* value = lua_tostring(L, -1);
          mapData.tiles[key] = value;
        }
        lua_pop(L, 1);
      }
    }
    lua_pop(L, 1);

    lua_pop(L, 1);
    data.category = AssetCategory::MAP;
    return !mapData.layout.empty();
  }
}
