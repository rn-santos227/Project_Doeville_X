#include "MusicScore.h"

#include <algorithm>
#include <array>
#include <charconv>
#include <cmath>
#include <stdexcept>
#include <string>
#include <utility>

namespace Project::Music {
  namespace {
    constexpr int Whole = 128;
    constexpr std::size_t MaxBars = 256;
    constexpr double Tau = 6.283185307179586;

    [[noreturn]] void invalid(std::size_t line, std::string_view reason) {
      throw std::invalid_argument("Music score line " + std::to_string(line) + ": " + std::string(reason));
    }

    std::string_view trim(std::string_view text) {
      const auto start = text.find_first_not_of(" \t\r");
      if (start == text.npos) return {};
      return text.substr(start, text.find_last_not_of(" \t\r") - start + 1);
    }

    std::string_view takeWord(std::string_view& text) {
      const auto split = text.find_first_of(" \t\r");
      const auto word = text.substr(0, split);
      text = split == text.npos ? std::string_view{} : trim(text.substr(split));
      return word;
    }

    int number(std::string_view word, int low, int high, std::size_t line, std::string_view error) {
      if (word.empty()) invalid(line, error);
      int value = 0;
      const auto end = word.data() + word.size();
      const auto result = std::from_chars(word.data(), end, value);
      if (result.ec != std::errc{} || result.ptr != end || value < low || value > high) invalid(line, error);
      return value;
    }

    int duration(std::string_view word, bool allowDot, std::size_t line) {
      const bool dotted = allowDot && !word.empty() && word.back() == '.';
      if (dotted) word.remove_suffix(1);
      const int unit = number(word, 1, 64, line, "expected a duration from /1 through /64");
      if ((unit & (unit - 1)) != 0) invalid(line, "duration denominator must be a power of two");
      const int ticks = Whole / unit;
      return dotted ? ticks + ticks / 2 : ticks;
    }

    int pitchClass(char letter, std::size_t line) {
      constexpr std::array<int, 7> semitones{9, 11, 0, 2, 4, 5, 7};
      if (letter >= 'A' && letter <= 'G') letter += 'a' - 'A';
      if (letter < 'a' || letter > 'g') invalid(line, "expected a note letter from a through g");
      return semitones[letter - 'a'];
    }

    int takePitchClass(std::string_view& word, std::size_t line) {
      if (word.empty()) invalid(line, "expected a pitch");
      int semitones = pitchClass(word.front(), line);
      word.remove_prefix(1);
      if (!word.empty() && (word.front() == '#' || word.front() == 'b')) {
        semitones += word.front() == '#' ? 1 : -1;
        word.remove_prefix(1);
      }
      return semitones;
    }

    Instrument parseInstrument(std::string_view word, std::size_t line) {
      if (word == "sine") return Instrument::Sine;
      if (word == "pluck") return Instrument::Pluck;
      if (word == "bright") return Instrument::Bright;
      if (word == "triangle") return Instrument::Triangle;
      invalid(line, "instrument must be sine, pluck, bright, or triangle");
    }

    struct WrittenNote {
      int pitch;
      int ticks;
      int beamTicks;
      bool accent = false;
      bool staccato = false;
      bool connected = false;
    };

    class Parser {
    public:
      Score parse(std::string_view text);

    private:
      void header(std::string_view lineText);
      void measures(std::string_view lineText);
      void startVoice(std::string_view name);
      void endVoice();
      WrittenNote readNote(std::string_view token);
      int readPitch(std::string_view word) const;
      void addMeasure(const std::vector<WrittenNote>& notes);
      Frame frameAt(int ticks) const;

      Score score;
      std::vector<std::string_view> names;
      std::size_t line = 1;
      std::size_t bars = 0;
      int tempo = 120;
      int pulseTicks = Whole / 4;
      int barTicks = Whole;
      int tonic = 0;
      bool minor = false;
      bool connectedBeams = false;
    };

    Frame Parser::frameAt(int ticks) const {
      const auto divisor = static_cast<Frame>(tempo * pulseTicks);
      return (static_cast<Frame>(ticks) * SampleRate * 60 + divisor / 2) / divisor;
    }

