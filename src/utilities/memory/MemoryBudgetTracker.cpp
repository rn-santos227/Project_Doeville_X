#include "MemoryBudgetTracker.h"

#include <limits>
#include <stdexcept>

#include "libraries/categories/MemorySystemCategories.h"

namespace Project::Utilities {
  namespace MemorySystems = Project::Libraries::Categories::MemorySystems;
  MemoryBudgetTracker::MemoryBudgetTracker(LogsManager& logs)
  : logsManager(logs) {
    state->budgets[MemorySystem::Textures] = std::numeric_limits<std::size_t>::max();
    state->budgets[MemorySystem::Meshes] = std::numeric_limits<std::size_t>::max();
    state->budgets[MemorySystem::Audio] = std::numeric_limits<std::size_t>::max();
    state->usage[MemorySystem::Textures] = 0;
    state->usage[MemorySystem::Meshes] = 0;
    state->usage[MemorySystem::Audio] = 0;
  }

  void MemoryBudgetTracker::setBudget(MemorySystem system, std::size_t bytes) {
    std::lock_guard<std::mutex> lock(state->mutex);
    state->budgets[system] = bytes;
  }

  bool MemoryBudgetTracker::allocate(MemorySystem system, std::size_t bytes) {
    std::lock_guard<std::mutex> lock(state->mutex);
    if (bytes > std::numeric_limits<std::size_t>::max() - state->usage[system]) return false;
    state->usage[system] += bytes;
    Profiler::getInstance().setMemoryUsage(systemName(system), state->usage[system]);
    if (state->usage[system] > state->budgets[system]) {
      logsManager.logWarning(std::string("Memory budget exceeded for ") + systemName(system));
      return false;
    }
    return true;
  }

  void MemoryBudgetTracker::release(MemorySystem system, std::size_t bytes) {
    std::lock_guard<std::mutex> lock(state->mutex);
    if (state->usage[system] >= bytes) {
      state->usage[system] -= bytes;
    } else {
      state->usage[system] = 0;
    }
    Profiler::getInstance().setMemoryUsage(systemName(system), state->usage[system]);
  }

  std::size_t MemoryBudgetTracker::getUsage(MemorySystem system) const {
    std::lock_guard<std::mutex> lock(state->mutex);
    auto it = state->usage.find(system);
    if (it != state->usage.end()) return it->second;
    return 0;
  }

  MemoryBudgetTracker::Reservation MemoryBudgetTracker::reserver(MemorySystem system) const {
    return [account = state, system](std::size_t bytes) -> std::shared_ptr<void> {
      // Leases own only accounting state, never the engine or its logger.
      {
        std::lock_guard<std::mutex> lock(account->mutex);
        auto& used = account->usage[system];
        if (used > account->budgets[system] || bytes > account->budgets[system] - used)
          throw std::runtime_error("Resource memory budget exceeded");
        used += bytes;
      }
      unsigned char* marker = nullptr;
      try { marker = new unsigned char; }
      catch (...) { std::lock_guard<std::mutex> lock(account->mutex); account->usage[system] -= bytes; throw; }
      // shared_ptr invokes this deleter even if its control-block allocation fails.
      auto token = std::shared_ptr<void>(marker, [account, system, bytes](void* pointer) {
        delete static_cast<unsigned char*>(pointer);
        std::lock_guard<std::mutex> lock(account->mutex);
        account->usage[system] -= bytes;
      });
      return token;
    };
  }

  const char* MemoryBudgetTracker::systemName(MemorySystem system) const {
    switch (system) {
      case MemorySystem::Textures: return MemorySystems::TEXTURE;
      case MemorySystem::Meshes: return MemorySystems::MESHES;
      case MemorySystem::Audio: return MemorySystems::AUDIO;
    }
    return MemorySystems::UNKNOWN;
  }
}
