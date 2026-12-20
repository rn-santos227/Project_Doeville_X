#include "AudioVolumes.h"

#include <cmath>
#include <filesystem>
#include <fstream>
#include <iomanip>
#include <limits>
#include <locale>
#include <stdexcept>
#include <string>

#include "utilities/atomic_file/AtomicFile.h"

namespace Project::Music {
  namespace {
    const std::filesystem::path settingsFile("settings/audio.volumes");
    constexpr auto header = "DOEVILLE_AUDIO 1";

    void validate(AudioVolumes volumes) {
      for (auto value : {volumes.music, volumes.effects}) {
        if (!std::isfinite(value) || value < 0.0f || value > 1.0f)
          throw std::runtime_error("Audio volume must be between 0 and 1");
      }
    }
  }

  std::optional<AudioVolumes> loadAudioVolumes() {
    if (!std::filesystem::exists(settingsFile)) return std::nullopt;
    if (!std::filesystem::is_regular_file(settingsFile) || std::filesystem::file_size(settingsFile) > 4096)
      throw std::runtime_error("Invalid audio settings file");
    std::ifstream input(settingsFile);
    input.imbue(std::locale::classic());
    std::string label;
    AudioVolumes volumes;
    if (!std::getline(input, label) || label != header ||
        !(input >> label >> volumes.music) || label != "music" ||
        !(input >> label >> volumes.effects) || label != "effects")
      throw std::runtime_error("Invalid or unsupported audio settings format");
    input >> std::ws;
    if (!input.eof() || input.bad()) throw std::runtime_error("Unexpected data in audio settings");
    validate(volumes);
    return volumes;
  }

  void saveAudioVolumes(AudioVolumes volumes) {
    validate(volumes);
    Utilities::AtomicFile transaction(settingsFile);
    std::ofstream output(transaction.temporaryPath(), std::ios::binary);
    output.imbue(std::locale::classic());
    output << header << '\n' << std::setprecision(std::numeric_limits<float>::max_digits10)
           << "music " << volumes.music << '\n' << "effects " << volumes.effects << '\n';
    output.close();
    if (!output) throw std::runtime_error("Could not write audio settings");
    transaction.commit();
  }
}
