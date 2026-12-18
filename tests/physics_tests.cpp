#define SDL_MAIN_HANDLED
#include <algorithm>
#include <cmath>
#include <cstring>
#include <functional>
#include <iostream>
#include <limits>
#include <stdexcept>
#include <string>
#include <utility>
#include <vector>

#include "components/motion_component/MotionFunctions.h"
#include "entities/EntitiesManager.h"
#include "factories/component/ComponentsFactory.h"
#include "utilities/physics/PhysicsUtils.h"

using namespace Project::Components;
using namespace Project::Utilities;
using Project::Entities::Entity;
using Project::Entities::EntityCategory;
namespace Names = Project::Libraries::Categories::Components;

namespace {
void require(bool condition, const std::string& message) {
  if (!condition) throw std::runtime_error(message);
}

void near(float actual, float expected, float tolerance = 0.002f) {
  require(std::isfinite(actual) && std::abs(actual - expected) <= tolerance,
    "expected " + std::to_string(expected) + ", got " + std::to_string(actual));
}

OrientedBox rectangle(float x, float y, float w, float h, float angle = 0.0f) {
  OrientedBox box{{{x, y}, {x + w, y}, {x + w, y + h}, {x, y + h}}};
  const float cosine = std::cos(angle), sine = std::sin(angle);
  for (auto& corner : box.corners) {
    const float dx = corner.x - x - w * 0.5f, dy = corner.y - y - h * 0.5f;
    corner = {x + w * 0.5f + dx * cosine - dy * sine,
      y + h * 0.5f + dx * sine + dy * cosine};
  }
  return box;
}

void translate(OrientedBox& box, SDL_FPoint offset) {
  for (auto& corner : box.corners) { corner.x += offset.x; corner.y += offset.y; }
}

struct World {
  LogsManager logs;
  ConfigReader config{logs};
  Project::Handlers::ResourcesHandler resources{logs};
  Project::Assets::AssetsManager assets{logs, resources};
  Project::Factories::ComponentsFactory factory{logs, config, resources};
  Project::Entities::EntitiesManager manager;

  std::shared_ptr<Entity> body(const std::string& id, float x, float y, float w, float h,
      bool moving = true, bool circle = false) {
    auto entity = std::make_shared<Entity>(EntityCategory::OBSTACLE, logs, factory);
    entity->setEntityName(id);
    entity->setPosition(x, y);
    auto* box = new BoundingBoxComponent(logs, nullptr, nullptr, SDL_Color{255, 255, 255, 255});
    if (circle) box->addCircle(0.0f, 0.0f, w);
    else box->addBox({0.0f, 0.0f, w, h});
    box->setEntityPosition(x, y);
    box->setSolid(true);
    box->setSurfaceType(SurfaceType::BOUNCE);
    box->setRestitution(1.0f);
    box->setFriction(0.0f);
    entity->addComponent(Names::BOUNDING_BOX_COMPONENT,
      Entity::ComponentPtr(box, [](BaseComponent* component) { delete component; }));
    if (moving) {
      auto* physics = new PhysicsComponent(logs);
      physics->setFriction(0.0f);
      physics->setDensity(0.0f);
      physics->setDamping(0.0f);
      physics->setRestitution(1.0f);
      entity->addComponent(Names::PHYSICS_COMPONENT,
        Entity::ComponentPtr(physics, [](BaseComponent* component) { delete component; }));
    }
    manager.addEntity(entity, id);
    return entity;
  }

  void step(float dt = 1.0f / 60.0f) { manager.getPhysicsSystem().update(dt); }
};
}

