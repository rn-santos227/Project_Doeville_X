#ifndef MUSIC_OUTPUT_H
#define MUSIC_OUTPUT_H

#include "services/music/AudioMixer.h"

#include <SDL_audio.h>

namespace Project::Utilities { class LogsManager; }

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
    bool playSample(SampleClip clip);
    void playStream(const std::string& path, bool loop);
    void loadSettings(Utilities::LogsManager& logs);
    float volume(AudioBus bus) const noexcept;
    void setVolume(AudioBus bus, float gain);
    void stop() noexcept;
    void close() noexcept;

  private:
    void open();
    static void SDLCALL render(void* context, Uint8* bytes, int length) noexcept;

    AudioMixer mixer;
    AudioVolumes volumes;
    std::unique_ptr<StreamedMusic> stream;
    SDL_AudioDeviceID device = 0;
  };
}

#endif
