#include "PhysicsComponent.h"

#include <algorithm>
#include <chrono>
#include <cmath>
#include <cstdint>
#include <functional>
#include <string>

#include "components/PositionableComponent.h"
#include "components/bounding_box_component/BoundingBoxComponent.h"
#include "components/bounding_box_component/SurfaceType.h"
#include "components/graphics_component/GraphicsComponent.h"
#include "entities/Entity.h"
#include "entities/EntitiesManager.h"
#include "interfaces/rotation_interface/Rotatable.h"
#include "libraries/categories/Categories.h"
#include "libraries/constants/Constants.h"
#include "libraries/keys/Keys.h"
#include "systems/physics_system/PhysicsSystem.h"
#include "utilities/physics/PhysicsUtils.h"
#include "utilities/math/MathUtils.h"

namespace Project::Components {
  using Project::Utilities::MathUtils;
  using Project::Utilities::PhysicsUtils;
  using Project::Components::SurfaceType;

  namespace Components = Project::Libraries::Categories::Components;
  namespace Constants = Project::Libraries::Constants;
  namespace Keys = Project::Libraries::Keys;

  PhysicsComponent::PhysicsComponent(Project::Utilities::LogsManager& logsManager)
    : BaseComponent(logsManager) {}

  float PhysicsComponent::inverseMass() const {
    return !isStatic && !isKinematic && std::isfinite(mass) && mass > 0.0f ? 1.0f / mass : 0.0f;
  }

  void PhysicsComponent::resolveCollisionWith(PhysicsComponent* other, float bounce, SDL_FPoint normal, float contactFriction) {
    if (!other || !owner || !other->getOwner()) return;
    if (normal.x == 0.0f && normal.y == 0.0f) {
      normal = {other->getOwner()->getX() - owner->getX(), other->getOwner()->getY() - owner->getY()};
      if (normal.x == 0.0f && normal.y == 0.0f) {
        normal = {velocityX - other->velocityX, velocityY - other->velocityY};
      }
    }
    if (contactFriction < 0.0f) contactFriction = std::sqrt(std::max(0.0f, friction) * std::max(0.0f, other->friction));
    Project::Utilities::Velocity first = isStatic ? Project::Utilities::Velocity{} : data.velocity;
    Project::Utilities::Velocity second = other->isStatic ? Project::Utilities::Velocity{} : other->data.velocity;
    PhysicsUtils::resolveImpulse(first, second, normal, inverseMass(), other->inverseMass(), bounce, contactFriction);
    if (!isStatic) data.velocity = first;
    if (!other->isStatic) other->data.velocity = second;
  }

  void PhysicsComponent::update(float deltaTime) {
    if (!isActive() || !std::isfinite(deltaTime) || deltaTime <= 0.0f) return;
    triggeredColliders.clear();
    if (isStatic) {
      data.force.set(0.0f, 0.0f);
      data.acceleration.set(0.0f, 0.0f);
      angularAcceleration = 0.0f;
      return;
    }

    const auto pendingForce = data.force;
    const auto pendingAcceleration = data.acceleration;
    const float pendingAngularAcceleration = angularAcceleration;
    const float maxStep = data.tickRate > 0.0f
      ? std::min(data.tickRate, Constants::MAX_PHYSICS_STEP)
      : Constants::MAX_PHYSICS_STEP;
    const int steps = static_cast<int>(std::min(static_cast<float>(Constants::MAX_COLLISION_SUBSTEPS),
      std::ceil(deltaTime / maxStep)));
    const float step = deltaTime / static_cast<float>(std::max(1, steps));

    for (int i = 0; i < steps; ++i) {
      if (owner && owner->getEntitiesManager() && !owner->getEntitiesManager()->hasEntity(owner->getEntityID())) break;
      lastCollidedWithStatic = false;
      if (!isKinematic) {
        data.force = pendingForce;
        data.acceleration = pendingAcceleration;
        if (gravityEnabled) {
          data.acceleration.x += Constants::DEFAULT_GRAVITY_DIRECTION.x * Constants::GRAVITY * gravityScale;
          data.acceleration.y += Constants::DEFAULT_GRAVITY_DIRECTION.y * Constants::GRAVITY * gravityScale;
        }
        PhysicsUtils::applyForces(data.velocity, data.acceleration, data.force, mass, step);
        PhysicsUtils::applyResistance(data.velocity, friction, density, false, step);
      }
      PhysicsUtils::clampVelocity(data.velocity, Constants::TERMINAL_VELOCITY);

      if (owner) {
        const float oldX = owner->getX();
        const float oldY = owner->getY();
        performContinuousCollisionDetection(oldX + velocityX * step, oldY + velocityY * step, oldX, oldY, step);
        if (owner->getEntitiesManager() && !owner->getEntitiesManager()->hasEntity(owner->getEntityID())) break;
        if (rotationEnabled) {
          angularAcceleration = pendingAngularAcceleration;
          updateRotationState(step);
        }
      }

      if (lastCollidedWithStatic && damping > 0.0f) {
        const float factor = std::exp(-damping * step);
        velocityX *= factor;
        velocityY *= factor;
      }
    }
    data.force.set(0.0f, 0.0f);
    data.acceleration.set(0.0f, 0.0f);
    angularAcceleration = 0.0f;
  }

