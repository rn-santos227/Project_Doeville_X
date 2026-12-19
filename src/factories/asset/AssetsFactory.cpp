#include "AssetsFactory.h"

#include <algorithm>
#include <filesystem>
#include <fstream>
#include <sstream>

#include "assets/AudioAsset.h"
#include "assets/BaseAsset.h"
#include "assets/map_asset/MapAsset.h"
#include "assets/texture_asset/TextureAsset.h"
#include "assets/tile_asset/TileAsset.h"
#include "assets/AssetCategoryResolver.h"
#include "libraries/keys/LuaAssetKeys.h"
#include "utilities/exception/EngineException.h"
#include "utilities/lua_state_wrapper/LuaStateWrapper.h"

namespace Project::Factories {
  using Project::Assets::BaseAsset;
  using Project::Assets::MapAsset;
  using Project::Assets::TextureAsset;
  using Project::Assets::TileAsset;
  using Project::Assets::AssetsManager;
  using Project::Assets::AssetCategory;
  using Project::Assets::AssetCategoryResolver;
  using Project::Handlers::ResourcesHandler;
  using Project::Utilities::LogsManager;
  using Project::Utilities::LuaStateWrapper;

  namespace Keys = Project::Libraries::Keys;
  namespace fs = std::filesystem;

  namespace {
    bool validAssetId(const std::string& id) {
      const auto alphanumeric = [](char ch) { return (ch >= 'a' && ch <= 'z') || (ch >= '0' && ch <= '9'); };
      return !id.empty() && id.size() <= 64 && alphanumeric(id.front()) &&
        std::all_of(id.begin(), id.end(), [&](char ch) {
          return alphanumeric(ch) || ch == '.' || ch == '_' || ch == '-';
        });
    }

    [[noreturn]] void importError(const std::string& message) {
      throw Project::Utilities::EngineException(message, Project::Utilities::ErrorCategory::RESOURCE);
    }
  }

  AssetsFactory::AssetsFactory(
    SDL_Renderer* renderer,
    LogsManager& logsManager,
    ResourcesHandler& resourcesHandler,
    AssetsManager& assetsManager)
    : renderer(renderer),
      logsManager(logsManager),
      resourcesHandler(resourcesHandler),
      assetsManager(assetsManager) {}

  void AssetsFactory::loadImportedAssets() {
    const std::string directory = "resources/imported/";
    const auto registry = directory + "registry.txt";
    if (!fs::exists(registry)) return;
    if (resourcesHandler.getResourcePath(registry).empty())
      importError("Invalid imported asset registry path: " + registry);

    std::ifstream input(registry);
    std::string line;
    if (!std::getline(input, line) || (line != "DOEVILLE_ASSETS 1" && line != "DOEVILLE_ASSETS 2" &&
                                      line != "DOEVILLE_ASSETS 3"))
      importError("Invalid or unsupported imported asset registry: " + registry);
    const bool legacy = line == "DOEVILLE_ASSETS 1";
    const bool supportsTilesets = line == "DOEVILLE_ASSETS 3";
    while (std::getline(input, line)) {
      std::string type = "texture", id = line;
      SDL_Point cell{};
      if (!legacy) {
        std::istringstream entry(line);
        std::string extra;
        if (!(entry >> type >> id)) importError("Invalid imported asset entry: " + line);
        if (type == "tileset" && (!supportsTilesets || !(entry >> cell.x >> cell.y) ||
                                  cell.x <= 0 || cell.y <= 0)) importError("Invalid imported tileset entry: " + line);
        if (entry >> extra) importError("Invalid imported asset entry: " + line);
      }
      if (!validAssetId(id)) importError("Invalid imported asset ID: " + id);
      if (assetsManager.hasAsset(id)) importError("Duplicate asset ID: " + id);
      const bool image = type == "texture" || type == "tileset";
      if (!image && type != "sound" && type != "music") importError("Unknown imported asset type: " + type);
      const auto path = directory + type + "-" + id + (image ? ".png" : ".pcm");
      if (resourcesHandler.getResourcePath(path).empty()) importError("Invalid imported asset path: " + path);
      if (image) {
        auto asset = std::make_unique<TextureAsset>(renderer, logsManager, resourcesHandler);
        const bool loaded = type == "tileset" ? asset->loadTileset(id, path, cell) : asset->loadImported(id, path);
        if (!loaded) importError("Failed to load imported " + type + " '" + id + "': " + path);
        logsManager.logMessage("Imported " + type + " '" + id + "' loaded (" + std::to_string(asset->getWidth()) +
          "x" + std::to_string(asset->getHeight()) + ").");
        assetsManager.addAsset(id, std::move(asset));
      } else {
        const auto category = type == "sound" ? AssetCategory::AUDIO : AssetCategory::BGM;
        try {
          auto asset = std::make_unique<Project::Assets::AudioAsset>(renderer, logsManager, resourcesHandler, id, path, category);
          assetsManager.addAsset(id, std::move(asset));
        } catch (const std::exception& error) {
          importError("Failed to load imported audio '" + id + "': " + error.what());
        }
      }
    }
    if (!input.eof() || input.bad()) importError("Could not read imported asset registry: " + registry);
  }

