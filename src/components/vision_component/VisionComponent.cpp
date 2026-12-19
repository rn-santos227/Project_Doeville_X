#include "VisionComponent.h"

#include <algorithm>
#include <cmath>
#include <string>
#include <unordered_set>

#include "components/physics_component/PhysicsComponent.h"
#include "libraries/constants/Constants.h"
#include "libraries/keys/Keys.h"
#include "utilities/string/StringUtils.h"

namespace Project::Components {
  using Project::Utilities::LogsManager;
  Project::Handlers::CameraHandler* VisionComponent::cameraHandler = nullptr;

  namespace {
    SDL_FPoint sightCenter(const Project::Entities::Entity* entity, SDL_FPoint position) {
      if (entity) {
        if (const auto* box = entity->getBoundingBoxComponent()) {
          const auto bounds = box->getProxyAABB();
          if (bounds.w > 0.0f || bounds.h > 0.0f) {
            return {bounds.x + bounds.w * 0.5f, bounds.y + bounds.h * 0.5f};
          }
        }
      }
      return position;
    }
  }

  void VisionComponent::setCameraHandler(Project::Handlers::CameraHandler* handler) {
    cameraHandler = handler;
  }
  
  VisionComponent::VisionComponent(SDL_Renderer* renderer, LogsManager& logsManager)
    : BaseComponent(logsManager), renderer(renderer) {}

  void VisionComponent::update(float deltaTime) {
    namespace Constants = Project::Libraries::Constants;
    if (!isActive()) return;
    if (owner) {
      entitiesManager = owner->getEntitiesManager();
      setEntityPosition(owner->getX(), owner->getY());
      if (auto* physics = owner->getPhysicsComponent(); physics && physics->isRotationEnabled()) {
        data.direction = physics->getRotation();
      } else if (auto* box = owner->getBoundingBoxComponent(); box && box->isRotationEnabled()) {
        data.direction = box->getRotation();
      }
    }

    float target = data.revealDarkness ?  Constants::DEFAULT_WHOLE : 0.0f;
    const float speed = Constants::DEFAULT_DOUBLE;
    if (darknessAlpha < target) {
      darknessAlpha = std::min(target, darknessAlpha + speed * deltaTime);
    } else if (darknessAlpha > target) {
      darknessAlpha = std::max(target, darknessAlpha - speed * deltaTime);
    }
    castRays();
  }

  void VisionComponent::render() {
    if (!isActive()) return;
  }

  void VisionComponent::build(Project::Utilities::LuaStateWrapper& luaStateWrapper, const std::string& tableName) {
    namespace Keys = Project::Libraries::Keys;
    namespace Constants = Project::Libraries::Constants;

    std::string shape = luaStateWrapper.getTableString(tableName, Keys::SHAPE, Constants::CONE);
    if (Project::Utilities::StringUtils::iequals(shape, Constants::CIRCLE)) {
      data.shape = VisionShape::CIRCLE;
    } else {
      data.shape = VisionShape::CONE;
    }

    data.radius = luaStateWrapper.getTableNumber(tableName, Keys::RADIUS, Constants::DEFAULT_LIGHT_RADIUS);
    data.angle = luaStateWrapper.getTableNumber(tableName, Keys::ANGLE, Constants::ANGLE_90_DEG);
    data.direction = luaStateWrapper.getTableNumber(tableName, Keys::DIRECTION, Constants::ANGLE_0_DEG);
    data.offsetX = luaStateWrapper.getTableNumber(tableName, Keys::X, 0.0f);
    data.offsetY = luaStateWrapper.getTableNumber(tableName, Keys::Y, 0.0f);
    data.rays = static_cast<int>(luaStateWrapper.getTableNumber(tableName, Keys::RAYS, Constants::DEFAULT_LIGHT_RAY_COUNT));
    data.revealDarkness = luaStateWrapper.getTableBoolean(tableName, Keys::REVEAL_DARKNESS, false);
  }

  void VisionComponent::setEntityPosition(float x, float y) {
    // Resolve the center after all components have been attached, including
    // local collider offsets and rotation. Lua table iteration order varies.
    const auto center = sightCenter(owner, {x, y});
    data.position = {center.x + data.offsetX, center.y + data.offsetY};
  }