  void PhysicsComponent::build(Project::Utilities::LuaStateWrapper& luaStateWrapper, const std::string& tableName) {
    float force = static_cast<float>(luaStateWrapper.getTableNumber(tableName, Keys::FORCE, Constants::DEFAULT_PUSH_FORCE));
    setPushForce(force);

    float fric = static_cast<float>(luaStateWrapper.getTableNumber(tableName, Keys::FRICTION, Constants::DEFAULT_FRICTION));
    setFriction(fric);

    float damp = static_cast<float>(luaStateWrapper.getTableNumber(tableName, Keys::DAMPING, Constants::DEFAULT_DAMPING));
    setDamping(damp);

    float mass = static_cast<float>(luaStateWrapper.getTableNumber(tableName, Keys::MASS, Project::Libraries::Constants::DEFAULT_MASS));
    setMass(mass);

    float rest = static_cast<float>(luaStateWrapper.getTableNumber(tableName, Keys::RESTITUTION, Constants::DEFAULT_BOUNCE_FACTOR));
    setRestitution(rest);
    
    float rotSpeed = static_cast<float>(luaStateWrapper.getTableNumber(tableName, Keys::ROTATION_SPEED, Constants::DEFAULT_ROTATION_SPEED));
    setRotationSpeed(rotSpeed);

    bool rotate = luaStateWrapper.getTableBoolean(tableName, Keys::ROTATION, false);
    setRotationEnabled(rotate);

    float gScale = static_cast<float>(luaStateWrapper.getTableNumber(tableName, Keys::GRAVITY_SCALE, Project::Libraries::Constants::DEFAULT_GRAVITY_SCALE));
    setGravityScale(gScale);
    setGravityEnabled(luaStateWrapper.getTableBoolean(tableName, Keys::GRAVITY, false));
    setDensity(static_cast<float>(luaStateWrapper.getTableNumber(tableName, Keys::DENSITY, Constants::DEFAULT_DENSITY)));

    bool stat = luaStateWrapper.getTableBoolean(tableName, Keys::STATIC, false);
    setStatic(stat);

    bool kine = luaStateWrapper.getTableBoolean(tableName, Keys::KINEMATIC, false);
    setKinematic(kine);
  }

  SDL_FRect PhysicsComponent::unionRect(const SDL_FRect& a, const SDL_FRect& b) const {
    const float left = std::min(a.x, b.x);
    const float top = std::min(a.y, b.y);
    const float right = std::max(a.x + a.w, b.x + b.w);
    const float bottom = std::max(a.y + a.h, b.y + b.h);
    return {left, top, right - left, bottom - top};
  }

