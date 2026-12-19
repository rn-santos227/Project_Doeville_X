#ifndef MAP_ASSET_DATA_H
#define MAP_ASSET_DATA_H

#include <string>
#include <vector>
#include <unordered_map>
#include <unordered_set>

#include "components/bounding_box_component/BoundingBoxData.h"

namespace Project::Assets {
  struct MapAssetData {
    std::vector<std::vector<int>> layout;
    std::unordered_map<int, std::string> tiles;
    std::string tileset;
    std::unordered_set<int> solidTiles;
    int collisionLayer = 1;
    Components::CollisionMask collisionMask = Components::AllCollisionLayers;
    int rows = 0;
    int cols = 0;
  };
}

#endif