  void VisionComponent::setEntityReference(Project::Entities::Entity* entity) {
    owner = entity;
    entitiesManager = entity ? entity->getEntitiesManager() : nullptr;
    if (owner) setEntityPosition(owner->getX(), owner->getY());
  }

  bool VisionComponent::canSee(const Project::Entities::Entity* target) const {
    return std::find(visibleEntities.begin(), visibleEntities.end(), target) != visibleEntities.end();
  }

  bool VisionComponent::hasLineOfSight(const Project::Entities::Entity& observer,
      const Project::Entities::Entity& target, float range) {
    const auto* manager = observer.getEntitiesManager();
    if (!manager || target.getEntitiesManager() != manager || !std::isfinite(range) || range < 0.0f) return false;

    const auto start = sightCenter(&observer, {observer.getX(), observer.getY()});
    const auto end = sightCenter(&target, {target.getX(), target.getY()});
    const float dx = end.x - start.x, dy = end.y - start.y;
    const float distance = std::hypot(dx, dy);
    if (!std::isfinite(distance) || distance > range) return false;
    if (distance == 0.0f) return true;
    const auto occluders = collectOccluders(*manager, &observer, &target, start, distance);
    const auto hit = castRay(occluders, start, {dx / distance, dy / distance}, distance);
    return hit.distance == distance;
  }

  void VisionComponent::renderMask(SDL_Renderer* target) {
    using namespace Project::Libraries::Constants;
    if (!target || !isActive() || !data.revealDarkness ||
        (owner && !owner->isActive()) || endpoints.size() < 2) return;

    float camX = 0.0f, camY = 0.0f, zoom = DEFAULT_WHOLE;
    if (cameraHandler) {
      camX = std::floor(cameraHandler->getX());
      camY = std::floor(cameraHandler->getY());
      zoom = cameraHandler->getZoom();
    }
    auto toScreen = [&](const SDL_FPoint& p) {
      return SDL_FPoint{(p.x - camX) * zoom, (p.y - camY) * zoom};
    };
    const SDL_FPoint renderPos = toScreen(data.position);
    SDL_Rect viewport;
    SDL_RenderGetViewport(target, &viewport);
    const float radius = data.radius * zoom;
    if (renderPos.x + radius < 0 || renderPos.x - radius > viewport.w ||
        renderPos.y + radius < 0 || renderPos.y - radius > viewport.h) return;

    const float fade = 20.0f;
    // White reveals the scene in a brightness mask. Transparent outer edges
    // preserve existing reveals instead of painting black over another cone.
    const SDL_Color inner{255, 255, 255,
      static_cast<Uint8>(std::clamp(darknessAlpha, 0.0f, 1.0f) * FULL_ALPHA)};
    const SDL_Color edge{255, 255, 255, 0};
    auto computeInner = [&](const SDL_FPoint& p) {
      const float dx = p.x - data.position.x, dy = p.y - data.position.y;
      const float dist = std::hypot(dx, dy);
      if (dist <= fade) return data.position;
      const float scale = (dist - fade) / dist;
      return SDL_FPoint{data.position.x + dx * scale, data.position.y + dy * scale};
    };
    const size_t n = endpoints.size();
    const size_t segments = data.shape == VisionShape::CIRCLE ? n : n - 1;
    std::vector<SDL_Vertex> vertices;
    vertices.reserve(segments * 9);
    auto p0 = toScreen(endpoints.front());
    auto i0 = toScreen(computeInner(endpoints.front()));
    for (size_t i = 0; i < segments; ++i) {
      const auto& next = endpoints[(i + 1) % n];
      const auto p1 = toScreen(next);
      const auto i1 = toScreen(computeInner(next));
      vertices.insert(vertices.end(), {
        {renderPos, inner, {0, 0}}, {i0, inner, {0, 0}}, {i1, inner, {0, 0}},
        {i0, inner, {0, 0}}, {p0, edge, {0, 0}}, {p1, edge, {0, 0}},
        {i0, inner, {0, 0}}, {p1, edge, {0, 0}}, {i1, inner, {0, 0}}
      });
      p0 = p1;
      i0 = i1;
    }
    SDL_BlendMode previousBlend;
    SDL_GetRenderDrawBlendMode(target, &previousBlend);
    SDL_SetRenderDrawBlendMode(target, SDL_BLENDMODE_BLEND);
    SDL_RenderGeometry(target, nullptr, vertices.data(), static_cast<int>(vertices.size()), nullptr, 0);
    SDL_SetRenderDrawBlendMode(target, previousBlend);
  }