  bool PhysicsComponent::checkBoxBoxCollisions(
    const std::vector<SDL_FRect>& myRects, const std::vector<SDL_FRect>& otherRects,
    const std::vector<Project::Utilities::OrientedBox>& myOBB,
    const std::vector<Project::Utilities::OrientedBox>& otherOBB,
    bool myRotationEnabled, bool otherRotationEnabled,
    BoundingBoxComponent* myBox, BoundingBoxComponent* otherBox,
    PhysicsComponent* otherPhysics, Project::Entities::Entity* entity,
    float newX, float newY, float velocityDeltaX, float velocityDeltaY) {

    auto rectToOBB = [](const SDL_FRect& r) {
      Project::Utilities::OrientedBox obb;
      obb.corners[Constants::INDEX_ZERO] = {r.x, r.y};
      obb.corners[Constants::INDEX_ONE] = {r.x + r.w, r.y};
      obb.corners[Constants::INDEX_TWO] = {r.x + r.w, r.y + r.h};
      obb.corners[Constants::INDEX_THREE] = {r.x, r.y + r.h};
      return obb;
    };
    
    for (size_t i = 0; i < myRects.size(); ++i) {
      for (size_t j = 0; j < otherRects.size(); ++j) {
        bool collides = false;
        if (myRotationEnabled && otherRotationEnabled) {
          collides = PhysicsUtils::checkCollision(myOBB[i], otherOBB[j]);
        } else if (myRotationEnabled) {
          auto orect = rectToOBB(otherRects[j]);
          collides = PhysicsUtils::checkCollision(myOBB[i], orect);
        } else if (otherRotationEnabled) {
          auto orect = rectToOBB(myRects[i]);
          collides = PhysicsUtils::checkCollision(orect, otherOBB[j]);
        } else {
          collides = PhysicsUtils::checkCollision(myRects[i], otherRects[j]);
        }

        if (collides) {
          SDL_FPoint offset;
          if (myRotationEnabled || otherRotationEnabled) {
            auto oA = myRotationEnabled ? myOBB[i] : rectToOBB(myRects[i]);
            auto oB = otherRotationEnabled ? otherOBB[j] : rectToOBB(otherRects[j]);
            offset = PhysicsUtils::getOBBSnapOffset(oA, oB, velocityDeltaX, velocityDeltaY);
          } else {
            offset = PhysicsUtils::getSnapOffset(myRects[i], otherRects[j], velocityDeltaX, velocityDeltaY);
          }
          
          return handleCollision(
            myBox, otherBox, otherPhysics, entity, offset, newX, newY
          );
        }
      }
    }
    return false;
  }

  bool PhysicsComponent::checkBoxCircleCollisions(
    const std::vector<SDL_FRect>& myRects, const std::vector<Project::Utilities::Circle>& otherCircles,
    BoundingBoxComponent* myBox, BoundingBoxComponent* otherBox,
    PhysicsComponent* otherPhysics, Project::Entities::Entity* entity,
    float newX, float newY, float velocityDeltaX, float velocityDeltaY) {
    
    const auto& oriented = myBox->getOrientedBoxes();
    for (size_t i = 0; i < myRects.size(); ++i) {
      for (const auto& circle : otherCircles) {
        const bool rotated = myBox->isRotationEnabled() && i < oriented.size();
        if (rotated ? PhysicsUtils::checkCollision(circle, oriented[i]) : PhysicsUtils::checkCollision(myRects[i], circle)) {
          SDL_FPoint offset;
          if (rotated) {
            offset = PhysicsUtils::getCircleOBBSnapOffset(circle, oriented[i], -velocityDeltaX, -velocityDeltaY);
            offset.x = -offset.x;
            offset.y = -offset.y;
          } else {
            offset = PhysicsUtils::getRectCircleSnapOffset(myRects[i], circle, velocityDeltaX, velocityDeltaY);
          }
          return handleCollision(myBox, otherBox, otherPhysics, entity, offset, newX, newY);
        }
      }
    }
    return false;
  }

  bool PhysicsComponent::checkCircleCircleCollisions(
    const std::vector<Project::Utilities::Circle>& myCircles, 
    const std::vector<Project::Utilities::Circle>& otherCircles,
    BoundingBoxComponent* myBox, BoundingBoxComponent* otherBox,
    PhysicsComponent* otherPhysics, Project::Entities::Entity* entity,
    float newX, float newY, float velocityDeltaX, float velocityDeltaY) {
    
    for (const auto& c1 : myCircles) {
      for (const auto& c2 : otherCircles) {
        if (PhysicsUtils::checkCollision(c1, c2)) {
          const SDL_FPoint offset = PhysicsUtils::getCircleSnapOffset(c1, c2, velocityDeltaX, velocityDeltaY);
          return handleCollision(myBox, otherBox, otherPhysics, entity, offset, newX, newY);
        }
      }
    }
    return false;
  }

