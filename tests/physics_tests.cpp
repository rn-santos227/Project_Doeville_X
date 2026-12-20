#define SDL_MAIN_HANDLED
#include <algorithm>
#include <chrono>
#include <cmath>
#include <cstring>
#include <filesystem>
#include <fstream>
#include <functional>
#include <iostream>
#include <limits>
#include <stdexcept>
#include <string>
#include <utility>
#include <vector>

#include "components/behavior_component/BehaviorComponent.h"
#include "components/motion_component/MotionFunctions.h"
#include "entities/EntitiesManager.h"
#include "factories/component/ComponentsFactory.h"
#include "states/GameState.h"
#include "utilities/navigation/Pathfinding.h"
#include "utilities/physics/PhysicsUtils.h"
#include "utilities/physics/Raycast.h"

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

struct LuaFixture {
  std::filesystem::path path;

  LuaFixture(const std::string& suffix, const std::string& content) {
    const auto unique = std::chrono::steady_clock::now().time_since_epoch().count();
    path = std::filesystem::path("cache") / ("behavior-test-" + std::to_string(unique) + suffix);
    std::filesystem::create_directories(path.parent_path());
    std::ofstream file(path);
    require(static_cast<bool>(file << content), "could not write Lua test fixture");
  }

  ~LuaFixture() {
    std::error_code ignored;
    std::filesystem::remove(path, ignored);
  }
};

