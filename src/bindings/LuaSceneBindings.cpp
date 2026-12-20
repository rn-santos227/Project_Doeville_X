#include "LuaSceneBindings.h"

#include <algorithm>
#include <array>
#include <cmath>
#include <exception>
#include <lua.hpp>
#include <vector>

#include "components/bounding_box_component/BoundingBoxComponent.h"
#include "components/graphics_component/GraphicsComponent.h"
#include "components/motion_component/MotionComponent.h"
#include "components/vision_component/VisionComponent.h"
#include "entities/Entity.h"
#include "libraries/categories/ComponentCategories.h"
#include "services/scene/SceneSnapshot.h"
#include "states/GameState.h"

namespace Project::Bindings::LuaBindings {
  namespace {
    States::GameState& gameState(lua_State* lua) {
      return *static_cast<States::GameState*>(lua_touserdata(lua, lua_upvalueindex(1)));
    }

    int failure(lua_State* lua, const std::exception& error) {
      lua_pushnil(lua);
      lua_pushstring(lua, error.what());
      return 2;
    }

    int spawn(lua_State* lua) {
      std::size_t templateSize = 0, idSize = 0, layerSize = 0;
      const char* templateName = luaL_checklstring(lua, 1, &templateSize);
      const char* id = luaL_checklstring(lua, 2, &idSize);
      auto coordinate = [lua](int index) -> std::optional<float> {
        if (lua_isnoneornil(lua, index)) return std::nullopt;
        return static_cast<float>(luaL_checknumber(lua, index));
      };
      const auto x = coordinate(3);
      const auto y = coordinate(4);
      const char* layer = luaL_optlstring(lua, 5, "", &layerSize);
      try {
        Scenes::spawn(gameState(lua), {templateName, templateSize}, {id, idSize}, x, y, {layer, layerSize});
      } catch (const std::exception& error) {
        return failure(lua, error);
      }
      lua_pushlstring(lua, id, idSize);
      return 1;
    }

    int save(lua_State* lua) {
      std::size_t size = 0;
      const char* slot = luaL_checklstring(lua, 1, &size);
      try {
        Scenes::save(gameState(lua), {slot, size});
      } catch (const std::exception& error) {
        return failure(lua, error);
      }
      lua_pushboolean(lua, true);
      return 1;
    }

    template<bool authored>
    int load(lua_State* lua) {
      std::size_t size = 0;
      const char* slot = luaL_checklstring(lua, 1, &size);
      bool loaded;
      try {
        if constexpr (authored) loaded = Scenes::loadAuthored(gameState(lua), {slot, size});
        else loaded = Scenes::load(gameState(lua), {slot, size});
      } catch (const std::exception& error) {
        return failure(lua, error);
      }
      lua_pushboolean(lua, loaded);
      return 1;
    }

    int staticCollisionRects(lua_State* lua) {
      auto& state = gameState(lua);
      const char* layer = luaL_optstring(lua, 1, "");
      const auto* entities = state.getEntitiesManager();
      if (auto* layers = state.getLayersManager()) {
        entities = layer[0] == '\0' ? layers->getFirstLayer().get() : layers->getLayer(layer).get();
      }

      lua_newtable(lua);
      if (!entities) return 1;

      int next = 1;
      for (const auto& [id, entity] : entities->getAllEntities()) {
        if (!entity || !entity->isActive() || entity->getPhysicsComponent()) continue;
        const auto* collider = entity->getBoundingBoxComponent();
        if (!collider || !collider->isActive() || !collider->isSolid()) continue;
        for (const auto& rect : collider->getBoxes()) {
          lua_createtable(lua, 4, 1);
          const std::array<float, 4> coordinates{rect.x, rect.y, rect.w, rect.h};
          for (std::size_t i = 0; i < coordinates.size(); ++i) {
            lua_pushnumber(lua, coordinates[i]);
            lua_rawseti(lua, -2, static_cast<lua_Integer>(i + 1));
          }
          lua_pushlstring(lua, id.data(), id.size());
          lua_setfield(lua, -2, "id");
          lua_rawseti(lua, -2, next++);
        }
      }
      return 1;
    }

    int viewport(lua_State* lua) {
      SDL_Rect viewport{};
      if (auto* renderer = gameState(lua).getRenderer()) SDL_RenderGetViewport(renderer, &viewport);
      lua_pushinteger(lua, viewport.w);
      lua_pushinteger(lua, viewport.h);
      return 2;
    }

    int worldToScreen(lua_State* lua) {
      const auto x = luaL_checknumber(lua, 1), y = luaL_checknumber(lua, 2);
      const auto* camera = Components::GraphicsComponent::getCameraHandler();
      const float zoom = camera ? camera->getZoom() : 1.0f;
      lua_pushnumber(lua, (x - (camera ? std::floor(camera->getX()) : 0.0f)) * zoom);
      lua_pushnumber(lua, (y - (camera ? std::floor(camera->getY()) : 0.0f)) * zoom);
      return 2;
    }