  bool PhysicsComponent::checkCircleBoxCollisions(
    const std::vector<Project::Utilities::Circle>& myCircles, const std::vector<SDL_FRect>& otherRects,
    BoundingBoxComponent* myBox, BoundingBoxComponent* otherBox,
    PhysicsComponent* otherPhysics, Project::Entities::Entity* entity,
    float newX, float newY, float velocityDeltaX, float velocityDeltaY) {
    
    const auto& oriented = otherBox->getOrientedBoxes();
    for (const auto& circle : myCircles) {
      for (size_t i = 0; i < otherRects.size(); ++i) {
        const bool rotated = otherBox->isRotationEnabled() && i < oriented.size();
        if (rotated ? PhysicsUtils::checkCollision(circle, oriented[i]) : PhysicsUtils::checkCollision(otherRects[i], circle)) {
          const SDL_FPoint offset = rotated
            ? PhysicsUtils::getCircleOBBSnapOffset(circle, oriented[i], velocityDeltaX, velocityDeltaY)
            : PhysicsUtils::getCircleRectSnapOffset(circle, otherRects[i], velocityDeltaX, velocityDeltaY);
          return handleCollision(myBox, otherBox, otherPhysics, entity, offset, newX, newY);
        }
      }
    }
    return false;
  }

  bool PhysicsComponent::handleCollision(
    BoundingBoxComponent* myBox, BoundingBoxComponent* otherBox,
    PhysicsComponent* otherPhysics, Project::Entities::Entity* entity,
    const SDL_FRect& myRect, const SDL_FRect& otherRect,
    float newX, float newY, float velocityDeltaX, float velocityDeltaY) {
    
    const SDL_FPoint offset = PhysicsUtils::getSnapOffset(myRect, otherRect, velocityDeltaX, velocityDeltaY);
    return handleCollision(myBox, otherBox, otherPhysics, entity, offset, newX, newY);
  }

  bool PhysicsComponent::handleCollision(
    BoundingBoxComponent* myBox, BoundingBoxComponent* otherBox,
    PhysicsComponent* otherPhysics, Project::Entities::Entity* entity,
    const SDL_FPoint& offset, float newX, float newY) {
    const float materialA = std::min(restitution, myBox->getRestitution());
    const float materialB = otherPhysics
      ? std::min(otherPhysics->getRestitution(), otherBox->getRestitution())
      : otherBox->getRestitution();
    const float bounce = std::clamp(std::min(materialA, materialB), 0.0f, 1.0f);
    const float fric = std::sqrt(std::max(0.0f, myBox->getFriction()) * std::max(0.0f, otherBox->getFriction()));

    if (!myBox->isSolid() || !otherBox->isSolid()) {
      if (triggeredColliders.insert(otherBox).second) {
        if (!myBox->isSolid()) {
          myBox->handleSurfaceInteraction(myBox->getSurfaceType(), owner, offset, bounce, fric, velocityX, velocityY);
        }
        if (!otherBox->isSolid()) {
          const SDL_FPoint opposite{-offset.x, -offset.y};
          otherBox->handleSurfaceInteraction(otherBox->getSurfaceType(), entity, opposite, bounce, fric, velocityX, velocityY);
        }
      }
      // A trigger reports contact without interrupting the remaining movement.
      return false;
    }

    const auto mySurface = myBox->getSurfaceType();
    const auto otherSurface = otherBox->getSurfaceType();
    if (mySurface == SurfaceType::GHOST_PASS || otherSurface == SurfaceType::GHOST_PASS) return false;

    const float length = std::hypot(offset.x, offset.y);
    if (length <= 0.0f) return false;
    const float firstInverseMass = inverseMass();
    const float secondInverseMass = otherPhysics ? otherPhysics->inverseMass() : 0.0f;
    const float inverseMassSum = firstInverseMass + secondInverseMass;
    if (inverseMassSum <= 0.0f) return false;
    const float firstShare = firstInverseMass / inverseMassSum;
    const float secondShare = secondInverseMass / inverseMassSum;

    if (!otherPhysics || otherPhysics->getStatic()) {
      const auto response = otherSurface == SurfaceType::TRIGGER_EVENT ? SurfaceType::REST : otherSurface;
      if (!myBox->handleSurfaceInteraction(response, owner, offset, bounce, fric, velocityX, velocityY)) {
        return false;
      }
      lastCollidedWithStatic = true;
    } else {
      const auto rests = [](SurfaceType surface) {
        return surface == SurfaceType::REST || surface == SurfaceType::SLIDE || surface == SurfaceType::TRIGGER_EVENT;
      };
      const bool restingSurface = rests(mySurface) || rests(otherSurface);
      resolveCollisionWith(otherPhysics, restingSurface ? 0.0f : bounce, {-offset.x / length, -offset.y / length}, fric);
      if (mySurface == SurfaceType::STICK || otherSurface == SurfaceType::STICK) {
        if (!isKinematic) velocityX = velocityY = 0.0f;
        if (!otherPhysics->isKinematicBody()) otherPhysics->setVelocity(0.0f, 0.0f);
      }
    }

    syncPositionWithComponents(newX + offset.x * firstShare, newY + offset.y * firstShare);
    if (otherPhysics && secondShare > 0.0f) {
      if (auto* otherOwner = otherPhysics->getOwner()) {
        otherPhysics->syncPositionWithComponents(otherOwner->getX() - offset.x * secondShare,
          otherOwner->getY() - offset.y * secondShare);
      }
    }
    if (myBox->getSurfaceType() == SurfaceType::DESTROY_ON_HIT) {
      myBox->handleSurfaceInteraction(SurfaceType::DESTROY_ON_HIT, owner, offset, bounce, fric, velocityX, velocityY);
    }
    if ((mySurface == SurfaceType::TRIGGER_EVENT || otherSurface == SurfaceType::TRIGGER_EVENT)
        && triggeredColliders.insert(otherBox).second) {
      if (mySurface == SurfaceType::TRIGGER_EVENT) owner->getLuaStateWrapper().callFunctionIfExists(Keys::LUA_ON_TRIGGER);
      if (otherSurface == SurfaceType::TRIGGER_EVENT) entity->getLuaStateWrapper().callFunctionIfExists(Keys::LUA_ON_TRIGGER);
    }
    return true;
  }

