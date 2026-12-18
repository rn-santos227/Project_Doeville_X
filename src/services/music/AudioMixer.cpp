#include "AudioMixer.h"

#include <algorithm>
#include <utility>

namespace Project::Music {
  bool AudioMixer::playEffect(SoundEffect effect) noexcept {
    const auto available = std::find_if(effects.begin(), effects.end(), [](const auto& voice) {
      return !voice.player.isPlaying();
    });
    if (available == effects.end()) return false;
    available->volume = effect.volume;
    available->player.play(std::move(effect.score), false);
    return true;
  }

  void AudioMixer::render(float* output, std::size_t frames) noexcept {
    music.render(output, frames);

    std::array<float, 512> scratch;
    for (auto& voice : effects) {
      for (std::size_t begin = 0; begin < frames && voice.player.isPlaying();) {
        const auto count = std::min(scratch.size(), frames - begin);
        voice.player.render(scratch.data(), count);
        for (std::size_t i = 0; i < count; ++i) output[begin + i] += scratch[i] * voice.volume;
        begin += count;
      }
    }

    for (std::size_t i = 0; i < frames; ++i) output[i] = std::clamp(output[i], -1.0f, 1.0f);
  }
}
