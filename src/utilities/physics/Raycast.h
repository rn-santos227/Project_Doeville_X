#pragma once

#include <optional>
#include <string>
#include <string_view>

#include "components/bounding_box_component/BoundingBoxData.h"

namespace Project::States { class GameState; }

namespace Project::Utilities {
  struct RaycastOptions {
    Components::CollisionMask mask = Components::AllCollisionLayers;
    std::optional<int> layer;
    bool includeTriggers = false;
    std::string_view ignoreId;
  };

  struct RaycastHit {
    std::string entityId;
    SDL_FPoint point;
    SDL_FPoint normal;
    double distance;
    double fraction;
    int layer;
    bool trigger;
  };

  std::optional<RaycastHit> raycast(const States::GameState& state, SDL_FPoint start, SDL_FPoint end,
                                   const RaycastOptions& options = {});
}