  bool PhysicsComponent::performCollisionDetection(float /*newX*/, float /*newY*/, float oldX, float oldY, float /*deltaTime*/) {
    auto* manager = owner->getEntitiesManager();
    auto* myBox = owner->getBoundingBoxComponent();
    if (!manager || !myBox || !myBox->isActive() || !myBox->isInteractive()) return false;

    SDL_FRect bounds{};
    if (!computeBounds(myBox, bounds)) return false;
    bounds.x -= Constants::COLLISION_SLOP;
    bounds.y -= Constants::COLLISION_SLOP;
    bounds.w += 2.0f * Constants::COLLISION_SLOP;
    bounds.h += 2.0f * Constants::COLLISION_SLOP;
    auto& system = manager->getPhysicsSystem();
    const auto queryStart = std::chrono::high_resolution_clock::now();
    auto candidates = system.getBVH().query(bounds);
    system.recordSpatialQuery(std::chrono::duration<float, std::milli>(
      std::chrono::high_resolution_clock::now() - queryStart).count());
    std::stable_sort(candidates.begin(), candidates.end(), [](const auto& a, const auto& b) {
      const std::string first = a.entity ? a.entity->getEntityID() : std::string{};
      const std::string second = b.entity ? b.entity->getEntityID() : std::string{};
      if (first != second) return first < second;
      return std::less<BoundingBoxComponent*>{}(a.box, b.box);
    });
    candidates.erase(std::unique(candidates.begin(), candidates.end(), [](const auto& a, const auto& b) {
      return a.box == b.box && a.physics == b.physics && a.entity == b.entity;
    }), candidates.end());

    bool collided = false;
    for (const auto& candidate : candidates) {
      auto* entity = candidate.entity;
      auto* otherBox = candidate.box;
      if (candidate.physics == this || entity == owner || !entity || !entity->isActive() || !otherBox || !otherBox->isActive()) continue;
      if (entity->getEntitiesManager() && !entity->getEntitiesManager()->hasEntity(entity->getEntityID())) continue;
      if (candidate.physics && !candidate.physics->isActive()) continue;
      if (myBox->isIgnoring(entity->getEntityName()) || myBox->isIgnoring(entity->getEntityID())
          || otherBox->isIgnoring(owner->getEntityName()) || otherBox->isIgnoring(owner->getEntityID())) continue;
      if (!otherBox->isInteractive() || !myBox->canCollideWith(*otherBox) ||
          !broadPhaseCollisionCheck(myBox, otherBox)) continue;

      std::vector<SDL_FRect> myProxyRects, otherProxyRects;
      const bool myProxyOnly = myBox->usesProxy() && myBox->getBoxes().empty() && myBox->getCircles().empty();
      const bool otherProxyOnly = otherBox->usesProxy() && otherBox->getBoxes().empty() && otherBox->getCircles().empty();
      if (myProxyOnly) myProxyRects.push_back(myBox->getProxyAABB());
      if (otherProxyOnly) otherProxyRects.push_back(otherBox->getProxyAABB());
      const auto& myRects = myProxyOnly ? myProxyRects : myBox->getBoxes();
      const auto& myOBB = myBox->getOrientedBoxes();
      const auto& otherRects = otherProxyOnly ? otherProxyRects : otherBox->getBoxes();
      const auto& otherOBB = otherBox->getOrientedBoxes();
      // Rectangles and circles retain their exact geometry. Shapes without a
      // narrow-phase implementation keep the existing AABB proxy fallback.
      const float x = owner->getX();
      const float y = owner->getY();
      const float dx = x - oldX;
      const float dy = y - oldY;
      bool contact = checkBoxBoxCollisions(myRects, otherRects, myOBB, otherOBB,
        myBox->isRotationEnabled() && !myProxyOnly, otherBox->isRotationEnabled() && !otherProxyOnly, myBox, otherBox,
        candidate.physics, entity, x, y, dx, dy);
      if (!contact) contact = checkBoxCircleCollisions(myRects, otherBox->getCircles(),
        myBox, otherBox, candidate.physics, entity, owner->getX(), owner->getY(), dx, dy);
      if (!contact) contact = checkCircleCircleCollisions(myBox->getCircles(), otherBox->getCircles(),
        myBox, otherBox, candidate.physics, entity, owner->getX(), owner->getY(), dx, dy);
      if (!contact) contact = checkCircleBoxCollisions(myBox->getCircles(), otherRects,
        myBox, otherBox, candidate.physics, entity, owner->getX(), owner->getY(), dx, dy);
      collided = collided || contact;
      if (!manager->hasEntity(owner->getEntityID())) break;
    }
    return collided;
  }

