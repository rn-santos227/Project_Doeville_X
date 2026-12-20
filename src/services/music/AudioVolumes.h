#ifndef AUDIO_VOLUMES_H
#define AUDIO_VOLUMES_H

#include <optional>

namespace Project::Music {
  enum class AudioBus { Music, Effects };

  struct AudioVolumes {
    float music = 1.0f;
    float effects = 1.0f;
  };

  std::optional<AudioVolumes> loadAudioVolumes();
  void saveAudioVolumes(AudioVolumes volumes);
}

#endif
