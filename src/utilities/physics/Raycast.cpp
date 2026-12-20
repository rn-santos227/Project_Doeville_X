#include "Raycast.h"

#include <cmath>
#include <iterator>

#include "components/bounding_box_component/BoundingBoxComponent.h"
#include "components/physics_component/PhysicsComponent.h"
#include "entities/EntitiesManager.h"
#include "entities/Entity.h"
#include "layers/LayersManager.h"
#include "states/GameState.h"

namespace Project::Utilities {
  namespace {
    struct Vector {
      double x;
      double y;

      Vector operator+(Vector other) const { return {x + other.x, y + other.y}; }
      Vector operator-(Vector other) const { return {x - other.x, y - other.y}; }
      Vector operator*(double scale) const { return {x * scale, y * scale}; }
      double dot(Vector other) const { return x * other.x + y * other.y; }
      double cross(Vector other) const { return x * other.y - y * other.x; }
      double length() const { return std::hypot(x, y); }
      Vector perpendicular() const { return {y, -x}; }
      SDL_FPoint point() const { return {static_cast<float>(x), static_cast<float>(y)}; }
    };

    Vector vector(SDL_FPoint point) { return {point.x, point.y}; }

    struct Intersection {
      double distance;
      Vector normal;
    };

    struct RaySegment {
      Vector start;
      Vector direction;
      double length;
      std::optional<Intersection> nearest;

      void accept(double distance, Vector normal) {
        if (distance >= 0 && distance <= length && (!nearest || distance < nearest->distance)) {
          nearest = Intersection{distance, normal};
        }
      }

      void edge(Vector a, Vector b, Vector normal) {
        const auto side = b - a;
        const auto offset = a - start;
        const double denominator = direction.cross(side);
        if (denominator == 0) {
          if (offset.cross(direction) == 0 && offset.dot(side) <= 0 && (b - start).dot(side) >= 0) {
            accept(0, normal);
          }
          return;
        }
        const double alongSide = offset.cross(direction) / denominator;
        if (alongSide >= 0 && alongSide <= 1) accept(offset.cross(side) / denominator, normal);
      }

      void polygon(const SDL_FPoint* points, std::size_t count) {
        if (count < 3) return;
        const auto origin = vector(points[0]);
        double area = 0;
        for (std::size_t i = 1; i + 1 < count; ++i) {
          area += (vector(points[i]) - origin).cross(vector(points[i + 1]) - origin);
        }
        if (area == 0) return;
        for (std::size_t i = 0; i < count; ++i) {
          const auto a = vector(points[i]);
          const auto b = vector(points[(i + 1) % count]);
          const auto side = b - a;
          const double sideLength = side.length();
          if (sideLength > 0) edge(a, b, side.perpendicular() * ((area > 0 ? 1 : -1) / sideLength));
        }
      }

      // A cap accepts only the half facing outward from the capsule axis.
      void circle(Vector center, double radius, Vector capDirection = {0, 0}) {
        if (!(radius > 0)) return;
        const auto offset = center - start;
        const double side = offset.cross(direction);
        const double discriminant = radius * radius - side * side;
        if (discriminant < 0) return;
        const double centerDistance = offset.dot(direction);
        const double root = std::sqrt(discriminant);
        for (const double distance : {centerDistance - root, centerDistance + root}) {
          const auto radial = direction * distance - offset;
          if (radial.dot(capDirection) >= 0) accept(distance, radial * (1 / radius));
        }
      }

      void capsule(const Capsule& capsule) {
        if (!(capsule.r > 0)) return;
        const auto a = vector(capsule.start);
        const auto b = vector(capsule.end);
        const auto axis = b - a;
        const double length = axis.length();
        if (length == 0) {
          circle(a, capsule.r);
          return;
        }
        const auto unit = axis * (1 / length);
        const auto normal = unit.perpendicular();
        const auto offset = normal * capsule.r;
        edge(a + offset, b + offset, normal);
        edge(a - offset, b - offset, normal * -1);
        circle(a, capsule.r, unit * -1);
        circle(b, capsule.r, unit);
      }
    };
  }

  std::optional<RaycastHit> raycast(const States::GameState& state, SDL_FPoint start, SDL_FPoint end,
                                   const RaycastOptions& options) {
    const auto delta = vector(end) - vector(start);
    const double length = delta.length();
    if (!(length > 0) || !std::isfinite(length) || options.mask == 0) return std::nullopt;
    const RaySegment ray{vector(start), delta * (1 / length), length, std::nullopt};
    std::optional<RaycastHit> result;
    const auto query = [&](const Entities::EntitiesManager* manager) {
      if (!manager) return;
      for (const auto& [id, entity] : manager->getAllEntities()) {
        if (!entity || !entity->isActive() || id == options.ignoreId) continue;
        const auto* box = entity->getBoundingBoxComponent();
        if (!box || !box->isActive() || !box->isInteractive() ||
            box->getSurfaceType() == Components::SurfaceType::GHOST_PASS) continue;
        if (const auto* body = entity->getPhysicsComponent(); body && !body->isActive()) continue;
        const int layer = box->getCollisionLayer();
        if (!(options.mask & Components::collisionLayerBit(layer)) ||
            (options.layer && !(box->getCollisionMask() & Components::collisionLayerBit(*options.layer)))) continue;
        const bool trigger = box->getSurfaceType() == Components::SurfaceType::TRIGGER_EVENT;
        if (trigger && !box->isSolid() && !options.includeTriggers) continue;

        RaySegment candidate = ray;
        const auto& boxes = box->getOrientedBoxes();
        const auto& circles = box->getCircles();
        const auto& polygons = box->getPolygons();
        const auto& capsules = box->getCapsules();
        for (const auto& rect : boxes) candidate.polygon(rect.corners, std::size(rect.corners));
        for (const auto& circle : circles) candidate.circle({circle.x, circle.y}, circle.r);
        for (const auto& poly : polygons) candidate.polygon(poly.vertices.data(), poly.vertices.size());
        for (const auto& capsule : capsules) candidate.capsule(capsule);
        if (box->usesProxy() && boxes.empty() && circles.empty() && polygons.empty() && capsules.empty()) {
          const auto rect = box->getProxyAABB();
          const SDL_FPoint corners[] = {{rect.x, rect.y}, {rect.x + rect.w, rect.y},
            {rect.x + rect.w, rect.y + rect.h}, {rect.x, rect.y + rect.h}};
          candidate.polygon(corners, std::size(corners));
        }
        if (!candidate.nearest) continue;
        const auto& hit = *candidate.nearest;
        if (result && (result->distance < hit.distance ||
            (result->distance == hit.distance && result->entityId <= id))) continue;
        result = RaycastHit{id, (ray.start + ray.direction * hit.distance).point(), hit.normal.point(),
          hit.distance, hit.distance / length, layer, trigger};
      }
    };

    if (const auto* layers = state.getLayersManager()) {
      for (const auto& layer : layers->getLayers()) {
        if (layer.isActive()) query(layer.getEntitiesManager().get());
      }
    } else {
      query(state.getEntitiesManager());
    }
    query(state.getGlobalEntitiesManager());
    return result;
  }
}