  bool PhysicsComponent::performContinuousCollisionDetection(float newX, float newY, float oldX, float oldY, float deltaTime) {
    if (!owner || !std::isfinite(deltaTime) || deltaTime <= 0.0f) return false;
    float minimumExtent = Constants::DEFAULT_CELL_SIZE;
    auto* box = owner->getBoundingBoxComponent();
    if (box && box->isActive()) {
      for (const auto& shape : box->getOrientedBoxes()) {
        const auto& p = shape.corners;
        minimumExtent = std::min({minimumExtent, std::hypot(p[1].x - p[0].x, p[1].y - p[0].y),
          std::hypot(p[3].x - p[0].x, p[3].y - p[0].y)});
      }
      for (const auto& shape : box->getCircles()) minimumExtent = std::min(minimumExtent, shape.r * 2.0f);
    }
    const float maxDistance = std::max(Constants::COLLISION_SLOP, minimumExtent * 0.5f);
    const float distance = std::hypot(newX - oldX, newY - oldY);
    const int steps = std::max(1, static_cast<int>(std::min(static_cast<float>(Constants::MAX_COLLISION_SUBSTEPS),
      std::ceil(distance / maxDistance))));
    const float step = deltaTime / static_cast<float>(steps);
    bool collided = false;
    for (int i = 0; i < steps; ++i) {
      const float previousX = owner->getX();
      const float previousY = owner->getY();
      syncPositionWithComponents(previousX + velocityX * step, previousY + velocityY * step);
      for (int iteration = 0; iteration < 4; ++iteration) {
        if (!performCollisionDetection(owner->getX(), owner->getY(), previousX, previousY, step)) break;
        collided = true;
        if (owner->getEntitiesManager() && !owner->getEntitiesManager()->hasEntity(owner->getEntityID())) return collided;
      }
      if (owner->getEntitiesManager() && !owner->getEntitiesManager()->hasEntity(owner->getEntityID())) break;
    }
    return collided;
  }