  VisionComponent::Occluders VisionComponent::collectOccluders(const Project::Entities::EntitiesManager& manager,
      const Project::Entities::Entity* observer, const Project::Entities::Entity* ignoredTarget,
      SDL_FPoint center, float range) {
    // Every ray in a fan stays inside this square. Keep edge contacts for the exact ray tests.
    const float paddedRange = range + Project::Libraries::Constants::RAYCAST_EPSILON;
    const auto outsideRange = [&](const SDL_FRect& bounds) {
      return bounds.x > center.x + paddedRange || bounds.x + bounds.w < center.x - paddedRange ||
        bounds.y > center.y + paddedRange || bounds.y + bounds.h < center.y - paddedRange;
    };

    Occluders occluders;
    for (const auto* base : manager.getComponentArray(ComponentType::BOUNDING_BOX)) {
      const auto* box = dynamic_cast<const BoundingBoxComponent*>(base);
      if (!box || !box->isActive() || !box->isSolid()) continue;
      const auto* entity = box->getOwner();
      if (entity == observer || (ignoredTarget && entity == ignoredTarget) ||
          (entity && !entity->isActive()) || outsideRange(box->getProxyAABB())) continue;
      occluders.colliders.push_back(box);
    }
    for (const auto* base : manager.getComponentArray(ComponentType::GRAPHICS)) {
      const auto* gfx = dynamic_cast<const GraphicsComponent*>(base);
      if (!gfx || !gfx->isActive() || !gfx->isOccluder()) continue;
      auto* entity = gfx->getOwner();
      if (entity == observer || (ignoredTarget && entity == ignoredTarget) ||
          (entity && !entity->isActive())) continue;
      if (entity) {
        // A solid collider already supplies its actual shape above.
        const auto* box = entity->getBoundingBoxComponent();
        if (box && box->isActive() && box->isSolid()) continue;
      }
      const auto& bounds = gfx->getBoundingBox();
      if (!outsideRange(bounds)) occluders.graphics.push_back({bounds, entity});
    }
    return occluders;
  }

  VisionComponent::RayHit VisionComponent::castRay(const Occluders& occluders,
      SDL_FPoint start, SDL_FPoint direction, float distance) {
    using namespace Project::Libraries::Constants;
    const float dx = direction.x, dy = direction.y;
    const float origin[2] = {start.x, start.y};
    const float dir[2] = {dx, dy};
    RayHit hit{{start.x + dx * distance, start.y + dy * distance}, nullptr, distance};

    auto recordHit = [&](float t, Project::Entities::Entity* entity) {
      if (t >= 0.0f && t < hit.distance) {
        hit = {{origin[0] + dir[0] * t, origin[1] + dir[1] * t}, entity, t};
      }
    };
    auto castEdge = [&](SDL_FPoint a, SDL_FPoint b, Project::Entities::Entity* entity) {
      const float ex = b.x - a.x, ey = b.y - a.y;
      const float denominator = dx * ey - dy * ex;
      if (std::abs(denominator) < RAYCAST_EPSILON) return;
      const float ax = a.x - origin[0], ay = a.y - origin[1];
      const float t = (ax * ey - ay * ex) / denominator;
      const float u = (ax * dy - ay * dx) / denominator;
      if (u >= 0.0f && u <= 1.0f) recordHit(t, entity);
    };

    for (const auto* box : occluders.colliders) {
      auto* entity = box->getOwner();
      for (const auto& rect : box->getOrientedBoxes()) {
        for (int i = 0; i < 4; ++i) {
          castEdge(rect.corners[i], rect.corners[(i + 1) % 4], entity);
        }
      }
      for (const auto& circle : box->getCircles()) {
        const float ox = origin[0] - circle.x, oy = origin[1] - circle.y;
        const float projection = ox * dx + oy * dy;
        const float discriminant = projection * projection -
          (ox * ox + oy * oy - circle.r * circle.r);
        if (discriminant < 0.0f) continue;
        const float root = std::sqrt(discriminant);
        const float entry = -projection - root;
        recordHit(entry >= 0.0f ? entry : -projection + root, entity);
      }
      for (const auto& polygon : box->getPolygons()) {
        for (size_t i = 0; i < polygon.vertices.size(); ++i) {
          castEdge(polygon.vertices[i], polygon.vertices[(i + 1) % polygon.vertices.size()], entity);
        }
      }
      for (const auto& capsule : box->getCapsules()) {
        float t;
        if (rayIntersectsAABB(origin, dir, Project::Utilities::GeometryUtils::capsuleBounds(capsule), t)) {
          recordHit(t, entity);
        }
      }
    }

    for (const auto& gfx : occluders.graphics) {
      float t;
      if (rayIntersectsAABB(origin, dir, gfx.bounds, t) && t > ANGLE_0_DEG) recordHit(t, gfx.owner);
    }

    return hit;
  }

