#include "LuaBehavior.h"

#include <cmath>
#include <limits>
#include <memory>
#include <new>
#include <string_view>
#include <type_traits>
#include <unordered_map>
#include <utility>

#include "utilities/lua_state_wrapper/LuaStateWrapper.h"

namespace Project::Components {
  namespace {
    constexpr const char* contextType = "Doeville.BehaviorContext";
    using ContextHandle = const BehaviorContext*;

    const BehaviorContext& getContext(lua_State* lua) {
      auto* handle = static_cast<ContextHandle*>(luaL_checkudata(lua, 1, contextType));
      luaL_argcheck(lua, *handle != nullptr, 1, "behavior context expired");
      return **handle;
    }

    std::string_view getText(lua_State* lua, int index, bool optional = false) {
      if (optional && lua_isnoneornil(lua, index)) return "";
      luaL_checktype(lua, index, LUA_TSTRING);
      size_t size = 0;
      const auto* text = lua_tolstring(lua, index, &size);
      return {text, size};
    }

    void pushText(lua_State* lua, const std::string& text) {
      lua_pushlstring(lua, text.data(), text.size());
    }

    std::optional<float> readFloat(lua_State* lua, int index) {
      if (lua_type(lua, index) != LUA_TNUMBER) return std::nullopt;
      const auto value = lua_tonumber(lua, index);
      if (!std::isfinite(value) || std::abs(value) > std::numeric_limits<float>::max()) return std::nullopt;
      return static_cast<float>(value);
    }

    float getFloat(lua_State* lua, int index) {
      const auto value = readFloat(lua, index);
      luaL_argcheck(lua, value.has_value(), index, "expected a finite number");
      return *value;
    }

    std::optional<SDL_FPoint> readPoint(lua_State* lua, int index) {
      if (!lua_istable(lua, index)) return std::nullopt;
      index = lua_absindex(lua, index);
      lua_pushliteral(lua, "x");
      lua_rawget(lua, index);
      const auto x = readFloat(lua, -1);
      lua_pushliteral(lua, "y");
      lua_rawget(lua, index);
      const auto y = readFloat(lua, -1);
      lua_pop(lua, 2);
      if (!x || !y) return std::nullopt;
      return SDL_FPoint{*x, *y};
    }

    SDL_FPoint getPoint(lua_State* lua, int index) {
      const auto point = readPoint(lua, index);
      luaL_argcheck(lua, point.has_value(), index, "expected a point with finite x and y coordinates");
      return *point;
    }

    void pushPoint(lua_State* lua, SDL_FPoint point) {
      lua_createtable(lua, 0, 2);
      lua_pushnumber(lua, point.x);
      lua_setfield(lua, -2, "x");
      lua_pushnumber(lua, point.y);
      lua_setfield(lua, -2, "y");
    }

    const char* movementName(MovementStatus status) {
      switch (status) {
        case MovementStatus::Idle: return "idle";
        case MovementStatus::Moving: return "moving";
        case MovementStatus::Arrived: return "arrived";
        case MovementStatus::Blocked: return "blocked";
        case MovementStatus::Unavailable: return "unavailable";
      }
      return "unavailable";
    }

    BehaviorMemory::Value getMemoryValue(lua_State* lua, int index) {
      switch (lua_type(lua, index)) {
        case LUA_TBOOLEAN: return lua_toboolean(lua, index) != 0;
        case LUA_TNUMBER: return getFloat(lua, index);
        case LUA_TSTRING: return std::string(getText(lua, index));
        case LUA_TTABLE: return getPoint(lua, index);
        default: luaL_argerror(lua, index, "expected a boolean, number, string, or point");
      }
      return false;
    }

    void pushMemoryValue(lua_State* lua, const BehaviorMemory::Value& value) {
      std::visit([&](const auto& item) {
        using Type = std::decay_t<decltype(item)>;
        if constexpr (std::is_same_v<Type, bool>) lua_pushboolean(lua, item);
        else if constexpr (std::is_same_v<Type, float>) lua_pushnumber(lua, item);
        else if constexpr (std::is_same_v<Type, std::string>) pushText(lua, item);
        else pushPoint(lua, item);
      }, value);
    }

