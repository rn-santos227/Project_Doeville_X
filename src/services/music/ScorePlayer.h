#ifndef MUSIC_SCORE_PLAYER_H
#define MUSIC_SCORE_PLAYER_H

#include "MusicScore.h"

#include <array>

namespace Project::Music {
  class ScorePlayer {
  public:
    void play(Score score, bool loop) noexcept;
    void queue(Score score, bool loop) noexcept;
    void stop() noexcept;
    void render(float* output, std::size_t frames) noexcept;
    bool isPlaying() const noexcept {
      return playing && (pending || slots[active].loop || position < slots[active].score.barEnds.back());
    }

  private:
    struct Playback {
      Score score;
      bool loop = false;
    };

    void rewind() noexcept;
    float nextSample() noexcept;
    void beginFade() noexcept;

    std::array<Playback, 2> slots;
    std::array<std::size_t, MaxVoices> noteIndices{};
    unsigned active = 0;
    bool playing = false;
    bool pending = false;
    Frame position = 0;
    Frame switchAt = 0;
    unsigned fadeFrames = 0;
    float previousSample = 0.0f;
    float fadeFrom = 0.0f;
  };
}

#endif
