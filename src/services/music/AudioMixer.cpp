#include "AudioMixer.h"

#include <algorithm>
#include <utility>

namespace Project::Music {
  bool AudioMixer::playEffect(SoundEffect effect) noexcept {
    const auto available = std::find_if(effects.begin(), effects.end(), [](const auto& voice) {
      return !voice.busy();
    });
    if (available == effects.end()) return false;
    available->sample.reset();
    available->volume = effect.volume;
    available->player.play(std::move(effect.score), false);
    return true;
  }

  bool AudioMixer::playSample(SampleClip clip) noexcept {
    if (!clip || clip->empty()) return false;
    const auto available = std::find_if(effects.begin(), effects.end(), [](const auto& voice) {
      return !voice.busy();
    });
    if (available == effects.end()) return false;
    available->player.stop();
    available->sample = std::move(clip);
    available->position = 0;
    return true;
  }

  void AudioMixer::render(float* output, std::size_t frames) noexcept {
    if (streamed) streamed->render(output, frames);
    else music.render(output, frames);
    for (std::size_t frame = 0; frame < frames; ++frame) output[frame] *= volumes.music;

    std::array<float, 512> scratch;
    for (auto& voice : effects) {
      if (voice.sample) {
        const auto count = std::min(frames, voice.sample->size() - voice.position);
        for (std::size_t frame = 0; frame < count; ++frame)
          output[frame] += (*voice.sample)[voice.position + frame] * volumes.effects;
        voice.position += count;
        continue;
      }
      const auto gain = voice.volume * volumes.effects;
      for (std::size_t begin = 0; begin < frames && voice.player.isPlaying();) {
        const auto count = std::min(scratch.size(), frames - begin);
        voice.player.render(scratch.data(), count);
        for (std::size_t i = 0; i < count; ++i) output[begin + i] += scratch[i] * gain;
        begin += count;
      }
    }

    for (std::size_t i = 0; i < frames; ++i) output[i] = std::clamp(output[i], -1.0f, 1.0f);
  }
}