    void Parser::endVoice() {
      if (!score.voices.empty() && (bars == 0 || bars != score.barEnds.size())) {
        invalid(line, "every voice must fill the same number of bars");
      }
    }

    void Parser::startVoice(std::string_view name) {
      endVoice();
      if (names.size() == MaxVoices) invalid(line, "too many voices");
      if (std::find(names.begin(), names.end(), name) != names.end()) invalid(line, "duplicate voice name");
      names.push_back(name);
      score.voices.emplace_back();
      bars = 0;
    }

    void Parser::header(std::string_view text) {
      const auto key = takeWord(text);
      if (key == "voice") {
        const auto name = takeWord(text);
        if (name.empty() || !text.empty()) invalid(line, "expected one voice name");
        startVoice(name);
        return;
      }
      if (key == "instrument") {
        if (score.voices.empty()) startVoice("lead");
        if (bars != 0) invalid(line, "place the instrument before the voice's first bar");
        score.voices.back().instrument = parseInstrument(text, line);
        return;
      }
      if (!score.voices.empty()) invalid(line, "place score settings before the first voice or bar");

      if (key == "tempo") {
        tempo = number(takeWord(text), 20, 400, line, "tempo must be an integer from 20 to 400");
        if (!text.empty()) {
          if (text.front() != '/') invalid(line, "expected a tempo beat unit such as /4 or /4.");
          pulseTicks = duration(text.substr(1), true, line);
        } else {
          pulseTicks = Whole / 4;
        }
      } else if (key == "meter") {
        const auto slash = text.find('/');
        if (slash == text.npos) invalid(line, "expected a meter such as 4/4");
        const int count = number(text.substr(0, slash), 1, 32, line, "meter numerator must be from 1 to 32");
        barTicks = count * duration(text.substr(slash + 1), false, line);
      } else if (key == "scale") {
        auto root = takeWord(text);
        tonic = takePitchClass(root, line);
        minor = text == "minor" || text == "natural minor";
        if (!root.empty() || (!minor && text != "major")) invalid(line, "expected a scale such as C major or A minor");
      } else if (key == "beam") {
        if (text != "plain" && text != "connected") invalid(line, "beam must be plain or connected");
        connectedBeams = text == "connected";
      } else {
        invalid(line, "unknown score setting");
      }
    }

    int Parser::readPitch(std::string_view word) const {
      if (word == "r") return -1;
      int semitones;
      if (!word.empty() && word.front() == '@') {
        constexpr std::array<int, 7> majorSteps{0, 2, 4, 5, 7, 9, 11};
        constexpr std::array<int, 7> minorSteps{0, 2, 3, 5, 7, 8, 10};
        word.remove_prefix(1);
        const auto colon = word.find(':');
        if (colon == word.npos) invalid(line, "expected a scale degree and octave such as @3:4");
        const int degree = number(word.substr(0, colon), 1, 7, line, "scale degree must be from 1 to 7");
        semitones = tonic + (minor ? minorSteps : majorSteps)[degree - 1];
        word.remove_prefix(colon + 1);
      } else {
        semitones = takePitchClass(word, line);
      }
      const int octave = number(word, -1, 9, line, "expected a pitch octave from -1 to 9");
      const int midi = (octave + 1) * 12 + semitones;
      if (midi < 0 || midi > 127) invalid(line, "pitch is outside the supported range C-1 through G9");
      return midi;
    }

    WrittenNote Parser::readNote(std::string_view token) {
      const auto slash = token.find('/');
      if (slash == token.npos) invalid(line, "expected a note and duration such as c4/8");
      const int pitch = readPitch(token.substr(0, slash));
      auto length = token.substr(slash + 1);
      const auto modifier = length.find('{');
      const auto durationText = length.substr(0, modifier);
      const int ticks = duration(durationText, true, line);
      const int baseTicks = durationText.back() == '.' ? ticks * 2 / 3 : ticks;
      WrittenNote note{pitch, ticks, baseTicks};
      if (modifier == length.npos) return note;
      if (pitch < 0 || length.back() != '}') invalid(line, "expected note modifiers in braces");

      auto modifiers = length.substr(modifier + 1, length.size() - modifier - 2);
      while (true) {
        const auto comma = modifiers.find(',');
        const auto option = modifiers.substr(0, comma);
        if (option == "accent") note.accent = true;
        else if (option == "staccato") note.staccato = true;
        else if (option != "stem=up" && option != "stem=down") invalid(line, "unknown note modifier");
        if (comma == modifiers.npos) break;
        modifiers.remove_prefix(comma + 1);
      }
      return note;
    }

