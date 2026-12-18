#ifndef SOUND_EFFECT_COMPONENT_H
#define SOUND_EFFECT_COMPONENT_H

#include "components/BaseComponent.h"
#include "services/music/AudioMixer.h"

#include <unordered_map>

namespace Project::Components {
  class SoundEffectComponent : public BaseComponent {
  public:
    explicit SoundEffectComponent(Project::Utilities::LogsManager& logs) : BaseComponent(logs) {}

    ComponentType getType() const override { return ComponentType::SOUND_EFFECT; }
    void update(float) override {}
    void render() override {}
    void build(Project::Utilities::LuaStateWrapper& lua, const std::string& tableName) override;
    const Project::Music::SoundEffect* findEffect(const std::string& name) const;

  private:
    std::unordered_map<std::string, Project::Music::SoundEffect> effects;
  };
}

#endif
