#ifndef BEHAVIOR_SYSTEM_H
#define BEHAVIOR_SYSTEM_H

#include <vector>

#include "components/behavior_component/BehaviorEvent.h"
#include "interfaces/update_interface/Updatable.h"

namespace Project { namespace Components { class BehaviorComponent; } }
namespace Project { namespace Entities { class Entity; } }

namespace Project::Systems {
  class BehaviorSystem : public Project::Interfaces::Updatable {
  public:
    void update(float deltaTime) override;
    // Events are delivered on the next positive simulation tick. An alert's radius is centered on its sender.
    bool emitNoise(SDL_FPoint position, float radius, std::string sourceId = {}, double memorySeconds = 5.0);
    bool emitAlert(const Entities::Entity& sender, SDL_FPoint position, float radius,
      std::string targetId = {}, double memorySeconds = 10.0);
    
    void add(Project::Components::BehaviorComponent* component);
    void remove(Project::Components::BehaviorComponent* component);
    void clear();

  private:
    bool enqueue(Components::BehaviorEvent event);

    std::vector<Project::Components::BehaviorComponent*> components;
    std::vector<Components::BehaviorEvent> pendingEvents;
  };
}

#endif