    int setGraphicsVisible(lua_State* lua) {
      const char* id = luaL_checkstring(lua, 1);
      luaL_checktype(lua, 2, LUA_TBOOLEAN);
      if (const auto entity = gameState(lua).findEntity(id)) {
        if (auto* graphics = entity->getGraphicsComponent()) graphics->setActive(lua_toboolean(lua, 2));
      }
      return 0;
    }

    int setMotionAndVision(lua_State* lua) {
      const char* id = luaL_checkstring(lua, 1);
      const auto speed = luaL_checknumber(lua, 2), radius = luaL_checknumber(lua, 3);
      luaL_argcheck(lua, std::isfinite(speed) && speed >= 0 && speed <= 32768, 2, "invalid speed");
      luaL_argcheck(lua, std::isfinite(radius) && radius >= 0 && radius <= 32768, 3, "invalid radius");
      const auto entity = gameState(lua).findEntity(id);
      if (!entity) return 0;
      using namespace Libraries::Categories::Components;
      auto* motion = dynamic_cast<Components::MotionComponent*>(entity->getComponent(MOTION_COMPONENT));
      auto* vision = dynamic_cast<Components::VisionComponent*>(entity->getComponent(VISION_COMPONENT));
      if (motion) motion->setSpeed(static_cast<float>(speed));
      if (vision) vision->setRadius(static_cast<float>(radius));
      return 0;
    }

    int setCollisionMask(lua_State* lua) {
      const char* id = luaL_checkstring(lua, 1);
      const auto mask = luaL_checkinteger(lua, 2);
      luaL_argcheck(lua, mask >= 0 && mask <= Components::AllCollisionLayers, 2, "invalid collision mask");
      if (const auto entity = gameState(lua).findEntity(id)) {
        if (auto* box = entity->getBoundingBoxComponent()) {
          box->setCollisionMask(static_cast<Components::CollisionMask>(mask));
        }
      }
      return 0;
    }

    int setVisionDirection(lua_State* lua) {
      const char* id = luaL_checkstring(lua, 1);
      const auto angle = luaL_checknumber(lua, 2);
      luaL_argcheck(lua, std::isfinite(angle), 2, "invalid vision direction");
      if (const auto entity = gameState(lua).findEntity(id)) {
        using Libraries::Categories::Components::VISION_COMPONENT;
        if (auto* vision = dynamic_cast<Components::VisionComponent*>(entity->getComponent(VISION_COMPONENT))) {
          vision->setDirection(static_cast<float>(std::fmod(angle, 360)));
        }
      }
      return 0;
    }

    int drawLightFan(lua_State* lua) {
      luaL_checktype(lua, 3, LUA_TTABLE);
      const auto count = lua_rawlen(lua, 3);
      if (count < 2 || count > 64) return luaL_argerror(lua, 3, "expected 2 to 64 rays");
      auto* renderer = gameState(lua).getRenderer();
      if (!renderer) return 0;

      const auto* camera = Components::GraphicsComponent::getCameraHandler();
      const float cx = camera ? std::floor(camera->getX()) : 0.0f;
      const float cy = camera ? std::floor(camera->getY()) : 0.0f;
      const float zoom = camera ? camera->getZoom() : 1.0f;
      auto point = [&](int index) {
        const auto x = luaL_checknumber(lua, index), y = luaL_checknumber(lua, index + 1);
        if (!std::isfinite(x) || !std::isfinite(y) || std::abs(x) > 1e7 || std::abs(y) > 1e7) {
          luaL_error(lua, "invalid light coordinate");
        }
        return SDL_FPoint{(static_cast<float>(x) - cx) * zoom, (static_cast<float>(y) - cy) * zoom};
      };
      const auto origin = point(1);
      const int top = static_cast<int>(luaL_optinteger(lua, 4, 0));
      const int bottomInset = static_cast<int>(luaL_optinteger(lua, 5, 0));
      std::array<SDL_Vertex, 64 * 3> vertices{};
      SDL_FPoint previous{};
      for (std::size_t i = 0; i < count; ++i) {
        lua_rawgeti(lua, 3, static_cast<lua_Integer>(i + 1));
        luaL_checktype(lua, -1, LUA_TTABLE);
        lua_rawgeti(lua, -1, 1);
        lua_rawgeti(lua, -2, 2);
        const auto end = point(lua_gettop(lua) - 1);
        lua_pop(lua, 3);
        if (i > 0) {
          const auto vertex = (i - 1) * 3;
          vertices[vertex] = {origin, {245, 232, 199, 123}, {}};
          vertices[vertex + 1] = {previous, {245, 232, 199, 21}, {}};
          vertices[vertex + 2] = {end, {245, 232, 199, 21}, {}};
        }
        previous = end;
      }

      SDL_Rect viewport{}, oldClip{};
      SDL_RenderGetViewport(renderer, &viewport);
      const bool clipped = SDL_RenderIsClipEnabled(renderer);
      SDL_RenderGetClipRect(renderer, &oldClip);
      SDL_Rect clip{0, std::max(0, top), viewport.w, viewport.h - std::max(0, top) - std::max(0, bottomInset)};
      if (clip.h <= 0 || (clipped && !SDL_IntersectRect(&clip, &oldClip, &clip))) return 0;
      SDL_BlendMode oldBlend{};
      SDL_GetRenderDrawBlendMode(renderer, &oldBlend);
      SDL_RenderSetClipRect(renderer, &clip);
      SDL_SetRenderDrawBlendMode(renderer, SDL_BLENDMODE_ADD);
      SDL_RenderGeometry(renderer, nullptr, vertices.data(), static_cast<int>((count - 1) * 3), nullptr, 0);
      SDL_SetRenderDrawBlendMode(renderer, oldBlend);
      SDL_RenderSetClipRect(renderer, clipped ? &oldClip : nullptr);
      return 0;
    }

