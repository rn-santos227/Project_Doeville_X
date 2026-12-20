#include "Pathfinding.h"

#include <algorithm>
#include <array>
#include <cmath>
#include <functional>
#include <limits>
#include <optional>
#include <queue>
#include <utility>

#include "entities/EntitiesManager.h"
#include "states/GameState.h"

namespace Project::Utilities::Navigation {
  namespace {
    // Keep bends outside contact range even when motion reports arrival just short of a waypoint.
    constexpr float cornerClearance = 0.05f;

    struct Bounds {
      float left;
      float top;
      float right;
      float bottom;

      bool contains(SDL_FPoint point) const {
        return left <= point.x && point.x <= right && top <= point.y && point.y <= bottom;
      }

      bool overlapsSegment(SDL_FPoint from, SDL_FPoint to) const {
        double enter = 0.0, exit = 1.0;
        const auto clip = [&](double start, double end, double low, double high) {
          const double delta = end - start;
          if (delta == 0.0) return low < start && start < high;
          const double first = (low - start) / delta, last = (high - start) / delta;
          enter = std::max(enter, std::min(first, last));
          exit = std::min(exit, std::max(first, last));
          return enter < exit;
        };
        // A path may start at contact and move away, or run along an edge.
        return clip(from.x, to.x, left, right) && clip(from.y, to.y, top, bottom);
      }
    };

    struct Obstacle {
      Bounds bounds;
      const Entities::Entity* owner;
    };

    bool validPoint(SDL_FPoint point) {
      return std::isfinite(point.x) && std::isfinite(point.y);
    }

    bool validRect(const SDL_FRect& rect) {
      return validPoint({rect.x, rect.y}) && validPoint({rect.x + rect.w, rect.y + rect.h}) &&
        rect.w > 0.0f && rect.h > 0.0f;
    }

    Bounds getFootprint(const Components::BoundingBoxComponent* box, SDL_FPoint origin) {
      if (box && box->isActive() && box->isSolid()) {
        const auto rect = box->getProxyAABB();
        if (validRect(rect)) {
          return {rect.x - origin.x, rect.y - origin.y, (rect.x - origin.x) + rect.w, (rect.y - origin.y) + rect.h};
        }
      }
      return {};
    }

    std::optional<Bounds> getMapBounds(const Entities::Entity& mover,
        const Entities::EntitiesManager& manager) {
      const auto* state = manager.getGameState();
      if (!state || mover.hasAttribute(Entities::EntityAttribute::UNBOUNDED)) return std::nullopt;

      const auto mode = state->getDimensionMode();
      const auto& map = state->getMapRect();
      SDL_FRect limits{static_cast<float>(map.x), static_cast<float>(map.y),
        static_cast<float>(map.w), static_cast<float>(map.h)};
      if (mode == States::DimensionMode::BOXED) {
        const auto* camera = Components::GraphicsComponent::getCameraHandler();
        if (!camera) return std::nullopt;
        const auto view = camera->getRect();
        limits = {std::trunc(view.x), std::trunc(view.y), std::trunc(view.w), std::trunc(view.h)};
      } else if (mode != States::DimensionMode::BOUNDED && mode != States::DimensionMode::MAPPED) {
        return std::nullopt;
      }
      if (!validRect(limits)) return std::nullopt;

      float width = 0.0f, height = 0.0f;
      if (const auto* graphics = mover.getGraphicsComponent()) {
        width = std::max(width, static_cast<float>(graphics->getWidth()));
        height = std::max(height, static_cast<float>(graphics->getHeight()));
      }
      // The engine clamps the entity origin using its first box or graphics size.
      if (const auto* box = mover.getBoundingBoxComponent(); box && !box->getBoxes().empty()) {
        width = std::max(width, box->getBoxes().front().w);
        height = std::max(height, box->getBoxes().front().h);
      }
      return Bounds{limits.x, limits.y, limits.x + limits.w - width, limits.y + limits.h - height};
    }

    Bounds expand(const SDL_FRect& rect, const Bounds& footprint) {
      // Expand each edge by the mover's footprint relative to its entity origin.
      return {rect.x - footprint.right, rect.y - footprint.bottom,
        rect.x + rect.w - footprint.left, rect.y + rect.h - footprint.top};
    }

    std::vector<Obstacle> getObstacles(const Entities::Entity& mover,
        const Entities::EntitiesManager& manager, const Bounds& footprint) {
      using Project::Components::SurfaceType;
      std::vector<Obstacle> obstacles;
      const auto* moverBox = mover.getBoundingBoxComponent();
      if (moverBox && moverBox->getSurfaceType() == SurfaceType::GHOST_PASS) return obstacles;

      for (const auto& entry : manager.getAllEntities()) {
        const auto* owner = entry.second.get();
        if (!owner || !owner->isActive() || owner == &mover) continue;
        const auto* box = owner->getBoundingBoxComponent();
        if (!box || !box->isActive() || !box->isSolid() || box->getSurfaceType() == SurfaceType::GHOST_PASS) continue;
        if (const auto* physics = owner->getPhysicsComponent(); physics && !physics->isActive()) continue;
        if (moverBox && !moverBox->canCollideWith(*box)) continue;
        if (box->isIgnoring(mover.getEntityName()) || box->isIgnoring(mover.getEntityID()) ||
            (moverBox && (moverBox->isIgnoring(owner->getEntityName()) || moverBox->isIgnoring(owner->getEntityID())))) {
          continue;
        }

        const auto addObstacle = [&](const SDL_FRect& rect) {
          if (validRect(rect)) obstacles.push_back({expand(rect, footprint), owner});
        };
        const auto& rectangles = box->getBoxes();
        const auto& circles = box->getCircles();
        if (box->usesProxy() && rectangles.empty() && circles.empty()) {
          addObstacle(box->getProxyAABB());
        } else {
          for (const auto& rect : rectangles) addObstacle(rect);
          for (const auto& circle : circles) {
            addObstacle({circle.x - circle.r, circle.y - circle.r, circle.r * 2.0f, circle.r * 2.0f});
          }
        }
      }
      return obstacles;
    }

