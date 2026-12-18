#include "MusicComposer.h"

#include <array>
#include <random>
#include <stdexcept>
#include <string>

namespace Project::Music {
  namespace {
    constexpr std::array<int, 3> ChordOffsets{0, 2, 4};
    constexpr std::array<int, 3> SecondBarRoots{4, 5, 6};

    std::string note(int step, int octave, int length) {
      const int zeroBased = step - 1;
      return "@" + std::to_string(zeroBased % 7 + 1) + ":" + std::to_string(octave + zeroBased / 7) +
             "/" + std::to_string(length);
    }

    std::string melodyBar(int root, int landing, bool action, std::mt19937& random) {
      const int opening = root + ChordOffsets[random() % ChordOffsets.size()];
      const int peak = root + ChordOffsets[1 + random() % 2];
      const int approach = peak + (opening < peak ? -1 : 1);
      const int neighbor = landing + 1;
      if (action) {
        return "| [" + note(opening, 4, 8) + "{accent} " + note(approach, 4, 8) + "] [" +
               note(peak, 4, 8) + " " + note(peak - 1, 4, 8) + "] " + note(peak - 2, 4, 4) +
               "{staccato} [" + note(neighbor, 4, 8) + " " + note(landing, 4, 8) + "] |\n";
      }
      return "| " + note(opening, 4, 4) + " [" + note(approach, 4, 8) + " " + note(peak, 4, 8) +
             "] " + note(landing, 4, 2) + " |\n";
    }

    std::string bassBar(int root, int landing, bool action, std::mt19937& random) {
      if (action) {
        const int support = root + ChordOffsets[1 + random() % 2];
        return "| " + note(root, 2, 4) + " [" + note(root, 2, 8) + " " + note(support, 2, 8) + "] " +
               note(support, 2, 4) + " [" + note(landing + 1, 2, 8) + " " + note(landing, 2, 8) + "] |\n";
      }
      return "| " + note(root, 2, 2) + " " + note(landing, 2, 2) + " |\n";
    }
  }

  Score composeScore(const ComposerSettings& settings) {
    if (settings.scale.size() > 32 || settings.scale.find_first_of("\r\n") != std::string_view::npos ||
        settings.scale.find("--") != std::string_view::npos) {
      throw std::invalid_argument("Expected one scale such as C major or A minor");
    }
    const bool action = settings.arrangement == Arrangement::Action;
    std::mt19937 random(settings.seed);
    const int secondRoot = SecondBarRoots[random() % SecondBarRoots.size()];
    const int firstLanding = 1 + ChordOffsets[1 + random() % 2];

    // Write scale degrees so authored and generated music use the same tuning and timing rules.
    std::string text = "tempo " + std::to_string(settings.tempo) + " /4\nmeter 4/4\nscale ";
    text += settings.scale;
    text += "\nbeam connected\nvoice lead\ninstrument ";
    text += action ? "bright\n" : "triangle\n";
    text += melodyBar(1, firstLanding, action, random);
    text += melodyBar(secondRoot, 1, action, random);
    text += "voice bass\ninstrument ";
    text += action ? "pluck\n" : "sine\n";
    text += bassBar(1, firstLanding, action, random);
    text += bassBar(secondRoot, 1, action, random);
    return parseScore(text);
  }
}