const BehaviorMemory& attachLuaBehavior(Entity& entity, const std::string& script, const std::string& settings) {
  const LuaFixture definition(".entity.lua", "components = { AI = { component = 'BehaviorComponent', script_path = '" +
    script + "', settings = " + settings + " } }");
  require(entity.attachLuaScript(definition.path.generic_string()), "could not load the Lua entity definition");
  auto* component = dynamic_cast<BehaviorComponent*>(entity.getComponent("AI"));
  require(component != nullptr, "the entity factory path should attach the behavior component");
  return component->getMemory();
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

  BehaviorComponent& attachBehavior(Entity& entity, const NativeBehavior& behavior) {
    auto* component = new BehaviorComponent(logs);
    component->setNativeBehavior(behavior);
    entity.addComponent(Names::BEHAVIOR_COMPONENT,
      Entity::ComponentPtr(component, [](BaseComponent* ptr) { delete ptr; }));
    return *component;
  }

  const BehaviorMemory& attachInvestigator(Entity& entity) {
    entity.addComponent(Names::MOTION_COMPONENT, Entity::ComponentPtr(
      new MotionComponent(logs, nullptr, 16.0f), [](BaseComponent* component) { delete component; }));
    return attachBehavior(entity, makeInvestigateEventsBehavior()).getMemory();
  }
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
    {"contacts and triggers require both collision masks", [&] {
      auto body = world.body("body", 0, 0, 0.5f, 0.5f);
      auto trigger = world.body("trigger", 2, -1, 1, 3, false);
      auto excluded = world.body("excluded-wall", 4, -1, 1, 3, false);
      auto wall = world.body("wall", 8, -1, 1, 3, false);
      body->getBoundingBoxComponent()->setCollisionMask(collisionLayerBit(3) | collisionLayerBit(32));
      excluded->getBoundingBoxComponent()->setCollisionLayer(3);
      excluded->getBoundingBoxComponent()->setCollisionMask(collisionLayerBit(3));
      wall->getBoundingBoxComponent()->setCollisionLayer(32);
      auto* box = trigger->getBoundingBoxComponent();
      box->setSolid(false);
      box->setSurfaceType(SurfaceType::TRIGGER_EVENT);
      require(trigger->getLuaStateWrapper().loadScriptFromString("hits=0; function onTrigger() hits=hits+1 end"),
        "Lua trigger setup failed");
      body->getPhysicsComponent()->setVelocity(600, 0);
      world.step();
      near(trigger->getLuaStateWrapper().getGlobalNumber("hits"), 0);
      require(body->getX() > 4 && body->getX() < 8 && body->getPhysicsComponent()->getVelocityX() < 0,
        "the mover should pass the excluded wall and bounce off layer 32");
    }},
    {"raycasts use current collider shapes and query filters", [&] {
      World fixture;
      Project::States::GameState state(nullptr, fixture.logs, fixture.resources);
      state.setEntitiesManager(std::shared_ptr<Project::Entities::EntitiesManager>(&fixture.manager, [](auto*) {}));
      auto trigger = fixture.body("trigger", 2, -1, 1, 2, false);
      auto* sensor = trigger->getBoundingBoxComponent();
      sensor->setSolid(false);
      sensor->setSurfaceType(SurfaceType::TRIGGER_EVENT);
      auto circle = fixture.body("circle", 8, 0, 2, 2, false, true);
      circle->getBoundingBoxComponent()->setCollisionLayer(32);
      circle->getBoundingBoxComponent()->setCollisionMask(collisionLayerBit(4));
      auto shape = fixture.body("shape", 14, 0, 2, 2, false);
      auto* box = shape->getBoundingBoxComponent();
      box->setCollisionLayer(3);
      box->clearShapes();
      box->addCapsule({{0, 0}, {4, 0}, 1});
      auto hit = raycast(state, {0, 0}, {20, 0});
      require(hit && hit->entityId == "circle" && !hit->trigger, "default ray should hit the circle first");
      near(hit->point.x, 6);
      near(hit->normal.x, -1);
      near(hit->fraction, 0.3f);
      RaycastOptions options;
      options.includeTriggers = true;
      hit = raycast(state, {0, 0}, {20, 0}, options);
      require(hit && hit->entityId == "trigger" && hit->trigger, "opt-in ray should hit the trigger");
      options.ignoreId = "trigger";
      options.layer = 1;
      hit = raycast(state, {0, 0}, {20, 0}, options);
      require(hit && hit->entityId == "shape", "layer and ignore ID should exclude both closer targets");
      near(hit->point.x, 13);
      near(hit->normal.x, -1);
      options.mask = collisionLayerBit(32);
      require(!raycast(state, {0, 0}, {20, 0}, options), "target mask should exclude the ray's layer");
      options.layer = 4;
      hit = raycast(state, {8, 0}, {10, 0}, options);
      require(hit && hit->entityId == "circle", "ray starting inside should hit the exit at its endpoint");
      near(hit->normal.x, 1);
      near(hit->distance, 2);
      require(!raycast(state, {0, 0}, {0, 0}), "zero-length ray should miss");
      box->clearShapes();
      box->addPolygon({{0, -2}, {0, 2}, {4, 0}});
      options.mask = collisionLayerBit(3);
      hit = raycast(state, {0, 0}, {20, 0}, options);
      require(hit && hit->entityId == "shape", "ray should hit a clockwise polygon");
      near(hit->point.x, 14);
      near(hit->normal.x, -1);
      box->clearShapes();
      box->addBox({0, 0, 4, 2});
      box->setRotationEnabled(true);
      box->setRotation(90);
      hit = raycast(state, {0, 0}, {20, 0}, options);
      require(hit && hit->entityId == "shape", "ray should hit the rotated box");
      near(hit->point.x, 15);
      near(hit->normal.x, -1);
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
    {"native behavior shares its rules and keeps separate entity state", [&] {
      const NativeBehavior followOrRetreat = [] {
        return [home = std::optional<SDL_FPoint>{}, retreating = false](const BehaviorContext& context) mutable -> MovementIntent {
          const auto target = context.observeEntity("target", 200.0f);
          if (!target) {
            home.reset();
            retreating = false;
            return {};
          }
          if (!home && target->visiblePosition) {
            const auto position = context.getPosition();
            home = SDL_FPoint{position.x - 10.0f, position.y};
          }
          if (home && context.getNumericValue("health").value_or(100.0f) < 25.0f) retreating = true;
          if (retreating) return {home};
          return {target->visiblePosition};
        };
      };
      auto addBehavior = [&](Entity& entity) {
        auto* behavior = new BehaviorComponent(world.logs);
        behavior->setNativeBehavior(followOrRetreat);
        entity.addComponent(Names::BEHAVIOR_COMPONENT,
          Entity::ComponentPtr(behavior, [](BaseComponent* component) { delete component; }));
      };
      auto prepareActor = [&](Entity& entity) {
        entity.addComponent(Names::MOTION_COMPONENT, Entity::ComponentPtr(
          new MotionComponent(world.logs, nullptr, 60.0f), [](BaseComponent* component) { delete component; }));
        auto* numeric = new NumericComponent(world.logs);
        numeric->setLimit("health", 100.0f);
        numeric->setValue("health", 100.0f);
        entity.addComponent(Names::NUMERIC_COMPONENT,
          Entity::ComponentPtr(numeric, [](BaseComponent* component) { delete component; }));
        addBehavior(entity);
        return numeric;
      };
      auto first = world.body("first", 0, 0, 1, 1);
      auto second = world.body("second", 0, 12, 1, 1);
      auto target = world.body("target", 100, 0, 1, 1, false);
      auto* firstHealth = prepareActor(*first);
      prepareActor(*second);
      const auto tick = [&] { world.manager.update(1.0f / 60.0f); };

      tick();
      require(first->getX() > 0.9f && second->getX() > 0.9f, "both actors should approach the visible target");

      world.body("wall", 18, -1, 2, 2, false);
      const float firstBeforeWall = first->getX();
      const float secondBeforeWall = second->getX();
      tick();
      near(first->getX(), firstBeforeWall);
      require(second->getX() > secondBeforeWall + 0.9f, "wall should occlude only the first actor");

      firstHealth->setValue("health", 10.0f);
      const float secondBeforeRetreat = second->getX();
      tick();
      tick();
      require(first->getX() < firstBeforeWall - 1.9f, "wounded actor should retreat even after losing sight");
      require(second->getX() > secondBeforeRetreat + 1.8f, "the other actor should not inherit the retreat state");

      world.manager.removeEntity("target");
      const float firstBeforeDespawn = first->getX();
      const float secondBeforeDespawn = second->getX();
      tick();
      near(first->getX(), firstBeforeDespawn);
      near(second->getX(), secondBeforeDespawn);

      target = world.body("target", 100, 0, 1, 1, false);
      addBehavior(*second);
      tick();
      require(second->getX() > secondBeforeDespawn + 0.9f, "the replacement behavior should run");
      require(world.manager.getComponentArray(ComponentType::BEHAVIOR).size() == 2, "replacement must not leave stale registrations");
      second->removeComponent(Names::BEHAVIOR_COMPONENT);
      const float secondBeforeRemoval = second->getX();
      tick();
      near(second->getX(), secondBeforeRemoval);
      require(world.manager.getComponentArray(ComponentType::BEHAVIOR).size() == 1, "removal must deregister the behavior");
    }},
    {"native behavior receives movement feedback from the simulation", [&] {
      auto actor = world.body("actor", 0, 0, 1, 1);
      actor->addComponent(Names::MOTION_COMPONENT, Entity::ComponentPtr(
        new MotionComponent(world.logs, nullptr, 60.0f), [](BaseComponent* component) { delete component; }));
      auto wall = world.body("wall", 3, -1, 1, 3, false);
      wall->getBoundingBoxComponent()->setSurfaceType(SurfaceType::REST);
      MovementStatus status = MovementStatus::Idle;
      SDL_FPoint goal{10.0f, 0.0f};
      auto* behavior = new BehaviorComponent(world.logs);
      behavior->setNativeBehavior([&] {
        return [&](const BehaviorContext& context) -> MovementIntent {
          status = context.getMovementStatus();
          return {goal};
        };
      });
      actor->addComponent(Names::BEHAVIOR_COMPONENT,
        Entity::ComponentPtr(behavior, [](BaseComponent* component) { delete component; }));
      for (int frame = 0; frame < 5; ++frame) world.manager.update(1.0f / 60.0f);
      near(actor->getX(), 2.0f);
      require(status == MovementStatus::Blocked, "the behavior should learn that the actor made no progress");

      world.manager.removeEntity("wall");
      goal.x = 2.5f;
      world.manager.update(1.0f / 60.0f);
      near(actor->getX(), goal.x);
      world.manager.update(1.0f / 60.0f);
      require(status == MovementStatus::Arrived, "the behavior should learn that the actor reached its goal");
    }},
    {"behavior memory keeps facts scoped by state and target", [] {
      BehaviorMemory memory;
      const BehaviorMemory::Key route{"patrol", "waypoint", {}};
      const BehaviorMemory::Key scout{"patrol", "confidence", "scout"};
      const BehaviorMemory::Key guard{"patrol", "confidence", "guard"};
      const BehaviorMemory::Key investigate{"investigate", "confidence", "scout"};

      require(memory.remember(route, std::string("north_gate"), 5.0), "state facts should support string values");
      require(memory.remember(scout, 0.5f, 1.0), "target facts should support numeric values");
      require(memory.remember(guard, 0.25f, 1.0), "the same fact can be recorded for another target");
      require(memory.remember(investigate, true, 2.0), "another state can record its own fact for the same target");

      require(memory.remember(scout, 0.75f, 3.0), "a new observation should replace the old fact");
      require(!memory.remember(scout, 0.0f, 0.0), "an invalid lifetime should leave the previous fact intact");
      near(std::get<float>(memory.recall(scout).value().value), 0.75f);
      near(std::get<float>(memory.recall(guard).value().value), 0.25f);
      require(std::get<bool>(memory.recall(investigate).value().value), "facts from other states should survive an update");
      require(std::get<std::string>(memory.recall(route).value().value) == "north_gate", "state-only facts should be accessible");
      memory.forget(scout);
      require(!memory.recall(scout) && memory.recall(guard) && memory.recall(investigate),
        "forgetting should remove only the selected fact");
    }},
    {"two actors investigate only their own remembered sighting until it expires", [&] {
      const BehaviorMemory::Key lastSeen{"tracking", "last_seen", "target"};
      const BehaviorMemory::Key investigating{"investigating", "search_started", "target"};
      const NativeBehavior investigateLastSighting = [lastSeen, investigating] {
        return [lastSeen, investigating](const BehaviorContext& context) -> MovementIntent {
          auto& memory = context.getMemory();
          const auto sighting = context.observeEntity(lastSeen.targetId, 40.0f);
          if (sighting && sighting->visiblePosition) {
            memory.remember(lastSeen, *sighting->visiblePosition, 0.125);
            return {};
          }
          if (const auto previous = memory.recall(lastSeen)) {
            memory.remember(investigating, true, 0.0625);
            return {std::get<SDL_FPoint>(previous->value)};
          }
          return {};
        };
      };
      auto attachBehavior = [&](Entity& entity) {
        entity.addComponent(Names::MOTION_COMPONENT, Entity::ComponentPtr(
          new MotionComponent(world.logs, nullptr, 32.0f), [](BaseComponent* component) { delete component; }));
        auto* component = new BehaviorComponent(world.logs);
        component->setNativeBehavior(investigateLastSighting);
        entity.addComponent(Names::BEHAVIOR_COMPONENT,
          Entity::ComponentPtr(component, [](BaseComponent* ptr) { delete ptr; }));
        return component;
      };
      auto first = world.body("first", 0, 0, 1, 1);
      auto second = world.body("second", 0, 50, 1, 1);
      auto target = world.body("target", 3, 0, 1, 1, false);
      auto* firstBehavior = attachBehavior(*first);
      auto* secondBehavior = attachBehavior(*second);
      world.body("wall", 8, -1, 1, 3, false);
      const auto tick = [&] { world.manager.update(0.0625f); };

      tick();
      near(std::get<SDL_FPoint>(firstBehavior->getMemory().recall(lastSeen).value().value).x, 3.0f);
      require(!secondBehavior->getMemory().recall(lastSeen), "an actor out of range should have no sighting");

      target->setPosition(20.0f, 0.0f);
      target->getBoundingBoxComponent()->setEntityPosition(20.0f, 0.0f);
      tick();
      near(first->getX(), 2.0f);
      near(second->getX(), 0.0f);
      const auto remembered = firstBehavior->getMemory().recall(lastSeen).value();
      near(std::get<SDL_FPoint>(remembered.value).x, 3.0f);
      require(remembered.ageSeconds == 0.0625, "a hidden target should not refresh the last sighting");
      require(firstBehavior->getMemory().recall(investigating).has_value(), "investigation should record its own state fact");
      require(!secondBehavior->getMemory().recall(investigating), "investigation memory must stay with the actor that saw the target");

      world.manager.update(0.0f);
      require(firstBehavior->getMemory().recall(lastSeen).value().ageSeconds == remembered.ageSeconds,
        "pausing simulation must not age memory");
      tick();
      near(first->getX(), 2.0f);
      require(!firstBehavior->getMemory().recall(lastSeen) && !firstBehavior->getMemory().recall(investigating),
        "expired memories should be discarded before the next decision");

      target->setPosition(3.0f, 0.0f);
      target->getBoundingBoxComponent()->setEntityPosition(3.0f, 0.0f);
      tick();
      require(firstBehavior->getMemory().recall(lastSeen).has_value(), "seeing the target again should record a fresh sighting");
      firstBehavior->setNativeBehavior(investigateLastSighting);
      require(!firstBehavior->getMemory().recall(lastSeen), "assigning a behavior should start with fresh memory");
    }},
    {"an investigator revisits queued noises and alerts after finishing its current lead", [&] {
      const auto behavior = makeInvestigateEventsBehavior();
      auto nearby = world.body("nearby", 0, 0, 1, 1);
      auto distant = world.body("distant", 60, 0, 1, 1, false);
      auto sender = world.body("sender", 0, 3, 1, 1, false);
      nearby->addComponent(Names::MOTION_COMPONENT, Entity::ComponentPtr(
        new MotionComponent(world.logs, nullptr, 16.0f), [](BaseComponent* component) { delete component; }));
      const auto& nearbyMemory = world.attachBehavior(*nearby, behavior).getMemory();
      const auto& distantMemory = world.attachBehavior(*distant, behavior).getMemory();
      auto& events = world.manager.getBehaviorSystem();
      const auto tick = [&] { world.manager.update(0.0625f); };

      require(events.emitNoise({4, 0}, 8.0f, "machinery"), "the scene should accept a valid noise");
      world.manager.update(0.0f);
      require(nearbyMemory.recallEvents().empty(), "paused simulation should leave the noise queued");
      tick();
      near(nearby->getX(), 1.0f);
      require(distantMemory.recallEvents().empty(), "an entity outside the noise radius should not hear it");

      require(events.emitNoise({8, 4}, 10.0f, "machinery"), "a second noise from the same source should be accepted");
      require(events.emitAlert(*sender, {8, 0}, 5.0f, "intruder"), "a live sender should be able to alert its neighbors");
      tick();
      near(nearby->getX(), 2.0f);
      const auto heard = nearbyMemory.recallEvents();
      require(heard.size() == 3 && heard[0].id != heard[1].id, "each noise should leave its own memory");
      require(heard[2].event.type == BehaviorEventType::Alert && heard[2].event.sourceId == "sender" &&
        heard[2].event.targetId == "intruder", "an alert should preserve both the sender and its reported target");
      require(distantMemory.recallEvents().empty(), "an entity outside the alert radius should not receive it");

      tick();
      tick();
      near(nearby->getX(), 4.0f);
      tick();
      near(nearby->getX(), 5.0f);
      near(nearby->getY(), 0.0f);
      require(nearbyMemory.recallEvents().size() == 2,
        "finishing the first investigation should remove that event and keep the two unvisited leads");

      tick();
      tick();
      tick();
      near(nearby->getX(), 8.0f);
      tick();
      near(nearby->getY(), 1.0f);
      const auto remaining = nearbyMemory.recallEvents();
      require(remaining.size() == 1 && remaining.front().id == heard[1].id,
        "after finishing the alert, the actor should investigate the older queued noise");
    }},
    {"a native alert is delivered on the next tick and expires after its sender despawns", [&] {
      auto sender = world.body("scout", 5, 10, 1, 1, false);
      auto receiver = world.body("receiver", 6, 10, 1, 1, false);
      auto nearReportedPosition = world.body("near_reported_position", 25, 5, 1, 1, false);
      const auto& senderMemory = world.attachBehavior(*sender, [] {
        return [sent = false](const BehaviorContext& context) mutable -> MovementIntent {
          if (!sent) {
            require(context.emitAlert({25, 5}, 2.0f, "intruder", 0.125), "a native decision should be able to send an alert");
            sent = true;
          }
          return {};
        };
      }).getMemory();
      const NativeBehavior listen = [] { return [](const BehaviorContext&) -> MovementIntent { return {}; }; };
      const auto& receiverMemory = world.attachBehavior(*receiver, listen).getMemory();
      const auto& distantMemory = world.attachBehavior(*nearReportedPosition, listen).getMemory();
      const auto tick = [&] { world.manager.update(0.0625f); };

      tick();
      require(receiverMemory.recallEvents().empty(), "an alert emitted during a decision must wait for the next tick");
      tick();
      const auto received = receiverMemory.recallEvents();
      require(received.size() == 1 && received.front().ageSeconds == 0.0, "the neighboring actor should remember the alert once");
      near(received.front().event.position.x, 25.0f);
      require(senderMemory.recallEvents().empty(), "the sender should not hear its own alert");
      require(distantMemory.recallEvents().empty(), "an alert should be delivered near its sender, not its reported position");

      world.manager.removeEntity("scout");
      tick();
      const auto remembered = receiverMemory.recallEvents();
      require(remembered.size() == 1 && remembered.front().ageSeconds == 0.0625 &&
        remembered.front().event.sourceId == "scout", "a remembered alert should survive its sender despawning");
      tick();
      require(receiverMemory.recallEvents().empty(), "an alert should expire at its configured lifetime");
    }},
    {"an investigator follows waypoints around a wall to a remembered noise", [&] {
      auto actor = world.body("investigator", 0, 0, 1, 1);
      world.body("wall", 5, -4, 2, 8, false);
      world.body("machine", 12, 0, 1, 1, false);
      const auto& memory = world.attachInvestigator(*actor);
      auto& events = world.manager.getBehaviorSystem();
      require(events.emitNoise({12, 0}, 20.0f, "machine"), "queue a noise at a solid source across the wall");

      float largestDetour = 0.0f;
      for (int frame = 0; frame < 32; ++frame) {
        world.manager.update(0.0625f);
        largestDetour = std::max(largestDetour, std::abs(actor->getY()));
        const auto bounds = actor->getBoundingBoxComponent()->getProxyAABB();
        if (bounds.x < 7.0f && bounds.x + bounds.w > 5.0f) {
          require(bounds.y >= 4.0f || bounds.y + bounds.h <= -4.0f,
            "the whole collider must clear the wall while crossing");
        }
      }
      require(largestDetour >= 4.0f, "the route should go around an end of the wall");
      require(actor->getX() > 10.8f && actor->getX() <= 11.0f, "an occupied noise should be investigated beside its source");
      near(actor->getY(), 0.0f);
      require(memory.recallEvents().empty(), "the actor should finish the event at the destination, not at a waypoint");
    }},
    {"a newly blocked investigation route is replanned from the actor's current position", [&] {
      auto actor = world.body("investigator", 0, 0, 1, 1);
      const auto& memory = world.attachInvestigator(*actor);
      auto& events = world.manager.getBehaviorSystem();
      require(events.emitNoise({12, 0}, 20.0f), "queue a noise on the initially clear route");
      world.manager.update(0.0625f);
      near(actor->getX(), 1.0f);
      near(actor->getY(), 0.0f);

      auto wall = world.body("wall", 5, -4, 2, 8, false);
      wall->getBoundingBoxComponent()->setSurfaceType(SurfaceType::REST);
      for (int frame = 0; frame < 32; ++frame) world.manager.update(0.0625f);

      near(actor->getX(), 12.0f);
      near(actor->getY(), 0.0f);
      require(memory.recallEvents().empty(), "the replanned route should complete the original investigation");
    }},
    {"an investigator skips a sealed alert and pursues the next reachable noise", [&] {
      auto actor = world.body("investigator", 0, 0, 1, 1);
      auto sender = world.body("scout", 0, -4, 1, 1, false);
      world.body("north_wall", 8, -3, 6, 1, false);
      world.body("south_wall", 8, 3, 6, 1, false);
      world.body("west_wall", 8, -2, 1, 5, false);
      world.body("east_wall", 13, -2, 1, 5, false);
      const auto& memory = world.attachInvestigator(*actor);
      auto& events = world.manager.getBehaviorSystem();
      require(events.emitAlert(*sender, {10, 0}, 10.0f, "intruder"), "queue an alert inside a sealed room");
      require(events.emitNoise({0, 4}, 10.0f), "queue a reachable noise");

      world.manager.update(0.0625f);
      near(actor->getX(), 0.0f);
      near(actor->getY(), 1.0f);
      const auto remaining = memory.recallEvents();
      require(remaining.size() == 1 && remaining.front().event.type == BehaviorEventType::Noise,
        "the unreachable alert should be discarded before it expires");
      for (int frame = 0; frame < 4; ++frame) world.manager.update(0.0625f);
      near(actor->getY(), 4.0f);
      require(memory.recallEvents().empty(), "the next lead should be investigated normally");
    }},
    {"a path cannot detour outside a bounded map", [] {
      World boundedWorld;
      Project::States::GameState state(nullptr, boundedWorld.logs, boundedWorld.resources);
      state.setMapSize(20, 10);
      state.setDimensionMode(Project::States::DimensionMode::BOUNDED);
      auto actor = boundedWorld.body("investigator", 2, 4, 1, 1);
      boundedWorld.body("wall", 5, 0, 2, 10, false);
      boundedWorld.manager.setGameState(&state);

      const SDL_FPoint destination{10.0f, 4.0f};
      require(Navigation::findPath(*actor, destination).empty(), "a full-height wall should divide the bounded map");
      state.setDimensionMode(Project::States::DimensionMode::FREE_ROAMING);
      require(!Navigation::findPath(*actor, destination).empty(), "the same wall should have a detour in free-roaming mode");
    }},
    {"a behavior module assigned in Lua routes around a wall and investigates a noise", [&] {
      auto actor = world.body("investigator", 0, 0, 1, 1);
      world.body("wall", 5, -4, 2, 8, false);
      world.body("machine", 12, 0, 1, 1, false);
      actor->addComponent(Names::MOTION_COMPONENT, Entity::ComponentPtr(
        new MotionComponent(world.logs, nullptr, 16.0f), [](BaseComponent* component) { delete component; }));
      const auto& memory = attachLuaBehavior(*actor, "scripts/behaviors/investigate.behavior.lua", "{ alerts_first = false }");
      require(world.manager.getBehaviorSystem().emitNoise({12, 0}, 20.0f, "machine"), "could not emit test noise");

      float detour = 0.0f;
      for (int tick = 0; tick < 32; ++tick) {
        world.manager.update(0.0625f);
        detour = std::max(detour, std::abs(actor->getY()));
      }
      require(detour >= 4.0f, "the Lua behavior should follow the C++ route around the wall");
      require(actor->getX() > 10.8f && actor->getX() <= 11.0f, "the investigation should end beside the source");
      near(actor->getY(), 0.0f);
      require(memory.recallEvents().empty(), "the Lua behavior should consume an investigated event");
    }},
    {"entities sharing a Lua module keep separate state and use native memory and events", [&] {
      const LuaFixture script(".behavior.lua", R"lua(
        local calls, previous = 0, nil
        return { update = function(ctx, state, settings)
          calls = calls + 1
          assert(calls == (state.calls or 0) + 1)
          state.calls = calls
          if previous then
            assert(not pcall(function() previous:get_position() end))
          end
          previous = ctx
          assert(ctx:get_position().x == settings.origin.x)
          if calls == 1 then
            assert(ctx:remember("test", "label", settings.label, 1, "target"))
            assert(ctx:remember("test", "point", settings.origin, 1))
            assert(ctx:remember("test", "flag", true, 1))
            assert(ctx:remember("test", "count", 3, 1))
            if settings.sends then
              assert(ctx:emit_alert({x = 20, y = 2}, 10, "target"))
              assert(ctx:emit_noise({x = 0, y = 0}, 10))
            end
          elseif calls == 2 then
            local label, age = ctx:recall("test", "label", "target")
            assert(label == settings.label and age == ctx:get_delta_time())
            assert(ctx:recall("test", "point").x == settings.origin.x)
            assert(ctx:recall("test", "flag") == true)
            assert(ctx:recall("test", "count") == 3)
            ctx:forget("test", "count")
            assert(ctx:recall("test", "count") == nil)
            local events = ctx:recall_events()
            if settings.sends then
              assert(#events == 0)
            else
              assert(#events == 2 and events[1].type == "alert" and events[2].type == "noise")
              assert(events[1].source_id == "scout" and events[1].target_id == "target")
              assert(events[1].position.x == 20 and events[1].age_seconds == 0)
              assert(events[1].radius == 10 and events[1].memory_seconds == 10)
              ctx:forget_event(events[1].id)
              assert(#ctx:recall_events() == 1)
            end
            assert(ctx:remember("test", "finished", true, 1))
          elseif calls == 3 and not settings.sends then
            error("intentional behavior test error")
          else
            assert(ctx:remember("test", "continued", calls, 1))
          end
        end }
      )lua");
      auto scout = world.body("scout", 0, 0, 1, 1, false);
      auto guard = world.body("guard", 3, 0, 1, 1, false);
      const auto& scoutMemory = attachLuaBehavior(*scout, script.path.generic_string(),
        "{ origin = { x = 0, y = 0 }, label = 'scout', sends = true }");
      const auto& guardMemory = attachLuaBehavior(*guard, script.path.generic_string(),
        "{ origin = { x = 3, y = 0 }, label = 'guard' }");

      world.manager.update(0.0625f);
      require(guardMemory.recallEvents().empty(), "events emitted by Lua should wait for the next tick");
      world.manager.update(0.0625f);
      for (const auto* memory : {&scoutMemory, &guardMemory}) {
        require(memory->recall({"test", "finished", {}}).has_value(), "each Lua instance should complete its second update");
      }
      require(std::get<std::string>(scoutMemory.recall({"test", "label", "target"}).value().value) == "scout" &&
        std::get<std::string>(guardMemory.recall({"test", "label", "target"}).value().value) == "guard",
        "shared Lua code must not share facts or settings between entities");
      world.manager.update(0.0625f);
      world.manager.update(0.0625f);
      near(std::get<float>(scoutMemory.recall({"test", "continued", {}}).value().value), 4.0f);
      require(!guardMemory.recall({"test", "continued", {}}), "a Lua error should stop only the failing instance");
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