  bool PhysicsComponent::broadPhaseCollisionCheck(BoundingBoxComponent* myBox, BoundingBoxComponent* otherBox) {
    SDL_FRect myBounds{0.f, 0.f, 0.f, 0.f};
    SDL_FRect otherBounds{0.f, 0.f, 0.f ,0.f};

    if (myBox->usesProxy()) {
      myBounds = myBox->getProxyAABB();
    } else if (!computeBounds(myBox, myBounds)) {
      return true;
    }
    
    if (otherBox->usesProxy()) {
      otherBounds = otherBox->getProxyAABB();
    } else if (!computeBounds(otherBox, otherBounds)) {
      return true;
    }
    
    const float padding = static_cast<float>(Constants::DEFAULT_COLLISION_PADDING);
    myBounds.x -= padding;
    myBounds.y -= padding;
    myBounds.w += Constants::INDEX_TWO * padding;
    myBounds.h += Constants::INDEX_TWO * padding;
    
    return SDL_HasIntersectionF(&myBounds, &otherBounds);
  }

  bool PhysicsComponent::computeBounds(BoundingBoxComponent* box, SDL_FRect& bounds) const {
    if (!box) return false;
    if (box->usesProxy()) {
      bounds = box->getProxyAABB();
      return true;
    }
    bool hasBounds = false;

    const auto& rects = box->getBoxes();
    for (size_t i = 0; i < rects.size(); ++i) {
      if (!hasBounds) {
        bounds = rects[i];
        hasBounds = true;
      } else {
        bounds = unionRect(bounds, rects[i]);
      }
    }

    const auto& circles = box->getCircles();
    for (const auto& c : circles) {
      SDL_FRect r{
        c.x - c.r,
        c.y - c.r,
        c.r * Constants::CIRCLE_DIAMETER_MULTIPLIER,
        c.r * Constants::CIRCLE_DIAMETER_MULTIPLIER
      };

      if (!hasBounds) {
        bounds = r;
        hasBounds = true;
      } else {
        bounds = unionRect(bounds, r);
      }
    }

    const auto& polys = box->getPolygons();
    for (const auto& p : polys) {
      SDL_FRect r = Project::Utilities::GeometryUtils::polygonBounds(p);
      if (!hasBounds) {
        bounds = r;
        hasBounds = true;
      } else {
        bounds = unionRect(bounds, r);
      }
    }

    const auto& caps = box->getCapsules();
    for (const auto& c : caps) {
      SDL_FRect r = Project::Utilities::GeometryUtils::capsuleBounds(c);
      if (!hasBounds) {
        bounds = r;
        hasBounds = true;
      } else {
        bounds = unionRect(bounds, r);
      }
    }

    return hasBounds;
  }

  void PhysicsComponent::syncPositionWithComponents(float x, float y) {
    if (!owner) return;
    owner->setPosition(x, y);
    const auto& componentNames = owner->listComponentNames();
    for (const std::string& name : componentNames) {
      if (auto* component = owner->getComponent(name)) {
        if (auto* positionable = dynamic_cast<PositionableComponent*>(component)) {
          positionable->setEntityPosition(x, y);
        }
      }
    }
  }

  void PhysicsComponent::updateRotationState(float deltaTime) {
    angularVelocity += angularAcceleration * deltaTime;
    angularAcceleration = 0.0f;

    if (friction > 0.0f) {
      const float deceleration = friction * deltaTime;
      if (angularVelocity > 0.0f) {
        angularVelocity = std::max(0.0f, angularVelocity - deceleration);
      } else if (angularVelocity < 0.0f) {
        angularVelocity = std::min(0.0f, angularVelocity + deceleration);
      }
    }

    rotation += angularVelocity * deltaTime;

    const auto& componentNames = owner->listComponentNames();
    for (const std::string& name : componentNames) {
      if (auto* component = owner->getComponent(name)) {
        if (auto* rotatable = dynamic_cast<Project::Interfaces::Rotatable*>(component)) {
          if (auto* box = dynamic_cast<BoundingBoxComponent*>(rotatable)) {
            box->setRotationEnabled(rotationEnabled);
          } else if (auto* gfx = dynamic_cast<GraphicsComponent*>(rotatable)) {
            gfx->setRotationEnabled(rotationEnabled);
          }
          rotatable->setEntityRotation(rotation);
        }
      }
    }

  }
}
