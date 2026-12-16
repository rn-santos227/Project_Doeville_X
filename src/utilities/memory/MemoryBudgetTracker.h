#ifndef MEMORY_BUDGET_TRACKER_H
#define MEMORY_BUDGET_TRACKER_H

#include "MemorySystem.h"

#include <cstddef>
#include <functional>
#include <memory>
#include <mutex>
#include <unordered_map>

#include "utilities/logs_manager/LogsManager.h"
#include "utilities/profiler/Profiler.h"

namespace Project::Utilities {
  class MemoryBudgetTracker {
  public:
    explicit MemoryBudgetTracker(LogsManager& logs);

    void setBudget(MemorySystem system, std::size_t bytes);
    bool allocate(MemorySystem system, std::size_t bytes);
    void release(MemorySystem system, std::size_t bytes);
    std::size_t getUsage(MemorySystem system) const;
    using Reservation = std::function<std::shared_ptr<void>(std::size_t)>;
    Reservation reserver(MemorySystem system) const;


  private:
    LogsManager& logsManager;
    struct State {
      std::mutex mutex;
      std::unordered_map<MemorySystem, std::size_t> budgets;
      std::unordered_map<MemorySystem, std::size_t> usage;
    };
    std::shared_ptr<State> state = std::make_shared<State>();

    const char* systemName(MemorySystem system) const;

  };
}

#endif