    int remember(lua_State* lua) {
      auto& memory = getContext(lua).getMemory();
      const auto state = getText(lua, 2), fact = getText(lua, 3), target = getText(lua, 6, true);
      const auto lifetime = luaL_checknumber(lua, 5);
      auto value = getMemoryValue(lua, 4);
      lua_pushboolean(lua, memory.remember({std::string(state), std::string(fact), std::string(target)},
        std::move(value), lifetime));
      return 1;
    }

    int recall(lua_State* lua) {
      const auto& memory = getContext(lua).getMemory();
      const auto state = getText(lua, 2), fact = getText(lua, 3), target = getText(lua, 4, true);
      const auto entry = memory.recall({std::string(state), std::string(fact), std::string(target)});
      if (!entry) {
        lua_pushnil(lua);
        return 1;
      }
      pushMemoryValue(lua, entry->value);
      lua_pushnumber(lua, entry->ageSeconds);
      return 2;
    }

    int forget(lua_State* lua) {
      auto& memory = getContext(lua).getMemory();
      const auto state = getText(lua, 2), fact = getText(lua, 3), target = getText(lua, 4, true);
      memory.forget({std::string(state), std::string(fact), std::string(target)});
      return 0;
    }

    int recallEvents(lua_State* lua) {
      const auto events = getContext(lua).getMemory().recallEvents();
      lua_createtable(lua, static_cast<int>(events.size()), 0);
      lua_Integer index = 1;
      for (const auto& entry : events) {
        const auto& event = entry.event;
        lua_createtable(lua, 0, 9);
        lua_pushinteger(lua, static_cast<lua_Integer>(entry.id));
        lua_setfield(lua, -2, "id");
        lua_pushstring(lua, event.type == BehaviorEventType::Noise ? "noise" : "alert");
        lua_setfield(lua, -2, "type");
        pushPoint(lua, event.origin);
        lua_setfield(lua, -2, "origin");
        pushPoint(lua, event.position);
        lua_setfield(lua, -2, "position");
        pushText(lua, event.sourceId);
        lua_setfield(lua, -2, "source_id");
        pushText(lua, event.targetId);
        lua_setfield(lua, -2, "target_id");
        lua_pushnumber(lua, entry.ageSeconds);
        lua_setfield(lua, -2, "age_seconds");
        lua_pushnumber(lua, event.radius);
        lua_setfield(lua, -2, "radius");
        lua_pushnumber(lua, event.memorySeconds);
        lua_setfield(lua, -2, "memory_seconds");
        lua_rawseti(lua, -2, index++);
      }
      return 1;
    }

    int forgetEvent(lua_State* lua) {
      auto& memory = getContext(lua).getMemory();
      const auto id = luaL_checkinteger(lua, 2);
      luaL_argcheck(lua, id > 0, 2, "expected a positive event ID");
      memory.forgetEvent(static_cast<BehaviorMemory::EventId>(id));
      return 0;
    }

    int emitNoise(lua_State* lua) {
      const auto& context = getContext(lua);
      const auto point = getPoint(lua, 2);
      const auto radius = getFloat(lua, 3);
      const auto lifetime = luaL_optnumber(lua, 4, 5.0);
      lua_pushboolean(lua, context.emitNoise(point, radius, lifetime));
      return 1;
    }

    int emitAlert(lua_State* lua) {
      const auto& context = getContext(lua);
      const auto point = getPoint(lua, 2);
      const auto radius = getFloat(lua, 3);
      const auto target = getText(lua, 4, true);
      const auto lifetime = luaL_optnumber(lua, 5, 10.0);
      lua_pushboolean(lua, context.emitAlert(point, radius, std::string(target), lifetime));
      return 1;
    }

    int findPath(lua_State* lua) {
      const auto& context = getContext(lua);
      const auto destination = getPoint(lua, 2);
      const auto subject = getText(lua, 3, true);
      const auto path = context.findPath(destination, std::string(subject));
      if (path.empty()) {
        lua_pushnil(lua);
        return 1;
      }
      lua_createtable(lua, static_cast<int>(path.size()), 0);
      lua_Integer index = 1;
      for (const auto point : path) {
        pushPoint(lua, point);
        lua_rawseti(lua, -2, index++);
      }
      return 1;
    }

