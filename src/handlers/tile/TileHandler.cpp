#include "TileHandler.h"

#include <limits>
#include <stdexcept>

#include "assets/texture_asset/TextureAsset.h"
#include "assets/tile_asset/TileAsset.h"
#include "libraries/constants/Constants.h"

namespace Project::Handlers {
  namespace {
    SDL_Point mapSize(const Assets::MapAsset& map, SDL_Point cell) {
      if (cell.x <= 0 || cell.y <= 0 || map.getWidth() > std::numeric_limits<int>::max() / cell.x ||
          map.getHeight() > std::numeric_limits<int>::max() / cell.y) {
        throw std::runtime_error("Tilemap dimensions exceed the supported range");
      }
      return {map.getWidth() * cell.x, map.getHeight() * cell.y};
    }
  }

  BuiltMap TileHandler::buildMap(const Assets::MapAsset& map) {
    if (!map.getTileset().empty()) return buildTilesetMap(map);
    const auto& layout = map.getMap();
    const auto& mapping = map.getTileMappings();
    BuiltMap result;
    for (std::size_t row = 0; row < layout.size(); ++row) {
      const auto& line = layout[row];
      for (std::size_t col = 0; col < line.size(); ++col) {
        const auto it = mapping.find(line[col]);
        if (it == mapping.end()) continue;
        const auto* tile = assetsManager.getTile(it->second);
        if (!tile || !tile->getTexture()) continue;
        if (result.tiles.empty()) {
          result.cell = {tile->getTileWidth(), tile->getTileHeight()};
          result.size = mapSize(map, result.cell);
        }
        const SDL_Rect dest{static_cast<int>(col) * result.cell.x, static_cast<int>(row) * result.cell.y,
                            result.cell.x, result.cell.y};
        result.tiles.push_back({tile->getTexture(), tile->getTileRect(0), dest, tile->isTilePassable(0)});
      }
    }
    if (result.tiles.empty()) {
      const int fallback = Libraries::Constants::DEFAULT_COMPONENT_SIZE;
      result.cell = {fallback, fallback};
      result.size = mapSize(map, result.cell);
    }
    return result;
  }

  BuiltMap TileHandler::buildTilesetMap(const Assets::MapAsset& map) {
    const auto* texture = dynamic_cast<Assets::TextureAsset*>(assetsManager.getAsset(map.getTileset()));
    if (!texture || texture->getTileSize().x == 0) {
      throw std::runtime_error("Imported tileset not found: " + map.getTileset());
    }
    const auto cell = texture->getTileSize();
    const auto region = texture->getSourceRect();
    const int columns = region.w / cell.x;
    const auto tileCount = static_cast<std::int64_t>(columns) * (region.h / cell.y);
    const auto& solid = map.getSolidTiles();
    for (const int id : solid) {
      if (id > tileCount) throw std::runtime_error("Solid tile ID is outside tileset '" + map.getTileset() + "'");
    }

    BuiltMap result{{}, cell, mapSize(map, cell)};
    const auto& layout = map.getMap();
    for (std::size_t row = 0; row < layout.size(); ++row) {
      for (std::size_t col = 0; col < layout[row].size(); ++col) {
        const int id = layout[row][col];
        if (id == 0) continue;
        if (id > tileCount) {
          throw std::runtime_error("Tile ID " + std::to_string(id) + " is outside tileset '" + map.getTileset() + "'");
        }
        const int index = id - 1;
        const SDL_Rect src{region.x + (index % columns) * cell.x, region.y + (index / columns) * cell.y,
                           cell.x, cell.y};
        const SDL_Rect dest{static_cast<int>(col) * cell.x, static_cast<int>(row) * cell.y, cell.x, cell.y};
        result.tiles.push_back({texture->getTexture(), src, dest, solid.count(id) == 0});
      }
    }
    return result;
  }
}
