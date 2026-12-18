#include "BehaviorComponent.h"
#include "LuaBehavior.h"

#include <algorithm>
#include <cmath>
#include <utility>

#include "components/motion_component/MotionComponent.h"
#include "entities/Entity.h"
#include "libraries/categories/Categories.h"
#include "libraries/constants/Constants.h"
#include "libraries/keys/Keys.h"

namespace Project::Components {
  namespace {
    constexpr float arrivalDistance = 0.01f;

    MotionComponent* getActiveMotion(Entities::Entity& entity) {
      auto* motion = dynamic_cast<MotionComponent*>(entity.getComponent(
        Libraries::Categories::Components::MOTION_COMPONENT));
      return motion && motion->isActive() ? motion : nullptr;
    }
  }

  BehaviorComponent::BehaviorComponent(Project::Utilities::LogsManager& logsManager)
    : BaseComponent(logsManager), handler(logsManager) {}

  void BehaviorComponent::update(float deltaTime) {
    update(deltaTime, {});
  }

  void BehaviorComponent::update(float deltaTime, const std::vector<BehaviorEvent>& events) {
    if (isActive()) handler.update();
    if (!decision || !owner) return;

    const bool validStep = std::isfinite(deltaTime) && deltaTime > 0.0f;
    if (validStep) memory.advance(deltaTime);
    if (!isActive() || !owner->isActive()) {
      releaseMovement();
      return;
    }
    if (!validStep) return;

    for (const auto& event : events) {
      if (!event.sourceId.empty() && event.sourceId == owner->getEntityID()) continue;
      const float distance = std::hypot(event.origin.x - owner->getX(), event.origin.y - owner->getY());
      if (distance <= event.radius) memory.rememberEvent(event);
    }

    auto* motion = getActiveMotion(*owner);
    MovementStatus status = motion ? MovementStatus::Idle : MovementStatus::Unavailable;
    if (motion && previousDestination) {
      const float distance = std::hypot(previousDestination->x - owner->getX(),
        previousDestination->y - owner->getY());
      if (distance <= arrivalDistance) status = MovementStatus::Arrived;
      else if (distance < previousDistance) status = MovementStatus::Moving;
      else status = MovementStatus::Blocked;
    }

    const auto intent = decision(BehaviorContext(*owner, deltaTime, status, memory));
    previousDestination.reset();
    controlsMovement = motion != nullptr;
    if (!motion) return;

    SDL_FPoint velocity{};
    if (intent.destination && std::isfinite(intent.destination->x) && std::isfinite(intent.destination->y)) {
      const float dx = intent.destination->x - owner->getX();
      const float dy = intent.destination->y - owner->getY();
      previousDistance = std::hypot(dx, dy);
      if (std::isfinite(previousDistance)) {
        previousDestination = intent.destination;
        const float speed = motion->getSpeed();
        if (previousDistance > arrivalDistance && std::isfinite(speed) && speed > 0.0f) {
          const float stepSpeed = std::min(speed, previousDistance / deltaTime);
          velocity = {dx / previousDistance * stepSpeed, dy / previousDistance * stepSpeed};
        }
      }
    }
    motion->requestBehaviorVelocity(velocity);
  }

  void BehaviorComponent::setNativeBehavior(const NativeBehavior& behavior) {
    auto instance = behavior ? behavior() : BehaviorDecision{};
    releaseMovement();
    decision = std::move(instance);
    memory = BehaviorMemory{};
  }

  void BehaviorComponent::onDetach() {
    releaseMovement();
  }

  void BehaviorComponent::releaseMovement() {
    if (controlsMovement && owner) {
      if (auto* motion = getActiveMotion(*owner)) motion->requestBehaviorVelocity({});
    }
    controlsMovement = false;
    previousDestination.reset();
  }

  void BehaviorComponent::build(Project::Utilities::LuaStateWrapper& luaStateWrapper, const std::string& tableName) {
    const auto path = luaStateWrapper.getTableString(tableName, Libraries::Keys::SCRIPT_PATH);
    if (path.empty()) return;

    auto* lua = luaStateWrapper.get();
    lua_getglobal(lua, tableName.c_str());
    lua_pushliteral(lua, "settings");
    lua_rawget(lua, -2);
    auto instance = loadLuaBehavior(path, lua, lua_gettop(lua), logsManager);
    lua_pop(lua, 2);
    releaseMovement();
    decision = std::move(instance);
    memory = BehaviorMemory{};
  }
}