    int observeEntity(lua_State* lua) {
      const auto& context = getContext(lua);
      const auto id = getText(lua, 2);
      const auto range = getFloat(lua, 3);
      const auto observation = context.observeEntity(std::string(id), range);
      if (!observation) {
        lua_pushnil(lua);
        return 1;
      }
      lua_createtable(lua, 0, 1);
      if (observation->visiblePosition) {
        pushPoint(lua, *observation->visiblePosition);
        lua_setfield(lua, -2, "visible_position");
      }
      return 1;
    }

    void registerContext(lua_State* lua) {
      const luaL_Reg methods[] = {
        {"get_position", [](lua_State* state) -> int { pushPoint(state, getContext(state).getPosition()); return 1; }},
        {"get_delta_time", [](lua_State* state) -> int { lua_pushnumber(state, getContext(state).getDeltaTime()); return 1; }},
        {"get_movement_status", [](lua_State* state) -> int {
          lua_pushstring(state, movementName(getContext(state).getMovementStatus()));
          return 1;
        }},
        {"get_numeric_value", [](lua_State* state) -> int {
          const auto& context = getContext(state);
          const auto value = context.getNumericValue(std::string(getText(state, 2)));
          if (value) lua_pushnumber(state, *value);
          else lua_pushnil(state);
          return 1;
        }},
        {"observe_entity", observeEntity},
        {"remember", remember}, {"recall", recall}, {"forget", forget},
        {"recall_events", recallEvents}, {"forget_event", forgetEvent},
        {"emit_noise", emitNoise}, {"emit_alert", emitAlert}, {"find_path", findPath},
        {nullptr, nullptr}
      };
      luaL_newmetatable(lua, contextType);
      lua_newtable(lua);
      luaL_setfuncs(lua, methods, 0);
      lua_setfield(lua, -2, "__index");
      lua_pushboolean(lua, false);
      lua_setfield(lua, -2, "__metatable");
      lua_pop(lua, 1);
    }

    bool copySettings(lua_State* source, int index, lua_State* destination) {
      if (lua_isnil(source, index)) {
        lua_newtable(destination);
        return true;
      }
      if (!lua_istable(source, index) || !lua_checkstack(source, 4) || !lua_checkstack(destination, 6)) return false;

      // Pin both tables while copying their contents. A worklist preserves shared and cyclic tables
      // without recursing or exposing the entity's own Lua VM to the behavior.
      std::vector<std::pair<int, int>> tables;
      std::unordered_map<const void*, int> copies;
      const auto copyValue = [&](int value) {
        switch (lua_type(source, value)) {
          case LUA_TBOOLEAN: lua_pushboolean(destination, lua_toboolean(source, value)); break;
          case LUA_TNUMBER:
            if (lua_isinteger(source, value)) lua_pushinteger(destination, lua_tointeger(source, value));
            else lua_pushnumber(destination, lua_tonumber(source, value));
            break;
          case LUA_TSTRING: {
            size_t size = 0;
            const auto* text = lua_tolstring(source, value, &size);
            lua_pushlstring(destination, text, size);
            break;
          }
          case LUA_TTABLE: {
            value = lua_absindex(source, value);
            const auto identity = lua_topointer(source, value);
            if (const auto prior = copies.find(identity); prior != copies.end()) {
              lua_rawgeti(destination, LUA_REGISTRYINDEX, prior->second);
              break;
            }
            lua_newtable(destination);
            lua_pushvalue(destination, -1);
            const auto targetRef = luaL_ref(destination, LUA_REGISTRYINDEX);
            lua_pushvalue(source, value);
            const auto sourceRef = luaL_ref(source, LUA_REGISTRYINDEX);
            tables.emplace_back(sourceRef, targetRef);
            copies.emplace(identity, targetRef);
            break;
          }
          default: return false;
        }
        return true;
      };

      const int sourceTop = lua_gettop(source);
      const int destTop = lua_gettop(destination);
      copyValue(index);
      bool valid = true;
      for (size_t i = 0; valid && i < tables.size(); ++i) {
        const auto [from, to] = tables[i];
        lua_rawgeti(source, LUA_REGISTRYINDEX, from);
        lua_rawgeti(destination, LUA_REGISTRYINDEX, to);
        lua_pushnil(source);
        while (lua_next(source, sourceTop + 1)) {
          const auto keyType = lua_type(source, -2);
          if ((keyType != LUA_TSTRING && keyType != LUA_TNUMBER && keyType != LUA_TBOOLEAN) ||
              !copyValue(-2) || !copyValue(-1)) {
            valid = false;
            break;
          }
          lua_rawset(destination, destTop + 2);
          lua_pop(source, 1);
        }
        lua_settop(source, sourceTop);
        lua_settop(destination, destTop + 1);
      }
      for (const auto& [from, to] : tables) {
        luaL_unref(source, LUA_REGISTRYINDEX, from);
        luaL_unref(destination, LUA_REGISTRYINDEX, to);
      }
      if (!valid) lua_settop(destination, destTop);
      return valid;
    }

