#ifndef BEHAVIOR_COMPONENT_H
#define BEHAVIOR_COMPONENT_H

#include "NativeBehavior.h"
#include "components/BaseComponent.h"

namespace Project { namespace Entities { class Entity; } }
namespace Project { namespace Systems { class BehaviorSystem; } }

namespace Project::Components {
  class BehaviorComponent : public BaseComponent {
  public:
    explicit BehaviorComponent(Project::Utilities::LogsManager& logsManager);
    ~BehaviorComponent() override = default;

    Project::Entities::Entity* getOwner() const override { return owner; }
    ComponentType getType() const override { return ComponentType::BEHAVIOR; }

    void update(float deltaTime) override;
    void render() override {}
    void build(Project::Utilities::LuaStateWrapper& luaStateWrapper, const std::string& tableName) override;

    void setEntityReference(Project::Entities::Entity* entity) { owner = entity; }
    void setNativeBehavior(const NativeBehavior& behavior);
    const BehaviorMemory& getMemory() const { return memory; }
    void onDetach() override;

  private:
    friend class Systems::BehaviorSystem;

    void update(float deltaTime, const std::vector<BehaviorEvent>& events);
    void releaseMovement();

    Project::Entities::Entity* owner = nullptr;
    BehaviorDecision decision;
    BehaviorMemory memory;
    std::optional<SDL_FPoint> previousDestination;
    float previousDistance = 0.0f;
    bool controlsMovement = false;
  };
}

#endif