    double distance(SDL_FPoint a, SDL_FPoint b) {
      return std::hypot(static_cast<double>(a.x) - b.x, static_cast<double>(a.y) - b.y);
    }

    bool segmentClear(const std::vector<Obstacle>& obstacles, SDL_FPoint a, SDL_FPoint b,
        const Entities::Entity* ignore = nullptr) {
      return std::none_of(obstacles.begin(), obstacles.end(),
        [&](const Obstacle& obstacle) { return obstacle.owner != ignore && obstacle.bounds.overlapsSegment(a, b); });
    }

    std::vector<SDL_FPoint> search(const std::vector<SDL_FPoint>& nodes, const std::vector<Obstacle>& obstacles) {
      constexpr size_t start = 0, goal = 1;
      using Candidate = std::pair<double, size_t>;
      std::priority_queue<Candidate, std::vector<Candidate>, std::greater<Candidate>> open;
      std::vector<double> costs(nodes.size(), std::numeric_limits<double>::infinity());
      std::vector<size_t> previous(nodes.size(), start);
      std::vector<bool> visited(nodes.size(), false);
      costs[start] = 0.0;
      open.emplace(distance(nodes[start], nodes[goal]), start);

      while (!open.empty()) {
        const auto current = open.top().second;
        open.pop();
        if (visited[current]) continue;
        if (current == goal) {
          std::vector<SDL_FPoint> path;
          for (auto node = goal; node != start; node = previous[node]) path.push_back(nodes[node]);
          std::reverse(path.begin(), path.end());
          return path;
        }
        visited[current] = true;

        for (size_t next = 1; next < nodes.size(); ++next) {
          if (visited[next]) continue;
          const double cost = costs[current] + distance(nodes[current], nodes[next]);
          if (cost >= costs[next] || !segmentClear(obstacles, nodes[current], nodes[next])) continue;
          costs[next] = cost;
          previous[next] = current;
          open.emplace(cost + distance(nodes[next], nodes[goal]), next);
        }
      }
      return {};
    }
    std::vector<SDL_FPoint> routeTo(SDL_FPoint start, SDL_FPoint destination,
        const std::optional<Bounds>& bounds, const std::vector<Obstacle>& obstacles) {
      if (bounds && !bounds->contains(destination)) return {};
      if (!segmentClear(obstacles, destination, destination)) return {};
      if (segmentClear(obstacles, start, destination)) return {destination};

      // A visibility graph connects the start, destination, and reachable obstacle corners.
      std::vector<SDL_FPoint> nodes{start, destination};
      const auto addCorner = [&](SDL_FPoint point) {
        if (bounds) {
          point.x = std::clamp(point.x, bounds->left, bounds->right);
          point.y = std::clamp(point.y, bounds->top, bounds->bottom);
        }
        if (validPoint(point) && segmentClear(obstacles, point, point)) nodes.push_back(point);
      };
      for (const auto& obstacle : obstacles) {
        const auto& box = obstacle.bounds;
        addCorner({box.left - cornerClearance, box.top - cornerClearance});
        addCorner({box.left - cornerClearance, box.bottom + cornerClearance});
        addCorner({box.right + cornerClearance, box.top - cornerClearance});
        addCorner({box.right + cornerClearance, box.bottom + cornerClearance});
      }
      return search(nodes, obstacles);
    }
  }

  std::vector<SDL_FPoint> findPath(const Entities::Entity& mover, SDL_FPoint destination,
      const std::string& subjectId) {
    const auto* manager = mover.getEntitiesManager();
    const SDL_FPoint start{mover.getX(), mover.getY()};
    if (!manager || !validPoint(start) || !validPoint(destination)) return {};

    const auto footprint = getFootprint(mover.getBoundingBoxComponent(), start);
    const auto bounds = getMapBounds(mover, *manager);
    if (bounds && (!bounds->contains(start) || !bounds->contains(destination))) return {};

    const auto obstacles = getObstacles(mover, *manager, footprint);
    if (!segmentClear(obstacles, start, start)) return {};
    if (segmentClear(obstacles, destination, destination)) return routeTo(start, destination, bounds, obstacles);

    // An event can report a point occupied by its own source or target. Approach
    // that entity only if no other collider occupies or screens the reported point.
    if (subjectId.empty()) return {};
    const auto& entities = manager->getAllEntities();
    const auto it = entities.find(subjectId);
    if (it == entities.end() || !it->second) return {};
    const auto* subject = it->second.get();
    if (!segmentClear(obstacles, destination, destination, subject)) return {};
    const auto* box = subject->getBoundingBoxComponent();
    if (!box) return {};
    const auto rect = box->getProxyAABB();
    if (!validRect(rect)) return {};
    const auto occupied = expand(rect, footprint);
    std::array<SDL_FPoint, 4> approaches{{
      {occupied.left - cornerClearance, destination.y}, {occupied.right + cornerClearance, destination.y},
      {destination.x, occupied.top - cornerClearance}, {destination.x, occupied.bottom + cornerClearance}
    }};
    std::stable_sort(approaches.begin(), approaches.end(),
      [&](SDL_FPoint a, SDL_FPoint b) { return distance(start, a) < distance(start, b); });
    for (const auto point : approaches) {
      if (!validPoint(point) || !segmentClear(obstacles, point, destination, subject)) continue;
      auto path = routeTo(start, point, bounds, obstacles);
      if (!path.empty()) return path;
    }
    return {};
  }
}
