#ifndef PATHFINDING_H
#define PATHFINDING_H

#include <string>
#include <vector>

#include <SDL_rect.h>

namespace Project::Entities { class Entity; }

namespace Project::Utilities::Navigation {
  // Routes to destination, or to a reachable edge of the named subject if it occupies destination.
  std::vector<SDL_FPoint> findPath(const Entities::Entity& mover, SDL_FPoint destination,
    const std::string& subjectId = {});
}

#endif