    struct LuaBehavior {
      std::unique_ptr<lua_State, decltype(&lua_close)> vm{luaL_newstate(), lua_close};
      Utilities::LogsManager& logs;
      std::string path;
      int update = LUA_NOREF;
      int state = LUA_NOREF;
      int settings = LUA_NOREF;

      LuaBehavior(std::string path, Utilities::LogsManager& logs) : logs(logs), path(std::move(path)) {}

      void logError(const char* reason) const {
        logs.logError("Lua behavior '" + path + "': " + (reason ? reason : "unknown Lua error"));
      }

      MovementIntent decide(const BehaviorContext& context) {
        if (update == LUA_NOREF) return {};
        auto* lua = vm.get();
        // Keep the userdata on our stack during the call. A retained Lua reference becomes
        // invalid as soon as this decision returns, including when the callback raises an error.
        auto* handle = new (lua_newuserdatauv(lua, sizeof(ContextHandle), 0)) ContextHandle(&context);
        luaL_setmetatable(lua, contextType);
        lua_rawgeti(lua, LUA_REGISTRYINDEX, update);
        lua_pushvalue(lua, -2);
        lua_rawgeti(lua, LUA_REGISTRYINDEX, state);
        lua_rawgeti(lua, LUA_REGISTRYINDEX, settings);
        const int status = lua_pcall(lua, 3, 1, 0);
        *handle = nullptr;

        MovementIntent intent;
        const bool returnedNil = status == LUA_OK && lua_isnil(lua, -1);
        if (status == LUA_OK && !returnedNil) intent.destination = readPoint(lua, -1);
        if (status != LUA_OK || (!returnedNil && !intent.destination)) {
          logError(status == LUA_OK ? "update must return nil or a point with finite x and y coordinates" :
            lua_tostring(lua, -1));
          luaL_unref(lua, LUA_REGISTRYINDEX, update);
          update = LUA_NOREF;
        }
        lua_pop(lua, 2);
        return intent;
      }
    };
  }

  BehaviorDecision loadLuaBehavior(const std::string& path, lua_State* source, int settings,
      Utilities::LogsManager& logs) {
    auto behavior = std::make_shared<LuaBehavior>(path, logs);
    auto* lua = behavior->vm.get();
    if (!lua) {
      behavior->logError("could not create a Lua state");
      return {};
    }

    Utilities::LuaStateWrapper::initializeSafeState(lua);
    registerContext(lua);
    if (!copySettings(source, settings, lua)) {
      behavior->logError("settings must be a table of data values with string, number, or boolean keys");
      return {};
    }
    behavior->settings = luaL_ref(lua, LUA_REGISTRYINDEX);
    lua_newtable(lua);
    behavior->state = luaL_ref(lua, LUA_REGISTRYINDEX);

    if (luaL_loadfilex(lua, path.c_str(), "t") != LUA_OK || lua_pcall(lua, 0, 1, 0) != LUA_OK) {
      behavior->logError(lua_tostring(lua, -1));
      return {};
    }
    if (!lua_istable(lua, -1)) {
      behavior->logError("script must return a table with an update function");
      return {};
    }
    lua_pushliteral(lua, "update");
    lua_rawget(lua, -2);
    if (!lua_isfunction(lua, -1)) {
      behavior->logError("script must return a table with an update function");
      return {};
    }
    behavior->update = luaL_ref(lua, LUA_REGISTRYINDEX);
    lua_pop(lua, 1);
    return [behavior = std::move(behavior)](const BehaviorContext& context) { return behavior->decide(context); };
  }
}
