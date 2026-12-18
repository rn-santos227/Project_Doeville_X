#include "ScorePlayer.h"

#include <algorithm>
#include <cmath>
#include <utility>

namespace Project::Music {
  namespace {
    constexpr double Pi = 3.141592653589793;
    constexpr unsigned FadeLength = SampleRate / 200;

    float synthesize(const Note& note, Instrument instrument, Frame position) noexcept {
      const auto elapsed = position - note.start;
      const auto length = note.end - note.start;
      const bool pluck = instrument == Instrument::Pluck || instrument == Instrument::Bright;
      const auto attack = std::min(length / 3 + 1, static_cast<Frame>(pluck ? SampleRate / 250 : SampleRate / 125));
      const auto release = std::min(length / 3 + 1, static_cast<Frame>(SampleRate / 60));
      double envelope = std::min({1.0, static_cast<double>(elapsed) / attack,
                                  static_cast<double>(length - 1 - elapsed) / release});
      if (pluck) envelope *= std::exp(-7.0 * static_cast<double>(elapsed) / SampleRate);

      const double phase = note.angularStep * static_cast<double>(elapsed);
      double sample = std::sin(phase);
      if (instrument == Instrument::Bright) {
        constexpr double strengths[] = {1.0, 0.45, 0.24, 0.12};
        for (int harmonic = 2; harmonic <= 4 && harmonic * note.angularStep < Pi; ++harmonic) {
          sample += strengths[harmonic - 1] * std::sin(harmonic * phase);
        }
        sample /= 1.81;
      } else if (instrument == Instrument::Triangle) {
        double sign = -1.0;
        for (int harmonic = 3; harmonic <= 7 && harmonic * note.angularStep < Pi; harmonic += 2) {
          sample += sign * std::sin(harmonic * phase) / (harmonic * harmonic);
          sign = -sign;
        }
        sample *= 8 / (Pi * Pi);
      }
      return static_cast<float>(sample * envelope * note.gain);
    }
  }

  void ScorePlayer::play(Score score, bool loop) noexcept {
    slots[active] = {std::move(score), loop};
    pending = false;
    beginFade();
    rewind();
  }

  void ScorePlayer::queue(Score score, bool loop) noexcept {
    if (!playing) {
      play(std::move(score), loop);
      return;
    }
    const auto& barEnds = slots[active].score.barEnds;
    switchAt = *std::lower_bound(barEnds.begin(), barEnds.end(), position);
    slots[1 - active] = {std::move(score), loop};
    pending = true;
  }

  void ScorePlayer::stop() noexcept {
    pending = false;
    playing = false;
    beginFade();
  }

  void ScorePlayer::rewind() noexcept {
    position = 0;
    noteIndices.fill(0);
    playing = !slots[active].score.barEnds.empty();
  }

  void ScorePlayer::beginFade() noexcept {
    fadeFrom = previousSample;
    fadeFrames = fadeFrom == 0.0f ? 0 : FadeLength;
  }

  float ScorePlayer::nextSample() noexcept {
    if (pending && position == switchAt) {
      active = 1 - active;
      pending = false;
      rewind();
    } else if (playing && position == slots[active].score.barEnds.back()) {
      if (slots[active].loop) rewind();
      else playing = false;
    }
    if (!playing) return 0.0f;

    const auto& voices = slots[active].score.voices;
    float mixed = 0.0f;
    for (std::size_t voice = 0; voice < voices.size(); ++voice) {
      const auto& track = voices[voice];
      auto& index = noteIndices[voice];
      while (index < track.notes.size() && position >= track.notes[index].end) ++index;
      if (index < track.notes.size() && position >= track.notes[index].start) {
        mixed += synthesize(track.notes[index], track.instrument, position);
      }
    }
    ++position;
    return mixed * 0.45f / static_cast<float>(voices.size());
  }

  void ScorePlayer::render(float* output, std::size_t frames) noexcept {
    for (std::size_t frame = 0; frame < frames; ++frame) {
      float sample = nextSample();
      if (fadeFrames != 0) {
        const auto outgoing = static_cast<float>(fadeFrames--) / FadeLength;
        sample = sample * (1.0f - outgoing) + fadeFrom * outgoing;
      }
      output[frame] = previousSample = sample;
    }
  }
}
