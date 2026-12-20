#ifndef SAMPLED_AUDIO_H
#define SAMPLED_AUDIO_H

#include "MusicScore.h"

#include <array>
#include <atomic>
#include <fstream>
#include <memory>
#include <string>
#include <thread>

namespace Project::Music {
  inline constexpr Frame MaxEffectFrames = 5 * SampleRate;
  using SampleClip = std::shared_ptr<const std::vector<float>>;

  class PcmReader {
  public:
    explicit PcmReader(const std::string& path);
    std::uint32_t frameCount() const noexcept { return frames; }
    std::size_t read(float* output, std::size_t count);
    void rewind();

  private:
    std::ifstream input;
    std::uint32_t frames = 0;
    std::uint32_t remaining = 0;
  };

  SampleClip loadSampleClip(const std::string& path);

  class StreamedMusic {
  public:
    StreamedMusic(const std::string& path, bool loop);
    ~StreamedMusic();
    StreamedMusic(const StreamedMusic&) = delete;
    StreamedMusic& operator=(const StreamedMusic&) = delete;

    // Only the SDL audio thread consumes the ring. Reads short of the request yield silence.
    void render(float* output, std::size_t count) noexcept;

  private:
    // The file is read exclusively by the producer once its thread has started.
    bool fill();
    void produce() noexcept;

    static constexpr std::size_t BufferFrames = 32768;
    PcmReader reader;
    bool loop;
    std::array<float, BufferFrames> buffer{};
    std::atomic<std::size_t> written{0};
    std::atomic<std::size_t> consumed{0};
    std::atomic<bool> stopping{false};
    std::thread worker;
  };
}

#endif
