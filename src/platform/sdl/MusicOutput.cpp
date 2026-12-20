#include "MusicOutput.h"

#include <SDL.h>
#include <cmath>
#include <stdexcept>
#include <string>
#include <utility>

#include "utilities/logs_manager/LogsManager.h"

namespace Project::Music {
  MusicOutput::~MusicOutput() { close(); }

  void MusicOutput::open() {
    if (device) return;
    mixer.setVolumes(volumes);
    if (SDL_InitSubSystem(SDL_INIT_AUDIO) != 0) {
      throw std::runtime_error("Audio initialization failed: " + std::string(SDL_GetError()));
    }
    SDL_AudioSpec format{};
    format.freq = SampleRate;
    format.format = AUDIO_F32SYS;
    format.channels = 1;
    format.samples = 512;
    format.callback = render;
    format.userdata = this;
    device = SDL_OpenAudioDevice(nullptr, 0, &format, nullptr, 0);
    if (!device) {
      // Balance the subsystem reference on failure, even if building the error throws.
      char error[512];
      SDL_strlcpy(error, SDL_GetError(), sizeof(error));
      SDL_QuitSubSystem(SDL_INIT_AUDIO);
      throw std::runtime_error("Could not open the audio device: " + std::string(error));
    }
  }

  void MusicOutput::play(std::string_view text, bool loop) {
    auto score = parseScore(text);
    open();
    SDL_LockAudioDevice(device);
    auto previous = std::move(stream);
    mixer.setStream(nullptr);
    mixer.musicPlayer().play(std::move(score), loop);
    SDL_UnlockAudioDevice(device);
    SDL_PauseAudioDevice(device, 0);
  }

  void MusicOutput::queue(std::string_view text, bool loop) {
    queue(parseScore(text), loop);
  }

  void MusicOutput::queue(Score score, bool loop) {
    open();
    SDL_LockAudioDevice(device);
    auto previous = std::move(stream);
    mixer.setStream(nullptr);
    mixer.musicPlayer().queue(std::move(score), loop);
    SDL_UnlockAudioDevice(device);
    SDL_PauseAudioDevice(device, 0);
  }

  bool MusicOutput::playEffect(SoundEffect effect) {
    open();
    SDL_LockAudioDevice(device);
    const bool started = mixer.playEffect(std::move(effect));
    SDL_UnlockAudioDevice(device);
    if (started) SDL_PauseAudioDevice(device, 0);
    return started;
  }

  bool MusicOutput::playSample(SampleClip clip) {
    open();
    SDL_LockAudioDevice(device);
    const bool started = mixer.playSample(std::move(clip));
    SDL_UnlockAudioDevice(device);
    if (started) SDL_PauseAudioDevice(device, 0);
    return started;
  }

  void MusicOutput::playStream(const std::string& path, bool loop) {
    auto next = std::make_unique<StreamedMusic>(path, loop);
    open();
    SDL_LockAudioDevice(device);
    auto previous = std::exchange(stream, std::move(next));
    mixer.musicPlayer().stop();
    mixer.setStream(stream.get());
    SDL_UnlockAudioDevice(device);
    SDL_PauseAudioDevice(device, 0);
  }

  void MusicOutput::loadSettings(Utilities::LogsManager& logs) {
    try {
      if (const auto stored = loadAudioVolumes()) {
        volumes = *stored;
        if (device) SDL_LockAudioDevice(device);
        mixer.setVolumes(volumes);
        if (device) SDL_UnlockAudioDevice(device);
        logs.logMessage("Restored audio volumes: music=" + std::to_string(std::lround(volumes.music * 100)) +
          "% effects=" + std::to_string(std::lround(volumes.effects * 100)) + "%");
      }
    } catch (const std::exception& error) {
      logs.logWarning("Using default audio volumes: " + std::string(error.what()));
    }
  }

  float MusicOutput::volume(AudioBus bus) const noexcept {
    return bus == AudioBus::Music ? volumes.music : volumes.effects;
  }

  void MusicOutput::setVolume(AudioBus bus, float gain) {
    auto updated = volumes;
    (bus == AudioBus::Music ? updated.music : updated.effects) = gain;
    saveAudioVolumes(updated);
    volumes = updated;
    if (device) SDL_LockAudioDevice(device);
    mixer.setVolumes(volumes);
    if (device) SDL_UnlockAudioDevice(device);
  }

  void MusicOutput::stop() noexcept {
    if (!device) return;
    SDL_LockAudioDevice(device);
    auto previous = std::move(stream);
    mixer.setStream(nullptr);
    mixer.musicPlayer().stop();
    SDL_UnlockAudioDevice(device);
  }

  void MusicOutput::close() noexcept {
    if (!device) return;
    SDL_CloseAudioDevice(device);
    device = 0;
    mixer = AudioMixer{};
    stream.reset();
    SDL_QuitSubSystem(SDL_INIT_AUDIO);
  }

  void SDLCALL MusicOutput::render(void* context, Uint8* bytes, int length) noexcept {
    auto& output = *static_cast<MusicOutput*>(context);
    output.mixer.render(reinterpret_cast<float*>(bytes), static_cast<std::size_t>(length) / sizeof(float));
  }
}
