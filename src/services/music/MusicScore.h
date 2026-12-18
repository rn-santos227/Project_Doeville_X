#ifndef MUSIC_SCORE_H
#define MUSIC_SCORE_H

#include <cstddef>
#include <cstdint>
#include <string_view>
#include <vector>

namespace Project::Music {
  inline constexpr int SampleRate = 48000;
  inline constexpr std::size_t MaxVoices = 8;
  using Frame = std::uint64_t;

  enum class Instrument { Sine, Pluck, Bright, Triangle };

  struct Note {
    Frame start;
    Frame end;
    double angularStep;
    float gain;
  };

  struct Voice {
    Instrument instrument = Instrument::Sine;
    std::vector<Note> notes;
  };

  struct Score {
    std::vector<Voice> voices;
    std::vector<Frame> barEnds;
  };

  // Parse and schedule score text, reporting invalid notation with its line number.
  Score parseScore(std::string_view text);
}

#endif
