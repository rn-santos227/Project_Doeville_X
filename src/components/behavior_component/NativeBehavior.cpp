#include "NativeBehavior.h"

#include <algorithm>
#include <utility>

#include "components/numeric_component/NumericComponent.h"
#include "components/vision_component/VisionComponent.h"
#include "entities/EntitiesManager.h"
#include "utilities/navigation/Pathfinding.h"

namespace Project::Components {
  namespace {
    struct Investigation {
      BehaviorMemory::EventId id;
      std::vector<SDL_FPoint> path;
      size_t waypoint = 0;
    };

    std::vector<SDL_FPoint> routeToEvent(const BehaviorContext& context, const BehaviorEvent& event) {
      const auto& subject = event.type == BehaviorEventType::Noise ? event.sourceId : event.targetId;
      return context.findPath(event.position, subject);
    }
  }

  BehaviorContext::BehaviorContext(const Entities::Entity& entity, float deltaTime, MovementStatus movementStatus,
      BehaviorMemory& memory)
    : entity(entity), deltaTime(deltaTime), movementStatus(movementStatus), memory(memory) {}

  SDL_FPoint BehaviorContext::getPosition() const {
    return {entity.getX(), entity.getY()};
  }

  std::optional<float> BehaviorContext::getNumericValue(const std::string& name) const {
    for (const auto* component : entity.getComponentsByType(ComponentType::NUMERIC)) {
      const auto* numeric = static_cast<const NumericComponent*>(component);
      if (numeric->isActive() && numeric->has(name)) return numeric->getValue(name);
    }
    return std::nullopt;
  }

  std::optional<EntityObservation> BehaviorContext::observeEntity(const std::string& id, float range) const {
    const auto* manager = entity.getEntitiesManager();
    if (!manager) return std::nullopt;

    const auto& entities = manager->getAllEntities();
    const auto it = entities.find(id);
    if (it == entities.end() || !it->second || !it->second->isActive() || it->second.get() == &entity) return std::nullopt;

    const auto& target = *it->second;
    EntityObservation observation;
    if (VisionComponent::hasLineOfSight(entity, target, range)) {
      observation.visiblePosition = SDL_FPoint{target.getX(), target.getY()};
    }
    return observation;
  }

  std::vector<SDL_FPoint> BehaviorContext::findPath(SDL_FPoint destination, const std::string& subjectId) const {
    return Utilities::Navigation::findPath(entity, destination, subjectId);
  }

  bool BehaviorContext::emitNoise(SDL_FPoint position, float radius, double memorySeconds) const {
    auto* manager = entity.getEntitiesManager();
    return manager && manager->getBehaviorSystem().emitNoise(position, radius, entity.getEntityID(), memorySeconds);
  }

  bool BehaviorContext::emitAlert(SDL_FPoint position, float radius, std::string targetId,
      double memorySeconds) const {
    auto* manager = entity.getEntitiesManager();
    return manager && manager->getBehaviorSystem().emitAlert(entity, position, radius,
      std::move(targetId), memorySeconds);
  }

  NativeBehavior makeInvestigateEventsBehavior() {
    return [] {
      return [investigation = std::optional<Investigation>{}](const BehaviorContext& context) mutable -> MovementIntent {
        const auto movement = context.getMovementStatus();
        if (movement == MovementStatus::Unavailable) return {};

        auto& memory = context.getMemory();
        auto events = memory.recallEvents();
        const auto active = std::find_if(events.begin(), events.end(),
          [&](const auto& event) { return investigation && event.id == investigation->id; });

        if (active != events.end()) {
          auto& route = *investigation;
          if (movement == MovementStatus::Arrived) ++route.waypoint;
          if (movement == MovementStatus::Blocked) {
            const auto blockedWaypoint = route.path[route.waypoint];
            auto replacement = routeToEvent(context, active->event);
            if (!replacement.empty() &&
                (replacement.front().x != blockedWaypoint.x || replacement.front().y != blockedWaypoint.y)) {
              route.path = std::move(replacement);
              route.waypoint = 0;
            } else {
              // An identical first leg would retry the exact movement that already failed.
              route.waypoint = route.path.size();
            }
          }
          if (route.waypoint < route.path.size()) return {route.path[route.waypoint]};
          memory.forgetEvent(active->id);
          events.erase(active);
        }

        investigation.reset();
        std::stable_partition(events.begin(), events.end(),
          [](const auto& event) { return event.event.type == BehaviorEventType::Alert; });
        for (const auto& next : events) {
          auto path = routeToEvent(context, next.event);
          if (path.empty()) {
            memory.forgetEvent(next.id);
            continue;
          }
          investigation = Investigation{next.id, std::move(path)};
          return {investigation->path.front()};
        }
        return {};
      };
    };
  }
}
