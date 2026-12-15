#include "PhysicsUtils.h"

#include <algorithm>
#include <cmath>
#include <limits>

#include "libraries/constants/FloatConstants.h"
#include "libraries/constants/NumericConstants.h"
#include "utilities/geometry/GeometryUtils.h"
#include "utilities/math/MathUtils.h"

namespace Project::Utilities {
  using Project::Utilities::MathUtils;
  using Project::Utilities::OrientedBox;

  namespace Constants = Project::Libraries::Constants;

  bool PhysicsUtils::checkCollision(const SDL_FRect& a, const SDL_FRect& b) {
    SDL_FRect intersection;
    return SDL_IntersectFRect(&a, &b, &intersection);
  }

  bool PhysicsUtils::checkCollision(const Project::Utilities::Circle& a, const Project::Utilities::Circle& b) {
    float distX = a.x - b.x;
    float distY = a.y - b.y;
    float distSq = distX * distX + distY * distY;
    float radiusSum = a.r + b.r;
    return distSq <= radiusSum * radiusSum;
  }

  bool PhysicsUtils::checkCollision(const SDL_FRect& rect, const Project::Utilities::Circle& c) {
    float closestX = std::clamp(c.x, rect.x, rect.x + rect.w);
    float closestY = std::clamp(c.y, rect.y, rect.y + rect.h);
    float dx = c.x - closestX;
    float dy = c.y - closestY;
    return (dx * dx + dy * dy) <= (c.r * c.r);
  }

