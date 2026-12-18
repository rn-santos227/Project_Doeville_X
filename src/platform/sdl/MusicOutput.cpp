#include "MusicOutput.h"

#include <SDL.h>
#include <stdexcept>
#include <string>
#include <utility>

namespace Project::Music {
  MusicOutput::~MusicOutput() { close(); }

  void MusicOutput::open() {
    if (device) return;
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

  void MusicOutput::stop() noexcept {
    if (!device) return;
    SDL_LockAudioDevice(device);
    mixer.musicPlayer().stop();
    SDL_UnlockAudioDevice(device);
  }

  void MusicOutput::close() noexcept {
    if (!device) return;
    SDL_CloseAudioDevice(device);
    device = 0;
    mixer = AudioMixer{};
    SDL_QuitSubSystem(SDL_INIT_AUDIO);
  }

  void SDLCALL MusicOutput::render(void* context, Uint8* bytes, int length) noexcept {
    auto& output = *static_cast<MusicOutput*>(context);
    output.mixer.render(reinterpret_cast<float*>(bytes), static_cast<std::size_t>(length) / sizeof(float));
  }
}
