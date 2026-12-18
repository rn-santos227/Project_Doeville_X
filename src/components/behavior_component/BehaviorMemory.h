#ifndef BEHAVIOR_MEMORY_H
#define BEHAVIOR_MEMORY_H

#include <cstdint>
#include <map>
#include <optional>
#include <string>
#include <variant>
#include <vector>

#include <SDL_rect.h>

#include "BehaviorEvent.h"

namespace Project::Components {
  class BehaviorMemory {
  public:
    using Value = std::variant<bool, float, std::string, SDL_FPoint>;

    struct Key {
      std::string state;
      std::string fact;
      // An empty target ID records a fact about the state itself.
      std::string targetId;

      bool operator<(const Key& other) const;
    };

    struct Fact {
      Value value;
      double ageSeconds;
    };

    using EventId = std::uint64_t;

    struct RememberedEvent {
      EventId id;
      BehaviorEvent event;
      double ageSeconds;
    };

    // Recalling a fact does not refresh it. An invalid lifetime leaves memory unchanged.
    bool remember(Key key, Value value, double lifetimeSeconds);
    std::optional<Fact> recall(const Key& key) const;
    void forget(const Key& key);
    // Returns surviving events in the order this entity received them.
    std::vector<RememberedEvent> recallEvents() const;
    void forgetEvent(EventId id);

  private:
    friend class BehaviorComponent;

    struct Entry {
      Value value;
      double recordedAt;
      double expiresAt;
    };

    struct EventEntry {
      EventId id;
      BehaviorEvent event;
      double recordedAt;
    };

    void rememberEvent(const BehaviorEvent& event);
    void advance(double deltaTime);

    std::map<Key, Entry> entries;
    std::vector<EventEntry> events;
    EventId nextEventId = 1;
    double elapsed = 0.0;
  };
}

#endif
