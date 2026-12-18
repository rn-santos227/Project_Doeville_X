
#include "BehaviorSystem.h"

#include <algorithm>
#include <cmath>
#include <utility>

#include "components/behavior_component/BehaviorComponent.h"
#include "entities/EntitiesManager.h"
#include "libraries/constants/ProfileConstants.h"
#include "utilities/profiler/Profiler.h"

namespace Project::Systems {
  using Project::Components::BehaviorComponent;
  using Project::Components::BehaviorEvent;
  using Project::Components::BehaviorEventType;

  void BehaviorSystem::update(float deltaTime) {
    PROFILE_SCOPE(Project::Libraries::Constants::BEHAVIOR_PROFILE);
    std::vector<BehaviorEvent> events;
    if (std::isfinite(deltaTime) && deltaTime > 0.0f) events.swap(pendingEvents);
    for (auto* comp : components) {
      comp->update(deltaTime, events);
    }
  }

  bool BehaviorSystem::emitNoise(SDL_FPoint position, float radius, std::string sourceId, double memorySeconds) {
    return enqueue({BehaviorEventType::Noise, position, position, radius, memorySeconds, std::move(sourceId), {}});
  }

  bool BehaviorSystem::emitAlert(const Entities::Entity& sender, SDL_FPoint position, float radius,
      std::string targetId, double memorySeconds) {
    auto* manager = sender.getEntitiesManager();
    if (!sender.isActive() || !manager || &manager->getBehaviorSystem() != this) return false;
    const auto& entities = manager->getAllEntities();
    const auto it = entities.find(sender.getEntityID());
    if (it == entities.end() || it->second.get() != &sender) return false;

    return enqueue({BehaviorEventType::Alert, {sender.getX(), sender.getY()}, position, radius,
      memorySeconds, sender.getEntityID(), std::move(targetId)});
  }

  bool BehaviorSystem::enqueue(BehaviorEvent event) {
    if (!std::isfinite(event.origin.x) || !std::isfinite(event.origin.y) ||
        !std::isfinite(event.position.x) || !std::isfinite(event.position.y) ||
        !std::isfinite(event.radius) || event.radius <= 0.0f ||
        !std::isfinite(event.memorySeconds) || event.memorySeconds <= 0.0) {
      return false;
    }
    pendingEvents.push_back(std::move(event));
    return true;
  }

  void BehaviorSystem::add(BehaviorComponent* component) {
    if (component && std::find(components.begin(), components.end(), component) == components.end()) {
      components.push_back(component);
    }
  }

  void BehaviorSystem::remove(BehaviorComponent* component) {
    components.erase(std::remove(components.begin(), components.end(), component), components.end());
  }

  void BehaviorSystem::clear() {
    components.clear();
    pendingEvents.clear();
  }
}
