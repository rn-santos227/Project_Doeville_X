#ifndef AUDIO_MIXER_H
#define AUDIO_MIXER_H

#include "ScorePlayer.h"
#include "AudioVolumes.h"
#include "SampledAudio.h"

#include <array>

namespace Project::Music {
  struct SoundEffect {
    Score score;
    float volume = 1.0f;
  };

  inline constexpr std::size_t MaxSimultaneousEffects = 8;

  class AudioMixer {
  public:
    ScorePlayer& musicPlayer() noexcept { return music; }
    void setStream(StreamedMusic* stream) noexcept { streamed = stream; }
    void setVolumes(AudioVolumes settings) noexcept { volumes = settings; }
    bool playEffect(SoundEffect effect) noexcept;
    bool playSample(SampleClip clip) noexcept;
    void render(float* output, std::size_t frames) noexcept;

  private:
    struct EffectVoice {
      ScorePlayer player;
      SampleClip sample;
      std::size_t position = 0;
      float volume = 1.0f;
      bool busy() const noexcept {
        return player.isPlaying() || (sample && position < sample->size());
      }
    };

    ScorePlayer music;
    StreamedMusic* streamed = nullptr;
    AudioVolumes volumes;
    std::array<EffectVoice, MaxSimultaneousEffects> effects;
  };
}

#endif