    void Parser::addMeasure(const std::vector<WrittenNote>& notes) {
      if (bars == MaxBars) invalid(line, "too many bars");
      if (score.voices.size() > 1 && bars == score.barEnds.size()) invalid(line, "all voices must have the same bar count");
      const int start = static_cast<int>(bars) * barTicks;
      int position = start;
      for (const auto& note : notes) {
        const auto beginFrame = frameAt(position);
        position += note.ticks;
        if (position > start + barTicks) invalid(line, "bar exceeds the meter");
        if (note.pitch < 0) continue;
        const auto span = frameAt(position) - beginFrame;
        const auto gate = note.staccato ? span * 55 / 100 : (note.connected ? span : span * 90 / 100);
        const double frequency = 440.0 * std::exp2((note.pitch - 69) / 12.0);
        score.voices.back().notes.push_back({beginFrame, beginFrame + gate, Tau * frequency / SampleRate,
                                            note.accent ? 1.25f : 1.0f});
      }
      if (position != start + barTicks) invalid(line, "bar is incomplete; use rests to fill the meter");
      if (score.voices.size() == 1) score.barEnds.push_back(frameAt(position));
      ++bars;
    }

    void Parser::measures(std::string_view text) {
      if (score.voices.empty()) startVoice("lead");
      std::vector<WrittenNote> notes;
      auto beamStart = std::string_view::npos;
      bool closedBar = false;
      text.remove_prefix(1);
      while (!(text = trim(text)).empty()) {
        const char next = text.front();
        closedBar = next == '|';
        if (closedBar) {
          if (beamStart != std::string_view::npos) invalid(line, "beam must close before the bar line");
          addMeasure(notes);
          notes.clear();
          text.remove_prefix(1);
        } else if (next == '[' || next == ']') {
          if (next == '[') {
            if (beamStart != std::string_view::npos) invalid(line, "nested beams are unsupported");
            beamStart = notes.size();
          } else {
            if (beamStart == std::string_view::npos || notes.size() - beamStart < 2) {
              invalid(line, "a beam needs at least two notes");
            }
            for (auto index = beamStart; index + 1 < notes.size(); ++index) notes[index].connected = connectedBeams;
            beamStart = std::string_view::npos;
          }
          text.remove_prefix(1);
        } else {
          const auto end = text.find_first_of(" \t\r|[]");
          auto note = readNote(text.substr(0, end));
          if (beamStart != std::string_view::npos && (note.pitch < 0 || note.beamTicks > Whole / 8)) {
            invalid(line, "beams group pitched eighth notes or shorter notes");
          }
          notes.push_back(note);
          text = end == text.npos ? std::string_view{} : text.substr(end);
        }
      }
      if (!closedBar) invalid(line, "close each line of music with a bar line");
    }

    Score Parser::parse(std::string_view text) {
      while (!text.empty()) {
        const auto newline = text.find('\n');
        auto row = text.substr(0, newline);
        row = trim(row.substr(0, row.find("--")));
        if (!row.empty()) {
          if (row.front() == '|') measures(row);
          else header(row);
        }
        if (newline == text.npos) break;
        text.remove_prefix(newline + 1);
        ++line;
      }
      if (score.barEnds.empty()) invalid(line, "score has no bars");
      endVoice();
      return std::move(score);
    }
  }

  Score parseScore(std::string_view text) {
    if (text.size() > 64 * 1024) invalid(1, "score exceeds 64 KiB");
    return Parser{}.parse(text);
  }
}
