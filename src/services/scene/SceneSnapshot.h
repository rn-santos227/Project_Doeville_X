#ifndef SCENE_SNAPSHOT_H
#define SCENE_SNAPSHOT_H

#include <optional>
#include <string>

namespace Project::States { class GameState; }

namespace Project::Scenes {
  void spawn(States::GameState& state, const std::string& templateName, const std::string& id,
    std::optional<float> x, std::optional<float> y, const std::string& layer);
  void save(States::GameState& state, const std::string& slot);
  bool load(States::GameState& state, const std::string& slot);
  bool loadAuthored(States::GameState& state, const std::string& name);
}

#endif