    int drawRects(lua_State* lua) {
      luaL_checktype(lua, 1, LUA_TTABLE);
      const auto count = lua_rawlen(lua, 1);
      constexpr std::size_t maxRects = 512;
      if (count > maxRects) return luaL_argerror(lua, 1, "expected at most 512 rectangles");
      auto* renderer = gameState(lua).getRenderer();
      if (!renderer || count == 0) return 0;

      struct DrawRect { SDL_Rect rect; SDL_Color color; };
      std::vector<DrawRect> commands;
      commands.reserve(count);
      for (std::size_t i = 1; i <= count; ++i) {
        lua_rawgeti(lua, 1, static_cast<lua_Integer>(i));
        if (lua_istable(lua, -1)) {
          std::array<int, 8> fields{};
          bool valid = true;
          for (std::size_t field = 0; field < fields.size(); ++field) {
            lua_rawgeti(lua, -1, static_cast<lua_Integer>(field + 1));
            int isInteger = 0;
            const auto number = lua_tointegerx(lua, -1, &isInteger);
            lua_pop(lua, 1);
            const int lower = field < 2 ? -32768 : 0;
            const int upper = field < 4 ? 32768 : 255;
            if (!isInteger || number < lower || number > upper) {
              valid = false;
              break;
            }
            fields[field] = static_cast<int>(number);
          }
          if (valid && fields[2] > 0 && fields[3] > 0) {
            commands.push_back({{fields[0], fields[1], fields[2], fields[3]}, {
              static_cast<Uint8>(fields[4]), static_cast<Uint8>(fields[5]),
              static_cast<Uint8>(fields[6]), static_cast<Uint8>(fields[7])}});
          }
        }
        lua_pop(lua, 1);
      }

      SDL_BlendMode blend{};
      SDL_Color color{};
      SDL_GetRenderDrawBlendMode(renderer, &blend);
      SDL_GetRenderDrawColor(renderer, &color.r, &color.g, &color.b, &color.a);
      SDL_SetRenderDrawBlendMode(renderer, SDL_BLENDMODE_BLEND);
      for (const auto& command : commands) {
        const auto paint = command.color;
        SDL_SetRenderDrawColor(renderer, paint.r, paint.g, paint.b, paint.a);
        SDL_RenderFillRect(renderer, &command.rect);
      }
      SDL_SetRenderDrawColor(renderer, color.r, color.g, color.b, color.a);
      SDL_SetRenderDrawBlendMode(renderer, blend);
      return 0;
    }
  }

  void registerScene(lua_State* lua, States::GameState& state) {
    if (!lua) return;
    const luaL_Reg commands[] = {
      {"spawn", spawn}, {"save", save}, {"load", load<false>}, {"loadAuthored", load<true>},
      {"staticCollisionRects", staticCollisionRects}, {"viewport", viewport}, {"drawRects", drawRects},
      {"drawLightFan", drawLightFan}, {"setMotionAndVision", setMotionAndVision},
      {"setCollisionMask", setCollisionMask}, {"setVisionDirection", setVisionDirection},
      {"worldToScreen", worldToScreen}, {"setGraphicsVisible", setGraphicsVisible}, {nullptr, nullptr}
    };
    lua_newtable(lua);
    lua_pushlightuserdata(lua, &state);
    luaL_setfuncs(lua, commands, 1);
    lua_setglobal(lua, "scene");
  }
}