  bool VisionComponent::rayIntersectsAABB(const float origin[2], const float dir[2], const SDL_FRect& rect, float& outT) {
    using namespace Project::Libraries::Constants;
    float tmin = ANGLE_0_DEG;
    float tmax = RAYCAST_MAX_DISTANCE;

    float minB[2] = {rect.x, rect.y};
    float maxB[2] = {rect.x + rect.w, rect.y + rect.h};

    for (int i = 0; i < INDEX_TWO; ++i) {
      if (std::abs(dir[i]) < RAYCAST_EPSILON) {
        if (origin[i] < minB[i] || origin[i] > maxB[i]) return false;
      } else {
        float ood = DEFAULT_WHOLE / dir[i];
        float t1 = (minB[i] - origin[i]) * ood;
        float t2 = (maxB[i] - origin[i]) * ood;
        if (t1 > t2) std::swap(t1, t2);
        if (t1 > tmin) tmin = t1;
        if (t2 < tmax) tmax = t2;
        if (tmin > tmax) return false;
      }
    }

    outT = tmin;
    return true;
  }

  void VisionComponent::castRays() {
    using namespace Project::Libraries::Constants;
    endpoints.clear();
    visibleEntities.clear();
    if (!std::isfinite(data.radius) || data.radius <= 0.0f ||
        !std::isfinite(data.direction) || !std::isfinite(data.angle)) return;
    const bool circle = data.shape == VisionShape::CIRCLE;
    const float span = circle ? ANGLE_360_DEG : std::clamp(data.angle, 0.0f, ANGLE_360_DEG);
    if (span <= 0.0f) return;
    const float startAngle = circle ? 0.0f : data.direction - span * DEFAULT_HALF;
    const int rays = std::clamp(data.rays, 3, 4096);
    const int count = circle ? rays : rays + 1;
    const float step = span / static_cast<float>(rays);
    const auto occluders = entitiesManager ? collectOccluders(*entitiesManager, owner, nullptr, data.position, data.radius) : Occluders{};
    std::unordered_set<Project::Entities::Entity*> unique;
    // Indexing includes both cone boundaries and never duplicates a circle's
    // closing ray or loops forever for a zero ray count / zero cone angle.
    for (int i = 0; i < count; ++i) {
      const float angle = (startAngle + step * i) * DEG_TO_RAD;
      const SDL_FPoint direction{std::cos(angle), std::sin(angle)};
      const auto hit = castRay(occluders, data.position, direction, data.radius);
      endpoints.emplace_back(hit.endpoint);
      if (hit.entity && hit.entity != owner) unique.insert(hit.entity);
    }
    visibleEntities.assign(unique.begin(), unique.end());
  }
}
