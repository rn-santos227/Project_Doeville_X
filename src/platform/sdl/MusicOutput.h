#ifndef MUSIC_OUTPUT_H
#define MUSIC_OUTPUT_H

#include "services/music/AudioMixer.h"

#include <SDL_audio.h>

namespace Project::Music {
  // Public commands belong to the game thread. SDL owns the rendering thread.
  class MusicOutput {
  public:
    MusicOutput() = default;
    ~MusicOutput();
    MusicOutput(const MusicOutput&) = delete;
    MusicOutput& operator=(const MusicOutput&) = delete;

    void play(std::string_view text, bool loop);
    void queue(std::string_view text, bool loop);
    void queue(Score score, bool loop);
    bool playEffect(SoundEffect effect);
    void stop() noexcept;
    void close() noexcept;

  private:
    void open();
    static void SDLCALL render(void* context, Uint8* bytes, int length) noexcept;

    AudioMixer mixer;
    SDL_AudioDeviceID device = 0;
  };
}

#endif