int main() {
  SDL_SetMainReady();
  World world;
  using Test = std::pair<std::string, std::function<void()>>;
  const std::vector<Test> tests{
    {"box separation points outward", [] {
      auto first = rectangle(0, 0, 10, 10), second = rectangle(8, 0, 10, 10);
      const auto offset = PhysicsUtils::getOBBSnapOffset(first, second, 1, 0);
      require(offset.x < -2.0f, "separation must push the first box left");
      translate(first, offset);
      require(!PhysicsUtils::checkCollision(first, second), "boxes still overlap after separation");
      const auto separated = PhysicsUtils::getOBBSnapOffset(first, second, 1, 0);
      near(separated.x, 0); near(separated.y, 0);
    }},
    {"contained and rotated boxes separate", [] {
      for (float angle : {0.0f, 0.4f, 1.1f}) {
        auto first = rectangle(4, 4, 2, 2, angle), second = rectangle(0, 0, 10, 10, angle);
        translate(first, PhysicsUtils::getOBBSnapOffset(first, second, 0, 0));
        require(!PhysicsUtils::checkCollision(first, second), "contained box remains inside obstacle");
      }
    }},
    {"circle inside a rectangle exits fully", [] {
      Circle circle{5, 5, 2};
      const SDL_FRect box{0, 0, 10, 10};
      const auto offset = PhysicsUtils::getCircleRectSnapOffset(circle, box, 0, 0);
      circle.x += offset.x; circle.y += offset.y;
      require(!PhysicsUtils::checkCollision(box, circle), "contained circle remains inside rectangle");
    }},
    {"circles contact rotated geometry", [] {
      auto box = rectangle(0, 0, 10, 2, 0.785398163f);
      Circle circle{5, 1, 0.5f};
      require(PhysicsUtils::checkCollision(circle, box), "circle at box center must overlap");
      const auto offset = PhysicsUtils::getCircleOBBSnapOffset(circle, box, 0, 0);
      circle.x += offset.x; circle.y += offset.y;
      require(!PhysicsUtils::checkCollision(circle, box), "circle remains inside rotated box");
      require(!PhysicsUtils::checkCollision(Circle{1, 4, 0.2f}, box), "AABB corner is not rotated geometry");
    }},
    {"wall response preserves tangential motion", [&] {
      BoundingBoxComponent box(world.logs, nullptr, nullptr, SDL_Color{});
      float vx = 10, vy = 3;
      box.handleSurfaceInteraction(SurfaceType::BOUNCE, nullptr, {-1, 0}, 0.5f, 0, vx, vy);
      near(vx, -5); near(vy, 3);
      box.handleSurfaceInteraction(SurfaceType::BOUNCE, nullptr, {-1, 0}, 0.5f, 0, vx, vy);
      near(vx, -5); near(vy, 3);
      vx = 10;
      box.handleSurfaceInteraction(SurfaceType::REST, nullptr, {-1, 0}, 1, 0, vx, vy);
      near(vx, 0); near(vy, 3);
    }},
    {"oblique wall bounce follows the contact normal", [] {
      Velocity moving{10, 0}, stationary{};
      PhysicsUtils::resolveImpulse(moving, stationary, {1, 1}, 1, 0, 1, 0);
      near(moving.x, 0); near(moving.y, -10);
      near(std::hypot(moving.x, moving.y), 10);
    }},
    {"elastic unequal masses conserve momentum and energy", [] {
      Velocity first{10, 3}, second{};
      PhysicsUtils::resolveImpulse(first, second, {1, 0}, 0.5f, 1, 1, 0);
      near(2 * first.x + second.x, 20);
      near(2 * first.x * first.x + second.x * second.x, 200);
      near(first.y, 3); near(second.y, 0);
      Velocity fixed{2, 0}, other{-2, 0};
      PhysicsUtils::resolveImpulse(fixed, other, {1, 0}, 0, 0, 1, 1);
      near(fixed.x, 2); near(other.x, -2);
    }},
    {"friction slows contact without reversing it", [] {
      Velocity moving{10, 3}, wall{};
      PhysicsUtils::resolveImpulse(moving, wall, {1, 0}, 1, 0, 0, 0.2f);
      near(moving.x, 0); near(moving.y, 1);
    }},
    {"drag is independent of timestep and direction", [] {
      Velocity single{60, 80}, split = single;
      PhysicsUtils::applyResistance(single, 2, 0.7f, false, 1);
      for (int i = 0; i < 100; ++i) PhysicsUtils::applyResistance(split, 2, 0.7f, false, 0.01f);
      near(single.x, split.x); near(single.y, split.y);
      near(single.y / single.x, 4.0f / 3.0f);
      PhysicsUtils::applyResistance(single, 1000, 0, false, 1);
      near(single.x, 0); near(single.y, 0);
    }},
    {"zero timestep keeps pending forces and zero mass is finite", [] {
      Velocity velocity{}, acceleration{1, 0}, force{10, 0};
      PhysicsUtils::applyForces(velocity, acceleration, force, 1, 0);
      near(force.x, 10); near(acceleration.x, 1);
      PhysicsUtils::applyForces(velocity, acceleration, force, 0, 0.5f);
      near(velocity.x, 0.5f); near(velocity.y, 0);
    }},
    {"force acts for the full update duration", [&] {
      PhysicsComponent single(world.logs), split(world.logs);
      single.setFriction(0); single.setDensity(0); single.setMass(2);
      split.setFriction(0); split.setDensity(0); split.setMass(2);
      single.applyForce(60, 0); single.update(0); single.update(0.1f);
      for (int i = 0; i < 6; ++i) { split.applyForce(60, 0); split.update(1.0f / 60.0f); }
      near(single.getVelocityX(), 3); near(single.getVelocityX(), split.getVelocityX());
    }},
    {"Lua gravity and drag settings take effect", [&] {
      LuaStateWrapper lua(world.logs);
      require(lua.loadScriptFromString("body = {gravity=true, gravity_scale=2, density=0.7, friction=0}"), "Lua setup failed");
      PhysicsComponent component(world.logs);
      component.build(lua, "body");
      require(component.isGravityEnabled(), "gravity flag was ignored");
      near(component.getDensity(), 0.7f);
      component.setDensity(0); component.setMass(10); component.update(0.1f);
      near(component.getVelocityY(), 1.962f);
    }},
    {"diagonal input has the same speed and opposing keys cancel", [&] {
      MotionComponent motion(world.logs, nullptr, 100);
      float x = 0, y = 0;
      MotionFunctions::handleStandard(&motion, x, y, false, true, true, false, 1.0f / 60.0f, true);
      near(std::hypot(x, y), 100);
      MotionFunctions::handleStandard(&motion, x, y, true, true, true, true, 1.0f / 60.0f, true);
      near(x, 0); near(y, 0);
      motion.setAccelerationEnabled(true); motion.setAcceleration(50);
      MotionFunctions::handleStandard(&motion, x, y, false, true, true, false, 0.1f, true);
      near(std::hypot(x, y), 5);
    }},
    {"script turning stops on release and braking stops angular motion", [&] {
      auto body = world.body("player", 0, 0, 32, 32);
      body->getBoundingBoxComponent()->setRotationEnabled(true);
      auto* motion = new MotionComponent(world.logs, nullptr);
      body->addComponent(Names::MOTION_COMPONENT,
        Entity::ComponentPtr(motion, [](BaseComponent* component) { delete component; }));
      auto* physics = body->getPhysicsComponent();
      motion->turn(90, false);
      motion->update(1.0f / 60.0f); world.step();
      require(physics->getRotation() > 0, "held turn did not rotate");
      const float facing = physics->getRotation();
      for (int i = 0; i < 120; ++i) { motion->update(1.0f / 60.0f); world.step(); }
      near(physics->getRotation(), facing); near(physics->getAngularVelocity(), 0);
      physics->setVelocity(10, 0);
      motion->turn(90, true); motion->setBrakePower(1); motion->brake();
      motion->update(1.0f / 60.0f); world.step();
      near(physics->getRotation(), facing); near(physics->getAngularVelocity(), 0);
      near(physics->getVelocityX(), 0);
      // Motion must preserve angular velocity supplied directly by physics.
      physics->setAngularVelocity(30); motion->update(1.0f / 60.0f);
      near(physics->getAngularVelocity(), 30);
    }},
    {"vision centers regardless of attachment order and follows current physics", [&] {
      auto body = std::make_shared<Entity>(EntityCategory::OBSTACLE, world.logs, world.factory);
      body->setPosition(100, 100);
      auto* vision = new VisionComponent(nullptr, world.logs);
      vision->setShape(VisionShape::CONE); vision->setRadius(50); vision->setAngle(60); vision->setRayCount(6);
      body->addComponent("VisionCone",
        Entity::ComponentPtr(vision, [](BaseComponent* component) { delete component; }));
      auto* box = new BoundingBoxComponent(world.logs, nullptr, nullptr, SDL_Color{});
      box->addBox({8, 4, 32, 20}); box->setEntityPosition(100, 100); box->setSolid(true);
      body->addComponent(Names::BOUNDING_BOX_COMPONENT,
        Entity::ComponentPtr(box, [](BaseComponent* component) { delete component; }));
      auto* physics = new PhysicsComponent(world.logs);
      physics->setFriction(0); physics->setDensity(0); physics->setRotationEnabled(true);
      physics->setVelocity(60, 0); physics->setAngularVelocity(90);
      body->addComponent(Names::PHYSICS_COMPONENT,
        Entity::ComponentPtr(physics, [](BaseComponent* component) { delete component; }));
      world.manager.addEntity(body, "player");
      world.manager.update(1.0f / 60.0f);
      require(vision->getRayEndpoints().size() == 7, "cone must include both boundaries");
      const auto ray = vision->getRayEndpoints()[3];
      const float angle = physics->getRotation() * Project::Libraries::Constants::DEG_TO_RAD;
      near(ray.x, body->getX() + 24 + 50 * std::cos(angle));
      near(ray.y, body->getY() + 14 + 50 * std::sin(angle));
      auto wall = world.body("wall", 160, 80, 5, 80, false);
      vision->setEntityRotation(0); vision->update(0);
      require(vision->canSee(wall.get()), "vision did not acquire manager after attachment");
      near(vision->getRayEndpoints()[3].x, 160);
      wall->setActive(false); vision->update(0);
      require(!vision->canSee(wall.get()), "inactive wall still blocks vision");
      vision->setShape(VisionShape::CIRCLE); vision->setRayCount(0); vision->update(0);
      require(vision->getRayEndpoints().size() == 3, "invalid ray count was not bounded");
      vision->setShape(VisionShape::CONE); vision->setAngle(0); vision->update(0);
      require(vision->getRayEndpoints().empty(), "zero angle should not cast rays");
    }},
    {"vision clips against circles and rotated rectangles", [&] {
      auto body = world.body("player", 0, 0, 10, 10);
      auto* vision = new VisionComponent(nullptr, world.logs);
      vision->setShape(VisionShape::CONE); vision->setAngle(60); vision->setRayCount(6); vision->setRadius(100);
      body->addComponent("VisionCone",
        Entity::ComponentPtr(vision, [](BaseComponent* component) { delete component; }));
      // Register components before the manager indexes them.
      world.manager.reset(); world.manager.addEntity(body, "player");
      auto circle = world.body("circle", 30, 5, 5, 0, false, true);
      vision->update(0); near(vision->getRayEndpoints()[3].x, 25);
      require(vision->canSee(circle.get()), "circle not detected by rays");
      circle->setActive(false);
      auto wall = world.body("wall", 25, 0, 10, 10, false);
      wall->getBoundingBoxComponent()->setRotationEnabled(true);
      wall->getBoundingBoxComponent()->setRotation(45);
      vision->update(0);
      near(vision->getRayEndpoints()[3].x, 30 - std::sqrt(50.0f));
      const auto colliderRays = vision->getRayEndpoints();
      auto* graphics = new GraphicsComponent(nullptr, &world.resources, world.assets, world.logs);
      graphics->setPosition(25, 0, 10, 10); graphics->setRotationEnabled(true);
      graphics->setRotation(45); graphics->setOccluder(true);
      wall->addComponent(Names::GRAPHICS_COMPONENT,
        Entity::ComponentPtr(graphics, [](BaseComponent* component) { delete component; }));
      world.manager.removeEntity("wall"); world.manager.addEntity(wall, "wall");
      vision->update(0);
      for (size_t i = 0; i < colliderRays.size(); ++i) {
        near(vision->getRayEndpoints()[i].x, colliderRays[i].x);
        near(vision->getRayEndpoints()[i].y, colliderRays[i].y);
      }
      wall->setActive(false); vision->update(0);
      near(vision->getRayEndpoints()[3].x, 105);
      wall->setActive(true); wall->getBoundingBoxComponent()->setSolid(false);
      vision->update(0);
      require(vision->canSee(wall.get()), "graphics-only occluder has no owning entity");
    }},
    {"overlapping vision masks preserve reveals in either draw order", [&] {
      auto* surface = SDL_CreateRGBSurfaceWithFormat(0, 160, 160, 32, SDL_PIXELFORMAT_RGBA32);
      require(surface != nullptr, SDL_GetError());
      auto* renderer = SDL_CreateSoftwareRenderer(surface);
      require(renderer != nullptr, SDL_GetError());
      VisionComponent circle(renderer, world.logs), cone(renderer, world.logs);
      circle.setShape(VisionShape::CIRCLE); circle.setRadius(50); circle.setRayCount(64);
      cone.setShape(VisionShape::CONE); cone.setRadius(75); cone.setAngle(60); cone.setRayCount(64);
      circle.setEntityPosition(80, 80); cone.setEntityPosition(80, 80);
      circle.setRevealDarkness(true); cone.setRevealDarkness(true);
      circle.update(1); cone.update(1);
      auto pixel = [&](int x, int y) {
        Uint32 value;
        const auto* row = static_cast<Uint8*>(surface->pixels) + y * surface->pitch;
        std::memcpy(&value, row + x * 4, sizeof(value));
        Uint8 r, g, b, a; SDL_GetRGBA(value, surface->format, &r, &g, &b, &a);
        return static_cast<int>(r);
      };
      for (bool reverse : {false, true}) {
        SDL_SetRenderDrawColor(renderer, 64, 64, 64, 255); SDL_RenderClear(renderer);
        SDL_SetRenderDrawBlendMode(renderer, SDL_BLENDMODE_NONE);
        if (reverse) { cone.renderMask(renderer); circle.renderMask(renderer); }
        else { circle.renderMask(renderer); cone.renderMask(renderer); }
        SDL_RenderPresent(renderer);
        require(pixel(125, 80) > 245, "circle edge darkened the cone interior");
        require(pixel(80, 80) > 245, "center is not fully revealed");
        require(pixel(20, 80) == 64, "outside mask lost ambient darkness");
        require(pixel(80, 125) > 64 && pixel(80, 125) < 245, "circle fade did not blend with ambient");
        SDL_BlendMode mode; SDL_GetRenderDrawBlendMode(renderer, &mode);
        require(mode == SDL_BLENDMODE_NONE, "mask did not restore renderer blend mode");
      }
      auto* mask = SDL_CreateTexture(renderer, SDL_PIXELFORMAT_RGBA8888, SDL_TEXTUREACCESS_TARGET, 160, 160);
      require(mask != nullptr, SDL_GetError());
      SDL_SetTextureBlendMode(mask, SDL_BLENDMODE_MOD);
      SDL_SetRenderTarget(renderer, mask);
      SDL_SetRenderDrawColor(renderer, 64, 64, 64, 255); SDL_RenderClear(renderer);
      circle.renderMask(renderer); cone.renderMask(renderer);
      SDL_SetRenderTarget(renderer, nullptr);
      SDL_SetRenderDrawColor(renderer, 200, 150, 100, 255); SDL_RenderClear(renderer);
      SDL_RenderCopy(renderer, mask, nullptr, nullptr); SDL_RenderPresent(renderer);
      require(pixel(125, 80) >= 195, "revealed scene lost its original brightness");
      require(pixel(20, 80) >= 49 && pixel(20, 80) <= 51, "ambient mask did not darken scene");
      SDL_DestroyTexture(mask);
      circle.setActive(false);
      SDL_SetRenderDrawColor(renderer, 64, 64, 64, 255); SDL_RenderClear(renderer);
      circle.renderMask(renderer); SDL_RenderPresent(renderer);
      require(pixel(80, 80) == 64, "inactive vision still reveals darkness");
      SDL_DestroyRenderer(renderer); SDL_FreeSurface(surface);
    }},
    {"fast small body cannot cross a thin wall", [&] {
      auto body = world.body("body", 0, 0, 0.5f, 0.5f);
      auto wall = world.body("wall", 6, -10, 0.2f, 20, false);
      wall->getBoundingBoxComponent()->setSurfaceType(SurfaceType::REST);
      body->getPhysicsComponent()->setVelocity(800, 0);
      world.step();
      require(body->getX() > 5.4f && body->getX() <= 5.501f, "body crossed or failed to reach thin wall");
      near(body->getPhysicsComponent()->getVelocityX(), 0);
    }},
    {"wall bounce uses the remaining movement time", [&] {
      auto body = world.body("body", 0, 0, 1, 1);
      world.body("wall", 6, -10, 1, 30, false);
      body->getPhysicsComponent()->setVelocity(600, 120);
      world.step();
      near(body->getPhysicsComponent()->getVelocityX(), -600);
      near(body->getPhysicsComponent()->getVelocityY(), 120);
      near(body->getY(), 2);
      require(body->getX() < 1, "bounce discarded the rest of the frame");
    }},
    {"circle proxies do not introduce square corner collisions", [&] {
      auto circle = world.body("circle", 0, 0, 1, 0, true, true);
      circle->getBoundingBoxComponent()->setUseProxy(true);
      world.body("wall", 0.8f, 0.8f, 0.2f, 0.2f, false);
      world.step();
      near(circle->getX(), 0); near(circle->getY(), 0);
    }},
    {"rotated collision separates along actual geometry", [&] {
      auto circle = world.body("circle", 5, 1, 0.5f, 0, true, true);
      auto wall = world.body("wall", 0, 0, 10, 2, false);
      wall->getBoundingBoxComponent()->setRotationEnabled(true);
      wall->getBoundingBoxComponent()->setRotation(45);
      world.step();
      require(!PhysicsUtils::checkCollision(circle->getBoundingBoxComponent()->getCircles()[0],
        wall->getBoundingBoxComponent()->getOrientedBoxes()[0]), "circle still intersects rotated box");
    }},
    {"overlap correction follows inverse mass", [&] {
      auto first = world.body("first", 0, 0, 2, 2);
      auto second = world.body("second", 1.5f, 0, 2, 2);
      first->getPhysicsComponent()->setMass(1);
      second->getPhysicsComponent()->setMass(3);
      world.step();
      const float firstMovement = -first->getX(), secondMovement = second->getX() - 1.5f;
      near(firstMovement / secondMovement, 3);
      require(!PhysicsUtils::checkCollision(first->getBoundingBoxComponent()->getBoxes()[0],
        second->getBoundingBoxComponent()->getBoxes()[0]), "dynamic overlap remains unresolved");
    }},
    {"kinematic bodies keep prescribed velocity", [&] {
      auto first = world.body("first", 0, 0, 1, 1);
      auto second = world.body("second", 0.9f, 0, 1, 1);
      first->getPhysicsComponent()->setKinematic(true);
      first->getPhysicsComponent()->setVelocity(10, 0);
      first->getPhysicsComponent()->resolveCollisionWith(second->getPhysicsComponent(), 1, {1, 0});
      near(first->getPhysicsComponent()->getVelocityX(), 10);
      near(second->getPhysicsComponent()->getVelocityX(), 20);
    }},
    {"trigger fires once without slowing movement", [&] {
      auto body = world.body("body", 0, 0, 0.5f, 0.5f);
      auto trigger = world.body("trigger", 3, -1, 1, 3, false);
      auto* box = trigger->getBoundingBoxComponent();
      box->setSolid(false); box->setSurfaceType(SurfaceType::TRIGGER_EVENT);
      require(trigger->getLuaStateWrapper().loadScriptFromString("hits=0; function onTrigger() hits=hits+1 end"), "Lua trigger setup failed");
      body->getPhysicsComponent()->setVelocity(600, 0);
      world.step();
      near(body->getX(), 10); near(body->getPhysicsComponent()->getVelocityX(), 600);
      near(trigger->getLuaStateWrapper().getGlobalNumber("hits"), 1);
    }},
    {"destroy callbacks do not invalidate physics iteration", [&] {
      auto doomed = world.body("a-doomed", 0, 0, 1, 1);
      auto survivor = world.body("b-survivor", 0, 10, 1, 1);
      world.body("wall", 3, -1, 1, 3, false);
      doomed->getBoundingBoxComponent()->setSolid(false);
      doomed->getBoundingBoxComponent()->setSurfaceType(SurfaceType::DESTROY_ON_HIT);
      doomed->getPhysicsComponent()->setVelocity(600, 0);
      survivor->getPhysicsComponent()->setVelocity(600, 0);
      std::weak_ptr<Entity> weak = doomed;
      doomed.reset();
      world.step();
      require(!world.manager.hasEntity("a-doomed"), "destroy callback did not remove entity");
      near(survivor->getX(), 10);
      world.step();
      require(weak.expired(), "removed collider was retained after rebuilding the index");
      world.manager.getPhysicsSystem().clear();
      require(world.manager.getPhysicsSystem().getBVH().query({-100, -100, 200, 200}).empty(), "clear retained stale colliders");
    }},
    {"physics ignores inactive bodies and disabled colliders", [&] {
      auto body = world.body("body", 0, 0, 1, 1);
      auto wall = world.body("wall", 3, -1, 1, 3, false);
      body->setActive(false); body->getPhysicsComponent()->setVelocity(600, 0);
      world.step(); near(body->getX(), 0);
      body->setActive(true); wall->getBoundingBoxComponent()->setActive(false);
      world.step(); near(body->getX(), 10);
    }},
    {"resting contacts stay stable under gravity", [&] {
      auto body = world.body("body", 0, 4, 1, 1);
      auto floor = world.body("floor", -10, 5, 20, 1, false);
      floor->getBoundingBoxComponent()->setSurfaceType(SurfaceType::REST);
      body->getPhysicsComponent()->setGravityEnabled(true);
      for (int i = 0; i < 300; ++i) {
        world.step();
        near(body->getY(), 4, 0.003f);
        near(body->getPhysicsComponent()->getVelocityY(), 0);
      }
    }},
    {"corner contacts resolve both walls", [&] {
      auto body = world.body("body", 0, 0, 1, 1);
      auto vertical = world.body("vertical", 3, -10, 1, 30, false);
      auto horizontal = world.body("horizontal", -10, 3, 30, 1, false);
      vertical->getBoundingBoxComponent()->setSurfaceType(SurfaceType::REST);
      horizontal->getBoundingBoxComponent()->setSurfaceType(SurfaceType::REST);
      body->getPhysicsComponent()->setVelocity(600, 600);
      world.step();
      near(body->getX(), 2); near(body->getY(), 2);
      near(body->getPhysicsComponent()->getVelocityX(), 0);
      near(body->getPhysicsComponent()->getVelocityY(), 0);
    }},
    {"registration order does not change collision results", [&] {
      auto simulate = [&](bool reversed) {
        world.manager.reset();
        std::shared_ptr<Entity> first, second;
        if (reversed) second = world.body("second", 2, 0, 1, 1);
        first = world.body("first", 0, 0, 1, 1);
        if (!reversed) second = world.body("second", 2, 0, 1, 1);
        first->getPhysicsComponent()->setVelocity(120, 0);
        world.step();
        near(first->getPhysicsComponent()->getVelocityX(), 0);
        near(second->getPhysicsComponent()->getVelocityX(), 120);
        return std::vector<float>{first->getX(), second->getX()};
      };
      const auto first = simulate(false), second = simulate(true);
      near(first[0], second[0]); near(first[1], second[1]);
    }},
    {"movement and coasting are consistent across frame sizes", [&] {
      auto simulate = [&](float dt, int steps) {
        world.manager.reset();
        auto body = world.body("body", 0, 0, 1, 1);
        body->getPhysicsComponent()->setVelocity(60, 80);
        body->getPhysicsComponent()->setDensity(0.5f);
        for (int i = 0; i < steps; ++i) world.step(dt);
        return std::vector<float>{body->getX(), body->getY(), body->getPhysicsComponent()->getVelocityX()};
      };
      const auto at60 = simulate(1.0f / 60.0f, 60), at30 = simulate(1.0f / 30.0f, 30);
      near(at60[0], at30[0]); near(at60[1], at30[1]); near(at60[2], at30[2]);
      MotionComponent motion(world.logs, nullptr);
      motion.setAccelerationEnabled(true); motion.setFriction(10);
      float x = 60, y = 80;
      MotionFunctions::handleStandard(&motion, x, y, false, false, false, false, 1, true);
      near(x, 54); near(y, 72);
    }},
    {"polygon-only colliders retain proxy collision support", [&] {
      auto body = world.body("body", 0, 0, 1, 1);
      auto wall = world.body("wall", 3, -1, 1, 3, false);
      auto* box = wall->getBoundingBoxComponent();
      box->clearShapes();
      box->addPolygon({{0, 0}, {1, 0}, {1, 3}, {0, 3}});
      box->setUseProxy(true); box->setRotationEnabled(true);
      box->setSurfaceType(SurfaceType::REST);
      body->getPhysicsComponent()->setVelocity(600, 0);
      world.step(); near(body->getX(), 2);
      near(body->getPhysicsComponent()->getVelocityX(), 0);
    }},
    {"solid triggers block movement and notify their own entity", [&] {
      auto body = world.body("body", 0, 0, 1, 1);
      auto trigger = world.body("trigger", 3, -1, 1, 3, false);
      trigger->getBoundingBoxComponent()->setSurfaceType(SurfaceType::TRIGGER_EVENT);
      require(trigger->getLuaStateWrapper().loadScriptFromString("hits=0; function onTrigger() hits=hits+1 end"), "Lua trigger setup failed");
      body->getPhysicsComponent()->setVelocity(600, 0);
      world.step(); near(body->getX(), 2);
      near(body->getPhysicsComponent()->getVelocityX(), 0);
      near(trigger->getLuaStateWrapper().getGlobalNumber("hits"), 1);
    }},
    {"moving ghost surfaces pass through other bodies", [&] {
      auto body = world.body("body", 0, 0, 1, 1);
      auto ghost = world.body("ghost", 3, -1, 1, 3);
      ghost->getBoundingBoxComponent()->setSurfaceType(SurfaceType::GHOST_PASS);
      body->getPhysicsComponent()->setVelocity(600, 0);
      world.step(); near(body->getX(), 10); near(ghost->getX(), 3);
      near(body->getPhysicsComponent()->getVelocityX(), 600);
    }},
    {"scene reset during a trigger keeps callback objects alive", [&] {
      auto body = world.body("body", 0, 0, 1, 1);
      auto trigger = world.body("trigger", 3, -1, 1, 3, false);
      auto inactive = world.body("z-inactive", 0, 10, 1, 1);
      inactive->setActive(false);
      trigger->getBoundingBoxComponent()->setSolid(false);
      trigger->getBoundingBoxComponent()->setSurfaceType(SurfaceType::TRIGGER_EVENT);
      trigger->registerLuaFunction("onTrigger", [](lua_State* state) -> int {
        auto* fixture = static_cast<World*>(lua_touserdata(state, lua_upvalueindex(1)));
        fixture->manager.reset();
        return 0;
      }, &world);
      body->getPhysicsComponent()->setVelocity(600, 0);
      std::weak_ptr<Entity> weakBody = body, weakTrigger = trigger, weakInactive = inactive;
      body.reset(); trigger.reset(); inactive.reset();
      world.step();
      require(weakBody.expired() && weakTrigger.expired() && weakInactive.expired(), "scene reset retained obsolete entities");
      require(world.manager.count() == 0, "reset did not clear the scene");
    }}
  };
  int failed = 0;
  for (const auto& [name, test] : tests) {
    world.manager.reset();
    try { test(); std::cout << "[PASS] " << name << '\n'; }
    catch (const std::exception& error) { ++failed; std::cerr << "[FAIL] " << name << ": " << error.what() << '\n'; }
  }
  std::cout << tests.size() - failed << '/' << tests.size() << " physics tests passed\n";
  return failed == 0 ? 0 : 1;
}
