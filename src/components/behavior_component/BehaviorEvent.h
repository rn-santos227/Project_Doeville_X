#ifndef BEHAVIOR_EVENT_H
#define BEHAVIOR_EVENT_H

#include <string>

#include <SDL_rect.h>

namespace Project::Components {
  enum class BehaviorEventType { Noise, Alert };

  struct BehaviorEvent {
    BehaviorEventType type;
    SDL_FPoint origin;
    SDL_FPoint position;  // Where to investigate. For an alert, this can differ from the sender's location.
    float radius;
    double memorySeconds;
    std::string sourceId;
    std::string targetId;
  };
}

#endif