  bool AssetsFactory::createAssetFromLua(const std::string &scriptPath, const std::string& assetName) {
    LuaStateWrapper lua(logsManager);
    if (!lua.loadScript(scriptPath)) {
      logsManager.logError("Failed to load asset script: " + scriptPath);
      return false;
    }

    lua_State* L = lua.get();
    lua_getglobal(L, Keys::LUA_ASSET_GET_ASSET);
    if (!lua_isfunction(L, -1)) {
      logsManager.logError("Asset script missing get_asset function: " + scriptPath);
      return false;
    }

    if (!assetName.empty()) {
      lua_pushstring(L, assetName.c_str());
    }

    if (lua_pcall(L, assetName.empty() ? 0 : 1, 1, 0) != LUA_OK) {
      const char* msg = lua_tostring(L, -1);
      logsManager.logError(std::string("Error executing get_asset: ") + (msg ? msg : Keys::LUA_ASSET_UNKNOWN));
      return false;
    }

    if (!lua_istable(L, -1)) {
      logsManager.logError("get_asset must return a table");
      lua_pop(L, 1);
      return false;
    }

    AssetCategory category = AssetCategory::TEXTURE;
    lua_getfield(L, -1, Keys::LUA_ASSET_CATEGORY);
    if (!lua_isstring(L, -1)) {
      lua_pop(L, 1);
      lua_pushnil(L);
      while (lua_next(L, -2) != 0) {
        if (lua_isstring(L, -2)) {
          std::string nestedName = lua_tostring(L, -2);
          if (!createAssetFromLua(scriptPath, nestedName)) {
            lua_pop(L, 1);
            lua_pop(L, 1);
            return false;
          }
        }
        lua_pop(L, 1);
      }
      lua_pop(L, 1);
      return true;
    }
    category = AssetCategoryResolver::resolve(lua_tostring(L, -1));
    
    lua_pop(L, 1);
    lua_pop(L, 1);

    std::unique_ptr<BaseAsset> asset;
    switch (category) {
      case AssetCategory::MAP:
        asset = std::make_unique<MapAsset>(renderer, logsManager, resourcesHandler);
        break;

      case AssetCategory::TEXTURE:
        asset = std::make_unique<TextureAsset>(renderer, logsManager, resourcesHandler);
        break;

      case AssetCategory::TILE:
        asset = std::make_unique<TileAsset>(renderer, logsManager, resourcesHandler);
        break;

      default:
        logsManager.logError("No available category.");
        return false;
    }

    if (!asset || !asset->loadFromLua(scriptPath, assetName)) {
      logsManager.logError("Failed to load asset from Lua: " + scriptPath);
      return false;
    }

    std::string name = asset->getName();
    if (name.empty()) {
      logsManager.logWarning("Asset name is empty after loading: " + scriptPath);
      return false;
    }

    assetsManager.addAsset(name, std::move(asset));
    return true;
  }
}
