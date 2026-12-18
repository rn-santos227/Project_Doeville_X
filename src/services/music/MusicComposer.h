#ifndef MUSIC_COMPOSER_H
#define MUSIC_COMPOSER_H

#include "MusicScore.h"

namespace Project::Music {
  enum class Arrangement { Calm, Action };

  struct ComposerSettings {
    std::string_view scale = "C major";
    Arrangement arrangement = Arrangement::Calm;
    std::uint32_t seed = 0;
    int tempo = 110;
  };

  Score composeScore(const ComposerSettings& settings);
}

#endif
