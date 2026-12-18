#ifndef LUA_BEHAVIOR_H
#define LUA_BEHAVIOR_H

#include <lua.hpp>

#include "NativeBehavior.h"

namespace Project::Utilities { class LogsManager; }

namespace Project::Components {
  BehaviorDecision loadLuaBehavior(const std::string& path, lua_State* source, int settings,
    Utilities::LogsManager& logs);
}

#endif
