#ifndef NATIVE_BEHAVIOR_H
#define NATIVE_BEHAVIOR_H

#include <functional>
#include <optional>
#include <string>
#include <vector>

#include <SDL_rect.h>

#include "BehaviorMemory.h"

namespace Project::Entities { class Entity; }

namespace Project::Components {
  enum class MovementStatus { Idle, Moving, Arrived, Blocked, Unavailable };

  struct MovementIntent {
    // An empty destination requests a stop.
    std::optional<SDL_FPoint> destination;
  };

  struct EntityObservation {
    // The entity exists, but its position is only available within line of sight.
    std::optional<SDL_FPoint> visiblePosition;
  };

  class BehaviorContext {
  public:
    BehaviorContext(const Entities::Entity& entity, float deltaTime, MovementStatus movementStatus,
      BehaviorMemory& memory);

    SDL_FPoint getPosition() const;
    float getDeltaTime() const { return deltaTime; }
    MovementStatus getMovementStatus() const { return movementStatus; }
    BehaviorMemory& getMemory() const { return memory; }
    std::optional<float> getNumericValue(const std::string& name) const;
    std::optional<EntityObservation> observeEntity(const std::string& id, float range) const;
    // Returns waypoints, or an empty path if the destination cannot be reached.
    std::vector<SDL_FPoint> findPath(SDL_FPoint destination, const std::string& subjectId = {}) const;
    bool emitNoise(SDL_FPoint position, float radius, double memorySeconds = 5.0) const;
    bool emitAlert(SDL_FPoint position, float radius, std::string targetId = {},
      double memorySeconds = 10.0) const;

  private:
    const Entities::Entity& entity;
    float deltaTime;
    MovementStatus movementStatus;
    BehaviorMemory& memory;
  };

  using BehaviorDecision = std::function<MovementIntent(const BehaviorContext&)>;
  // Each assignment invokes the factory once to create a callable with its own state.
  using NativeBehavior = std::function<BehaviorDecision()>;

  // Follow a route to one remembered event at a time. When idle, choose the oldest
  // reachable alert, or the oldest reachable noise if there are no alerts.
  NativeBehavior makeInvestigateEventsBehavior();
}

#endif
