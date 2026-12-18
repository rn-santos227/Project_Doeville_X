#ifndef AUDIO_MIXER_H
#define AUDIO_MIXER_H

#include "ScorePlayer.h"

#include <array>

namespace Project::Music {
  struct SoundEffect {
    Score score;
    float volume = 1.0f;
  };

  inline constexpr std::size_t MaxSimultaneousEffects = 8;
  inline constexpr Frame MaxEffectFrames = 5 * SampleRate;

  class AudioMixer {
  public:
    ScorePlayer& musicPlayer() noexcept { return music; }
    bool playEffect(SoundEffect effect) noexcept;
    void render(float* output, std::size_t frames) noexcept;

  private:
    struct EffectVoice {
      ScorePlayer player;
      float volume = 1.0f;
    };

    ScorePlayer music;
    std::array<EffectVoice, MaxSimultaneousEffects> effects;
  };
}

#endif
