#include "AudioAsset.h"

namespace Project::Assets {
  AudioAsset::AudioAsset(SDL_Renderer* renderer, Utilities::LogsManager& logsManager, Handlers::ResourcesHandler& resourcesHandler,
      const std::string& id, const std::string& path, AssetCategory category)
    : BaseAsset(renderer, logsManager, resourcesHandler) {
    data.texture = nullptr;
    data.name = id;
    data.path = path;
    data.category = category;
    if (category == AssetCategory::AUDIO) clip = Music::loadSampleClip(path);
    else {
      const Music::PcmReader validation(path); // Validate the header without loading the track.
    }
  }
}
