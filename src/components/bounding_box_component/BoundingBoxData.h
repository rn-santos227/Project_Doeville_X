#ifndef BOUNDING_BOX_DATA_H
#define BOUNDING_BOX_DATA_H

#include "SurfaceType.h"

#include <cstdint>
#include <limits>
#include <string>
#include <unordered_set>
#include <vector>
#include <SDL.h>

#include "utilities/geometry/GeometryUtils.h"
#include "libraries/constants/Constants.h"

namespace Project::Components {
  using CollisionMask = std::uint32_t;
  constexpr int CollisionLayerCount = std::numeric_limits<CollisionMask>::digits;
  constexpr CollisionMask AllCollisionLayers = std::numeric_limits<CollisionMask>::max();

  constexpr CollisionMask collisionLayerBit(int layer) {
    return layer >= 1 && layer <= CollisionLayerCount ? CollisionMask{1} << (layer - 1) : 0;
  }

  struct BoundingBoxData {
    SurfaceType surfaceType = SurfaceType::REST;

    std::vector<SDL_FRect> boxes;
    std::vector<Project::Utilities::Circle> circles;
    std::vector<Project::Utilities::OrientedBox> orientedBoxes;
    std::vector<Project::Utilities::Polygon> polygons;
    std::vector<Project::Utilities::Capsule> capsules;

    std::unordered_set<std::string> ignoredEntities;

    int collisionLayer = 1;
    CollisionMask collisionMask = AllCollisionLayers;

    float friction = Project::Libraries::Constants::DEFAULT_FRICTION;
    float restitution = Project::Libraries::Constants::DEFAULT_BOUNCE_FACTOR;
    float rotation = Project::Libraries::Constants::DEFAULT_ROTATION;

    bool solid = false;
    bool rotationEnabled = false;

    SDL_Color debugColor = Project::Libraries::Constants::DEFAULT_DEBUG_TEXT_COLOR;
  };
}

#endif
