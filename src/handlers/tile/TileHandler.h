#ifndef TILE_HANDLER_H
#define TILE_HANDLER_H

#include <vector>
#include <SDL.h>

#include "assets/AssetsManager.h"
#include "assets/map_asset/MapAsset.h"

namespace Project::Handlers {
  struct BuiltTile {
    SDL_Texture* texture;
    SDL_Rect src;
    SDL_Rect dest;
    bool passable;
  };

  struct BuiltMap {
    std::vector<BuiltTile> tiles;
    SDL_Point cell{};
    SDL_Point size{};
  };

  class TileHandler {
  public:
    explicit TileHandler(Assets::AssetsManager& assetsManager) : assetsManager(assetsManager) {}

    BuiltMap buildMap(const Assets::MapAsset& map);
 
  private:
    BuiltMap buildTilesetMap(const Assets::MapAsset& map);
    Assets::AssetsManager& assetsManager;
  };
}

#endif
