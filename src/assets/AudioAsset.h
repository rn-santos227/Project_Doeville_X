#ifndef AUDIO_ASSET_H
#define AUDIO_ASSET_H

#include "BaseAsset.h"
#include "services/music/SampledAudio.h"

namespace Project::Assets {
  class AudioAsset : public BaseAsset {
  public:
    AudioAsset(SDL_Renderer* renderer, Utilities::LogsManager& logsManager, Handlers::ResourcesHandler& resourcesHandler,
      const std::string& id, const std::string& path, AssetCategory category);

    const Music::SampleClip& getClip() const { return clip; }
    const std::string& getPath() const { return data.path; }
    bool loadFromLua(const std::string&, const std::string&) override { return false; }

  private:
    Music::SampleClip clip;
  };
}

#endif
