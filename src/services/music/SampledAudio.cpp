#include "SampledAudio.h"

#include <algorithm>
#include <chrono>
#include <stdexcept>
#include <string_view>

#include "helpers/serialization/EndianHelper.h"

namespace Project::Music {
  namespace {
    constexpr std::streamoff HeaderBytes = 8;
    constexpr std::size_t ReadFrames = 4096;
  }

  PcmReader::PcmReader(const std::string& path) : input(path, std::ios::binary) {
    char magic[4]{};
    if (!input.read(magic, sizeof(magic)) || std::string_view(magic, sizeof(magic)) != "DPCM" ||
        !Helpers::readLittleEndian(input, frames) || frames == 0)
      throw std::runtime_error("Invalid PCM audio header: " + path);
    input.seekg(0, std::ios::end);
    const auto expected = HeaderBytes + static_cast<std::streamoff>(frames) * 2;
    if (input.tellg() != std::streampos(expected)) throw std::runtime_error("Invalid PCM audio length: " + path);
    rewind();
  }

  std::size_t PcmReader::read(float* output, std::size_t count) {
    std::array<std::int16_t, ReadFrames> samples;
    const auto framesRead = std::min({count, static_cast<std::size_t>(remaining), samples.size()});
    if (!framesRead) return 0;
    if (!input.read(reinterpret_cast<char*>(samples.data()), static_cast<std::streamsize>(framesRead * sizeof(samples[0]))))
      throw std::runtime_error("Could not read PCM audio samples");
    for (std::size_t frame = 0; frame < framesRead; ++frame)
      output[frame] = Helpers::littleEndianToHost(samples[frame]) / 32768.0f;
    remaining -= static_cast<std::uint32_t>(framesRead);
    return framesRead;
  }

  void PcmReader::rewind() {
    input.seekg(HeaderBytes);
    if (!input) throw std::runtime_error("Could not rewind PCM audio");
    remaining = frames;
  }

  SampleClip loadSampleClip(const std::string& path) {
    PcmReader reader(path);
    if (reader.frameCount() > MaxEffectFrames) throw std::runtime_error("Sampled sound effect exceeds five seconds: " + path);
    auto clip = std::make_shared<std::vector<float>>(reader.frameCount());
    for (std::size_t offset = 0; offset < clip->size();)
      offset += reader.read(clip->data() + offset, clip->size() - offset);
    return clip;
  }

  StreamedMusic::StreamedMusic(const std::string& path, bool loop) : reader(path), loop(loop) {
    fill();
    worker = std::thread(&StreamedMusic::produce, this);
  }

  StreamedMusic::~StreamedMusic() {
    stopping.store(true, std::memory_order_relaxed);
    worker.join();
  }

  bool StreamedMusic::fill() {
    const auto position = written.load(std::memory_order_relaxed);
    const auto available = BufferFrames - (position - consumed.load(std::memory_order_acquire));
    if (!available) {
      std::this_thread::sleep_for(std::chrono::milliseconds(2));
      return true;
    }
    const auto begin = position % BufferFrames;
    const auto limit = std::min(available, BufferFrames - begin);
    auto count = reader.read(buffer.data() + begin, limit);
    if (!count && loop) {
      reader.rewind();
      count = reader.read(buffer.data() + begin, limit);
    }
    written.store(position + count, std::memory_order_release);
    return count != 0;
  }

  void StreamedMusic::produce() noexcept {
    try {
      while (!stopping.load(std::memory_order_relaxed) && fill()) {}
    } catch (const std::exception&) {
      // If the file disappears or becomes unreadable, let the buffered audio drain.
    }
  }

  void StreamedMusic::render(float* output, std::size_t count) noexcept {
    const auto position = consumed.load(std::memory_order_relaxed);
    const auto available = std::min(count, written.load(std::memory_order_acquire) - position);
    const auto begin = position % BufferFrames;
    const auto first = std::min(available, BufferFrames - begin);
    std::copy_n(buffer.data() + begin, first, output);
    std::copy_n(buffer.data(), available - first, output + first);
    std::fill(output + available, output + count, 0.0f);
    consumed.store(position + available, std::memory_order_release);
  }
}
