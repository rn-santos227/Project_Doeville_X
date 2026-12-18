#include "BehaviorMemory.h"

#include <algorithm>
#include <cmath>
#include <tuple>
#include <utility>

namespace Project::Components {
  bool BehaviorMemory::Key::operator<(const Key& other) const {
    return std::tie(state, fact, targetId) < std::tie(other.state, other.fact, other.targetId);
  }

  bool BehaviorMemory::remember(Key key, Value value, double lifetimeSeconds) {
    if (key.state.empty() || key.fact.empty() || !std::isfinite(lifetimeSeconds) || lifetimeSeconds <= 0.0) {
      return false;
    }

    entries.insert_or_assign(std::move(key), Entry{std::move(value), elapsed, elapsed + lifetimeSeconds});
    return true;
  }

  std::optional<BehaviorMemory::Fact> BehaviorMemory::recall(const Key& key) const {
    const auto it = entries.find(key);
    if (it == entries.end()) return std::nullopt;
    return Fact{it->second.value, elapsed - it->second.recordedAt};
  }

  void BehaviorMemory::forget(const Key& key) {
    entries.erase(key);
  }

  void BehaviorMemory::rememberEvent(const BehaviorEvent& event) {
    events.push_back({nextEventId++, event, elapsed});
  }

  std::vector<BehaviorMemory::RememberedEvent> BehaviorMemory::recallEvents() const {
    std::vector<RememberedEvent> result;
    result.reserve(events.size());
    for (const auto& entry : events) {
      result.push_back({entry.id, entry.event, elapsed - entry.recordedAt});
    }
    return result;
  }

  void BehaviorMemory::forgetEvent(EventId id) {
    events.erase(std::remove_if(events.begin(), events.end(),
      [id](const EventEntry& entry) { return entry.id == id; }), events.end());
  }

  void BehaviorMemory::advance(double deltaTime) {
    elapsed += deltaTime;
    for (auto it = entries.begin(); it != entries.end();) {
      if (it->second.expiresAt <= elapsed) it = entries.erase(it);
      else ++it;
    }
    events.erase(std::remove_if(events.begin(), events.end(), [this](const EventEntry& entry) {
      return elapsed - entry.recordedAt >= entry.event.memorySeconds;
    }), events.end());
  }
}