  bool PhysicsUtils::checkCollision(const OrientedBox& a, const OrientedBox& b) {
    auto overlapOnAxis = [](const SDL_FPoint* pts1, const SDL_FPoint* pts2, SDL_FPoint axis) {
      float minA = std::numeric_limits<float>::max();
      float maxA = std::numeric_limits<float>::lowest();
      for (int i = 0; i < Constants::INDEX_FOUR; ++i) {
        float proj = MathUtils::dot(pts1[i].x, pts1[i].y, axis.x, axis.y);
        if (proj < minA) minA = proj;
        if (proj > maxA) maxA = proj;
      }
      float minB = std::numeric_limits<float>::max();
      float maxB = std::numeric_limits<float>::lowest();
      for (int i = 0; i < Constants::INDEX_FOUR; ++i) {
        float proj = MathUtils::dot(pts2[i].x, pts2[i].y, axis.x, axis.y);
        if (proj < minB) minB = proj;
        if (proj > maxB) maxB = proj;
      }
      return !(maxA < minB || maxB < minA);
    };

    auto computeAABB = [](const OrientedBox& box, float& minX, float& maxX, float& minY, float& maxY) {
      minX = std::numeric_limits<float>::max();
      minY = std::numeric_limits<float>::max();
      maxX = std::numeric_limits<float>::lowest();
      maxY = std::numeric_limits<float>::lowest();
      for (int i = 0; i < Constants::INDEX_FOUR; ++i) {
        float x = box.corners[i].x;
        float y = box.corners[i].y;
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    };

    float minAx, maxAx, minAy, maxAy;
    float minBx, maxBx, minBy, maxBy;
    computeAABB(a, minAx, maxAx, minAy, maxAy);
    computeAABB(b, minBx, maxBx, minBy, maxBy);

    if (maxAx < minBx || maxBx < minAx || maxAy < minBy || maxBy < minAy) {
      return false;
    }

    SDL_FPoint axes[Constants::INDEX_FOUR];
    for (int i = 0; i < 2; ++i) {
      const SDL_FPoint& p1 = a.corners[i];
      const SDL_FPoint& p2 = a.corners[(i + 1) % Constants::INDEX_FOUR];
      axes[i].x = -(p2.y - p1.y);
      axes[i].y = p2.x - p1.x;
    }
    
    for (int i = 0; i < 2; ++i) {
      const SDL_FPoint& p1 = b.corners[i];
      const SDL_FPoint& p2 = b.corners[(i + 1) % Constants::INDEX_FOUR];
      axes[i + 2].x = -(p2.y - p1.y);
      axes[i + 2].y = p2.x - p1.x;
    }

    for (SDL_FPoint& axis : axes) {
      float len = MathUtils::magnitude(axis.x, axis.y);
      if (len == 0.0f) continue;
      SDL_FPoint norm = MathUtils::normalize(axis.x, axis.y);
      axis = norm;
      if (!overlapOnAxis(a.corners, b.corners, axis)) return false;
    }

    return true;
  }


  float PhysicsUtils::calculateDistance(float x1, float y1, float x2, float y2) {
    float dx = x2 - x1;
    float dy = y2 - y1;
    return std::sqrt(dx * dx + dy * dy);
  }

  Velocity PhysicsUtils::applyGravity(Velocity velocity, float deltaTime) {
    velocity.x += Constants::DEFAULT_GRAVITY_DIRECTION.x * Constants::GRAVITY * deltaTime;
    velocity.y += Constants::DEFAULT_GRAVITY_DIRECTION.y * Constants::GRAVITY * deltaTime;
    if (velocity.y > Constants::TERMINAL_VELOCITY) {
      velocity.y = Constants::TERMINAL_VELOCITY;
    }
    return velocity;
  }

  void PhysicsUtils::clampVelocity(Velocity& velocity, float maxSpeed) {
    if (maxSpeed <= 0.0f) {
      velocity.set(0.0f, 0.0f);
      return;
    }
    float speed = MathUtils::magnitude(velocity.x, velocity.y);
    if (speed > maxSpeed) {
      float scale = maxSpeed / speed;
      velocity.x *= scale;
      velocity.y *= scale;
    }
  }

  void PhysicsUtils::applyForces(Velocity& velocity, Velocity& acceleration, Velocity& force, float mass, float deltaTime) {
    if (!std::isfinite(deltaTime) || deltaTime <= 0.0f) return;
    const float inverseMass = std::isfinite(mass) && mass > 0.0f ? 1.0f / mass : 0.0f;
    velocity.x += (acceleration.x + force.x * inverseMass) * deltaTime;
    velocity.y += (acceleration.y + force.y * inverseMass) * deltaTime;
    force.set(0.0f, 0.0f);
    acceleration.set(0.0f, 0.0f);
  }

  void PhysicsUtils::applyResistance(Velocity& velocity, float friction, float density, bool isKinematic, float deltaTime) {
    if (isKinematic || !std::isfinite(deltaTime) || deltaTime <= 0.0f) return;
    const float speed = std::hypot(velocity.x, velocity.y);
    if (speed <= 0.0f) return;
    friction = std::max(0.0f, friction);
    density = std::max(0.0f, density);
    // Integrate ds/dt = -friction - density * s without changing direction.
    const float nextSpeed = density > 0.0f
      ? std::max(0.0f, speed * std::exp(-density * deltaTime)
          + friction * std::expm1(-density * deltaTime) / density)
      : std::max(0.0f, speed - friction * deltaTime);
    const float scale = nextSpeed / speed;
    velocity.x *= scale;
    velocity.y *= scale;
  }

  void PhysicsUtils::resolveImpulse(Velocity& first, Velocity& second, SDL_FPoint normal,
      float inverseMassFirst, float inverseMassSecond, float restitution, float friction) {
    inverseMassFirst = std::max(0.0f, inverseMassFirst);
    inverseMassSecond = std::max(0.0f, inverseMassSecond);
    const float inverseMassSum = inverseMassFirst + inverseMassSecond;
    const float length = std::hypot(normal.x, normal.y);
    if (inverseMassSum <= 0.0f || length <= 0.0f) return;
    normal.x /= length;
    normal.y /= length;
    const float relativeX = second.x - first.x;
    const float relativeY = second.y - first.y;
    const float normalSpeed = relativeX * normal.x + relativeY * normal.y;
    if (normalSpeed >= 0.0f) return;

    restitution = std::clamp(restitution, 0.0f, 1.0f);
    if (-normalSpeed < Constants::DEFAULT_COLLISION_THRESHOLD) restitution = 0.0f;
    const float impulse = -(1.0f + restitution) * normalSpeed / inverseMassSum;
    first.x -= impulse * normal.x * inverseMassFirst;
    first.y -= impulse * normal.y * inverseMassFirst;
    second.x += impulse * normal.x * inverseMassSecond;
    second.y += impulse * normal.y * inverseMassSecond;

    const SDL_FPoint tangent{-normal.y, normal.x};
    const float tangentSpeed = relativeX * tangent.x + relativeY * tangent.y;
    const float limit = std::max(0.0f, friction) * impulse;
    const float tangentImpulse = std::clamp(-tangentSpeed / inverseMassSum, -limit, limit);
    first.x -= tangentImpulse * tangent.x * inverseMassFirst;
    first.y -= tangentImpulse * tangent.y * inverseMassFirst;
    second.x += tangentImpulse * tangent.x * inverseMassSecond;
    second.y += tangentImpulse * tangent.y * inverseMassSecond;
  }

  SDL_FPoint PhysicsUtils::getSnapOffset(const SDL_FRect& moving, const SDL_FRect& other, float /*dx*/, float /*dy*/) {
    SDL_FPoint result{0.0f, 0.0f};
    SDL_FRect inter;
    if (!SDL_IntersectFRect(&moving, &other, &inter)) {
      return result;
    }

    float centerAx = moving.x + moving.w * Constants::DEFAULT_HALF;
    float centerAy = moving.y + moving.h * Constants::DEFAULT_HALF;
    float centerBx = other.x + other.w * Constants::DEFAULT_HALF;
    float centerBy = other.y + other.h * Constants::DEFAULT_HALF;

    float diffX = centerAx - centerBx;
    float diffY = centerAy - centerBy;

    float overlapX = (moving.w + other.w) * Constants::DEFAULT_HALF - std::abs(diffX);
    float overlapY = (moving.h + other.h) * Constants::DEFAULT_HALF - std::abs(diffY);

    if (overlapX < overlapY) {
      result.x = (diffX < 0.0f) ? -(overlapX + Constants::COLLISION_SLOP) : overlapX + Constants::COLLISION_SLOP;
    } else {
      result.y = (diffY < 0.0f) ? -(overlapY + Constants::COLLISION_SLOP) : overlapY + Constants::COLLISION_SLOP;
    }
    
    return result;
  }

  SDL_FPoint PhysicsUtils::getCircleSnapOffset(const Circle& moving, const Circle& other, float dx, float dy) {
    SDL_FPoint result{0.0f, 0.0f};
    float cx = moving.x - other.x;
    float cy = moving.y - other.y;
    float distance = MathUtils::magnitude(cx, cy);
    float minDist = moving.r + other.r;

    float overlap = minDist - distance;
    if (overlap > 0.0f) {
      const float eps = Constants::COLLISION_SLOP;
      float separation = overlap + eps;
      if (distance == 0.0f) {
        if (std::abs(dx) > std::abs(dy)) {
          result.x = (dx > 0 ? -separation : separation);
        } else {
          result.y = (dy > 0 ? -separation : separation);
        }
      } else {
        result.x = (cx / distance) * separation;
        result.y = (cy / distance) * separation;
      }
    }
    return result;
  }

  SDL_FPoint PhysicsUtils::getCircleRectSnapOffset(const Circle& moving, const SDL_FRect& other, float dx, float dy) {
    SDL_FPoint result{0.0f, 0.0f};
    float closestX = std::clamp(moving.x, other.x, other.x + other.w);
    float closestY = std::clamp(moving.y, other.y, other.y + other.h);
    float cx = moving.x - closestX;
    float cy = moving.y - closestY;
    float distance = MathUtils::magnitude(cx, cy);
    float overlap = moving.r - distance;
    
    if (overlap >= 0.0f) {
      const float eps = Constants::COLLISION_SLOP;
      float separation = overlap + eps;
      if (distance == 0.0f) {
        float leftDist = moving.x - other.x;
        float rightDist = (other.x + other.w) - moving.x;
        float topDist = moving.y - other.y;
        float bottomDist = (other.y + other.h) - moving.y;
        float minDist = std::min({leftDist, rightDist, topDist, bottomDist});

        if (leftDist == minDist) {
          result.x = -(moving.r + leftDist + eps);
        } else if (rightDist == minDist) {
          result.x = moving.r + rightDist + eps;
        } else if (topDist == minDist) {
          result.y = -(moving.r + topDist + eps);
        } else {
          result.y = moving.r + bottomDist + eps;
        }
      } else {
        result.x = (cx / distance) * separation;
        result.y = (cy / distance) * separation;
      }
    }
    return result;
  }

  SDL_FPoint PhysicsUtils::getRectCircleSnapOffset(const SDL_FRect& moving, const Circle& other, float dx, float dy) {
    SDL_FPoint offset = getCircleRectSnapOffset(other, moving, -dx, -dy);
    offset.x = -offset.x;
    offset.y = -offset.y;
    return offset;
  }

  SDL_FPoint PhysicsUtils::getOBBSnapOffset(const OrientedBox& a, const OrientedBox& b, float /*dx*/, float /*dy*/) {
    auto project = [](const OrientedBox& box, SDL_FPoint axis, float& minimum, float& maximum) {
      minimum = std::numeric_limits<float>::max();
      maximum = std::numeric_limits<float>::lowest();
      for (const auto& point : box.corners) {
        const float value = point.x * axis.x + point.y * axis.y;
        minimum = std::min(minimum, value);
        maximum = std::max(maximum, value);
      }
    };

    float smallestDistance = std::numeric_limits<float>::max();
    SDL_FPoint separation{0.0f, 0.0f};
    for (const auto* box : {&a, &b}) {
      for (int i = 0; i < 2; ++i) {
        const auto& start = box->corners[i];
        const auto& end = box->corners[i + 1];
        const float length = std::hypot(end.x - start.x, end.y - start.y);
        if (length <= 0.0f) continue;
        const SDL_FPoint axis{-(end.y - start.y) / length, (end.x - start.x) / length};
        float minA, maxA, minB, maxB;
        project(a, axis, minA, maxA);
        project(b, axis, minB, maxB);
        if (maxA <= minB || maxB <= minA) return {0.0f, 0.0f};

        // These distances also handle one projected interval containing the other.
        const float negative = maxA - minB;
        const float positive = maxB - minA;
        const float distance = std::min(negative, positive);
        if (distance < smallestDistance) {
          smallestDistance = distance;
          const float signedDistance = negative <= positive
            ? -(distance + Constants::COLLISION_SLOP)
            : distance + Constants::COLLISION_SLOP;
          separation = {axis.x * signedDistance, axis.y * signedDistance};
        }
      }
    }
    return separation;
  }

  SDL_FPoint PhysicsUtils::getCircleOBBSnapOffset(const Circle& circle, const OrientedBox& box, float dx, float dy) {
    const auto origin = box.corners[0];
    const float width = std::hypot(box.corners[1].x - origin.x, box.corners[1].y - origin.y);
    const float height = std::hypot(box.corners[3].x - origin.x, box.corners[3].y - origin.y);
    if (width <= 0.0f || height <= 0.0f) return {0.0f, 0.0f};
    const SDL_FPoint xAxis{(box.corners[1].x - origin.x) / width, (box.corners[1].y - origin.y) / width};
    const SDL_FPoint yAxis{(box.corners[3].x - origin.x) / height, (box.corners[3].y - origin.y) / height};
    const float relativeX = circle.x - origin.x;
    const float relativeY = circle.y - origin.y;
    const Circle local{relativeX * xAxis.x + relativeY * xAxis.y,
      relativeX * yAxis.x + relativeY * yAxis.y, circle.r};
    const SDL_FPoint offset = getCircleRectSnapOffset(local, {0.0f, 0.0f, width, height},
      dx * xAxis.x + dy * xAxis.y, dx * yAxis.x + dy * yAxis.y);
    return {offset.x * xAxis.x + offset.y * yAxis.x, offset.x * xAxis.y + offset.y * yAxis.y};
  }

  bool PhysicsUtils::checkCollision(const Circle& circle, const OrientedBox& box) {
    const SDL_FPoint offset = getCircleOBBSnapOffset(circle, box, 0.0f, 0.0f);
    return offset.x != 0.0f || offset.y != 0.0f;
  }

}
